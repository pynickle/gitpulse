import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import type { NuxtPage } from '@nuxt/schema';

import { isDashboardRouteShapeAdmissible } from '../app/utils/navigationEntryRouting';
import { collectPagePaths, withLocalePrefixes } from '../modules/route-table';
import { DEFAULT_AUTH_RETURN_PATH } from '../shared/utils/auth-return-route';
import { admitAuthReturnTo } from '../shared/utils/route-admission';
import { createRouteMatcher } from '../shared/utils/route-matcher';
import { patchEnv, patchGlobals } from './helpers/globals';
import { normalizeQuery } from './helpers/normalize-query';

const PAGES_DIR = resolve(import.meta.dir, '../app/pages');

function toNuxtRoutePath(relativeVuePath: string): string {
  const withoutExt = relativeVuePath.replaceAll('\\', '/').replace(/\.vue$/, '');
  const segments = withoutExt.split('/').map((segment) => {
    if (/^\[\.\.\.(.+)\]$/.test(segment)) {
      return `:${segment.slice(4, -1)}(.*)*`;
    }
    return segment.replace(/\[([^\]]+)\]/g, ':$1');
  });
  if (segments.at(-1) === 'index') segments.pop();
  return segments.length === 0 ? '/' : `/${segments.join('/')}`;
}

function scanNuxtPages(dir = PAGES_DIR): NuxtPage[] {
  const pages: NuxtPage[] = [];
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name.endsWith('.vue')) {
        pages.push({ path: toNuxtRoutePath(relative(PAGES_DIR, fullPath)), file: fullPath });
      }
    }
  };
  walk(dir);
  return pages;
}

const routeTablePaths = withLocalePrefixes(collectPagePaths(scanNuxtPages()));
const match = createRouteMatcher(routeTablePaths);

function admit(returnTo: string) {
  return admitAuthReturnTo(returnTo, match, DEFAULT_AUTH_RETURN_PATH);
}

test('staticRoutes leaves unknown paths unmatched and dashboard children for the shape check', async () => {
  const restoreGlobals = patchGlobals({ defineNuxtConfig: (config: unknown) => config });
  const restoreEnv = patchEnv({ NUXT_AUTH_PERSONAL_MODE_ENABLED: 'true' });
  try {
    const { default: config } = await import('../nuxt.config');
    expect(config.experimental?.staticRoutes).toBe(true);
  } finally {
    restoreGlobals();
    restoreEnv();
  }

  // A root catch-all would disable early404, so every path would load the app.
  for (const path of routeTablePaths) {
    expect(path).not.toContain(':');
    expect(path).not.toContain('*');
  }

  expect(match('/xyz-nope').matchedCount).toBe(0);
  expect(match('/dashboard/wiki').matchedCount).toBeGreaterThan(0);
  expect(
    isDashboardRouteShapeAdmissible({
      path: '/dashboard/wiki',
      query: normalizeQuery(),
    })
  ).toBe(false);
  expect(
    isDashboardRouteShapeAdmissible({
      path: '/dashboard/wiki',
      query: normalizeQuery({ repo: 'octo/repo' }),
    })
  ).toBe(true);
});

test('the derived page table admits localized session surfaces and rejects unknown paths', () => {
  expect(routeTablePaths.length).toBeGreaterThan(0);
  expect(admit('/open?url=https%3A%2F%2Fgithub.com%2Fowner%2Frepo')).toBe(
    '/open?url=https%3A%2F%2Fgithub.com%2Fowner%2Frepo'
  );
  expect(admit('/zh-cn/dashboard')).toBe('/zh-cn/dashboard');
  expect(admit('/dashboard/wiki')).toBe('/dashboard/wiki');
  expect(admit('/xyz-nope')).toBe('/dashboard');
  expect(admit('/zh-cn')).toBe('/dashboard');
  expect(admit('/sitemap.xml')).toBe('/dashboard');
});
