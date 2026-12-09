import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { defineComponent, h } from 'vue';

import { compileVue } from './helpers/compile-vue';
import { createVueDom } from './helpers/vue-dom';

const NuxtLinkLocaleStub = defineComponent({
  name: 'NuxtLinkLocale',
  inheritAttrs: false,
  props: {
    to: { type: [String, Object], required: true },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(
        'a',
        {
          ...attrs,
          'data-nuxt-link-locale': 'true',
          'data-to': typeof props.to === 'string' ? props.to : JSON.stringify(props.to),
        },
        slots.default?.()
      );
  },
});

const Button = await compileVue(
  'app/components/ui/Button.vue',
  {
    '#components': { NuxtLinkLocale: NuxtLinkLocaleStub },
  },
  {
    NuxtLinkLocale: '#components',
  }
);

let dom: ReturnType<typeof createVueDom>;

beforeEach(() => {
  dom = createVueDom();
});

afterEach(async () => {
  await dom.cleanup();
});

function mountButton(props: Record<string, unknown> = {}, label = 'Continue') {
  const host = defineComponent({
    setup: () => () => h(Button as never, props, () => label),
  });
  return dom.mount(host).root;
}

describe('ui/Button.vue', () => {
  test('renders a semantic <button> by default', () => {
    const root = mountButton();
    const button = root.querySelector('button');

    expect(button).toBeTruthy();
    expect(button?.getAttribute('type')).toBe('button');
    expect(button?.textContent?.trim()).toBe('Continue');
  });

  test('renders an <a> when href is provided and forwards target', () => {
    const root = mountButton({
      href: 'https://github.com',
      target: '_blank',
      rel: 'noopener noreferrer',
      variant: 'link',
    });
    const anchor = root.querySelector('a');

    expect(anchor).toBeTruthy();
    expect(root.querySelector('button')).toBeNull();
    expect(anchor?.getAttribute('href')).toBe('https://github.com');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(anchor?.getAttribute('type')).toBeNull();
  });

  test('renders NuxtLinkLocale when to is provided and prioritizes to over href', () => {
    const route = { path: '/dashboard', query: { tab: 'pulls' } };
    const root = mountButton({
      to: route,
      href: 'https://ignored.example',
      variant: 'ghost',
    });
    const link = root.querySelector('a[data-nuxt-link-locale="true"]');

    expect(link).toBeTruthy();
    expect(link?.getAttribute('data-to')).toBe(JSON.stringify(route));
    expect(link?.getAttribute('href')).toBeNull();
  });

  test('handles loading and disabled accessibility attributes for buttons and links', () => {
    const loadingBtn = mountButton({ loading: true }).querySelector('button')!;
    expect(loadingBtn.hasAttribute('disabled')).toBe(true);
    expect(loadingBtn.getAttribute('aria-busy')).toBe('true');

    const disabledAnchor = mountButton({ href: '/auth/github', disabled: true }).querySelector(
      'a'
    )!;
    expect(disabledAnchor.getAttribute('aria-disabled')).toBe('true');
    expect(disabledAnchor.getAttribute('tabindex')).toBe('-1');

    const loadingLink = mountButton({ to: '/dashboard', loading: true }).querySelector(
      'a[data-nuxt-link-locale="true"]'
    )!;
    expect(loadingLink.getAttribute('aria-disabled')).toBe('true');
    expect(loadingLink.getAttribute('aria-busy')).toBe('true');
    expect(loadingLink.getAttribute('tabindex')).toBe('-1');
  });

  test('forwards type, aria/data attributes, and click listeners', () => {
    let clicks = 0;
    const button = mountButton({
      type: 'submit',
      class: 'custom-action',
      'data-testid': 'submit-cta',
      'aria-label': 'Submit form',
      onClick: () => {
        clicks += 1;
      },
    }).querySelector('button')!;

    expect(button.getAttribute('type')).toBe('submit');
    expect(button.getAttribute('data-testid')).toBe('submit-cta');
    expect(button.getAttribute('aria-label')).toBe('Submit form');
    expect(button.classList.contains('custom-action')).toBe(true);

    button.click();
    expect(clicks).toBe(1);
  });

  test('blocks caller click handlers on disabled and loading links while forwarding clicks on enabled links', () => {
    for (const props of [
      { href: 'https://github.com', disabled: true },
      { href: 'https://github.com', loading: true },
      { to: '/dashboard', disabled: true },
      { to: '/dashboard', loading: true },
    ]) {
      let clicks = 0;
      const root = mountButton({
        ...props,
        onClick: () => {
          clicks += 1;
        },
      });
      const event = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true });
      root.querySelector('a')!.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(clicks).toBe(0);
    }

    const enabledHrefCalls: string[] = [];
    mountButton({
      href: 'https://github.com',
      onClick: [
        (event: MouseEvent) => {
          event.preventDefault();
          enabledHrefCalls.push('first');
        },
        () => {
          enabledHrefCalls.push('second');
        },
      ],
    })
      .querySelector('a')!
      .click();
    expect(enabledHrefCalls).toEqual(['first', 'second']);

    let enabledToClicks = 0;
    mountButton({
      to: '/dashboard',
      onClick: (event: MouseEvent) => {
        event.preventDefault();
        enabledToClicks += 1;
      },
    })
      .querySelector('a[data-nuxt-link-locale="true"]')!
      .click();
    expect(enabledToClicks).toBe(1);
  });
});
