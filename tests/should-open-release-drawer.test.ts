import { afterEach, describe, expect, test } from 'bun:test';

import { shouldOpenReleaseDrawer } from '../app/utils/shouldOpenReleaseDrawer';
import { createVueDom } from './helpers/vue-dom';

let dom: ReturnType<typeof createVueDom> | null = null;

afterEach(async () => {
  await dom?.cleanup();
  dom = null;
});

function createCardDom() {
  dom = createVueDom();
  const { document } = dom;
  const card = document.createElement('article');
  const body = document.createElement('div');
  const bodyText = document.createTextNode('Release summary');
  body.append(bodyText);

  const ignoredControl = document.createElement('button');
  ignoredControl.setAttribute('data-release-drawer-ignore', '');
  const nestedSpan = document.createElement('span');
  const nestedText = document.createTextNode('octo/repo');
  nestedSpan.append(nestedText);
  ignoredControl.append(nestedSpan);

  const link = document.createElement('a');
  link.setAttribute('href', 'https://github.com/octo/repo/releases/tag/v1');
  const linkText = document.createTextNode('v1');
  link.append(linkText);

  card.append(body, ignoredControl, link);
  document.body.append(card);
  return { card, body, bodyText, ignoredControl, nestedSpan, nestedText, link, linkText };
}

describe('shouldOpenReleaseDrawer', () => {
  test('opens for a click on the remaining card area or a text node inside it', () => {
    const { body, bodyText } = createCardDom();
    expect(shouldOpenReleaseDrawer(body)).toBe(true);
    expect(shouldOpenReleaseDrawer(bodyText)).toBe(true);
  });

  test('does not open for clicks on or nested inside an ignored control or anchor link', () => {
    const { ignoredControl, nestedSpan, nestedText, link, linkText } = createCardDom();
    expect(shouldOpenReleaseDrawer(ignoredControl)).toBe(false);
    expect(shouldOpenReleaseDrawer(nestedSpan)).toBe(false);
    expect(shouldOpenReleaseDrawer(nestedText)).toBe(false);
    expect(shouldOpenReleaseDrawer(link)).toBe(false);
    expect(shouldOpenReleaseDrawer(linkText)).toBe(false);
  });

  test('does not open when the click target is missing', () => {
    expect(shouldOpenReleaseDrawer(null)).toBe(false);
  });
});
