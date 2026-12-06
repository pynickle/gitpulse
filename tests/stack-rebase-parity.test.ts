import { afterAll, expect, test } from 'bun:test';

import { createError } from 'h3';

import type { GitReplayMode } from '../server/utils/git-availability';
import { rebasePullRequestStack } from '../server/utils/pr-stack-rebase-utils';
import { patchGlobals } from './helpers/globals';
import { createBareStackFixture } from './helpers/stack-rebase-fixture';

const restoreGlobals = patchGlobals({ createError });
let lockSeq = 0;
const nextLockKey = () => `acme/parity#${++lockSeq}`;

afterAll(() => {
  restoreGlobals();
});

async function runParityCase(replayMode: GitReplayMode): Promise<string> {
  const repo = await createBareStackFixture([
    { branch: 'main', mark: 1, message: 'Trunk', files: { 'root.txt': 'main' } },
    { branch: 'layer-1', mark: 2, from: 1, message: 'First patch', files: { 'kept.txt': 'kept' } },
    { branch: 'layer-1', mark: 3, from: 2, message: 'Born empty patch' },
    {
      branch: 'layer-1',
      mark: 4,
      from: 3,
      message: 'Patch that trunk also lands',
      files: { 'duplicate.txt': 'identical' },
    },
    {
      branch: 'layer-1',
      mark: 5,
      from: 4,
      author: { name: 'Grace Hopper', email: 'grace@example.test' },
      message: 'Titled patch\n\nMultiline body paragraph 1.\n\nParagraph 2.',
      files: { 'author.txt': 'grace' },
    },
    // Layer 2 has only a patch that becomes empty on top of trunk.
    {
      branch: 'layer-2',
      mark: 6,
      from: 1,
      message: 'All-empty duplicate patch',
      files: { 'duplicate.txt': 'identical' },
    },
    {
      branch: 'main',
      mark: 7,
      from: 1,
      message: 'Trunk lands duplicate.txt',
      files: { 'duplicate.txt': 'identical' },
    },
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
          expectedHeadOid: marks[5],
        },
        {
          number: 2,
          state: 'open',
          baseRef: 'main',
          headRef: 'layer-2',
          expectedHeadOid: marks[6],
        },
      ],
      replayMode,
      stackLockKey: nextLockKey(),
    });

    expect(result.ok).toBe(true);

    const [revs, subjects, body, author, count, kept, dup, authorFile] = await Promise.all([
      git('rev-parse', 'layer-2', 'layer-1^{tree}'),
      git('log', '--reverse', '--format=%s', 'main..layer-1'),
      git('log', '--format=%b', '-1', 'layer-1'),
      git('log', '--format=%an <%ae>', '-1', 'layer-1'),
      git('rev-list', '--count', 'main..layer-1'),
      git('show', 'layer-1:kept.txt'),
      git('show', 'layer-1:duplicate.txt'),
      git('show', 'layer-1:author.txt'),
    ]);
    const [layer2Tip, layer1Tree] = revs.split(/\r?\n/);

    // Layer 2's single commit becomes empty on the new trunk, so it collapses onto trunkTip.
    expect(layer2Tip).toBe(marks[7]);
    expect(subjects).toBe(['First patch', 'Born empty patch', 'Titled patch'].join('\n'));
    expect(body).toContain('Multiline body paragraph 1.\n\nParagraph 2.');
    expect(author).toBe('Grace Hopper <grace@example.test>');
    expect(count).toBe('3');
    expect(kept).toBe('kept');
    expect(dup).toBe('identical');
    expect(authorFile).toBe('grace');

    return layer1Tree;
  } finally {
    await repo.cleanup();
  }
}

test('all three replay modes produce identical trees, metadata, born-empty preservation, and empty-layer collapse', async () => {
  const modes: readonly GitReplayMode[] = ['replay-print', 'replay-legacy', 'per-patch'];
  const trees = await Promise.all(modes.map((mode) => runParityCase(mode)));
  expect(new Set(trees).size).toBe(1);
}, 60_000);
