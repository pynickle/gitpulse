import { computed, ref, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue';

import type { IssueAssigneeMutationResponse, IssueAssigneeUser } from '#shared/types/assignees';
import type { RepositoryLabel } from '#shared/types/labels';
import type { RepositoryMilestone } from '#shared/types/milestones';
import type { PullRequestDetailResponse, PullRequestDetailViewModel } from '#shared/types/pulls';

import {
  createEmptyRepoPermissions,
  normalizeRepoPermissions,
} from '../utils/createEmptyRepoPermissions';
import { createPullRequestDetailViewModel } from '../utils/createPullRequestDetailViewModel';
import { createTerminalPullRequestMergeStatus } from '../utils/createTerminalPullRequestMergeStatus';
import { getFetchErrorMessage } from '../utils/getFetchErrorMessage';
import { parseGitHubRepoPath } from '../utils/parseGitHubRepoPath';
import { usePRReviewers } from './usePRReviewers';
import { usePRTimeline } from './usePRTimeline';

export interface UsePRDetailSessionOptions {
  pullRequest: MaybeRefOrGetter<PullRequestDetailViewModel>;
  viewerLogin: MaybeRefOrGetter<string | undefined>;
  hideUnrequestedCopilot: MaybeRefOrGetter<boolean>;
  onReset?: () => void;
}

const hasHydratedPullRequestDetails = (
  pullRequest: PullRequestDetailViewModel | null | undefined
) => {
  if (!pullRequest) {
    return false;
  }

  return [
    'requested_reviewers',
    'commits',
    'changed_files',
    'additions',
    'deletions',
    'base',
    'head',
  ].some((key) => key in pullRequest);
};

/**
 * Pull request detail session: owns pull request hydration, repository
 * permissions, identity-scoped resets, and coordinates timeline and reviewer
 * lifecycles for the Pull Request Detail Overlay.
 */
export function usePRDetailSession({
  pullRequest,
  viewerLogin,
  hideUnrequestedCopilot,
  onReset,
}: UsePRDetailSessionOptions) {
  const { t } = useI18n();
  const apiFetch = useGitPulseApiFetch();

  const currentPullRequest = ref<PullRequestDetailViewModel>(toValue(pullRequest));
  const detailError = ref('');
  const repoPermissions = ref(createEmptyRepoPermissions());
  const mergeStatusRefreshVersion = shallowRef(0);

  let detailRequestId = 0;
  let permissionRequestId = 0;

  const repoInfo = computed(() => {
    const current = currentPullRequest.value;

    return (
      parseGitHubRepoPath(current?.repository_url) ||
      parseGitHubRepoPath(current?.base?.repo?.url) ||
      parseGitHubRepoPath(current?.head?.repo?.url) ||
      null
    );
  });

  const repoOwner = computed(() => repoInfo.value?.owner || '');
  const repoName = computed(() => repoInfo.value?.repo || '');

  const getPullRequestIdentity = () => {
    if (!repoOwner.value || !repoName.value || !currentPullRequest.value?.number) return '';
    return `${repoOwner.value}/${repoName.value}/${currentPullRequest.value.number}`;
  };

  /** Apply a response patch to a known-current pull request without replacing it wholesale. */
  const applyPullRequestPatch = (patch: Partial<PullRequestDetailViewModel>) => {
    if (!currentPullRequest.value) return;
    currentPullRequest.value = { ...currentPullRequest.value, ...patch };
  };

  const canEditLabels = computed(() => repoPermissions.value.canEditLabels);
  const canEditAssignees = computed(() => repoPermissions.value.canEditAssignees);
  const canEditMilestone = computed(() => repoPermissions.value.canEditMilestone);

  // Repo triage+ rights, or the author closing/reopening their own pull request.
  const canManagePullRequestState = computed(() => {
    if (repoPermissions.value.canManageItemState) return true;

    const authorLogin = currentPullRequest.value?.user?.login;
    const currentViewer = toValue(viewerLogin);
    return Boolean(authorLogin && authorLogin === currentViewer);
  });

  const activeMilestone = computed(() =>
    currentPullRequest.value?.milestone
      ? {
          number: currentPullRequest.value.milestone.number,
          title: currentPullRequest.value.milestone.title,
        }
      : null
  );

  const pullRequestAssignees = computed<IssueAssigneeUser[]>(() => {
    if (Array.isArray(currentPullRequest.value?.assignees)) {
      return currentPullRequest.value.assignees;
    }

    return currentPullRequest.value?.assignee ? [currentPullRequest.value.assignee] : [];
  });

  const reviewCommitId = computed(() => currentPullRequest.value?.head?.sha || '');

  const canOpenReviewWindow = computed(() =>
    Boolean(
      repoOwner.value && repoName.value && currentPullRequest.value?.number && reviewCommitId.value
    )
  );

  const terminalMergeStatus = computed(() =>
    createTerminalPullRequestMergeStatus(currentPullRequest.value)
  );

  const timelineState = usePRTimeline({
    repoInfo,
    pullNumber: () => currentPullRequest.value?.number,
    getIdentity: getPullRequestIdentity,
    setError: (message) => {
      detailError.value = message;
    },
  });

  const reviewersState = usePRReviewers({
    pullRequest: currentPullRequest,
    repoInfo,
    repoPermissions,
    hideUnrequestedCopilot,
    getIdentity: getPullRequestIdentity,
    applyPullRequestPatch,
    onReviewersRequested: () => {
      void timelineState.fetchTimeline();
    },
  });

  const fetchRepoPermissions = async () => {
    if (!repoInfo.value || !currentPullRequest.value?.number) return;

    const requestId = permissionRequestId + 1;
    permissionRequestId = requestId;

    try {
      const { owner, repo } = repoInfo.value;
      const permissionData = await apiFetch<Parameters<typeof normalizeRepoPermissions>[0]>(
        `/api/repos/${owner}/${repo}/permissions`,
        {
          method: 'GET',
        }
      );

      if (requestId !== permissionRequestId) {
        return;
      }

      if (permissionData) {
        repoPermissions.value = normalizeRepoPermissions(permissionData);
      }
    } catch (err) {
      console.error('Error fetching repository permissions:', err);
      if (requestId === permissionRequestId) {
        repoPermissions.value = createEmptyRepoPermissions();
      }
    }
  };

  const fetchPullRequestDetails = async () => {
    if (!repoInfo.value || !currentPullRequest.value?.number) {
      return;
    }

    const requestId = detailRequestId + 1;
    const pullRequestIdentity = getPullRequestIdentity();
    const basePullRequest = currentPullRequest.value;
    detailRequestId = requestId;
    detailError.value = '';

    try {
      const { owner, repo } = repoInfo.value;
      const pullNumber = currentPullRequest.value.number;

      const data = await apiFetch<PullRequestDetailResponse>(
        `/api/pulls/${owner}/${repo}/${pullNumber}`,
        {
          method: 'GET',
        }
      );

      if (requestId === detailRequestId && pullRequestIdentity === getPullRequestIdentity()) {
        currentPullRequest.value = createPullRequestDetailViewModel(data, {
          owner,
          repo,
          fallback: basePullRequest,
        });
        await reviewersState.loadReviewerSummary();
      }
    } catch (err: unknown) {
      console.error('Error fetching PR details:', err);
      if (requestId === detailRequestId && pullRequestIdentity === getPullRequestIdentity()) {
        currentPullRequest.value = basePullRequest;
        detailError.value = getFetchErrorMessage(err, t('detailOverlay.loadError.pullRequest'));
      }
    }
  };

  const refreshAfterStateChange = () => {
    void fetchPullRequestDetails();
    void timelineState.fetchTimeline();
  };

  const refreshAfterQuickReview = () => {
    mergeStatusRefreshVersion.value += 1;
    void reviewersState.loadReviewerSummary();
    void timelineState.fetchTimeline();
  };

  const refreshAfterHeadBranchUpdate = () => {
    void fetchPullRequestDetails();
  };

  const refreshAfterBranchUpdate = () => {
    void fetchPullRequestDetails();
    void timelineState.fetchTimeline();
  };

  const updateLabels = (labels: RepositoryLabel[]) => {
    applyPullRequestPatch({ labels });
  };

  const updateMilestone = (milestone: RepositoryMilestone | null) => {
    if (!currentPullRequest.value) return;
    applyPullRequestPatch({ milestone });
    void timelineState.fetchTimeline();
  };

  const updateAssignees = (
    assignees: IssueAssigneeUser[],
    issue?: IssueAssigneeMutationResponse
  ) => {
    applyPullRequestPatch({
      ...issue,
      assignees,
      assignee: issue?.assignee ?? assignees[0] ?? null,
    });
  };

  watch(
    () => toValue(pullRequest),
    (newPullRequest) => {
      detailRequestId += 1;
      permissionRequestId += 1;
      currentPullRequest.value = newPullRequest;
      detailError.value = '';
      repoPermissions.value = createEmptyRepoPermissions();
      mergeStatusRefreshVersion.value = 0;
      timelineState.reset();
      reviewersState.reset();
      onReset?.();

      if (newPullRequest) {
        void timelineState.fetchTimeline();
        void fetchRepoPermissions();
        if (hasHydratedPullRequestDetails(newPullRequest)) {
          void reviewersState.loadReviewerSummary();
          return;
        }

        void fetchPullRequestDetails();
      }
    },
    { immediate: true }
  );

  return {
    // Session & metadata state
    currentPullRequest,
    detailError,
    repoPermissions,
    mergeStatusRefreshVersion,
    repoInfo,
    repoOwner,
    repoName,
    canEditLabels,
    canEditAssignees,
    canEditMilestone,
    canManagePullRequestState,
    activeMilestone,
    pullRequestAssignees,
    reviewCommitId,
    canOpenReviewWindow,
    terminalMergeStatus,

    // Timeline state & actions
    timeline: timelineState.timeline,
    loadingTimeline: timelineState.loadingTimeline,
    hasNextTimelinePage: timelineState.hasNextTimelinePage,
    loadingMoreTimeline: timelineState.loadingMoreTimeline,
    resolvingReviewThreadId: timelineState.resolvingReviewThreadId,
    addTimelineEvent: timelineState.addTimelineEvent,
    fetchTimeline: timelineState.fetchTimeline,
    loadMoreTimeline: timelineState.loadMoreTimeline,
    toggleReviewThreadResolved: timelineState.toggleReviewThreadResolved,

    // Reviewers & Copilot Review Effort state & actions
    isReviewerPickerOpen: reviewersState.isReviewerPickerOpen,
    hasOpenedReviewerPicker: reviewersState.hasOpenedReviewerPicker,
    loadingReviewerCandidates: reviewersState.loadingReviewerCandidates,
    submittingReviewerRequest: reviewersState.submittingReviewerRequest,
    reviewerPickerError: reviewersState.reviewerPickerError,
    reviewerCandidates: reviewersState.reviewerCandidates,
    reviewerCandidateWarnings: reviewersState.reviewerCandidateWarnings,
    copilotReviewEffort: reviewersState.copilotReviewEffort,
    copilotReviewEfforts: reviewersState.copilotReviewEfforts,
    canRequestReviewers: reviewersState.canRequestReviewers,
    hidesCopilotOffer: reviewersState.hidesCopilotOffer,
    canRequestCopilot: reviewersState.canRequestCopilot,
    reviewerCount: reviewersState.reviewerCount,
    openReviewerPicker: reviewersState.openReviewerPicker,
    closeReviewerPicker: reviewersState.closeReviewerPicker,
    clearReviewerPickerError: reviewersState.clearReviewerPickerError,
    loadReviewerSummary: reviewersState.loadReviewerSummary,
    requestReviewerSelection: reviewersState.requestReviewerSelection,
    rerequestReviewer: reviewersState.rerequestReviewer,
    removeReviewerRequest: reviewersState.removeReviewerRequest,

    // Mutation & refresh coordinators
    fetchPullRequestDetails,
    refreshAfterStateChange,
    refreshAfterQuickReview,
    refreshAfterHeadBranchUpdate,
    refreshAfterBranchUpdate,
    updateLabels,
    updateMilestone,
    updateAssignees,
  };
}

export type PRDetailSession = ReturnType<typeof usePRDetailSession>;
