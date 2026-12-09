import { createError, getHeader, setHeader, type H3Event } from 'h3';

import { normalizeEnvBoolean } from '#shared/utils/env-boolean';

import { getConfiguredRemoteRedisBackend } from './user-settings-storage-utils';

const MAX_MEMORY_RATE_LIMIT_ENTRIES = 10_000;
const RATE_LIMIT_KEY_PREFIX = 'rate-limit';

const INCREMENT_WINDOW_SCRIPT = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

const READ_WINDOW_SCRIPT = `
local raw = redis.call("GET", KEYS[1])
if not raw then
  return {0, 0}
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl <= 0 then
  return {0, 0}
end
return {tonumber(raw) or 0, ttl}
`;

export interface RateLimitSnapshot {
  count: number;
  remainingMs: number;
}

export interface RateLimitRule {
  scope: string;
  limit: number;
  windowMs: number;
}

const PERSONAL_UNLOCK_IP_RULE: RateLimitRule = {
  scope: 'auth-unlock:ip',
  limit: 5,
  windowMs: 15 * 60 * 1000,
};

const PERSONAL_UNLOCK_GLOBAL_RULE: RateLimitRule = {
  scope: 'auth-unlock:global',
  limit: 30,
  windowMs: 15 * 60 * 1000,
};

const NATIVE_CREATE_IP_RULE: RateLimitRule = {
  scope: 'auth-native-create:ip',
  limit: 10,
  windowMs: 10 * 60 * 1000,
};

const NATIVE_CREATE_GLOBAL_RULE: RateLimitRule = {
  scope: 'auth-native-create:global',
  limit: 120,
  windowMs: 10 * 60 * 1000,
};

const PAT_AUTH_IP_RULE: RateLimitRule = {
  scope: 'auth-pat:ip',
  limit: 10,
  windowMs: 10 * 60 * 1000,
};

function normalizeIpValue(raw: string | undefined | null): string {
  if (!raw) {
    return '';
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }

  return trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
}

function rightmostForwardedIp(headerValue: string | undefined): string {
  if (!headerValue) {
    return '';
  }

  const parts = headerValue
    .split(',')
    .map((part) => normalizeIpValue(part))
    .filter(Boolean);

  return parts.at(-1) ?? '';
}

export function resolveClientIp(event: H3Event): string {
  const trustProxy = normalizeEnvBoolean(process.env.NUXT_GITPULSE_TRUST_PROXY, false);
  const socketIp = normalizeIpValue(event.node?.req?.socket?.remoteAddress);

  if (trustProxy) {
    const candidate =
      normalizeIpValue(getHeader(event, 'cf-connecting-ip')) ||
      normalizeIpValue(getHeader(event, 'x-real-ip')) ||
      rightmostForwardedIp(getHeader(event, 'x-forwarded-for')) ||
      socketIp;

    return candidate || 'unknown';
  }

  if (process.env.VERCEL === '1') {
    const vercelIp = rightmostForwardedIp(getHeader(event, 'x-vercel-forwarded-for'));
    if (vercelIp) {
      return vercelIp;
    }
  }

  return socketIp || 'unknown';
}

export function createMemoryRateLimitStore(options?: { maxEntries?: number; now?: () => number }) {
  const maxEntries = options?.maxEntries ?? MAX_MEMORY_RATE_LIMIT_ENTRIES;
  const now = options?.now ?? (() => Date.now());
  const entries = new Map<string, { count: number; expiresAt: number }>();

  const pruneExpired = (currentTime: number) => {
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= currentTime) {
        entries.delete(key);
      }
    }
  };

  return {
    async read(key: string): Promise<RateLimitSnapshot> {
      const currentTime = now();
      const entry = entries.get(key);
      if (!entry) {
        return { count: 0, remainingMs: 0 };
      }

      if (entry.expiresAt <= currentTime) {
        entries.delete(key);
        return { count: 0, remainingMs: 0 };
      }

      return {
        count: entry.count,
        remainingMs: entry.expiresAt - currentTime,
      };
    },
    async increment(key: string, windowMs: number): Promise<RateLimitSnapshot> {
      const currentTime = now();
      const existing = entries.get(key);
      if (existing && existing.expiresAt > currentTime) {
        existing.count += 1;
        return {
          count: existing.count,
          remainingMs: existing.expiresAt - currentTime,
        };
      }

      if (existing) {
        entries.delete(key);
      }

      if (entries.size >= maxEntries) {
        pruneExpired(currentTime);
      }

      while (entries.size >= maxEntries) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey === undefined) {
          break;
        }
        entries.delete(oldestKey);
      }

      const expiresAt = currentTime + windowMs;
      entries.set(key, { count: 1, expiresAt });
      return { count: 1, remainingMs: windowMs };
    },
    async reset(key: string): Promise<void> {
      entries.delete(key);
    },
    clear() {
      entries.clear();
    },
  };
}

function parseRedisWindowResult(raw: unknown, fallbackWindowMs = 0): RateLimitSnapshot {
  if (!Array.isArray(raw) || raw.length < 2) {
    throw new Error('Unexpected rate-limit script response from Redis.');
  }

  const count = Number(raw[0]);
  const remainingMs = Number(raw[1]);

  if (!Number.isFinite(count) || !Number.isFinite(remainingMs)) {
    throw new Error('Invalid numeric rate-limit response from Redis.');
  }

  return {
    count: Math.max(0, count),
    remainingMs: remainingMs > 0 ? remainingMs : fallbackWindowMs,
  };
}

const fallbackMemoryStore = createMemoryRateLimitStore();

function getRateLimitStorageKey(scope: string, subject: string): string {
  return `${RATE_LIMIT_KEY_PREFIX}:${scope}:${encodeURIComponent(subject)}`;
}

async function readCounter(key: string): Promise<RateLimitSnapshot> {
  const remote = getConfiguredRemoteRedisBackend();
  if (!remote) {
    return fallbackMemoryStore.read(key);
  }

  try {
    const result = await remote.eval(READ_WINDOW_SCRIPT, [remote.prefixKey(key)], []);
    return parseRedisWindowResult(result);
  } catch (error) {
    console.warn(
      '[auth-rate-limit] Remote rate-limit read failed; falling back to in-memory store.',
      error
    );
    return fallbackMemoryStore.read(key);
  }
}

async function incrementCounter(key: string, windowMs: number): Promise<RateLimitSnapshot> {
  const remote = getConfiguredRemoteRedisBackend();
  if (!remote) {
    return fallbackMemoryStore.increment(key, windowMs);
  }

  try {
    const result = await remote.eval(
      INCREMENT_WINDOW_SCRIPT,
      [remote.prefixKey(key)],
      [String(Math.ceil(windowMs))]
    );
    return parseRedisWindowResult(result, windowMs);
  } catch (error) {
    console.warn(
      '[auth-rate-limit] Remote rate-limit increment failed; falling back to in-memory store.',
      error
    );
    return fallbackMemoryStore.increment(key, windowMs);
  }
}

async function resetCounter(key: string): Promise<void> {
  const remote = getConfiguredRemoteRedisBackend();
  if (!remote) {
    await fallbackMemoryStore.reset(key);
    return;
  }

  try {
    await remote.del(remote.prefixKey(key));
  } catch (error) {
    console.warn(
      '[auth-rate-limit] Remote rate-limit reset failed; clearing in-memory fallback only.',
      error
    );
  }

  await fallbackMemoryStore.reset(key);
}

function throwRateLimitExceeded(event: H3Event, remainingMs: number): never {
  const retryAfterSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
  setHeader(event, 'Retry-After', retryAfterSeconds);
  throw createError({
    statusCode: 429,
    statusMessage: 'Too many requests',
  });
}

async function consumeRule(event: H3Event, rule: RateLimitRule, subject: string): Promise<void> {
  const key = getRateLimitStorageKey(rule.scope, subject);
  const snapshot = await incrementCounter(key, rule.windowMs);
  if (snapshot.count > rule.limit) {
    throwRateLimitExceeded(event, snapshot.remainingMs);
  }
}

async function assertRule(event: H3Event, rule: RateLimitRule, subject: string): Promise<void> {
  const key = getRateLimitStorageKey(rule.scope, subject);
  const snapshot = await readCounter(key);
  if (snapshot.count >= rule.limit) {
    throwRateLimitExceeded(event, snapshot.remainingMs);
  }
}

export async function assertPersonalUnlockRateLimit(event: H3Event): Promise<void> {
  const ip = resolveClientIp(event);
  await assertRule(event, PERSONAL_UNLOCK_IP_RULE, ip);
  await assertRule(event, PERSONAL_UNLOCK_GLOBAL_RULE, 'all');
}

export async function recordPersonalUnlockFailure(event: H3Event): Promise<void> {
  const ip = resolveClientIp(event);
  await incrementCounter(
    getRateLimitStorageKey(PERSONAL_UNLOCK_IP_RULE.scope, ip),
    PERSONAL_UNLOCK_IP_RULE.windowMs
  );
  await incrementCounter(
    getRateLimitStorageKey(PERSONAL_UNLOCK_GLOBAL_RULE.scope, 'all'),
    PERSONAL_UNLOCK_GLOBAL_RULE.windowMs
  );
}

export async function resetPersonalUnlockRateLimit(event: H3Event): Promise<void> {
  const ip = resolveClientIp(event);
  await resetCounter(getRateLimitStorageKey(PERSONAL_UNLOCK_IP_RULE.scope, ip));
}

export async function consumeNativeCreateRateLimit(event: H3Event): Promise<void> {
  const ip = resolveClientIp(event);
  await consumeRule(event, NATIVE_CREATE_IP_RULE, ip);
  await consumeRule(event, NATIVE_CREATE_GLOBAL_RULE, 'all');
}

export async function consumePatAuthRateLimit(event: H3Event): Promise<void> {
  const ip = resolveClientIp(event);
  await consumeRule(event, PAT_AUTH_IP_RULE, ip);
}

export function clearAuthRateLimitStateForTesting(): void {
  fallbackMemoryStore.clear?.();
}
