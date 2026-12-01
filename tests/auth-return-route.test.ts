import { describe, expect, mock, test } from 'bun:test';

const authReturnRoute = await import('../shared/utils/auth-return-route');
void mock.module('#shared/utils/auth-return-route', () => authReturnRoute);
const routeAdmission = await import('../shared/utils/route-admission');
void mock.module('#shared/utils/route-admission', () => routeAdmission);
const { normalizeAuthReturnTo, withAppBase } = authReturnRoute;

describe('normalizeAuthReturnTo', () => {
  test('keeps an internal open target with its query and hash', () => {
    expect(
      normalizeAuthReturnTo('/open?url=https%3A%2F%2Fgithub.com%2Fowner%2Frepo%2Fpull%2F7#diff')
    ).toBe('/open?url=https%3A%2F%2Fgithub.com%2Fowner%2Frepo%2Fpull%2F7#diff');
  });

  test('accepts localized internal routes', () => {
    expect(normalizeAuthReturnTo('/zh-cn/open?url=https%3A%2F%2Fgithub.com%2Fowner%2Frepo')).toBe(
      '/zh-cn/open?url=https%3A%2F%2Fgithub.com%2Fowner%2Frepo'
    );
  });

  test('rejects external and protocol-relative URLs', () => {
    expect(normalizeAuthReturnTo('https://evil.example/steal')).toBeNull();
    expect(normalizeAuthReturnTo('//evil.example/steal')).toBeNull();
  });

  test('rejects auth and API paths as return targets', () => {
    expect(normalizeAuthReturnTo('/auth/github')).toBeNull();
    expect(normalizeAuthReturnTo('/api/settings')).toBeNull();
  });

  test('rejects return targets containing control characters', () => {
    // Surrounding whitespace is trimmed before the check, so only interior control characters
    // reach the pattern; these are the cases that must be rejected outright.
    expect(normalizeAuthReturnTo('/dash\nboard')).toBeNull();
    expect(normalizeAuthReturnTo('/dashboard\u0000')).toBeNull();
    expect(normalizeAuthReturnTo('/dash\u001fboard')).toBeNull();
    expect(normalizeAuthReturnTo('/dashboard\u007f')).toBeNull();
    expect(normalizeAuthReturnTo('/dash%00board')).toBeNull();
    expect(normalizeAuthReturnTo('/dash%0Aboard')).toBeNull();
    expect(normalizeAuthReturnTo('/dash%7Fboard')).toBeNull();
  });

  test('normalizes surrounding whitespace instead of rejecting it', () => {
    expect(normalizeAuthReturnTo('/dashboard\n')).toBe('/dashboard');
    expect(normalizeAuthReturnTo('  /dashboard  ')).toBe('/dashboard');
  });

  test('rejects encoded external paths and malformed values without throwing', () => {
    expect(normalizeAuthReturnTo('/%2fexample.com')).toBeNull();
    expect(normalizeAuthReturnTo('/%5cexample.com')).toBeNull();
    expect(normalizeAuthReturnTo('/\ud800')).toBeNull();
    expect(normalizeAuthReturnTo(['/dashboard'])).toBeNull();
  });

  test('keeps configured base paths in OAuth navigation', () => {
    expect(withAppBase('/open?url=target', '/')).toBe('/open?url=target');
    expect(withAppBase('/open?url=target', '/gitpulse/')).toBe('/gitpulse/open?url=target');
    expect(withAppBase('/auth/github', '/gitpulse/')).toBe('/gitpulse/auth/github');
  });

  test('keeps the requested page when the real auth middleware sends a visitor to sign in', async () => {
    const globals = globalThis as unknown as Record<string, unknown>;
    const replacements = {
      defineNuxtRouteMiddleware: (handler: unknown) => handler,
      useUserSession: () => ({ loggedIn: { value: false } }),
      useLocalePath: () => (path: string) => path,
      navigateTo: (target: unknown) => target,
    };
    const originals = Object.fromEntries(
      Object.keys(replacements).map((key) => [key, globals[key]])
    );

    Object.assign(globals, replacements);
    try {
      const { default: middleware } = await import('../app/middleware/auth.global');
      const fullPath = '/open?url=https%3A%2F%2Fgithub.com%2Fowner%2Frepo%2Fpull%2F7';
      const visit = middleware as unknown as (to: unknown) => unknown;
      const result = await visit({
        path: '/open',
        fullPath,
        matched: [{ path: '/open' }],
      });

      expect(result).toEqual({ path: '/', query: { returnTo: fullPath } });
      expect(
        await visit({ path: '/xyz-nope', fullPath: '/xyz-nope', matched: [] })
      ).toBeUndefined();
      expect(
        await visit({ path: '/zh-cn', fullPath: '/zh-cn', matched: [{ path: '/zh-cn' }] })
      ).toBeUndefined();
    } finally {
      Object.assign(globals, originals);
    }
  });

  test('lets a signed-out visitor open the app sign-in page', async () => {
    const globals = globalThis as unknown as Record<string, unknown>;
    const replacements = {
      defineNuxtRouteMiddleware: (handler: unknown) => handler,
      useUserSession: () => ({ loggedIn: { value: false } }),
      useLocalePath: () => (path: string) => path,
      navigateTo: (target: unknown) => target,
    };
    const originals = Object.fromEntries(
      Object.keys(replacements).map((key) => [key, globals[key]])
    );

    Object.assign(globals, replacements);
    try {
      const { default: middleware } = await import('../app/middleware/auth.global');
      const visit = middleware as unknown as (to: unknown) => unknown;

      expect(
        await visit({
          path: '/native-login',
          fullPath: '/native-login?id=1',
          matched: [{ path: '/native-login' }],
        })
      ).toBeUndefined();
      expect(
        await visit({
          path: '/zh-cn/native-login',
          fullPath: '/zh-cn/native-login?id=1',
          matched: [{ path: '/zh-cn/native-login' }],
        })
      ).toBeUndefined();
    } finally {
      Object.assign(globals, originals);
    }
  });
});
