<template>
  <NuxtPage v-if="isDashboardChildRoute" />

  <div v-else-if="showFileBrowsingView && fileBrowsingRepo" class="dashboard-file-browser">
    <Suspense>
      <KeepAlive>
        <RepoFileView :owner="fileBrowsingRepo.owner" :repo="fileBrowsingRepo.repo" />
      </KeepAlive>
      <template #fallback>
        <div class="dashboard-file-loading">
          <DashboardTopHeader
            :back-label="t('detailOverlay.back')"
            :home-label="t('detailOverlay.home')"
            :show-home-button="shouldShowHomeButton"
            @back="goBackToPreviousPage"
            @home="goToDashboardHome"
          />
          <div
            class="dashboard-file-loading__empty"
            role="status"
            :aria-label="t('detailOverlay.loading.repository')"
            aria-busy="true"
          >
            <LoadingIcon :size="32" />
          </div>
        </div>
      </template>
    </Suspense>
  </div>

  <div
    v-else
    class="dashboard-page"
    :class="{ 'dashboard-page--narrow': dashboardHomeChrome.showTopBar }"
  >
    <DashboardHomeTopBar
      v-if="dashboardHomeChrome.showTopBar"
      :title="currentTabTitle"
      :show-filter-button="dashboardHomeChrome.showTopBarFilterButton"
      :filter-active="hasActiveVisibleFilters"
      :refreshing="topBarRefreshing"
      :refresh-disabled="activeDashboardLoading"
      :user-avatar="user?.avatar_url"
      :user-name="user?.name"
      :dashboard-menu-open="dashboardHomeChrome.dashboardMenuMayBeOpen"
      :account-menu-open="dashboardHomeChrome.accountMenuMayBeOpen"
      @menu-click="dispatchDashboardHomeChrome({ type: 'toggle-dashboard-menu' })"
      @filter-click="openNarrowFilter"
      @refresh-click="handleTopBarRefresh"
      @avatar-click="dispatchDashboardHomeChrome({ type: 'toggle-account-menu' })"
      @account-close="dispatchDashboardHomeChrome({ type: 'close-account-menu' })"
      @account-escape="dispatchDashboardHomeChrome({ type: 'escape' })"
      @profile="handleAccountDestination(handleProfileClick)"
      @starred="handleAccountDestination(handleStarredClick)"
      @settings="handleAccountDestination(handleSettingsClick)"
      @logout="handleAccountDestination(handleLogout)"
    >
      <template v-if="narrowReleaseTimelineBaseline" #title-extra>
        <ReleaseTimelineBaselineChip :baseline="narrowReleaseTimelineBaseline" />
      </template>
    </DashboardHomeTopBar>
    <DashboardLayout
      :show-activity-bar="dashboardHomeChrome.showActivityBar"
      :show-tab-sidebar="dashboardHomeChrome.showTabSidebar"
      :show-widgets="dashboardHomeChrome.showWidgets"
    >
      <template #activity-bar>
        <ActivityBar
          :user-avatar="user?.avatar_url"
          :user-name="user?.name"
          :active-group-id="currentRouteTabId"
          :groups="activityGroups"
          @avatar-click="handleProfileClick"
          @group-select="handleActivityGroupSelect"
          @starred-click="handleStarredClick"
          @settings-click="handleSettingsClick"
          @logout-click="handleLogout"
        />
      </template>

      <template #tab-sidebar>
        <TabSidebar
          :groups="sidebarGroups"
          :tabs="sidebarTabs"
          :active-tab-id="activeTabId"
          @tab-select="handleSidebarTabSelect"
          @group-toggle="handleSidebarGroupToggle"
          @manage-tabs="handleManageTabs"
        />
      </template>

      <template #main-content>
        <ReleaseTimelineView
          v-if="isReleaseTimelineView"
          ref="releaseTimelineView"
          :show-title="dashboardHomeChrome.showListTitleRow"
          :show-reload="!dashboardHomeChrome.showTopBarRefresh"
          @manage="handleReleaseFollowsManage"
        />
        <DashboardHomeList
          v-else
          :show-title-row="dashboardHomeChrome.showListTitleRow"
          :show-custom-subtitle="dashboardHomeChrome.showCustomSubtitle"
          :show-filter-pills="dashboardHomeChrome.showFilterPills && showDashboardFilterPills"
          :title="currentTabTitle"
          :subtitle="currentTabSubtitle"
          :active-filter-source="activeFilterSource"
          :visible-filters="visibleDashboardFilters"
          :has-active-filters="hasActiveVisibleFilters"
          :current-tab="currentTab"
          :selected-custom-tab="selectedCustomTab"
          :notifications="notifications"
          :notification-todos="notificationTodos"
          :issues="issues"
          :pulls="pulls"
          :repos="repos"
          :notification-filter-state="filterSourceStates.notifications"
          :todo-filter-state="filterSourceStates.todos"
          :loading="dashboardListLoading"
          :error="dashboardListError"
          :pagination="currentPagination"
          :notification-uses-batched-fetch="notificationUsesBatchedFetch"
          :notification-subject-enrichment-failed="notificationSubjectEnrichmentFailed"
          :notification-subject-enrichment-retrying="notificationSubjectEnrichmentRetrying"
          :is-narrow-viewport="dashboardHomeChrome.mode === 'narrow'"
          :comfortable-pagination-hit-targets="dashboardHomeChrome.showTopBar"
          :mark-notification-as-read="markNotificationAsReadFromDashboard"
          :is-notification-todo="isNotificationTodo"
          :toggle-notification-todo="toggleNotificationTodo"
          @update-filters="handleFilterUpdate"
          @retry="refreshCurrentTabSafely"
          @retry-enrichment="retryNotificationSubjectEnrichment"
          @page-change="goToPage"
          @open-todo="handleTodoOpen"
          @open-notification="handleNotificationOpen"
          @open-search-result="openSearchResult"
          @open-issue="handleIssueOpen"
          @open-pull-request="handlePROpen"
          @remove-todo="removeNotificationTodo"
          @linked-pull-request-count-click="handleLinkedPullRequestCountClick"
          @sub-issues-open="openSubIssuePicker"
        />
      </template>

      <template #widgets-panel>
        <WidgetsPanel>
          <DashboardAdvancedFilters
            v-if="showDashboardAdvancedFilters"
            :current-tab="activeFilterSource"
            :filters="visibleDashboardFilters"
            :label-suggestions="labelFilterSuggestions"
            :repo-suggestions="repoFilterSuggestions"
            :author-suggestions="authorFilterSuggestions"
            @update="handleFilterUpdate"
          />
          <QuickActions :current-tab="currentTab" />
        </WidgetsPanel>
      </template>
    </DashboardLayout>

    <DashboardMenu
      v-if="dashboardHomeChrome.showTopBar"
      :open="dashboardHomeChrome.dashboardMenuMayBeOpen"
      :built-in-tabs="activityGroups"
      :active-tab-id="activeTabId"
      :sidebar-groups="sidebarGroups"
      :sidebar-tabs="sidebarTabs"
      @close="dispatchDashboardHomeChrome({ type: 'scrim' })"
      @escape="dispatchDashboardHomeChrome({ type: 'escape' })"
      @tab-select="handleDashboardMenuTabSelect"
      @group-toggle="handleSidebarGroupToggle"
      @manage-tabs="handleDashboardMenuManageTabs"
    />
  </div>

  <DetailOverlayHost
    v-if="hasOpenedDetailOverlay && !showFileBrowsingView"
    :model="detailOverlayHostModel"
  />

  <FilterModal
    v-if="hasOpenedFilterDrawer && showDashboardFilterButton"
    :open="isFilterDrawerOpen"
    :current-tab="activeFilterSource"
    :filters="visibleDashboardFilters"
    :repo-suggestions="repoFilterSuggestions"
    :author-suggestions="authorFilterSuggestions"
    :label-suggestions="labelFilterSuggestions"
    @close="isFilterDrawerOpen = false"
    @update="handleFilterUpdate"
    @clear="clearVisibleFilters"
  />

  <LinkedPullRequestPickerModal
    :is-visible="isLinkedPullRequestPickerVisible"
    :owner="linkedPullRequestPickerIssue?.owner ?? ''"
    :repo="linkedPullRequestPickerIssue?.repo ?? ''"
    :number="linkedPullRequestPickerIssue?.number ?? 1"
    @close="closeLinkedPullRequestPicker"
    @select="selectLinkedPullRequestFromPicker"
  />
  <SubIssuePickerModal
    v-if="subIssuePickerIssue"
    :issue="subIssuePickerIssue"
    @close="closeSubIssuePicker"
    @select="selectSubIssueFromPicker"
  />

  <CheckListModal :is-visible="isCheckListVisible" :view="checkListView" @close="closeCheckList" />

  <FloatingRefreshButton
    v-if="
      dashboardHomeChrome.showFloatingRefresh && !isDashboardChildRoute && !showFileBrowsingView
    "
    :has-new-content="dashboardHasNewContent"
    :refreshing="dashboardRefreshing"
    :checking="dashboardChecking"
    :disabled="activeDashboardLoading"
    :label="t('dashboard.actions.refresh')"
    @refresh="refreshDashboard"
  />
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, shallowRef, useTemplateRef, watch } from 'vue';

import ActivityBar from '~/components/dashboard/activity-bar/ActivityBar.vue';
import DashboardHomeList from '~/components/dashboard/DashboardHomeList.vue';
import DashboardHomeTopBar from '~/components/dashboard/DashboardHomeTopBar.vue';
import DashboardLayout from '~/components/dashboard/DashboardLayout.vue';
import DashboardMenu from '~/components/dashboard/DashboardMenu.vue';
import DetailOverlayHost from '~/components/dashboard/detail/DetailOverlayHost.vue';
import DashboardAdvancedFilters from '~/components/dashboard/filters/DashboardAdvancedFilters.vue';
import FloatingRefreshButton from '~/components/dashboard/FloatingRefreshButton.vue';
import DashboardTopHeader from '~/components/dashboard/overlay/DashboardTopHeader.vue';
import ReleaseTimelineBaselineChip from '~/components/dashboard/release-timeline/ReleaseTimelineBaselineChip.vue';
import ReleaseTimelineView from '~/components/dashboard/release-timeline/ReleaseTimelineView.vue';
import TabSidebar from '~/components/dashboard/tab-sidebar/TabSidebar.vue';
import QuickActions from '~/components/dashboard/widgets/QuickActions.vue';
import WidgetsPanel from '~/components/dashboard/widgets/WidgetsPanel.vue';
import LoadingIcon from '~/components/ui/LoadingIcon.vue';
import type { DetailOverlayHostModel } from '~/composables/useDashboardDetails';
import {
  type DashboardEntity,
  isPullRequestDashboardEntity,
} from '~/composables/useDashboardFilterSuggestions';
import { getQueryParamValue } from '~/utils/getQueryParamValue';
import { parseGitHubRepoPath } from '~/utils/parseGitHubRepoPath';

const loadFilterModal = () => import('~/components/dashboard/filters/FilterModal.vue');
const loadLinkedPullRequestPickerModal = () =>
  import('~/components/dashboard/LinkedPullRequestPickerModal.vue');
const loadCheckListModal = () => import('~/components/dashboard/pr/CheckListModal.vue');
const loadRepoFileView = () => import('~/components/dashboard/repo-files/RepoFileView.vue');
const FilterModal = defineAsyncComponent(loadFilterModal);
const LinkedPullRequestPickerModal = defineAsyncComponent(loadLinkedPullRequestPickerModal);
const SubIssuePickerModal = defineAsyncComponent(
  () => import('~/components/dashboard/issue/SubIssuePickerModal.vue')
);
const CheckListModal = defineAsyncComponent(loadCheckListModal);
const RepoFileView = defineAsyncComponent(loadRepoFileView);

const { loggedIn, ready: sessionReady, user } = useUserSession();
const { t } = useI18n();
const localePath = useLocalePath();
const route = useRoute();
const router = useRouter();
const apiFetch = useGitPulseApiFetch();
const { goBackToPreviousPage, goToDashboardHome, shouldShowHomeButton } = useNavigationRouting();
const { settings } = useUserSettings();
const { getNotificationDetails } = useUrlHelper();

const isDashboardChildRoute = computed(() => {
  return !route.path.replace(/\/$/, '').endsWith('/dashboard');
});

const fileBrowsingRepo = computed(() => {
  const repoQuery = getQueryParamValue(route.query.repo);
  return repoQuery ? parseGitHubRepoPath(repoQuery) : null;
});

const hasFileBrowsingPath = computed(() => Object.hasOwn(route.query, 'path'));

const showFileBrowsingView = computed(() => {
  return Boolean(fileBrowsingRepo.value && hasFileBrowsingPath.value);
});

const isFilterDrawerOpen = shallowRef(false);
const hasOpenedDetailOverlay = shallowRef(false);
const hasOpenedFilterDrawer = shallowRef(false);

watch(isFilterDrawerOpen, (open) => {
  if (open) {
    hasOpenedFilterDrawer.value = true;
  }
});

const {
  notifications,
  notificationTodos,
  issues,
  pulls,
  repos,
  filterSourceStates,
  issuePrFetchOptions,
  pullRequestFetchOptions,
  sidebarGroups,
  sidebarTabs,
  activityGroups,
  activeTabId,
  selectedCustomTab,
  isReleaseTimelineView,
  currentTab,
  currentPage,
  currentRouteTabId,
  currentTabTitle,
  currentTabSubtitle,
  activeFilterSource,
  visibleDashboardFilters,
  hasActiveVisibleFilters,
  showDashboardFilterButton,
  showDashboardFilterPills,
  showDashboardAdvancedFilters,
  routeFilterFetchKey,
  dashboardListLoading,
  dashboardListError,
  currentPagination,
  notificationUsesBatchedFetch,
  notificationSubjectEnrichmentFailed,
  notificationSubjectEnrichmentRetrying,
  retryNotificationSubjectEnrichment,
  isNotificationTodo,
  removeNotificationTodo,
  toggleNotificationTodo,
  markNotificationAsRead,
  refreshCurrentTabSafely,
  goToPage,
  handleSidebarGroupToggle,
  handleSidebarTabSelect,
  handleActivityGroupSelect,
  handleFilterUpdate,
  clearVisibleFilters,
} = useDashboardHomeController({
  isDashboardChildRoute,
  showFileBrowsingView,
});

const { presentation: dashboardHomeChrome, dispatch: dispatchDashboardHomeChrome } =
  useDashboardHomeChrome({
    hasCustomSubtitle: computed(() => Boolean(currentTabSubtitle.value)),
    supportsDashboardFilterButton: showDashboardFilterButton,
    isReleaseTimeline: isReleaseTimelineView,
  });

const releaseTimelinePreviousBaseline = useReleaseTimelinePreviousBaseline();
const narrowReleaseTimelineBaseline = computed(() => {
  if (!isReleaseTimelineView.value || dashboardHomeChrome.value.showListTitleRow) return null;
  return releaseTimelinePreviousBaseline.value;
});

const releaseTimelineViewRef = useTemplateRef<{ reload: () => Promise<void> }>(
  'releaseTimelineView'
);
const releaseTimelineRefreshing = shallowRef(false);

// SEO: the list shapes title themselves; a child page owns its own title, so the
// tab name must not leak into it.
usePageMeta(computed(() => (isDashboardChildRoute.value ? undefined : currentTabTitle.value)));

const { repoFilterSuggestions, authorFilterSuggestions, labelFilterSuggestions } =
  useDashboardFilterSuggestions({
    notifications,
    notificationTodos,
    issues,
    pulls,
    repos,
    visibleFilters: visibleDashboardFilters,
  });

const {
  panes: detailOverlayPanes,
  currentIssue,
  currentPR,
  currentDiscussion,
  currentRelease,
  isIssueDetailVisible,
  isPRDetailVisible,
  isDiscussionDetailVisible,
  isReleaseDetailVisible,
  isRepoDetailVisible,
  issueDetailKey,
  discussionDetailKey,
  releaseDetailKey,
  loadingIssue,
  loadingPR,
  loadingDiscussion,
  loadingRelease,
  loadingRepo,
  openIssue,
  openNotification,
  openPR,
  handleDetailBack,
  handleDetailHome,
  handleSwitchIssue,
  handleSwitchPR,
  handleSwitchDiscussion,
  handlePRReviewOpen,
  handlePRReviewClose,
  isPRReviewRoute,
  repoDetailKey,
  prDetailKey,
  hasVisibleDetail,
  currentDetailRefreshKey,
  currentDetailFreshnessUrl,
  refreshCurrentDetail,
} = useDashboardDetails(currentRouteTabId);

// File navigation is a likely next action only after opening a repository.
watch(
  isRepoDetailVisible,
  (visible) => {
    if (import.meta.client && visible) {
      void loadRepoFileView().catch(() => {
        // The async view reports a chunk failure if the user opens it.
      });
    }
  },
  { immediate: true }
);

watch(
  hasVisibleDetail,
  (visible) => {
    if (visible) {
      hasOpenedDetailOverlay.value = true;
    }
  },
  { immediate: true }
);

const {
  visibleSourceNotification,
  markNotificationAsReadFromDashboard,
  handleNotificationOpen,
  handleTodoOpen,
  clearSourceNotification,
} = useDashboardNotificationDetailContext({
  settings,
  detailState: {
    issueKey: issueDetailKey,
    pullRequestKey: prDetailKey,
    discussionKey: discussionDetailKey,
    releaseKey: releaseDetailKey,
    repositoryKey: repoDetailKey,
    issueVisible: isIssueDetailVisible,
    pullRequestVisible: isPRDetailVisible,
    discussionVisible: isDiscussionDetailVisible,
    releaseVisible: isReleaseDetailVisible,
    repositoryVisible: isRepoDetailVisible,
    issueLoaded: currentIssue,
    pullRequestLoaded: currentPR,
    discussionLoaded: currentDiscussion,
    releaseLoaded: currentRelease,
    issueLoading: loadingIssue,
    pullRequestLoading: loadingPR,
    discussionLoading: loadingDiscussion,
    releaseLoading: loadingRelease,
  },
  getNotificationDetails,
  openNotification,
  markNotificationAsRead,
});

const openSearchResult = async (item: DashboardEntity) => {
  clearSourceNotification();
  if (
    selectedCustomTab.value?.query.endpoint &&
    selectedCustomTab.value.query.endpoint !== 'issues'
  ) {
    return;
  }
  if (isPullRequestDashboardEntity(item)) {
    await openPR(item);
    return;
  }

  await openIssue(item);
};

const handleIssueOpen = (...args: Parameters<typeof openIssue>) => {
  clearSourceNotification();
  openIssue(...args);
};

const handlePROpen = (...args: Parameters<typeof openPR>) => {
  clearSourceNotification();
  openPR(...args);
};

const handleSwitchIssueFromDetail = (
  owner: string,
  repo: string,
  issueNumber: number,
  openInOverlay?: boolean
) => {
  clearSourceNotification();
  handleSwitchIssue(owner, repo, issueNumber, openInOverlay);
};

const handleSwitchPRFromDetail = (
  owner: string,
  repo: string,
  pullNumber: number,
  openReview = false
) => {
  clearSourceNotification();
  handleSwitchPR(owner, repo, pullNumber, openReview);
};

const handleSwitchDiscussionFromDetail = (
  owner: string,
  repo: string,
  discussionNumber: number
) => {
  clearSourceNotification();
  handleSwitchDiscussion(owner, repo, discussionNumber);
};

const detailOverlayHostModel: DetailOverlayHostModel = {
  panes: detailOverlayPanes,
  isPullRequestReviewRoute: isPRReviewRoute,
  sourceNotification: visibleSourceNotification,
  actions: {
    back: handleDetailBack,
    home: handleDetailHome,
    retry: refreshCurrentDetail,
    switchIssue: handleSwitchIssueFromDetail,
    switchPullRequest: handleSwitchPRFromDetail,
    switchDiscussion: handleSwitchDiscussionFromDetail,
    openIssue: handleIssueOpen,
    openPullRequest: handlePROpen,
    openPullRequestReview: handlePRReviewOpen,
    closePullRequestReview: handlePRReviewClose,
  },
};

const {
  pickerIssue: linkedPullRequestPickerIssue,
  isPickerVisible: isLinkedPullRequestPickerVisible,
  handleLinkedPullRequestCountClick,
  closePicker: closeLinkedPullRequestPicker,
  selectFromPicker: selectLinkedPullRequestFromPicker,
} = useLinkedPullRequestListNavigation((identity) => {
  clearSourceNotification();
  handleSwitchPR(identity.owner, identity.repo, identity.number);
});

const {
  pickerIssue: subIssuePickerIssue,
  openPicker: openSubIssuePicker,
  closePicker: closeSubIssuePicker,
  selectFromPicker: selectSubIssueFromPicker,
} = useSubIssuePickerNavigation(({ owner, repo, number }) => {
  handleSwitchIssueFromDetail(owner, repo, number, true);
});

const {
  isVisible: isCheckListVisible,
  view: checkListView,
  close: closeCheckList,
} = useCheckListModal();

const {
  activeDashboardLoading,
  dashboardHasNewContent,
  dashboardRefreshing,
  dashboardChecking,
  refreshDashboard,
} = useDashboardRefreshCoordinator({
  apiFetch,
  currentTab,
  currentPage,
  currentRouteTabId,
  selectedCustomTab,
  filterSourceStates,
  routeFilterFetchKey,
  issuePrQuery: computed(() => issuePrFetchOptions.value.query),
  pullRequestQuery: computed(() => pullRequestFetchOptions.value.query),
  hasVisibleDetail,
  currentDetailRefreshKey,
  currentDetailFreshnessUrl,
  dashboardListLoading,
  detailLoading: computed(
    () =>
      loadingIssue.value ||
      loadingPR.value ||
      loadingDiscussion.value ||
      loadingRelease.value ||
      loadingRepo.value
  ),
  sessionReady,
  loggedIn,
  isDashboardChildRoute,
  showFileBrowsingView,
  refreshCurrentDetail,
  refreshCurrentTab: refreshCurrentTabSafely,
});

const topBarRefreshing = computed(
  () =>
    dashboardRefreshing.value || (isReleaseTimelineView.value && releaseTimelineRefreshing.value)
);

const handleTopBarRefresh = async () => {
  if (isReleaseTimelineView.value) {
    releaseTimelineRefreshing.value = true;
    try {
      await releaseTimelineViewRef.value?.reload();
    } finally {
      releaseTimelineRefreshing.value = false;
    }
    return;
  }

  await refreshDashboard();
};

const handleLogout = async () => {
  await apiFetch('/auth/logout', {
    method: 'POST',
  });

  const { clear } = useUserSession();
  await clear();

  await navigateTo(localePath('/'));
};

const handleSettingsClick = async () => {
  await router.push(localePath('/dashboard/settings'));
};

const handleProfileClick = async () => {
  await router.push(localePath('/dashboard/profile'));
};

const handleStarredClick = async () => {
  await router.push(localePath('/dashboard/starred'));
};

const handleReleaseFollowsManage = async () => {
  await router.push(localePath('/dashboard/release-follows'));
};

const handleManageTabs = async () => {
  await router.push(localePath('/dashboard/tabs'));
};

const handleDashboardMenuTabSelect = async (tabId: string) => {
  dispatchDashboardHomeChrome({ type: 'select-destination' });
  if (activityGroups.value.some((group) => group.id === tabId)) {
    await handleActivityGroupSelect(tabId);
    return;
  }
  await handleSidebarTabSelect(tabId);
};

const handleDashboardMenuManageTabs = async () => {
  dispatchDashboardHomeChrome({ type: 'select-destination' });
  await handleManageTabs();
};

const handleAccountDestination = async (navigate: () => Promise<void>) => {
  dispatchDashboardHomeChrome({ type: 'select-destination' });
  await navigate();
};

const openNarrowFilter = () => {
  dispatchDashboardHomeChrome({ type: 'close-dashboard-menu' });
  dispatchDashboardHomeChrome({ type: 'close-account-menu' });
  isFilterDrawerOpen.value = true;
};

watch(selectedCustomTab, (customTab) => {
  if (customTab) {
    isFilterDrawerOpen.value = false;
  }
});
</script>

<style scoped lang="scss">
.dashboard-page {
  display: flex;
  width: 100%;
  height: calc(var(--gitpulse-frame-height) - var(--gitpulse-topbar-height));
  min-height: 0;
  overflow: hidden;
  background: var(--gitpulse-page-bg);
}

@media (max-width: 860px) {
  .dashboard-page {
    flex-direction: column;
    height: var(--gitpulse-frame-height);
    overflow: hidden;
  }
}

.dashboard-page--narrow {
  flex-direction: column;
  height: var(--gitpulse-frame-height);
  overflow: hidden;
  isolation: isolate;
}

.dashboard-file-browser {
  width: 100%;
  height: var(--gitpulse-frame-height);
  min-height: 0;
  overflow: hidden;
  background: var(--gitpulse-page-bg);
}

.dashboard-file-loading {
  display: flex;
  height: 100%;
  flex-direction: column;
}

.dashboard-file-loading__empty {
  display: flex;
  min-height: 12rem;
  flex-grow: 1;
  align-items: center;
  justify-content: center;
  padding: 2rem;
  color: var(--gitpulse-text-muted);
}
</style>
