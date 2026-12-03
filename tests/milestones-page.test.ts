import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { defineComponent, h, nextTick, reactive, ref } from 'vue';

import { useMilestoneActions } from '../app/composables/useMilestoneActions';
import { useRepositoryMilestones } from '../app/composables/useRepositoryMilestones';
import {
  createEmptyRepoPermissions,
  normalizeRepoPermissions,
} from '../app/utils/createEmptyRepoPermissions';
import {
  buildChildPageRouteFromNavigationEntry,
  buildDashboardQueryFromNavigationEntry,
  serializeDashboardDetailTarget,
  serializeDashboardRepoTarget,
} from '../app/utils/dashboardNavigationEntry';
import { formatDurationFromNow } from '../app/utils/formatDurationFromNow';
import { getFetchErrorMessage } from '../app/utils/getFetchErrorMessage';
import { getQueryParamValue } from '../app/utils/getQueryParamValue';
import { handleRovingTablistKeydown } from '../app/utils/handleRovingTablistKeydown';
import {
  parseMilestoneRouteState,
  parsePositiveMilestoneNumber,
} from '../app/utils/milestoneRouteQuery';
import { resolveNavigationEntryRoute } from '../app/utils/navigationEntryRouting';
import { parseGitHubRepoPath } from '../app/utils/parseGitHubRepoPath';
import type {
  MilestoneIssuesListResponse,
  RepositoryMilestone,
  RepositoryMilestoneListResponse,
} from '../shared/types/milestones';
import * as milestoneUtils from '../shared/utils/milestones';
import { compileVue } from './helpers/compile-vue';
import { createVueDom } from './helpers/vue-dom';

const iconStub = defineComponent({
  setup: () => () => h('svg', { class: 'icon-stub' }),
});

const frameStub = defineComponent({
  props: {
    loading: { type: Boolean, default: false },
    showHomeButton: { type: Boolean, default: false },
  },
  emits: ['back', 'home'],
  setup(_, { slots }) {
    return () => h('div', { class: 'overlay-frame-stub' }, slots.default?.());
  },
});

const scrollAreaStub = defineComponent({
  setup(_, { slots, attrs }) {
    return () => h('div', attrs, slots.default?.());
  },
});

const markdownStub = defineComponent({
  props: { value: { type: String, default: '' } },
  setup(props) {
    return () => h('div', { class: 'markdown-stub' }, props.value);
  },
});

const buttonStub = defineComponent({
  props: {
    variant: { type: String, default: 'primary' },
    size: { type: String, default: 'normal' },
    disabled: { type: Boolean, default: false },
  },
  setup(props, { slots, attrs }) {
    return () =>
      h('button', { type: 'button', disabled: props.disabled, ...attrs }, slots.default?.());
  },
});

const dropdownStub = defineComponent({
  props: {
    modelValue: { type: String, default: '' },
    options: { type: Array, default: () => [] },
    disabled: { type: Boolean, default: false },
    ariaLabel: { type: String, default: '' },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h(
        'select',
        {
          class: 'dropdown-stub',
          'aria-label': props.ariaLabel,
          value: props.modelValue,
          disabled: props.disabled,
          onChange: (event: Event) =>
            emit('update:modelValue', (event.target as HTMLSelectElement).value),
        },
        (props.options as Array<{ value?: string; label?: string }>)
          .filter((option) => option.value !== undefined)
          .map((option) => h('option', { value: option.value }, option.label))
      );
  },
});

const paginationStub = defineComponent({
  props: {
    pagination: {
      type: Object,
      default: () => ({ page: 1, hasPrev: false, hasNext: false }),
    },
  },
  emits: ['change'],
  setup(props, { emit }) {
    return () =>
      h('div', { class: 'pagination-stub' }, [
        props.pagination.hasNext
          ? h(
              'button',
              {
                type: 'button',
                class: 'pagination-next',
                onClick: () => emit('change', (props.pagination.page ?? 1) + 1),
              },
              'Next'
            )
          : null,
      ]);
  },
});

const pageErrorStub = defineComponent({
  props: { title: String, description: String },
  emits: ['retry'],
  setup(props, { emit }) {
    return () =>
      h('div', { class: 'page-error-stub' }, [
        h('p', props.title),
        h('p', props.description),
        h('button', { type: 'button', onClick: () => emit('retry') }, 'Retry'),
      ]);
  },
});

const issuePrCardStub = defineComponent({
  props: { item: { type: Object, required: true } },
  setup(props) {
    return () =>
      h(
        'div',
        {
          class: 'issue-pr-card-stub',
          'data-kind': props.item.isPullRequest ? 'pr' : 'issue',
          'data-number': String(props.item.number),
        },
        `${props.item.isPullRequest ? 'PR' : 'Issue'} #${props.item.number}: ${props.item.title}`
      );
  },
});

interface ApiCall {
  url: string;
  method: string;
  query?: Record<string, unknown>;
  body?: unknown;
}

const apiCalls: ApiCall[] = [];
const routerPushes: unknown[] = [];
const routerReplaces: unknown[] = [];
const currentRoute = reactive<{ path: string; query: Record<string, string | undefined> }>({
  path: '/dashboard/milestones',
  query: { repo: 'acme/widgets' },
});

let apiHandler: (call: ApiCall) => Promise<unknown> = async () => ({});

const apiFetch = async (
  url: string,
  options?: { method?: string; query?: Record<string, unknown>; body?: unknown }
) => {
  const call: ApiCall = {
    url,
    method: options?.method ?? 'GET',
    query: options?.query,
    body: options?.body,
  };
  apiCalls.push(call);
  return apiHandler(call);
};

const sampleMilestone = (overrides: Partial<RepositoryMilestone> = {}): RepositoryMilestone => ({
  id: 101,
  number: 4,
  title: 'v1.4.0',
  description: 'Ship **milestones** support',
  state: 'open',
  open_issues: 3,
  closed_issues: 7,
  due_on: '2026-12-20T00:00:00Z',
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-30T12:00:00Z',
  closed_at: null,
  html_url: 'https://github.com/acme/widgets/milestone/4',
  creator: { login: 'octocat' },
  ...overrides,
});

const autoImports = {
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
    locale: ref('en'),
  }),
  useLocalePath: () => (target: unknown) => target,
  useRoute: () => currentRoute,
  useRouter: () => ({
    push: async (target: unknown) => {
      routerPushes.push(target);
      if (typeof target === 'object' && target !== null && 'query' in target) {
        const nextQuery = (target as { query?: Record<string, string | undefined> }).query ?? {};
        currentRoute.query = { ...nextQuery };
      }
    },
    replace: async (target: unknown) => {
      routerReplaces.push(target);
      if (typeof target === 'object' && target !== null && 'query' in target) {
        const nextQuery = (target as { query?: Record<string, string | undefined> }).query ?? {};
        currentRoute.query = { ...nextQuery };
      }
    },
  }),
  useNavigationRouting: () => ({
    goBackToPreviousPage: async () => {},
    goToDashboardHome: async () => {},
    shouldShowHomeButton: ref(true),
  }),
  useDashboardRepositoryNavigation: () => ({
    openRepository: async () => {},
  }),
  usePageMeta: () => {},
  useGitPulseApiFetch: () => apiFetch,
  useModalLifecycle: () => ({ handleKeydown: () => {} }),
  useModalState: () => ({ openModal: () => {}, closeModal: () => {} }),
  useRelativeTimeNow: () => ref(Date.now()),
  createEmptyRepoPermissions,
  normalizeRepoPermissions,
  formatDurationFromNow,
  getFetchErrorMessage,
  getQueryParamValue,
  handleRovingTablistKeydown,
  parseGitHubRepoPath,
  parseMilestoneRouteState,
  parsePositiveMilestoneNumber,
  resolveNavigationEntryRoute,
  serializeDashboardDetailTarget,
  serializeDashboardRepoTarget,
  buildChildPageRouteFromNavigationEntry,
  buildDashboardQueryFromNavigationEntry,
};

Object.assign(globalThis, {
  useI18n: autoImports.useI18n,
  useGitPulseApiFetch: autoImports.useGitPulseApiFetch,
});

const iconProxy = new Proxy({}, { get: () => iconStub });

const MilestoneProgressBar = await compileVue(
  'app/components/dashboard/milestones/MilestoneProgressBar.vue',
  {
    '#shared/utils/milestones': milestoneUtils,
  }
);

const ConfirmModal = await compileVue(
  'app/components/dashboard/ConfirmModal.vue',
  {
    '@lucide/vue': iconProxy,
    '~/components/ui/ScrollArea.vue': { default: scrollAreaStub },
    'virtual:auto': autoImports,
  },
  {
    useModalLifecycle: 'virtual:auto',
  }
);

const MilestoneFormModal = await compileVue(
  'app/components/dashboard/milestones/MilestoneFormModal.vue',
  {
    '@lucide/vue': iconProxy,
    '#shared/utils/milestones': milestoneUtils,
    '~/components/ui/ScrollArea.vue': { default: scrollAreaStub },
    'virtual:auto': autoImports,
  },
  {
    useI18n: 'virtual:auto',
    useModalLifecycle: 'virtual:auto',
  }
);

const MilestoneListCard = await compileVue(
  'app/components/dashboard/milestones/MilestoneListCard.vue',
  {
    '@lucide/vue': iconProxy,
    '#shared/utils/milestones': milestoneUtils,
    '~/components/dashboard/milestones/MilestoneProgressBar.vue': { default: MilestoneProgressBar },
    'virtual:auto': autoImports,
  },
  {
    useI18n: 'virtual:auto',
    useRelativeTimeNow: 'virtual:auto',
    formatDurationFromNow: 'virtual:auto',
  }
);

const MilestoneDetailView = await compileVue(
  'app/components/dashboard/milestones/MilestoneDetailView.vue',
  {
    '@lucide/vue': iconProxy,
    '#shared/utils/milestones': milestoneUtils,
    '~/components/dashboard/DashboardPagination.vue': { default: paginationStub },
    '~/components/dashboard/IssuePrNotificationItem.vue': { default: issuePrCardStub },
    '~/components/dashboard/milestones/MilestoneProgressBar.vue': { default: MilestoneProgressBar },
    '~/components/ui/FilterDropdown.vue': { default: dropdownStub },
    '~/components/ui/GitHubAvatar.vue': { default: iconStub },
    '~/components/ui/MarkdownRenderer.vue': { default: markdownStub },
    '~/components/ui/PageErrorState.vue': { default: pageErrorStub },
    'virtual:auto': autoImports,
  },
  {
    useI18n: 'virtual:auto',
    useRelativeTimeNow: 'virtual:auto',
    formatDurationFromNow: 'virtual:auto',
    handleRovingTablistKeydown: 'virtual:auto',
  }
);

const MilestonesPage = await compileVue(
  'app/pages/dashboard/milestones.vue',
  {
    '@lucide/vue': iconProxy,
    '#shared/utils/milestones': milestoneUtils,
    '~/components/dashboard/ConfirmModal.vue': { default: ConfirmModal },
    '~/components/dashboard/DashboardPagination.vue': { default: paginationStub },
    '~/components/dashboard/milestones/MilestoneDetailView.vue': { default: MilestoneDetailView },
    '~/components/dashboard/milestones/MilestoneFormModal.vue': { default: MilestoneFormModal },
    '~/components/dashboard/milestones/MilestoneListCard.vue': { default: MilestoneListCard },
    '~/components/dashboard/overlay/DashboardOverlayFrame.vue': { default: frameStub },
    '~/components/ui/Button.vue': { default: buttonStub },
    '~/components/ui/FilterDropdown.vue': { default: dropdownStub },
    '~/components/ui/GitHubIcon.vue': { default: iconStub },
    '~/components/ui/PageErrorState.vue': { default: pageErrorStub },
    '~/composables/useMilestoneActions': { useMilestoneActions },
    '~/composables/useRepositoryMilestones': { useRepositoryMilestones },
    'virtual:auto': autoImports,
  },
  {
    useI18n: 'virtual:auto',
    useLocalePath: 'virtual:auto',
    useRoute: 'virtual:auto',
    useRouter: 'virtual:auto',
    useNavigationRouting: 'virtual:auto',
    useDashboardRepositoryNavigation: 'virtual:auto',
    usePageMeta: 'virtual:auto',
    useGitPulseApiFetch: 'virtual:auto',
    createEmptyRepoPermissions: 'virtual:auto',
    normalizeRepoPermissions: 'virtual:auto',
    getFetchErrorMessage: 'virtual:auto',
    getQueryParamValue: 'virtual:auto',
    handleRovingTablistKeydown: 'virtual:auto',
    parseGitHubRepoPath: 'virtual:auto',
    parseMilestoneRouteState: 'virtual:auto',
    parsePositiveMilestoneNumber: 'virtual:auto',
    resolveNavigationEntryRoute: 'virtual:auto',
  }
);

const flush = async () => {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};

describe('dashboard milestones page', () => {
  let dom: ReturnType<typeof createVueDom>;

  beforeEach(() => {
    dom = createVueDom();
    apiCalls.length = 0;
    routerPushes.length = 0;
    routerReplaces.length = 0;
    currentRoute.path = '/dashboard/milestones';
    currentRoute.query = { repo: 'acme/widgets' };
  });

  afterEach(async () => {
    await dom.cleanup();
  });

  test('renders milestone list, overdue status, hides management actions without push permission, and filters/sorts/paginates', async () => {
    const overdueMilestone = sampleMilestone({
      id: 102,
      number: 5,
      title: 'Overdue release',
      due_on: '2020-01-10T00:00:00Z',
      open_issues: 1,
      closed_issues: 1,
    });
    const noDueMilestone = sampleMilestone({
      id: 103,
      number: 6,
      title: 'Backlog',
      due_on: null,
      open_issues: 0,
      closed_issues: 0,
    });

    apiHandler = async ({ url }) => {
      if (url.endsWith('/permissions')) {
        return { push: false, triage: true, canManageMilestones: false, canEditMilestone: true };
      }
      return {
        items: [overdueMilestone, noDueMilestone],
        pagination: {
          page: 1,
          perPage: 30,
          hasPrev: false,
          hasNext: true,
          totalCount: null,
          totalPages: 2,
        },
      } satisfies RepositoryMilestoneListResponse;
    };

    const view = dom.mount(MilestonesPage);
    await flush();

    expect(view.root.textContent).toContain('Overdue release');
    expect(view.root.textContent).toContain('milestonesPage.overdue');
    expect(view.root.textContent).toContain('milestonesPage.noDueDate');
    expect(view.root.textContent).toContain('"percent":50');
    expect(view.root.querySelector('[data-testid="new-milestone-btn"]')).toBeNull();
    expect(view.root.querySelector('[data-testid="milestone-edit-btn"]')).toBeNull();

    // Switch to Closed tab -> replaces URL state in place
    const tabs = Array.from(view.root.querySelectorAll('[role="tab"]'));
    const closedTab = tabs.find((tab) =>
      tab.textContent?.includes('milestonesPage.states.closed')
    ) as HTMLElement;
    closedTab.click();
    await flush();

    expect(routerReplaces.length).toBeGreaterThan(0);
    expect(currentRoute.query.state).toBe('closed');
    expect(apiCalls.some((c) => c.url.endsWith('/milestones') && c.query?.state === 'closed')).toBe(
      true
    );

    // Change sort dropdown
    const select = view.root.querySelector('select.dropdown-stub') as HTMLSelectElement;
    select.value = 'completeness:desc';
    select.dispatchEvent(new dom.window.Event('change'));
    await flush();

    expect(
      apiCalls.some(
        (c) =>
          c.url.endsWith('/milestones') &&
          c.query?.sort === 'completeness' &&
          c.query?.direction === 'desc'
      )
    ).toBe(true);

    // Paginate
    (view.root.querySelector('.pagination-next') as HTMLButtonElement).click();
    await flush();
    expect(apiCalls.some((c) => c.url.endsWith('/milestones') && c.query?.page === 2)).toBe(true);
  });

  test('keeps a description slot for milestones without descriptions', async () => {
    apiHandler = async ({ url }) => {
      if (url.endsWith('/permissions')) {
        return { push: false, canManageMilestones: false, canEditMilestone: false };
      }
      return {
        items: [
          sampleMilestone({ id: 101, number: 4, description: 'A described milestone' }),
          sampleMilestone({ id: 102, number: 5, description: '' }),
        ],
        pagination: {
          page: 1,
          perPage: 30,
          hasPrev: false,
          hasNext: false,
          totalCount: 2,
          totalPages: 1,
        },
      } satisfies RepositoryMilestoneListResponse;
    };

    const view = dom.mount(MilestonesPage);
    await flush();

    const descriptions = view.root.querySelectorAll('.milestone-card__description');
    expect(descriptions).toHaveLength(2);
    expect(descriptions[0]?.textContent).toContain('A described milestone');
    expect(descriptions[1]?.textContent).toBe('');
  });

  test('keeps an explicit empty progress state at zero completion', async () => {
    apiHandler = async ({ url }) => {
      if (url.endsWith('/permissions')) {
        return { push: false, canManageMilestones: false, canEditMilestone: false };
      }
      return {
        items: [sampleMilestone({ open_issues: 3, closed_issues: 0 })],
        pagination: {
          page: 1,
          perPage: 30,
          hasPrev: false,
          hasNext: false,
          totalCount: 1,
          totalPages: 1,
        },
      } satisfies RepositoryMilestoneListResponse;
    };

    const view = dom.mount(MilestonesPage);
    await flush();

    const progress = view.root.querySelector('[role="progressbar"]');
    expect(progress?.getAttribute('aria-valuenow')).toBe('0');
    expect(progress?.classList.contains('milestone-progress--empty')).toBe(true);
    expect(progress?.querySelector('.milestone-progress__fill')?.getAttribute('style')).toContain(
      'width: 0%'
    );
  });

  test('supports create validation, inline error retention, edit due_on clearing, close confirmation, and detail delete redirect', async () => {
    const existing = sampleMilestone({
      number: 4,
      title: 'v1.4.0',
      due_on: '2026-12-20T00:00:00Z',
    });
    let failNextCreate = true;

    apiHandler = async ({ url, method, body }) => {
      if (url.endsWith('/permissions')) {
        return { push: true, canManageMilestones: true, canEditMilestone: true };
      }
      if (url.endsWith('/milestones') && method === 'GET') {
        return {
          items: [existing],
          pagination: {
            page: 1,
            perPage: 30,
            hasPrev: false,
            hasNext: false,
            totalCount: 1,
            totalPages: 1,
          },
        } satisfies RepositoryMilestoneListResponse;
      }
      if (url.endsWith('/milestones') && method === 'POST') {
        if (failNextCreate) {
          failNextCreate = false;
          throw Object.assign(new Error('Milestone already exists'), {
            data: { statusMessage: 'Milestone already exists' },
          });
        }
        return sampleMilestone({ number: 9, title: 'v2.0.0' });
      }
      if (url.endsWith('/milestones/4') && method === 'GET') {
        return existing;
      }
      if (url.endsWith('/milestones/4/issues') && method === 'GET') {
        return {
          items: [
            {
              id: 1,
              number: 12,
              title: 'Bug report',
              state: 'open',
              isPullRequest: false,
              comments: 1,
              repository_url: 'https://api.github.com/repos/acme/widgets',
              html_url: 'https://github.com/acme/widgets/issues/12',
              created_at: '2026-11-10T00:00:00Z',
              updated_at: '2026-11-29T00:00:00Z',
              closed_at: null,
              user: { login: 'alice' },
              assignees: [],
              labels: [],
            },
            {
              id: 2,
              number: 15,
              title: 'Fix PR',
              state: 'open',
              isPullRequest: true,
              pull_request: { url: 'https://api.github.com/repos/acme/widgets/pulls/15' },
              comments: 0,
              repository_url: 'https://api.github.com/repos/acme/widgets',
              html_url: 'https://github.com/acme/widgets/pull/15',
              created_at: '2026-11-11T00:00:00Z',
              updated_at: '2026-11-29T00:00:00Z',
              closed_at: null,
              user: { login: 'bob' },
              assignees: [],
              labels: [],
            },
          ],
          pagination: {
            page: 1,
            perPage: 30,
            hasPrev: false,
            hasNext: false,
            totalCount: 2,
            totalPages: 1,
          },
        } satisfies MilestoneIssuesListResponse;
      }
      if (url.endsWith('/milestones/4') && method === 'PATCH') {
        const nextState =
          ((body as Record<string, unknown>)?.state as 'open' | 'closed' | undefined) ??
          existing.state;
        existing.state = nextState;
        return sampleMilestone({ number: 4, due_on: null, state: nextState });
      }
      if (url.endsWith('/milestones/4') && method === 'DELETE') {
        return { deleted: true };
      }
      return {};
    };

    const view = dom.mount(MilestonesPage);
    await flush();

    // Open New milestone modal
    (view.root.querySelector('[data-testid="new-milestone-btn"]') as HTMLButtonElement).click();
    await flush();

    // Submit empty -> client-side validation error, no POST
    const submitBtn = () =>
      dom.document.querySelector('[data-testid="milestone-form-submit"]') as HTMLButtonElement;
    submitBtn().click();
    await flush();
    expect(dom.document.body.textContent).toContain('milestonesPage.form.titleRequired');
    expect(apiCalls.some((c) => c.method === 'POST')).toBe(false);

    // Fill title -> server error keeps typed title intact
    const titleInput = dom.document.querySelector(
      '[data-testid="milestone-form-title"]'
    ) as HTMLInputElement;
    titleInput.value = 'v2.0.0';
    titleInput.dispatchEvent(new dom.window.Event('input'));
    await flush();

    submitBtn().click();
    await flush();
    expect(dom.document.body.textContent).toContain('Milestone already exists');
    expect(titleInput.value).toBe('v2.0.0');

    // Retry create succeeds
    submitBtn().click();
    await flush();
    expect(apiCalls.filter((c) => c.method === 'POST')).toHaveLength(2);

    // Edit existing milestone and clear due date
    (view.root.querySelector('[data-testid="milestone-edit-btn"]') as HTMLButtonElement).click();
    await flush();
    const clearDateBtn = dom.document.querySelector(
      '[data-testid="milestone-form-clear-due"]'
    ) as HTMLButtonElement;
    clearDateBtn.click();
    await flush();
    submitBtn().click();
    await flush();

    const patchCall = apiCalls.find((c) => c.method === 'PATCH');
    expect(patchCall?.url).toBe('/api/repos/acme/widgets/milestones/4');
    expect((patchCall?.body as Record<string, unknown>)?.due_on).toBeNull();

    // Close milestone requires confirmation
    (
      view.root.querySelector('[data-testid="milestone-toggle-state-btn"]') as HTMLButtonElement
    ).click();
    await flush();
    const confirmBtn = dom.document.querySelector('.label-btn-save') as HTMLButtonElement;
    confirmBtn.click();
    await flush();
    expect(
      apiCalls.some(
        (c) => c.method === 'PATCH' && (c.body as Record<string, unknown>)?.state === 'closed'
      )
    ).toBe(true);

    // Reopen closed milestone also requires confirmation
    (
      view.root.querySelector('[data-testid="milestone-toggle-state-btn"]') as HTMLButtonElement
    ).click();
    await flush();
    expect(dom.document.body.textContent).toContain('milestonesPage.confirmReopenTitle');
    (dom.document.querySelector('.label-btn-save') as HTMLButtonElement).click();
    await flush();
    expect(
      apiCalls.some(
        (c) => c.method === 'PATCH' && (c.body as Record<string, unknown>)?.state === 'open'
      )
    ).toBe(true);

    // Open Milestone Detail by clicking title
    (view.root.querySelector('[data-testid="milestone-title-link"]') as HTMLButtonElement).click();
    await flush();
    expect(currentRoute.query.milestone).toBe('4');
    expect(view.root.textContent).toContain('Ship **milestones** support');
    expect(view.root.querySelectorAll('.issue-pr-card-stub')).toHaveLength(2);

    // Detail view state filter + sort controls
    const detailClosedTab = Array.from(view.root.querySelectorAll('[role="tab"]')).find((tab) =>
      tab.textContent?.includes('milestonesPage.states.closed')
    ) as HTMLElement;
    detailClosedTab.click();
    await flush();
    expect(currentRoute.query.state).toBe('closed');
    expect(
      apiCalls.some((c) => c.url.endsWith('/milestones/4/issues') && c.query?.state === 'closed')
    ).toBe(true);

    const detailSort = view.root.querySelector('select.dropdown-stub') as HTMLSelectElement;
    detailSort.value = 'comments-desc';
    detailSort.dispatchEvent(new dom.window.Event('change'));
    await flush();
    expect(
      apiCalls.some(
        (c) =>
          c.url.endsWith('/milestones/4/issues') &&
          c.query?.sort === 'comments' &&
          c.query?.direction === 'desc'
      )
    ).toBe(true);

    // Clicking Issue and PR rows opens matching Detail Overlay
    const rows = Array.from(
      view.root.querySelectorAll<HTMLElement>('[data-testid="milestone-issue-row"]')
    );
    rows[0].click();
    await flush();
    expect(routerPushes[routerPushes.length - 1]).toMatchObject({
      path: '/dashboard',
      query: { issue: 'acme/widgets/12' },
    });

    // Navigate back to detail and click PR row
    currentRoute.query = { repo: 'acme/widgets', milestone: '4' };
    await flush();
    const rowsAgain = Array.from(
      view.root.querySelectorAll<HTMLElement>('[data-testid="milestone-issue-row"]')
    );
    rowsAgain[1].click();
    await flush();
    expect(routerPushes[routerPushes.length - 1]).toMatchObject({
      path: '/dashboard',
      query: { pr: 'acme/widgets/15' },
    });

    // Delete from Milestone Detail redirects to Repository Milestone List
    currentRoute.query = { repo: 'acme/widgets', milestone: '4' };
    await flush();
    (view.root.querySelector('[data-testid="milestone-delete-btn"]') as HTMLButtonElement).click();
    await flush();
    expect(dom.document.body.textContent).toContain('milestonesPage.confirmDeleteDescription');
    (dom.document.querySelector('.label-btn-save') as HTMLButtonElement).click();
    await flush();
    expect(apiCalls.some((c) => c.method === 'DELETE' && c.url.endsWith('/milestones/4'))).toBe(
      true
    );
    expect(currentRoute.query.milestone).toBeUndefined();
    expect(currentRoute.query.repo).toBe('acme/widgets');
  });
});
