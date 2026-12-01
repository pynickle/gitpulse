import { afterEach, describe, expect, mock, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStorage } from 'unstorage';
import fsLiteDriver from 'unstorage/drivers/fs-lite';

import { createDefaultUserSettings } from '../shared/utils/user-settings';
import * as userSettingsStorageEnv from '../shared/utils/user-settings-storage-env';

void mock.module('#shared/utils/user-settings-storage-env', () => userSettingsStorageEnv);

const originalDriver = process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER;
const originalBase = process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE;
const originalRedisUrl = process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL;
const originalFallbackRedisUrl = process.env.REDIS_URL;

const createClient = mock(() => new FakeRedisClient());

void mock.module('redis', () => ({
  createClient,
}));

const storageUtils = await import('../server/utils/user-settings-storage-utils');
const REDIS_URL_ENV_KEY = 'NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL';

type RedisSetOptions = {
  NX?: true;
  PX?: number;
};

type RedisEvalOptions = {
  keys: string[];
  arguments: string[];
};

class FakeRedisClient {
  values = new Map<string, string>();
  setCalls: Array<{ key: string; value: string; options?: RedisSetOptions }> = [];
  evalCalls: Array<{ script: string; options: RedisEvalOptions }> = [];
  delCalls: string[] = [];

  async get(key: string) {
    return this.values.get(key) ?? null;
  }

  async set(key: string, value: string, options?: RedisSetOptions) {
    this.setCalls.push({ key, value, options });

    if (options?.NX && this.values.has(key)) {
      return null;
    }

    this.values.set(key, value);
    return 'OK';
  }

  async eval(script: string, options: RedisEvalOptions) {
    this.evalCalls.push({ script, options });
    if (options.keys.length === 2) {
      if (this.values.get(options.keys[0]!) !== options.arguments[0]) return 0;
      this.values.set(options.keys[1]!, options.arguments[1]!);
    } else this.values.delete(options.keys[0]!);
    return 1;
  }

  async del(key: string) {
    this.delCalls.push(key);
    this.values.delete(key);
    return 1;
  }

  on() {}

  async connect() {
    return this;
  }
}

const restoreEnvValue = (key: string, value: string | undefined) => {
  if (value === undefined) {
    delete process.env[key];
    return;
  }

  process.env[key] = value;
};

afterEach(() => {
  restoreEnvValue('NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER', originalDriver);
  restoreEnvValue('NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE', originalBase);
  restoreEnvValue(REDIS_URL_ENV_KEY, originalRedisUrl);
  restoreEnvValue('REDIS_URL', originalFallbackRedisUrl);
  createClient.mockClear();
  storageUtils.clearCachedUserSettingsStorageAdapterForTesting();
});

describe('createRedisUserSettingsStorageAdapter', () => {
  test('reads missing redis settings as null', async () => {
    const redis = new FakeRedisClient();
    const adapter = storageUtils.createRedisUserSettingsStorageAdapter({
      base: 'gitpulse:test',
      redis,
    });

    expect(await adapter.read('Octo Cat')).toBeNull();
  });

  test('writes settings as JSON and reads them back from the namespaced key', async () => {
    const redis = new FakeRedisClient();
    const adapter = storageUtils.createRedisUserSettingsStorageAdapter({
      base: 'gitpulse:test',
      redis,
    });
    const settings = createDefaultUserSettings();

    await adapter.write('Octo Cat', settings);

    expect(redis.values.get('gitpulse:test:users:octo%20cat')).toBe(JSON.stringify(settings));
    expect(await adapter.read(' octo CAT ')).toEqual(settings);
  });

  test('surfaces malformed redis JSON instead of returning defaults', async () => {
    const redis = new FakeRedisClient();
    redis.values.set('gitpulse:test:users:octocat', '{bad json');
    const adapter = storageUtils.createRedisUserSettingsStorageAdapter({
      base: 'gitpulse:test',
      redis,
    });

    await expect(adapter.read('octocat')).rejects.toThrow();
  });

  test('wraps redis updates with SET NX PX and release script locking', async () => {
    const redis = new FakeRedisClient();
    const adapter = storageUtils.createRedisUserSettingsStorageAdapter({
      base: 'gitpulse:test',
      redis,
    });
    const settings = createDefaultUserSettings();

    const updated = await adapter.update('octocat', () => settings);

    expect(updated).toEqual(settings);
    expect(redis.values.get('gitpulse:test:users:octocat')).toBe(JSON.stringify(settings));
    expect(redis.setCalls[0]).toMatchObject({
      key: 'gitpulse:test:users:octocat:write-lock',
      options: { NX: true, PX: 10_000 },
    });
    expect(redis.evalCalls).toHaveLength(2);
    expect(redis.evalCalls[1].options.keys).toEqual(['gitpulse:test:users:octocat:write-lock']);
  });

  test('stores a collection outside the user settings key', async () => {
    const redis = new FakeRedisClient();
    const adapter = storageUtils.createRedisUserSettingsStorageAdapter({
      base: 'gitpulse:test',
      collection: 'release-timeline',
      redis,
    });
    const settings = createDefaultUserSettings();

    await adapter.write('Octo Cat', settings);

    expect(redis.values.get('gitpulse:test:collections:release-timeline:users:octo%20cat')).toBe(
      JSON.stringify(settings)
    );
    expect(redis.values.has('gitpulse:test:users:octo%20cat:release-timeline')).toBe(false);
  });
});

describe('getUserSettingsStorageAdapter', () => {
  test('selects the redis adapter without using the Nitro storage mount', async () => {
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER = 'redis';
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL = 'redis://localhost:6379';

    const adapter = storageUtils.getUserSettingsStorageAdapter();

    expect(await adapter.read('octocat')).toBeNull();
    expect(createClient).toHaveBeenCalledWith({ url: 'redis://localhost:6379' });
  });

  test('does not fall back to REDIS_URL for redis storage', async () => {
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER = 'redis';
    delete process.env[REDIS_URL_ENV_KEY];
    process.env.REDIS_URL = 'redis://localhost:6379';

    const adapter = storageUtils.getUserSettingsStorageAdapter();

    await expect(adapter.read('octocat')).rejects.toThrow(
      'NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL'
    );
  });
});

test('a collection can be saved beside an existing user settings file', async () => {
  const base = await mkdtemp(join(tmpdir(), 'gitpulse-settings-'));

  try {
    const storage = createStorage({ driver: fsLiteDriver({ base }) });
    const settingsKey = storageUtils.getUserSettingsItemKey('pynickle');
    const historyKey = storageUtils.getUserSettingsItemKey('pynickle', 'release-timeline');
    const history = {
      baseline: '2026-10-15T00:00:00.000Z',
      records: [],
      handled: [],
      revision: 1,
    };

    await storage.setItem(settingsKey, { version: 1 });
    await storage.setItem(historyKey, history);

    expect(historyKey.startsWith(`${settingsKey}:`)).toBe(false);
    expect(await storage.getItem(settingsKey)).toEqual({ version: 1 });
    expect(await storage.getItem(historyKey)).toEqual(history);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('an expired remote lock cannot commit stale data over a newer update', async () => {
  const redis = new FakeRedisClient();
  const adapter = storageUtils.createRedisUserSettingsStorageAdapter({
    base: 'gitpulse:test',
    redis,
  });
  await expect(
    adapter.update('octocat', () => {
      redis.values.set('gitpulse:test:users:octocat:write-lock', 'new-owner');
      return createDefaultUserSettings();
    })
  ).rejects.toThrow('lock expired');
  expect(await adapter.read('octocat')).toBeNull();
});

test('late repository renames update current follows without resurrecting removed repositories', async () => {
  const sharedSettings = await import('../shared/utils/user-settings');
  const sharedFollows = await import('../shared/utils/release-follows');
  void mock.module('#shared/utils/user-settings', () => sharedSettings);
  void mock.module('#shared/utils/release-follows', () => sharedFollows);
  const { createUserSettingsService } = await import('../server/utils/user-settings-utils');
  const redis = new FakeRedisClient();
  const service = createUserSettingsService(
    storageUtils.createRedisUserSettingsStorageAdapter({ redis })
  );
  await service.save('octo', {
    ...createDefaultUserSettings(),
    followedRepositories: [
      { id: 'A', owner: 'old', name: 'A' },
      { id: 'B', owner: 'octo', name: 'B' },
    ],
  });
  await service.patch('octo', {
    followedRepositories: [
      { id: 'B', owner: 'octo', name: 'B' },
      { id: 'C', owner: 'octo', name: 'C' },
    ],
  });
  await service.renameFollows('octo', {
    A: { status: 'available', owner: 'new', name: 'A' },
    B: { status: 'available', owner: 'new', name: 'B' },
  });
  expect((await service.read('octo')).followedRepositories).toEqual([
    { id: 'B', owner: 'new', name: 'B' },
    { id: 'C', owner: 'octo', name: 'C' },
  ]);
});

describe('TTL and remove support', () => {
  test('passes PX TTL on redis write/update and deletes keys on remove', async () => {
    const redis = new FakeRedisClient();
    const adapter = storageUtils.createRedisUserSettingsStorageAdapter<{ count: number }>({
      base: 'gitpulse:test',
      collection: 'native-login-handoff',
      redis,
    });

    await adapter.write('attempt-1', { count: 1 }, { ttlMs: 900_000 });
    expect(redis.setCalls[0]).toEqual({
      key: 'gitpulse:test:collections:native-login-handoff:users:attempt-1',
      value: JSON.stringify({ count: 1 }),
      options: { PX: 900_000 },
    });

    await adapter.update('attempt-1', (current) => ({ count: (current?.count ?? 0) + 1 }), {
      ttlMs: (next) => next.count * 60_000,
    });
    expect(redis.evalCalls[0]?.options.arguments[2]).toBe('120000');

    await adapter.remove('attempt-1');
    expect(redis.delCalls).toEqual([
      'gitpulse:test:collections:native-login-handoff:users:attempt-1',
    ]);
    expect(await adapter.read('attempt-1')).toBeNull();
  });

  test('passes px TTL on upstash write/update and deletes keys on remove', async () => {
    const values = new Map<string, unknown>();
    const setCalls: Array<{ key: string; value: unknown; options?: unknown }> = [];
    const evalCalls: Array<{ keys: string[]; args: string[] }> = [];
    const delCalls: string[] = [];

    const upstash = {
      async get<T>(key: string) {
        return (values.get(key) as T | undefined) ?? null;
      },
      async set(key: string, value: unknown, options?: { nx?: boolean; px?: number }) {
        setCalls.push({ key, value, options });
        if (options?.nx && values.has(key)) return null;
        values.set(key, value);
        return 'OK';
      },
      async eval(_script: string, keys: string[], args: string[]) {
        evalCalls.push({ keys, args });
        if (keys.length === 2) {
          if (values.get(keys[0]!) !== args[0]) return 0;
          values.set(keys[1]!, JSON.parse(args[1]!));
        } else {
          values.delete(keys[0]!);
        }
        return 1;
      },
      async del(key: string) {
        delCalls.push(key);
        values.delete(key);
        return 1;
      },
    };

    const adapter = storageUtils.createUpstashRedisUserSettingsStorageAdapter<{ count: number }>({
      base: 'gitpulse:test',
      collection: 'native-login-handoff',
      redis: upstash as never,
    });

    await adapter.write('attempt-2', { count: 1 }, { ttlMs: 900_000 });
    expect(setCalls[0]).toEqual({
      key: 'gitpulse:test:collections:native-login-handoff:users:attempt-2',
      value: { count: 1 },
      options: { px: 900_000 },
    });

    await adapter.update('attempt-2', () => ({ count: 2 }), { ttlMs: 300_000 });
    expect(evalCalls[0]?.args[2]).toBe('300000');

    await adapter.remove('attempt-2');
    expect(delCalls).toEqual(['gitpulse:test:collections:native-login-handoff:users:attempt-2']);
    expect(await adapter.read('attempt-2')).toBeNull();
  });
});
