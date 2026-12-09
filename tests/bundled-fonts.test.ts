import { describe, expect, test } from 'bun:test';

import {
  builtinAppFontOptions,
  builtinCodeFontOptions,
  getAppFontStack,
  getCodeFontStack,
} from '../app/composables/user-settings/fonts';
import { APP_FONT_IDS, CODE_FONT_IDS } from '../shared/types/user-settings';
import {
  APP_FONT_FALLBACK_STACK,
  bundledAppFonts,
  bundledCodeFonts,
  bundledFontFaces,
  bundledFontWeights,
  CODE_FONT_FALLBACK_STACK,
} from '../shared/utils/bundled-fonts';
import { createDefaultUserSettings } from '../shared/utils/user-settings';

const fonts = createDefaultUserSettings().fonts;

describe('bundled font stacks', () => {
  test('default stacks use the shipped faces and one shared fallback variable', () => {
    expect(getAppFontStack(fonts)).toBe('"HarmonyOS Sans", var(--gitpulse-app-font-fallback)');
    expect(getCodeFontStack(fonts)).toBe(
      '"Maple Mono", "Maple Mono NF CN", var(--gitpulse-code-font-fallback)'
    );
  });

  test('alternate and system faces keep the shipped code font as the next face', () => {
    expect(getAppFontStack({ ...fonts, appFont: 'misans-latin' })).toBe(
      '"MiSans Latin", var(--gitpulse-app-font-fallback)'
    );
    expect(getAppFontStack({ ...fonts, appFont: 'geist-sans' })).toBe(
      '"Geist Sans", var(--gitpulse-app-font-fallback)'
    );
    expect(getAppFontStack({ ...fonts, appFont: 'system', appSystemFont: 'Font "Quoted"' })).toBe(
      '"Font \\"Quoted\\"", var(--gitpulse-app-font-fallback)'
    );
    expect(getCodeFontStack({ ...fonts, codeFont: 'jetbrains-mono' })).toBe(
      '"JetBrains Mono", "Maple Mono", var(--gitpulse-code-font-fallback)'
    );
    expect(getCodeFontStack({ ...fonts, codeFont: 'geist-mono' })).toBe(
      '"Geist Mono", "Maple Mono", var(--gitpulse-code-font-fallback)'
    );
    expect(
      getCodeFontStack({ ...fonts, codeFont: 'system', codeSystemFont: 'Cascadia Mono' })
    ).toBe('"Cascadia Mono", "Maple Mono", var(--gitpulse-code-font-fallback)');
  });
});

describe('selectable app fonts', () => {
  const selectableIds = builtinAppFontOptions.map((option) => option.id);

  test('the picker offers the bundled app fonts in order with the system face last', () => {
    expect(APP_FONT_IDS).toEqual([...selectableIds, 'system']);
    expect(selectableIds).toContain(fonts.appFont);
  });

  test('every selectable id leads its own stack instead of falling back to the default face', () => {
    for (const id of selectableIds) {
      const bundled = bundledAppFonts.find((font) => font.id === id);
      const stack = getAppFontStack({ ...fonts, appFont: id });

      expect(bundled?.family).toBeTruthy();
      expect(stack.split(', ')[0]).toBe(`"${bundled?.family}"`);
      expect(stack.endsWith(APP_FONT_FALLBACK_STACK)).toBe(true);
      expect(stack.includes('HarmonyOS Sans')).toBe(id === 'harmonyos-sans');
    }
  });
});

describe('selectable code fonts', () => {
  const selectableIds = builtinCodeFontOptions.map((option) => option.id);

  test('the picker offers the bundled code fonts in order with the system face last', () => {
    expect(CODE_FONT_IDS).toEqual([...selectableIds, 'system']);
  });

  test('every selectable id leads its own stack instead of falling back to the default face', () => {
    for (const id of selectableIds) {
      const bundled = bundledCodeFonts.find((font) => font.id === id);
      const stack = getCodeFontStack({ ...fonts, codeFont: id });

      expect(bundled?.family).toBeTruthy();
      expect(stack.split(', ')[0]).toBe(`"${bundled?.family}"`);
      expect(stack.endsWith(CODE_FONT_FALLBACK_STACK)).toBe(true);
    }
  });
});

describe('bundled font faces', () => {
  test('each shipped family has one normal face for every configured weight', () => {
    const families = [
      ...bundledAppFonts.map((font) => font.family),
      ...bundledCodeFonts.map((font) => font.family),
    ];

    for (const family of families) {
      const weights = bundledFontFaces
        .filter((face) => face.name === family)
        .map((face) => face.weight);

      expect(weights).toEqual(bundledFontWeights.map(String));
    }
  });
});
