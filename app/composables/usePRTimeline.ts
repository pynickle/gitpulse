import { ref, shallowRef, toValue, type MaybeRefOrGetter } from 'vue';

import { getFetchErrorMessage } from '../utils/getFetchErrorMessage';
import type { GitHubRepoPath } from '../utils/parseGitHubRepoPath';
import type { PRTimelineItem } from './usePRTimelineEvents';

interface PRTimelineResponse {
  timeline?: PRTimelineItem[];
  pageInfo?: { hasNextPage?: boolean };
}

export interface UsePRTimelineOptions {
  repoInfo: MaybeRefOrGetter<GitHubRepoPath | null>;
  pullNumber: MaybeRefOrGetter<number | null | undefined>;
  getIdentity: () => string;
  setError?: (message: string) => void;
}

/**
 * Owns pull request timeline pagination, optimistic comment append, and
 * review-thread resolve/unresolve mutations with stale-request guards.
 */
export function usePRTimeline({
  repoInfo,
  pullNumber,
  getIdentity,
  setError,
}: UsePRTimelineOptions) {
  const { t } = useI18n();
  const apiFetch = useGitPulseApiFetch();

  const timeline = ref<PRTimelineItem[]>([]);
  const loadingTimeline = ref(false);
  const hasNextTimelinePage = ref(false);
  const loadingMoreTimeline = ref(false);
  const resolvingReviewThreadId = shallowRef<string | null>(null);

  let timelineRequestId = 0;
  let currentTimelinePage = 1;
  let resetGeneration = 0;

  const addTimelineEvent = (event: PRTimelineItem) => {
    timeline.value.push(event);
  };

  const fetchTimeline = async () => {
    const targetRepo = toValue(repoInfo);
    const currentPullNumber = toValue(pullNumber);
    if (!targetRepo || !currentPullNumber) {
      return;
    }

    const requestId = timelineRequestId + 1;
    const pullRequestIdentity = getIdentity();
    timelineRequestId = requestId;
    loadingTimeline.value = true;
    currentTimelinePage = 1;
    hasNextTimelinePage.value = false;

    try {
      const page = await apiFetch<PRTimelineResponse>(
        `/api/pulls/${targetRepo.owner}/${targetRepo.repo}/${currentPullNumber}/timeline`,
        { method: 'GET', query: { page: 1 } }
      );

      if (requestId === timelineRequestId && pullRequestIdentity === getIdentity()) {
        timeline.value = page?.timeline || [];
        hasNextTimelinePage.value = Boolean(page?.pageInfo?.hasNextPage);
      }
    } catch (err: unknown) {
      console.error('Error fetching PR timeline:', err);
      if (requestId === timelineRequestId) {
        timeline.value = [];
        hasNextTimelinePage.value = false;
      }
    } finally {
      if (requestId === timelineRequestId) {
        loadingTimeline.value = false;
      }
    }
  };

  const loadMoreTimeline = async () => {
    const targetRepo = toValue(repoInfo);
    const currentPullNumber = toValue(pullNumber);
    if (
      !targetRepo ||
      !currentPullNumber ||
      !hasNextTimelinePage.value ||
      loadingMoreTimeline.value
    ) {
      return;
    }

    const requestId = timelineRequestId;
    const pullRequestIdentity = getIdentity();
    const nextPage = currentTimelinePage + 1;
    loadingMoreTimeline.value = true;

    try {
      const data = await apiFetch<PRTimelineResponse>(
        `/api/pulls/${targetRepo.owner}/${targetRepo.repo}/${currentPullNumber}/timeline`,
        {
          method: 'GET',
          query: { page: nextPage },
        }
      );

      if (requestId === timelineRequestId && pullRequestIdentity === getIdentity()) {
        timeline.value = [...timeline.value, ...(data?.timeline || [])];
        hasNextTimelinePage.value = Boolean(data?.pageInfo?.hasNextPage);
        currentTimelinePage = nextPage;
      }
    } catch (err: unknown) {
      console.error('Error loading more PR timeline:', err);
    } finally {
      if (requestId === timelineRequestId) {
        loadingMoreTimeline.value = false;
      }
    }
  };

  const toggleReviewThreadResolved = async (threadId: string, resolved: boolean) => {
    const targetRepo = toValue(repoInfo);
    const currentPullNumber = toValue(pullNumber);
    if (!targetRepo || !currentPullNumber || resolvingReviewThreadId.value) {
      return;
    }

    const generation = resetGeneration;
    const pullRequestIdentity = getIdentity();
    const isCurrent = () => generation === resetGeneration && pullRequestIdentity === getIdentity();
    resolvingReviewThreadId.value = threadId;
    setError?.('');

    try {
      await apiFetch(
        `/api/repos/${targetRepo.owner}/${targetRepo.repo}/pulls/${currentPullNumber}/review-threads/${encodeURIComponent(threadId)}/resolve`,
        {
          method: 'POST',
          body: { resolved },
        }
      );

      if (isCurrent()) {
        await fetchTimeline();
      }
    } catch (err: unknown) {
      console.error('Error updating pull request review thread:', err);
      if (isCurrent()) {
        setError?.(
          getFetchErrorMessage(
            err,
            resolved ? t('prReview.resolveThreadFailed') : t('prReview.unresolveThreadFailed')
          )
        );
      }
    } finally {
      if (isCurrent()) {
        resolvingReviewThreadId.value = null;
      }
    }
  };

  const reset = () => {
    resetGeneration += 1;
    timelineRequestId += 1;
    timeline.value = [];
    loadingTimeline.value = false;
    currentTimelinePage = 1;
    hasNextTimelinePage.value = false;
    loadingMoreTimeline.value = false;
    resolvingReviewThreadId.value = null;
  };

  return {
    timeline,
    loadingTimeline,
    hasNextTimelinePage,
    loadingMoreTimeline,
    resolvingReviewThreadId,
    addTimelineEvent,
    fetchTimeline,
    loadMoreTimeline,
    toggleReviewThreadResolved,
    reset,
  };
}
