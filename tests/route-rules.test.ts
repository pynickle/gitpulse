import { beforeAll, expect, test } from 'bun:test';

// The engines under test, at the versions Nuxt and Nitro install: importing them
// here is what lets the assertions mirror production instead of a re-implementation.
import { defu } from 'defu';
import { createRouter as createRadixRouter, toRouteMatcher } from 'radix3';
import { addRoute, createRouter, findAllRoutes } from 'rou3';

import { appLocales, defaultLocaleCode } from '../shared/utils/app-locales';
import { patchEnv, patchGlobals } from './helpers/globals';

/**
 * One `routeRules` object is read by two matchers: Nuxt compiles the keys for
 * rou3 (client and SSR layout selection), Nitro 2 matches them with radix3
 * (headers, prerender, redirects). A key only one of them understands is a
 * silent misconfiguration, so every assertion below runs through both.
 */

type RouteRule = Record<string, unknown>;

const SECURITY_HEADERS = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
};

const NATIVE_LOGIN_HEADERS = {
  ...SECURITY_HEADERS,
  'Cache-Control': 'no-store',
};

interface PathCase {
  path: string;
  appLayout: string | undefined;
  prerender: boolean | undefined;
}

/**
 * Signed-out surfaces carry no `appLayout`: Nuxt falls back to the `default`
 * layout, which is the public shell. Only the dashboard needs a rule to leave it.
 */
const PATH_CASES: PathCase[] = [
  { path: '/', appLayout: undefined, prerender: undefined },
  { path: '/zh-cn', appLayout: undefined, prerender: undefined },
  { path: '/open', appLayout: undefined, prerender: undefined },
  { path: '/zh-cn/open', appLayout: undefined, prerender: undefined },
  { path: '/native-login', appLayout: undefined, prerender: false },
  { path: '/zh-cn/native-login', appLayout: undefined, prerender: false },
  { path: '/dashboard', appLayout: 'dashboard', prerender: undefined },
  { path: '/zh-cn/dashboard', appLayout: 'dashboard', prerender: undefined },
  { path: '/dashboard/settings', appLayout: 'dashboard', prerender: undefined },
  { path: '/zh-cn/dashboard/settings', appLayout: 'dashboard', prerender: undefined },
  { path: '/dashboard/milestones', appLayout: 'dashboard', prerender: undefined },
  { path: '/zh-cn/dashboard/milestones', appLayout: 'dashboard', prerender: undefined },
  // No rule, so no layout: an unmatched path renders the error page, and a
  // non-locale prefix never inherits a locale-prefixed rule.
  { path: '/foo', appLayout: undefined, prerender: undefined },
  { path: '/zh-cn/foo', appLayout: undefined, prerender: undefined },
  { path: '/zzz/dashboard', appLayout: undefined, prerender: undefined },
  { path: '/dashboardx', appLayout: undefined, prerender: undefined },
];

let routeRules: Record<string, RouteRule>;
let resolveWithRou3: (path: string) => RouteRule;
let resolveWithRadix3: (path: string) => RouteRule;

beforeAll(async () => {
  const restoreGlobals = patchGlobals({ defineNuxtConfig: (config: unknown) => config });
  const restoreEnv = patchEnv({ NUXT_AUTH_PERSONAL_MODE_ENABLED: 'true' });
  try {
    const { default: config } = await import('../nuxt.config');
    routeRules = config.routeRules as Record<string, RouteRule>;
  } finally {
    restoreGlobals();
    restoreEnv();
  }

  const rou3Router = createRouter();
  for (const [key, rule] of Object.entries(routeRules)) addRoute(rou3Router, '', key, rule);
  resolveWithRou3 = (path: string) => {
    const matched = findAllRoutes(rou3Router, '', path).map((match) => match.data as RouteRule);
    return defu({}, ...matched.reverse());
  };

  const radixMatcher = toRouteMatcher(createRadixRouter({ routes: routeRules }));
  resolveWithRadix3 = (path: string) => defu({}, ...radixMatcher.matchAll(path).reverse());
});

test('route-rule keys keep wildcards out of the middle of the path', () => {
  for (const key of Object.keys(routeRules)) {
    const segments = key.split('/').filter(Boolean);
    expect(segments.slice(0, -1), key).not.toContain('**');
  }
});

test('every configured locale is covered by an explicit rule', () => {
  for (const locale of appLocales) {
    const prefix = locale.code === defaultLocaleCode ? '' : `/${locale.code}`;
    expect(routeRules[`${prefix}/dashboard`], locale.code).toBeDefined();
    expect(routeRules[`${prefix}/dashboard/**`], locale.code).toBeDefined();
    expect(routeRules[`${prefix}/native-login`], locale.code).toBeDefined();
  }
});

test('signed-out surfaces resolve the public shell and the dashboard resolves its own', () => {
  // Mirrors Nuxt's layout resolution: a route rule wins only when it names a layout.
  const layoutOf = (path: string) => resolveWithRou3(path).appLayout ?? 'default';
  for (const path of [
    '/',
    '/zh-cn',
    '/open',
    '/zh-cn/open',
    '/native-login',
    '/zh-cn/native-login',
  ]) {
    expect(layoutOf(path), path).toBe('default');
  }
  for (const path of ['/dashboard', '/zh-cn/dashboard', '/dashboard/settings']) {
    expect(layoutOf(path), path).toBe('dashboard');
  }
});

test('both matchers resolve the same layout for every path', () => {
  for (const { path, appLayout } of PATH_CASES) {
    expect(resolveWithRou3(path).appLayout, `rou3 ${path}`).toBe(appLayout);
    expect(resolveWithRadix3(path).appLayout, `radix3 ${path}`).toBe(appLayout);
  }
});

test('both matchers resolve the same prerender decision for every path', () => {
  for (const { path, prerender } of PATH_CASES) {
    expect(resolveWithRou3(path).prerender, `rou3 ${path}`).toBe(prerender);
    expect(resolveWithRadix3(path).prerender, `radix3 ${path}`).toBe(prerender);
  }
});

test('all routes inherit global security headers in both matchers', () => {
  for (const path of [
    '/',
    '/zh-cn',
    '/open',
    '/zh-cn/open',
    '/dashboard',
    '/zh-cn/dashboard/settings',
    '/api/user',
    '/_nuxt/app.js',
    '/foo',
  ]) {
    expect(resolveWithRou3(path).headers, `rou3 ${path}`).toEqual(SECURITY_HEADERS);
    expect(resolveWithRadix3(path).headers, `radix3 ${path}`).toEqual(SECURITY_HEADERS);
  }
});

test('native approval routes add no-store without losing global security headers', () => {
  for (const path of ['/native-login', '/zh-cn/native-login']) {
    expect(resolveWithRou3(path).headers, `rou3 ${path}`).toEqual(NATIVE_LOGIN_HEADERS);
    expect(resolveWithRadix3(path).headers, `radix3 ${path}`).toEqual(NATIVE_LOGIN_HEADERS);
  }
});
