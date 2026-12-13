import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { defineComponent, h, nextTick, shallowRef, Suspense, type Component } from 'vue';

import { commentPresentationModules } from './helpers/comment-presentation';
import { createVueDom, waitForElement } from './helpers/vue-dom';

const presentation = await commentPresentationModules();
const MarkdownRenderer = presentation['~/components/ui/MarkdownRenderer.vue'].default as Component;

let dom: ReturnType<typeof createVueDom>;

beforeEach(() => {
  dom = createVueDom({
    useI18n: () => ({ t: (key: string) => key }),
    useNuxtApp: () => ({}),
    useUserSession: () => ({ user: shallowRef(null) }),
    useGitPulseApiFetch: () => async () => ({}),
  });
});

afterEach(async () => {
  await dom.cleanup();
});

async function renderMarkdown(value: string, selector: string) {
  const { root } = dom.mount(
    defineComponent({
      setup: () => () =>
        h(Suspense, null, {
          default: () =>
            h(MarkdownRenderer, {
              value,
              repoOwner: 'pynickle',
              repoName: 'gitpulse',
            }),
        }),
    })
  );

  await waitForElement(root, selector);
  await nextTick();
  return root;
}

describe('MarkdownRenderer', () => {
  test('highlights TypeScript in both themes and keeps unknown code and Mermaid intact', async () => {
    const root = await renderMarkdown(
      [
        '```ts',
        'const answer = 42',
        'answer + 1',
        '```',
        '```unknown-language',
        '<example> & text',
        '```',
        '```mermaid',
        'graph LR',
        'A --> B',
        '```',
      ].join('\n'),
      '.diagram'
    );
    const [ts, plain] = root.querySelectorAll('pre code');
    expect(ts?.textContent?.trim()).toBe('const answer = 42\nanswer + 1');
    expect(ts?.querySelectorAll('.line').length).toBeGreaterThanOrEqual(2);
    const style = ts?.querySelector<HTMLElement>('.line span')?.style;
    expect(style?.color).toBeTruthy();
    expect(style?.getPropertyValue('--shiki-dark')).toBeTruthy();
    expect(plain?.textContent?.trim()).toBe('<example> & text');
    expect(plain?.childElementCount).toBe(0);
    expect(root.querySelector('.diagram')?.textContent?.trim()).toBe('graph LR\nA --> B');
  });

  test('renders a GFM table inside .markdown-body with header and body cells', async () => {
    const root = await renderMarkdown(
      '| Package | Change |\n|---|---|\n| vue | 3.5 |',
      '.markdown-body table'
    );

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
