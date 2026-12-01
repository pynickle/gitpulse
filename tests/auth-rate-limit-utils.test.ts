import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';

import { createEvent, type H3Event } from 'h3';

import * as envBoolean from '../shared/utils/env-boolean';
import * as storageEnv from '../shared/utils/user-settings-storage-env';

void mock.module('#shared/utils/env-boolean', () => envBoolean);
void mock.module('#shared/utils/user-settings-storage-env', () => storageEnv);

type FakeRemoteEvalCall = {
  script: string;
  keys: string[];
  args: string[];
};

class FakeRedisRateLimitClient {
  counts = new Map<string, { count: number; ttlMs: number }>();
  evalCalls: FakeRemoteEvalCall[] = [];
  delCalls: string[] = [];
  failNext = false;

  async eval(script: string, options: { keys: string[]; arguments: string[] }) {
    this.evalCalls.push({ script, keys: options.keys, args: options.arguments });
    if (this.failNext) {
      throw new Error('Redis unavailable');
    }
    const key = options.keys[0]!;
    if (script.includes('INCR')) {
      const windowMs = Number(options.arguments[0]);
      const existing = this.counts.get(key);
      if (!existing) {
        this.counts.set(key, { count: 1, ttlMs: windowMs });
        return [1, windowMs];
      }
      existing.count += 1;
      return [existing.count, existing.ttlMs];
    }
    const existing = this.counts.get(key);
    if (!existing) {
      return [0, 0];
    }
    return [existing.count, existing.ttlMs];
  }

  async del(key: string) {
    this.delCalls.push(key);
    if (this.failNext) {
      throw new Error('Redis unavailable');
    }
    this.counts.delete(key);
    return 1;
  }

  on() {}
  async connect() {
    return this;
  }
}

let activeRedisClient = new FakeRedisRateLimitClient();
void mock.module('redis', () => ({
  createClient: () => activeRedisClient,
}));

const originalTrustProxy = process.env.NUXT_GITPULSE_TRUST_PROXY;
const originalVercel = process.env.VERCEL;
const originalDriver = process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER;
const originalBase = process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE;
const originalRedisUrl = process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL;

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

function makeEvent(
  options: {
    headers?: Record<string, string>;
    remoteAddress?: string;
  } = {}
): H3Event {
  const socket = new Socket();
  if (options.remoteAddress !== undefined) {
    Object.defineProperty(socket, 'remoteAddress', {
      value: options.remoteAddress,
      configurable: true,
    });
  }
  const req = new IncomingMessage(socket);
  req.method = 'POST';
  req.url = '/auth/unlock';
  req.headers = Object.fromEntries(
    Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
  );
  const res = new ServerResponse(req);
  return createEvent(req, res);
}

const storageUtils = await import('../server/utils/user-settings-storage-utils');
const rateLimitUtils = await import('../server/utils/auth-rate-limit-utils');

afterEach(() => {
  restoreEnv('NUXT_GITPULSE_TRUST_PROXY', originalTrustProxy);
  restoreEnv('VERCEL', originalVercel);
  restoreEnv('NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER', originalDriver);
  restoreEnv('NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE', originalBase);
  restoreEnv('NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL', originalRedisUrl);
  activeRedisClient = new FakeRedisRateLimitClient();
  storageUtils.clearCachedUserSettingsStorageAdapterForTesting();
  rateLimitUtils.clearAuthRateLimitStateForTesting();
});

describe('resolveClientIp', () => {
  test('ignores spoofed forwarded headers when trust proxy is disabled', () => {
    delete process.env.NUXT_GITPULSE_TRUST_PROXY;
    delete process.env.VERCEL;

    const event = makeEvent({
      remoteAddress: '::ffff:198.51.100.20',
      headers: {
        'x-forwarded-for': '203.0.113.1',
        'x-real-ip': '203.0.113.2',
        'cf-connecting-ip': '203.0.113.3',
        'x-vercel-forwarded-for': '203.0.113.4',
      },
    });

    expect(rateLimitUtils.resolveClientIp(event)).toBe('198.51.100.20');
  });

  test('reads x-vercel-forwarded-for automatically on Vercel when trust proxy is disabled', () => {
    delete process.env.NUXT_GITPULSE_TRUST_PROXY;
    process.env.VERCEL = '1';

    const event = makeEvent({
      remoteAddress: '127.0.0.1',
      headers: {
        'x-forwarded-for': '203.0.113.1',
        'x-vercel-forwarded-for': '198.51.100.9, 198.51.100.44',
      },
    });

    expect(rateLimitUtils.resolveClientIp(event)).toBe('198.51.100.44');
  });

  test('uses cf-connecting-ip, x-real-ip, or rightmost x-forwarded-for when trust proxy is enabled', () => {
    process.env.NUXT_GITPULSE_TRUST_PROXY = 'true';
    delete process.env.VERCEL;

    expect(
      rateLimitUtils.resolveClientIp(
        makeEvent({
          remoteAddress: '10.0.0.1',
          headers: {
            'cf-connecting-ip': '198.51.100.77',
            'x-real-ip': '198.51.100.88',
            'x-forwarded-for': '1.2.3.4, 198.51.100.99',
          },
        })
      )
    ).toBe('198.51.100.77');

    expect(
      rateLimitUtils.resolveClientIp(
        makeEvent({
          remoteAddress: '10.0.0.1',
          headers: {
            'x-real-ip': '198.51.100.88',
            'x-forwarded-for': '1.2.3.4, 198.51.100.99',
          },
        })
      )
    ).toBe('198.51.100.88');

    expect(
      rateLimitUtils.resolveClientIp(
        makeEvent({
          remoteAddress: '10.0.0.1',
          headers: {
            'x-forwarded-for': '1.2.3.4, 198.51.100.99',
          },
        })
      )
    ).toBe('198.51.100.99');
  });

  test('falls back to unknown when no client IP can be determined', () => {
    delete process.env.NUXT_GITPULSE_TRUST_PROXY;
    delete process.env.VERCEL;

    expect(rateLimitUtils.resolveClientIp(makeEvent())).toBe('unknown');
  });
});

describe('createMemoryRateLimitStore', () => {
  test('tracks counts within window, resets keys, and expires after window', async () => {
    let now = 1_000;
    const store = rateLimitUtils.createMemoryRateLimitStore({ maxEntries: 10, now: () => now });

    expect(await store.read('k1')).toEqual({ count: 0, remainingMs: 0 });
    expect(await store.increment('k1', 60_000)).toEqual({ count: 1, remainingMs: 60_000 });
    now += 15_000;
    expect(await store.increment('k1', 60_000)).toEqual({ count: 2, remainingMs: 45_000 });
    expect(await store.read('k1')).toEqual({ count: 2, remainingMs: 45_000 });

    await store.reset('k1');
    expect(await store.read('k1')).toEqual({ count: 0, remainingMs: 0 });

    await store.increment('k2', 10_000);
    now += 10_000;
    expect(await store.read('k2')).toEqual({ count: 0, remainingMs: 0 });
  });

  test('prunes expired entries first and evicts oldest entry at maxEntries cap', async () => {
    let now = 1_000;
    const store = rateLimitUtils.createMemoryRateLimitStore({ maxEntries: 2, now: () => now });

    await store.increment('old-expired', 5_000);
    await store.increment('keep', 50_000);
    now += 6_000;

    // Expired entry should be pruned before evicting 'keep'
    await store.increment('fresh', 50_000);
    expect((await store.read('keep')).count).toBe(1);
    expect((await store.read('fresh')).count).toBe(1);

    // At cap with both live: oldest ('keep') should be evicted
    await store.increment('third', 50_000);
    expect((await store.read('keep')).count).toBe(0);
    expect((await store.read('fresh')).count).toBe(1);
    expect((await store.read('third')).count).toBe(1);
  });
});

describe('endpoint rate-limit helpers', () => {
  test('personal unlock blocks per-IP after 5 failures, resets on success, and enforces global 30 cap', async () => {
    delete process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER;

    const ip1Event = () => makeEvent({ remoteAddress: '198.51.100.1' });

    for (let i = 0; i < 5; i++) {
      await rateLimitUtils.assertPersonalUnlockRateLimit(ip1Event());
      await rateLimitUtils.recordPersonalUnlockFailure(ip1Event());
    }

    const blockedEvent = ip1Event();
    await expect(rateLimitUtils.assertPersonalUnlockRateLimit(blockedEvent)).rejects.toMatchObject({
      statusCode: 429,
      statusMessage: 'Too many requests',
    });
    expect(Number(blockedEvent.node.res.getHeader('retry-after'))).toBeGreaterThan(0);

    // Resetting IP1 clears IP1's counter so IP1 can try again
    await rateLimitUtils.resetPersonalUnlockRateLimit(ip1Event());
    await rateLimitUtils.assertPersonalUnlockRateLimit(ip1Event());

    // Distributed IPs still hit global cap of 30 failures (5 already recorded above, add 25 more)
    for (let i = 0; i < 25; i++) {
      const event = makeEvent({ remoteAddress: `198.51.101.${i + 1}` });
      await rateLimitUtils.assertPersonalUnlockRateLimit(event);
      await rateLimitUtils.recordPersonalUnlockFailure(event);
    }

    const freshIpEvent = makeEvent({ remoteAddress: '198.51.200.99' });
    await expect(rateLimitUtils.assertPersonalUnlockRateLimit(freshIpEvent)).rejects.toMatchObject({
      statusCode: 429,
    });
  });

  test('native create enforces per-IP 10 and global 120 limits', async () => {
    delete process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER;

    for (let i = 0; i < 10; i++) {
      await rateLimitUtils.consumeNativeCreateRateLimit(
        makeEvent({ remoteAddress: '198.51.100.10' })
      );
    }
    const blockedIp = makeEvent({ remoteAddress: '198.51.100.10' });
    await expect(rateLimitUtils.consumeNativeCreateRateLimit(blockedIp)).rejects.toMatchObject({
      statusCode: 429,
    });
    expect(Number(blockedIp.node.res.getHeader('retry-after'))).toBeGreaterThan(0);

    // 110 more across distinct IPs reaches global 120
    for (let ipIndex = 1; ipIndex <= 11; ipIndex++) {
      for (let reqIndex = 0; reqIndex < 10; reqIndex++) {
        await rateLimitUtils.consumeNativeCreateRateLimit(
          makeEvent({ remoteAddress: `198.51.102.${ipIndex}` })
        );
      }
    }

    const blockedGlobal = makeEvent({ remoteAddress: '198.51.102.99' });
    await expect(rateLimitUtils.consumeNativeCreateRateLimit(blockedGlobal)).rejects.toMatchObject({
      statusCode: 429,
    });
  });

  test('pat auth enforces per-IP 10 limit with Retry-After header', async () => {
    delete process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER;

    for (let i = 0; i < 10; i++) {
      await rateLimitUtils.consumePatAuthRateLimit(makeEvent({ remoteAddress: '198.51.100.55' }));
    }

    const blocked = makeEvent({ remoteAddress: '198.51.100.55' });
    await expect(rateLimitUtils.consumePatAuthRateLimit(blocked)).rejects.toMatchObject({
      statusCode: 429,
    });
    expect(Number(blocked.node.res.getHeader('retry-after'))).toBeGreaterThan(0);
  });

  test('uses Redis atomic counters with TTL when redis driver is configured and falls back to memory on Redis failure', async () => {
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER = 'redis';
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE = 'gitpulse:rl';
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL = 'redis://localhost:6379';

    const event = () => makeEvent({ remoteAddress: '198.51.100.70' });
    await rateLimitUtils.recordPersonalUnlockFailure(event());

    expect(activeRedisClient.evalCalls.length).toBe(2);
    expect(activeRedisClient.evalCalls[0]?.keys).toEqual([
      'gitpulse:rl:rate-limit:auth-unlock:ip:198.51.100.70',
    ]);
    expect(activeRedisClient.evalCalls[0]?.args).toEqual([String(15 * 60 * 1000)]);

    await rateLimitUtils.resetPersonalUnlockRateLimit(event());
    expect(activeRedisClient.delCalls).toEqual([
      'gitpulse:rl:rate-limit:auth-unlock:ip:198.51.100.70',
    ]);

    // Simulate Redis outage: should warn and degrade to in-memory limiter rather than fail-open or crash
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      activeRedisClient.failNext = true;
      for (let i = 0; i < 5; i++) {
        await rateLimitUtils.assertPersonalUnlockRateLimit(event());
        await rateLimitUtils.recordPersonalUnlockFailure(event());
      }
      await expect(rateLimitUtils.assertPersonalUnlockRateLimit(event())).rejects.toMatchObject({
        statusCode: 429,
      });
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
