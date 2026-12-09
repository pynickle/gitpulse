import { afterEach, describe, expect, test } from 'bun:test';

import { createFocusTrapController } from '../app/utils/createFocusTrapController';
import { createVueDom } from './helpers/vue-dom';

let dom: ReturnType<typeof createVueDom> | null = null;

afterEach(async () => {
  await dom?.cleanup();
  dom = null;
});

function setupDom() {
  dom = createVueDom();
  const { document } = dom;
  const opener = document.createElement('button');
  const drawer = document.createElement('div');
  const scrim = document.createElement('div');
  scrim.setAttribute('tabindex', '-1');
  const closeButton = document.createElement('button');
  const repoInput = document.createElement('input');
  const applyButton = document.createElement('button');

  for (const el of [opener, closeButton, repoInput, applyButton]) {
    el.dataset.focusTrapVisible = 'true';
  }
  drawer.append(scrim, closeButton, repoInput, applyButton);
  document.body.append(opener, drawer);

  return { opener, drawer, closeButton, applyButton, document, window: dom.window };
}

describe('dashboard filter drawer focus trap', () => {
  test('focuses the first drawer control and restores opener focus', () => {
    const state = setupDom();
    const focusTrap = createFocusTrapController();

    state.opener.focus();
    focusTrap.capturePreviousFocus();
    focusTrap.focusInitialElement(state.drawer);
    expect(state.document.activeElement).toBe(state.closeButton);

    focusTrap.restorePreviousFocus();
    expect(state.document.activeElement).toBe(state.opener);
  });

  test('wraps Tab and Shift+Tab inside the drawer', () => {
    const state = setupDom();
    const focusTrap = createFocusTrapController();

    state.applyButton.focus();
    const tabEvent = new state.window.KeyboardEvent('keydown', {
      key: 'Tab',
      cancelable: true,
    }) as unknown as KeyboardEvent;
    focusTrap.trapTabKey(tabEvent, state.drawer);
    expect(tabEvent.defaultPrevented).toBe(true);
    expect(state.document.activeElement).toBe(state.closeButton);

    const shiftTabEvent = new state.window.KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      cancelable: true,
    }) as unknown as KeyboardEvent;
    focusTrap.trapTabKey(shiftTabEvent, state.drawer);
    expect(shiftTabEvent.defaultPrevented).toBe(true);
    expect(state.document.activeElement).toBe(state.applyButton);
  });
});
