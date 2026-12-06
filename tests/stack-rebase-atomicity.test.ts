import { afterAll, expect, test } from 'bun:test';

import { createError } from 'h3';

import { rebasePullRequestStack } from '../server/utils/pr-stack-rebase-utils';
import { patchGlobals } from './helpers/globals';
import { createBareStackFixture } from './helpers/stack-rebase-fixture';

const restoreGlobals = patchGlobals({ createError });
let lockSeq = 0;
const nextLockKey = () => `acme/atomicity#${++lockSeq}`;

afterAll(() => {
  restoreGlobals();
});

for (const replayMode of ['replay-print', 'per-patch'] as const) {
  test.concurrent(`all-or-nothing atomicity (${replayMode}): when L2 conflicts, L1 remote branch is NOT pushed and L3 is skipped`, async () => {
    const repo = await createBareStackFixture([
      { branch: 'main', mark: 1, message: 'Initial', files: { 'conflict.txt': 'base' } },
      {
        branch: 'layer-1',
        mark: 2,
        from: 1,
        message: 'L1 initial',
        files: { 'l1.txt': 'l1-initial' },
      },
      {
        branch: 'layer-2',
        mark: 3,
        from: 2,
        message: 'L2 edits conflict.txt',
        files: { 'conflict.txt': 'from-l2' },
      },
      { branch: 'layer-3', mark: 4, from: 3, message: 'L3 commit', files: { 'l3.txt': 'l3' } },
      {
        branch: 'layer-1',
        mark: 5,
        from: 2,
        message: 'L1 conflicting edit',
        files: { 'conflict.txt': 'from-l1' },
      },
      { branch: 'main', mark: 6, from: 1, message: 'Trunk moves', files: { 'trunk.txt': 'moved' } },
    ]);

    try {
      const l1Head = repo.marks[5];
      const l2Head = repo.marks[3];
      const l3Head = repo.marks[4];

      const result = await rebasePullRequestStack({
        remote: repo.cwd,
        trunk: 'main',
        layers: [
          {
            number: 1,
            state: 'open',
            baseRef: 'main',
            headRef: 'layer-1',
            expectedHeadOid: l1Head,
          },
          {
            number: 2,
            state: 'open',
            baseRef: 'layer-1',
            headRef: 'layer-2',
            expectedHeadOid: l2Head,
          },
          {
            number: 3,
            state: 'open',
            baseRef: 'layer-2',
            headRef: 'layer-3',
            expectedHeadOid: l3Head,
          },
        ],
        replayMode,
        stackLockKey: nextLockKey(),
      });

      expect(result).toEqual({
        ok: false,
        error: 'The stack layer could not be rebased cleanly',
        results: [
          { number: 1, outcome: 'rebased' },
          {
            number: 2,
            outcome: 'failed',
            message: 'The stack layer could not be rebased cleanly',
          },
          { number: 3, outcome: 'skipped' },
        ],
      });

      // Zero remote branches moved because L1 was only rewritten in the scratch bare repo.
      expect((await repo.git('rev-parse', 'layer-1', 'layer-2', 'layer-3')).split(/\r?\n/)).toEqual(
        [l1Head, l2Head, l3Head]
      );
    } finally {
      await repo.cleanup();
    }
  }, 30_000);
}

test.concurrent('all-or-nothing atomicity: when L2 contains a merge commit, L1 remote branch stays untouched', async () => {
  const repo = await createBareStackFixture([
    { branch: 'main', mark: 1, message: 'Trunk', files: { 'root.txt': 'main' } },
    { branch: 'layer-1', mark: 2, from: 1, message: 'L1 work', files: { 'l1.txt': 'l1' } },
    { branch: 'layer-2', mark: 3, from: 2, message: 'Left work', files: { 'left.txt': 'left' } },
    { branch: 'side', mark: 4, from: 2, message: 'Side work', files: { 'side.txt': 'side' } },
    {
      branch: 'layer-2',
      mark: 5,
      from: 3,
      merge: 4,
      message: 'Merge side into layer-2',
      files: { 'side.txt': 'side' },
    },
    { branch: 'main', mark: 6, from: 1, message: 'Trunk moves', files: { 'root.txt': 'moved' } },
  ]);

  try {
    const l1Head = repo.marks[2];
    const l2Head = repo.marks[5];

    const result = await rebasePullRequestStack({
      remote: repo.cwd,
      trunk: 'main',
      layers: [
        {
          number: 1,
          state: 'open',
          baseRef: 'main',
          headRef: 'layer-1',
          expectedHeadOid: l1Head,
        },
        {
          number: 2,
          state: 'open',
          baseRef: 'layer-1',
          headRef: 'layer-2',
          expectedHeadOid: l2Head,
        },
      ],
      replayMode: 'replay-print',
      stackLockKey: nextLockKey(),
    });

    expect(result).toEqual({
      ok: false,
      error: 'This stack layer contains a merge commit',
      results: [
        { number: 1, outcome: 'rebased' },
        { number: 2, outcome: 'failed', message: 'This stack layer contains a merge commit' },
      ],
    });
    expect((await repo.git('rev-parse', 'layer-1', 'layer-2')).split(/\r?\n/)).toEqual([
      l1Head,
      l2Head,
    ]);
  } finally {
    await repo.cleanup();
  }
}, 30_000);
