import { expect, test } from 'bun:test';

import { compactRepoFileTreeRows } from '../app/utils/repoFileTree';

interface Node {
  name: string;
  path: string;
  type: 'directory' | 'file';
  children: Node[];
}

const file = (path: string): Node => ({
  name: path.split('/').at(-1) ?? path,
  path,
  type: 'file',
  children: [],
});

const directory = (path: string, children: Node[]): Node => ({
  name: path.split('/').at(-1) ?? path,
  path,
  type: 'directory',
  children,
});

const labels = (nodes: readonly Node[], isCollapsed: (path: string) => boolean) =>
  compactRepoFileTreeRows(nodes, isCollapsed).map((row) => ({
    label: row.label,
    depth: row.depth,
    collapsePath: row.collapsePath,
  }));

test('compacts a single-child directory chain and hides its contents only at the compacted path', () => {
  const tree = [
    directory('src', [directory('src/app', [file('src/app/main.ts')])]),
    file('README.md'),
  ];

  expect(labels(tree, () => false)).toEqual([
    { label: 'src/app', depth: 0, collapsePath: 'src/app' },
    { label: 'main.ts', depth: 1, collapsePath: 'src/app/main.ts' },
    { label: 'README.md', depth: 0, collapsePath: 'README.md' },
  ]);
  expect(labels(tree, (path) => path === 'src').map((row) => row.label)).toEqual([
    'src/app',
    'main.ts',
    'README.md',
  ]);
  expect(labels(tree, (path) => path === 'src/app').map((row) => row.label)).toEqual([
    'src/app',
    'README.md',
  ]);
});

test('keeps a directory that holds more than one child as its own row', () => {
  const tree = [
    directory('src', [file('src/index.ts'), directory('src/lib', [file('src/lib/a.ts')])]),
  ];

  expect(labels(tree, () => true)).toEqual([{ label: 'src', depth: 0, collapsePath: 'src' }]);
  expect(labels(tree, () => false).map((row) => row.label)).toEqual([
    'src',
    'index.ts',
    'lib',
    'a.ts',
  ]);
});

test('compacts three nested single-child directories into one label', () => {
  const tree = [directory('a', [directory('a/b', [directory('a/b/c', [file('a/b/c/main.ts')])])])];

  expect(labels(tree, () => false)).toEqual([
    { label: 'a/b/c', depth: 0, collapsePath: 'a/b/c' },
    { label: 'main.ts', depth: 1, collapsePath: 'a/b/c/main.ts' },
  ]);
});
