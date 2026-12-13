import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { computed, defineComponent, h, nextTick, ref } from 'vue';

import { useAuthSessionActions } from '../app/composables/useAuthSessionActions';
import { isRateLimitedError } from '../app/utils/authError';
import { compileVue } from './helpers/compile-vue';
import { createVueDom } from './helpers/vue-dom';

const IconStub = defineComponent({
  setup: () => () => h('span', { class: 'icon-stub' }),
});

const ButtonStub = defineComponent({
  props: {
    type: { type: String, default: 'button' },
    disabled: { type: Boolean, default: false },
  },
  setup:
    (props, { slots }) =>
    () =>
      h('button', { type: props.type, disabled: props.disabled }, slots.default?.()),
});

let apiFetchMock: (url: string, opts?: unknown) => Promise<unknown> = async () => ({});
let navigations = 0;
const status = ref('idle');
const signedInSession = { user: { login: 'octo' } };
const session = ref<{ user: { login: string } } | null>(null);
let refreshResult: 'error' | 'visitor' | 'signed-in' = 'error';
const useUserSession = () => ({
  status,
  loggedIn: computed(() => Boolean(session.value?.user)),
  session,
  fetch: async () => {
    status.value = refreshResult === 'error' ? 'error' : 'success';
    if (refreshResult !== 'error')
      session.value = refreshResult === 'signed-in' ? signedInSession : null;
  },
});
const useGitPulseApiFetch = () => (url: string, opts?: unknown) => apiFetchMock(url, opts);

const sharedModules = {
  '#imports': {
    useI18n: () => ({ t: (key: string) => key }),
    useAuthSessionActions,
    useAuthReturnNavigation: () => ({
      continueToReturnTarget: async () => {
        navigations++;
      },
      oauthHref: { value: '/auth/github' },
    }),
    isRateLimitedError,
  },
  '@lucide/vue': {
    KeyRoundIcon: IconStub,
    LockKeyholeIcon: IconStub,
    LockOpenIcon: IconStub,
  },
  '~/components/ui/Button.vue': { default: ButtonStub },
  '~/components/ui/LoadingIcon.vue': { default: IconStub },
};

const sharedAutoImports = {
  useI18n: '#imports',
  useAuthSessionActions: '#imports',
  useAuthReturnNavigation: '#imports',
  isRateLimitedError: '#imports',
};

const PersonalLockForm = await compileVue(
  'app/components/auth/PersonalLockForm.vue',
  sharedModules,
  sharedAutoImports
);

const AuthGateway = await compileVue(
  'app/components/auth/AuthGateway.vue',
  sharedModules,
  sharedAutoImports
);

let dom: ReturnType<typeof createVueDom>;

beforeEach(() => {
  navigations = 0;
  status.value = 'idle';
  session.value = null;
  refreshResult = 'error';
  apiFetchMock = async () => ({});
  dom = createVueDom({ useUserSession, useGitPulseApiFetch });
});

afterEach(async () => {
  await dom.cleanup();
});

const PatForm = defineComponent({
  setup: () => () =>
    h(AuthGateway as never, {
      providers: {
        mode: 'pat-only',
        personalMode: false,
        patEnabled: true,
        oauthEnabled: false,
      },
    }),
});

for (const [name, component] of [
  ['password', PersonalLockForm],
  ['token', PatForm],
] as const) {
  test(`${name} login only navigates after a successful signed-in refresh`, async () => {
    const { root } = dom.mount(component);
    const input = root.querySelector<HTMLInputElement>('input[type="password"]')!;
    input.value = 'value';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    const submit = async () => {
      root
        .querySelector('form')!
        .dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
      await Bun.sleep(0);
    };

    session.value = signedInSession;
    refreshResult = 'error';
    await submit();
    expect(navigations).toBe(0);
    expect(root.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'auth.sessionRefreshFailed'
    );

    refreshResult = 'visitor';
    await submit();
    expect(navigations).toBe(0);
    expect(root.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'auth.sessionRefreshFailed'
    );

    refreshResult = 'signed-in';
    await submit();
    expect(navigations).toBe(1);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });
}

test('automatic unlock sends no credentials and requires a fresh session', async () => {
  const { unlock } = useAuthSessionActions();
  apiFetchMock = async (url, opts) => {
    expect(url).toBe('/auth/unlock');
    expect(opts).toEqual({ method: 'POST', body: {} });
  };
  session.value = signedInSession;
  expect(await unlock()).toBe(false);
  refreshResult = 'signed-in';
  expect(await unlock()).toBe(true);
});

test('logout clears the local user only after the logout route succeeds', async () => {
  session.value = signedInSession;
  const { logout } = useAuthSessionActions();
  const requests: unknown[] = [];
  apiFetchMock = async () => {
    throw new Error('offline');
  };
  await expect(logout()).rejects.toThrow('offline');
  expect(session.value).toEqual(signedInSession);

  apiFetchMock = async (url, opts) => {
    requests.push([url, opts]);
    expect(session.value).toEqual(signedInSession);
  };
  await logout();
  expect(requests).toEqual([['/auth/logout', { method: 'POST' }]]);
  expect(session.value).toBeNull();
});

describe('web auth 429 handling', () => {
  test('PersonalLockForm shows auth.rateLimited on 429 and auth.invalidPassword on 401', async () => {
    const { root } = dom.mount(PersonalLockForm as never);

    const input = root.querySelector('input#vault-password') as HTMLInputElement;
    const form = root.querySelector('form') as HTMLFormElement;

    apiFetchMock = async () => {
      throw Object.assign(new Error('Too many requests'), { statusCode: 429 });
    };
    input.value = 'secret';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await nextTick();
    await nextTick();

    expect(root.querySelector('.personal-lock-form__error')?.textContent?.trim()).toBe(
      'auth.rateLimited'
    );

    apiFetchMock = async () => {
      throw Object.assign(new Error('Invalid password'), { statusCode: 401 });
    };
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await nextTick();
    await nextTick();

    expect(root.querySelector('.personal-lock-form__error')?.textContent?.trim()).toBe(
      'auth.invalidPassword'
    );
  });

  test('AuthGateway shows auth.rateLimited on 429 instead of raw statusMessage', async () => {
    const { root } = dom.mount(PatForm);

    const input = root.querySelector('input[type="password"]') as HTMLInputElement;
    const form = root.querySelector('form') as HTMLFormElement;

    apiFetchMock = async () => {
      throw Object.assign(new Error('Too many requests'), {
        statusCode: 429,
        data: { statusMessage: 'Too many requests' },
      });
    };
    input.value = 'ghp_12345';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await nextTick();
    await nextTick();

    expect(root.querySelector('[role="alert"]')?.textContent?.trim()).toBe('auth.rateLimited');
  });
});
