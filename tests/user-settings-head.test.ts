import { describe, expect, test } from 'bun:test';

import { useHead } from '@unhead/vue';
import { createHead as createClientHead, renderDOMHead } from '@unhead/vue/client';
import { createHead as createServerHead, renderSSRHead } from '@unhead/vue/server';
import { effectScope, nextTick, shallowRef, watch } from 'vue';

import paletteData from '../shared/data/theme-palette.json';
import { patchGlobals } from './helpers/globals';
import { createVueDom } from './helpers/vue-dom';

function parseDeclarations(block: string): Record<string, string> {
  return Object.fromEntries(
    block
      .split(';')
      .map((declaration) => declaration.trim())
      .filter(Boolean)
      .map((declaration) => {
        const separator = declaration.indexOf(':');
        return [
          declaration.slice(0, separator).trim(),
          declaration.slice(separator + 1).trim(),
        ] as const;
      })
  );
}

function parseRules(css: string): Record<string, Record<string, string>> {
  return Object.fromEntries(
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [
      selector.trim(),
      parseDeclarations(body),
    ])
  );
}

async function runUserSettingsPlugin(
  mode: 'server' | 'client',
  run: (ctx: {
    head: ReturnType<typeof createServerHead> | ReturnType<typeof createClientHead>;
    dom: ReturnType<typeof createVueDom> | null;
    appFontFamily: ReturnType<typeof shallowRef<string>>;
    prReviewCodeFontSizePx: ReturnType<typeof shallowRef<string>>;
  }) => Promise<void> | void
) {
  const dom = mode === 'client' ? createVueDom() : null;
  const head =
    mode === 'server'
      ? createServerHead()
      : createClientHead({ document: dom!.document, render: () => {} });
  const appFontFamily = shallowRef('"Custom App", sans-serif');
  const codeFontFamily = shallowRef('"Custom Code", monospace');
  const prReviewCodeFontSizePx = shallowRef('16px');
  const restoreGlobals = patchGlobals({
    defineNuxtPlugin: (setup: () => Promise<void>) => setup,
    useHead: (input: Parameters<typeof useHead>[0]) => useHead(input, { head }),
    useUserSession: () => ({ loggedIn: shallowRef(false) }),
    useUserSettings: () => ({
      loadSettings: async () => {},
      appFontFamily,
      codeFontFamily,
      prReviewCodeFontSizePx,
    }),
    watch,
  });
  const scope = effectScope();
  try {
    const { default: plugin } = await import('../app/plugins/user-settings');
    await scope.run(() => plugin({} as Parameters<typeof plugin>[0]));
    await run({ head, dom, appFontFamily, prReviewCodeFontSizePx });
  } finally {
    scope.stop();
    restoreGlobals();
    await dom?.cleanup();
  }
}

describe.each(['server', 'client'] as const)('%s user-settings head plugin', (mode) => {
  test('font settings render as root styles above stylesheet defaults', async () => {
    await runUserSettingsPlugin(
      mode,
      async ({ head, dom, appFontFamily, prReviewCodeFontSizePx }) => {
        if (mode === 'client') {
          renderDOMHead(head);
          expect(
            dom!.document.documentElement.style.getPropertyValue('--gitpulse-app-font-family')
          ).toBe('"Custom App", sans-serif');
          expect(
            dom!.document.documentElement.style.getPropertyValue(
              '--gitpulse-pr-review-code-font-size'
            )
          ).toBe('16px');
        }

        appFontFamily.value = 'system-ui';
        prReviewCodeFontSizePx.value = '18px';
        if (mode === 'server') {
          // SSR loads account settings after registering head but before rendering it.
          const rendered = renderSSRHead(head);
          expect(rendered.htmlAttrs).toContain('--gitpulse-app-font-family:system-ui');
          expect(rendered.htmlAttrs).toContain('--gitpulse-pr-review-code-font-size:18px');
          expect(rendered.htmlAttrs).toContain('Custom Code');
          expect(rendered.htmlAttrs).not.toContain('Custom App');
        } else {
          await nextTick();
          renderDOMHead(head);
          expect(
            dom!.document.documentElement.style.getPropertyValue('--gitpulse-app-font-family')
          ).toBe('system-ui');
          expect(
            dom!.document.documentElement.style.getPropertyValue(
              '--gitpulse-pr-review-code-font-size'
            )
          ).toBe('18px');
        }
      }
    );
  });

  test('injects light and dark Theme Preset custom properties under :root and html.dark', async () => {
    await runUserSettingsPlugin(mode, ({ head, dom }) => {
      const css =
        mode === 'server'
          ? [...renderSSRHead(head).headTags.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
              .map(([, body]) => body)
              .join('')
          : [...(renderDOMHead(head), dom!.document.head.querySelectorAll('style'))]
              .map((style) => style.textContent ?? '')
              .join('');

      const rules = parseRules(css);
      expect(rules[':root']).toEqual(
        Object.fromEntries(
          Object.entries(paletteData.light).map(([tone, value]) => [`--gitpulse-${tone}`, value])
        )
      );
      expect(rules['html.dark']).toEqual(
        Object.fromEntries(
          Object.entries(paletteData.dark).map(([tone, value]) => [`--gitpulse-${tone}`, value])
        )
      );
    });
  });
});
