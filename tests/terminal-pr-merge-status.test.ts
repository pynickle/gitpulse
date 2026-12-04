import { describe, expect, test } from 'bun:test';

import { createTerminalPullRequestMergeStatus } from '../app/utils/createTerminalPullRequestMergeStatus';
import type { PullRequestDetailViewModel } from '../shared/types/pulls';

const basePullRequest = (
  overrides: Partial<PullRequestDetailViewModel> = {}
): PullRequestDetailViewModel => ({
  id: 1,
  number: 10,
  state: 'open',
  title: 'Test PR',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-02T00:00:00Z',
  ...overrides,
});

describe('createTerminalPullRequestMergeStatus', () => {
  test('returns null for nullish or open pull requests', () => {
    expect(createTerminalPullRequestMergeStatus(null)).toBeNull();
    expect(createTerminalPullRequestMergeStatus(undefined)).toBeNull();
    expect(createTerminalPullRequestMergeStatus(basePullRequest({ state: 'open' }))).toBeNull();
  });

  test('maps a merged pull request with merged_by and branch metadata', () => {
    const status = createTerminalPullRequestMergeStatus(
      basePullRequest({
        state: 'closed',
        merged: true,
        merged_at: '2026-12-03T12:00:00Z',
        merged_by: {
          login: 'octocat',
          avatar_url: 'https://avatars.example/octocat',
          html_url: 'https://github.com/octocat',
        },
        merge_commit_sha: 'abc123',
        mergeable_state: 'clean',
        mergeable: true,
        draft: false,
        head: { ref: 'feat/x', sha: 'head-sha' },
        base: { ref: 'main', sha: 'base-sha' },
      })
    );

    expect(status).toEqual({
      state: 'merged',
      merged: true,
      mergedAt: '2026-12-03T12:00:00Z',
      mergedBy: {
        login: 'octocat',
        avatarUrl: 'https://avatars.example/octocat',
        htmlUrl: 'https://github.com/octocat',
      },
      mergeCommitSha: 'abc123',
      mergeableState: 'clean',
      mergeable: true,
      autoMerge: false,
      draft: false,
      reviewDecision: 'none',
      reviewSummary: { approved: 0, changesRequested: 0 },
      checkRollup: null,
      headSha: 'head-sha',
      headBranch: null,
      viewerCanMerge: false,
      behindBy: null,
      baseRef: 'main',
      baseSha: 'base-sha',
      viewerCanWriteHead: false,
    });
  });

  test('treats a pull request with merged_at as merged even when merged flag is absent', () => {
    const status = createTerminalPullRequestMergeStatus(
      basePullRequest({
        state: 'open',
        merged: false,
        merged_at: '2026-12-03T15:00:00Z',
        merged_by: { login: 'merger' },
      })
    );

    expect(status?.state).toBe('merged');
    expect(status?.merged).toBe(true);
    expect(status?.mergedBy).toEqual({
      login: 'merger',
      avatarUrl: '',
      htmlUrl: '',
    });
  });

  test('maps a closed unmerged pull request with null mergedBy when login is missing', () => {
    const status = createTerminalPullRequestMergeStatus(
      basePullRequest({
        state: 'closed',
        merged: false,
        merged_at: null,
        merged_by: { login: '' },
        draft: true,
      })
    );

    expect(status).toMatchObject({
      state: 'closed',
      merged: false,
      mergedAt: null,
      mergedBy: null,
      draft: true,
      baseRef: '',
      baseSha: null,
      headSha: null,
    });
  });
});
