import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

import { defineComponent, h, nextTick, ref, type Ref } from 'vue';

import type { RepoDetailPanel } from '../app/composables/useRepoDetailSession';
import { buildRepoLanguageBreakdown } from '../app/utils/buildRepoLanguageBreakdown';
import * as dashboardUrlTarget from '../app/utils/dashboardUrlTarget';
import { formatCompactNumber } from '../app/utils/formatCompactNumber';
import { formatDurationFromNow } from '../app/utils/formatDurationFromNow';
import { getFetchErrorMessage } from '../app/utils/getFetchErrorMessage';
import { handleRovingTablistKeydown } from '../app/utils/handleRovingTablistKeydown';
import { getLanguageColor } from '../app/utils/languageColors';
import { resolveNavigationEntryRoute } from '../app/utils/navigationEntryRouting';
import { resolveRepoFileDestination } from '../app/utils/repoFileDestination';
import type { RepositoryDetailPayload } from '../shared/types/repos';
import { compileVue } from './helpers/compile-vue';
import { ScrollArea } from './helpers/scroll-area';
import { createVueDom } from './helpers/vue-dom';

interface ApiCall {
  url: string;
  method: string;
  body?: unknown;
}

const createFetchError = (statusMessage: string) =>
  Object.assign(new Error(statusMessage), { data: { statusMessage } });

const createDeferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flushPromises = async (ticks = 6) => {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
    await nextTick();
  }
};

const iconStub = defineComponent({
  setup(_, { attrs }) {
    return () => h('svg', attrs);
  },
});
const icons = new Proxy({}, { get: () => iconStub });

const NuxtLinkLocaleStub = defineComponent({
  name: 'NuxtLinkLocale',
  props: {
    to: {
      type: [String, Object],
      required: true,
    },
  },
  setup(props, { slots, attrs }) {
    return () =>
      h(
        'a',
        {
          ...attrs,
          'data-nuxt-link': 'true',
          href: typeof props.to === 'string' ? props.to : JSON.stringify(props.to),
        },
        slots.default?.()
      );
  },
});

const DetailSidebarColumnStub = defineComponent({
  props: {
    hidden: {
      type: Boolean,
      default: false,
    },
  },
  setup(props, { slots }) {
    return () =>
      h(
        'div',
        {
          class: 'detail-sidebar-column',
          'data-sidebar-hidden': String(props.hidden),
        },
        slots.default?.()
      );
  },
});

const RepoPanelNavStub = defineComponent({
  props: {
    tabs: { type: Array, required: true },
    modelValue: { type: String, required: true },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h(
        'nav',
        { class: 'repo-panel-nav-stub', 'data-active-panel': props.modelValue },
        (props.tabs as Array<{ value: string; label: string }>).map((tab) =>
          h(
            'button',
            {
              type: 'button',
              'data-panel-tab': tab.value,
              onClick: () => emit('update:modelValue', tab.value),
            },
            tab.label
          )
        )
      );
  },
});

const RepoLatestCommitBarStub = defineComponent({
  emits: ['retry', 'view-all-commits'],
  setup(_, { emit }) {
    return () =>
      h('div', { class: 'repo-latest-commit-bar-stub' }, [
        h(
          'button',
          {
            type: 'button',
            'data-view-all-commits': 'true',
            onClick: () => emit('view-all-commits'),
          },
          'View all commits'
        ),
      ]);
  },
});

const RepoContributorsCardStub = defineComponent({
  props: {
    owner: { type: String, required: true },
    repo: { type: String, required: true },
  },
  setup(props) {
    return () =>
      h('div', {
        class: 'repo-contributors-card-stub',
        'data-repo': `${props.owner}/${props.repo}`,
      });
  },
});

const BranchSelectorStub = defineComponent({
  props: {
    currentBranch: { type: String, default: '' },
    defaultBranch: { type: String, default: '' },
  },
  setup(props) {
    return () =>
      h('div', {
        class: 'branch-selector-stub',
        'data-branch': props.currentBranch || props.defaultBranch,
      });
  },
});

const RepoCommitListStub = defineComponent({
  setup: () => () => h('div', { class: 'repo-commit-list-stub' }),
});

const RepoIssuePrListStub = defineComponent({
  props: { kind: { type: String, default: 'issues' } },
  setup(props) {
    return () => h('div', { class: 'repo-issue-pr-list-stub', 'data-kind': props.kind });
  },
});

const RepoFileTree = await compileVue(
  'app/components/dashboard/repo-files/RepoFileTree.vue',
  {
    '@lucide/vue': icons,
    '~/utils/repoFileDestination': { resolveRepoFileDestination },
  },
  { resolveRepoFileDestination: '~/utils/repoFileDestination' }
);

const baseRepository = (
  overrides: Partial<RepositoryDetailPayload> = {}
): RepositoryDetailPayload => ({
  id: 1,
  name: 'gitpulse',
  full_name: 'acme/gitpulse',
  description: 'Focused GitHub activity dashboard',
  private: false,
  fork: false,
  archived: false,
  language: 'TypeScript',
  default_branch: 'main',
  homepage: 'gitpulse.dev',
  has_wiki: true,
  html_url: 'https://github.com/acme/gitpulse',
  stargazers_count: 1200,
  subscribers_count: 42,
  forks_count: 85,
  open_issues_count: 19,
  created_at: '2025-01-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  ...overrides,
});

interface MockSessionState {
  activePanel: Ref<RepoDetailPanel>;
  listState: Ref<'open' | 'closed' | 'merged' | 'all'>;
  listSort: Ref<'updated' | 'created' | 'comments'>;
  listQuery: Ref<string>;
  listStateOverridden: Ref<boolean>;
  listSortOverridden: Ref<boolean>;
  listKind: Ref<'issues' | 'pulls'>;
  selectPanel: ReturnType<typeof mock>;
  repoDefaultBranch: Ref<string>;
  repoCurrentBranch: Ref<string>;
  licenseInfo: Ref<{ name: string; path: string | null } | null>;
  loadingLicense: Ref<boolean>;
  languageBytes: Ref<Record<string, number> | null>;
  loadingLanguages: Ref<boolean>;
}

let apiCalls: ApiCall[] = [];
let apiHandler: (call: ApiCall) => Promise<unknown> = async () => ({});
let openedRepositories: Array<{ owner: string; repo: string }> = [];
let repoSummaries: Array<{ starCount: number; language?: string | null; languageColor?: string }> =
  [];
let opensGitHubLinks: Ref<boolean>;
let githubUrls: string[];
let routes: string[];
let session: MockSessionState;

const createMockSession = (): MockSessionState => {
  const activePanel = ref<RepoDetailPanel>('files');
  const listKind = ref<'issues' | 'pulls'>('issues');
  const selectPanel = mock(async (panel: RepoDetailPanel) => {
    activePanel.value = panel;
    if (panel === 'issues' || panel === 'pulls') {
      listKind.value = panel;
    }
  });

  return {
    activePanel,
    listState: ref('open'),
    listSort: ref('updated'),
    listQuery: ref(''),
    listStateOverridden: ref(false),
    listSortOverridden: ref(false),
    listKind,
    selectPanel,
    repoDefaultBranch: ref('main'),
    repoCurrentBranch: ref('main'),
    licenseInfo: ref<{ name: string; path: string | null } | null>({
      name: 'MIT License',
      path: 'LICENSE',
    }),
    loadingLicense: ref(false),
    languageBytes: ref<Record<string, number> | null>({
      TypeScript: 7500,
      Vue: 2000,
      SCSS: 500,
      Dockerfile: 1,
    }),
    loadingLanguages: ref(false),
  };
};

const apiFetch = async (url: string, options?: { method?: string; body?: unknown }) => {
  const call: ApiCall = {
    url,
    method: options?.method ?? 'GET',
    body: options?.body,
  };
  apiCalls.push(call);
  return apiHandler(call);
};

const formatRouteTarget = (target: string | { path: string; query?: Record<string, unknown> }) => {
  if (typeof target === 'string') return target;
  const entries = Object.entries(target.query ?? {}).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return target.path;
  const params = new URLSearchParams(entries.map(([key, value]) => [key, String(value)]));
  return `${target.path}?${params.toString()}`;
};

const autoImports = {
  useI18n: () => ({
    locale: ref('en'),
    t: (key: string) => key,
  }),
  useLocalePath: () => formatRouteTarget,
  useRouter: () => ({
    push: (target: Parameters<typeof formatRouteTarget>[0]) =>
      routes.push(formatRouteTarget(target)),
  }),
  useGitPulseApiFetch: () => apiFetch,
  useDashboardRepositoryNavigation: () => ({
    openRepository: async (owner: string, repo: string) => {
      openedRepositories.push({ owner, repo });
    },
  }),
  useGitHubLinkRouting: () => ({
    opensGitHubLinks,
    getGitHubTargetUrl: dashboardUrlTarget.buildGitHubUrlFromDashboardTarget,
    openGitHubTarget: (target: dashboardUrlTarget.DashboardUrlTarget) => {
      githubUrls.push(dashboardUrlTarget.buildGitHubUrlFromDashboardTarget(target));
    },
  }),
  useLinkedPullRequestListNavigation: () => ({
    pickerIssue: ref(null),
    isPickerVisible: ref(false),
    handleLinkedPullRequestCountClick: () => {},
    closePicker: () => {},
    selectFromPicker: () => {},
  }),
  useSubIssuePickerNavigation: () => ({
    pickerIssue: ref(null),
    openPicker: () => {},
    closePicker: () => {},
    selectFromPicker: () => {},
  }),
  useRelativeTimeNow: () => ref(Date.parse('2026-12-06T00:00:00Z')),
  usePageMeta: () => {},
  buildRepoLanguageBreakdown,
  formatCompactNumber,
  formatDurationFromNow,
  getFetchErrorMessage,
  getLanguageColor,
  handleRovingTablistKeydown,
  resolveNavigationEntryRoute,
  resolveRepoFileDestination,
};

const RepoDetailHeader = await compileVue('app/components/dashboard/detail/RepoDetailHeader.vue', {
  '@lucide/vue': icons,
  '~/components/ui/GitHubIcon.vue': { default: iconStub },
});

const RepoStatsCard = await compileVue(
  'app/components/dashboard/detail/RepoStatsCard.vue',
  {
    '@lucide/vue': icons,
    '~/utils/formatCompactNumber': { formatCompactNumber },
  },
  {
    formatCompactNumber: '~/utils/formatCompactNumber',
  }
);

const RepoLanguagesCard = await compileVue(
  'app/components/dashboard/detail/RepoLanguagesCard.vue',
  {
    '@lucide/vue': icons,
  }
);

const RepoDetail = await compileVue(
  'app/components/dashboard/detail/RepoDetail.vue',
  {
    '@lucide/vue': icons,
    '#components': { NuxtLinkLocale: NuxtLinkLocaleStub },
    '~/components/dashboard/detail/DetailSidebarColumn.vue': { default: DetailSidebarColumnStub },
    '~/components/dashboard/detail/RepoCommitList.vue': { default: RepoCommitListStub },
    '~/components/dashboard/detail/RepoContributorsCard.vue': { default: RepoContributorsCardStub },
    '~/components/dashboard/detail/RepoDetailHeader.vue': { default: RepoDetailHeader },
    '~/components/dashboard/detail/RepoIssuePrList.vue': { default: RepoIssuePrListStub },
    '~/components/dashboard/detail/RepoLanguagesCard.vue': { default: RepoLanguagesCard },
    '~/components/dashboard/detail/RepoLatestCommitBar.vue': { default: RepoLatestCommitBarStub },
    '~/components/dashboard/detail/RepoPanelNav.vue': { default: RepoPanelNavStub },
    '~/components/dashboard/detail/RepoStatsCard.vue': { default: RepoStatsCard },
    '~/components/dashboard/repo-files/BranchSelector.vue': { default: BranchSelectorStub },
    '~/components/dashboard/repo-files/RepoFileTree.vue': { default: RepoFileTree },
    '~/components/ui/GitHubIcon.vue': { default: iconStub },
    '~/components/ui/ScrollArea.vue': { default: ScrollArea },
    '~/utils/repoFileDestination': { resolveRepoFileDestination },
    '~/composables/useDetailOverlayChrome': {
      useDetailOverlayChrome: () => ({
        setRepoSummary: (summary: {
          starCount: number;
          language?: string | null;
          languageColor?: string;
        }) => {
          repoSummaries.push(summary);
        },
      }),
    },
    '~/composables/useRepoDetailSession': {
      useRepoDetailSession: () => ({
        ...session,
        selectListState: mock(async () => {}),
        selectListSort: mock(async () => {}),
        submitListQuery: mock(async () => {}),
        clearListQuery: mock(async () => {}),
        branches: ref([]),
        directoryContents: ref([
          { type: 'dir', name: 'src', path: 'src' },
          { type: 'file', name: 'LICENSE', path: 'LICENSE' },
        ]),
        loadingFiles: ref(false),
        filesError: ref<string | null>(null),
        navigateToBranch: mock(async () => {}),
        listItems: ref([]),
        listLoading: ref(false),
        listError: ref<string | null>(null),
        listPagination: ref({
          page: 1,
          perPage: 20,
          hasNext: false,
          hasPrev: false,
          totalCount: 0,
        }),
        listShowPagination: ref(false),
        listRefresh: mock(async () => {}),
        goToListPage: mock(async () => {}),
        commitItems: ref([]),
        commitsLoading: ref(false),
        commitsError: ref<string | null>(null),
        commitsPagination: ref({
          page: 1,
          perPage: 20,
          hasNext: false,
          hasPrev: false,
          totalCount: 0,
        }),
        commitsShowPagination: ref(false),
        commitsRefresh: mock(async () => {}),
        goToCommitsPage: mock(async () => {}),
        readmeContent: ref<string | null>('# Hello'),
        readmePath: ref<string | null>('README.md'),
        loadingReadme: ref(false),
        latestCommit: ref(null),
        loadingLatestCommit: ref(false),
        latestCommitError: ref<string | null>(null),
        refreshLatestCommit: mock(async () => {}),
      }),
    },
  },
  {
    NuxtLinkLocale: '#components',
    resolveRepoFileDestination: '~/utils/repoFileDestination',
  }
);

let dom: ReturnType<typeof createVueDom> | null = null;

beforeEach(() => {
  apiCalls = [];
  openedRepositories = [];
  repoSummaries = [];
  opensGitHubLinks = ref(false);
  githubUrls = [];
  routes = [];
  session = createMockSession();
  apiHandler = async (call) => {
    if (call.url.endsWith('/star') && call.method === 'GET') {
      return { starred: false };
    }
    if (call.url.endsWith('/subscription') && call.method === 'GET') {
      return { subscribed: false, ignored: false };
    }
    return {};
  };
  dom = createVueDom(autoImports);
});

afterEach(async () => {
  await dom?.cleanup();
  dom = null;
});

const mountRepoDetail = async (
  props: {
    repository?: RepositoryDetailPayload;
    owner?: string;
    repo?: string;
    detailSidebarHidden?: boolean;
  } = {}
) => {
  const repository = props.repository ?? baseRepository();
  const owner = props.owner ?? 'acme';
  const repo = props.repo ?? 'gitpulse';
  const detailSidebarHidden = props.detailSidebarHidden ?? false;

  const mounted = dom!.mount(
    defineComponent({
      setup: () => () =>
        h(RepoDetail, {
          repository,
          owner,
          repo,
          detailSidebarHidden,
        }),
    })
  );

  await flushPromises();
  return mounted;
};

const getStatValueByLabel = (root: HTMLElement, label: string) => {
  const cards = Array.from(root.querySelectorAll('.info-stat'));
  const card = cards.find((el) => el.querySelector('.info-stat__label')?.textContent === label);
  return {
    text: card?.querySelector('.info-stat__value')?.textContent?.trim(),
    title: card?.querySelector('.info-stat__value')?.getAttribute('title'),
  };
};

describe('Repository Detail Overlay behavioral safety net', () => {
  test('renders header identity, visibility/archive/fork badges, and fork parent navigation', async () => {
    const { root } = await mountRepoDetail({
      repository: baseRepository({
        private: true,
        archived: true,
        fork: true,
        parent: {
          full_name: 'upstream/origin-pulse',
          name: 'origin-pulse',
          owner: { login: 'upstream' },
        },
      }),
    });

    expect(root.querySelector('.repo-detail-header__title')?.textContent?.trim()).toBe('gitpulse');
    expect(root.querySelector('.repo-detail-header__full-name')?.textContent?.trim()).toBe(
      'acme/gitpulse'
    );
    expect(root.querySelector('.repo-detail-description__body')?.textContent?.trim()).toBe(
      'Focused GitHub activity dashboard'
    );

    const badgeLabels = Array.from(root.querySelectorAll('.repo-detail-header__badge')).map((el) =>
      el.textContent?.trim()
    );
    expect(badgeLabels).toEqual(['repoDetail.private', 'repoDetail.archived']);

    const forkLink = root.querySelector<HTMLAnchorElement>('.repo-detail-forked-from__link');
    expect(forkLink?.textContent?.trim()).toBe('upstream/origin-pulse');
    forkLink?.click();
    await flushPromises();
    expect(openedRepositories).toEqual([{ owner: 'upstream', repo: 'origin-pulse' }]);
  });

  test('renders generic Fork badge when fork parent metadata is absent', async () => {
    const { root } = await mountRepoDetail({
      repository: baseRepository({
        fork: true,
        parent: undefined,
      }),
    });

    const badgeLabels = Array.from(root.querySelectorAll('.repo-detail-header__badge')).map((el) =>
      el.textContent?.trim()
    );
    expect(badgeLabels).toEqual(['repoDetail.public', 'repoDetail.fork']);
    expect(root.querySelector('.repo-detail-forked-from')).toBeNull();
  });

  test('optimistically toggles Star, syncs Detail Sidebar stats and overlay chrome, and rolls back with transient error on failure', async () => {
    const putDeferred = createDeferred<unknown>();
    const deleteDeferred = createDeferred<unknown>();

    apiHandler = async (call) => {
      if (call.url === '/api/repos/acme/gitpulse/star' && call.method === 'GET') {
        return { starred: false };
      }
      if (call.url === '/api/repos/acme/gitpulse/subscription' && call.method === 'GET') {
        return { subscribed: false, ignored: false };
      }
      if (call.url === '/api/repos/acme/gitpulse/star' && call.method === 'PUT') {
        return putDeferred.promise;
      }
      if (call.url === '/api/repos/acme/gitpulse/star' && call.method === 'DELETE') {
        return deleteDeferred.promise;
      }
      return {};
    };

    const { root } = await mountRepoDetail({
      repository: baseRepository({ stargazers_count: 100 }),
    });

    const starButton = root.querySelectorAll<HTMLButtonElement>('.repo-action-btn')[0];
    expect(starButton).toBeDefined();
    expect(starButton.textContent?.trim()).toBe('repoDetail.star');
    expect(getStatValueByLabel(root, 'repoDetail.starCount')).toEqual({
      text: '100',
      title: '100',
    });
    expect(repoSummaries.at(-1)?.starCount).toBe(100);

    // Click Star: optimistic update happens immediately while PUT is in flight.
    starButton.click();
    await nextTick();

    expect(starButton.classList.contains('repo-action-btn--active')).toBe(true);
    expect(starButton.textContent?.trim()).toBe('repoDetail.starred');
    expect(starButton.disabled).toBe(true);
    expect(getStatValueByLabel(root, 'repoDetail.starCount')).toEqual({
      text: '101',
      title: '101',
    });
    expect(repoSummaries.at(-1)?.starCount).toBe(101);

    putDeferred.resolve({});
    await flushPromises();
    expect(starButton.disabled).toBe(false);

    // Click Unstar: optimistic decrement, then reject -> rollback + error banner.
    const originalSetTimeout = globalThis.setTimeout;
    const scheduledTimers: Array<{ fn: () => void; ms: number }> = [];
    globalThis.setTimeout = ((fn: () => void, ms: number) => {
      scheduledTimers.push({ fn, ms });
      return 123 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout;

    try {
      starButton.click();
      await nextTick();

      expect(starButton.textContent?.trim()).toBe('repoDetail.star');
      expect(getStatValueByLabel(root, 'repoDetail.starCount')).toEqual({
        text: '100',
        title: '100',
      });
      expect(repoSummaries.at(-1)?.starCount).toBe(100);

      deleteDeferred.reject(createFetchError('Star API down'));
      await flushPromises();

      expect(starButton.classList.contains('repo-action-btn--active')).toBe(true);
      expect(starButton.textContent?.trim()).toBe('repoDetail.starred');
      expect(getStatValueByLabel(root, 'repoDetail.starCount')).toEqual({
        text: '101',
        title: '101',
      });
      expect(repoSummaries.at(-1)?.starCount).toBe(101);
      expect(root.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Star API down');

      const errorTimer = scheduledTimers.find((entry) => entry.ms === 5000);
      expect(errorTimer).toBeDefined();
      errorTimer!.fn();
      await nextTick();
      expect(root.querySelector('[role="alert"]')).toBeNull();
    } finally {
      globalThis.setTimeout = originalSetTimeout;
    }
  });

  test('manages Watch dropdown dismissal, updates Watcher Count across subscription states, and recovers on error', async () => {
    let failNextSubscription = false;

    apiHandler = async (call) => {
      if (call.url.endsWith('/star') && call.method === 'GET') {
        return { starred: false };
      }
      if (call.url.endsWith('/subscription') && call.method === 'GET') {
        return { subscribed: false, ignored: false };
      }
      if (call.url.endsWith('/subscription')) {
        if (failNextSubscription) {
          throw createFetchError('Watch update rejected');
        }
        return {};
      }
      return {};
    };

    const { root } = await mountRepoDetail({
      repository: baseRepository({ subscribers_count: 10 }),
    });

    const watchButton = root.querySelectorAll<HTMLButtonElement>('.repo-action-btn')[1];
    expect(watchButton).toBeDefined();
    expect(watchButton.textContent?.trim()).toBe('repoDetail.watchNone');
    expect(getStatValueByLabel(root, 'repoDetail.watchers')).toEqual({ text: '10', title: '10' });

    // Open dropdown, then dismiss via outside click.
    watchButton.click();
    await nextTick();
    expect(root.querySelector('.watch-dropdown')).not.toBeNull();

    dom!.document.body.click();
    await nextTick();
    expect(root.querySelector('.watch-dropdown')).toBeNull();

    // Open dropdown and choose "Watch all" -> PUT { subscribed: true, ignored: false }, Watcher Count 10 -> 11.
    watchButton.click();
    await nextTick();
    const watchAllBtn = root.querySelectorAll<HTMLButtonElement>('.watch-dropdown__item')[0];
    watchAllBtn.click();
    await flushPromises();

    expect(apiCalls.at(-1)).toEqual({
      url: '/api/repos/acme/gitpulse/subscription',
      method: 'PUT',
      body: { subscribed: true, ignored: false },
    });
    expect(watchButton.textContent?.trim()).toBe('repoDetail.watching');
    expect(watchButton.classList.contains('repo-action-btn--active')).toBe(true);
    expect(getStatValueByLabel(root, 'repoDetail.watchers')).toEqual({ text: '11', title: '11' });

    // Switch from "all" -> "ignore": both are subscribed states, so Watcher Count stays 11.
    watchButton.click();
    await nextTick();
    root.querySelectorAll<HTMLButtonElement>('.watch-dropdown__item')[2].click();
    await flushPromises();

    expect(apiCalls.at(-1)).toEqual({
      url: '/api/repos/acme/gitpulse/subscription',
      method: 'PUT',
      body: { subscribed: false, ignored: true },
    });
    expect(watchButton.textContent?.trim()).toBe('repoDetail.notWatching');
    expect(getStatValueByLabel(root, 'repoDetail.watchers')).toEqual({ text: '11', title: '11' });

    // Switch to "default" with error -> stays on "ignore", Watcher Count stays 11, alert shown.
    failNextSubscription = true;
    watchButton.click();
    await nextTick();
    root.querySelectorAll<HTMLButtonElement>('.watch-dropdown__item')[1].click();
    await flushPromises();

    expect(watchButton.textContent?.trim()).toBe('repoDetail.notWatching');
    expect(getStatValueByLabel(root, 'repoDetail.watchers')).toEqual({ text: '11', title: '11' });
    expect(root.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Watch update rejected');

    // Retry "default" successfully -> DELETE subscription, Watcher Count 11 -> 10.
    failNextSubscription = false;
    watchButton.click();
    await nextTick();
    root.querySelectorAll<HTMLButtonElement>('.watch-dropdown__item')[1].click();
    await flushPromises();

    expect(apiCalls.at(-1)).toEqual({
      url: '/api/repos/acme/gitpulse/subscription',
      method: 'DELETE',
      body: undefined,
    });
    expect(watchButton.textContent?.trim()).toBe('repoDetail.watchNone');
    expect(getStatValueByLabel(root, 'repoDetail.watchers')).toEqual({ text: '10', title: '10' });
  });

  test('tree selections follow the link preference and preserve the branch and path', async () => {
    session.repoCurrentBranch.value = '';
    session.repoDefaultBranch.value = '';
    opensGitHubLinks.value = true;
    const { root } = await mountRepoDetail();
    const [directory, file] = root.querySelectorAll<HTMLButtonElement>('.repo-file-tree__item');
    directory.click();
    expect(githubUrls).toEqual([]);

    session.repoDefaultBranch.value = 'main';
    session.repoCurrentBranch.value = 'release/v2';
    await nextTick();
    directory.click();
    file.click();
    opensGitHubLinks.value = false;
    file.click();
    expect(githubUrls).toEqual([
      'https://github.com/acme/gitpulse/tree/release/v2/src',
      'https://github.com/acme/gitpulse/blob/release/v2/LICENSE',
    ]);
    expect(routes).toEqual(['/dashboard?repo=acme%2Fgitpulse&path=LICENSE&branch=release%2Fv2']);
  });

  test('links the license on GitHub only once the selected branch is known', async () => {
    opensGitHubLinks.value = true;
    session.repoCurrentBranch.value = '';
    session.repoDefaultBranch.value = '';
    const { root } = await mountRepoDetail();
    const license = Array.from(root.querySelectorAll('.repo-about__item')).find(
      (item) => item.querySelector('.repo-about__item-label')?.textContent === 'repoDetail.license:'
    )!;
    expect(license.querySelector('a')?.getAttribute('href')).toBeUndefined();

    session.repoCurrentBranch.value = 'release/v2';
    await nextTick();
    expect(license.querySelector('a')?.getAttribute('href')).toBe(
      'https://github.com/acme/gitpulse/blob/release/v2/LICENSE'
    );
  });

  test('renders About links for homepage, license, releases, milestones, wiki, branches, and hides wiki for private repos', async () => {
    const mounted = await mountRepoDetail();
    const { root } = mounted;

    const aboutMap = new Map(
      Array.from(root.querySelectorAll('.repo-about__item')).map((item) => {
        const label = item.querySelector('.repo-about__item-label')?.textContent?.replace(/:$/, '');
        const link = item.querySelector<HTMLAnchorElement>('a');
        return [
          label ?? '',
          {
            text: item.querySelector('.repo-about__item-value')?.textContent?.trim(),
            href: link?.getAttribute('href'),
            isExternal: link?.getAttribute('target') === '_blank',
          },
        ];
      })
    );

    expect(aboutMap.get('repoDetail.homepage')).toEqual({
      text: 'gitpulse.dev',
      href: 'https://gitpulse.dev',
      isExternal: true,
    });
    expect(aboutMap.get('repoDetail.license')).toEqual({
      text: 'MIT License',
      href: '/dashboard?repo=acme%2Fgitpulse&path=LICENSE',
      isExternal: false,
    });
    expect(aboutMap.get('repoDetail.releases')?.href).toBe(
      '/dashboard/releases?repo=acme%2Fgitpulse'
    );
    expect(aboutMap.get('repoDetail.milestones')?.href).toBe(
      '/dashboard/milestones?repo=acme%2Fgitpulse'
    );
    expect(aboutMap.get('repoDetail.wiki')?.href).toBe('/dashboard/wiki?repo=acme%2Fgitpulse');
    expect(aboutMap.get('repoDetail.defaultBranch')?.href).toBe(
      '/dashboard/branches?repo=acme%2Fgitpulse'
    );
    expect(aboutMap.has('repoDetail.created')).toBe(true);
    expect(aboutMap.has('repoDetail.updated')).toBe(true);

    // Switching opensGitHubLinks to true turns the license link into an external GitHub link.
    opensGitHubLinks.value = true;
    await nextTick();
    const externalLicense = Array.from(root.querySelectorAll('.repo-about__item')).find(
      (item) => item.querySelector('.repo-about__item-label')?.textContent === 'repoDetail.license:'
    );
    const licenseAnchor = externalLicense?.querySelector<HTMLAnchorElement>('a');
    expect(licenseAnchor?.getAttribute('href')).toBe(
      'https://github.com/acme/gitpulse/blob/main/LICENSE'
    );
    expect(licenseAnchor?.getAttribute('target')).toBe('_blank');

    mounted.unmount();

    // Private repos omit the Wiki link even when has_wiki is true.
    const privateMounted = await mountRepoDetail({
      repository: baseRepository({ private: true, has_wiki: true }),
    });
    const privateLabels = Array.from(
      privateMounted.root.querySelectorAll('.repo-about__item-label')
    ).map((el) => el.textContent?.replace(/:$/, ''));
    expect(privateLabels).not.toContain('repoDetail.wiki');
  });

  test('renders Detail Sidebar stats, Language Share breakdown/loading states, contributors, GitHub link, and sidebar hidden state', async () => {
    const { root } = await mountRepoDetail({
      repository: baseRepository({
        stargazers_count: 1520,
        subscribers_count: 88,
        forks_count: 340,
        open_issues_count: 12,
      }),
      detailSidebarHidden: true,
    });

    expect(
      root.querySelector('.detail-columns')?.classList.contains('detail-columns--sidebar-hidden')
    ).toBe(true);
    expect(root.querySelector('.detail-sidebar-column')?.getAttribute('data-sidebar-hidden')).toBe(
      'true'
    );

    expect(getStatValueByLabel(root, 'repoDetail.starCount')).toEqual({
      text: '1.5K',
      title: '1,520',
    });
    expect(getStatValueByLabel(root, 'repoDetail.watchers')).toEqual({
      text: '88',
      title: '88',
    });
    expect(getStatValueByLabel(root, 'repoDetail.forks')).toEqual({
      text: '340',
      title: '340',
    });
    expect(getStatValueByLabel(root, 'repoDetail.openIssues')).toEqual({
      text: '12',
      title: '12',
    });

    // Language Share bar and legend omit 0%-rounded languages (Dockerfile: 1 byte).
    const bar = root.querySelector('.repo-languages__bar');
    expect(bar?.getAttribute('role')).toBe('img');
    expect(bar?.getAttribute('aria-label')).toBe('TypeScript 75%, Vue 20%, SCSS 5%');

    const legendItems = Array.from(root.querySelectorAll('.repo-languages__item')).map((li) => ({
      name: li.querySelector('.repo-languages__name')?.textContent?.trim(),
      percent: li.querySelector('.repo-languages__percent')?.textContent?.trim(),
    }));
    expect(legendItems).toEqual([
      { name: 'TypeScript', percent: '75%' },
      { name: 'Vue', percent: '20%' },
      { name: 'SCSS', percent: '5%' },
    ]);

    // Contributors card and GitHub footer link render in the Detail Sidebar.
    expect(root.querySelector('.repo-contributors-card-stub')?.getAttribute('data-repo')).toBe(
      'acme/gitpulse'
    );
    expect(root.querySelector('.sidebar-github-link')?.getAttribute('href')).toBe(
      'https://github.com/acme/gitpulse'
    );

    // Loading state when languageBytes is empty and loadingLanguages is true.
    session.languageBytes.value = null;
    session.loadingLanguages.value = true;
    await nextTick();
    expect(root.querySelector('.repo-languages__loading')).not.toBeNull();
    expect(root.querySelector('.repo-languages__bar')).toBeNull();

    // Card disappears completely when not loading and no shares.
    session.loadingLanguages.value = false;
    await nextTick();
    expect(root.querySelector('.repo-languages__loading')).toBeNull();
    expect(root.querySelector('.repo-languages')).toBeNull();
  });

  test('hydrates initial starred/watching state from API and cleans up error timers on unmount', async () => {
    apiHandler = async (call) => {
      if (call.url.endsWith('/star') && call.method === 'GET') {
        return { starred: true };
      }
      if (call.url.endsWith('/subscription') && call.method === 'GET') {
        return { subscribed: true, ignored: false };
      }
      if (call.url.endsWith('/star') && call.method === 'DELETE') {
        throw createFetchError('Temporary failure');
      }
      return {};
    };

    const originalSetTimeout = globalThis.setTimeout;
    const originalClearTimeout = globalThis.clearTimeout;
    const clearedIds: unknown[] = [];
    globalThis.setTimeout = (() =>
      777 as unknown as ReturnType<typeof setTimeout>) as typeof setTimeout;
    globalThis.clearTimeout = (id) => {
      clearedIds.push(id);
    };

    try {
      const mounted = await mountRepoDetail();
      const { root } = mounted;
      const [starButton, watchButton] = Array.from(
        root.querySelectorAll<HTMLButtonElement>('.repo-action-btn')
      );

      expect(starButton?.classList.contains('repo-action-btn--active')).toBe(true);
      expect(starButton?.textContent?.trim()).toBe('repoDetail.starred');
      expect(watchButton?.classList.contains('repo-action-btn--active')).toBe(true);
      expect(watchButton?.textContent?.trim()).toBe('repoDetail.watching');

      starButton?.click();
      await flushPromises();
      expect(root.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Temporary failure');

      mounted.unmount();
      await nextTick();
      expect(clearedIds).toContain(777);
    } finally {
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
    }
  });

  test('switches panels via RepoPanelNav and View all commits trigger', async () => {
    const { root } = await mountRepoDetail();

    expect(root.querySelector('.repo-file-tree')).not.toBeNull();
    expect(root.querySelector('.repo-commit-list-stub')).toBeNull();

    root.querySelector<HTMLButtonElement>('[data-view-all-commits="true"]')?.click();
    await flushPromises();

    expect(session.selectPanel).toHaveBeenCalledWith('commits');
    expect(root.querySelector('.repo-commit-list-stub')).not.toBeNull();
    expect(root.querySelector('.repo-file-tree')).toBeNull();

    root.querySelector<HTMLButtonElement>('[data-panel-tab="pulls"]')?.click();
    await flushPromises();

    expect(session.selectPanel).toHaveBeenCalledWith('pulls');
    expect(root.querySelector('.repo-issue-pr-list-stub')?.getAttribute('data-kind')).toBe('pulls');
  });
});
