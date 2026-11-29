import { computed, shallowRef } from 'vue';
import type { LocationQueryRaw } from 'vue-router';

import {
  buildRepoDetailPanelQuery,
  parseRepoDetailListQuery,
  parseRepoDetailListSort,
  parseRepoDetailListState,
  parseRepoDetailPage,
  parseRepoDetailSection,
  type RepoDetailSection,
} from '~/utils/dashboardUrlNavigationUtils';
import { getQueryParamValue } from '~/utils/getQueryParamValue';
import {
  DEFAULT_REPO_ISSUE_PR_SORT,
  normalizeRepoIssuePrSort,
  normalizeRepoIssuePrState,
  type RepoIssuePrKind,
  type RepoIssuePrSort,
  type RepoIssuePrState,
} from '~/utils/repoIssuePrSearchQuery';

export type RepoDetailPanel = 'files' | 'commits' | RepoIssuePrKind;

interface RepoDetailRouteLike {
  path: string;
  query: Record<string, unknown>;
}

interface RepoDetailRouterLike {
  replace: (location: { path?: string; query: LocationQueryRaw }) => Promise<unknown>;
}

export interface RepoDetailLocationOptions {
  route: RepoDetailRouteLike;
  router: RepoDetailRouterLike;
}

/**
 * Route-backed panel location for repository detail: which panel is open,
 * the issue/PR state/sort/query filters, and per-panel resume pages. Owns the
 * `section` / `repoPage` / `repoState` / `repoSort` / `repoQuery` query keys so
 * Back navigation can restore the exact panel position.
 */
export function createRepoDetailLocation({ route, router }: RepoDetailLocationOptions) {
  // Restore panel/page/state/sort/query from the route so Back remounts on the same place.
  const initialSection = parseRepoDetailSection(route.query.section);
  const initialPanel: RepoDetailPanel = initialSection ?? 'files';
  const initialPage = parseRepoDetailPage(route.query.repoPage) ?? 1;
  const isInitialListSection = initialSection === 'issues' || initialSection === 'pulls';
  const initialListState: RepoIssuePrState = isInitialListSection
    ? normalizeRepoIssuePrState(
        initialSection,
        parseRepoDetailListState(route.query.repoState) ?? 'open'
      )
    : 'open';
  const initialListSort: RepoIssuePrSort = isInitialListSection
    ? (parseRepoDetailListSort(route.query.repoSort) ?? DEFAULT_REPO_ISSUE_PR_SORT)
    : DEFAULT_REPO_ISSUE_PR_SORT;
  const initialListQuery = isInitialListSection
    ? (parseRepoDetailListQuery(route.query.repoQuery) ?? '')
    : '';

  const activePanel = shallowRef<RepoDetailPanel>(initialPanel);
  const listState = shallowRef<RepoIssuePrState>(initialListState);
  const listSort = shallowRef<RepoIssuePrSort>(initialListSort);
  const listQuery = shallowRef<string>(initialListQuery);
  /** Resume page for Issues/PRs when the list panel activates or remounts. */
  const resumeListPage = shallowRef(
    initialPanel === 'issues' || initialPanel === 'pulls' ? initialPage : 1
  );
  /** Resume page for Commits when that panel activates or remounts. */
  const resumeCommitsPage = shallowRef(initialPanel === 'commits' ? initialPage : 1);

  const isListPanel = computed(
    () => activePanel.value === 'issues' || activePanel.value === 'pulls'
  );
  const listKind = computed<RepoIssuePrKind>(() =>
    activePanel.value === 'pulls' ? 'pulls' : 'issues'
  );

  /** Keep repo panel location keys in the URL so navigation history can restore them. */
  const sync = async () => {
    if (!getQueryParamValue(route.query.repo)) return;
    // File browsing owns `path` and is a separate navigation entry.
    if (Object.hasOwn(route.query, 'path')) return;

    const section: RepoDetailSection | undefined =
      activePanel.value === 'files' ? undefined : (activePanel.value as RepoDetailSection);
    const page =
      activePanel.value === 'commits'
        ? resumeCommitsPage.value
        : isListPanel.value
          ? resumeListPage.value
          : 1;
    const repoState: RepoIssuePrState | undefined = isListPanel.value ? listState.value : undefined;
    const repoSort: RepoIssuePrSort | undefined = isListPanel.value ? listSort.value : undefined;
    const repoQuery: string | undefined = isListPanel.value ? listQuery.value : undefined;

    const panelQuery = buildRepoDetailPanelQuery({
      section,
      repoPage: page,
      repoState,
      repoSort,
      repoQuery,
    });

    const nextSection = getQueryParamValue(panelQuery.section) || undefined;
    const nextPage = getQueryParamValue(panelQuery.repoPage) || undefined;
    const nextState = getQueryParamValue(panelQuery.repoState) || undefined;
    const nextSort = getQueryParamValue(panelQuery.repoSort) || undefined;
    const nextQuery = getQueryParamValue(panelQuery.repoQuery) || undefined;
    const currentSection = getQueryParamValue(route.query.section) || undefined;
    const currentPage = getQueryParamValue(route.query.repoPage) || undefined;
    const currentState = getQueryParamValue(route.query.repoState) || undefined;
    const currentSort = getQueryParamValue(route.query.repoSort) || undefined;
    const currentQuery = getQueryParamValue(route.query.repoQuery) || undefined;

    if (
      currentSection === nextSection &&
      currentPage === nextPage &&
      currentState === nextState &&
      currentSort === nextSort &&
      currentQuery === nextQuery
    ) {
      return;
    }

    await router.replace({
      path: route.path,
      query: {
        ...(route.query as LocationQueryRaw),
        section: panelQuery.section,
        repoPage: panelQuery.repoPage,
        repoState: panelQuery.repoState,
        repoSort: panelQuery.repoSort,
        repoQuery: panelQuery.repoQuery,
      },
    });
  };

  const selectPanel = async (value: RepoDetailPanel) => {
    activePanel.value = value;
    if (value === 'issues' || value === 'pulls') {
      listState.value = 'open';
      listSort.value = DEFAULT_REPO_ISSUE_PR_SORT;
      listQuery.value = '';
      resumeListPage.value = 1;
    }
    if (value === 'commits') {
      resumeCommitsPage.value = 1;
    }
    await sync();
  };

  const selectListState = async (value: RepoIssuePrState, nextQuery?: string) => {
    listState.value = normalizeRepoIssuePrState(listKind.value, value);
    if (nextQuery !== undefined) {
      listQuery.value = nextQuery.trim();
    }
    resumeListPage.value = 1;
    await sync();
  };

  const selectListSort = async (value: RepoIssuePrSort, nextQuery?: string) => {
    listSort.value = normalizeRepoIssuePrSort(value);
    if (nextQuery !== undefined) {
      listQuery.value = nextQuery.trim();
    }
    resumeListPage.value = 1;
    await sync();
  };

  const setListQuery = async (value: string) => {
    listQuery.value = value.trim();
    resumeListPage.value = 1;
    await sync();
  };

  const setListPage = async (page: number) => {
    resumeListPage.value = page;
    await sync();
  };

  const setCommitsPage = async (page: number) => {
    resumeCommitsPage.value = page;
    await sync();
  };

  /** Repository switch: back to the Files panel with fresh list state. */
  const resetForRepo = async () => {
    activePanel.value = 'files';
    listState.value = 'open';
    listSort.value = DEFAULT_REPO_ISSUE_PR_SORT;
    listQuery.value = '';
    resumeListPage.value = 1;
    resumeCommitsPage.value = 1;
    await sync();
  };

  return {
    activePanel,
    listState,
    listSort,
    listQuery,
    resumeListPage,
    resumeCommitsPage,
    isListPanel,
    listKind,
    selectPanel,
    selectListState,
    selectListSort,
    setListQuery,
    setListPage,
    setCommitsPage,
    resetForRepo,
    sync,
  };
}

export type RepoDetailLocation = ReturnType<typeof createRepoDetailLocation>;
