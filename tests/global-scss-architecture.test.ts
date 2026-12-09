import { afterAll, describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import postcss from 'postcss';
import type { AtRule, Declaration, Node, Root, Rule } from 'postcss';
import { initCompiler } from 'sass-embedded';
import type { FileImporter } from 'sass-embedded';

import { hoverGate } from '../modules/hover-gate/plugin';

const REPO_ROOT = resolve(import.meta.dir, '..');
const APP_DIR = resolve(REPO_ROOT, 'app');
const SCSS_DIR = resolve(APP_DIR, 'assets/scss');

const compiler = initCompiler();
afterAll(() => {
  compiler.dispose();
});

const nuxtAliasImporter: FileImporter<'sync'> = {
  findFileUrl(url) {
    if (!url.startsWith('~/')) {
      return null;
    }
    return pathToFileURL(resolve(APP_DIR, url.slice(2)));
  },
};

const SASS_OPTIONS = {
  importers: [nuxtAliasImporter],
};

function compileScssFile(filename: string) {
  return compiler.compile(resolve(SCSS_DIR, filename), SASS_OPTIONS).css;
}

let processedMainCssPromise: Promise<string> | undefined;

async function getProcessedMainRoot(): Promise<Root> {
  processedMainCssPromise ??= postcss([hoverGate()])
    .process(compileScssFile('main.scss'), { from: undefined })
    .then((result) => result.css);
  return postcss.parse(await processedMainCssPromise);
}

function enclosingLayerNames(node: Node): string[] {
  const layers: string[] = [];
  let current = node.parent;
  while (current && current.type !== 'root') {
    if (current.type === 'atrule' && (current as AtRule).name === 'layer') {
      layers.unshift((current as AtRule).params.trim());
    }
    current = current.parent;
  }
  return layers;
}

function collectTopLevelDecls(root: Root, selector: string): Map<string, string> {
  const decls = new Map<string, string>();
  root.walkRules((rule: Rule) => {
    if (rule.parent === root && rule.selector === selector) {
      rule.walkDecls((decl: Declaration) => {
        decls.set(decl.prop, decl.value);
      });
    }
  });
  return decls;
}

describe('Foundation Layer SCSS architecture (ADR 0057)', () => {
  test('main.scss compiles light/dark color-scheme, 100svh support, and cascade order without duplicate output', async () => {
    const root = await getProcessedMainRoot();

    const lightRoot = collectTopLevelDecls(root, ':root');
    const darkRoot = collectTopLevelDecls(root, 'html.dark');
    expect(lightRoot.get('color-scheme')).toBe('light');
    expect(darkRoot.get('color-scheme')).toBe('dark');

    let hasSvhSupports = false;
    root.walkAtRules('supports', (atRule) => {
      if (atRule.params.includes('100svh')) {
        hasSvhSupports = true;
      }
    });
    expect(hasSvhSupports).toBe(true);

    const keyframesNames: string[] = [];
    root.walkAtRules('keyframes', (atRule) => {
      keyframesNames.push(atRule.params);
    });
    expect(keyframesNames).toEqual(['spin']);

    let fabCount = 0;
    let baseLinkIndex = -1;
    let controlsBtnIndex = -1;
    let ruleIndex = 0;

    root.walkRules((rule) => {
      if (rule.parent === root && rule.selector === '.gitpulse-floating-fab') {
        fabCount += 1;
      }
      if (rule.parent === root && rule.selector === 'a' && baseLinkIndex === -1) {
        baseLinkIndex = ruleIndex;
      }
      if (rule.parent === root && rule.selector === '.gp-btn' && controlsBtnIndex === -1) {
        controlsBtnIndex = ruleIndex;
      }
      ruleIndex += 1;
    });

    expect(fabCount).toBe(1);
    expect(baseLinkIndex).toBeGreaterThanOrEqual(0);
    expect(controlsBtnIndex).toBeGreaterThan(baseLinkIndex);
  });

  test('leading underscore strictly separates zero-output partials from CSS-emitting sheets', () => {
    const entries = readdirSync(SCSS_DIR).filter((name) => name.endsWith('.scss'));
    expect(entries.length).toBeGreaterThan(0);

    for (const filename of entries) {
      const css = compileScssFile(filename).trim();
      if (filename.startsWith('_')) {
        expect(css, `${filename} is underscored and must emit zero CSS`).toBe('');
      } else {
        expect(
          css.length,
          `${filename} has no leading underscore and must emit CSS`
        ).toBeGreaterThan(0);
      }
    }
  });

  test('main.scss declares @layer reset first and keeps application rules unlayered', async () => {
    const root = await getProcessedMainRoot();

    const topLevelAtRules = root.nodes.filter(
      (node): node is AtRule => node.type === 'atrule' && node.name === 'layer'
    );
    expect(topLevelAtRules).toHaveLength(2);
    expect(topLevelAtRules[0]?.params.trim()).toBe('reset');
    expect(topLevelAtRules[0]?.nodes).toBeUndefined();
    expect(topLevelAtRules[1]?.params.trim()).toBe('reset');
    expect(topLevelAtRules[1]?.nodes?.length).toBeGreaterThan(0);

    const unlayeredSelectors = new Set<string>();
    root.walkRules((rule) => {
      if (enclosingLayerNames(rule).length === 0) {
        unlayeredSelectors.add(rule.selector);
      }
    });

    expect(unlayeredSelectors.has('.gp-btn')).toBe(true);
    expect(unlayeredSelectors.has('body')).toBe(true);
  });

  test('@layer reset sets border-box without stripping list-style from bare ul or ol', async () => {
    const root = await getProcessedMainRoot();

    let hasBorderBox = false;
    const bareListStrips: string[] = [];

    root.walkRules((rule) => {
      if (enclosingLayerNames(rule)[0] !== 'reset') {
        return;
      }
      rule.walkDecls((decl) => {
        if (decl.prop === 'box-sizing' && decl.value === 'border-box') {
          hasBorderBox = true;
        }
        if (decl.prop === 'list-style' && decl.value === 'none') {
          for (const sel of rule.selector.split(',').map((s) => s.trim())) {
            if (sel === 'ul' || sel === 'ol') {
              bareListStrips.push(sel);
            }
          }
        }
      });
    });

    expect(hasBorderBox).toBe(true);
    expect(bareListStrips).toEqual([]);
  });
});
