import { afterEach, describe, expect, test } from 'bun:test';

import { handleRovingTablistKeydown } from '../app/utils/handleRovingTablistKeydown';
import { createVueDom } from './helpers/vue-dom';

let dom: ReturnType<typeof createVueDom> | null = null;

afterEach(async () => {
  await dom?.cleanup();
  dom = null;
});

function setup(tabCount: number) {
  dom = createVueDom();
  const { document, window } = dom;
  const tablist = document.createElement('div');
  tablist.setAttribute('role', 'tablist');
  const tabs = Array.from({ length: tabCount }, (_, index) => {
    const button = document.createElement('button');
    button.setAttribute('role', 'tab');
    button.textContent = `Tab ${index}`;
    tablist.append(button);
    return button;
  });
  document.body.append(tablist);

  const selected: number[] = [];
  const fire = (key: string, activeIndex: number) => {
    const event = new window.KeyboardEvent('keydown', {
      key,
      cancelable: true,
    });
    Object.defineProperty(event, 'currentTarget', { value: tablist });
    handleRovingTablistKeydown(event as unknown as KeyboardEvent, {
      itemCount: tabCount,
      activeIndex,
      onSelect: (index) => selected.push(index),
    });
    return { prevented: event.defaultPrevented };
  };

  return { tabs, selected, fire, document };
}

describe('handleRovingTablistKeydown', () => {
  test('ArrowRight selects and focuses the next tab', () => {
    const { tabs, selected, fire, document } = setup(3);
    const { prevented } = fire('ArrowRight', 0);

    expect(prevented).toBe(true);
    expect(selected).toEqual([1]);
    expect(document.activeElement).toBe(tabs[1]);
  });

  test('ArrowLeft selects the previous tab', () => {
    const { selected, fire } = setup(3);
    fire('ArrowLeft', 2);

    expect(selected).toEqual([1]);
  });

  test('does not wrap past the ends', () => {
    const { selected, fire } = setup(3);
    fire('ArrowLeft', 0);
    fire('ArrowRight', 2);

    expect(selected).toEqual([]);
  });

  test('Home and End jump to the first and last tab', () => {
    const { selected, fire } = setup(4);
    fire('Home', 2);
    fire('End', 1);

    expect(selected).toEqual([0, 3]);
  });

  test('ignores unrelated keys', () => {
    const { selected, fire } = setup(3);
    const { prevented } = fire('Enter', 0);

    expect(prevented).toBe(false);
    expect(selected).toEqual([]);
  });

  test('ignores empty tablists', () => {
    const { selected, fire } = setup(0);
    const { prevented } = fire('Home', -1);

    expect(prevented).toBe(false);
    expect(selected).toEqual([]);
  });
});
