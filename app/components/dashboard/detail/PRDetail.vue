<template>
  <ScrollArea
    @scroll-element="detailScrollRef = $event"
    class="pr-detail-layout"
    :class="{ 'pr-detail-layout--review': isReviewWindowOpen }"
    @scroll="onCompactHeaderScroll"
    media="(max-width: 1024px)"
    :disabled="isReviewWindowOpen"
  >
    <PRReviewWorkspace
      v-if="isReviewWindowOpen"
      :owner="repoOwner"
      :repo="repoName"
      :pull-number="currentPullRequest?.number || 0"
      :commit-id="reviewCommitId"
      :title="currentPullRequest?.title"
      :changed-files="currentPullRequest?.changed_files"
      :additions="currentPullRequest?.additions"
      :deletions="currentPullRequest?.deletions"
      :stack="currentPullRequest?.stack"
      @close="closeReviewWindow"
      @switch-pull-request="switchToPullRequest"
    />

    <div
      v-else
      class="detail-columns"
      :class="{ 'detail-columns--sidebar-hidden': detailSidebarHidden }"
    >
      <ScrollArea
        @scroll-element="mainColumnRef = $event"
        class="detail-main-column"
        @scroll="onCompactHeaderScroll"
        media="(min-width: 1025px)"
      >
        <div
          v-if="detailError"
          class="gp-notice gp-notice--danger gp-notice--compact pr-detail__error"
          role="alert"
        >
          <p class="pr-detail__error-text">{{ detailError }}</p>
        </div>

        <div ref="detailHeaderRef" class="detail-header-boundary">
          <PRHeader
            :pull-request="currentPullRequest"
            :repo-owner="repoOwner"
            :repo-name="repoName"
            @switch-pull-request="switchToPullRequest"
          />
        </div>

        <div class="pr-detail-section">
          <div
            class="pr-detail-tabs"
            role="tablist"
            :aria-label="t('prReview.panel.switch')"
            @keydown="handlePanelTablistKeydown"
          >
            <button
              v-for="tab in panelTabs"
              :key="tab.value"
              type="button"
              role="tab"
              class="pr-detail-tabs__tab"
              :class="{ 'is-active': activePanel === tab.value }"
              :aria-selected="activePanel === tab.value"
              :tabindex="activePanel === tab.value ? 0 : -1"
              @click="selectPanel(tab.value)"
            >
              <component
                :is="tab.icon"
                :size="14"
                class="pr-detail-tabs__icon"
                aria-hidden="true"
              />
              <span>{{ tab.label }}</span>
              <span
                v-if="tab.value === 'commits' && commitCountLabel !== null"
                class="pr-detail-tabs__count"
              >
                {{ commitCountLabel }}
              </span>
            </button>
          </div>

          <div v-show="activePanel === 'conversation'" class="pr-detail-panel" role="tabpanel">
            <div class="pr-detail__timeline">
              <PRTimelineEvents
                :timeline="timeline"
                :loading="loadingTimeline"
                :repo-owner="repoOwner"
                :repo-name="repoName"
                :pull-number="currentPullRequest?.number || 0"
                :stack="currentPullRequest?.stack ?? null"
                :active-milestone="activeMilestone"
                :has-next-page="hasNextTimelinePage"
                :loading-more="loadingMoreTimeline"
                :resolving-review-thread-id="resolvingReviewThreadId"
                @switch-issue="switchToIssue"
                @switch-pull-request="switchToPullRequest"
                @comment-created="addTimelineEvent"
                @load-more="loadMoreTimeline"
                @toggle-review-thread="toggleReviewThreadResolved"
              />
            </div>

            <PRMergeBox
              v-if="repoOwner && repoName && currentPullRequest?.number"
              class="pr-detail__merge-box"
              :owner="repoOwner"
              :repo="repoName"
              :pull-number="currentPullRequest.number"
              :stack="currentPullRequest.stack ?? null"
              :git="currentPullRequest.git ?? null"
              :initial-status="terminalMergeStatus"
              :refresh-version="mergeStatusRefreshVersion"
              @head-branch-updated="handlePullRequestHeadBranchUpdated"
              @branch-updated="handlePullRequestBranchUpdated"
              @merged="handlePullRequestMerged"
              @select-layer="switchToPullRequest(repoOwner, repoName, $event)"
            />
          </div>

          <div
            v-show="activePanel === 'commits'"
            class="pr-detail-panel pr-detail-panel--commits"
            role="tabpanel"
          >
            <div v-if="commitsShowPagination" class="pr-detail-commits-toolbar">
              <DashboardPagination
                :pagination="commitsPagination"
                current-page-only
                @change="handleCommitsPageChange"
              />
            </div>

            <RepoCommitList
              :items="commitItems"
              :loading="commitsLoading"
              :error="commitsError"
              :empty-message="t('prReview.panel.commitsEmpty')"
              @retry="refreshCommits"
            />
          </div>
        </div>
      </ScrollArea>

      <DetailSidebarColumn :hidden="detailSidebarHidden">
        <ScrollArea class="sidebar-scroll" media="(min-width: 1025px)">
          <DetailLabels
            :labels="currentPullRequest?.labels || []"
            :can-edit-labels="canEditLabels"
            :repo-info="repoInfo"
            :number="currentPullRequest?.number || null"
            @update:labels="updateLabels"
          />

          <DetailAssignees
            :assignees="pullRequestAssignees"
            :can-edit-assignees="canEditAssignees"
            :issue-number="currentPullRequest?.number || null"
            :repo-info="repoInfo"
            @update:assignees="updateAssignees"
          />

          <DetailMilestone
            :milestone="currentPullRequest?.milestone ?? null"
            :can-edit-milestone="canEditMilestone"
            :number="currentPullRequest?.number || null"
            :repo-info="repoInfo"
            @update:milestone="updateMilestone"
          />

          <PRActions
            v-model:copilot-review-effort="copilotReviewEffort"
            :hide-unrequested-copilot="settings.navigation.hideUnrequestedCopilot"
            :copilot-review-efforts="copilotReviewEfforts"
            :requesting-reviewers="submittingReviewerRequest"
            :requested-reviewers="currentPullRequest?.requested_reviewers || []"
            :requested-teams="currentPullRequest?.requested_teams || []"
            :reviewers="currentPullRequest?.reviewers"
            :reviewer-error="reviewerPickerError"
            :can-request-reviewers="canRequestReviewers"
            :can-request-copilot="canRequestCopilot"
            :can-open-review="canOpenReviewWindow"
            :html-url="currentPullRequest?.html_url"
            :created-at="currentPullRequest?.created_at"
            :updated-at="currentPullRequest?.updated_at"
            :merged-at="currentPullRequest?.merged_at || undefined"
            :commits="currentPullRequest?.commits"
            :changed-files="currentPullRequest?.changed_files"
            :additions="currentPullRequest?.additions"
            :deletions="currentPullRequest?.deletions"
            :source-notification="sourceNotification"
            :pr-state="currentPullRequest?.state"
            :merged="Boolean(currentPullRequest?.merged || currentPullRequest?.merged_at)"
            :can-manage-state="canManagePullRequestState"
            :can-manage-item-state="repoPermissions.canManageItemState"
            :repo-info="repoInfo"
            :pr-number="currentPullRequest?.number"
            :draft="Boolean(currentPullRequest?.draft)"
            :head-sha="reviewCommitId"
            :author-login="currentPullRequest?.user?.login"
            :viewer-login="sessionUser?.login"
            @open-reviewers="openReviewerPicker"
            @open-review="openReviewWindow"
            @open-commits="openCommitsPanel"
            @request-reviewer="rerequestReviewer"
            @remove-reviewer="removeReviewerRequest"
            @state-updated="handlePullRequestStateUpdated"
            @archive-updated="handlePullRequestStateUpdated"
            @review-submitted="handleQuickReviewSubmitted"
          />

          <PRReviewerRequestModal
            :hide-copilot="hidesCopilotOffer"
            :copilot-review-effort="copilotReviewEffort"
            v-if="hasOpenedReviewerPicker"
            :is-visible="isReviewerPickerOpen"
            :candidates="reviewerCandidates"
            :warnings="reviewerCandidateWarnings"
            :loading="loadingReviewerCandidates"
            :submitting="submittingReviewerRequest"
            :error="reviewerPickerError"
            @close="closeReviewerPicker"
            @submit="requestReviewerSelection"
            @clear-error="clearReviewerPickerError"
          />
        </ScrollArea>
      </DetailSidebarColumn>
    </div>
  </ScrollArea>
</template>

<script setup lang="ts">
import { GitCommitHorizontalIcon, MessagesSquareIcon } from '@lucide/vue';
import {
  computed,
  defineAsyncComponent,
  nextTick,
  ref,
  shallowRef,
  watch,
  type Component,
} from 'vue';

import type { DashboardNotification } from '#shared/types/notifications';
import type { PullRequestDetailViewModel } from '#shared/types/pulls';
import { resolveDetailSidebarMetadataCount } from '#shared/utils/detail-overlay-presentation';
import DashboardPagination from '~/components/dashboard/DashboardPagination.vue';
import DetailAssignees from '~/components/dashboard/detail/DetailAssignees.vue';
import DetailLabels from '~/components/dashboard/detail/DetailLabels.vue';
import DetailMilestone from '~/components/dashboard/detail/DetailMilestone.vue';
import DetailSidebarColumn from '~/components/dashboard/detail/DetailSidebarColumn.vue';
import RepoCommitList from '~/components/dashboard/detail/RepoCommitList.vue';
import PRActions from '~/components/dashboard/pr/PRActions.vue';
import PRHeader from '~/components/dashboard/pr/PRHeader.vue';
import PRMergeBox from '~/components/dashboard/pr/PRMergeBox.vue';
import PRTimelineEvents from '~/components/dashboard/pr/PRTimelineEvents.vue';
import ScrollArea from '~/components/ui/ScrollArea.vue';
import { useDetailOverlayChrome } from '~/composables/useDetailOverlayChrome';
import { usePRCommitList } from '~/composables/usePRCommitList';
import { usePRDetailSession } from '~/composables/usePRDetailSession';
import { formatPageMetaDescription } from '~/utils/formatPageMetaDescription';
import { handleRovingTablistKeydown } from '~/utils/handleRovingTablistKeydown';

type PRDetailPanel = 'conversation' | 'commits';

interface PRPanelTab {
  value: PRDetailPanel;
  label: string;
  icon: Component;
}

const { pullRequest, reviewActive } = defineProps<{
  pullRequest: PullRequestDetailViewModel;
  reviewActive?: boolean;
  detailSidebarHidden?: boolean;
  sourceNotification?: DashboardNotification | null;
}>();

const PRReviewWorkspace = defineAsyncComponent(
  () => import('~/components/dashboard/pr/PRReviewWorkspace.vue')
);
const PRReviewerRequestModal = defineAsyncComponent(
  () => import('~/components/dashboard/pr/PRReviewerRequestModal.vue')
);

type DetailSummaryTone = 'open' | 'closed' | 'merged' | 'draft';

interface CompactHeaderSummary {
  title?: string;
  number?: number | string;
  state?: string;
  stateTone?: DetailSummaryTone;
}

const emit = defineEmits<{
  (e: 'switch-issue', owner: string, repo: string, issueNumber: number): void;
  (
    e: 'switch-pull-request',
    owner: string,
    repo: string,
    pullNumber: number,
    openReview?: boolean
  ): void;
  (e: 'update:review-active', isActive: boolean): void;
  (e: 'update:compact-header-visible', visible: boolean): void;
  (e: 'update:compact-header-summary', summary: CompactHeaderSummary): void;
  (e: 'open-review'): void;
  (e: 'close-review'): void;
}>();

const { t } = useI18n();
const { user: sessionUser } = useUserSession();
const { settings } = useUserSettings();
const detailOverlayChrome = useDetailOverlayChrome();

const isReviewWindowOpen = shallowRef(false);
const activePanel = shallowRef<PRDetailPanel>('conversation');
const detailScrollRef = ref<HTMLElement | null>(null);
const mainColumnRef = ref<HTMLElement | null>(null);
const detailHeaderRef = ref<HTMLElement | null>(null);

const {
  isCompactHeaderVisible,
  onScroll: onCompactHeaderScroll,
  reset: resetCompactHeader,
} = useDetailCompactHeader({
  scrollContainers: [mainColumnRef, detailScrollRef],
  headerElement: detailHeaderRef,
  thresholdSelector: '[data-detail-compact-threshold]',
});

const {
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
  timeline,
  loadingTimeline,
  hasNextTimelinePage,
  loadingMoreTimeline,
  resolvingReviewThreadId,
  addTimelineEvent,
  loadMoreTimeline,
  toggleReviewThreadResolved,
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
  requestReviewerSelection,
  rerequestReviewer,
  removeReviewerRequest,
  refreshAfterStateChange,
  refreshAfterQuickReview,
  refreshAfterHeadBranchUpdate,
  refreshAfterBranchUpdate,
  updateLabels,
  updateMilestone,
  updateAssignees,
} = usePRDetailSession({
  pullRequest: () => pullRequest,
  viewerLogin: () => sessionUser.value?.login,
  hideUnrequestedCopilot: () => settings.value.navigation.hideUnrequestedCopilot,
  onReset: () => {
    isReviewWindowOpen.value = false;
    activePanel.value = 'conversation';
    resetCompactHeader();
  },
});

// SEO: dynamic title based on PR
usePageMeta(
  computed(() => currentPullRequest.value?.title),
  {
    description: computed(() => formatPageMetaDescription(currentPullRequest.value?.body)),
  }
);

const compactHeaderState = computed(() => {
  if (currentPullRequest.value?.merged || currentPullRequest.value?.merged_at) return 'merged';
  if (currentPullRequest.value?.state === 'closed') return 'closed';
  if (currentPullRequest.value?.draft) return 'draft';
  return currentPullRequest.value?.state || 'closed';
});

const compactHeaderSummary = computed<CompactHeaderSummary>(() => {
  const state = compactHeaderState.value;

  return {
    title: currentPullRequest.value?.title,
    number: currentPullRequest.value?.number,
    state,
    stateTone: state === 'open' || state === 'merged' || state === 'draft' ? state : 'closed',
  };
});

const closeSidebarSheetOnNarrow = () => {
  if (detailOverlayChrome?.isNarrowViewport.value) {
    detailOverlayChrome.dispatch({ type: 'navigate-from-sheet' });
  }
};

const openReviewWindow = () => {
  if (!canOpenReviewWindow.value) {
    return;
  }

  closeSidebarSheetOnNarrow();
  isReviewWindowOpen.value = true;
  emit('open-review');
};

const closeReviewWindow = () => {
  isReviewWindowOpen.value = false;
  emit('close-review');
};

const switchToIssue = (owner: string, repo: string, issueNumber: number) => {
  emit('switch-issue', owner, repo, issueNumber);
};

const switchToPullRequest = (
  owner: string,
  repo: string,
  pullNumber: number,
  openReview?: boolean
) => {
  if (openReview) emit('switch-pull-request', owner, repo, pullNumber, true);
  else emit('switch-pull-request', owner, repo, pullNumber);
};

const panelTabs = computed<PRPanelTab[]>(() => [
  {
    value: 'conversation',
    label: t('prReview.panel.conversation'),
    icon: MessagesSquareIcon,
  },
  {
    value: 'commits',
    label: t('prReview.panel.commits'),
    icon: GitCommitHorizontalIcon,
  },
]);

const commitCountLabel = computed(() => {
  const count = currentPullRequest.value?.commits;
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
    return null;
  }
  return String(count);
});

const isCommitsPanelActive = computed(() => activePanel.value === 'commits');

const {
  items: commitItems,
  loading: commitsLoading,
  error: commitsError,
  pagination: commitsPagination,
  showPagination: commitsShowPagination,
  goToPage: goToCommitsPage,
  refresh: refreshCommits,
} = usePRCommitList(
  () => repoOwner.value,
  () => repoName.value,
  () => currentPullRequest.value?.number || 0,
  { enabled: isCommitsPanelActive }
);

const selectPanel = (value: PRDetailPanel) => {
  if (activePanel.value === value) return;
  activePanel.value = value;
  // Panel height can change (tall conversation vs short commits). Re-check the
  // compact header against the current scroll position without jumping to top.
  nextTick(() => {
    onCompactHeaderScroll();
  });
};

const openCommitsPanel = () => {
  closeSidebarSheetOnNarrow();
  selectPanel('commits');
};

watch(
  () => ({
    available: Boolean(repoOwner.value && repoName.value && currentPullRequest.value?.number),
    locked: Boolean(currentPullRequest.value?.locked),
    metadataCount: resolveDetailSidebarMetadataCount({
      kind: 'pull-request',
      labelCount: currentPullRequest.value?.labels?.length ?? 0,
      assigneeCount: pullRequestAssignees.value.length,
      reviewerCount: reviewerCount.value,
    }),
    additions: currentPullRequest.value?.additions,
    deletions: currentPullRequest.value?.deletions,
    canOpenReview: canOpenReviewWindow.value,
  }),
  (state) => {
    if (!detailOverlayChrome) return;
    detailOverlayChrome.setComposerAvailability({
      available: state.available,
      locked: state.locked,
    });
    detailOverlayChrome.setMetadataCount(state.metadataCount);
    detailOverlayChrome.setPrSummary({
      additions: state.additions,
      deletions: state.deletions,
      canOpenReview: state.canOpenReview,
      onOpenReview: openReviewWindow,
    });
  },
  { immediate: true }
);

const handlePanelTablistKeydown = (event: KeyboardEvent) => {
  handleRovingTablistKeydown(event, {
    itemCount: panelTabs.value.length,
    activeIndex: panelTabs.value.findIndex((tab) => tab.value === activePanel.value),
    onSelect: (index) => {
      const tab = panelTabs.value[index];
      if (tab) selectPanel(tab.value);
    },
  });
};

const handleCommitsPageChange = (page: number) => {
  void goToCommitsPage(page);
};

const handlePullRequestMerged = () => {
  refreshAfterStateChange();
};

const handlePullRequestStateUpdated = () => {
  refreshAfterStateChange();
};

const handleQuickReviewSubmitted = () => {
  refreshAfterQuickReview();
};

const handlePullRequestHeadBranchUpdated = () => {
  refreshAfterHeadBranchUpdate();
};

const handlePullRequestBranchUpdated = () => {
  refreshAfterBranchUpdate();
  void refreshCommits();
};

watch(
  isCompactHeaderVisible,
  (visible) => {
    emit('update:compact-header-visible', visible);
  },
  { immediate: true }
);

watch(
  compactHeaderSummary,
  (summary) => {
    emit('update:compact-header-summary', summary);
  },
  { immediate: true }
);

watch(
  () => [reviewActive, canOpenReviewWindow.value] as const,
  ([shouldOpenReview, canOpen]) => {
    if (shouldOpenReview && canOpen) {
      isReviewWindowOpen.value = true;
      return;
    }

    if (!shouldOpenReview) {
      isReviewWindowOpen.value = false;
    }
  },
  { immediate: true }
);

watch(
  isReviewWindowOpen,
  (isOpen) => {
    emit('update:review-active', isOpen);
  },
  { immediate: true }
);
</script>

<style scoped lang="scss">
@use '~/assets/scss/detail-sidebar-columns' as *;
@use '~/assets/scss/pointer' as *;

.pr-detail-layout :deep(.detail-columns) {
  height: 100%;
  min-height: 0;
  align-items: stretch;
  margin-bottom: 0;
}

@include detail-sidebar-columns('.pr-detail-layout');

.pr-detail-layout :deep(.detail-main-column) {
  height: 100%;
  min-height: 0;
  min-width: 0;
}

.detail-header-boundary {
  display: flow-root;
}

.pr-detail-layout :deep(.detail-sidebar-column) {
  height: 100%;
  min-height: 0;
  overflow: hidden;
  padding-right: 1rem;
}

.sidebar-scroll {
  height: 100%;
  padding-right: 0.75rem;
}

.pr-detail-layout {
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.pr-detail-layout--review {
  position: absolute;
  inset: 0;
  min-height: 0;
  overflow: hidden;
}

.pr-detail-section {
  margin-top: 0.25rem;
  min-width: 0;
}

.pr-detail__error {
  margin-bottom: 1rem;
}

.pr-detail__error-text {
  font-size: 0.75rem;
}

.pr-detail-tabs {
  display: flex;
  align-items: stretch;
  gap: 0.1rem;
  min-width: 0;
  margin-bottom: 1rem;
  border-bottom: 1px solid var(--gitpulse-border-subtle, var(--gitpulse-border));
}

.pr-detail-tabs__tab {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  margin-bottom: -1px;
  padding: 0.55rem 0.85rem;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--gitpulse-text-muted);
  font-family: var(--gitpulse-app-font-family);
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.25;
  cursor: pointer;
  white-space: nowrap;
  transition:
    color 0.12s ease,
    border-color 0.12s ease;

  @include hover-only {
    &:hover:not(.is-active) {
      color: var(--gitpulse-text);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-link));
    outline-offset: -2px;
    border-radius: 4px;
  }

  &.is-active {
    color: var(--gitpulse-text-strong);
    border-bottom-color: var(--gitpulse-accent, var(--gitpulse-link));
  }
}

.pr-detail-tabs__icon {
  flex-shrink: 0;
}

.pr-detail-tabs__count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.25rem;
  height: 1.25rem;
  padding: 0 0.35rem;
  border-radius: 999px;
  background: var(--gitpulse-surface-muted, var(--gitpulse-surface-hover));
  color: var(--gitpulse-text-muted);
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1;

  .pr-detail-tabs__tab.is-active & {
    background: color-mix(in srgb, var(--gitpulse-accent, var(--gitpulse-link)) 14%, transparent);
    color: var(--gitpulse-accent, var(--gitpulse-link));
  }
}

.pr-detail-panel {
  min-width: 0;
}

.pr-detail-panel--commits {
  padding-bottom: 2rem;
}

.pr-detail-commits-toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 0.5rem;
  padding: 0 0.35rem;
}

.pr-detail__timeline {
  padding-bottom: 1.5rem;
}

.pr-detail__merge-box {
  margin-top: 1.5rem;
  margin-bottom: 5rem;
}

@media (max-width: 1024px) {
  .pr-detail__merge-box {
    margin-bottom: 1.5rem;
  }
}

/* After the base .pr-detail-layout rule so the stacking overrides win. */
@include detail-sidebar-stacking('.pr-detail-layout');
</style>
