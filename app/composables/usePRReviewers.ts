import {
  computed,
  onScopeDispose,
  ref,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue';

import type {
  PullRequestReviewerCandidate as PRReviewerCandidate,
  PullRequestReviewerCandidateWarning as PRReviewerCandidateWarning,
  PullRequestReviewerCandidatesResponse as PRReviewerCandidatesResponse,
  PullRequestReviewerMutationPayload as PRReviewerMutationPayload,
  PullRequestReviewerMutationResponse as PRReviewerMutationResponse,
  PullRequestReviewerSummaryItem as PRReviewerSummaryItem,
  PullRequestReviewerSummaryWarning as PRReviewerSummaryWarning,
  PullRequestReviewersSummary as PRReviewersSummary,
} from '#shared/types/pr-reviewers';
import type { PullRequestDetailViewModel } from '#shared/types/pulls';
import {
  hidesUnrequestedCopilot,
  isCopilotReviewer,
  type CopilotReviewEffort,
} from '#shared/utils/copilot-review';

import type { RepoPermissions } from '../utils/createEmptyRepoPermissions';
import { getFetchErrorMessage } from '../utils/getFetchErrorMessage';
import type { GitHubRepoPath } from '../utils/parseGitHubRepoPath';

export type {
  PullRequestReviewerCandidate as PRReviewerCandidate,
  PullRequestReviewerCandidateWarning as PRReviewerCandidateWarning,
  PullRequestReviewerCandidatesResponse as PRReviewerCandidatesResponse,
  PullRequestReviewerKind as PRReviewerKind,
  PullRequestReviewerMutationPayload as PRReviewerMutationPayload,
  PullRequestReviewerMutationResponse as PRReviewerMutationResponse,
  PullRequestReviewerRequestedTeam as PRReviewerRequestedTeam,
  PullRequestReviewerRequestedUser as PRReviewerRequestedUser,
  PullRequestReviewerStatus as PRReviewerStatus,
  PullRequestReviewerSummaryItem as PRReviewerSummaryItem,
  PullRequestReviewerSummaryWarning as PRReviewerSummaryWarning,
  PullRequestReviewersSummary as PRReviewersSummary,
} from '#shared/types/pr-reviewers';

export const createEmptyPRReviewersSummary = (
  warnings: PRReviewerSummaryWarning[] = []
): PRReviewersSummary => ({
  items: [],
  requestedUsers: [],
  requestedTeams: [],
  counts: {
    requested: 0,
    approved: 0,
    changes_requested: 0,
    commented: 0,
    dismissed: 0,
    pending: 0,
    unknown: 0,
    total: 0,
    users: 0,
    teams: 0,
  },
  warnings,
});

export interface UsePRReviewersOptions {
  pullRequest: MaybeRefOrGetter<PullRequestDetailViewModel | null | undefined>;
  repoInfo: MaybeRefOrGetter<GitHubRepoPath | null>;
  repoPermissions: MaybeRefOrGetter<RepoPermissions>;
  hideUnrequestedCopilot: MaybeRefOrGetter<boolean>;
  getIdentity: () => string;
  applyPullRequestPatch: (patch: Partial<PullRequestDetailViewModel>) => void;
  onReviewersRequested?: () => void;
}

const createReviewerMutationPayload = (
  reviewer: PRReviewerSummaryItem
): PRReviewerMutationPayload => {
  if (reviewer.kind === 'team') {
    return { teamReviewers: reviewer.slug ? [reviewer.slug] : [] };
  }

  return { reviewers: reviewer.login ? [reviewer.login] : [] };
};

export function usePRReviewers({
  pullRequest,
  repoInfo,
  repoPermissions,
  hideUnrequestedCopilot,
  getIdentity,
  applyPullRequestPatch,
  onReviewersRequested,
}: UsePRReviewersOptions) {
  const { t } = useI18n();
  const apiFetch = useGitPulseApiFetch();
  const { openModal, closeModal } = useModalState();

  const isReviewerPickerOpen = shallowRef(false);
  const hasOpenedReviewerPicker = shallowRef(false);
  const loadingReviewerCandidates = shallowRef(false);
  const submittingReviewerRequest = shallowRef(false);
  const reviewerRequestsAvailable = shallowRef<boolean | null>(null);
  const reviewerPickerError = shallowRef('');
  const reviewerCandidates = ref<PRReviewerCandidate[]>([]);
  const reviewerCandidateWarnings = ref<PRReviewerCandidateWarning[]>([]);
  const selectedCopilotReviewEffort = shallowRef<CopilotReviewEffort | null>();
  const copilotReviewEfforts = shallowRef<CopilotReviewEffort[]>();
  const copilotRequestsAvailable = shallowRef<boolean | null>(null);

  let reviewerCandidateRequestId = 0;
  let reviewerSummaryRequestId = 0;
  let resetGeneration = 0;

  const copilotReviewEffort = computed({
    get: () =>
      selectedCopilotReviewEffort.value === undefined
        ? toValue(pullRequest)?.reviewers?.items.find(isCopilotReviewer)?.copilotReviewEffort
        : (selectedCopilotReviewEffort.value ?? undefined),
    set: (effort: CopilotReviewEffort | undefined) => {
      selectedCopilotReviewEffort.value = effort ?? null;
    },
  });

  const canRequestReviewers = computed(() => {
    const permissions = toValue(repoPermissions);
    return (
      Boolean(permissions.admin || permissions.maintain || permissions.push) &&
      reviewerRequestsAvailable.value !== false
    );
  });

  const hidesCopilotOffer = computed(() => {
    const current = toValue(pullRequest);
    return hidesUnrequestedCopilot({
      hiding: toValue(hideUnrequestedCopilot),
      reviewerItems: current?.reviewers?.items,
      requestedReviewers: current?.requested_reviewers,
    });
  });

  // Use GitHub's offered reviewer, independently of collaborator write permissions.
  const canRequestCopilot = computed(() => {
    const current = toValue(pullRequest);
    return (
      Boolean(copilotRequestsAvailable.value ?? current?.reviewers?.canRequestCopilot) &&
      current?.state === 'open' &&
      !current.merged &&
      !current.merged_at
    );
  });

  const reviewerCount = computed(() => {
    const current = toValue(pullRequest);
    const summaryItems = current?.reviewers?.items;
    if (summaryItems) {
      return summaryItems.length;
    }
    return (current?.requested_reviewers?.length ?? 0) + (current?.requested_teams?.length ?? 0);
  });

  watch(isReviewerPickerOpen, (open, wasOpen) => {
    if (open && !wasOpen) {
      openModal();
    } else if (!open && wasOpen) {
      closeModal();
    }
  });

  onScopeDispose(() => {
    if (isReviewerPickerOpen.value) {
      closeModal();
    }
  });

  const invalidateReviewerSummaryRequests = () => {
    reviewerSummaryRequestId += 1;
  };

  const loadReviewerSummary = async () => {
    const targetRepo = toValue(repoInfo);
    const pullNumber = toValue(pullRequest)?.number;
    if (!targetRepo || !pullNumber) {
      return;
    }

    const requestId = reviewerSummaryRequestId + 1;
    const pullRequestIdentity = getIdentity();
    reviewerSummaryRequestId = requestId;

    try {
      const reviewers = await apiFetch<PRReviewersSummary>(
        `/api/pulls/${targetRepo.owner}/${targetRepo.repo}/${pullNumber}/reviewers`,
        { method: 'GET' }
      );

      if (
        requestId !== reviewerSummaryRequestId ||
        pullRequestIdentity !== getIdentity() ||
        !toValue(pullRequest)
      ) {
        return;
      }

      applyPullRequestPatch({ reviewers });
    } catch (err: unknown) {
      console.error('Error fetching pull request reviewer summary:', err);
      if (
        requestId === reviewerSummaryRequestId &&
        pullRequestIdentity === getIdentity() &&
        toValue(pullRequest)
      ) {
        applyPullRequestPatch({
          reviewers: createEmptyPRReviewersSummary([
            {
              source: 'reviewer-summary',
              message: getFetchErrorMessage(err, t('prReview.reviewerPicker.summaryLoadFailed')),
            },
          ]),
        });
      }
    }
  };

  const loadReviewerCandidates = async (query = '') => {
    const targetRepo = toValue(repoInfo);
    const pullNumber = toValue(pullRequest)?.number;
    if (!targetRepo || !pullNumber) {
      return;
    }

    const requestId = reviewerCandidateRequestId + 1;
    const pullRequestIdentity = getIdentity();
    reviewerCandidateRequestId = requestId;
    loadingReviewerCandidates.value = true;
    reviewerPickerError.value = '';
    reviewerCandidateWarnings.value = [];

    try {
      const data = await apiFetch<PRReviewerCandidatesResponse>(
        `/api/pulls/${targetRepo.owner}/${targetRepo.repo}/${pullNumber}/reviewers/candidates`,
        {
          method: 'GET',
          query: query ? { q: query } : undefined,
        }
      );

      if (requestId !== reviewerCandidateRequestId || pullRequestIdentity !== getIdentity()) {
        return;
      }

      reviewerCandidates.value = data.items ?? [];
      reviewerCandidateWarnings.value = data.warnings ?? [];
      reviewerRequestsAvailable.value = data.canRequestReviewers;
      copilotReviewEfforts.value = data.copilotReviewEfforts;
      copilotRequestsAvailable.value = data.canRequestCopilot ?? null;
      if (!data.canRequestReviewers && (hidesCopilotOffer.value || !canRequestCopilot.value)) {
        isReviewerPickerOpen.value = false;
      }
    } catch (err: unknown) {
      console.error('Error fetching pull request reviewer candidates:', err);
      if (requestId === reviewerCandidateRequestId) {
        reviewerCandidates.value = [];
        reviewerCandidateWarnings.value = [];
        reviewerPickerError.value = getFetchErrorMessage(
          err,
          t('prReview.reviewerPicker.loadFailed')
        );
      }
    } finally {
      if (requestId === reviewerCandidateRequestId) {
        loadingReviewerCandidates.value = false;
      }
    }
  };

  const openReviewerPicker = () => {
    if (!canRequestReviewers.value && (hidesCopilotOffer.value || !canRequestCopilot.value)) {
      return;
    }

    hasOpenedReviewerPicker.value = true;
    isReviewerPickerOpen.value = true;
    void loadReviewerCandidates();
  };

  const closeReviewerPicker = () => {
    isReviewerPickerOpen.value = false;
  };

  const clearReviewerPickerError = () => {
    reviewerPickerError.value = '';
  };

  const requestReviewerSelection = async (payload: PRReviewerMutationPayload) => {
    const targetRepo = toValue(repoInfo);
    const pullNumber = toValue(pullRequest)?.number;
    if (!targetRepo || !pullNumber) {
      return;
    }

    const generation = resetGeneration;
    const pullRequestIdentity = getIdentity();
    const isCurrent = () => generation === resetGeneration && pullRequestIdentity === getIdentity();
    submittingReviewerRequest.value = true;
    reviewerPickerError.value = '';

    try {
      const requestBody: PRReviewerMutationPayload = {
        ...payload,
        ...(payload.reviewers?.some((login) => isCopilotReviewer({ login })) &&
        copilotReviewEffort.value
          ? { copilotReviewEffort: copilotReviewEffort.value }
          : {}),
      };
      const data = await apiFetch<PRReviewerMutationResponse>(
        `/api/repos/${targetRepo.owner}/${targetRepo.repo}/pulls/${pullNumber}/reviewers`,
        {
          method: 'POST',
          body: requestBody,
        }
      );

      const current = toValue(pullRequest);
      if (!isCurrent() || !current) {
        return;
      }

      applyPullRequestPatch({
        ...data.pullRequest,
        reviewers: data.reviewers ?? current.reviewers,
      });
      invalidateReviewerSummaryRequests();
      isReviewerPickerOpen.value = false;
      reviewerCandidates.value = [];
      reviewerCandidateWarnings.value = [];
      onReviewersRequested?.();
    } catch (err: unknown) {
      console.error('Error requesting pull request reviewers:', err);
      if (isCurrent()) {
        const message = getFetchErrorMessage(err, t('prReview.reviewerPicker.requestFailed'));
        await Promise.allSettled([loadReviewerSummary(), loadReviewerCandidates()]);
        if (isCurrent()) reviewerPickerError.value = message;
      }
    } finally {
      if (isCurrent()) {
        submittingReviewerRequest.value = false;
      }
    }
  };

  const rerequestReviewer = async (reviewer: PRReviewerSummaryItem) => {
    if (
      !(isCopilotReviewer(reviewer) ? canRequestCopilot.value : canRequestReviewers.value) ||
      reviewer.requested
    ) {
      return;
    }

    const payload = createReviewerMutationPayload(reviewer);
    if (!payload.reviewers?.length && !payload.teamReviewers?.length) {
      return;
    }

    await requestReviewerSelection(payload);
  };

  const removeReviewerRequest = async (reviewer: PRReviewerSummaryItem) => {
    const targetRepo = toValue(repoInfo);
    const pullNumber = toValue(pullRequest)?.number;
    if (!targetRepo || !pullNumber || !reviewer.removable) {
      return;
    }

    const payload = createReviewerMutationPayload(reviewer);
    if (!payload.reviewers?.length && !payload.teamReviewers?.length) {
      return;
    }

    const generation = resetGeneration;
    const pullRequestIdentity = getIdentity();
    const isCurrent = () => generation === resetGeneration && pullRequestIdentity === getIdentity();
    reviewerPickerError.value = '';

    try {
      const data = await apiFetch<PRReviewerMutationResponse>(
        `/api/repos/${targetRepo.owner}/${targetRepo.repo}/pulls/${pullNumber}/reviewers`,
        {
          method: 'DELETE',
          body: payload,
        }
      );

      const current = toValue(pullRequest);
      if (!isCurrent() || !current) {
        return;
      }

      applyPullRequestPatch({
        ...data.pullRequest,
        reviewers: data.reviewers ?? current.reviewers,
      });
      invalidateReviewerSummaryRequests();
      reviewerPickerError.value = '';
    } catch (err: unknown) {
      console.error('Error removing pull request reviewer:', err);
      if (isCurrent()) {
        reviewerPickerError.value = getFetchErrorMessage(
          err,
          t('prReview.reviewerPicker.removeFailed')
        );
      }
    }
  };

  const reset = () => {
    resetGeneration += 1;
    isReviewerPickerOpen.value = false;
    loadingReviewerCandidates.value = false;
    submittingReviewerRequest.value = false;
    reviewerRequestsAvailable.value = null;
    selectedCopilotReviewEffort.value = undefined;
    copilotReviewEfforts.value = undefined;
    copilotRequestsAvailable.value = null;
    reviewerPickerError.value = '';
    reviewerCandidates.value = [];
    reviewerCandidateWarnings.value = [];
    reviewerCandidateRequestId += 1;
    invalidateReviewerSummaryRequests();
  };

  return {
    isReviewerPickerOpen,
    hasOpenedReviewerPicker,
    loadingReviewerCandidates,
    submittingReviewerRequest,
    reviewerPickerError,
    reviewerCandidates,
    reviewerCandidateWarnings,
    copilotReviewEffort,
    copilotReviewEfforts,
    canRequestReviewers,
    hidesCopilotOffer,
    canRequestCopilot,
    reviewerCount,
    openReviewerPicker,
    closeReviewerPicker,
    clearReviewerPickerError,
    loadReviewerSummary,
    loadReviewerCandidates,
    requestReviewerSelection,
    rerequestReviewer,
    removeReviewerRequest,
    reset,
  };
}
