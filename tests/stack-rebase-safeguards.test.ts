import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import * as realFsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createError } from 'h3';

import * as storageEnv from '../shared/utils/user-settings-storage-env';

type StatFsImpl = typeof realFsPromises.statfs;
const realFsSnapshot = { ...realFsPromises };
const realStatfs = realFsPromises.statfs;
let statfsOverride: StatFsImpl | null = null;

class FakeRedisLockClient {
  locks = new Map<string, { token: string; ttlMs: number }>();
  evalCalls: Array<{ script: string; keys: string[]; args: string[] }> = [];
  failNext = false;

  async eval(script: string, options: { keys: string[]; arguments: string[] }) {
    this.evalCalls.push({ script, keys: options.keys, args: options.arguments });
    if (this.failNext) {
      throw new Error('Redis unavailable');
    }
    const key = options.keys[0] ?? '';
    if (script.includes('"NX"')) {
      const token = options.arguments[0] ?? '';
      const ttlMs = Number(options.arguments[1]);
      if (this.locks.has(key)) {
        return 0;
      }
      this.locks.set(key, { token, ttlMs });
      return 1;
    }
    if (script.includes('"DEL"')) {
      const token = options.arguments[0] ?? '';
      const existing = this.locks.get(key);
      if (existing?.token === token) {
        this.locks.delete(key);
        return 1;
      }
      return 0;
    }
    throw new Error(`Unexpected Lua script: ${script}`);
  }

  async del(key: string) {
    this.locks.delete(key);
    return 1;
  }

  on() {}
  async connect() {
    return this;
  }
}

let activeRedisClient = new FakeRedisLockClient();

void mock.module('redis', () => ({
  createClient: () => activeRedisClient,
}));
void mock.module('node:fs/promises', () => ({
  ...realFsSnapshot,
  statfs: (...args: Parameters<StatFsImpl>) =>
    statfsOverride ? statfsOverride(...args) : realStatfs(...args),
}));
void mock.module('#shared/utils/user-settings-storage-env', () => storageEnv);

const storageUtils = await import('../server/utils/user-settings-storage-utils');
const { rebasePullRequestStack } = await import('../server/utils/pr-stack-rebase-utils');

Object.assign(globalThis, { createError });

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

const tempDirs: string[] = [];
let lockSeq = 0;
const nextLockKey = () => `acme/safeguards#${++lockSeq}`;

afterEach(async () => {
  statfsOverride = null;
  restoreEnv('NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER', originalDriver);
  restoreEnv('NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE', originalBase);
  restoreEnv('NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL', originalRedisUrl);
  activeRedisClient = new FakeRedisLockClient();
  storageUtils.clearCachedUserSettingsStorageAdapterForTesting();
  await Promise.all(
    tempDirs.splice(0).map((dir) => realFsPromises.rm(dir, { recursive: true, force: true }))
  );
});

async function git(cwd: string, ...args: string[]) {
  const result = Bun.spawnSync(['git', ...args], { cwd, stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

async function simpleStackFixture() {
  const cwd = await realFsPromises.mkdtemp(join(tmpdir(), 'gitpulse-stack-guard-test-'));
  tempDirs.push(cwd);
  await git(cwd, 'init', '--quiet', '-b', 'main');
  await git(cwd, 'config', 'user.name', 'Stack fixture');
  await git(cwd, 'config', 'user.email', 'fixture@example.test');
  await git(cwd, 'config', 'commit.gpgsign', 'false');
  await git(cwd, 'config', 'receive.denyCurrentBranch', 'ignore');

  await realFsPromises.writeFile(join(cwd, 'root.txt'), 'v1\n');
  await git(cwd, 'add', '--', 'root.txt');
  await git(cwd, 'commit', '--quiet', '-m', 'Initial');

  await git(cwd, 'switch', '-c', 'layer-1');
  await realFsPromises.writeFile(join(cwd, 'l1.txt'), 'layer-1\n');
  await git(cwd, 'add', '--', 'l1.txt');
  await git(cwd, 'commit', '--quiet', '-m', 'L1 commit');
  const l1Head = await git(cwd, 'rev-parse', 'HEAD');

  await git(cwd, 'switch', 'main');
  await realFsPromises.writeFile(join(cwd, 'trunk.txt'), 'moved\n');
  await git(cwd, 'add', '--', 'trunk.txt');
  await git(cwd, 'commit', '--quiet', '-m', 'Trunk advance');

  return { cwd, l1Head };
}

describe('stack rebase resource bounds', () => {
  test('rejects with 503 before creating a scratch repo when tmpdir has less than 128 MiB free', async () => {
    const { cwd, l1Head } = await simpleStackFixture();
    statfsOverride = (async () => ({
      type: 0,
      bsize: 4096,
      blocks: 100_000,
      bfree: 16_384,
      bavail: 16_384, // 64 MiB < 128 MiB
      files: 1000,
      ffree: 500,
    })) as StatFsImpl;

    await expect(
      rebasePullRequestStack({
        remote: cwd,
        trunk: 'main',
        layers: [
          {
            number: 1,
            state: 'open',
            baseRef: 'main',
            headRef: 'layer-1',
            expectedHeadOid: l1Head,
          },
        ],
        replayMode: 'replay-print',
        stackLockKey: nextLockKey(),
      })
    ).rejects.toMatchObject({
      statusCode: 503,
      statusMessage: 'Insufficient temporary disk space for stack rebase',
    });
  }, 30_000);

  test('warns and proceeds when statfs throws on an unsupported filesystem', async () => {
    const { cwd, l1Head } = await simpleStackFixture();
    statfsOverride = async () => {
      throw new Error('ENOSYS');
    };

    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = await rebasePullRequestStack({
        remote: cwd,
        trunk: 'main',
        layers: [
          {
            number: 1,
            state: 'open',
            baseRef: 'main',
            headRef: 'layer-1',
            expectedHeadOid: l1Head,
          },
        ],
        replayMode: 'replay-print',
        stackLockKey: nextLockKey(),
      });

      expect(result).toEqual({
        ok: true,
        results: [{ number: 1, outcome: 'rebased' }],
      });
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  }, 30_000);

  test('rejects with 504 when the shared 90s rebase deadline is exhausted across git calls', async () => {
    const { cwd, l1Head } = await simpleStackFixture();
    let calls = 0;
    const baseTime = 1_700_000_000_000;
    const nowSpy = spyOn(Date, 'now').mockImplementation(() => {
      calls += 1;
      // First call sets the deadline; once git steps advance, simulate > 90s elapsed.
      return calls <= 2 ? baseTime : baseTime + 91_000;
    });

    try {
      await expect(
        rebasePullRequestStack({
          remote: cwd,
          trunk: 'main',
          layers: [
            {
              number: 1,
              state: 'open',
              baseRef: 'main',
              headRef: 'layer-1',
              expectedHeadOid: l1Head,
            },
          ],
          replayMode: 'replay-print',
          stackLockKey: nextLockKey(),
        })
      ).rejects.toMatchObject({
        statusCode: 504,
        statusMessage: 'Git rebase timed out on the server',
      });
    } finally {
      nowSpy.mockRestore();
    }
  }, 30_000);
});

describe('distributed stack lock', () => {
  test('acquires a Redis lock with 120s TTL and releases it after completing a rebase', async () => {
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER = 'redis';
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE = 'gitpulse:test';
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL = 'redis://localhost:6379';

    const { cwd, l1Head } = await simpleStackFixture();
    const stackLockKey = 'acme/repo#42';

    const result = await rebasePullRequestStack({
      remote: cwd,
      trunk: 'main',
      layers: [
        {
          number: 1,
          state: 'open',
          baseRef: 'main',
          headRef: 'layer-1',
          expectedHeadOid: l1Head,
        },
      ],
      replayMode: 'replay-print',
      stackLockKey,
    });

    expect(result).toEqual({ ok: true, results: [{ number: 1, outcome: 'rebased' }] });
    expect(activeRedisClient.evalCalls.length).toBe(2);
    expect(activeRedisClient.evalCalls[0]?.keys).toEqual([
      `gitpulse:test:stack-rebase-lock:${encodeURIComponent(stackLockKey)}`,
    ]);
    expect(activeRedisClient.evalCalls[0]?.args[1]).toBe('120000');
    expect(activeRedisClient.locks.size).toBe(0);
  }, 30_000);

  test('rejects with 409 when another instance holds the Redis lock for the stack', async () => {
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER = 'redis';
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE = 'gitpulse:test';
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL = 'redis://localhost:6379';

    const { cwd, l1Head } = await simpleStackFixture();
    const stackLockKey = 'acme/repo#99';
    const remoteKey = `gitpulse:test:stack-rebase-lock:${encodeURIComponent(stackLockKey)}`;
    activeRedisClient.locks.set(remoteKey, { token: 'other-replica-token', ttlMs: 120_000 });

    await expect(
      rebasePullRequestStack({
        remote: cwd,
        trunk: 'main',
        layers: [
          {
            number: 1,
            state: 'open',
            baseRef: 'main',
            headRef: 'layer-1',
            expectedHeadOid: l1Head,
          },
        ],
        replayMode: 'replay-print',
        stackLockKey,
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      statusMessage: 'A rebase is already running for this stack',
    });

    // Must not clear the other replica's lock.
    expect(activeRedisClient.locks.get(remoteKey)?.token).toBe('other-replica-token');
  }, 30_000);

  test('warns and falls back to the in-process lock when Redis errors', async () => {
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER = 'redis';
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE = 'gitpulse:test';
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL = 'redis://localhost:6379';
    activeRedisClient.failNext = true;

    const { cwd, l1Head } = await simpleStackFixture();
    const stackLockKey = nextLockKey();
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const options = {
        remote: cwd,
        trunk: 'main',
        layers: [
          {
            number: 1,
            state: 'open' as const,
            baseRef: 'main',
            headRef: 'layer-1',
            expectedHeadOid: l1Head,
          },
        ],
        replayMode: 'replay-print' as const,
        stackLockKey,
      };
      const first = rebasePullRequestStack(options);
      await expect(rebasePullRequestStack(options)).rejects.toMatchObject({
        statusCode: 409,
        statusMessage: 'A rebase is already running for this stack',
      });
      expect((await first).ok).toBe(true);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  }, 30_000);
});
