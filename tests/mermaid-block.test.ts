import { afterEach, expect, test } from 'bun:test';

import { defineComponent, h, nextTick, ref, type Component } from 'vue';

import { estimateMermaidPreviewHeight } from '../shared/utils/mermaid-preview-height';
import { compileVue } from './helpers/compile-vue';
import { ScrollArea } from './helpers/scroll-area';
import { createVueDom } from './helpers/vue-dom';

type MermaidStub = {
  initialize: (config?: unknown) => void;
  render: (
    id: string,
    text: string,
    options?: unknown
  ) => Promise<{ svg: string; width?: number; height?: number }>;
};

async function compileBlock(options?: {
  mermaid?: MermaidStub;
  colorMode?: ReturnType<typeof ref<'light' | 'dark'>>;
}) {
  const colorMode = options?.colorMode ?? ref<'light' | 'dark'>('light');
  const mermaid: MermaidStub = options?.mermaid ?? {
    initialize() {},
    render: async () => ({ svg: '<svg viewBox="0 0 120 60"><g /></svg>' }),
  };

  return compileVue(
    'app/components/ui/MermaidBlock.vue',
    {
      '@lucide/vue': { Maximize2Icon: defineComponent({ setup: () => () => h('svg') }) },
      '#shared/utils/mermaid-preview-height': { estimateMermaidPreviewHeight },
      '~/components/ui/ScrollArea.vue': { default: ScrollArea },
      '~/components/ui/DiagramOverlay.vue': {
        default: defineComponent({
          emits: ['close'],
          setup:
            (_, { emit }) =>
            () =>
              h('button', { class: 'close-overlay', onClick: () => emit('close') }, 'Close'),
        }),
      },
      mermaid: { default: mermaid },
      'test/stubs': {
        ClientOnly: defineComponent({
          setup:
            (_, { slots }) =>
            () =>
              slots.default?.(),
        }),
        useI18n: () => ({ t: (key: string) => key }),
        useColorMode: () => colorMode,
      },
    },
    { ClientOnly: 'test/stubs', useI18n: 'test/stubs', useColorMode: 'test/stubs' }
  );
}

const Block = await compileBlock();

let dom: ReturnType<typeof createVueDom>;

afterEach(async () => {
  await dom?.cleanup();
});

async function flushRender() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
    await nextTick();
  }
}

async function mountBlock(width: number, component: Component = Block, code = 'graph TD; A-->B') {
  dom = createVueDom();
  dom.window.happyDOM.setWindowSize({ width, height: 844 });
  const { root } = dom.mount(defineComponent({ setup: () => () => h(component, { code }) }));
  await flushRender();
  return root;
}

test('wide preview opens only from its existing Open diagram button', async () => {
  const root = await mountBlock(1024);
  const preview = root.querySelector<HTMLElement>('.mermaid-preview')!;
  expect(preview.tagName).toBe('DIV');
  preview.click();
  await nextTick();
  expect(root.querySelector('.close-overlay')).toBeNull();

  root.querySelector<HTMLButtonElement>('.mermaid-block__open')!.click();
  await nextTick();
  expect(root.querySelector('.close-overlay')).not.toBeNull();
});

test('narrow Diagram Preview is a named native button and regains focus after closing', async () => {
  const root = await mountBlock(640);
  const preview = root.querySelector<HTMLButtonElement>('.mermaid-preview')!;
  expect(preview.tagName).toBe('BUTTON');
  expect(preview.type).toBe('button');
  expect(preview.getAttribute('aria-label')).toBe('markdown.mermaid.open');
  preview.click();
  await nextTick();
  root.querySelector<HTMLButtonElement>('.close-overlay')!.click();
  await nextTick();
  await nextTick();
  expect(root.querySelector('.close-overlay')).toBeNull();
  expect(dom.document.activeElement).toBe(preview);
});

test('resizing across 640px switches preview activation without remounting the diagram', async () => {
  const root = await mountBlock(641);
  expect(root.querySelector('.mermaid-preview')!.tagName).toBe('DIV');
  dom.window.happyDOM.setWindowSize({ width: 640, height: 844 });
  await nextTick();
  expect(root.querySelector('.mermaid-preview')!.tagName).toBe('BUTTON');
  dom.window.happyDOM.setWindowSize({ width: 641, height: 844 });
  await nextTick();
  expect(root.querySelector('.mermaid-preview')!.tagName).toBe('DIV');
});

test('initializes Mermaid once and passes per-call theme config across color mode changes and instances', async () => {
  const colorMode = ref<'light' | 'dark'>('light');
  const initializeCalls: unknown[] = [];
  const renderCalls: Array<{ id: string; text: string; options: unknown }> = [];

  const FreshBlock = await compileBlock({
    colorMode,
    mermaid: {
      initialize(config) {
        initializeCalls.push(config);
      },
      async render(id, text, options) {
        renderCalls.push({ id, text, options });
        return { svg: `<svg data-theme="${JSON.stringify(options)}"><g /></svg>` };
      },
    },
  });

  dom = createVueDom();
  dom.window.happyDOM.setWindowSize({ width: 1024, height: 844 });
  dom.mount(
    defineComponent({
      setup: () => () =>
        h('div', [
          h(FreshBlock, { code: 'graph TD; A-->B' }),
          h(FreshBlock, { code: 'graph LR; C-->D' }),
        ]),
    })
  );
  await flushRender();

  expect(initializeCalls).toEqual([{ startOnLoad: false, securityLevel: 'strict' }]);
  expect(renderCalls).toHaveLength(2);
  expect(renderCalls[0].options).toEqual({ config: { theme: 'default' } });
  expect(renderCalls[1].options).toEqual({ config: { theme: 'default' } });

  colorMode.value = 'dark';
  await flushRender();

  expect(initializeCalls).toHaveLength(1);
  expect(renderCalls).toHaveLength(4);
  expect(renderCalls[2].options).toEqual({ config: { theme: 'dark' } });
  expect(renderCalls[3].options).toEqual({ config: { theme: 'dark' } });
});

test('falls back to raw mermaid source when render rejects', async () => {
  const FailingBlock = await compileBlock({
    mermaid: {
      initialize() {},
      async render() {
        throw new Error('Syntax error');
      },
    },
  });

  const invalidCode = 'graph TD; A-->';
  const root = await mountBlock(1024, FailingBlock, invalidCode);

  expect(root.querySelector('.mermaid-block')).toBeNull();
  expect(root.querySelector('pre code.language-mermaid')?.textContent).toBe(invalidCode);
});

test('falls back to raw mermaid source without rendering when source exceeds 16 KB', async () => {
  let renderCalls = 0;
  const GuardedBlock = await compileBlock({
    mermaid: {
      initialize() {},
      async render() {
        renderCalls += 1;
        return { svg: '<svg />' };
      },
    },
  });

  const oversized = 'a'.repeat(16385);
  const root = await mountBlock(1024, GuardedBlock, oversized);

  expect(renderCalls).toBe(0);
  expect(root.querySelector('.mermaid-block')).toBeNull();
  expect(root.querySelector('pre code.language-mermaid')?.textContent).toBe(oversized);
});
