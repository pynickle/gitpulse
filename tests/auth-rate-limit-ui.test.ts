import { afterEach, describe, expect, test } from 'bun:test';

import { defineComponent, h, nextTick } from 'vue';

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

const sharedModules = {
  '#imports': {
    useI18n: () => ({ t: (key: string) => key }),
    useUserSession: () => ({ fetch: async () => {} }),
    useGitPulseApiFetch: () => (url: string, opts?: unknown) => apiFetchMock(url, opts),
    useAuthReturnNavigation: () => ({
      continueToReturnTarget: async () => {},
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
  useUserSession: '#imports',
  useGitPulseApiFetch: '#imports',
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

afterEach(async () => {
  if (dom) {
    await dom.cleanup();
  }
});

describe('web auth 429 handling', () => {
  test('PersonalLockForm shows auth.rateLimited on 429 and auth.invalidPassword on 401', async () => {
    dom = createVueDom();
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
    dom = createVueDom();
    const host = defineComponent({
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
    const { root } = dom.mount(host);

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
