import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { defineComponent, h, nextTick, shallowRef, Suspense, type Component } from 'vue';

import { commentPresentationModules } from './helpers/comment-presentation';
import { createVueDom } from './helpers/vue-dom';

const presentation = await commentPresentationModules();
const MarkdownRenderer = presentation['~/components/ui/MarkdownRenderer.vue'].default as Component;

let dom: ReturnType<typeof createVueDom>;

beforeEach(() => {
  dom = createVueDom({
    useNuxtApp: () => ({}),
    useUserSession: () => ({ user: shallowRef(null) }),
    useGitPulseApiFetch: () => async () => ({}),
  });
});

afterEach(async () => {
  await dom.cleanup();
});

describe('MarkdownRenderer GFM table rendering', () => {
  test('renders a GFM table inside .markdown-body with header and body cells', async () => {
    const { root } = dom.mount(
      defineComponent({
        setup: () => () =>
          h(Suspense, null, {
            default: () =>
              h(MarkdownRenderer, {
                value: '| Package | Change |\n|---|---|\n| vue | 3.5 |',
                repoOwner: 'pynickle',
                repoName: 'gitpulse',
              }),
          }),
      })
    );

    if (!root.querySelector('.markdown-body table')) {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          observer.disconnect();
          reject(new Error('Timed out waiting for MarkdownRenderer table'));
        }, 5_000);
        const observer = new dom.window.MutationObserver(() => {
          if (root.querySelector('.markdown-body table')) {
            clearTimeout(timeout);
            observer.disconnect();
            resolve();
          }
        });
        observer.observe(root, { childList: true, subtree: true });
      });
    }
    await nextTick();

    const table = root.querySelector('.markdown-body table');
    expect(table).not.toBeNull();
    expect(
      [...root.querySelectorAll('.markdown-body table thead th')].map((el) =>
        el.textContent?.trim()
      )
    ).toEqual(['Package', 'Change']);
    expect(
      [...root.querySelectorAll('.markdown-body table tbody td')].map((el) =>
        el.textContent?.trim()
      )
    ).toEqual(['vue', '3.5']);
  });
});
