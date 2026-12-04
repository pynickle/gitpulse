import type { CheckStatusTone, PullRequestChecksView } from '#shared/types/pr-checks';
import type { PRMergeBlocker, PRMergeMethod, PRMergeStatus } from '#shared/types/pr-merge';
import type {
  GitAvailability,
  GitUnavailableReason,
  PullRequestStack,
  PullRequestStackLayer,
  PullRequestStackLayerState,
} from '#shared/types/pulls';
import { formatCheckBreakdownSummary, toPullRequestChecksView } from '#shared/utils/pr-checks';
import { findCurrentStackLayerIndex, isSoleActiveStackLayer } from '#shared/utils/pr-stack';

export const ALL_PR_MERGE_METHODS: PRMergeMethod[] = ['merge', 'squash', 'rebase'];

export type PRMergeBoxRowTone = 'success' | 'danger' | 'warning' | 'muted';

export type PRMergeBoxRowIcon = 'check' | 'x' | 'clock' | 'alert' | 'layers' | 'dot';

export type PRMergeBoxStackBlockedCode =
  | 'stack_not_linear'
  | 'stack_rebase_disabled'
  | 'stack_history_unknown'
  | 'git_missing'
  | 'stack_lower_layer_blocked';

export type PRMergeBoxTranslator = (key: string, params?: Record<string, unknown>) => string;

export interface PRMergeBoxRow {
  tone: PRMergeBoxRowTone;
  icon: PRMergeBoxRowIcon;
  title: string;
  detail?: string;
}

export interface PRMergeBoxReviewRow {
  tone: PRMergeBoxRowTone;
  icon: PRMergeBoxRowIcon;
  title: string;
  details: string[];
}

export interface PRMergeBoxChecksRow {
  tone: CheckStatusTone;
  icon: PRMergeBoxRowIcon;
  title: string;
  detail: string;
}

export interface PRMergeBoxChecklistInput {
  status: PRMergeStatus | null;
  stack: PullRequestStack | null;
  pullNumber: number;
  git: GitAvailability | null;
}

export interface PRMergeBoxChecklistViewModel {
  allowedMergeMethods: PRMergeMethod[];
  isSoleActiveLayer: boolean;
  isMultiActiveStack: boolean;
  checksView: PullRequestChecksView;
  behindCount: number | null;
  landingLayers: PullRequestStackLayer[];
  hasUnmergeableLowerLayer: boolean;
  showStackRebase: boolean;
  stackMergeBlockedCode: PRMergeBoxStackBlockedCode | null;
  reviewRow: PRMergeBoxReviewRow;
  checksRow: PRMergeBoxChecksRow | null;
  stackRow: PRMergeBoxRow | null;
  currencyRow: PRMergeBoxRow;
  mergeabilityRow: PRMergeBoxRow;
  uncoveredBlockerMessages: string[];
  automationBadgeLabel: string;
  showBranchUpdate: boolean;
  branchMergeabilityKnown: boolean;
  showMergeActions: boolean;
}

const isTerminalLayerState = (state: PullRequestStackLayerState): state is 'merged' | 'closed' =>
  state === 'merged' || state === 'closed';

export function formatPRMergeMethodLabel(method: PRMergeMethod, t: PRMergeBoxTranslator): string {
  switch (method) {
    case 'squash':
      return t('prReview.mergeBox.methodSquash');
    case 'rebase':
      return t('prReview.mergeBox.methodRebase');
    default:
      return t('prReview.mergeBox.methodMerge');
  }
}

function deriveReviewRow(
  status: PRMergeStatus | null,
  t: PRMergeBoxTranslator
): PRMergeBoxReviewRow {
  const approved = status?.reviewSummary.approved ?? 0;
  const changesRequested = status?.reviewSummary.changesRequested ?? 0;
  const req = status?.reviewRequirements;

  switch (status?.reviewDecision) {
    case 'approved':
      return {
        tone: 'success',
        icon: 'check',
        title: t('prReview.mergeBox.reviewApproved'),
        details:
          approved > 0 ? [t('prReview.mergeBox.reviewApprovedCount', { count: approved })] : [],
      };
    case 'changes_requested':
      return {
        tone: 'danger',
        icon: 'x',
        title: t('prReview.mergeBox.reviewChangesRequested'),
        details:
          changesRequested > 0
            ? [t('prReview.mergeBox.reviewChangesRequestedCount', { count: changesRequested })]
            : [],
      };
    case 'review_required': {
      const details: string[] = [];
      if (req && req.requiredApprovingReviewCount > 0) {
        details.push(
          req.requiredApprovingReviewCount === 1
            ? t('prReview.mergeBox.reviewApprovalsRequiredOne', {
                current: req.qualifyingApprovalCount,
                required: req.requiredApprovingReviewCount,
              })
            : t('prReview.mergeBox.reviewApprovalsRequiredMany', {
                current: req.qualifyingApprovalCount,
                required: req.requiredApprovingReviewCount,
              })
        );
      }
      if (req?.requireCodeOwnerReview) {
        details.push(t('prReview.mergeBox.reviewCodeOwnerRequired'));
      }
      if (req?.requireLastPushApproval) {
        details.push(t('prReview.mergeBox.reviewLastPushRequired'));
      }
      return {
        tone: 'warning',
        icon: 'clock',
        title: t('prReview.mergeBox.reviewRequired'),
        details,
      };
    }
    default:
      return {
        tone: 'muted',
        icon: 'check',
        title: t('prReview.mergeBox.reviewNone'),
        details: [],
      };
  }
}

function deriveChecksRow(
  checksView: PullRequestChecksView,
  t: PRMergeBoxTranslator
): PRMergeBoxChecksRow | null {
  if (!checksView.isVisible) {
    return null;
  }

  const { tone } = checksView;
  const detail = formatCheckBreakdownSummary(checksView, t);

  if (tone === 'danger') {
    return {
      tone: 'danger',
      icon: 'x',
      title: t('prReview.mergeBox.checksFailed'),
      detail,
    };
  }

  if (tone === 'warning') {
    return {
      tone: 'warning',
      icon: 'dot',
      title: t('prReview.mergeBox.checksPending'),
      detail,
    };
  }

  return {
    tone: 'success',
    icon: 'check',
    title: t('prReview.mergeBox.checksPassed'),
    detail,
  };
}

function deriveCurrencyRow(
  status: PRMergeStatus | null,
  behindCount: number | null,
  t: PRMergeBoxTranslator
): PRMergeBoxRow {
  const base = status?.baseRef ?? '';
  if (behindCount === null) {
    return {
      tone: 'muted',
      icon: 'clock',
      title: t('prReview.mergeBox.branchUnreadable'),
    };
  }
  if (behindCount > 0) {
    const sha = status?.baseSha?.slice(0, 7) ?? '';
    return {
      tone: 'warning',
      icon: 'alert',
      title:
        behindCount === 1
          ? t('prReview.mergeBox.branchBehindOne', { base, sha })
          : t('prReview.mergeBox.branchBehindMany', {
              base,
              sha,
              count: behindCount,
            }),
    };
  }
  return {
    tone: 'success',
    icon: 'check',
    title: t('prReview.mergeBox.branchCurrent', { base }),
  };
}

function deriveMergeabilityRow(
  status: PRMergeStatus | null,
  t: PRMergeBoxTranslator
): PRMergeBoxRow {
  if (status?.draft) {
    return {
      tone: 'muted',
      icon: 'clock',
      title: t('prReview.mergeBox.mergeableDraft'),
    };
  }

  switch (status?.mergeableState) {
    case 'clean':
      return {
        tone: 'success',
        icon: 'check',
        title: t('prReview.mergeBox.mergeableClean'),
      };
    case 'dirty':
      return {
        tone: 'danger',
        icon: 'x',
        title: t('prReview.mergeBox.mergeableDirty'),
      };
    case 'behind':
      return {
        tone: 'warning',
        icon: 'alert',
        title: t('prReview.mergeBox.mergeableBehind'),
      };
    case 'blocked':
      return {
        tone: 'danger',
        icon: 'alert',
        title: t('prReview.mergeBox.mergeableBlocked'),
      };
    case 'unstable':
    case 'has_hooks':
      return {
        tone: 'muted',
        icon: 'alert',
        title: t('prReview.mergeBox.mergeableUnstable'),
      };
    default:
      return {
        tone: 'muted',
        icon: 'clock',
        title: t('prReview.mergeBox.mergeableChecking'),
      };
  }
}

function deriveStackMergeBlockedCode(options: {
  stack: PullRequestStack | null;
  isMultiActiveStack: boolean;
  hasUnmergeableLowerLayer: boolean;
  gitUnavailableReason: GitUnavailableReason | null;
}): PRMergeBoxStackBlockedCode | null {
  const { stack, isMultiActiveStack, hasUnmergeableLowerLayer, gitUnavailableReason } = options;
  if (!isMultiActiveStack || !stack) return null;
  if (stack.history === 'unknown') return 'stack_history_unknown';
  if (stack.history === 'not-linear') {
    return gitUnavailableReason === 'disabled' ? 'stack_rebase_disabled' : 'stack_not_linear';
  }
  if (hasUnmergeableLowerLayer) return 'stack_lower_layer_blocked';
  return null;
}

function deriveStackRow(
  options: {
    stack: PullRequestStack | null;
    isSoleActiveLayer: boolean;
    hasUnmergeableLowerLayer: boolean;
    gitUnavailableReason: GitUnavailableReason | null;
  },
  t: PRMergeBoxTranslator
): PRMergeBoxRow | null {
  const { stack, isSoleActiveLayer, hasUnmergeableLowerLayer, gitUnavailableReason } = options;
  if (!stack) return null;
  const title = t('prReview.mergeBox.stackRowTitle', {
    place: stack.place,
    count: stack.count,
    trunk: stack.trunk,
  });

  if (isSoleActiveLayer) {
    return {
      tone: 'muted',
      icon: 'layers',
      title,
      detail: t('prReview.mergeBox.stackStatusSoleActive', { trunk: stack.trunk }),
    };
  }

  if (stack.history === 'not-linear') {
    const detail =
      gitUnavailableReason === 'git_missing'
        ? t('prReview.mergeBox.unavailableReason_git_missing')
        : gitUnavailableReason === 'disabled'
          ? t('prReview.mergeBox.unavailableReason_stack_rebase_disabled')
          : t('prReview.mergeBox.stackStatusNotLinear');
    return {
      tone: 'warning',
      icon: 'layers',
      title,
      detail,
    };
  }

  if (stack.history === 'unknown') {
    return {
      tone: 'muted',
      icon: 'clock',
      title,
      detail: t('prReview.mergeBox.unavailableReason_stack_history_unknown'),
    };
  }

  if (hasUnmergeableLowerLayer) {
    return {
      tone: 'warning',
      icon: 'alert',
      title,
      detail: t('prReview.mergeBox.stackStatusLowerBlocked'),
    };
  }

  return {
    tone: 'success',
    icon: 'layers',
    title,
    detail: t('prReview.mergeBox.stackStatusLinear'),
  };
}

function deriveAutomationBadgeLabel(status: PRMergeStatus | null, t: PRMergeBoxTranslator): string {
  if (!status) return '';
  if (status.mergeQueue?.inMergeQueue) {
    return status.mergeQueue.position != null
      ? t('prReview.mergeBox.inMergeQueuePosition', { position: status.mergeQueue.position })
      : t('prReview.mergeBox.inMergeQueue');
  }
  if (status.autoMergeState?.enabled || status.autoMerge) {
    const method = status.autoMergeState?.mergeMethod;
    return method
      ? t('prReview.mergeBox.autoMergeEnabledWithMethod', {
          method: formatPRMergeMethodLabel(method, t),
        })
      : t('prReview.mergeBox.autoMergeEnabled');
  }
  return '';
}

function formatBlockerMessage(blocker: PRMergeBlocker, t: PRMergeBoxTranslator): string {
  switch (blocker.code) {
    case 'unresolved_conversations': {
      const count = blocker.count ?? 1;
      return count === 1
        ? t('prReview.mergeBox.blocker_unresolved_conversationsOne')
        : t('prReview.mergeBox.blocker_unresolved_conversationsMany', { count });
    }
    case 'unsigned_commits': {
      const count = blocker.count ?? 1;
      return count === 1
        ? t('prReview.mergeBox.blocker_unsigned_commitsOne')
        : t('prReview.mergeBox.blocker_unsigned_commitsMany', { count });
    }
    case 'linear_history_required':
      return t('prReview.mergeBox.blocker_linear_history_required');
    case 'strict_branch_currency':
      return t('prReview.mergeBox.blocker_strict_branch_currency');
    case 'conflicts':
      return t('prReview.mergeBox.blocker_conflicts');
    case 'locked':
      return t('prReview.mergeBox.blocker_locked');
    case 'required_status_checks':
      return t('prReview.mergeBox.blocker_required_status_checks');
    case 'ruleset_or_protection_blocked':
      return t('prReview.mergeBox.blocker_ruleset_or_protection_blocked');
    default:
      return '';
  }
}

/**
 * Only blockers not already owned by Review, Checks, Stack, Branch Currency,
 * or the Mergeability headline itself.
 */
function deriveUncoveredBlockerMessages(
  options: {
    status: PRMergeStatus | null;
    checksView: PullRequestChecksView;
    stack: PullRequestStack | null;
    isMultiActiveStack: boolean;
    behindCount: number | null;
  },
  t: PRMergeBoxTranslator
): string[] {
  const { status, checksView, stack, isMultiActiveStack, behindCount } = options;
  if (!status?.mergeBlockers?.length || status.draft) return [];

  return status.mergeBlockers
    .filter((blocker) => {
      if (blocker.code === 'draft') return false;
      if (blocker.code === 'conflicts' && status.mergeableState === 'dirty') return false;
      if (
        blocker.code === 'strict_branch_currency' &&
        (status.mergeableState === 'behind' ||
          (!isMultiActiveStack && (behindCount ?? 0) > 0) ||
          (isMultiActiveStack && stack?.history === 'not-linear'))
      ) {
        return false;
      }
      if (
        blocker.code === 'required_status_checks' &&
        checksView.isVisible &&
        (checksView.tone === 'danger' || checksView.tone === 'warning')
      ) {
        return false;
      }
      return true;
    })
    .map((blocker) => formatBlockerMessage(blocker, t))
    .filter(Boolean);
}

export function createPRMergeBoxChecklistViewModel(
  { status, stack, pullNumber, git }: PRMergeBoxChecklistInput,
  t: PRMergeBoxTranslator
): PRMergeBoxChecklistViewModel {
  const allowedMergeMethods = status?.allowedMergeMethods ?? ALL_PR_MERGE_METHODS;
  const isSoleActiveLayer = isSoleActiveStackLayer(stack, pullNumber, status?.baseRef);
  const isMultiActiveStack = Boolean(stack && !isSoleActiveLayer);
  const checksView = toPullRequestChecksView(status?.checkRollup);

  const behindValue = status?.behindBy;
  const behindCount =
    typeof behindValue === 'number' && Number.isFinite(behindValue) ? behindValue : null;

  const branchConflicts = status
    ? status.mergeable === false || status.mergeableState === 'dirty'
    : false;
  const branchMergeabilityKnown = status?.mergeable === true && status.mergeableState !== 'dirty';
  const showBranchUpdate =
    !isMultiActiveStack &&
    behindCount !== null &&
    behindCount > 0 &&
    Boolean(status?.viewerCanWriteHead) &&
    !branchConflicts;

  const gitUnavailableReason = git && !git.available ? git.reason : null;
  const stackRebaseOffered = Boolean(
    isMultiActiveStack &&
    status?.viewerCanMerge &&
    stack?.history === 'not-linear' &&
    stack.number &&
    stack.layers.length === stack.count &&
    stack.layers.every((layer) => isTerminalLayerState(layer.state) || Boolean(layer.headSha))
  );
  const showStackRebase = stackRebaseOffered && Boolean(git?.available);

  let landingLayers: PullRequestStackLayer[] = [];
  if (isMultiActiveStack && stack && stack.layers.length) {
    const index = findCurrentStackLayerIndex(stack, pullNumber);
    if (index >= 0) {
      landingLayers = stack.layers.slice(0, index + 1).filter((layer) => layer.state !== 'merged');
    }
  }
  const hasUnmergeableLowerLayer = landingLayers
    .slice(0, -1)
    .some((layer) => layer.state === 'draft' || layer.state === 'closed');

  const stackMergeBlockedCode = deriveStackMergeBlockedCode({
    stack,
    isMultiActiveStack,
    hasUnmergeableLowerLayer,
    gitUnavailableReason,
  });
  const stackRow = deriveStackRow(
    {
      stack,
      isSoleActiveLayer,
      hasUnmergeableLowerLayer,
      gitUnavailableReason,
    },
    t
  );
  const uncoveredBlockerMessages = deriveUncoveredBlockerMessages(
    {
      status,
      checksView,
      stack,
      isMultiActiveStack,
      behindCount,
    },
    t
  );
  const automationBadgeLabel = deriveAutomationBadgeLabel(status, t);
  const showMergeActions = Boolean(status?.viewerCanMerge && !status.draft);

  return {
    allowedMergeMethods,
    isSoleActiveLayer,
    isMultiActiveStack,
    checksView,
    behindCount,
    landingLayers,
    hasUnmergeableLowerLayer,
    showStackRebase,
    stackMergeBlockedCode,
    reviewRow: deriveReviewRow(status, t),
    checksRow: deriveChecksRow(checksView, t),
    stackRow,
    currencyRow: deriveCurrencyRow(status, behindCount, t),
    mergeabilityRow: deriveMergeabilityRow(status, t),
    uncoveredBlockerMessages,
    automationBadgeLabel,
    showBranchUpdate,
    branchMergeabilityKnown,
    showMergeActions,
  };
}
