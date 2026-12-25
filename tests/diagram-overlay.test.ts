import { afterEach, expect, test } from 'bun:test';

import { defineComponent, h, nextTick, ref, type Component } from 'vue';

import { compileVue } from './helpers/compile-vue';
import { ScrollArea } from './helpers/scroll-area';
import { createVueDom } from './helpers/vue-dom';

const icon = defineComponent({ setup: () => () => h('svg') });

type MermaidRenderResult = { svg: string; width?: number; height?: number };
type MermaidStub = {
  initialize: (config?: unknown) => void;
  render: (id: string, text: string, options?: unknown) => Promise<MermaidRenderResult>;
};

let renderResult: MermaidRenderResult = { svg: '<svg viewBox="0 0 120 60"><g /></svg>' };

async function compileOverlay(options?: {
  mermaid?: MermaidStub;
  colorMode?: ReturnType<typeof ref<'light' | 'dark'>>;
}) {
  const colorMode = options?.colorMode ?? ref<'light' | 'dark'>('light');
  const mermaid: MermaidStub = options?.mermaid ?? {
    initialize() {},
    render: async () => renderResult,
  };

  return compileVue(
    'app/components/ui/DiagramOverlay.vue',
    {
      '@lucide/vue': { MinusIcon: icon, PlusIcon: icon, XIcon: icon },
      'vue-i18n': { useI18n: () => ({ t: (key: string) => key }) },
      '~/components/ui/ScrollArea.vue': { default: ScrollArea },
      mermaid: { default: mermaid },
      'test/stubs': {
        useModalState: () => ({ openModal() {}, closeModal() {} }),
        useColorMode: () => colorMode,
        createFocusTrapController: () => ({
          capturePreviousFocus() {},
          restorePreviousFocus() {},
          trapTabKey() {},
        }),
      },
    },
    {
      useI18n: 'vue-i18n',
      useModalState: 'test/stubs',
      useColorMode: 'test/stubs',
      createFocusTrapController: 'test/stubs',
    }
  );
}

const Overlay = await compileOverlay();

let dom: ReturnType<typeof createVueDom>;

afterEach(async () => {
  await dom?.cleanup();
});

async function flushOverlayRender() {
  // The mermaid import and the post-render fit both resolve across microtasks.
  await nextTick();
  await Bun.sleep(0);
  await nextTick();
}

async function mountOverlay(
  onClose: () => void = () => {},
  result: string | MermaidRenderResult = '<svg viewBox="0 0 120 60"><g /></svg>',
  component: Component = Overlay,
  code = 'graph TD; A-->B;'
) {
  dom = createVueDom();
  renderResult = typeof result === 'string' ? { svg: result } : result;
  const view = dom.mount(
    defineComponent({
      setup: () => () =>
        h('div', { class: 'simplebar-mask' }, [h(component as never, { code, onClose })]),
    })
  );
  const visibilityAtMeasurement: string[] = [];
  const viewport = dom.document.querySelector<HTMLElement>('.diagram-overlay__viewport')!;
  viewport.getBoundingClientRect = () => {
    const diagram = dom.document.querySelector<HTMLElement>('.diagram-overlay__diagram');
    if (diagram) visibilityAtMeasurement.push(diagram.style.visibility);
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 1024,
      bottom: 768,
      width: 1024,
      height: 768,
      toJSON() {},
    };
  };
  await flushOverlayRender();

  return { document: dom.document, root: view.root, visibilityAtMeasurement };
}

function zoomReadout(document: Document) {
  return document.querySelector('[aria-label^="markdown.mermaid.fit"]')?.textContent?.trim() ?? '';
}

test('the overlay mounts on the document body instead of the pane scroll context', async () => {
  // The detail pane's main column is a SimpleBar scroll area whose mask owns a
  // z-index:0 stacking context, and the Detail Sidebar is painted after it in
  // the same grid. Mounting the dialog inside that column caps it below the
  // sidebar, so the overlay must render outside the pane entirely.
  const { document, root } = await mountOverlay();
  const modal = document.querySelector<HTMLElement>('.diagram-overlay');

  expect(modal).not.toBeNull();
  expect(modal!.parentElement).toBe(document.body);
  expect(root.querySelector('.diagram-overlay')).toBeNull();
  expect(modal!.closest('.simplebar-mask')).toBeNull();
});

test('the overlay offers exactly one close control', async () => {
  const { document } = await mountOverlay();
  const closeKey = 'markdown.mermaid.close';
  const dismissals = Array.from(document.querySelectorAll('button')).filter(
    (button) =>
      button.getAttribute('aria-label') === closeKey || button.textContent?.trim() === closeKey
  );

  expect(dismissals).toHaveLength(1);
});

test('the close control asks the parent to close the overlay', async () => {
  let closes = 0;
  const { document } = await mountOverlay(() => {
    closes += 1;
  });

  document.querySelector<HTMLElement>('[aria-label="markdown.mermaid.close"]')!.click();

  expect(closes).toBe(1);
});

test('Escape asks the parent to close the overlay', async () => {
  let closes = 0;
  const { document } = await mountOverlay(() => {
    closes += 1;
  });

  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' }));

  expect(closes).toBe(1);
});

test('the dialog is named by the visually hidden diagram title', async () => {
  const { document } = await mountOverlay();
  const dialog = document.querySelector('[role="dialog"]');
  const labelledBy = dialog?.getAttribute('aria-labelledby') ?? '';
  const title = labelledBy ? document.getElementById(labelledBy) : null;

  expect(title?.textContent?.trim()).toBe('markdown.mermaid.title');
});

test('the percentage readout zooms in and returns to fit when clicked', async () => {
  const { document } = await mountOverlay();
  const fitted = zoomReadout(document);

  document.querySelector<HTMLElement>('[aria-label="markdown.mermaid.zoomIn"]')!.click();
  await nextTick();
  expect(zoomReadout(document)).not.toBe(fitted);

  document.querySelector<HTMLElement>('[aria-label^="markdown.mermaid.fit"]')!.click();
  await nextTick();
  expect(zoomReadout(document)).toBe(fitted);
});

test('the SVG stays hidden until its initial viewport has been measured', async () => {
  const { document, visibilityAtMeasurement } = await mountOverlay();
  expect(visibilityAtMeasurement[0]).toBe('hidden');
  const diagram = document.querySelector<HTMLElement>('.diagram-overlay__diagram')!;
  expect(diagram.querySelector('svg')).not.toBeNull();
  expect(diagram.style.visibility).toBe('visible');
  expect(zoomReadout(document)).toBe('100%');
});

test('large diagrams open at 75% from their start while Fit still shows the whole diagram', async () => {
  const { document } = await mountOverlay(() => {}, '<svg viewBox="0 0 2000 3000"><g /></svg>');
  expect(zoomReadout(document)).toBe('75%');
  const diagram = document.querySelector<HTMLElement>('.diagram-overlay__diagram')!;
  expect(diagram.style.transform).toBe('translate(278px, 805px) scale(0.75)');

  document.querySelector<HTMLElement>('[aria-label^="markdown.mermaid.fit"]')!.click();
  await nextTick();
  expect(zoomReadout(document)).toBe('20%');
  expect(diagram.style.transform).toContain('translate(0px, 0px)');
});

test('the readout announces both the fit action and the current zoom', async () => {
  const { document } = await mountOverlay();
  const readout = document.querySelector('[aria-label^="markdown.mermaid.fit"]');

  expect(readout?.getAttribute('aria-label')).toBe(
    `markdown.mermaid.fit (${zoomReadout(document)})`
  );
});

test('clicking the canvas does not close the overlay', async () => {
  let closes = 0;
  const { document } = await mountOverlay(() => {
    closes += 1;
  });

  document.querySelector<HTMLElement>('.diagram-overlay__viewport')!.click();
  await nextTick();

  expect(closes).toBe(0);
});

test('two pointers moving apart zoom the diagram', async () => {
  const { document } = await mountOverlay();
  const viewport = document.querySelector<HTMLElement>('.diagram-overlay__viewport')!;
  const fitted = zoomReadout(document);

  const pointer = (type: string, pointerId: number, clientX: number) =>
    new dom.window.PointerEvent(type, {
      pointerId,
      pointerType: 'touch',
      clientX,
      clientY: 120,
      button: 0,
    });

  viewport.dispatchEvent(pointer('pointerdown', 1, 100));
  viewport.dispatchEvent(pointer('pointerdown', 2, 200));
  viewport.dispatchEvent(pointer('pointermove', 2, 300));
  await nextTick();

  expect(zoomReadout(document)).not.toBe(fitted);

  viewport.dispatchEvent(pointer('pointerup', 1, 100));
  viewport.dispatchEvent(pointer('pointerup', 2, 300));
  await nextTick();
});

test('initializes Mermaid once and passes per-call theme config across color mode changes', async () => {
  const colorMode = ref<'light' | 'dark'>('light');
  const initializeCalls: unknown[] = [];
  const renderCalls: Array<{ id: string; text: string; options: unknown }> = [];

  const FreshOverlay = await compileOverlay({
    colorMode,
    mermaid: {
      initialize(config) {
        initializeCalls.push(config);
      },
      async render(id, text, options) {
        renderCalls.push({ id, text, options });
        return { svg: '<svg viewBox="0 0 120 60"><g /></svg>', width: 120, height: 60 };
      },
    },
  });

  await mountOverlay(() => {}, undefined, FreshOverlay);

  expect(initializeCalls).toEqual([{ startOnLoad: false, securityLevel: 'strict' }]);
  expect(renderCalls).toHaveLength(1);
  expect(renderCalls[0].options).toEqual({ config: { theme: 'default' } });

  colorMode.value = 'dark';
  await flushOverlayRender();

  expect(initializeCalls).toHaveLength(1);
  expect(renderCalls).toHaveLength(2);
  expect(renderCalls[1].options).toEqual({ config: { theme: 'dark' } });
});

test('prefers positive width and height returned by Mermaid render over SVG DOM sizing', async () => {
  const { document } = await mountOverlay(() => {}, {
    svg: '<svg viewBox="0 0 100 100"><g /></svg>',
    width: 2000,
    height: 3000,
  });

  expect(zoomReadout(document)).toBe('75%');
  const diagram = document.querySelector<HTMLElement>('.diagram-overlay__diagram')!;
  expect(diagram.style.width).toBe('2000px');
  expect(diagram.style.height).toBe('3000px');
  expect(diagram.style.transform).toBe('translate(278px, 805px) scale(0.75)');

  document.querySelector<HTMLElement>('[aria-label^="markdown.mermaid.fit"]')!.click();
  await nextTick();
  expect(zoomReadout(document)).toBe('20%');
  expect(diagram.style.transform).toContain('translate(0px, 0px)');
});

test('falls back to SVG DOM sizing when Mermaid render returns non-positive dimensions', async () => {
  const { document } = await mountOverlay(() => {}, {
    svg: '<svg viewBox="0 0 2000 3000"><g /></svg>',
    width: 0,
    height: 0,
  });

  expect(zoomReadout(document)).toBe('75%');
  const diagram = document.querySelector<HTMLElement>('.diagram-overlay__diagram')!;
  expect(diagram.style.width).toBe('2000px');
  expect(diagram.style.height).toBe('3000px');

  document.querySelector<HTMLElement>('[aria-label^="markdown.mermaid.fit"]')!.click();
  await nextTick();
  expect(zoomReadout(document)).toBe('20%');
});

test('falls back to raw source when Mermaid render rejects', async () => {
  const FailingOverlay = await compileOverlay({
    mermaid: {
      initialize() {},
      async render() {
        throw new Error('Syntax error');
      },
    },
  });

  const invalidCode = 'graph TD; A-->';
  const { document } = await mountOverlay(() => {}, undefined, FailingOverlay, invalidCode);

  expect(document.querySelector('.diagram-overlay__diagram')).toBeNull();
  expect(document.querySelector('.diagram-overlay__fallback')?.textContent).toBe(invalidCode);
});
