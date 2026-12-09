import { describe, expect, test } from 'bun:test';

import { h } from 'vue';

import { compileVue } from './helpers/compile-vue';
import { patchGlobals, saveEnvKeys, setEnvPath } from './helpers/globals';
import { assertHostGitVersion } from './helpers/stack-rebase-fixture';
import { createVueDom } from './helpers/vue-dom';
import { resolveNuxtAliasPath, sanitizeTestEnv } from './preload';

describe('Bun test preload harness', () => {
  test('pins UTC timezone for the test process', () => {
    expect(process.env.TZ).toBe('UTC');
    expect(new Date(0).getTimezoneOffset()).toBe(0);
  });

  test('strips leak-prone host and CI environment variables while preserving unrelated keys', () => {
    const env: Record<string, string | undefined> = {
      PATH: '/usr/bin',
      HOME: '/home/tester',
      NUXT_APP_SECRET: 'secret',
      NUXT_AUTH_PERSONAL_MODE_ENABLED: 'false',
      NITRO_PRESET: 'vercel',
      REDIS_URL: 'redis://localhost:6379',
      UPSTASH_REDIS_REST_URL: 'https://upstash.test',
      KV_REST_API_TOKEN: 'token',
      VERCEL: '1',
      VERCEL_ENV: 'production',
      GITHUB_ACTIONS: 'true',
      GH_TOKEN: 'ghp_123',
      RUNNER_TEMP: '/tmp',
      GIT_CONFIG_GLOBAL: '/etc/gitconfig',
      AUTH_PERSONAL_PASSWORD: 'pw',
      CI: 'true',
    };

    sanitizeTestEnv(env);

    expect(env).toEqual({
      PATH: '/usr/bin',
      HOME: '/home/tester',
      TZ: 'UTC',
    });
  });

  test('resolves #shared, #server, and ~ aliases to repository source files', () => {
    expect(resolveNuxtAliasPath('#shared/utils/env-boolean')).toEndWith('env-boolean.ts');
    expect(resolveNuxtAliasPath('#shared/data/theme-palette.json')).toEndWith('theme-palette.json');
    expect(resolveNuxtAliasPath('#server/utils/csrf-utils')).toEndWith('csrf-utils.ts');
    expect(resolveNuxtAliasPath('~/utils/csrf')).toEndWith('csrf.ts');
    expect(resolveNuxtAliasPath('node:path')).toBeNull();
  });

  test('assertHostGitVersion surfaces actionable diagnostics when git is missing or outdated', () => {
    expect(() =>
      assertHostGitVersion(() => {
        throw Object.assign(new Error('Executable not found in $PATH: "git"'), { code: 'ENOENT' });
      })
    ).toThrow(/git >= 2\.40 on PATH.*Executable not found/);

    expect(() =>
      assertHostGitVersion(() => ({
        exitCode: 0,
        stdout: 'git version 2.39.4\n',
        stderr: '',
      }))
    ).toThrow(/git >= 2\.40 on PATH.*2\.39\.4.*Upgrade Git/);
  });

  test('imports modules through #shared and ~/ aliases without per-file mock.module shims', async () => {
    const envMod = await import('#shared/utils/env-boolean');
    expect(envMod.normalizeEnvBoolean('true', false)).toBe(true);
    expect(envMod.normalizeEnvBoolean('false', true)).toBe(false);
  });

  test('caches compiled Vue SFC factories while isolating per-call module bindings', async () => {
    const iconA = { render: () => h('span', { 'data-icon': 'a' }) };
    const iconB = { render: () => h('span', { 'data-icon': 'b' }) };
    const CompA = await compileVue('app/components/ui/LoadingIcon.vue', {
      '@lucide/vue': { RefreshCwIcon: iconA },
    });
    const CompB = await compileVue('app/components/ui/LoadingIcon.vue', {
      '@lucide/vue': { RefreshCwIcon: iconB },
    });

    const dom = createVueDom();
    try {
      const mountA = dom.mount(CompA);
      const mountB = dom.mount(CompB);
      expect(mountA.root.querySelector('[data-icon="a"]')).not.toBeNull();
      expect(mountA.root.querySelector('[data-icon="b"]')).toBeNull();
      expect(mountB.root.querySelector('[data-icon="b"]')).not.toBeNull();
      expect(mountB.root.querySelector('[data-icon="a"]')).toBeNull();
    } finally {
      await dom.cleanup();
    }
  });

  test('patchGlobals and saveEnvKeys restore absent and present properties cleanly', () => {
    const target: Record<string, unknown> = { existing: 'before' };
    const restore = patchGlobals({ existing: 'after', added: 42 }, target);
    expect(target.existing).toBe('after');
    expect(target.added).toBe(42);
    restore();
    expect(target.existing).toBe('before');
    expect('added' in target).toBe(false);

    const originalPath = process.env.PATH ?? process.env.Path;
    const restorePath = saveEnvKeys('PATH');
    setEnvPath('/tmp/test-only-path');
    expect(process.env.PATH ?? process.env.Path).toBe('/tmp/test-only-path');
    restorePath();
    expect(process.env.PATH ?? process.env.Path).toBe(originalPath);
  });
});
