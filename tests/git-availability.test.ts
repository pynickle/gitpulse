import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as gitAvailability from '../server/utils/git-availability';
import { patchGlobals, saveEnvKeys, setEnvPath } from './helpers/globals';
import { assertHostGitVersion } from './helpers/stack-rebase-fixture';

const restoreModuleGlobals = patchGlobals({
  createError: (input: unknown) => Object.assign(new Error(), input),
  defineNitroPlugin: <T>(plugin: T) => plugin,
});

const { registerGitAvailabilityPlugin } = await import('../server/plugins/git-availability');

let restorePath: (() => void) | null = null;
let restoreRuntimeConfig: (() => void) | null = null;

/** The flag lives in runtimeConfig; the probe reads it on every call. */
function setGitEnabled(value: string | boolean | undefined) {
  restoreRuntimeConfig?.();
  restoreRuntimeConfig = patchGlobals({
    useRuntimeConfig: () => ({
      gitpulse: value === undefined ? {} : { gitEnabled: value },
    }),
  });
}

beforeEach(() => {
  restorePath = saveEnvKeys('PATH');
  gitAvailability.resetGitAvailabilityForTesting();
  setGitEnabled('true');
});

afterEach(() => {
  restorePath?.();
  restorePath = null;
  restoreRuntimeConfig?.();
  restoreRuntimeConfig = null;
  gitAvailability.resetGitAvailabilityForTesting();
});

afterAll(() => {
  restoreModuleGlobals();
});

describe('git availability', () => {
  test('reports the Git (>= 2.40) on this host as available', async () => {
    assertHostGitVersion();
    const availability = await gitAvailability.resolveGitAvailability();

    expect(availability).toEqual({ available: true });
  });

  test('answers with a reason instead of throwing when the host has no Git', async () => {
    setEnvPath(join(tmpdir(), 'gitpulse-no-git-on-this-host'));

    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const availability = await gitAvailability.resolveGitAvailability();
      expect(availability).toEqual({ available: false, reason: 'git_missing' });
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('spawns Git once and serves the answer from memory afterwards', async () => {
    setEnvPath(join(tmpdir(), 'gitpulse-no-git-on-this-host'));
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await gitAvailability.resolveGitAvailability();
    } finally {
      warnSpy.mockRestore();
    }

    // Restoring PATH would change a fresh probe, not the cached one.
    restorePath?.();
    restorePath = saveEnvKeys('PATH');

    expect(await gitAvailability.resolveGitAvailability()).toEqual({
      available: false,
      reason: 'git_missing',
    });
  });

  test('reports the capability as switched off, and never reaches for Git', async () => {
    setGitEnabled('false');
    setEnvPath(join(tmpdir(), 'gitpulse-no-git-on-this-host'));

    expect(await gitAvailability.resolveGitAvailability()).toEqual({
      available: false,
      reason: 'disabled',
    });
  });

  test('treats only an explicit off as off, so a deployment that never set the flag keeps Git', () => {
    for (const value of [undefined, '', 'true', 'yes', 'maybe']) {
      setGitEnabled(value);
      expect(gitAvailability.resolveGitEnabled()).toBe(true);
    }
    setGitEnabled('false');
    expect(gitAvailability.resolveGitEnabled()).toBe(false);
  });

  test('deduplicates concurrent probes on cold start', async () => {
    const [first, second] = await Promise.all([
      gitAvailability.resolveGitAvailability(),
      gitAvailability.resolveGitAvailability(),
    ]);

    expect(first).toEqual({ available: true });
    expect(second).toEqual({ available: true });
  });

  test('requires Git 2.40 or newer for stack rebase plumbing', () => {
    expect(
      gitAvailability.isSupportedGitVersion(gitAvailability.parseGitVersion('git version 2.39.5'))
    ).toBe(false);
    expect(
      gitAvailability.isSupportedGitVersion(gitAvailability.parseGitVersion('git version 2.40.0'))
    ).toBe(true);
    expect(
      gitAvailability.isSupportedGitVersion(gitAvailability.parseGitVersion('git version 2.47.3'))
    ).toBe(true);
    expect(
      gitAvailability.isSupportedGitVersion(
        gitAvailability.parseGitVersion('git version 2.56.0.windows.3')
      )
    ).toBe(true);
    expect(gitAvailability.isSupportedGitVersion(null)).toBe(false);
  });

  test('detects the git replay strategy from help output', () => {
    expect(
      gitAvailability.detectGitReplayModeFromHelp(
        'usage: git replay [--onto=<newbase>] [--ref-action=<mode>] <revision-range>'
      )
    ).toBe('replay-print');
    expect(
      gitAvailability.detectGitReplayModeFromHelp(
        'usage: (EXPERIMENTAL!) git replay --onto=<newbase> <revision-range>'
      )
    ).toBe('replay-legacy');
    expect(gitAvailability.detectGitReplayModeFromHelp("git: 'replay' is not a git command.")).toBe(
      'per-patch'
    );
  });
});

describe('the route gate', () => {
  const event = {} as never;

  test('answers not found on a deployment that switched the capability off', async () => {
    setGitEnabled('false');

    await expect(gitAvailability.assertGitAvailable(event)).rejects.toThrow(
      expect.objectContaining({ statusCode: 404 })
    );
  });

  test('answers that Git is required when the capability is on but the host has none', async () => {
    gitAvailability.setGitAvailable(false);

    await expect(gitAvailability.assertGitAvailable(event)).rejects.toThrow(
      expect.objectContaining({ statusCode: 503 })
    );
  });

  test('lets the request through on a host that has Git', async () => {
    gitAvailability.setGitAvailable(true);

    await expect(gitAvailability.assertGitAvailable(event)).resolves.toBeUndefined();
  });
});

describe('git availability plugin', () => {
  test('schedules an unrefed 15-minute cleanup interval when Git is available and clears it on close', async () => {
    gitAvailability.setGitAvailable(true);

    const closeCallbacks: Array<() => void> = [];
    const cleanupSpy = mock(() => {});
    const unrefSpy = mock(() => {});
    const fakeTimer = { unref: unrefSpy } as unknown as ReturnType<typeof setInterval>;
    const setIntervalSpy = spyOn(globalThis, 'setInterval').mockImplementation(() => fakeTimer);
    const clearIntervalSpy = spyOn(globalThis, 'clearInterval').mockImplementation(() => {});

    try {
      await registerGitAvailabilityPlugin(
        {
          hooks: {
            hook(name, callback) {
              if (name === 'close') closeCallbacks.push(callback);
            },
          },
        },
        { cleanupStaleTempDirs: cleanupSpy }
      );

      expect(cleanupSpy).toHaveBeenCalledTimes(1);
      expect(setIntervalSpy).toHaveBeenCalledTimes(1);
      expect(setIntervalSpy.mock.calls[0]?.[1]).toBe(15 * 60_000);
      expect(unrefSpy).toHaveBeenCalledTimes(1);
      expect(closeCallbacks.length).toBe(1);

      closeCallbacks[0]?.();
      expect(clearIntervalSpy).toHaveBeenCalledWith(fakeTimer);
    } finally {
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
    }
  });

  test('does not schedule a periodic cleanup interval when Git is disabled', async () => {
    setGitEnabled('false');

    const cleanupSpy = mock(() => {});
    const setIntervalSpy = spyOn(globalThis, 'setInterval');
    try {
      await registerGitAvailabilityPlugin(
        {
          hooks: {
            hook() {},
          },
        },
        { cleanupStaleTempDirs: cleanupSpy }
      );

      expect(cleanupSpy).toHaveBeenCalledTimes(1);
      expect(setIntervalSpy).not.toHaveBeenCalled();
    } finally {
      setIntervalSpy.mockRestore();
    }
  });
});
