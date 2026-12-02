import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { spawn } from 'bun';
import { createError, toWebHandler, useSession } from 'h3';
import { createStorage } from 'unstorage';
import fsDriver from 'unstorage/drivers/fs-lite';

import * as authReturn from '../shared/utils/auth-return-route';
import * as envBoolean from '../shared/utils/env-boolean';
import * as env from '../shared/utils/user-settings-storage-env';
import { createNativeLoginTestHandler } from './fixtures/native-login-server';
void mock.module('#shared/utils/user-settings-storage-env', () => env);
void mock.module('#shared/utils/auth-return-route', () => authReturn);
void mock.module('#shared/utils/env-boolean', () => envBoolean);
const { clearCachedUserSettingsStorageAdapterForTesting } =
  await import('../server/utils/user-settings-storage-utils');
const { clearAuthRateLimitStateForTesting } = await import('../server/utils/auth-rate-limit-utils');
const { clearNativeLoginSweepStateForTesting } =
  await import('../server/utils/native-login-handoff');

const sessionSecret = 'native-test-app-secret-at-least-32-characters';
const origin = 'https://gitpulse.test';
const verifier = 'a'.repeat(43);
const original = {
  useRuntimeConfig: globalThis.useRuntimeConfig,
  useStorage: globalThis.useStorage,
  getUserSession: globalThis.getUserSession,
  setUserSession: globalThis.setUserSession,
  createError: globalThis.createError,
};
let handle: ReturnType<typeof toWebHandler>;
let directory: string;
const originalBase = process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE;
const originalDriver = process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER;
const originalAppSecret = process.env.NUXT_APP_SECRET;

beforeEach(async () => {
  globalThis.createError = createError;
  directory = await mkdtemp(join(tmpdir(), 'gitpulse-native-login-'));
  process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER = 'fs';
  process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE = directory;
  process.env.NUXT_APP_SECRET = sessionSecret;
  const storage = createStorage({ driver: fsDriver({ base: directory }) });
  globalThis.useStorage = (() => storage) as typeof useStorage;
  globalThis.useRuntimeConfig = (() => ({
    app: { baseURL: '/' },
    appSecret: sessionSecret,
    gitpulseAuth: { personalModeEnabled: false, githubOAuthEnabled: true, tokenEnabled: true },
  })) as typeof useRuntimeConfig;
  globalThis.getUserSession = (async (event) => {
    const session = await useSession(event, { password: sessionSecret });
    return { ...session.data, id: session.id };
  }) as typeof getUserSession;
  globalThis.setUserSession = (async (event, data, config) => {
    const session = await useSession(event, { password: sessionSecret, ...config });
    await session.update(data);
    return session.data;
  }) as typeof setUserSession;
  clearCachedUserSettingsStorageAdapterForTesting();
  clearAuthRateLimitStateForTesting();
  clearNativeLoginSweepStateForTesting();
  handle = await createNativeLoginTestHandler();
});

afterEach(async () => {
  Object.assign(globalThis, original);
  clearCachedUserSettingsStorageAdapterForTesting();
  clearAuthRateLimitStateForTesting();
  clearNativeLoginSweepStateForTesting();
  if (originalBase === undefined) delete process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE;
  else process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE = originalBase;
  if (originalDriver === undefined) delete process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER;
  else process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER = originalDriver;
  if (originalAppSecret === undefined) delete process.env.NUXT_APP_SECRET;
  else process.env.NUXT_APP_SECRET = originalAppSecret;
  await rm(directory, { recursive: true, force: true });
});

async function request(
  path: string,
  body?: object,
  cookie = 'gitpulse_csrf=test-csrf',
  headers: Record<string, string> = {},
  backend = origin
) {
  return handle(
    new Request(`${backend}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        cookie,
        host: new URL(backend).host,
        'x-forwarded-proto': new URL(backend).protocol.slice(0, -1),
        ...(body ? { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  );
}

async function createAttempt() {
  const response = await request('/auth/native/create', {
    challenge: createHash('sha256').update(verifier).digest('base64url'),
    origin,
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return response.json();
}

test.each(['github', 'pat'] as const)(
  'browser approval preserves the %s login in the app session',
  async (provider) => {
    const attempt = await createAttempt();
    const url = new URL(attempt.browserUrl);
    expect(url.origin).toBe(origin);
    expect(url.pathname).toBe('/native-login');
    expect(attempt.browserUrl).not.toContain(verifier);
    expect(attempt.browserUrl).not.toContain('github-token');
    const proof = { id: attempt.id, verifier, origin };
    const statusPath = `/auth/native/status?id=${attempt.id}`;
    const proofHeaders = { 'x-native-verifier': verifier, 'x-native-origin': origin };
    const pending = await request(statusPath, undefined, undefined, proofHeaders);
    expect(await pending.json()).toMatchObject({ status: 'pending' });
    expect(pending.headers.getSetCookie().join()).not.toContain('h3=');
    expect((await request('/auth/native/redeem', proof)).status).toBe(409);

    const browserSignIn = await request(
      provider === 'github' ? '/test/oauth-success' : '/test/pat-success'
    );
    const browserCookie = browserSignIn.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ');
    const browserPage = await request(`${url.pathname}${url.search}`, undefined, browserCookie);
    expect(browserPage.status).toBe(200);
    const page = await browserPage.json();
    expect(page).toMatchObject({
      confirmationCode: attempt.confirmationCode,
      signedIn: true,
      login: 'octocat',
    });
    expect(JSON.stringify(page)).not.toContain('github-token-never-in-urls');
    expect(await (await request('/api/_auth/session')).json()).toEqual({});
    const approved = await request(
      '/auth/native/approve',
      {
        id: attempt.id,
        browserToken: url.searchParams.get('browserToken'),
      },
      `${browserCookie}; gitpulse_csrf=test-csrf`
    );
    expect(approved.status).toBe(200);
    expect(approved.headers.getSetCookie().join()).not.toContain('h3=');
    const status = await request(statusPath, undefined, undefined, proofHeaders);
    expect(await status.json()).toMatchObject({ status: 'approved' });
    expect(status.headers.getSetCookie()).toEqual([]);

    const redeemed = await request('/auth/native/redeem', proof);
    expect(redeemed.status).toBe(200);
    expect(await redeemed.json()).toMatchObject({ user: { login: 'octocat' } });
    const appCookie = redeemed.headers.getSetCookie().join();
    expect(appCookie).toContain('HttpOnly');
    expect(appCookie).not.toContain(browserCookie.split(';')[0]);
    expect(appCookie).not.toContain('github-token');
    const appSession = await request(
      '/test/session',
      undefined,
      redeemed.headers
        .getSetCookie()
        .map((value) => value.split(';')[0])
        .join('; ')
    );
    expect(await appSession.json()).toMatchObject({
      user: { login: 'octocat' },
      auth_provider: provider,
    });
    expect((await request('/auth/native/redeem', proof)).status).toBe(409);
  }
);

async function approveAttempt(attempt: Awaited<ReturnType<typeof createAttempt>>) {
  const browser = await request('/test/oauth-success');
  const cookie = browser.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  const response = await request(
    '/auth/native/approve',
    {
      id: attempt.id,
      browserToken: new URL(attempt.browserUrl).searchParams.get('browserToken'),
    },
    `${cookie}; gitpulse_csrf=test-csrf`
  );
  expect(response.status).toBe(200);
}

test.each([
  { label: 'signed out', session: {} },
  { label: 'missing token', session: { auth_provider: 'pat', user: { login: 'octocat' } } },
  {
    label: 'missing user',
    session: { auth_provider: 'pat', secure: { access_token: 'fixture-token' } },
  },
  {
    label: 'unknown provider',
    session: {
      auth_provider: 'unknown',
      user: { login: 'octocat' },
      secure: { access_token: 'fixture-token' },
    },
  },
])('browser approval rejects an unusable session: $label', async ({ session }) => {
  const attempt = await createAttempt();
  const url = new URL(attempt.browserUrl);
  globalThis.getUserSession = (async () => session) as typeof getUserSession;
  const page = await request(`${url.pathname}${url.search}`);
  expect(await page.json()).toMatchObject({ signedIn: false, login: '' });
  const approved = await request('/auth/native/approve', {
    id: attempt.id,
    browserToken: url.searchParams.get('browserToken'),
  });
  expect(approved.status).toBe(401);
  expect((await request('/auth/native/redeem', { id: attempt.id, verifier, origin })).status).toBe(
    409
  );
});

test('rejects wrong verifier, wrong backend origin and forged browser approval without consuming the attempt', async () => {
  const attempt = await createAttempt();
  await approveAttempt(attempt);
  const proof = { id: attempt.id, verifier, origin };
  expect(
    (await request('/auth/native/redeem', { ...proof, verifier: 'b'.repeat(43) })).status
  ).toBe(403);
  expect(
    (await request('/auth/native/redeem', { ...proof, origin: 'https://other.test' })).status
  ).toBe(403);
  expect(
    (await request('/auth/native/redeem', proof, undefined, {}, 'https://other.test')).status
  ).toBe(403);
  expect((await request('/auth/native/redeem', proof)).status).toBe(200);
});

test.each([false, true])(
  'cancellation is idempotent and prevents approval and redemption (approved=%s)',
  async (approved) => {
    const attempt = await createAttempt();
    if (approved) await approveAttempt(attempt);
    const proof = { id: attempt.id, verifier, origin };
    for (let index = 0; index < 2; index++) {
      expect((await request('/auth/native/cancel', proof)).status).toBe(200);
    }
    expect((await request('/auth/native/redeem', proof)).status).toBe(409);
    const browser = await request('/test/oauth-success');
    const cookie = browser.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ');
    expect(
      (
        await request(
          '/auth/native/approve',
          {
            id: attempt.id,
            browserToken: new URL(attempt.browserUrl).searchParams.get('browserToken'),
          },
          `${cookie}; gitpulse_csrf=test-csrf`
        )
      ).status
    ).toBe(409);
    expect(
      (await request(new URL(attempt.browserUrl).pathname + new URL(attempt.browserUrl).search))
        .status
    ).toBe(200);
  }
);

test('an approved attempt expires at the boundary and never establishes an app session', async () => {
  const attempt = await createAttempt();
  await approveAttempt(attempt);
  const clock = spyOn(Date, 'now');
  clock.mockReturnValue(attempt.expiresAt);
  try {
    const response = await request('/auth/native/redeem', { id: attempt.id, verifier, origin });
    expect(response.status).toBe(410);
    expect(response.headers.getSetCookie()).toEqual([]);
  } finally {
    clock.mockRestore();
  }
});

test('simultaneous redemption mints exactly one session, including after adapter recreation', async () => {
  const attempt = await createAttempt();
  await approveAttempt(attempt);
  clearCachedUserSettingsStorageAdapterForTesting();
  const responses = await Promise.all(
    Array.from({ length: 6 }, () =>
      request('/auth/native/redeem', { id: attempt.id, verifier, origin })
    )
  );
  expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
  expect(responses.filter((response) => response.status === 409)).toHaveLength(5);
  expect(responses.filter((response) => response.headers.getSetCookie().length > 0)).toHaveLength(
    1
  );
});

test('the grant sealed on approval is unsealed by a later request that derives the same key', async () => {
  const attempt = await createAttempt();
  await approveAttempt(attempt);
  const response = await request('/auth/native/redeem', { id: attempt.id, verifier, origin });
  expect(response.status, await response.clone().text()).toBe(200);
});

test('a grant sealed under one appSecret cannot be redeemed after the secret changes', async () => {
  const attempt = await createAttempt();
  await approveAttempt(attempt);
  // A rotated secret must invalidate grants sealed under the previous root, so
  // the derived key has to depend on `appSecret` rather than on the cookie name.
  process.env.NUXT_APP_SECRET = 'native-test-rotated-app-secret-32-characters';
  globalThis.useRuntimeConfig = (() => ({
    app: { baseURL: '/' },
    appSecret: process.env.NUXT_APP_SECRET,
    gitpulseAuth: { personalModeEnabled: false, githubOAuthEnabled: true, tokenEnabled: true },
  })) as typeof useRuntimeConfig;
  const response = await request('/auth/native/redeem', { id: attempt.id, verifier, origin });
  expect(response.status).toBe(500);
  expect(response.headers.getSetCookie()).toEqual([]);
});

test('a missing appSecret disables the handoff instead of redeeming an unsealed grant', async () => {
  const attempt = await createAttempt();
  await approveAttempt(attempt);
  process.env.NUXT_APP_SECRET = '';
  globalThis.useRuntimeConfig = (() => ({
    app: { baseURL: '/' },
    appSecret: '',
    gitpulseAuth: { personalModeEnabled: false, githubOAuthEnabled: true, tokenEnabled: true },
  })) as typeof useRuntimeConfig;
  const response = await request('/auth/native/redeem', { id: attempt.id, verifier, origin });
  expect(response.status).toBe(503);
  expect(response.headers.getSetCookie()).toEqual([]);
});

test('all mutations require CSRF and browser approval requires its own GitHub session and browser proof', async () => {
  const attempt = await createAttempt();
  const browserProof = {
    id: attempt.id,
    browserToken: new URL(attempt.browserUrl).searchParams.get('browserToken'),
  };
  for (const action of ['create', 'approve', 'cancel', 'redeem']) {
    expect((await request(`/auth/native/${action}`, {}, '', { 'x-csrf-token': '' })).status).toBe(
      403
    );
  }
  expect((await request('/auth/native/approve', browserProof)).status).toBe(401);
  expect(
    (await request('/auth/native/approve', { ...browserProof, browserToken: 'b'.repeat(43) }))
      .status
  ).toBe(403);
  const hostileOrigin = await request(
    '/auth/native/cancel',
    { id: attempt.id, verifier, origin },
    undefined,
    { origin: 'https://attacker.test' }
  );
  expect(hostileOrigin.status).toBe(403);
  const status = await request(`/auth/native/status?id=${attempt.id}`, undefined, undefined, {
    'x-native-verifier': verifier,
    'x-native-origin': origin,
  });
  expect(await status.json()).toEqual({ status: 'pending' });
});

test.each(['github', 'pat'] as const)(
  'the %s browser session can approve using a CSRF-protected form and return to the result page',
  async (provider) => {
    const attempt = await createAttempt();
    const browser = await request(
      provider === 'github' ? '/test/oauth-success' : '/test/pat-success'
    );
    const cookie = browser.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ');
    const form = new URLSearchParams({
      id: attempt.id,
      browserToken: new URL(attempt.browserUrl).searchParams.get('browserToken')!,
      csrfToken: 'test-csrf',
    });
    const response = await handle(
      new Request(`${origin}/auth/native/approve`, {
        method: 'POST',
        headers: {
          host: 'gitpulse.test',
          'x-forwarded-proto': 'https',
          'content-type': 'application/x-www-form-urlencoded',
          cookie: `${cookie}; gitpulse_csrf=test-csrf`,
          origin,
        },
        body: form,
      })
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      new URL(attempt.browserUrl).pathname + new URL(attempt.browserUrl).search
    );
  }
);

test('the approval page leaves security headers to route rules and keeps a real Origin', async () => {
  const attempt = await createAttempt();
  const browser = await request('/test/oauth-success');
  const cookie = browser.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  const url = new URL(attempt.browserUrl);
  const page = await request(`${url.pathname}${url.search}`, undefined, cookie);
  expect(page.status).toBe(200);
  // The fixture does not run Nitro route rules; the page loader must not replace
  // the global framing and CSP headers with a weaker runtime policy.
  expect(page.headers.get('x-frame-options')).toBeNull();
  expect(page.headers.get('content-security-policy')).toBeNull();
  // A `no-referrer` policy would make the browser serialize this form's Origin
  // as the literal `null`, which the double-submit check rejects.
  expect(page.headers.get('referrer-policy')).toBe('same-origin');

  const form = new URLSearchParams({
    id: attempt.id,
    browserToken: url.searchParams.get('browserToken')!,
    csrfToken: 'test-csrf',
  });
  const formRequest = (originHeader: string) =>
    handle(
      new Request(`${origin}/auth/native/approve`, {
        method: 'POST',
        headers: {
          host: 'gitpulse.test',
          'x-forwarded-proto': 'https',
          'content-type': 'application/x-www-form-urlencoded',
          cookie: `${cookie}; gitpulse_csrf=test-csrf`,
          origin: originHeader,
        },
        body: form,
      })
    );

  expect((await formRequest('null')).status).toBe(403);
  expect((await formRequest(origin)).status).toBe(303);
});

test('two Nitro workers sharing filesystem storage cannot redeem case variants of the same grant twice', async () => {
  const attempt = await createAttempt();
  await approveAttempt(attempt);
  const workers = Array.from({ length: 2 }, () =>
    spawn(
      [
        process.execPath,
        fileURLToPath(new URL('./fixtures/native-login-server.ts', import.meta.url)),
        directory,
      ],
      { stdout: 'pipe', stderr: 'pipe' }
    )
  );
  try {
    const urls = await Promise.all(
      workers.map(async (worker) => {
        const { value } = await worker.stdout.getReader().read();
        return new TextDecoder().decode(value).trim();
      })
    );
    const responses = await Promise.all(
      urls.map((url, index) =>
        fetch(`${url}auth/native/redeem`, {
          method: 'POST',
          headers: {
            host: 'gitpulse.test',
            'x-forwarded-proto': 'https',
            'content-type': 'application/json',
            cookie: 'gitpulse_csrf=test-csrf',
            'x-csrf-token': 'test-csrf',
          },
          body: JSON.stringify({
            id: index === 0 ? attempt.id : attempt.id.toUpperCase(),
            verifier,
            origin,
          }),
        })
      )
    );
    expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(responses.filter((response) => response.headers.getSetCookie().length > 0)).toHaveLength(
      1
    );
  } finally {
    for (const worker of workers) worker.kill();
    await Promise.all(workers.map((worker) => worker.exited));
  }
}, 15_000);

test('POST /auth/native/create enforces per-IP rate limit and does not write storage when blocked', async () => {
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  for (let i = 0; i < 10; i++) {
    const response = await request('/auth/native/create', { challenge, origin });
    expect(response.status).toBe(200);
  }

  const usersDir = join(directory, 'collections', 'native-login-handoff', 'users');
  const beforeCount = (await readdir(usersDir)).length;

  const blocked = await request('/auth/native/create', { challenge, origin });
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  expect((await readdir(usersDir)).length).toBe(beforeCount);
});

test('fs lazy sweep removes transactions past tombstone grace and stale lock files while keeping active ones', async () => {
  const clock = spyOn(Date, 'now');
  const start = 1_700_000_000_000;
  clock.mockReturnValue(start);

  try {
    const expiredOld = await createAttempt();
    const lockDir = join(directory, '.native-login-locks');
    await mkdir(lockDir, { recursive: true });
    const staleLockPath = join(lockDir, 'stale.lock');
    await writeFile(staleLockPath, '');
    const staleDate = new Date(start - 11 * 60 * 1000);
    await utimes(staleLockPath, staleDate, staleDate);

    // Advance past 10m lifetime + 5m tombstone grace (16m total)
    clock.mockReturnValue(start + 16 * 60 * 1000);
    const fresh = await createAttempt();

    const usersDir = join(directory, 'collections', 'native-login-handoff', 'users');
    const remainingFiles = await readdir(usersDir);
    expect(remainingFiles).not.toContain(encodeURIComponent(expiredOld.id.toLowerCase()));
    expect(remainingFiles).toContain(encodeURIComponent(fresh.id.toLowerCase()));

    const remainingLocks = await readdir(lockDir);
    expect(remainingLocks).not.toContain('stale.lock');
  } finally {
    clock.mockRestore();
  }
});

test('unexpired status polling stays read-only and does not rewrite the transaction file', async () => {
  const attempt = await createAttempt();
  const filePath = join(
    directory,
    'collections',
    'native-login-handoff',
    'users',
    encodeURIComponent(attempt.id.toLowerCase())
  );
  const past = new Date(Date.now() - 10_000);
  await utimes(filePath, past, past);
  const beforeMtime = (await stat(filePath)).mtimeMs;

  const response = await request(`/auth/native/status?id=${attempt.id}`, undefined, undefined, {
    'x-native-verifier': verifier,
    'x-native-origin': origin,
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 'pending' });
  expect((await stat(filePath)).mtimeMs).toBe(beforeMtime);
});
