import { afterAll, expect, test } from 'bun:test';

import { createError } from 'h3';

import { rebasePullRequestStack } from '../server/utils/pr-stack-rebase-utils';
import { patchGlobals } from './helpers/globals';
import { createBareStackFixture } from './helpers/stack-rebase-fixture';

const restoreGlobals = patchGlobals({ createError });
let lockSeq = 0;
const nextLockKey = () => `acme/edge#${++lockSeq}`;

afterAll(() => {
  restoreGlobals();
});

test.concurrent('preserves terminal merged and closed layers without touching them', async () => {
  const repo = await createBareStackFixture([
    { branch: 'main', mark: 1, message: 'Trunk', files: { 'root.txt': 'main' } },
    { branch: 'layer-2', mark: 2, from: 1, message: 'L2 work', files: { 'l2.txt': 'l2' } },
    { branch: 'main', mark: 3, from: 1, message: 'Trunk moves', files: { 'root.txt': 'moved' } },
  ]);

  try {
    const result = await rebasePullRequestStack({
      remote: repo.cwd,
      trunk: 'main',
      layers: [
        {
          number: 1,
          state: 'merged',
          baseRef: 'main',
          headRef: 'merged-branch',
          expectedHeadOid: '',
        },
        {
          number: 2,
          state: 'open',
          baseRef: 'main',
          headRef: 'layer-2',
          expectedHeadOid: repo.marks[2],
        },
        {
          number: 3,
          state: 'closed',
          baseRef: 'layer-2',
          headRef: 'closed-branch',
          expectedHeadOid: '',
        },
      ],
      replayMode: 'replay-print',
      stackLockKey: nextLockKey(),
    });

    expect(result).toEqual({
      ok: true,
      results: [
        { number: 1, outcome: 'merged' },
        { number: 2, outcome: 'rebased' },
        { number: 3, outcome: 'closed' },
      ],
    });
  } finally {
    await repo.cleanup();
  }
}, 60_000);

test.concurrent('rejects when expectedHeadOid does not match the remote branch before rewriting', async () => {
  const repo = await createBareStackFixture([
    { branch: 'main', mark: 1, message: 'Trunk', files: { 'root.txt': 'main' } },
    { branch: 'layer-1', mark: 2, from: 1, message: 'L1 work', files: { 'l1.txt': 'l1' } },
  ]);

  try {
    await expect(
      rebasePullRequestStack({
        remote: repo.cwd,
        trunk: 'main',
        layers: [
          {
            number: 1,
            state: 'open',
            baseRef: 'main',
            headRef: 'layer-1',
            expectedHeadOid: repo.marks[1],
          },
        ],
        replayMode: 'replay-print',
        stackLockKey: nextLockKey(),
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(await repo.git('rev-parse', 'layer-1')).toBe(repo.marks[2]);
  } finally {
    await repo.cleanup();
  }
}, 60_000);
