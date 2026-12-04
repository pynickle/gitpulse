import { describe, expect, mock, test } from 'bun:test';

import enLocale from '../i18n/locales/en.json';
import type { PRMergeStatus } from '../shared/types/pr-merge';
import type { GitAvailability, PullRequestStack } from '../shared/types/pulls';
import * as prChecks from '../shared/utils/pr-checks';
import * as prStack from '../shared/utils/pr-stack';
import { interpolateTranslation } from './helpers/translation';

void mock.module('#shared/utils/pr-checks', () => prChecks);
void mock.module('#shared/utils/pr-stack', () => prStack);

const { createPRMergeBoxChecklistViewModel } = await import('../app/utils/prMergeBoxViewModel');

const lookupMessage = (key: string): string => {
  let cursor: unknown = enLocale;
  for (const part of key.split('.')) {
    if (!cursor || typeof cursor !== 'object' || !(part in cursor)) return key;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === 'string' ? cursor : key;
};

const t = (key: string, params?: Record<string, unknown>) => {
  const raw = lookupMessage(key);
  const forms = raw.split(' | ');
  const chosen =
    forms.length > 1 && typeof params?.count === 'number'
      ? (forms[params.count === 1 ? 0 : 1] ?? raw)
      : raw;
  return interpolateTranslation(chosen, params);
};

function baseStatus(overrides: Partial<PRMergeStatus> = {}): PRMergeStatus {
  return {
    state: 'open',
    merged: false,
    mergedAt: null,
    mergedBy: null,
    mergeCommitSha: null,
    mergeableState: 'clean',
    mergeable: true,
    autoMerge: false,
    draft: false,
    reviewDecision: 'none',
    reviewSummary: { approved: 0, changesRequested: 0 },
    checkRollup: null,
    headSha: 'head123',
    headBranch: null,
    viewerCanMerge: true,
    allowedMergeMethods: ['merge', 'squash', 'rebase'],
    behindBy: 0,
    baseRef: 'main',
    baseSha: '1234567890abcdef',
    viewerCanWriteHead: true,
    ...overrides,
  };
}

function buildViewModel(
  status: PRMergeStatus | null,
  options: {
    stack?: PullRequestStack | null;
    pullNumber?: number;
    git?: GitAvailability | null;
  } = {}
) {
  return createPRMergeBoxChecklistViewModel(
    {
      status,
      stack: options.stack ?? null,
      pullNumber: options.pullNumber ?? 4,
      git: options.git ?? null,
    },
    t
  );
}

describe('createPRMergeBoxChecklistViewModel — review, checks, currency, and mergeability rows', () => {
  test('derives review row tones, icons, and requirement details across all review decisions', () => {
    expect(buildViewModel(baseStatus()).reviewRow).toEqual({
      tone: 'muted',
      icon: 'check',
      title: 'No reviews required',
      details: [],
    });

    expect(
      buildViewModel(
        baseStatus({
          reviewDecision: 'approved',
          reviewSummary: { approved: 2, changesRequested: 0 },
        })
      ).reviewRow
    ).toEqual({
      tone: 'success',
      icon: 'check',
      title: 'Changes approved',
      details: ['2 approving reviews'],
    });

    expect(
      buildViewModel(
        baseStatus({
          reviewDecision: 'changes_requested',
          reviewSummary: { approved: 0, changesRequested: 1 },
        })
      ).reviewRow
    ).toEqual({
      tone: 'danger',
      icon: 'x',
      title: 'Changes requested',
      details: ['1 review requesting changes'],
    });

    expect(
      buildViewModel(
        baseStatus({
          reviewDecision: 'review_required',
          reviewRequirements: {
            requiredApprovingReviewCount: 2,
            qualifyingApprovalCount: 1,
            requireCodeOwnerReview: true,
            requireLastPushApproval: true,
            requiredReviewThreadResolution: false,
          },
        })
      ).reviewRow
    ).toEqual({
      tone: 'warning',
      icon: 'clock',
      title: 'Review required',
      details: [
        'At least 2 approving reviews are required by reviewers with write access (1/2)',
        'Code owner review is required',
        'Approval of the most recent push is required',
      ],
    });

    expect(
      buildViewModel(
        baseStatus({
          reviewDecision: 'review_required',
          reviewRequirements: {
            requiredApprovingReviewCount: 1,
            qualifyingApprovalCount: 0,
            requireCodeOwnerReview: false,
            requireLastPushApproval: false,
            requiredReviewThreadResolution: false,
          },
        })
      ).reviewRow.details
    ).toEqual(['At least 1 approving review is required by reviewers with write access (0/1)']);
  });

  test('derives checks row only when check rollup is visible and reflects failing, pending, and passing tones', () => {
    expect(buildViewModel(baseStatus({ checkRollup: null })).checksRow).toBeNull();

    const failing = buildViewModel(
      baseStatus({
        checkRollup: {
          state: 'FAILURE',
          contexts: {
            totalCount: 2,
            nodes: [
              { __typename: 'CheckRun', name: 'lint', status: 'COMPLETED', conclusion: 'FAILURE' },
              { __typename: 'CheckRun', name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' },
            ],
          },
        },
      })
    );
    expect(failing.checksRow).toEqual({
      tone: 'danger',
      icon: 'x',
      title: 'Some checks were not successful',
      detail: '1 failed, 1 successful',
    });

    const pending = buildViewModel(
      baseStatus({
        checkRollup: {
          state: 'PENDING',
          contexts: {
            totalCount: 1,
            nodes: [{ __typename: 'CheckRun', name: 'build', status: 'IN_PROGRESS' }],
          },
        },
      })
    );
    expect(pending.checksRow).toEqual({
      tone: 'warning',
      icon: 'dot',
      title: "Some checks haven't completed yet",
      detail: '1 in progress',
    });

    const passing = buildViewModel(
      baseStatus({
        checkRollup: {
          state: 'SUCCESS',
          contexts: {
            totalCount: 1,
            nodes: [
              { __typename: 'CheckRun', name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' },
            ],
          },
        },
      })
    );
    expect(passing.checksRow).toEqual({
      tone: 'success',
      icon: 'check',
      title: 'All checks have passed',
      detail: '1 successful',
    });
  });

  test('derives Branch Currency row and Branch Update visibility for current, behind, unreadable, and conflicted states', () => {
    const current = buildViewModel(baseStatus({ behindBy: 0, baseRef: 'main' }));
    expect(current.currencyRow).toEqual({
      tone: 'success',
      icon: 'check',
      title: 'This branch is current with main.',
    });
    expect(current.showBranchUpdate).toBe(false);

    const behindOne = buildViewModel(
      baseStatus({ behindBy: 1, baseRef: 'main', baseSha: 'abcdef123456' })
    );
    expect(behindOne.currencyRow).toEqual({
      tone: 'warning',
      icon: 'alert',
      title: 'This branch is 1 commit behind main (abcdef1).',
    });
    expect(behindOne.showBranchUpdate).toBe(true);
    expect(behindOne.branchMergeabilityKnown).toBe(true);

    const behindManyConflicted = buildViewModel(
      baseStatus({
        behindBy: 3,
        baseRef: 'dev',
        baseSha: '999999900000',
        mergeable: false,
        mergeableState: 'dirty',
      })
    );
    expect(behindManyConflicted.currencyRow).toEqual({
      tone: 'warning',
      icon: 'alert',
      title: 'This branch is 3 commits behind dev (9999999).',
    });
    expect(behindManyConflicted.showBranchUpdate).toBe(false);
    expect(behindManyConflicted.branchMergeabilityKnown).toBe(false);

    const unreadable = buildViewModel(baseStatus({ behindBy: null }));
    expect(unreadable.currencyRow).toEqual({
      tone: 'muted',
      icon: 'clock',
      title: 'Branch currency could not be read.',
    });
    expect(unreadable.showBranchUpdate).toBe(false);
  });

  test('derives mergeability row for draft and every GitHub mergeableState', () => {
    expect(
      buildViewModel(baseStatus({ draft: true, mergeableState: 'clean' })).mergeabilityRow
    ).toEqual({
      tone: 'muted',
      icon: 'clock',
      title: 'This pull request is still a draft',
    });
    expect(buildViewModel(baseStatus({ mergeableState: 'clean' })).mergeabilityRow).toEqual({
      tone: 'success',
      icon: 'check',
      title: 'Ready to merge',
    });
    expect(buildViewModel(baseStatus({ mergeableState: 'dirty' })).mergeabilityRow).toEqual({
      tone: 'danger',
      icon: 'x',
      title: 'This branch has conflicts that must be resolved',
    });
    expect(buildViewModel(baseStatus({ mergeableState: 'behind' })).mergeabilityRow).toEqual({
      tone: 'warning',
      icon: 'alert',
      title: 'This branch is out-of-date with the base branch',
    });
    expect(buildViewModel(baseStatus({ mergeableState: 'blocked' })).mergeabilityRow).toEqual({
      tone: 'danger',
      icon: 'alert',
      title: 'Merging is blocked',
    });
    expect(buildViewModel(baseStatus({ mergeableState: 'unstable' })).mergeabilityRow).toEqual({
      tone: 'muted',
      icon: 'alert',
      title: 'Merging may be possible, but some requirements are still settling',
    });
    expect(buildViewModel(baseStatus({ mergeableState: 'has_hooks' })).mergeabilityRow).toEqual({
      tone: 'muted',
      icon: 'alert',
      title: 'Merging may be possible, but some requirements are still settling',
    });
    expect(buildViewModel(baseStatus({ mergeableState: null })).mergeabilityRow).toEqual({
      tone: 'muted',
      icon: 'clock',
      title: 'Checking mergeability...',
    });
  });
});

describe('createPRMergeBoxChecklistViewModel — stack row, stack blocking, automation badge, and blocker deduplication', () => {
  const makeStack = (
    overrides: Partial<PullRequestStack> = {},
    layers: PullRequestStack['layers'] = [
      { number: 101, title: 'Base layer', state: 'open', headSha: 'h1', baseRef: 'main' },
      { number: 102, title: 'Top layer', state: 'open', headSha: 'h2', baseRef: 'feat/base' },
    ]
  ): PullRequestStack => ({
    number: 106,
    trunk: 'main',
    count: layers.length,
    place: 2,
    history: 'linear',
    layers,
    ...overrides,
  });

  test('derives Stack row, blocking code, landing layers, and Stack Rebase availability across stack states', () => {
    // Linear multi-active stack
    const linear = buildViewModel(baseStatus({ behindBy: 2 }), {
      stack: makeStack({ history: 'linear' }),
      pullNumber: 102,
      git: { available: true },
    });
    expect(linear.isMultiActiveStack).toBe(true);
    expect(linear.showBranchUpdate).toBe(false);
    expect(linear.showStackRebase).toBe(false);
    expect(linear.stackMergeBlockedCode).toBeNull();
    expect(linear.landingLayers.map((l) => l.number)).toEqual([101, 102]);
    expect(linear.stackRow).toEqual({
      tone: 'success',
      icon: 'layers',
      title: 'Stack · Layer 2 of 2 (on main)',
      detail: 'Linear · ready to land',
    });

    // Not-linear stack with Git available
    const notLinearGitReady = buildViewModel(baseStatus(), {
      stack: makeStack({ history: 'not-linear' }),
      pullNumber: 102,
      git: { available: true },
    });
    expect(notLinearGitReady.showStackRebase).toBe(true);
    expect(notLinearGitReady.stackMergeBlockedCode).toBe('stack_not_linear');
    expect(notLinearGitReady.stackRow).toEqual({
      tone: 'warning',
      icon: 'layers',
      title: 'Stack · Layer 2 of 2 (on main)',
      detail: 'Out of sync · rebase required',
    });

    // Not-linear stack with Git disabled vs missing
    const notLinearDisabled = buildViewModel(baseStatus(), {
      stack: makeStack({ history: 'not-linear' }),
      pullNumber: 102,
      git: { available: false, reason: 'disabled' },
    });
    expect(notLinearDisabled.showStackRebase).toBe(false);
    expect(notLinearDisabled.stackMergeBlockedCode).toBe('stack_rebase_disabled');
    expect(notLinearDisabled.stackRow?.detail).toBe(
      'Only a linear Stack can merge. Stack Rebase is switched off on this deployment.'
    );

    const notLinearMissing = buildViewModel(baseStatus(), {
      stack: makeStack({ history: 'not-linear' }),
      pullNumber: 102,
      git: { available: false, reason: 'git_missing' },
    });
    expect(notLinearMissing.showStackRebase).toBe(false);
    expect(notLinearMissing.stackMergeBlockedCode).toBe('stack_not_linear');
    expect(notLinearMissing.stackRow?.detail).toBe(
      'This server has no Git, so it cannot rebase a Stack. Rebase the Stack locally.'
    );

    // Unknown stack history
    const unknownHistory = buildViewModel(baseStatus(), {
      stack: makeStack({ history: 'unknown' }),
      pullNumber: 102,
      git: { available: true },
    });
    expect(unknownHistory.stackMergeBlockedCode).toBe('stack_history_unknown');
    expect(unknownHistory.stackRow).toEqual({
      tone: 'muted',
      icon: 'clock',
      title: 'Stack · Layer 2 of 2 (on main)',
      detail: 'The Stack history could not be read.',
    });

    // Lower layer draft or closed blocks merge
    const lowerDraft = buildViewModel(baseStatus(), {
      stack: makeStack({ history: 'linear' }, [
        { number: 101, title: 'Base layer', state: 'draft', headSha: 'h1', baseRef: 'main' },
        { number: 102, title: 'Top layer', state: 'open', headSha: 'h2', baseRef: 'feat/base' },
      ]),
      pullNumber: 102,
      git: { available: true },
    });
    expect(lowerDraft.hasUnmergeableLowerLayer).toBe(true);
    expect(lowerDraft.stackMergeBlockedCode).toBe('stack_lower_layer_blocked');
    expect(lowerDraft.stackRow).toEqual({
      tone: 'warning',
      icon: 'alert',
      title: 'Stack · Layer 2 of 2 (on main)',
      detail: 'Lower layer is draft or closed',
    });

    // Sole remaining active Layer targeting Trunk directly unlocks standard branch actions
    const soleActive = buildViewModel(baseStatus({ baseRef: 'dev', behindBy: 2 }), {
      stack: makeStack({ trunk: 'dev', history: 'not-linear' }, [
        { number: 101, title: 'Merged layer', state: 'merged', baseRef: 'dev' },
        { number: 102, title: 'Sole layer', state: 'open', headSha: 'h2', baseRef: 'dev' },
      ]),
      pullNumber: 102,
      git: { available: false, reason: 'git_missing' },
    });
    expect(soleActive.isSoleActiveLayer).toBe(true);
    expect(soleActive.isMultiActiveStack).toBe(false);
    expect(soleActive.showBranchUpdate).toBe(true);
    expect(soleActive.showStackRebase).toBe(false);
    expect(soleActive.stackMergeBlockedCode).toBeNull();
    expect(soleActive.landingLayers).toEqual([]);
    expect(soleActive.stackRow).toEqual({
      tone: 'muted',
      icon: 'layers',
      title: 'Stack · Layer 2 of 2 (on dev)',
      detail: 'Only active layer · targets dev directly',
    });
  });

  test('derives automation badge labels with merge queue taking precedence over auto-merge', () => {
    expect(buildViewModel(baseStatus()).automationBadgeLabel).toBe('');

    expect(
      buildViewModel(
        baseStatus({
          autoMerge: true,
          autoMergeState: { enabled: true, mergeMethod: 'squash' },
        })
      ).automationBadgeLabel
    ).toBe('Auto-merge enabled (Squash and merge)');

    expect(buildViewModel(baseStatus({ autoMerge: true })).automationBadgeLabel).toBe(
      'Auto-merge enabled'
    );

    expect(
      buildViewModel(
        baseStatus({
          autoMerge: true,
          mergeQueue: { inMergeQueue: true, state: 'QUEUED', position: 3, enabled: true },
        })
      ).automationBadgeLabel
    ).toBe('In merge queue (#3)');

    expect(
      buildViewModel(
        baseStatus({
          mergeQueue: { inMergeQueue: true, state: 'QUEUED', position: null, enabled: true },
        })
      ).automationBadgeLabel
    ).toBe('In merge queue');
  });

  test('deduplicates blockers already owned by Review, Checks, Stack, Branch Currency, or Mergeability', () => {
    // Draft PR suppresses all blocker lines
    expect(
      buildViewModel(
        baseStatus({
          draft: true,
          mergeBlockers: [{ code: 'locked' }, { code: 'unresolved_conversations', count: 2 }],
        })
      ).uncoveredBlockerMessages
    ).toEqual([]);

    // Conflicts deduplicated when dirty; strict_branch_currency deduplicated when behind or behindBy > 0;
    // required_status_checks deduplicated when checks row is failing/pending.
    expect(
      buildViewModel(
        baseStatus({
          mergeableState: 'dirty',
          behindBy: 2,
          checkRollup: {
            state: 'FAILURE',
            contexts: {
              totalCount: 1,
              nodes: [
                { __typename: 'CheckRun', name: 'ci', status: 'COMPLETED', conclusion: 'FAILURE' },
              ],
            },
          },
          mergeBlockers: [
            { code: 'draft' },
            { code: 'conflicts' },
            { code: 'strict_branch_currency' },
            { code: 'required_status_checks' },
            { code: 'unresolved_conversations', count: 1 },
            { code: 'unsigned_commits', count: 3 },
            { code: 'linear_history_required' },
            { code: 'locked' },
            { code: 'ruleset_or_protection_blocked' },
          ],
        })
      ).uncoveredBlockerMessages
    ).toEqual([
      '1 unresolved conversation must be resolved',
      '3 commits lack verified signatures',
      'A linear commit history is required',
      'This pull request is locked',
      'Blocked by branch protection or repository ruleset',
    ]);

    // When checks pass and branch is current, strict_branch_currency, conflicts (when not dirty),
    // and required_status_checks are retained as uncovered blockers.
    expect(
      buildViewModel(
        baseStatus({
          mergeableState: 'blocked',
          behindBy: 0,
          checkRollup: {
            state: 'SUCCESS',
            contexts: {
              totalCount: 1,
              nodes: [
                { __typename: 'CheckRun', name: 'ci', status: 'COMPLETED', conclusion: 'SUCCESS' },
              ],
            },
          },
          mergeBlockers: [
            { code: 'conflicts' },
            { code: 'strict_branch_currency' },
            { code: 'required_status_checks' },
          ],
        })
      ).uncoveredBlockerMessages
    ).toEqual([
      'Merge conflicts must be resolved',
      'Branch must be up to date with the base branch before merging',
      'Required status checks have not reported yet',
    ]);

    // Multi-active not-linear stack covers strict_branch_currency even when behindBy is 0.
    expect(
      buildViewModel(
        baseStatus({
          mergeableState: 'blocked',
          behindBy: 0,
          mergeBlockers: [{ code: 'strict_branch_currency' }, { code: 'locked' }],
        }),
        {
          stack: makeStack({ history: 'not-linear' }),
          pullNumber: 102,
          git: { available: true },
        }
      ).uncoveredBlockerMessages
    ).toEqual(['This pull request is locked']);
  });
});
