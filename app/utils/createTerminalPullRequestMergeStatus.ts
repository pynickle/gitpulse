import type { PRMergeStatus } from '#shared/types/pr-merge';
import type { PullRequestDetailViewModel } from '#shared/types/pulls';

/**
 * Builds the terminal Merge Box status for merged or closed pull requests so
 * the Merge Box renders immediately without waiting for a live status fetch.
 */
export function createTerminalPullRequestMergeStatus(
  pullRequest: PullRequestDetailViewModel | null | undefined
): PRMergeStatus | null {
  if (!pullRequest) {
    return null;
  }

  const merged = Boolean(pullRequest.merged || pullRequest.merged_at);
  if (!merged && pullRequest.state !== 'closed') {
    return null;
  }

  const mergedBy = pullRequest.merged_by?.login
    ? {
        login: pullRequest.merged_by.login,
        avatarUrl: pullRequest.merged_by.avatar_url ?? '',
        htmlUrl: pullRequest.merged_by.html_url ?? '',
      }
    : null;

  return {
    state: merged ? 'merged' : 'closed',
    merged,
    mergedAt: pullRequest.merged_at ?? null,
    mergedBy,
    mergeCommitSha: pullRequest.merge_commit_sha ?? null,
    mergeableState: pullRequest.mergeable_state ?? null,
    mergeable: pullRequest.mergeable ?? null,
    autoMerge: false,
    draft: Boolean(pullRequest.draft),
    reviewDecision: 'none',
    reviewSummary: {
      approved: 0,
      changesRequested: 0,
    },
    checkRollup: null,
    headSha: pullRequest.head?.sha ?? null,
    headBranch: pullRequest.head_branch ?? null,
    viewerCanMerge: false,
    behindBy: null,
    baseRef: pullRequest.base?.ref ?? '',
    baseSha: pullRequest.base?.sha ?? null,
    viewerCanWriteHead: false,
  };
}
