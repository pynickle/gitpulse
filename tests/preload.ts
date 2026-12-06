import { mock } from 'bun:test';
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REPO_ROOT = resolve(import.meta.dir, '..');

const ALIAS_ROOTS: ReadonlyArray<readonly [prefix: string, relativeDir: string]> = [
  ['#shared/', 'shared'],
  ['#server/', 'server'],
  ['~/', 'app'],
  ['@/', 'app'],
];

const PRELOAD_ALIAS_SCOPES: ReadonlyArray<readonly [prefix: string, relativeDir: string]> = [
  ['#shared/utils', 'shared/utils'],
  ['#shared/types', 'shared/types'],
  ['#shared/data', 'shared/data'],
  ['#server/utils', 'server/utils'],
  ['~/utils', 'app/utils'],
  ['~/composables', 'app/composables'],
];

const RESOLVE_SUFFIXES = [
  '',
  '.ts',
  '.mts',
  '.js',
  '.mjs',
  '.json',
  '/index.ts',
  '/index.mts',
  '/index.js',
];

const STRIPPED_ENV_PATTERNS = [
  /^NUXT_/i,
  /^NITRO_/i,
  /^REDIS_/i,
  /^UPSTASH_REDIS_/i,
  /^KV_/i,
  /^VERCEL(?:_|$)/i,
  /^GITHUB_/i,
  /^GH_/i,
  /^RUNNER_/i,
  /^GIT_/i,
  /^AUTH_PERSONAL_/i,
  /^CI$/i,
];

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function resolveNuxtAliasPath(specifier: string, repoRoot = REPO_ROOT): string | null {
  for (const [prefix, relativeDir] of ALIAS_ROOTS) {
    if (!specifier.startsWith(prefix)) continue;
    const base = resolve(repoRoot, relativeDir, specifier.slice(prefix.length));
    for (const suffix of RESOLVE_SUFFIXES) {
      const candidate = `${base}${suffix}`;
      if (isFile(candidate)) return candidate;
    }
    return null;
  }
  return null;
}

export function sanitizeTestEnv(env: Record<string, string | undefined> = process.env): void {
  for (const key of Object.keys(env)) {
    if (STRIPPED_ENV_PATTERNS.some((pattern) => pattern.test(key))) {
      delete env[key];
    }
  }
  env.TZ = 'UTC';
}

function registerExtensionlessAliases(repoRoot = REPO_ROOT): void {
  const walk = (dir: string, prefix: string, relative: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const nextRelative = relative ? `${relative}/${entry.name}` : entry.name;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, prefix, nextRelative);
      } else if (/\.(?:ts|mts|js|mjs|json)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
        const noExt = nextRelative.replace(/\.(?:ts|mts|js|mjs)$/, '');
        void mock.module(`${prefix}/${noExt}`, () => import(fullPath));
        if (noExt.endsWith('/index')) {
          void mock.module(`${prefix}/${noExt.slice(0, -'/index'.length)}`, () => import(fullPath));
        }
      }
    }
  };

  for (const [prefix, relativeDir] of PRELOAD_ALIAS_SCOPES) {
    walk(resolve(repoRoot, relativeDir), prefix, '');
  }
}

sanitizeTestEnv();

// Bun's runtime `onResolve` skips extensionless bare specifiers (such as
// `#shared/utils/foo` or `~/utils/bar`), so pair `onResolve` (for extensioned
// alias imports) with lazy `mock.module` registrations (for extensionless ones).
registerExtensionlessAliases();

Bun.plugin({
  name: 'gitpulse-nuxt-aliases',
  setup(build) {
    build.onResolve({ filter: /^(?:#shared|#server|~|@)\// }, ({ path }) => {
      const resolved = resolveNuxtAliasPath(path);
      return resolved ? { path: resolved } : undefined;
    });
  },
});
