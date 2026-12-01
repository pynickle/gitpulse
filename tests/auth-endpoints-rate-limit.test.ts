import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

import {
  createApp,
  createError,
  createRouter,
  defineEventHandler,
  readBody,
  toWebHandler,
  useSession,
} from 'h3';

import * as envBoolean from '../shared/utils/env-boolean';
import * as storageEnv from '../shared/utils/user-settings-storage-env';

void mock.module('#shared/utils/env-boolean', () => envBoolean);
void mock.module('#shared/utils/user-settings-storage-env', () => storageEnv);

const octokitRequest = mock(async () => ({
  data: {
    id: 1,
    login: 'octocat',
    name: 'The Octocat',
    avatar_url: 'https://github.test/avatar',
  },
}));

void mock.module('../server/utils/github-auth-utils', () => ({
  createGitHubClient: () => ({ request: octokitRequest }),
}));

const sessionSecret = 'endpoint-rate-limit-test-secret-32-chars';
const originalGlobals = {
  createError: globalThis.createError,
  defineEventHandler: globalThis.defineEventHandler,
  readBody: globalThis.readBody,
  getUserSession: globalThis.getUserSession,
  setUserSession: globalThis.setUserSession,
  useRuntimeConfig: globalThis.useRuntimeConfig,
};

const originalDriver = process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER;
const originalTrustProxy = process.env.NUXT_GITPULSE_TRUST_PROXY;

globalThis.createError = createError;
globalThis.defineEventHandler = defineEventHandler;
globalThis.readBody = readBody;

const personalModeUtils = await import('../server/utils/personal-mode-utils');
const rateLimitUtils = await import('../server/utils/auth-rate-limit-utils');
const unlockHandler = (await import('../server/routes/auth/unlock.post')).default;
const patHandler = (await import('../server/routes/auth/pat.post')).default;

let personalModeEnabled = true;

function buildWebHandler() {
  const router = createRouter();
  router.post('/auth/unlock', unlockHandler);
  router.post('/auth/pat', patHandler);
  const app = createApp();
  app.use(router);
  return toWebHandler(app);
}

let handle: ReturnType<typeof toWebHandler>;

beforeEach(() => {
  delete process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER;
  process.env.NUXT_GITPULSE_TRUST_PROXY = 'true';
  personalModeEnabled = true;
  octokitRequest.mockClear();
  rateLimitUtils.clearAuthRateLimitStateForTesting();

  globalThis.createError = createError;
  globalThis.defineEventHandler = defineEventHandler;
  globalThis.readBody = readBody;
  globalThis.useRuntimeConfig = (() => ({
    appSecret: sessionSecret,
    gitpulseAuth: {
      personalModeEnabled: String(personalModeEnabled),
      tokenEnabled: String(!personalModeEnabled),
      githubOAuthEnabled: 'false',
      githubToken: 'ghp_personal_token',
      personalPassword: 'correct-horse-battery-staple',
      personalCookieSecret: 'cookie-secret-that-is-at-least-32-bytes-long',
    },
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

  personalModeUtils.cachePersonalModeIdentity({
    id: 1,
    login: 'owner',
    name: 'Owner',
    avatar_url: 'https://github.test/owner.png',
  });

  handle = buildWebHandler();
});

afterEach(() => {
  Object.assign(globalThis, originalGlobals);
  if (originalDriver === undefined) delete process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER;
  else process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER = originalDriver;
  if (originalTrustProxy === undefined) delete process.env.NUXT_GITPULSE_TRUST_PROXY;
  else process.env.NUXT_GITPULSE_TRUST_PROXY = originalTrustProxy;
  rateLimitUtils.clearAuthRateLimitStateForTesting();
});

function postJson(path: string, body: object, ip = '198.51.100.1') {
  return handle(
    new Request(`https://gitpulse.test${path}`, {
      method: 'POST',
      headers: {
        cookie: 'gitpulse_csrf=csrf-token',
        'x-csrf-token': 'csrf-token',
        'content-type': 'application/json',
        'x-real-ip': ip,
      },
      body: JSON.stringify(body),
    })
  );
}

describe('POST /auth/unlock rate limiting', () => {
  test('does not count empty-body remember-device probes (400) toward password failures', async () => {
    for (let i = 0; i < 8; i++) {
      const response = await postJson('/auth/unlock', {});
      expect(response.status).toBe(400);
    }

    const okResponse = await postJson('/auth/unlock', {
      password: 'correct-horse-battery-staple',
    });
    expect(okResponse.status).toBe(200);
  });

  test('returns 429 with Retry-After after 5 invalid passwords from one IP, and resets IP counter after a successful login', async () => {
    for (let i = 0; i < 4; i++) {
      const response = await postJson('/auth/unlock', { password: 'wrong' }, '198.51.100.10');
      expect(response.status).toBe(401);
    }

    // Successful unlock resets IP failure counter
    const ok = await postJson(
      '/auth/unlock',
      { password: 'correct-horse-battery-staple' },
      '198.51.100.10'
    );
    expect(ok.status).toBe(200);

    // Next 5 wrong attempts return 401, 6th returns 429 + Retry-After
    for (let i = 0; i < 5; i++) {
      const response = await postJson('/auth/unlock', { password: 'wrong' }, '198.51.100.10');
      expect(response.status).toBe(401);
    }

    const blocked = await postJson(
      '/auth/unlock',
      { password: 'correct-horse-battery-staple' },
      '198.51.100.10'
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

describe('POST /auth/pat rate limiting', () => {
  test('returns 429 with Retry-After after 10 requests from one IP without calling GitHub API on blocked calls', async () => {
    personalModeEnabled = false;

    for (let i = 0; i < 10; i++) {
      const response = await postJson('/auth/pat', { token: 'ghp_valid_token' }, '198.51.100.20');
      expect(response.status).toBe(200);
    }
    expect(octokitRequest).toHaveBeenCalledTimes(10);

    const blocked = await postJson('/auth/pat', { token: 'ghp_valid_token' }, '198.51.100.20');
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(octokitRequest).toHaveBeenCalledTimes(10);
  });
});
