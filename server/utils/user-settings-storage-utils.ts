import { join } from 'node:path';

import { Redis } from '@upstash/redis';
import { createClient, type RedisClientType } from 'redis';

import type { UserSettings } from '#shared/types/user-settings';
import {
  defaultUserSettingsStorageBase,
  normalizeOptionalString,
  normalizeUserSettingsStorageDriver,
  resolveOptionalUpstashRedisCredentials,
  resolveUpstashRedisCredentials,
  type UpstashRedisCredentials,
} from '#shared/utils/user-settings-storage-env';

const STORAGE_MOUNT = 'userSettings';
const REDIS_URL_ENV_KEY = 'NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL';
const REMOTE_WRITE_LOCK_TTL_MS = 10_000;
const REMOTE_WRITE_LOCK_ATTEMPTS = 50;
const REMOTE_WRITE_LOCK_INITIAL_DELAY_MS = 25;
const REMOTE_WRITE_LOCK_MAX_DELAY_MS = 250;
const RELEASE_WRITE_LOCK_SCRIPT = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end

return 0
`;
const WRITE_LOCKED_SETTINGS_SCRIPT = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  if ARGV[3] and tonumber(ARGV[3]) and tonumber(ARGV[3]) > 0 then
    redis.call("SET", KEYS[2], ARGV[2], "PX", tonumber(ARGV[3]))
  else
    redis.call("SET", KEYS[2], ARGV[2])
  end
  return 1
end
return 0
`;
const userSettingsWriteQueues = new Map<string, Promise<unknown>>();
const cachedUserSettingsStorageAdapters = new Map<
  string,
  { signature: string; adapter: unknown }
>();
const cachedRedisClients = new Map<string, Promise<RedisClient>>();
const cachedUpstashClients = new Map<string, UpstashRedisClient>();
let cachedRemoteRedisBackend: { signature: string; backend: RemoteRedisBackend } | null = null;

type UpstashRedisClient = Pick<Redis, 'del' | 'eval' | 'get' | 'set'>;
type RedisClient = Pick<RedisClientType, 'del' | 'eval' | 'get' | 'set'>;
type UserSettingsStorageContext = {
  driver: string;
  base?: string;
  redisUrl?: string;
  upstashCredentials?: UpstashRedisCredentials;
  collection?: string;
};

export interface UserSettingsStorageWriteOptions {
  ttlMs?: number;
}

export interface UserSettingsStorageUpdateOptions<T = UserSettings> {
  ttlMs?: number | ((value: T) => number | undefined);
}

export interface RemoteRedisBackend {
  driver: 'redis' | 'upstash';
  prefixKey: (key: string) => string;
  eval: (script: string, keys: string[], args: string[]) => Promise<unknown>;
  del: (key: string) => Promise<void>;
}

export type UserSettingsStorageUpdater<T = UserSettings> = (
  currentSettings: T | null
) => Promise<T> | T;

export interface UserSettingsStorageAdapter<T = UserSettings> {
  read: (userLogin: string) => Promise<T | null>;
  write: (
    userLogin: string,
    settings: T,
    options?: UserSettingsStorageWriteOptions
  ) => Promise<void>;
  update: (
    userLogin: string,
    updater: UserSettingsStorageUpdater<T>,
    options?: UserSettingsStorageUpdateOptions<T>
  ) => Promise<T>;
  remove: (userLogin: string) => Promise<void>;
}

const normalizeStorageBase = (base: string | undefined) => {
  return normalizeOptionalString(base)
    ?.replace(/[:/\\]+/g, ':')
    .replace(/^:+|:+$/g, '');
};

const getConfiguredUserSettingsStorageDriver = () => {
  return normalizeUserSettingsStorageDriver(process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER);
};

const getConfiguredUserSettingsStorageBase = (driver: string) => {
  return (
    normalizeOptionalString(process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE) ??
    defaultUserSettingsStorageBase(driver)
  );
};

const getConfiguredRedisUrl = () => {
  const redisUrl = normalizeOptionalString(process.env[REDIS_URL_ENV_KEY]);

  if (redisUrl) {
    return redisUrl;
  }

  throw new Error(
    `GitPulse user settings storage is configured for Redis, but no usable Redis URL was found. Set ${REDIS_URL_ENV_KEY}.`
  );
};

// Filesystem storage maps ":" to "/". The settings document is a file at
// users/<login>, so a collection cannot be stored beneath that path.
export const getUserSettingsItemKey = (userLogin: string, collection = '') => {
  const login = encodeURIComponent(userLogin.trim().toLowerCase());
  if (!collection) return `users:${login}`;
  return `collections:${encodeURIComponent(collection)}:users:${login}`;
};

export const getUserSettingsCollectionFsDir = (collection: string) => {
  const base = getConfiguredUserSettingsStorageBase('fs') ?? defaultUserSettingsStorageBase('fs')!;
  return join(base, 'collections', encodeURIComponent(collection), 'users');
};

const getNamespacedSettingsKey = (base: string | undefined, userLogin: string, collection = '') => {
  const settingsKey = getUserSettingsItemKey(userLogin, collection);
  const normalizedBase = normalizeStorageBase(base);

  return normalizedBase ? `${normalizedBase}:${settingsKey}` : settingsKey;
};

const enqueueUserSettingsWrite = <T>(settingsKey: string, task: () => Promise<T>) => {
  const previousWrite = userSettingsWriteQueues.get(settingsKey) ?? Promise.resolve();
  const nextWrite = previousWrite.catch(() => undefined).then(task);
  const queuedWrite = nextWrite.finally(() => {
    if (userSettingsWriteQueues.get(settingsKey) === queuedWrite) {
      userSettingsWriteQueues.delete(settingsKey);
    }
  });

  userSettingsWriteQueues.set(settingsKey, queuedWrite);
  return queuedWrite;
};

const wait = (milliseconds: number) => {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
};

const createWriteLockToken = () => {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}:${Math.random()}`;
};

const getWriteLockKey = (settingsKey: string) => {
  return `${settingsKey}:write-lock`;
};

const releaseUpstashWriteLock = async (
  redis: Pick<UpstashRedisClient, 'eval'>,
  lockKey: string,
  lockToken: string
) => {
  try {
    await redis.eval(RELEASE_WRITE_LOCK_SCRIPT, [lockKey], [lockToken]);
  } catch (error) {
    console.warn('[user-settings] Failed to release remote write lock.', error);
  }
};

const releaseRedisWriteLock = async (
  redis: Pick<RedisClient, 'eval'>,
  lockKey: string,
  lockToken: string
) => {
  try {
    await redis.eval(RELEASE_WRITE_LOCK_SCRIPT, {
      keys: [lockKey],
      arguments: [lockToken],
    });
  } catch (error) {
    console.warn('[user-settings] Failed to release remote write lock.', error);
  }
};

const runWithUpstashWriteLock = async <T>(
  redis: UpstashRedisClient,
  settingsKey: string,
  task: (lock: { key: string; token: string }) => Promise<T>
) => {
  const lockKey = getWriteLockKey(settingsKey);
  const lockToken = createWriteLockToken();
  let delay = REMOTE_WRITE_LOCK_INITIAL_DELAY_MS;

  for (let attempt = 1; attempt <= REMOTE_WRITE_LOCK_ATTEMPTS; attempt++) {
    const result = await redis.set(lockKey, lockToken, {
      nx: true,
      px: REMOTE_WRITE_LOCK_TTL_MS,
    });

    if (result === 'OK') {
      try {
        return await task({ key: lockKey, token: lockToken });
      } finally {
        await releaseUpstashWriteLock(redis, lockKey, lockToken);
      }
    }

    if (attempt < REMOTE_WRITE_LOCK_ATTEMPTS) {
      await wait(delay);
      delay = Math.min(delay * 2, REMOTE_WRITE_LOCK_MAX_DELAY_MS);
    }
  }

  throw new Error('Timed out while acquiring GitPulse user settings storage lock.');
};

const runWithRedisWriteLock = async <T>(
  redis: Pick<RedisClient, 'eval' | 'set'>,
  settingsKey: string,
  task: (lock: { key: string; token: string }) => Promise<T>
) => {
  const lockKey = getWriteLockKey(settingsKey);
  const lockToken = createWriteLockToken();
  let delay = REMOTE_WRITE_LOCK_INITIAL_DELAY_MS;

  for (let attempt = 1; attempt <= REMOTE_WRITE_LOCK_ATTEMPTS; attempt++) {
    const result = await redis.set(lockKey, lockToken, {
      NX: true,
      PX: REMOTE_WRITE_LOCK_TTL_MS,
    });

    if (result === 'OK') {
      try {
        return await task({ key: lockKey, token: lockToken });
      } finally {
        await releaseRedisWriteLock(redis, lockKey, lockToken);
      }
    }

    if (attempt < REMOTE_WRITE_LOCK_ATTEMPTS) {
      await wait(delay);
      delay = Math.min(delay * 2, REMOTE_WRITE_LOCK_MAX_DELAY_MS);
    }
  }

  throw new Error('Timed out while acquiring GitPulse user settings storage lock.');
};

function normalizeTtlMs(ttlMs: number | undefined): number | undefined {
  if (ttlMs === undefined || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    return undefined;
  }

  return Math.ceil(ttlMs);
}

function buildLockedWriteArgs<T>(
  lockToken: string,
  nextSettings: T,
  writeOptions?: UserSettingsStorageUpdateOptions<T>
): string[] {
  const rawTtl =
    typeof writeOptions?.ttlMs === 'function'
      ? writeOptions.ttlMs(nextSettings)
      : writeOptions?.ttlMs;
  const ttlMs = normalizeTtlMs(rawTtl);
  const serialized = JSON.stringify(nextSettings);

  return ttlMs !== undefined ? [lockToken, serialized, String(ttlMs)] : [lockToken, serialized];
}

function getSharedRedisClient(url?: string): Promise<RedisClient> {
  const resolvedUrl = url ?? getConfiguredRedisUrl();
  const cached = cachedRedisClients.get(resolvedUrl);
  if (cached) {
    return cached;
  }

  const clientPromise = (async () => {
    const client = createClient({ url: resolvedUrl });
    client.on('error', (error) => {
      console.warn('[user-settings] Redis client error.', error);
    });

    await client.connect();
    return client as RedisClient;
  })().catch((error) => {
    cachedRedisClients.delete(resolvedUrl);
    throw error;
  });

  cachedRedisClients.set(resolvedUrl, clientPromise);
  return clientPromise;
}

function getSharedUpstashClient(credentials?: UpstashRedisCredentials): UpstashRedisClient {
  const resolved = credentials ?? resolveUpstashRedisCredentials(process.env);
  const signature = `${resolved.url}:${resolved.token}`;
  const cached = cachedUpstashClients.get(signature);
  if (cached) {
    return cached;
  }

  const client = new Redis(resolved) as UpstashRedisClient;
  cachedUpstashClients.set(signature, client);
  return client;
}

export function createNitroUserSettingsStorageAdapter<T extends object = UserSettings>(
  collection = ''
): UserSettingsStorageAdapter<T> {
  const storage = useStorage(STORAGE_MOUNT);

  return {
    async read(userLogin) {
      return storage.getItem<T>(getUserSettingsItemKey(userLogin, collection));
    },
    async write(userLogin, settings) {
      await storage.setItem(getUserSettingsItemKey(userLogin, collection), settings);
    },
    async update(userLogin, updater) {
      const settingsKey = getUserSettingsItemKey(userLogin, collection);

      return enqueueUserSettingsWrite(settingsKey, async () => {
        const currentSettings = await storage.getItem<T>(settingsKey);
        const nextSettings = await updater(currentSettings);

        await storage.setItem(settingsKey, nextSettings);
        return nextSettings;
      });
    },
    async remove(userLogin) {
      await storage.removeItem(getUserSettingsItemKey(userLogin, collection));
    },
  };
}

export function createUpstashRedisUserSettingsStorageAdapter<
  T extends object = UserSettings,
>(options: {
  base?: string;
  collection?: string;
  credentials?: UpstashRedisCredentials;
  redis?: UpstashRedisClient;
}): UserSettingsStorageAdapter<T> {
  const redis = options.redis ?? getSharedUpstashClient(options.credentials);

  return {
    async read(userLogin) {
      return redis.get<T>(getNamespacedSettingsKey(options.base, userLogin, options.collection));
    },
    async write(userLogin, settings, writeOptions) {
      const settingsKey = getNamespacedSettingsKey(options.base, userLogin, options.collection);
      const ttlMs = normalizeTtlMs(writeOptions?.ttlMs);
      if (ttlMs !== undefined) {
        await redis.set(settingsKey, settings, { px: ttlMs });
      } else {
        await redis.set(settingsKey, settings);
      }
    },
    async update(userLogin, updater, writeOptions) {
      const settingsKey = getNamespacedSettingsKey(options.base, userLogin, options.collection);

      return enqueueUserSettingsWrite(settingsKey, async () => {
        return runWithUpstashWriteLock(redis, settingsKey, async (lock) => {
          const currentSettings = await redis.get<T>(settingsKey);
          const nextSettings = await updater(currentSettings);

          const committed = await redis.eval(
            WRITE_LOCKED_SETTINGS_SCRIPT,
            [lock.key, settingsKey],
            buildLockedWriteArgs(lock.token, nextSettings, writeOptions)
          );
          if (committed !== 1)
            throw new Error('User data storage lock expired before saving. Retry the update.');
          return nextSettings;
        });
      });
    },
    async remove(userLogin) {
      await redis.del(getNamespacedSettingsKey(options.base, userLogin, options.collection));
    },
  };
}

export function createRedisUserSettingsStorageAdapter<T extends object = UserSettings>(options: {
  base?: string;
  collection?: string;
  url?: string;
  redis?: RedisClient;
}): UserSettingsStorageAdapter<T> {
  const redis = options.redis;

  const getRedis = () => {
    if (redis) {
      return Promise.resolve(redis);
    }

    return getSharedRedisClient(options.url);
  };

  const readSettings = async (settingsKey: string) => {
    const client = await getRedis();
    const serializedSettings = await client.get(settingsKey);

    if (serializedSettings === null) {
      return null;
    }

    return JSON.parse(serializedSettings) as T;
  };

  const writeSettings = async (
    settingsKey: string,
    settings: T,
    writeOptions?: UserSettingsStorageWriteOptions
  ) => {
    const client = await getRedis();
    const ttlMs = normalizeTtlMs(writeOptions?.ttlMs);

    if (ttlMs !== undefined) {
      await client.set(settingsKey, JSON.stringify(settings), { PX: ttlMs });
    } else {
      await client.set(settingsKey, JSON.stringify(settings));
    }
  };

  return {
    async read(userLogin) {
      return readSettings(getNamespacedSettingsKey(options.base, userLogin, options.collection));
    },
    async write(userLogin, settings, writeOptions) {
      await writeSettings(
        getNamespacedSettingsKey(options.base, userLogin, options.collection),
        settings,
        writeOptions
      );
    },
    async update(userLogin, updater, writeOptions) {
      const settingsKey = getNamespacedSettingsKey(options.base, userLogin, options.collection);

      return enqueueUserSettingsWrite(settingsKey, async () => {
        const client = await getRedis();

        return runWithRedisWriteLock(client, settingsKey, async (lock) => {
          const currentSettings = await readSettings(settingsKey);
          const nextSettings = await updater(currentSettings);

          const committed = await client.eval(WRITE_LOCKED_SETTINGS_SCRIPT, {
            keys: [lock.key, settingsKey],
            arguments: buildLockedWriteArgs(lock.token, nextSettings, writeOptions),
          });
          if (committed !== 1)
            throw new Error('User data storage lock expired before saving. Retry the update.');
          return nextSettings;
        });
      });
    },
    async remove(userLogin) {
      const client = await getRedis();
      await client.del(getNamespacedSettingsKey(options.base, userLogin, options.collection));
    },
  };
}

function getConfiguredStorageContext(collection = ''): {
  context: UserSettingsStorageContext;
  signature: string;
} {
  const driver = getConfiguredUserSettingsStorageDriver();
  const context: UserSettingsStorageContext = {
    collection,
    driver,
    base: getConfiguredUserSettingsStorageBase(driver),
    redisUrl:
      driver === 'redis' ? normalizeOptionalString(process.env[REDIS_URL_ENV_KEY]) : undefined,
    upstashCredentials:
      driver === 'upstash' ? resolveOptionalUpstashRedisCredentials(process.env) : undefined,
  };
  const signature = [
    context.driver,
    context.base ?? '',
    context.redisUrl ?? '',
    context.upstashCredentials?.url ?? '',
    context.upstashCredentials?.token ?? '',
  ].join(':');

  return { context, signature };
}

export function getConfiguredRemoteRedisBackend(): RemoteRedisBackend | null {
  const { context, signature } = getConfiguredStorageContext();
  if (context.driver !== 'redis' && context.driver !== 'upstash') {
    return null;
  }

  if (cachedRemoteRedisBackend?.signature === signature) {
    return cachedRemoteRedisBackend.backend;
  }

  const normalizedBase = normalizeStorageBase(context.base);
  const prefixKey = (key: string) => (normalizedBase ? `${normalizedBase}:${key}` : key);

  const backend: RemoteRedisBackend =
    context.driver === 'redis'
      ? {
          driver: 'redis',
          prefixKey,
          async eval(script, keys, args) {
            const client = await getSharedRedisClient(context.redisUrl);
            return client.eval(script, { keys, arguments: args });
          },
          async del(key) {
            const client = await getSharedRedisClient(context.redisUrl);
            await client.del(key);
          },
        }
      : {
          driver: 'upstash',
          prefixKey,
          async eval(script, keys, args) {
            const client = getSharedUpstashClient(context.upstashCredentials);
            return client.eval(script, keys, args);
          },
          async del(key) {
            const client = getSharedUpstashClient(context.upstashCredentials);
            await client.del(key);
          },
        };

  cachedRemoteRedisBackend = { signature, backend };
  return backend;
}

export function getUserSettingsStorageAdapter<T extends object = UserSettings>(
  collection = ''
): UserSettingsStorageAdapter<T> {
  const { context, signature } = getConfiguredStorageContext(collection);

  const cached = cachedUserSettingsStorageAdapters.get(collection);
  if (cached?.signature === signature) return cached.adapter as UserSettingsStorageAdapter<T>;

  const adapter =
    context.driver === 'redis'
      ? createRedisUserSettingsStorageAdapter<T>({
          base: context.base,
          collection,
          url: context.redisUrl,
        })
      : context.driver === 'upstash'
        ? createUpstashRedisUserSettingsStorageAdapter<T>({
            base: context.base,
            collection,
            credentials: context.upstashCredentials,
          })
        : createNitroUserSettingsStorageAdapter<T>(collection);
  cachedUserSettingsStorageAdapters.set(collection, { signature, adapter });

  return adapter;
}

export function clearCachedUserSettingsStorageAdapterForTesting() {
  cachedUserSettingsStorageAdapters.clear();
  cachedRedisClients.clear();
  cachedUpstashClients.clear();
  cachedRemoteRedisBackend = null;
}
