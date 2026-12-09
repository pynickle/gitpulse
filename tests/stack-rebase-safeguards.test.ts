import { afterAll, afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { mkdtemp, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createError } from 'h3';

import { patchEnv, patchGlobals } from './helpers/globals';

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

const realRedis = await import('redis');
void mock.module('redis', () => ({
  ...realRedis,
  createClient: () => activeRedisClient,
}));

const storageUtils = await import('../server/utils/user-settings-storage-utils');
const { cleanupStaleStackRebaseTempDirs, rebasePullRequestStack } =
  await import('../server/utils/pr-stack-rebase-utils');

const restoreGlobals = patchGlobals({ createError });
let restoreEnv: (() => void) | null = null;
const tempDirs: string[] = [];
let lockSeq = 0;

const VALID_OID = 'a'.repeat(40);
const nextLockKey = () => `acme/safeguards#${++lockSeq}`;

const sampleOptions = (stackLockKey = nextLockKey()) => ({
  remote: 'https://github.com/acme/repo.git',
  trunk: 'main',
  layers: [
    {
      number: 1,
      state: 'open' as const,
      baseRef: 'main',
      headRef: 'layer-1',
      expectedHeadOid: VALID_OID,
    },
  ],
  replayMode: 'replay-print' as const,
  stackLockKey,
});

afterEach(async () => {
  restoreEnv?.();
  restoreEnv = null;
  activeRedisClient = new FakeRedisLockClient();
  storageUtils.clearCachedUserSettingsStorageAdapterForTesting();
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true, maxRetries: 3 }))
  );
});

afterAll(() => {
  void mock.module('redis', () => realRedis);
  restoreGlobals();
});

describe('stack rebase resource bounds', () => {
  test('rejects with 503 before creating a scratch repo when tmpdir has less than 128 MiB free', async () => {
    const execGit = mock(async () => ({ stdout: '' }));

    await expect(
      rebasePullRequestStack(sampleOptions(), {
        statfs: (async () => ({
          type: 0,
          bsize: 4096,
          blocks: 100_000,
          bfree: 16_384,
          bavail: 16_384, // 64 MiB < 128 MiB
          files: 1000,
          ffree: 500,
        })) as never,
        execGit,
      })
    ).rejects.toMatchObject({
      statusCode: 503,
      statusMessage: 'Insufficient temporary disk space for stack rebase',
    });
    expect(execGit).not.toHaveBeenCalled();
  });

  test('warns and proceeds when statfs throws on an unsupported filesystem', async () => {
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    const execGit = mock(async (args: string[]) => {
      if (args[0] === 'rev-parse') return { stdout: `${VALID_OID}\n${VALID_OID}\n` };
      return { stdout: '' };
    });

    try {
      const result = await rebasePullRequestStack(sampleOptions(), {
        statfs: async () => {
          throw new Error('ENOSYS');
        },
        execGit,
      });

      expect(result).toEqual({
        ok: true,
        results: [{ number: 1, outcome: 'current' }],
      });
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('rejects with 504 when the shared 90s rebase deadline is exhausted across git calls', async () => {
    let calls = 0;
    const baseTime = 1_700_000_000_000;
    const now = () => {
      calls += 1;
      // First call sets the deadline; second call runs `git init`; third call exceeds 90s.
      return calls <= 2 ? baseTime : baseTime + 91_000;
    };

    await expect(
      rebasePullRequestStack(sampleOptions(), {
        now,
        execGit: async () => ({ stdout: '' }),
      })
    ).rejects.toMatchObject({
      statusCode: 504,
      statusMessage: 'Git rebase timed out on the server',
    });
  });

  test('answers 503 when Git is missing on the server (ENOENT)', async () => {
    await expect(
      rebasePullRequestStack(sampleOptions(), {
        execGit: async () => {
          throw Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' });
        },
      })
    ).rejects.toMatchObject({
      statusCode: 503,
      statusMessage: 'Stack rebase requires Git on the server',
    });
  });
});

describe('in-process and distributed stack locking', () => {
  function configureRedisEnv() {
    restoreEnv?.();
    restoreEnv = patchEnv({
      NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER: 'redis',
      NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE: 'gitpulse:test',
      NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL: 'redis://localhost:6379',
    });
  }

  test('rejects a concurrent in-process rebase on the same stackLockKey with 409', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const options = sampleOptions();

    const first = rebasePullRequestStack(options, {
      run: async () => {
        await gate;
        return { ok: true, results: [{ number: 1, outcome: 'rebased' }] };
      },
    });
    await expect(
      rebasePullRequestStack(options, {
        run: async () => ({ ok: true, results: [] }),
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      statusMessage: 'A rebase is already running for this stack',
    });

    release();
    expect((await first).ok).toBe(true);
  });

  test('acquires a Redis lock with 120s TTL and releases it after completing a rebase', async () => {
    configureRedisEnv();
    const stackLockKey = 'acme/repo#42';

    const result = await rebasePullRequestStack(sampleOptions(stackLockKey), {
      run: async () => ({ ok: true, results: [{ number: 1, outcome: 'rebased' }] }),
    });

    expect(result).toEqual({ ok: true, results: [{ number: 1, outcome: 'rebased' }] });
    expect(activeRedisClient.evalCalls.length).toBe(2);
    expect(activeRedisClient.evalCalls[0]?.keys).toEqual([
      `gitpulse:test:stack-rebase-lock:${encodeURIComponent(stackLockKey)}`,
    ]);
    expect(activeRedisClient.evalCalls[0]?.args[1]).toBe('120000');
    expect(activeRedisClient.locks.size).toBe(0);
  });

  test('rejects with 409 when another instance holds the Redis lock for the stack', async () => {
    configureRedisEnv();
    const stackLockKey = 'acme/repo#99';
    const remoteKey = `gitpulse:test:stack-rebase-lock:${encodeURIComponent(stackLockKey)}`;
    activeRedisClient.locks.set(remoteKey, { token: 'other-replica-token', ttlMs: 120_000 });

    const run = mock(async () => ({ ok: true, results: [] }));
    await expect(
      rebasePullRequestStack(sampleOptions(stackLockKey), { run })
    ).rejects.toMatchObject({
      statusCode: 409,
      statusMessage: 'A rebase is already running for this stack',
    });

    expect(run).not.toHaveBeenCalled();
    // Must not clear the other replica's lock.
    expect(activeRedisClient.locks.get(remoteKey)?.token).toBe('other-replica-token');
  });

  test('warns and falls back to the in-process lock when Redis errors', async () => {
    configureRedisEnv();
    activeRedisClient.failNext = true;

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const options = sampleOptions();
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const first = rebasePullRequestStack(options, {
        run: async () => {
          await gate;
          return { ok: true, results: [{ number: 1, outcome: 'rebased' }] };
        },
      });
      await expect(
        rebasePullRequestStack(options, {
          run: async () => ({ ok: true, results: [] }),
        })
      ).rejects.toMatchObject({
        statusCode: 409,
        statusMessage: 'A rebase is already running for this stack',
      });
      release();
      expect((await first).ok).toBe(true);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});

describe('stale stack rebase temp directory cleanup', () => {
  test('removes only stale gitpulse-stack-* directories inside the given root', async () => {
    const isolatedRoot = await mkdtemp(join(tmpdir(), 'gitpulse-cleanup-root-'));
    tempDirs.push(isolatedRoot);
    const staleDir = await mkdtemp(join(isolatedRoot, 'gitpulse-stack-stale-'));
    const freshDir = await mkdtemp(join(isolatedRoot, 'gitpulse-stack-fresh-'));
    const unrelatedDir = await mkdtemp(join(isolatedRoot, 'unrelated-stale-'));

    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000);
    await utimes(staleDir, twoHoursAgo, twoHoursAgo);
    await utimes(unrelatedDir, twoHoursAgo, twoHoursAgo);

    await cleanupStaleStackRebaseTempDirs(3_600_000, isolatedRoot);

    await expect(stat(staleDir)).rejects.toThrow();
    expect((await stat(freshDir)).isDirectory()).toBe(true);
    expect((await stat(unrelatedDir)).isDirectory()).toBe(true);
  });

  test('defaults to a 15-minute expiration threshold inside the given root', async () => {
    const isolatedRoot = await mkdtemp(join(tmpdir(), 'gitpulse-cleanup-root-'));
    tempDirs.push(isolatedRoot);
    const staleDir = await mkdtemp(join(isolatedRoot, 'gitpulse-stack-default-stale-'));
    const recentDir = await mkdtemp(join(isolatedRoot, 'gitpulse-stack-default-recent-'));

    const twentyMinutesAgo = new Date(Date.now() - 20 * 60_000);
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000);
    await utimes(staleDir, twentyMinutesAgo, twentyMinutesAgo);
    await utimes(recentDir, fiveMinutesAgo, fiveMinutesAgo);

    await cleanupStaleStackRebaseTempDirs(undefined, isolatedRoot);

    await expect(stat(staleDir)).rejects.toThrow();
    expect((await stat(recentDir)).isDirectory()).toBe(true);
  });
});
