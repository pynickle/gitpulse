import { afterAll, expect, test } from 'bun:test';
import { appendFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { createError } from 'h3';

import { rebasePullRequestStack } from '../server/utils/pr-stack-rebase-utils';
import { patchGlobals } from './helpers/globals';
import { createStackFixtureRepo } from './helpers/stack-rebase-fixture';

const restoreGlobals = patchGlobals({ createError });
let lockSeq = 0;
const nextLockKey = () => `acme/partial#${++lockSeq}`;

afterAll(() => {
  restoreGlobals();
});

for (const replayMode of ['replay-print', 'per-patch'] as const) {
  test.concurrent(`partial clone (${replayMode}): skips untouched historical blobs and lazy-fetches only 3-way merged blobs`, async () => {
    const repo = await createStackFixtureRepo();
    try {
      const { cwd, git, commit } = repo;
      await appendFile(join(cwd, '.git', 'config'), '[uploadpack]\n\tallowFilter = true\n');

      await Promise.all([
        writeFile(join(cwd, 'untouched.bin'), 'large-historical-blob-never-needed\n'),
        writeFile(join(cwd, 'shared.txt'), '1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n'),
      ]);
      await git('add', '--', 'untouched.bin', 'shared.txt');
      await git('commit', '--quiet', '-m', 'Initial with untouched blob and shared file');
      const untouchedBlobOid = await git('rev-parse', 'HEAD:untouched.bin');

      await git('switch', '-c', 'layer-1');
      const l1Head = await commit(
        'shared.txt',
        '1\n2\n3\n4\n5\n6\n7\n8\n9\n10-from-layer',
        'Layer edits tail of shared.txt'
      );

      await git('switch', 'main');
      await commit(
        'shared.txt',
        '1-from-trunk\n2\n3\n4\n5\n6\n7\n8\n9\n10',
        'Trunk edits head of shared.txt'
      );

      // Delete the untouched blob from the remote object store: a full fetch fails immediately,
      // while a blobless partial clone (`--filter=blob:none`) succeeds and lazy-fetches only shared.txt.
      const blobPath = join(
        cwd,
        '.git',
        'objects',
        untouchedBlobOid.slice(0, 2),
        untouchedBlobOid.slice(2)
      );
      await rm(blobPath, { force: true });

      const result = await rebasePullRequestStack({
        remote: pathToFileURL(cwd).href,
        trunk: 'main',
        layers: [
          {
            number: 1,
            state: 'open',
            baseRef: 'main',
            headRef: 'layer-1',
            expectedHeadOid: l1Head,
          },
        ],
        replayMode,
        stackLockKey: nextLockKey(),
      });

      expect(result).toEqual({
        ok: true,
        results: [{ number: 1, outcome: 'rebased' }],
      });
      expect(await git('show', 'layer-1:shared.txt')).toBe(
        '1-from-trunk\n2\n3\n4\n5\n6\n7\n8\n9\n10-from-layer'
      );
    } finally {
      await repo.cleanup();
    }
  }, 30_000);
}
