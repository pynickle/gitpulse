import { Window } from 'happy-dom';
import { createRenderer, nextTick, shallowRef, type Component } from 'vue';

import { useModalState } from '../../app/composables/useModalState';
import { createFocusTrapController } from '../../app/utils/createFocusTrapController';
import { resolveReleaseDrawerSheetGesture } from '../../app/utils/resolveReleaseDrawerSheetGesture';
import { patchGlobals } from './globals';

function isValueHost(element: Element): element is HTMLInputElement & { value: string } {
  return (
    element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT'
  );
}

export async function waitForElement(root: HTMLElement, selector: string) {
  const element = root.querySelector(selector);
  if (element) return element;

  return new Promise<Element>((resolve, reject) => {
    const observer = new root.ownerDocument.defaultView!.MutationObserver(() => {
      const match = root.querySelector(selector);
      if (match) {
        clearTimeout(timeout);
        observer.disconnect();
        resolve(match);
      }
    });
    const timeout = setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Timed out waiting for ${selector}`));
    }, 5_000);
    observer.observe(root, { childList: true, subtree: true });
  });
}

export function createVueDom(extraGlobals: Record<string, unknown> = {}) {
  const window = new Window({ width: 390, height: 844 });
  const document = window.document as unknown as Document;
  const state = new Map<string, ReturnType<typeof shallowRef>>();
  const globals = {
    window,
    document,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    SVGElement: window.SVGElement,
    SVGSVGElement: window.SVGSVGElement,
    Element: window.Element,
    // Vue's v-model update hook instanceof-checks these against the element's root
    // node, so a test that writes a bound field programmatically needs them present.
    Document: window.Document,
    ShadowRoot: window.ShadowRoot,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    useModalState,
    createFocusTrapController,
    resolveReleaseDrawerSheetGesture,
    useState: (key: string, init: () => unknown) => {
      if (!state.has(key)) state.set(key, shallowRef(init()));
      return state.get(key)!;
    },
    ...extraGlobals,
  };
  const restoreGlobals = patchGlobals(globals);

  // Use Vue's real renderer/scheduler with this test's document. runtime-dom caches the
  // global document at import time, which depends on unrelated Bun test import order.
  const renderer = createRenderer<Node, HTMLElement>({
    createElement: (tag) => document.createElement(tag),
    createText: (text) => document.createTextNode(text),
    createComment: (text) => document.createComment(text),
    setText: (node, text) => {
      node.nodeValue = text;
    },
    setElementText: (node, text) => {
      node.textContent = text;
    },
    parentNode: (node) => node.parentNode as HTMLElement | null,
    nextSibling: (node) => node.nextSibling,
    querySelector: (selector) => document.querySelector(selector),
    insert: (node, parent, anchor = null) => {
      parent.insertBefore(node, anchor);
    },
    remove: (node) => {
      node.parentNode?.removeChild(node);
    },
    patchProp: (element, key, previous, next) => {
      if (key.startsWith('on')) {
        const capture = key.endsWith('Capture');
        const event = key.slice(2, capture ? -7 : undefined).toLowerCase();
        if (previous) element.removeEventListener(event, previous, capture);
        if (next) element.addEventListener(event, next, capture);
      } else if (key === 'value' && isValueHost(element)) {
        // runtime-dom writes the live property, so a field the user typed into still
        // follows a re-render; the attribute alone would be the untouched default value.
        const value = next == null ? '' : String(next);
        if (element.value !== value) element.value = value;
      } else if (key === 'innerHTML') {
        element.innerHTML = next ?? '';
      } else if (key === 'style') {
        if (typeof next === 'string') {
          element.setAttribute('style', next);
        } else if (next && typeof next === 'object') {
          element.removeAttribute('style');
          Object.assign(element.style, next);
          const lineClamp = next.webkitLineClamp ?? next.WebkitLineClamp;
          if (lineClamp != null) element.style.webkitLineClamp = String(lineClamp);
        } else {
          element.removeAttribute('style');
        }
      } else if (next == null || (next === false && !key.startsWith('aria-'))) {
        element.removeAttribute(key);
      } else {
        element.setAttribute(key, String(next));
      }
    },
  });
  const apps: ReturnType<typeof renderer.createApp>[] = [];
  return {
    window,
    document,
    mount(component: Component) {
      const root = document.createElement('div');
      document.body.append(root);
      const app = renderer.createApp(component);
      apps.push(app);
      app.mount(root);
      return {
        root,
        unmount() {
          const index = apps.indexOf(app);
          if (index !== -1) {
            apps.splice(index, 1);
            app.unmount();
          }
        },
      };
    },
    cleanup: async () => {
      for (const app of apps.splice(0)) app.unmount();
      await nextTick();
      restoreGlobals();
      await window.happyDOM.close();
    },
  };
}
