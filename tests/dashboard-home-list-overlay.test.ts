import { describe, expect, mock, test } from 'bun:test';

import {
  defineComponent,
  effectScope,
  h,
  nextTick,
  reactive,
  ref,
  shallowRef,
  type Component,
} from 'vue';

import type { DashboardTab } from '../app/composables/useDashboardTabs';
import type {
  DashboardListEntity,
  DashboardPaginationMeta,
  DashboardRepo,
} from '../app/composables/useGithubData';
import type { NotificationTodoToggleResult } from '../app/composables/useNotificationTodos';
import { getNotificationSubjectEnrichmentPresentation } from '../app/utils/getNotificationSubjectEnrichmentPresentation';
import { resolveDashboardListContentState } from '../app/utils/resolveDashboardListContentState';
import { resolveNotificationTodoSwipeGuide } from '../app/utils/resolveNotificationTodoSwipeGuide';
import { shouldReplaceNotificationTodoControl } from '../app/utils/shouldReplaceNotificationTodoControl';
import { withPendingPaginationPage } from '../app/utils/withPendingPaginationPage';
import type { CustomTab } from '../shared/types/custom-search';
import type { DiscussionDetailPayload } from '../shared/types/discussions';
import type { IssueDetailPayload } from '../shared/types/issues';
import type { DashboardNotification } from '../shared/types/notifications';
import type { PullRequestDetailViewModel } from '../shared/types/pulls';
import type { NotificationTodoItem } from '../shared/types/user-settings';
import * as githubSearchQuery from '../shared/utils/github-search-query';
import { commentModerationComposable } from './helpers/comment-moderation';
import { compileVue } from './helpers/compile-vue';
import { createDetailOverlayHostModel } from './helpers/detail-overlay-host';
import { ScrollArea } from './helpers/scroll-area';
import { createVueDom } from './helpers/vue-dom';

void mock.module('#shared/utils/github-search-query', () => githubSearchQuery);

const dashboardFilters = await import('../app/composables/useDashboardFilters');
const dashboardRouteState = await import('../app/composables/useDashboardRouteState');
const dashboardTabs = await import('../app/composables/useDashboardTabs');
const customTabSettingsOptions = await import('../app/composables/useCustomTabSettingsOptions');
const dashboardNavEntry = await import('../app/utils/dashboardNavigationEntry');
const queryParamUtils = await import('../app/utils/getQueryParamValue');
const { useDashboardHomeController } =
  await import('../app/composables/useDashboardHomeController');

const empty = defineComponent({ setup: () => () => h('span') });
const iconProxy = new Proxy({}, { get: () => empty });

const DashboardOverlayFrameStub = defineComponent({
  props: {
    showHomeButton: { type: Boolean, default: false },
    detailSummary: { type: Object, default: null },
  },
  emits: ['back', 'home', 'toggle-detail-sidebar'],
  setup(props, { slots, emit }) {
    return () =>
      h('section', { class: 'overlay-frame-stub' }, [
        h(
          'button',
          { type: 'button', class: 'overlay-back-btn', onClick: () => emit('back') },
          'Back'
        ),
        h(
          'button',
          { type: 'button', class: 'overlay-home-btn', onClick: () => emit('home') },
          'Home'
        ),
        props.detailSummary
          ? h('span', { class: 'overlay-summary-title' }, String(props.detailSummary.title ?? ''))
          : null,
        slots.default?.(),
      ]);
  },
});

const FilterPillsStub = defineComponent({
  props: {
    currentTab: { type: String, required: true },
    filters: { type: Object, required: true },
  },
  emits: ['update'],
  setup(props, { emit }) {
    return () =>
      h('div', { class: 'filter-pills-stub', 'data-tab': props.currentTab }, [
        h(
          'button',
          {
            type: 'button',
            class: 'filter-pill-unread-btn',
            onClick: () => emit('update', { state: 'unread' }),
          },
          'Unread'
        ),
      ]);
  },
});

const DashboardLoadingListStub = defineComponent({
  props: { currentTab: { type: String, required: true } },
  setup(props) {
    return () =>
      h('div', { class: 'loading-list-stub', 'data-loading-tab': props.currentTab }, 'Loading...');
  },
});

const DashboardPaginationStub = defineComponent({
  props: {
    pagination: { type: Object, required: true },
    currentPageOnly: { type: Boolean, default: false },
    comfortableHitTargets: { type: Boolean, default: false },
  },
  emits: ['change'],
  setup(props, { emit }) {
    return () =>
      h(
        'nav',
        {
          class: 'pagination-stub',
          'data-current-page-only': String(props.currentPageOnly),
          'data-comfortable-targets': String(props.comfortableHitTargets),
        },
        [
          h(
            'button',
            {
              type: 'button',
              class: 'pagination-next-btn',
              onClick: () => emit('change', Number(props.pagination.page ?? 1) + 1),
            },
            'Next'
          ),
        ]
      );
  },
});

const NotificationEnrichmentNoticeStub = defineComponent({
  props: { refreshing: { type: Boolean, default: false } },
  emits: ['retry'],
  setup(props, { emit }) {
    return () =>
      h('div', { class: 'enrichment-notice-stub', 'data-refreshing': String(props.refreshing) }, [
        h(
          'button',
          { type: 'button', class: 'enrichment-retry-btn', onClick: () => emit('retry') },
          'Retry enrichment'
        ),
      ]);
  },
});

const NotificationSwipeGuideCardStub = defineComponent({
  props: { visible: { type: Boolean, default: false } },
  emits: ['dismiss'],
  setup(props, { emit }) {
    return () =>
      props.visible
        ? h('aside', { class: 'swipe-guide-card-stub' }, [
            h(
              'button',
              { type: 'button', class: 'swipe-guide-dismiss-btn', onClick: () => emit('dismiss') },
              'Dismiss guide'
            ),
          ])
        : null;
  },
});

const NotificationSwipeRowStub = defineComponent({
  props: {
    isTodo: { type: Boolean, default: false },
    enabled: { type: Boolean, default: false },
    guiding: { type: Boolean, default: false },
    toggleTodo: { type: Function, required: true },
  },
  setup(props, { slots }) {
    return () =>
      h(
        'div',
        {
          class: 'swipe-row-stub',
          'data-enabled': String(props.enabled),
          'data-guiding': String(props.guiding),
          'data-is-todo': String(props.isTodo),
        },
        slots.default?.()
      );
  },
});

const NotificationItemStub = defineComponent({
  props: {
    notification: { type: Object, required: true },
    todoAction: { type: String, default: 'add' },
    hideTodoControl: { type: Boolean, default: false },
  },
  emits: ['todo-action', 'linked-pull-request-count-click', 'sub-issues-open'],
  setup(props, { emit }) {
    return () =>
      h(
        'article',
        {
          class: 'notification-item-stub',
          'data-id': String(props.notification.id),
          'data-hide-todo-control': String(props.hideTodoControl),
          'data-todo-action': props.todoAction,
        },
        [
          h(
            'span',
            { class: 'notification-title' },
            String(props.notification.subject?.title ?? '')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'todo-action-btn',
              onClick: (event: MouseEvent) => {
                event.stopPropagation();
                emit('todo-action', props.notification);
              },
            },
            props.todoAction
          ),
        ]
      );
  },
});

const IssuePrItemStub = defineComponent({
  props: { item: { type: Object, required: true } },
  emits: ['linked-pull-request-count-click', 'sub-issues-open'],
  setup(props, { emit }) {
    return () =>
      h('article', { class: 'issue-pr-item-stub', 'data-id': String(props.item.id) }, [
        h('span', { class: 'issue-pr-title' }, String(props.item.title ?? '')),
        h(
          'button',
          {
            type: 'button',
            class: 'linked-pr-trigger',
            onClick: (event: MouseEvent) => {
              event.stopPropagation();
              emit('linked-pull-request-count-click', {
                summary: { count: 1 },
                issue: { owner: 'octo', repo: 'app', number: Number(props.item.number ?? 1) },
              });
            },
          },
          'Linked PR'
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'sub-issues-trigger',
            onClick: (event: MouseEvent) => {
              event.stopPropagation();
              emit('sub-issues-open', {
                owner: 'octo',
                repo: 'app',
                number: Number(props.item.number ?? 1),
              });
            },
          },
          'Sub-issues'
        ),
      ]);
  },
});

const GenericSearchItemStub = defineComponent({
  props: {
    item: { type: Object, required: true },
    endpoint: { type: String, required: true },
  },
  setup(props) {
    return () =>
      h(
        'article',
        {
          class: 'generic-search-item-stub',
          'data-endpoint': props.endpoint,
          'data-id': String(props.item.id),
        },
        String(props.item.title ?? props.item.full_name ?? '')
      );
  },
});

const RepoItemStub = defineComponent({
  props: { repo: { type: Object, required: true } },
  setup(props) {
    return () =>
      h(
        'article',
        { class: 'repo-item-stub', 'data-id': String(props.repo.id) },
        String(props.repo.name)
      );
  },
});

const PageErrorState = await compileVue('app/components/ui/PageErrorState.vue', {
  '@lucide/vue': iconProxy,
  'vue-i18n': { useI18n: () => ({ t: (key: string) => key }) },
});

const DashboardHomeList = await compileVue('app/components/dashboard/DashboardHomeList.vue', {
  '~/components/dashboard/DashboardLoadingList.vue': { default: DashboardLoadingListStub },
  '~/components/dashboard/DashboardPagination.vue': { default: DashboardPaginationStub },
  '~/components/dashboard/filters/FilterPills.vue': { default: FilterPillsStub },
  '~/components/dashboard/NotificationSubjectEnrichmentNotice.vue': {
    default: NotificationEnrichmentNoticeStub,
  },
  '~/components/dashboard/NotificationTodoSwipeGuideCard.vue': {
    default: NotificationSwipeGuideCardStub,
  },
  '~/components/dashboard/NotificationTodoSwipeRow.vue': { default: NotificationSwipeRowStub },
  '~/components/dashboard/NotificationItem.vue': { default: NotificationItemStub },
  '~/components/dashboard/IssuePrNotificationItem.vue': { default: IssuePrItemStub },
  '~/components/dashboard/GenericSearchItem.vue': { default: GenericSearchItemStub },
  '~/components/dashboard/RepoItem.vue': { default: RepoItemStub },
  '~/components/ui/PageErrorState.vue': { default: PageErrorState },
  '~/components/ui/ScrollArea.vue': { default: ScrollArea },
  '~/composables/useDashboardFilters': dashboardFilters,
  '~/utils/getNotificationSubjectEnrichmentPresentation': {
    getNotificationSubjectEnrichmentPresentation,
  },
  '~/utils/shouldReplaceNotificationTodoControl': { shouldReplaceNotificationTodoControl },
});

const detailOverlayChromeStub = {
  DETAIL_SHEET_LAYER_ID: 'gitpulse-detail-sheet-layer',
  provideDetailOverlayChrome: () => ({
    keyboardInsetPx: shallowRef(0),
    keyboardVisibleHeightPx: shallowRef(null),
    openSheet: shallowRef(null),
  }),
};

const DetailOverlayHost = await compileVue(
  'app/components/dashboard/detail/DetailOverlayHost.vue',
  {
    '~/composables/useCommentModeration': commentModerationComposable,
    '@lucide/vue': iconProxy,
    'vue-i18n': { useI18n: () => ({ t: (key: string) => key }) },
    '~/components/dashboard/detail/DetailBottomBar.vue': { default: empty },
    '~/components/dashboard/overlay/DashboardOverlayFrame.vue': {
      default: DashboardOverlayFrameStub,
    },
    '~/components/ui/PageErrorState.vue': { default: PageErrorState },
    '~/components/ui/ScrollArea.vue': { default: ScrollArea },
    '~/composables/useComposerBleedPosition': { COMPOSER_BLEED_LAYER_ID: 'test-bleed' },
    '~/composables/useDetailOverlayChrome': detailOverlayChromeStub,
  }
);

const makeNotification = (
  id: string,
  overrides: Partial<DashboardNotification> = {}
): DashboardNotification => ({
  id,
  unread: true,
  reason: 'mention',
  updated_at: '2026-06-01T10:00:00Z',
  repository: {
    id: 1,
    full_name: 'octo/app',
    name: 'app',
    owner: { login: 'octo', avatar_url: '' },
    html_url: 'https://github.com/octo/app',
    url: 'https://api.github.com/repos/octo/app',
  },
  subject: {
    title: `Notification ${id}`,
    type: 'Issue',
    url: `https://api.github.com/repos/octo/app/issues/${id}`,
    stateStatus: 'loaded',
  },
  ...overrides,
});

const makeTodo = (
  id: string,
  addedAt: string,
  updatedAt: string,
  overrides: Partial<DashboardNotification> = {}
): NotificationTodoItem => ({
  id,
  addedAt,
  notification: makeNotification(id, {
    unread: false,
    updated_at: updatedAt,
    ...overrides,
  }),
});

const makeEntity = (id: number, title: string, isPull = false): DashboardListEntity => ({
  id,
  title,
  number: id,
  repository_url: 'https://api.github.com/repos/octo/app',
  updated_at: '2026-06-02T12:00:00Z',
  labels: [],
  state: 'open',
  ...(isPull ? { pull_request: { url: `https://api.github.com/repos/octo/app/pulls/${id}` } } : {}),
});

const defaultPagination = (
  overrides: Partial<DashboardPaginationMeta> = {}
): DashboardPaginationMeta => ({
  page: 1,
  perPage: 20,
  hasPrev: false,
  hasNext: false,
  totalCount: null,
  totalPages: 1,
  ...overrides,
});

const settle = async () => {
  await Bun.sleep(0);
  await nextTick();
  await nextTick();
};

const createListHostDom = (options?: {
  finePointer?: boolean;
  swipeSeen?: boolean;
  settingsLoaded?: boolean;
  updateOnboarding?: (patch: Record<string, unknown>) => Promise<void>;
  detailPanes?: Partial<
    Record<'issue' | 'pullRequest' | 'discussion' | 'release' | 'repository', Component>
  >;
}) => {
  const finePointer = shallowRef(options?.finePointer ?? true);
  const settingsLoaded = shallowRef(options?.settingsLoaded ?? true);
  const settings = shallowRef({
    onboarding: {
      notificationTodoSwipeSeen: options?.swipeSeen ?? true,
    },
  });
  const updateOnboarding = options?.updateOnboarding ?? (async () => {});
  const guideCardVisible = shallowRef(false);
  const guidingRowId = shallowRef<string | null>(null);

  const dom = createVueDom({
    useI18n: () => ({ t: (key: string) => key }),
    useUserSettings: () => ({
      settings,
      loaded: settingsLoaded,
      updateOnboarding,
    }),
    useFinePointer: () => finePointer,
    useNotificationTodoSwipeGuide: (guideOptions: {
      narrowTouchList: { value: boolean };
      onNotificationsTab: { value: boolean };
      loaded: { value: boolean };
      targetReady: { value: boolean };
      addableRowId: { value: string | null };
      seen: { value: boolean | null };
      updateOnboarding: (patch: { notificationTodoSwipeSeen: boolean }) => Promise<unknown>;
    }) => {
      const decision = resolveNotificationTodoSwipeGuide({
        narrowTouchList: guideOptions.narrowTouchList.value,
        onNotificationsTab: guideOptions.onNotificationsTab.value,
        loaded: guideOptions.loaded.value,
        targetReady: guideOptions.targetReady.value,
        firstRun: guideOptions.seen.value === false,
        spent: false,
        hasAddableRow: guideOptions.addableRowId.value !== null,
        reducedMotion: false,
      });
      if (decision.consume) {
        void guideOptions.updateOnboarding({ notificationTodoSwipeSeen: true });
        guideCardVisible.value = true;
      }
      if (decision.play) {
        guidingRowId.value = guideOptions.addableRowId.value;
      }
      return {
        guidingRowId,
        guideCardVisible,
        dismissGuideCard: () => {
          guideCardVisible.value = false;
        },
        cancel: () => {
          guidingRowId.value = null;
        },
      };
    },
    resolveDashboardListContentState,
    createDashboardDetailPaneLoaders: () => ({
      loadIssueDetail: async () =>
        options?.detailPanes?.issue ??
        defineComponent({
          props: { issue: { type: Object, required: true } },
          emits: ['switch-pull-request', 'switch-issue'],
          setup(props, { emit }) {
            return () =>
              h('div', { class: 'issue-detail-pane-stub' }, [
                h('h1', String(props.issue.title)),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'switch-to-pr-btn',
                    onClick: () => emit('switch-pull-request', 'octo', 'app', 99, true),
                  },
                  'Switch to PR'
                ),
              ]);
          },
        }),
      loadPrDetail: async () =>
        options?.detailPanes?.pullRequest ??
        defineComponent({
          props: { pullRequest: { type: Object, required: true } },
          emits: ['open-review', 'close-review', 'switch-issue'],
          setup(props, { emit }) {
            return () =>
              h('div', { class: 'pr-detail-pane-stub' }, [
                h('h1', String(props.pullRequest.title)),
                h(
                  'button',
                  { type: 'button', class: 'open-review-btn', onClick: () => emit('open-review') },
                  'Review'
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'close-review-btn',
                    onClick: () => emit('close-review'),
                  },
                  'Close review'
                ),
              ]);
          },
        }),
      loadDiscussionDetail: async () =>
        options?.detailPanes?.discussion ??
        defineComponent({
          props: { discussion: { type: Object, required: true } },
          emits: ['switch-discussion'],
          setup(props, { emit }) {
            return () =>
              h('div', { class: 'discussion-detail-pane-stub' }, [
                h('h1', String(props.discussion.title)),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'switch-discussion-btn',
                    onClick: () => emit('switch-discussion', 'octo', 'app', 77),
                  },
                  'Next discussion'
                ),
              ]);
          },
        }),
      loadReleaseDetail: async () => options?.detailPanes?.release ?? empty,
      loadRepoDetail: async () =>
        options?.detailPanes?.repository ??
        defineComponent({
          props: { repository: { type: Object, required: true } },
          emits: ['open-issue', 'open-pull-request'],
          setup(props, { emit }) {
            return () =>
              h('div', { class: 'repo-detail-pane-stub' }, [
                h('h1', String(props.repository.name)),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'repo-open-issue-btn',
                    onClick: () => emit('open-issue', makeEntity(51, 'Repo Issue')),
                  },
                  'Open Repo Issue'
                ),
              ]);
          },
        }),
    }),
    useNavigationHistory: () => ({ shouldShowHomeButton: shallowRef(false) }),
    useDetailSidebarState: () => ({
      isDetailSidebarHidden: shallowRef(false),
      syncDetailSidebarPane: () => {},
      toggleDetailSidebar: () => {},
      closeDetailSidebar: () => {},
    }),
    useDetailSidebarViewport: () => ({ isDetailSidebarSheetViewport: shallowRef(false) }),
    resolveDetailSidebarSheetOpen: () => false,
  });

  return { dom, finePointer, guideCardVisible, guidingRowId };
};

describe('DashboardHomeList and narrowed DetailOverlayHost integration', () => {
  test('renders all six tab views, filters Notifications locally, filters/sorts Notification Todos locally, and handles keyboard, error, and pagination states', async () => {
    const { dom } = createListHostDom({ finePointer: true });
    const events: Array<{ type: string; payload?: unknown }> = [];

    const todoItems: NotificationTodoItem[] = [
      makeTodo('10', '2026-06-01T08:00:00Z', '2026-06-03T12:00:00Z', {
        repository: {
          id: 1,
          full_name: 'octo/app',
          name: 'app',
          owner: { login: 'octo', avatar_url: '' },
          html_url: 'https://github.com/octo/app',
          url: 'https://api.github.com/repos/octo/app',
        },
        subject: {
          title: 'Todo older-added newer-updated',
          type: 'Issue',
          url: '',
          stateStatus: 'loaded',
        },
      }),
      makeTodo('11', '2026-06-02T09:00:00Z', '2026-06-02T09:00:00Z', {
        repository: {
          id: 1,
          full_name: 'octo/app',
          name: 'app',
          owner: { login: 'octo', avatar_url: '' },
          html_url: 'https://github.com/octo/app',
          url: 'https://api.github.com/repos/octo/app',
        },
        subject: {
          title: 'Todo newer-added older-updated',
          type: 'PullRequest',
          url: '',
          stateStatus: 'loaded',
        },
      }),
      makeTodo('12', '2026-06-04T09:00:00Z', '2026-06-04T09:00:00Z', {
        repository: {
          id: 2,
          full_name: 'other/lib',
          name: 'lib',
          owner: { login: 'other', avatar_url: '' },
          html_url: 'https://github.com/other/lib',
          url: 'https://api.github.com/repos/other/lib',
        },
        subject: { title: 'Todo other repo', type: 'Issue', url: '', stateStatus: 'loaded' },
      }),
    ];

    const notifications: DashboardNotification[] = [
      makeNotification('1', {
        unread: true,
        subject: { title: 'Unread Issue', type: 'Issue', url: '', stateStatus: 'loaded' },
      }),
      makeNotification('2', {
        unread: false,
        subject: { title: 'Read PR', type: 'PullRequest', url: '', stateStatus: 'loaded' },
      }),
      makeNotification('3', {
        unread: true,
        repository: {
          id: 2,
          full_name: 'other/lib',
          name: 'lib',
          owner: { login: 'other', avatar_url: '' },
          html_url: 'https://github.com/other/lib',
          url: 'https://api.github.com/repos/other/lib',
        },
        subject: { title: 'Unread Other Repo', type: 'Issue', url: '', stateStatus: 'loaded' },
      }),
    ];

    const customIssuesTab: CustomTab = {
      id: 'custom-bugs',
      groupId: 'custom-1',
      name: 'Open Bugs',
      source: 'github-search',
      query: { endpoint: 'issues', text: 'label:bug', type: 'issues', perPage: 20 },
    };

    const customReposTab: CustomTab = {
      id: 'custom-repos',
      groupId: 'custom-1',
      name: 'TypeScript Repos',
      source: 'github-search',
      query: { endpoint: 'repositories', text: 'language:ts', type: 'issues', perPage: 20 },
    };

    const state = reactive<{
      showTitleRow: boolean;
      showCustomSubtitle: boolean;
      showFilterPills: boolean;
      title: string;
      subtitle: string;
      activeFilterSource: DashboardTab;
      visibleFilters: dashboardFilters.DashboardRouteFilters;
      hasActiveFilters: boolean;
      currentTab: DashboardTab;
      selectedCustomTab: CustomTab | null;
      notifications: DashboardNotification[];
      notificationTodos: NotificationTodoItem[];
      issues: DashboardListEntity[];
      pulls: DashboardListEntity[];
      repos: DashboardRepo[];
      notificationFilterState: dashboardFilters.DashboardFilterSourceState;
      todoFilterState: dashboardFilters.DashboardFilterSourceState;
      loading: boolean;
      error: string | null;
      pagination: DashboardPaginationMeta;
      notificationUsesBatchedFetch: boolean;
      notificationSubjectEnrichmentFailed: boolean;
      notificationSubjectEnrichmentRetrying: boolean;
      isNarrowViewport: boolean;
      comfortablePaginationHitTargets: boolean;
    }>({
      showTitleRow: true,
      showCustomSubtitle: true,
      showFilterPills: true,
      title: 'Todo',
      subtitle: '',
      activeFilterSource: 'todos',
      visibleFilters: { labels: [] },
      hasActiveFilters: false,
      currentTab: 'todos',
      selectedCustomTab: null,
      notifications,
      notificationTodos: todoItems,
      issues: [makeEntity(101, 'First Issue')],
      pulls: [makeEntity(202, 'First PR', true)],
      repos: [{ id: 303, name: 'gitpulse', owner: { login: 'pynickle' } }],
      notificationFilterState: dashboardFilters.createDashboardFilterSourceState('notifications', {
        labels: [],
      }),
      todoFilterState: dashboardFilters.createDashboardFilterSourceState('todos', {
        labels: [],
        repo: 'octo/app',
        sort: 'added',
        order: 'desc',
      }),
      loading: false,
      error: null,
      pagination: defaultPagination({ page: 1, hasNext: true, totalPages: 3 }),
      notificationUsesBatchedFetch: false,
      notificationSubjectEnrichmentFailed: false,
      notificationSubjectEnrichmentRetrying: false,
      isNarrowViewport: false,
      comfortablePaginationHitTargets: false,
    });

    try {
      const view = dom.mount(
        defineComponent({
          setup: () => () =>
            h(DashboardHomeList, {
              ...state,
              markNotificationAsRead: async () => true,
              isNotificationTodo: (n: DashboardNotification) => String(n.id) === '10',
              toggleNotificationTodo: async (): Promise<NotificationTodoToggleResult> => 'added',
              onUpdateFilters: (patch: unknown) =>
                events.push({ type: 'update-filters', payload: patch }),
              onRetry: () => events.push({ type: 'retry' }),
              onRetryEnrichment: () => events.push({ type: 'retry-enrichment' }),
              onPageChange: (page: number) => events.push({ type: 'page-change', payload: page }),
              onOpenTodo: (n: DashboardNotification) =>
                events.push({ type: 'open-todo', payload: n.id }),
              onOpenNotification: (n: DashboardNotification) =>
                events.push({ type: 'open-notification', payload: n.id }),
              onOpenSearchResult: (item: DashboardListEntity) =>
                events.push({ type: 'open-search-result', payload: item.id }),
              onOpenIssue: (item: DashboardListEntity) =>
                events.push({ type: 'open-issue', payload: item.id }),
              onOpenPullRequest: (item: DashboardListEntity) =>
                events.push({ type: 'open-pull-request', payload: item.id }),
              onRemoveTodo: (id: string) => events.push({ type: 'remove-todo', payload: id }),
              onLinkedPullRequestCountClick: (payload: unknown) =>
                events.push({ type: 'linked-pr', payload }),
              onSubIssuesOpen: (payload: unknown) => events.push({ type: 'sub-issues', payload }),
            }),
        })
      );
      await settle();

      // 1. Todos tab: filtered to octo/app and sorted by added desc (11 before 10).
      const todoRows = () =>
        [...view.root.querySelectorAll('.notification-item-stub')].map((el) =>
          el.getAttribute('data-id')
        );
      expect(todoRows()).toEqual(['11', '10']);

      // Re-sort Todos by updated desc -> 10 (Jun 3) before 11 (Jun 2).
      state.todoFilterState = dashboardFilters.createDashboardFilterSourceState('todos', {
        labels: [],
        repo: 'octo/app',
        sort: 'updated',
        order: 'desc',
      });
      await settle();
      expect(todoRows()).toEqual(['10', '11']);

      // Sort ascending by updated -> 11 before 10.
      state.todoFilterState = dashboardFilters.createDashboardFilterSourceState('todos', {
        labels: [],
        repo: 'octo/app',
        sort: 'updated',
        order: 'asc',
      });
      await settle();
      expect(todoRows()).toEqual(['11', '10']);

      // Keyboard Enter on row opens todo; Enter on inner button does not double-open.
      const firstTodoRow = view.root.querySelector<HTMLElement>('.dashboard-list-row')!;
      const innerTodoBtn = firstTodoRow.querySelector<HTMLButtonElement>('.todo-action-btn')!;
      innerTodoBtn.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      );
      expect(events.filter((e) => e.type === 'open-todo')).toHaveLength(0);
      firstTodoRow.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      );
      expect(events.at(-1)).toEqual({ type: 'open-todo', payload: '11' });

      innerTodoBtn.click();
      expect(events.at(-1)).toEqual({ type: 'remove-todo', payload: '11' });

      // Filter pills and pagination emit cleanly.
      view.root.querySelector<HTMLButtonElement>('.filter-pill-unread-btn')!.click();
      expect(events.at(-1)).toEqual({ type: 'update-filters', payload: { state: 'unread' } });
      view.root.querySelector<HTMLButtonElement>('.pagination-next-btn')!.click();
      expect(events.at(-1)).toEqual({ type: 'page-change', payload: 2 });

      // 2. Notifications tab with local filtering (state: unread filters out read notification 2).
      state.currentTab = 'notifications';
      state.activeFilterSource = 'notifications';
      state.title = 'Notifications';
      state.notificationUsesBatchedFetch = true;
      state.notificationSubjectEnrichmentFailed = true;
      state.notificationFilterState = dashboardFilters.createDashboardFilterSourceState(
        'notifications',
        {
          labels: [],
          state: 'unread',
        }
      );
      await settle();

      expect(todoRows()).toEqual(['1', '3']);
      expect(
        view.root.querySelector('.pagination-stub')?.getAttribute('data-current-page-only')
      ).toBe('true');
      view.root.querySelector<HTMLButtonElement>('.enrichment-retry-btn')!.click();
      expect(events.at(-1)).toEqual({ type: 'retry-enrichment' });
      view.root.querySelector<HTMLElement>('.dashboard-list-row')!.click();
      expect(events.at(-1)).toEqual({ type: 'open-notification', payload: '1' });

      // Empty filtered notifications state when only read notifications remain under unread filter.
      state.hasActiveFilters = true;
      state.notifications = [notifications[1]];
      await settle();
      expect(view.root.querySelector('.dashboard-empty-state')?.textContent?.trim()).toBe(
        'dashboard.notifications.emptyFiltered'
      );

      // 3. Custom Tab (issues endpoint -> IssuePrItemStub; repositories endpoint -> GenericSearchItemStub).
      state.hasActiveFilters = false;
      state.notificationSubjectEnrichmentFailed = false;
      state.currentTab = 'issues';
      state.selectedCustomTab = customIssuesTab;
      state.title = customIssuesTab.name;
      state.subtitle = 'label:bug';
      state.showFilterPills = false;
      await settle();

      expect(view.root.querySelector('.dashboard-tab-subtitle')?.textContent).toContain(
        'label:bug'
      );
      expect(view.root.querySelector('.filter-pills-stub')).toBeNull();
      expect(view.root.querySelector('.issue-pr-item-stub')?.getAttribute('data-id')).toBe('101');
      view.root.querySelector<HTMLElement>('.dashboard-list-row')!.click();
      expect(events.at(-1)).toEqual({ type: 'open-search-result', payload: 101 });

      state.selectedCustomTab = customReposTab;
      await settle();
      const genericItem = view.root.querySelector('.generic-search-item-stub');
      expect(genericItem?.getAttribute('data-endpoint')).toBe('repositories');

      // 4. Built-in Issues tab.
      state.selectedCustomTab = null;
      state.currentTab = 'issues';
      state.title = 'Issues';
      state.showFilterPills = true;
      await settle();
      view.root.querySelector<HTMLElement>('.dashboard-list-row')!.click();
      expect(events.at(-1)).toEqual({ type: 'open-issue', payload: 101 });
      view.root.querySelector<HTMLButtonElement>('.linked-pr-trigger')!.click();
      expect(events.at(-1)?.type).toBe('linked-pr');
      view.root.querySelector<HTMLButtonElement>('.sub-issues-trigger')!.click();
      expect(events.at(-1)?.type).toBe('sub-issues');

      // 5. Pulls tab.
      state.currentTab = 'pulls';
      state.title = 'Pull Requests';
      await settle();
      expect(view.root.querySelector('.issue-pr-item-stub')?.getAttribute('data-id')).toBe('202');
      view.root.querySelector<HTMLElement>('.dashboard-list-row')!.click();
      expect(events.at(-1)).toEqual({ type: 'open-pull-request', payload: 202 });

      // 6. Repos tab.
      state.currentTab = 'repos';
      state.title = 'Repositories';
      await settle();
      expect(view.root.querySelector('.repo-item-stub')?.textContent).toBe('gitpulse');

      // Loading and Error states.
      state.loading = true;
      await settle();
      expect(view.root.querySelector('.loading-list-stub')?.getAttribute('data-loading-tab')).toBe(
        'repos'
      );
      expect(view.root.querySelector('.dashboard-list-scroll--loading')).not.toBeNull();

      state.loading = false;
      state.error = 'GitHub API unavailable';
      await settle();
      expect(view.root.querySelector('.dashboard-pagination-footer')).toBeNull();
      expect(view.root.querySelector('.page-error-state__description')?.textContent).toBe(
        'GitHub API unavailable'
      );
      view.root.querySelector<HTMLButtonElement>('.page-error-state__retry')!.click();
      expect(events.at(-1)).toEqual({ type: 'retry' });
    } finally {
      await dom.cleanup();
    }
  });

  test('narrow touch notifications viewport replaces todo button and shows dismissible swipe guide once', async () => {
    const onboardingPatches: Array<Record<string, unknown>> = [];
    const { dom } = createListHostDom({
      finePointer: false,
      swipeSeen: false,
      updateOnboarding: async (patch) => {
        onboardingPatches.push(patch);
      },
    });

    const notifications = [
      makeNotification('10', {
        subject: { title: 'Already Todo', type: 'Issue', url: '', stateStatus: 'loaded' },
      }),
      makeNotification('20', {
        subject: { title: 'Addable Notification', type: 'Issue', url: '', stateStatus: 'loaded' },
      }),
    ];

    try {
      const view = dom.mount(
        defineComponent({
          setup: () => () =>
            h(DashboardHomeList, {
              showTitleRow: false,
              showCustomSubtitle: false,
              showFilterPills: false,
              title: 'Notifications',
              activeFilterSource: 'notifications',
              visibleFilters: { labels: [] },
              hasActiveFilters: false,
              currentTab: 'notifications',
              selectedCustomTab: null,
              notifications,
              notificationTodos: [],
              issues: [],
              pulls: [],
              repos: [],
              notificationFilterState: dashboardFilters.createDashboardFilterSourceState(
                'notifications',
                {
                  labels: [],
                }
              ),
              todoFilterState: dashboardFilters.createDashboardFilterSourceState('todos', {
                labels: [],
              }),
              loading: false,
              error: null,
              pagination: defaultPagination(),
              notificationUsesBatchedFetch: false,
              notificationSubjectEnrichmentFailed: false,
              notificationSubjectEnrichmentRetrying: false,
              isNarrowViewport: true,
              comfortablePaginationHitTargets: true,
              markNotificationAsRead: async () => true,
              isNotificationTodo: (n: DashboardNotification) => String(n.id) === '10',
              toggleNotificationTodo: async () => 'added',
            }),
        })
      );
      await settle();

      expect(onboardingPatches).toEqual([{ notificationTodoSwipeSeen: true }]);
      expect(view.root.querySelector('.swipe-guide-card-stub')).not.toBeNull();
      const swipeRows = [...view.root.querySelectorAll('.swipe-row-stub')];
      expect(swipeRows[0]?.getAttribute('data-guiding')).toBe('false');
      expect(swipeRows[1]?.getAttribute('data-guiding')).toBe('true');
      expect(swipeRows[1]?.getAttribute('data-enabled')).toBe('true');
      expect(
        view.root.querySelector('.notification-item-stub')?.getAttribute('data-hide-todo-control')
      ).toBe('true');

      view.root.querySelector<HTMLButtonElement>('.swipe-guide-dismiss-btn')!.click();
      await nextTick();
      expect(view.root.querySelector('.swipe-guide-card-stub')).toBeNull();
    } finally {
      await dom.cleanup();
    }
  });

  test('coordinates DashboardHomeList row opens with DetailOverlayHost transitions, switches, retry, and close via narrowed controller contract', async () => {
    const { dom } = createListHostDom();
    const actionLog: string[] = [];

    const closeAllPanes = () => {
      overlayModel.panes.issue.visible.value = false;
      overlayModel.panes.pullRequest.visible.value = false;
      overlayModel.panes.discussion.visible.value = false;
      overlayModel.panes.release.visible.value = false;
      overlayModel.panes.repository.visible.value = false;
    };

    const overlayModel = createDetailOverlayHostModel({
      back: () => {
        actionLog.push('back');
        closeAllPanes();
      },
      home: () => {
        actionLog.push('home');
        closeAllPanes();
      },
      retry: () => {
        actionLog.push('retry');
        overlayModel.panes.issue.error.value = '';
        overlayModel.panes.issue.data.value = {
          id: 101,
          number: 101,
          title: 'Recovered Issue',
          state: 'open',
        } as IssueDetailPayload;
      },
      switchPullRequest: (owner, repo, pullNumber, openReview) => {
        actionLog.push(`switch-pr:${owner}/${repo}#${pullNumber}:${Boolean(openReview)}`);
        closeAllPanes();
        overlayModel.panes.pullRequest.visible.value = true;
        overlayModel.panes.pullRequest.key.value = `pr-${owner}-${repo}-${pullNumber}`;
        overlayModel.panes.pullRequest.data.value = {
          id: pullNumber,
          number: pullNumber,
          title: `PR #${pullNumber}`,
          state: 'open',
        } as PullRequestDetailViewModel;
      },
      switchDiscussion: (owner, repo, discussionNumber) => {
        actionLog.push(`switch-discussion:${owner}/${repo}#${discussionNumber}`);
      },
      openIssue: (item) => {
        actionLog.push(`open-issue:${String(item.number)}`);
      },
      openPullRequestReview: () => {
        actionLog.push('open-review');
      },
      closePullRequestReview: () => {
        actionLog.push('close-review');
      },
    });

    const openIssueFromList = (item: DashboardListEntity) => {
      closeAllPanes();
      overlayModel.panes.issue.visible.value = true;
      overlayModel.panes.issue.key.value = `issue-octo-app-${item.number}`;
      overlayModel.panes.issue.loading.value = false;
      overlayModel.panes.issue.data.value = {
        id: Number(item.id),
        number: item.number,
        title: item.title,
        state: 'open',
      } as IssueDetailPayload;
    };

    try {
      const view = dom.mount(
        defineComponent({
          setup: () => () =>
            h('div', { class: 'dashboard-shell-test' }, [
              h(DashboardHomeList, {
                showTitleRow: true,
                showCustomSubtitle: false,
                showFilterPills: false,
                title: 'Issues',
                activeFilterSource: 'issues',
                visibleFilters: { labels: [] },
                hasActiveFilters: false,
                currentTab: 'issues',
                selectedCustomTab: null,
                notifications: [],
                notificationTodos: [],
                issues: [makeEntity(101, 'Fix overlay host contract')],
                pulls: [],
                repos: [],
                notificationFilterState: dashboardFilters.createDashboardFilterSourceState(
                  'notifications',
                  {
                    labels: [],
                  }
                ),
                todoFilterState: dashboardFilters.createDashboardFilterSourceState('todos', {
                  labels: [],
                }),
                loading: false,
                error: null,
                pagination: defaultPagination(),
                notificationUsesBatchedFetch: false,
                notificationSubjectEnrichmentFailed: false,
                notificationSubjectEnrichmentRetrying: false,
                isNarrowViewport: false,
                comfortablePaginationHitTargets: false,
                markNotificationAsRead: async () => true,
                isNotificationTodo: () => false,
                toggleNotificationTodo: async () => 'added',
                onOpenIssue: openIssueFromList,
              }),
              h(DetailOverlayHost, { model: overlayModel }),
            ]),
        })
      );
      await settle();

      // Overlay starts closed.
      expect(view.root.querySelector('.overlay-frame-stub')).toBeNull();

      // Clicking an issue row opens the Issue pane in DetailOverlayHost.
      view.root.querySelector<HTMLElement>('.dashboard-list-row')!.click();
      await settle();
      expect(view.root.querySelector('.issue-detail-pane-stub h1')?.textContent).toBe(
        'Fix overlay host contract'
      );

      // Switching from Issue -> PR delegates through model.actions.switchPullRequest.
      view.root.querySelector<HTMLButtonElement>('.switch-to-pr-btn')!.click();
      await settle();
      expect(view.root.querySelector('.pr-detail-pane-stub h1')?.textContent).toBe('PR #99');
      expect(actionLog).toContain('switch-pr:octo/app#99:true');

      // PR review open/close delegates through model.actions.
      view.root.querySelector<HTMLButtonElement>('.open-review-btn')!.click();
      view.root.querySelector<HTMLButtonElement>('.close-review-btn')!.click();
      expect(actionLog).toContain('open-review');
      expect(actionLog).toContain('close-review');

      // Discussion & Repository pane actions delegate through model.actions.
      closeAllPanes();
      overlayModel.panes.discussion.visible.value = true;
      overlayModel.panes.discussion.key.value = 'discussion-octo-app-5';
      overlayModel.panes.discussion.data.value = {
        id: 5,
        number: 5,
        title: 'RFC #5',
        isAnswered: false,
      } as DiscussionDetailPayload;
      await settle();
      view.root.querySelector<HTMLButtonElement>('.switch-discussion-btn')!.click();
      expect(actionLog).toContain('switch-discussion:octo/app#77');

      closeAllPanes();
      overlayModel.panes.repository.visible.value = true;
      overlayModel.panes.repository.key.value = 'repo-octo-app';
      overlayModel.panes.repository.data.value = {
        id: 7,
        name: 'app',
        owner: { login: 'octo' },
      };
      await settle();
      view.root.querySelector<HTMLButtonElement>('.repo-open-issue-btn')!.click();
      expect(actionLog).toContain('open-issue:51');

      // Error retry delegates through model.actions.retry and recovers to Issue pane.
      closeAllPanes();
      overlayModel.panes.issue.visible.value = true;
      overlayModel.panes.issue.key.value = 'issue-octo-app-101';
      overlayModel.panes.issue.data.value = null;
      overlayModel.panes.issue.error.value = 'Issue request timed out';
      await settle();
      view.root.querySelector<HTMLButtonElement>('.page-error-state__retry')!.click();
      await settle();
      expect(actionLog).toContain('retry');
      expect(view.root.querySelector('.issue-detail-pane-stub h1')?.textContent).toBe(
        'Recovered Issue'
      );

      // Back closes the overlay cleanly while DashboardHomeList remains mounted.
      view.root.querySelector<HTMLButtonElement>('.overlay-back-btn')!.click();
      await new Promise<void>((resolve) =>
        dom.window.requestAnimationFrame(() => {
          dom.window.requestAnimationFrame(() => resolve());
        })
      );
      await settle();
      expect(actionLog).toContain('back');
      expect(view.root.querySelector('.overlay-frame-stub')).toBeNull();
      expect(view.root.querySelector('.issue-pr-item-stub')).not.toBeNull();
    } finally {
      await dom.cleanup();
    }
  });
});

describe('useDashboardHomeController navigation, loading, fetch-key, and view-model assembly', () => {
  test('drives route-based tab/page loads, filter fetch keys, and Tab Sidebar / Activity Bar view models', async () => {
    const route = reactive<{ path: string; query: Record<string, unknown> }>({
      path: '/dashboard',
      query: { tab: 'notifications', page: '1' },
    });
    const pushedRoutes: Array<{ path: string; query: Record<string, unknown> }> = [];
    const replacedRoutes: Array<{ path: string; query: Record<string, unknown> }> = [];
    const fetchCalls: Array<{ kind: string; args: unknown[] }> = [];
    const badgeCounts = reactive<Record<string, number>>({});
    const activeTabId = ref('notifications');
    const customTabList = ref<CustomTab[]>([
      {
        id: 'custom-assigned',
        groupId: 'orphaned-group',
        name: 'Assigned to me',
        source: 'github-search',
        query: { endpoint: 'issues', text: 'assignee:@me', type: 'issues', perPage: 20 },
      },
    ]);
    const notifications = ref<DashboardNotification[]>([
      makeNotification('1', { unread: true }),
      makeNotification('2', { unread: false }),
    ]);
    const notificationTodos = ref<NotificationTodoItem[]>([
      makeTodo('10', '2026-06-01T10:00:00Z', '2026-06-01T10:00:00Z'),
    ]);
    const pagination = ref<Record<DashboardTab, DashboardPaginationMeta>>({
      todos: defaultPagination(),
      notifications: defaultPagination(),
      issues: defaultPagination(),
      pulls: defaultPagination(),
      repos: defaultPagination(),
    });
    const stats = ref({ issues: 4, prs: 2, repos: 8 });
    const sessionReady = ref(true);
    const loggedIn = ref(true);
    const user = ref<{ login: string } | null>({ login: 'octocat' });
    const isChildRoute = ref(false);
    const isFileBrowsing = ref(false);

    const globals = {
      useI18n: () => ({ t: (key: string) => key }),
      useLocalePath: () => (path: string) => path,
      useRoute: () => route,
      useRouter: () => ({
        push: async (target: { path: string; query: Record<string, unknown> }) => {
          pushedRoutes.push(target);
          route.query = Object.fromEntries(
            Object.entries(target.query).map(([key, value]) => [key, String(value)])
          );
        },
        replace: async (target: { path: string; query: Record<string, unknown> }) => {
          replacedRoutes.push(target);
          route.query = Object.fromEntries(
            Object.entries(target.query).map(([key, value]) => [key, String(value)])
          );
        },
      }),
      useUserSession: () => ({ loggedIn, ready: sessionReady, user }),
      useGithubData: () => ({
        loading: ref(false),
        error: ref<string | null>(null),
        notificationSubjectEnrichmentError: ref(false),
        notificationSubjectEnrichmentRefreshing: ref(false),
        notifications,
        issues: ref<DashboardListEntity[]>([]),
        pulls: ref<DashboardListEntity[]>([]),
        repos: ref<DashboardRepo[]>([]),
        pagination,
        stats,
        fetchNotifications: async (page: number, options?: unknown) => {
          fetchCalls.push({ kind: 'notifications', args: [page, options] });
        },
        fetchIssues: async (page: number, options?: unknown) => {
          fetchCalls.push({ kind: 'issues', args: [page, options] });
        },
        fetchPulls: async (page: number, options?: unknown) => {
          fetchCalls.push({ kind: 'pulls', args: [page, options] });
        },
        fetchRepos: async (page: number) => {
          fetchCalls.push({ kind: 'repos', args: [page] });
        },
        fetchCustomTab: async (query: unknown, page: number) => {
          fetchCalls.push({ kind: 'custom', args: [query, page] });
        },
        retryNotificationSubjectEnrichment: async () => {
          fetchCalls.push({ kind: 'retry-enrichment', args: [] });
        },
        markNotificationAsRead: async () => true,
      }),
      useNotificationTodos: () => ({
        todos: notificationTodos,
        refreshing: ref(false),
        refreshError: ref(false),
        isNotificationTodo: () => false,
        removeNotificationTodo: async () => true,
        toggleNotificationTodo: async () => 'added' as const,
        refreshNotificationTodos: async () => {
          fetchCalls.push({ kind: 'todos', args: [] });
        },
      }),
      useDashboardFilters: () => ({
        filters: ref(dashboardFilters.parseDashboardRouteFilters(route.query)),
        updateFilters: async (patch: Partial<dashboardFilters.DashboardRouteFilters>) => {
          route.query = {
            ...dashboardFilters.clearDashboardRouteFilters(route.query),
            ...dashboardFilters.serializeDashboardRouteFilters({
              labels: [],
              ...patch,
            }),
          };
        },
        clearSourceFilters: async () => {
          route.query = dashboardFilters.clearDashboardRouteFilters(route.query);
        },
      }),
      useCustomTabs: () => ({
        customTabs: customTabList,
        getCustomTabById: (id: string) => customTabList.value.find((tab) => tab.id === id),
      }),
      useTabGroups: () => ({
        groups: ref([
          { id: 'builtin', name: 'Built-in', source: 'system' },
          { id: 'custom-default', name: 'Custom', source: 'custom' },
        ]),
        toggleGroupCollapsed: () => {},
      }),
      useTabMigration: () => ({
        tabs: ref([
          { id: 'todos', groupId: 'builtin', name: 'Todo', badgeCount: badgeCounts.todos },
          {
            id: 'notifications',
            groupId: 'builtin',
            name: 'Notifications',
            badgeCount: badgeCounts.notifications,
          },
          { id: 'issues', groupId: 'builtin', name: 'Issues', badgeCount: badgeCounts.issues },
          { id: 'pulls', groupId: 'builtin', name: 'Pull Requests', badgeCount: badgeCounts.pulls },
          { id: 'repos', groupId: 'builtin', name: 'Repositories', badgeCount: badgeCounts.repos },
        ]),
        activeTabId,
        toDashboardTab: (id: string) => id as DashboardTab,
        setActiveTabId: (id: string) => {
          activeTabId.value = id;
        },
        setCurrentTab: (tab: DashboardTab) => {
          activeTabId.value = tab;
        },
        selectTab: (tab: string) => tab as DashboardTab,
        setBadgeCount: (tab: DashboardTab, count: number) => {
          badgeCounts[tab] = count;
        },
      }),
      useDashboardTabs: dashboardTabs.useDashboardTabs,
      resolveCustomTabSubtitle: customTabSettingsOptions.resolveCustomTabSubtitle,
      buildDashboardTabSwitchQuery: dashboardNavEntry.buildDashboardTabSwitchQuery,
      getQueryParamValue: queryParamUtils.getQueryParamValue,
      withPendingPaginationPage,
      buildDashboardQuery: dashboardRouteState.buildDashboardQuery,
      isDashboardListTab: dashboardRouteState.isDashboardListTab,
      parseDashboardPage: dashboardRouteState.parseDashboardPage,
      parseDashboardTab: dashboardRouteState.parseDashboardTab,
    };

    const originals = new Map(
      Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
    );
    Object.assign(globalThis, globals);

    const scope = effectScope();
    try {
      const controller = scope.run(() =>
        useDashboardHomeController({
          isDashboardChildRoute: isChildRoute,
          showFileBrowsingView: isFileBrowsing,
        })
      )!;
      await settle();

      // Initial mount loads notifications page 1 and syncs badge counts.
      expect(fetchCalls.at(-1)?.kind).toBe('notifications');
      expect(badgeCounts).toEqual({
        todos: 1,
        notifications: 2,
        issues: 4,
        pulls: 2,
        repos: 8,
      });

      // Sidebar merges built-in + custom tabs (assigning orphaned custom tab to fallback custom group).
      const customSidebarEntry = controller.sidebarTabs.value.find(
        (tab) => tab.id === 'custom-assigned'
      );
      expect(customSidebarEntry?.groupId).toBe('custom-default');
      // Activity bar includes built-in tabs plus Release Timeline.
      expect(controller.activityGroups.value.map((group) => group.id)).toContain(
        'release-timeline'
      );

      // Switching to custom tab loads via fetchCustomTab and serializes custom tab fetch key.
      await controller.handleSidebarTabSelect('custom-assigned');
      await settle();
      expect(fetchCalls.at(-1)?.kind).toBe('custom');
      expect(controller.routeFilterFetchKey.value).toContain('custom-assigned');
      expect(controller.currentTabTitle.value).toBe('Assigned to me');

      // Switching to Release Timeline sets activeTabId without fetching list endpoints.
      const callsBeforeTimeline = fetchCalls.length;
      await controller.handleActivityGroupSelect('release-timeline');
      await settle();
      expect(controller.isReleaseTimelineView.value).toBe(true);
      expect(controller.routeFilterFetchKey.value).toBe('release-timeline');
      expect(fetchCalls.length).toBe(callsBeforeTimeline);

      // Switching to repos and advancing page pushes clean page query and fetches page 2.
      await controller.handleActivityGroupSelect('repos');
      await settle();
      expect(fetchCalls.at(-1)).toEqual({ kind: 'repos', args: [1] });
      expect(controller.routeFilterFetchKey.value).toBe('repos');

      await controller.goToPage(2);
      await settle();
      expect(pushedRoutes.at(-1)?.query).toMatchObject({ tab: 'repos', page: 2 });
      expect(fetchCalls.at(-1)).toEqual({ kind: 'repos', args: [2] });

      // Child route / file browsing suppresses automatic list fetches.
      isChildRoute.value = true;
      const callsBeforeChildNav = fetchCalls.length;
      route.query = { tab: 'issues', page: '1' };
      await settle();
      expect(fetchCalls.length).toBe(callsBeforeChildNav);
    } finally {
      scope.stop();
      for (const [key, descriptor] of originals) {
        if (descriptor) {
          Object.defineProperty(globalThis, key, descriptor);
        } else {
          delete (globalThis as Record<string, unknown>)[key];
        }
      }
    }
  });
});
