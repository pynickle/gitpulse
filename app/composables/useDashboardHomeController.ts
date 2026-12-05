import {
  BellIcon,
  BookBookmarkIcon,
  CircleDotIcon,
  GitPullRequestIcon,
  ListTodoIcon,
  SearchIcon,
} from '@lucide/vue';
import { computed, shallowRef, toValue, watch, type Component, type MaybeRefOrGetter } from 'vue';

import { buildDashboardTabSwitchQuery } from '../utils/dashboardNavigationEntry';
import { getQueryParamValue } from '../utils/getQueryParamValue';
import { withPendingPaginationPage } from '../utils/withPendingPaginationPage';
import { resolveCustomTabSubtitle } from './useCustomTabSettingsOptions';
import {
  applyNotificationLocalFilters,
  createDashboardFilterPatchForSource,
  createDashboardFilterSourceState,
  filterAndSortNotificationTodos,
  sourceSupportsDashboardFilter,
  type DashboardFilterSource,
  type DashboardRouteFilters,
} from './useDashboardFilters';
import {
  buildDashboardQuery,
  isDashboardListTab,
  parseDashboardPage,
  parseDashboardTab,
} from './useDashboardRouteState';
import { RELEASE_TIMELINE_TAB, type DashboardTab } from './useDashboardTabs';

export interface DashboardHomeControllerOptions {
  isDashboardChildRoute: MaybeRefOrGetter<boolean>;
  showFileBrowsingView: MaybeRefOrGetter<boolean>;
}

const SIDEBAR_ICON_BY_TAB: Record<DashboardTab, Component> = {
  todos: ListTodoIcon,
  notifications: BellIcon,
  issues: CircleDotIcon,
  pulls: GitPullRequestIcon,
  repos: BookBookmarkIcon,
};

const ACTIVITY_ICON_BY_TAB: Record<DashboardTab, string> = {
  todos: 'list-todo',
  notifications: 'bell',
  issues: 'circle-dot',
  pulls: 'git-pull-request',
  repos: 'book-marked',
};

export function useDashboardHomeController(options: DashboardHomeControllerOptions) {
  const { loggedIn, ready: sessionReady, user } = useUserSession();
  const { t } = useI18n();
  const localePath = useLocalePath();
  const route = useRoute();
  const router = useRouter();

  const {
    loading,
    error,
    notificationSubjectEnrichmentError,
    notificationSubjectEnrichmentRefreshing,
    notifications,
    issues,
    pulls,
    repos,
    pagination,
    stats,
    fetchNotifications,
    fetchIssues,
    fetchPulls,
    fetchRepos,
    fetchCustomTab,
    retryNotificationSubjectEnrichment: retryNotificationEnrichment,
    markNotificationAsRead,
  } = useGithubData();

  const {
    todos: notificationTodos,
    refreshing: refreshingNotificationTodos,
    refreshError: notificationTodoRefreshError,
    isNotificationTodo,
    removeNotificationTodo,
    toggleNotificationTodo,
    refreshNotificationTodos,
  } = useNotificationTodos();

  const { filters: dashboardFilters, updateFilters, clearSourceFilters } = useDashboardFilters();
  const userLogin = computed(() => user.value?.login);

  const filterSourceStates = computed(() => ({
    todos: createDashboardFilterSourceState('todos', dashboardFilters.value),
    notifications: createDashboardFilterSourceState('notifications', dashboardFilters.value),
    issues: createDashboardFilterSourceState('issues', dashboardFilters.value, userLogin.value),
    pulls: createDashboardFilterSourceState('pulls', dashboardFilters.value, userLogin.value),
    repos: createDashboardFilterSourceState('repos', dashboardFilters.value, userLogin.value),
  }));

  const notificationFilterAdapter = computed(
    () => filterSourceStates.value.notifications.notificationAdapter
  );

  const issuePrFetchOptions = computed(() => {
    const issuePrQuery = filterSourceStates.value.issues.issuePrQuery;
    if (!issuePrQuery) {
      return {};
    }

    return {
      query: issuePrQuery,
    };
  });

  const pullRequestFetchOptions = computed(() => {
    const issuePrQuery = filterSourceStates.value.pulls.issuePrQuery;
    if (!issuePrQuery) {
      return {};
    }

    return {
      query: issuePrQuery,
    };
  });

  const fetchTodos = async (_page = 1, _options: { force?: boolean } = {}) => {
    await refreshNotificationTodos();
  };

  const { customTabs, getCustomTabById } = useCustomTabs();

  const initialRouteTab = parseDashboardTab(route.query.tab);
  const initialListTab: DashboardTab = isDashboardListTab(initialRouteTab)
    ? initialRouteTab
    : 'notifications';

  const {
    currentTab: currentBuiltinTab,
    refreshCurrentTab,
    switchTab,
  } = useDashboardTabs({
    fetchTodos,
    fetchNotifications: (page, fetchOptions = {}) =>
      fetchNotifications(page, {
        ...fetchOptions,
        notificationParams: notificationFilterAdapter.value.apiParams,
        notificationFilters: notificationFilterAdapter.value.local,
      }),
    fetchIssues: (page, fetchOptions = {}) =>
      fetchIssues(page, {
        ...fetchOptions,
        ...issuePrFetchOptions.value,
      }),
    fetchPulls: (page, fetchOptions = {}) =>
      fetchPulls(page, {
        ...fetchOptions,
        ...pullRequestFetchOptions.value,
      }),
    fetchRepos,
    initialTab: initialListTab,
  });

  const {
    tabs,
    activeTabId,
    toDashboardTab,
    setActiveTabId,
    setCurrentTab,
    selectTab,
    setBadgeCount,
  } = useTabMigration({
    initialTab: initialListTab,
  });

  const { groups, toggleGroupCollapsed } = useTabGroups();

  const sidebarGroups = computed(() => {
    return groups.value;
  });

  const customSidebarGroups = computed(() => {
    return groups.value.filter((group) => group.source !== 'system');
  });

  const customSidebarGroupIds = computed(() => {
    return new Set(customSidebarGroups.value.map((group) => group.id));
  });

  const fallbackCustomGroupId = computed(() => customSidebarGroups.value[0]?.id ?? '');

  const selectedCustomTab = computed(() => {
    const tabId = getQueryParamValue(route.query.tab);

    if (!tabId || tabId === RELEASE_TIMELINE_TAB) {
      return null;
    }

    return getCustomTabById(tabId) ?? null;
  });

  const isReleaseTimelineView = computed(
    () => parseDashboardTab(route.query.tab) === RELEASE_TIMELINE_TAB
  );

  const currentTab = computed<DashboardTab>(() => {
    return selectedCustomTab.value ? 'issues' : currentBuiltinTab.value;
  });

  const activeFilterSource = computed<DashboardFilterSource>(() => {
    return currentTab.value;
  });

  const visibleDashboardFilters = computed<DashboardRouteFilters>(() => {
    if (selectedCustomTab.value) {
      return { labels: [] };
    }

    return filterSourceStates.value[activeFilterSource.value].filters;
  });

  const hasActiveVisibleFilters = computed(() => {
    return (
      !selectedCustomTab.value &&
      filterSourceStates.value[activeFilterSource.value].hasActiveFilters
    );
  });

  const showDashboardFilterButton = computed(
    () => !selectedCustomTab.value && !isReleaseTimelineView.value
  );

  const showDashboardFilterPills = computed(() => {
    if (selectedCustomTab.value) {
      return false;
    }

    const source = activeFilterSource.value;
    return source === 'todos' || sourceSupportsDashboardFilter(source, 'state');
  });

  const showDashboardAdvancedFilters = computed(() => {
    if (selectedCustomTab.value) {
      return false;
    }

    const source = activeFilterSource.value;
    return (
      sourceSupportsDashboardFilter(source, 'repo') ||
      sourceSupportsDashboardFilter(source, 'author') ||
      sourceSupportsDashboardFilter(source, 'labels') ||
      sourceSupportsDashboardFilter(source, 'subjectType') ||
      sourceSupportsDashboardFilter(source, 'review') ||
      sourceSupportsDashboardFilter(source, 'archived') ||
      sourceSupportsDashboardFilter(source, 'sort') ||
      sourceSupportsDashboardFilter(source, 'order')
    );
  });

  const routeFilterFetchKey = computed(() => {
    const customTabId = getQueryParamValue(route.query.tab);
    const customTab = customTabId ? getCustomTabById(customTabId) : null;

    if (customTab) {
      return JSON.stringify({
        customTabId: customTab.id,
        query: customTab.query,
      });
    }

    const source = parseDashboardTab(route.query.tab);
    if (!isDashboardListTab(source)) {
      return RELEASE_TIMELINE_TAB;
    }
    const sourceState = filterSourceStates.value[source];

    if (source === 'notifications') {
      const apiParams = sourceState.notificationAdapter.apiParams;
      return new URLSearchParams(
        Object.entries(apiParams)
          .filter(([, value]) => value !== undefined)
          .map(([key, value]) => [key, String(value)])
      ).toString();
    }

    if (source === 'todos') {
      return JSON.stringify({
        filters: {
          repo: sourceState.filters.repo,
          subjectType: sourceState.filters.subjectType,
          sort: sourceState.filters.sort ?? 'added',
          order: sourceState.filters.order ?? 'desc',
        },
      });
    }

    if (source === 'repos') {
      return 'repos';
    }

    return JSON.stringify({
      filters: sourceState.filters,
      userLogin: userLogin.value ?? '',
    });
  });

  const sidebarTabs = computed(() => {
    const builtinSidebarTabs = tabs.value.map((tab) => ({
      id: tab.id,
      groupId: tab.groupId,
      name: tab.name,
      icon: SIDEBAR_ICON_BY_TAB[tab.id as DashboardTab] ?? BellIcon,
      badgeCount: tab.badgeCount,
    }));

    const customSidebarTabs = customTabs.value.map((tab) => ({
      id: tab.id,
      groupId: customSidebarGroupIds.value.has(tab.groupId)
        ? tab.groupId
        : fallbackCustomGroupId.value,
      name: tab.name,
      subtitle: resolveCustomTabSubtitle(tab),
      icon: SearchIcon,
    }));

    return [...builtinSidebarTabs, ...customSidebarTabs];
  });

  const currentPage = computed(() => parseDashboardPage(route.query.page));

  const hasCompletedInitialDashboardLoad = shallowRef(false);
  const dashboardListLoading = computed(() => {
    const hasVisibleData =
      currentTab.value === 'todos'
        ? notificationTodos.value.length > 0
        : currentTab.value === 'notifications'
          ? notifications.value.length > 0
          : false;

    if (!hasCompletedInitialDashboardLoad.value && !hasVisibleData) {
      return true;
    }

    if (currentTab.value === 'todos') {
      return refreshingNotificationTodos.value && notificationTodos.value.length === 0;
    }

    const loadedPage = pagination.value[currentTab.value]?.page;
    if (loadedPage !== currentPage.value) {
      return true;
    }

    return loading.value;
  });

  const dashboardListError = computed(() => {
    return currentTab.value === 'todos' ? null : error.value;
  });

  const notificationSubjectEnrichmentFailed = computed(() => {
    return currentTab.value === 'todos'
      ? notificationTodoRefreshError.value
      : currentTab.value === 'notifications' && notificationSubjectEnrichmentError.value;
  });

  const notificationSubjectEnrichmentRetrying = computed(() => {
    return currentTab.value === 'todos'
      ? refreshingNotificationTodos.value
      : notificationSubjectEnrichmentRefreshing.value;
  });

  const retryNotificationSubjectEnrichment = async () => {
    if (currentTab.value === 'todos') {
      await refreshNotificationTodos();
      return;
    }

    await retryNotificationEnrichment();
  };

  const currentTabTitle = computed(() => {
    if (isReleaseTimelineView.value) return t('releaseTimeline.title');
    if (selectedCustomTab.value) return selectedCustomTab.value.name;
    const foundTab = tabs.value.find((tab) => tab.id === currentTab.value);
    if (foundTab) return foundTab.name;
    // fallback map if the current tab id is not present in the tab list
    const tabNames: Record<string, string> = {
      todos: t('dashboard.tabs.todos'),
      notifications: t('dashboard.tabs.notifications'),
      issues: t('dashboard.tabs.issues'),
      pulls: t('dashboard.tabs.pulls'),
      repos: t('dashboard.tabs.repos'),
    };
    return tabNames[currentTab.value] || currentTab.value;
  });

  const currentTabSubtitle = computed(() => {
    const customTab = selectedCustomTab.value;
    if (!customTab) return '';
    return resolveCustomTabSubtitle(customTab) ?? '';
  });

  const currentRouteTabId = computed(() => {
    if (isReleaseTimelineView.value) return RELEASE_TIMELINE_TAB;
    return selectedCustomTab.value?.id ?? currentTab.value;
  });

  const activityGroups = computed(() => {
    return [
      ...tabs.value.map((tab) => ({
        id: tab.id,
        name: tab.name,
        icon: ACTIVITY_ICON_BY_TAB[tab.id as DashboardTab] ?? 'inbox',
      })),
      {
        id: RELEASE_TIMELINE_TAB,
        name: t('releaseTimeline.title'),
        icon: 'rocket',
      },
    ];
  });

  const currentPagination = computed(() =>
    withPendingPaginationPage(pagination.value[currentTab.value], currentPage.value)
  );

  const notificationUsesBatchedFetch = computed(() => {
    return notificationFilterAdapter.value.usesPageLocalPredicates;
  });

  const refreshCurrentTabSafely = async () => {
    try {
      if (isReleaseTimelineView.value) {
        return;
      }

      if (selectedCustomTab.value) {
        await fetchCustomTab(
          selectedCustomTab.value.query,
          currentPage.value,
          {
            force: true,
          },
          selectedCustomTab.value.source
        );
        return;
      }

      await refreshCurrentTab(currentPage.value, { force: true });
    } catch (refreshError) {
      console.error('Error refreshing tab:', refreshError);
    }
  };

  const loadRouteTabSafely = async (tab: unknown, page: number) => {
    try {
      const dashboardTab = parseDashboardTab(tab);
      if (dashboardTab === RELEASE_TIMELINE_TAB) {
        setActiveTabId(RELEASE_TIMELINE_TAB);
        return;
      }

      const customTabId = getQueryParamValue(tab);
      const customTab = customTabId ? getCustomTabById(customTabId) : null;

      if (customTab) {
        setActiveTabId(customTab.id);
        await fetchCustomTab(customTab.query, page, {}, customTab.source);
        return;
      }

      if (dashboardTab === currentBuiltinTab.value) {
        setCurrentTab(dashboardTab);
        await refreshCurrentTab(page);
        return;
      }

      setCurrentTab(dashboardTab);
      await switchTab(dashboardTab, page);
    } catch (loadError) {
      console.error('Error switching tab:', loadError);
    } finally {
      hasCompletedInitialDashboardLoad.value = true;
    }
  };

  const switchTabSafely = async (tabId: string) => {
    try {
      await router.push({
        path: localePath('/dashboard'),
        query: buildDashboardQuery(
          buildDashboardTabSwitchQuery(tabId, {
            currentQuery: route.query,
            resetQuery: Boolean(getCustomTabById(tabId)),
          })
        ),
      });
    } catch (navigationError) {
      console.error('Error updating dashboard tab route:', navigationError);
    }
  };

  const goToPage = async (page: number) => {
    if (page < 1 || page === currentPage.value) {
      return;
    }

    try {
      await router.push({
        path: localePath('/dashboard'),
        query: buildDashboardQuery({
          ...route.query,
          tab: selectedCustomTab.value?.id ?? currentTab.value,
          page,
        }),
      });
    } catch (navigationError) {
      console.error('Error updating dashboard page route:', navigationError);
    }
  };

  const handleSidebarGroupToggle = (groupId: string) => {
    toggleGroupCollapsed(groupId);
  };

  const handleSidebarTabSelect = async (tabId: string) => {
    if (getCustomTabById(tabId)) {
      setActiveTabId(tabId);
      await switchTabSafely(tabId);
      return;
    }

    const tab = selectTab(tabId);
    await switchTabSafely(tab);
  };

  const handleActivityGroupSelect = async (groupId: string) => {
    if (groupId === RELEASE_TIMELINE_TAB) {
      await switchTabSafely(groupId);
      return;
    }

    const tab = toDashboardTab(groupId);
    await switchTabSafely(tab);
  };

  const handleFilterUpdate = async (patch: Partial<DashboardRouteFilters>) => {
    if (selectedCustomTab.value) {
      return;
    }

    const sourcePatch = createDashboardFilterPatchForSource(activeFilterSource.value, patch);
    await updateFilters(sourcePatch);
  };

  const clearVisibleFilters = async () => {
    if (selectedCustomTab.value) {
      return;
    }

    await clearSourceFilters(activeFilterSource.value);
  };

  watch(
    () => pagination.value[currentTab.value].page,
    (resolvedPage) => {
      if (isReleaseTimelineView.value || resolvedPage === currentPage.value) {
        return;
      }

      void router.replace({
        path: localePath('/dashboard'),
        query: buildDashboardQuery({
          ...route.query,
          tab: currentRouteTabId.value,
          page: resolvedPage,
        }),
      });
    }
  );

  watch(
    () => [
      toValue(options.isDashboardChildRoute),
      toValue(options.showFileBrowsingView),
      route.query.tab,
      route.query.page,
      routeFilterFetchKey.value,
      sessionReady.value,
      loggedIn.value,
    ],
    ([childRoute, fileBrowsingView, tab, page]) => {
      if (
        import.meta.server ||
        childRoute ||
        fileBrowsingView ||
        !sessionReady.value ||
        !loggedIn.value
      ) {
        return;
      }

      void loadRouteTabSafely(tab, parseDashboardPage(page));
    },
    { immediate: true }
  );

  watch(
    () => ({
      todos: filterAndSortNotificationTodos(notificationTodos.value, filterSourceStates.value.todos)
        .length,
      notifications: applyNotificationLocalFilters(
        notifications.value,
        notificationFilterAdapter.value.local
      ).length,
      issues: stats.value.issues,
      pulls: stats.value.prs,
      repos: stats.value.repos,
    }),
    ({
      todos,
      notifications: notificationCount,
      issues: issueCount,
      pulls: pullCount,
      repos: repoCount,
    }) => {
      setBadgeCount('todos', todos);
      setBadgeCount('notifications', notificationCount);
      setBadgeCount('issues', issueCount);
      setBadgeCount('pulls', pullCount);
      setBadgeCount('repos', repoCount);
    },
    { immediate: true }
  );

  return {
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
    loadRouteTabSafely,
    switchTabSafely,
    goToPage,
    handleSidebarGroupToggle,
    handleSidebarTabSelect,
    handleActivityGroupSelect,
    handleFilterUpdate,
    clearVisibleFilters,
  };
}

export type DashboardHomeController = ReturnType<typeof useDashboardHomeController>;
