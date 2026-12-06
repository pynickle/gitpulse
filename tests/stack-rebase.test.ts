import { afterAll, expect, test } from 'bun:test';

import { createError } from 'h3';

import {
  rebasePullRequestStack,
  type StackRebaseLayerInput,
} from '../server/utils/pr-stack-rebase-utils';
import { patchGlobals } from './helpers/globals';
import { createBareStackFixture } from './helpers/stack-rebase-fixture';

const restoreGlobals = patchGlobals({ createError });
let lockSeq = 0;
const nextLockKey = () => `acme/repo#${++lockSeq}`;

afterAll(() => {
  restoreGlobals();
});

test.concurrent('cascades a multi-layer stack bottom-up in one atomic rebase after trunk moves', async () => {
  const repo = await createBareStackFixture([
    { branch: 'main', mark: 1, message: 'Initial trunk', files: { 'root.txt': 'v1' } },
    { branch: 'layer-1', mark: 2, from: 1, message: 'L1 commit', files: { 'l1.txt': 'layer-1' } },
    { branch: 'layer-2', mark: 3, from: 2, message: 'L2 commit', files: { 'l2.txt': 'layer-2' } },
    { branch: 'layer-3', mark: 4, from: 3, message: 'L3 commit', files: { 'l3.txt': 'layer-3' } },
    {
      branch: 'main',
      mark: 5,
      from: 1,
      message: 'Trunk advance',
      files: { 'trunk-extra.txt': 'moved' },
    },
  ]);

  try {
    const { cwd, marks, git } = repo;
    const l1Old = marks[2];
    const l2Old = marks[3];
    const l3Old = marks[4];
    const trunkNew = marks[5];

    const layers: StackRebaseLayerInput[] = [
      {
        number: 1,
        state: 'open',
        baseRef: 'main',
        headRef: 'layer-1',
        expectedHeadOid: l1Old,
      },
      {
        number: 2,
        state: 'draft',
        baseRef: 'layer-1',
        headRef: 'layer-2',
        expectedHeadOid: l2Old,
      },
      {
        number: 3,
        state: 'open',
        baseRef: 'layer-2',
        headRef: 'layer-3',
        expectedHeadOid: l3Old,
      },
    ];

    const result = await rebasePullRequestStack({
      remote: cwd,
      trunk: 'main',
      layers,
      replayMode: 'replay-print',
      stackLockKey: nextLockKey(),
    });

    expect(result).toEqual({
      ok: true,
      results: [
        { number: 1, outcome: 'rebased' },
        { number: 2, outcome: 'rebased' },
        { number: 3, outcome: 'rebased' },
      ],
    });

    const [l1New, l2New, l3New, l1Parent, l2Parent, l3Parent] = (
      await git('rev-parse', 'layer-1', 'layer-2', 'layer-3', 'layer-1^', 'layer-2^', 'layer-3^')
    ).split(/\r?\n/);

    expect(l1Parent).toBe(trunkNew);
    expect(l2Parent).toBe(l1New);
    expect(l3Parent).toBe(l2New);

    const files = await Promise.all([
      git('show', 'layer-3:trunk-extra.txt'),
      git('show', 'layer-3:l1.txt'),
      git('show', 'layer-3:l2.txt'),
      git('show', 'layer-3:l3.txt'),
    ]);
    expect(files).toEqual(['moved', 'layer-1', 'layer-2', 'layer-3']);

    // Re-running with the updated heads reports every layer as current.
    const secondRun = await rebasePullRequestStack({
      remote: cwd,
      trunk: 'main',
      layers: [
        { ...layers[0], expectedHeadOid: l1New },
        { ...layers[1], expectedHeadOid: l2New },
        { ...layers[2], expectedHeadOid: l3New },
      ],
      replayMode: 'replay-print',
      stackLockKey: nextLockKey(),
    });
    expect(secondRun).toEqual({
      ok: true,
      results: [
        { number: 1, outcome: 'current' },
        { number: 2, outcome: 'current' },
        { number: 3, outcome: 'current' },
      ],
    });
  } finally {
    await repo.cleanup();
  }
}, 30_000);

test.concurrent('B1 regression: computes upper layer forkPoint against initial lower base tip when lower layer gained a new commit A2', async () => {
  const repo = await createBareStackFixture([
    { branch: 'main', mark: 1, message: 'Trunk M1', files: { 'root.txt': 'root' } },
    { branch: 'layer-1', mark: 2, from: 1, message: 'Commit A1', files: { 'a1.txt': 'a1' } },
    { branch: 'layer-2', mark: 3, from: 2, message: 'Commit B1', files: { 'b1.txt': 'b1' } },
    { branch: 'layer-1', mark: 4, from: 2, message: 'Commit A2', files: { 'a2.txt': 'a2' } },
    { branch: 'main', mark: 5, from: 1, message: 'Trunk M2', files: { 'm2.txt': 'm2' } },
  ]);

  try {
    const { cwd, marks, git } = repo;
    const result = await rebasePullRequestStack({
      remote: cwd,
      trunk: 'main',
      layers: [
        {
          number: 1,
          state: 'open',
          baseRef: 'main',
          headRef: 'layer-1',
          expectedHeadOid: marks[4],
        },
        {
          number: 2,
          state: 'open',
          baseRef: 'layer-1',
          headRef: 'layer-2',
          expectedHeadOid: marks[3],
        },
      ],
      replayMode: 'replay-print',
      stackLockKey: nextLockKey(),
    });

    expect(result).toEqual({
      ok: true,
      results: [
        { number: 1, outcome: 'rebased' },
        { number: 2, outcome: 'rebased' },
      ],
    });

    const [revs, l1Log, l2Log, a2, b1] = await Promise.all([
      git('rev-parse', 'layer-1', 'layer-2^', 'layer-1^^'),
      git('log', '--reverse', '--format=%s', 'main..layer-1'),
      git('log', '--reverse', '--format=%s', 'layer-1..layer-2'),
      git('show', 'layer-2:a2.txt'),
      git('show', 'layer-2:b1.txt'),
    ]);
    const [l1Rebased, l2Parent, l1Grandparent] = revs.split(/\r?\n/);

    expect(l1Log).toBe(['Commit A1', 'Commit A2'].join('\n'));
    expect(l2Log).toBe('Commit B1');
    expect(l2Parent).toBe(l1Rebased);
    expect(l1Grandparent).toBe(marks[5]);
    expect(a2).toBe('a2');
    expect(b1).toBe('b1');
  } finally {
    await repo.cleanup();
  }
}, 30_000);

test.concurrent('B2 regression: cascades cleanly when L1 and L2 edit the same file sequentially', async () => {
  const repo = await createBareStackFixture([
    {
      branch: 'main',
      mark: 1,
      message: 'Initial shared file',
      files: { 'shared.txt': 'line1\nline2\nline3' },
    },
    {
      branch: 'layer-1',
      mark: 2,
      from: 1,
      message: 'L1 edits line 2',
      files: { 'shared.txt': 'line1\nline2-from-L1\nline3' },
    },
    {
      branch: 'layer-2',
      mark: 3,
      from: 2,
      message: 'L2 edits line 3 on top of L1',
      files: { 'shared.txt': 'line1\nline2-from-L1\nline3-from-L2' },
    },
    { branch: 'main', mark: 4, from: 1, message: 'Trunk moves', files: { 'other.txt': 'trunk' } },
  ]);

  try {
    const { cwd, marks, git } = repo;
    const result = await rebasePullRequestStack({
      remote: cwd,
      trunk: 'main',
      layers: [
        {
          number: 1,
          state: 'open',
          baseRef: 'main',
          headRef: 'layer-1',
          expectedHeadOid: marks[2],
        },
        {
          number: 2,
          state: 'open',
          baseRef: 'layer-1',
          headRef: 'layer-2',
          expectedHeadOid: marks[3],
        },
      ],
      replayMode: 'replay-print',
      stackLockKey: nextLockKey(),
    });

    expect(result).toEqual({
      ok: true,
      results: [
        { number: 1, outcome: 'rebased' },
        { number: 2, outcome: 'rebased' },
      ],
    });
    const [l1Shared, l2Shared] = await Promise.all([
      git('show', 'layer-1:shared.txt'),
      git('show', 'layer-2:shared.txt'),
    ]);
    expect(l1Shared).toBe('line1\nline2-from-L1\nline3');
    expect(l2Shared).toBe('line1\nline2-from-L1\nline3-from-L2');
  } finally {
    await repo.cleanup();
  }
}, 30_000);
