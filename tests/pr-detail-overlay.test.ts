import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

import { defineComponent, h, nextTick, ref } from 'vue';

import { useModalState } from '../app/composables/useModalState';
import type {
  PRReviewerCandidate,
  PRReviewerMutationPayload,
  PRReviewerSummaryItem,
  PRReviewersSummary,
} from '../app/composables/usePRReviewers';
import type { PRTimelineItem } from '../app/composables/usePRTimelineEvents';
import { formatPageMetaDescription } from '../app/utils/formatPageMetaDescription';
import { getFetchErrorMessage } from '../app/utils/getFetchErrorMessage';
import { handleRovingTablistKeydown } from '../app/utils/handleRovingTablistKeydown';
import { withPendingPaginationPage } from '../app/utils/withPendingPaginationPage';
import type { PRMergeStatus } from '../shared/types/pr-merge';
import type { PullRequestDetailViewModel } from '../shared/types/pulls';
import * as copilotReview from '../shared/utils/copilot-review';
import type { CopilotReviewEffort } from '../shared/utils/copilot-review';
import * as detailOverlayPresentation from '../shared/utils/detail-overlay-presentation';
import { compileVue } from './helpers/compile-vue';
import { createVueDom } from './helpers/vue-dom';

void mock.module('#shared/utils/copilot-review', () => copilotReview);
void mock.module('~/utils/getFetchErrorMessage', () => ({ getFetchErrorMessage }));
void mock.module('~/utils/withPendingPaginationPage', () => ({ withPendingPaginationPage }));
const prReviewersModule = await import('../app/composables/usePRReviewers');
const { usePRCommitList } = await import('../app/composables/usePRCommitList');
const { usePRDetailSession } = await import('../app/composables/usePRDetailSession');

interface ApiCall {
  url: string;
  method: string;
  query?: Record<string, unknown>;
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

const iconStub = defineComponent({ setup: () => () => h('svg') });
const scrollAreaStub = defineComponent({
  emits: ['scroll-element', 'scroll'],
  setup(_, { slots, attrs }) {
    return () => h('div', attrs, slots.default?.());
  },
});

const emptySummary = (overrides: Partial<PRReviewersSummary> = {}): PRReviewersSummary => ({
  ...prReviewersModule.createEmptyPRReviewersSummary(),
  ...overrides,
});

const basePullRequest = (
  overrides: Partial<PullRequestDetailViewModel> = {}
): PullRequestDetailViewModel => ({
  id: 101,
  number: 42,
  state: 'open',
  title: 'Refactor PR detail composables',
  body: 'Deepen reviewer, session, and timeline composables',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-02T10:00:00Z',
  repository_url: 'https://api.github.com/repos/acme/widgets',
  html_url: 'https://github.com/acme/widgets/pull/42',
  user: { login: 'author-user' },
  labels: [],
  assignees: [],
  requested_reviewers: [],
  requested_teams: [],
  commits: 2,
  changed_files: 4,
  additions: 120,
  deletions: 45,
  base: { ref: 'main', sha: 'base-sha-42' },
  head: { ref: 'feat/pr-42', sha: 'head-sha-42' },
  draft: false,
  merged: false,
  merged_at: null,
  ...overrides,
});

let apiCalls: ApiCall[] = [];
let apiHandler: (call: ApiCall) => Promise<unknown> = async () => ({});
let compactHeaderResets = 0;
const hideUnrequestedCopilotSetting = ref(true);
const sessionUser = ref<{ login: string } | null>({ login: 'viewer-user' });
const chromeUpdates = {
  composer: [] as Array<{ available: boolean; locked: boolean }>,
  metadataCount: [] as number[],
  prSummary: [] as Array<{
    additions?: number;
    deletions?: number;
    canOpenReview: boolean;
  }>,
};

let latestHeaderProps: Record<string, unknown> = {};
let latestTimelineProps: Record<string, unknown> = {};
let latestTimelineEmit: ((event: string, ...args: unknown[]) => void) | null = null;
let latestMergeBoxProps: Record<string, unknown> = {};
let latestMergeBoxEmit: ((event: string, ...args: unknown[]) => void) | null = null;
let latestActionsProps: Record<string, unknown> = {};
let latestActionsEmit: ((event: string, ...args: unknown[]) => void) | null = null;
let latestModalProps: Record<string, unknown> = {};
let latestModalEmit: ((event: string, ...args: unknown[]) => void) | null = null;
let latestLabelsProps: Record<string, unknown> = {};
let latestAssigneesProps: Record<string, unknown> = {};
let latestMilestoneProps: Record<string, unknown> = {};
let latestReviewWorkspaceProps: Record<string, unknown> | null = null;
let latestReviewWorkspaceEmit: ((event: string, ...args: unknown[]) => void) | null = null;
let latestCommitListProps: Record<string, unknown> = {};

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

const autoImports = {
  useI18n: () => ({ t: (key: string) => key }),
  useGitPulseApiFetch: () => apiFetch,
  useUserSession: () => ({ user: sessionUser }),
  useUserSettings: () => ({
    settings: ref({
      get navigation() {
        return { hideUnrequestedCopilot: hideUnrequestedCopilotSetting.value };
      },
    }),
  }),
  usePageMeta: () => {},
  useDetailCompactHeader: () => ({
    isCompactHeaderVisible: ref(false),
    onScroll: () => {},
    reset: () => {
      compactHeaderResets += 1;
    },
  }),
};

Object.assign(globalThis, {
  useI18n: autoImports.useI18n,
  useGitPulseApiFetch: autoImports.useGitPulseApiFetch,
});

const PRHeaderStub = defineComponent({
  props: ['pullRequest', 'repoOwner', 'repoName'],
  emits: ['switch-pull-request'],
  setup(props) {
    return () => {
      latestHeaderProps = { ...props };
      return h('div', { class: 'pr-header-stub' }, props.pullRequest?.title ?? '');
    };
  },
});

const PRTimelineEventsStub = defineComponent({
  props: [
    'timeline',
    'loading',
    'repoOwner',
    'repoName',
    'pullNumber',
    'stack',
    'activeMilestone',
    'hasNextPage',
    'loadingMore',
    'resolvingReviewThreadId',
  ],
  emits: [
    'switch-issue',
    'switch-pull-request',
    'comment-created',
    'load-more',
    'toggle-review-thread',
  ],
  setup(props, { emit }) {
    latestTimelineEmit = emit as (event: string, ...args: unknown[]) => void;
    return () => {
      latestTimelineProps = { ...props };
      return h('div', { class: 'pr-timeline-stub' }, String((props.timeline as unknown[])?.length));
    };
  },
});

const PRMergeBoxStub = defineComponent({
  props: ['owner', 'repo', 'pullNumber', 'stack', 'git', 'initialStatus', 'refreshVersion'],
  emits: ['head-branch-updated', 'branch-updated', 'merged', 'select-layer'],
  setup(props, { emit }) {
    latestMergeBoxEmit = emit as (event: string, ...args: unknown[]) => void;
    return () => {
      latestMergeBoxProps = { ...props };
      return h('div', { class: 'pr-merge-box-stub' });
    };
  },
});

const PRActionsStub = defineComponent({
  props: [
    'copilotReviewEffort',
    'hideUnrequestedCopilot',
    'copilotReviewEfforts',
    'requestingReviewers',
    'requestedReviewers',
    'requestedTeams',
    'reviewers',
    'reviewerError',
    'canRequestReviewers',
    'canRequestCopilot',
    'canOpenReview',
    'htmlUrl',
    'createdAt',
    'updatedAt',
    'mergedAt',
    'commits',
    'changedFiles',
    'additions',
    'deletions',
    'sourceNotification',
    'prState',
    'merged',
    'canManageState',
    'canManageItemState',
    'repoInfo',
    'prNumber',
    'draft',
    'headSha',
    'authorLogin',
    'viewerLogin',
  ],
  emits: [
    'update:copilot-review-effort',
    'open-reviewers',
    'open-review',
    'open-commits',
    'request-reviewer',
    'remove-reviewer',
    'state-updated',
    'archive-updated',
    'review-submitted',
  ],
  setup(props, { emit }) {
    latestActionsEmit = emit as (event: string, ...args: unknown[]) => void;
    return () => {
      latestActionsProps = { ...props };
      return h('div', { class: 'pr-actions-stub' });
    };
  },
});

const PRReviewerRequestModalStub = defineComponent({
  props: [
    'hideCopilot',
    'copilotReviewEffort',
    'isVisible',
    'candidates',
    'warnings',
    'loading',
    'submitting',
    'error',
  ],
  emits: ['close', 'submit', 'clear-error'],
  setup(props, { emit }) {
    latestModalEmit = emit as (event: string, ...args: unknown[]) => void;
    return () => {
      latestModalProps = { ...props };
      return h('div', {
        class: 'pr-reviewer-modal-stub',
        'data-visible': String(Boolean(props.isVisible)),
      });
    };
  },
});

const PRReviewWorkspaceStub = defineComponent({
  props: [
    'owner',
    'repo',
    'pullNumber',
    'commitId',
    'title',
    'changedFiles',
    'additions',
    'deletions',
    'stack',
  ],
  emits: ['close', 'switch-pull-request'],
  setup(props, { emit }) {
    latestReviewWorkspaceEmit = emit as (event: string, ...args: unknown[]) => void;
    return () => {
      latestReviewWorkspaceProps = { ...props };
      return h('div', { class: 'pr-review-workspace-stub' });
    };
  },
});

const DetailLabelsStub = defineComponent({
  props: ['labels', 'canEditLabels', 'repoInfo', 'number'],
  emits: ['update:labels'],
  setup(props) {
    return () => {
      latestLabelsProps = { ...props };
      return h('div');
    };
  },
});

const DetailAssigneesStub = defineComponent({
  props: ['assignees', 'canEditAssignees', 'issueNumber', 'repoInfo'],
  emits: ['update:assignees'],
  setup(props) {
    return () => {
      latestAssigneesProps = { ...props };
      return h('div');
    };
  },
});

const DetailMilestoneStub = defineComponent({
  props: ['milestone', 'canEditMilestone', 'number', 'repoInfo'],
  emits: ['update:milestone'],
  setup(props) {
    return () => {
      latestMilestoneProps = { ...props };
      return h('div');
    };
  },
});

const RepoCommitListStub = defineComponent({
  props: ['items', 'loading', 'error', 'emptyMessage'],
  emits: ['retry'],
  setup(props) {
    return () => {
      latestCommitListProps = { ...props };
      return h('div', { class: 'repo-commit-list-stub' });
    };
  },
});

const PRDetail = await compileVue(
  'app/components/dashboard/detail/PRDetail.vue',
  {
    '@lucide/vue': new Proxy({}, { get: () => iconStub }),
    '#shared/utils/detail-overlay-presentation': detailOverlayPresentation,
    '~/components/dashboard/DashboardPagination.vue': {
      default: defineComponent(() => () => null),
    },
    '~/components/dashboard/detail/DetailAssignees.vue': { default: DetailAssigneesStub },
    '~/components/dashboard/detail/DetailLabels.vue': { default: DetailLabelsStub },
    '~/components/dashboard/detail/DetailMilestone.vue': { default: DetailMilestoneStub },
    '~/components/dashboard/detail/DetailSidebarColumn.vue': { default: scrollAreaStub },
    '~/components/dashboard/detail/RepoCommitList.vue': { default: RepoCommitListStub },
    '~/components/dashboard/pr/PRActions.vue': { default: PRActionsStub },
    '~/components/dashboard/pr/PRHeader.vue': { default: PRHeaderStub },
    '~/components/dashboard/pr/PRMergeBox.vue': { default: PRMergeBoxStub },
    '~/components/dashboard/pr/PRTimelineEvents.vue': { default: PRTimelineEventsStub },
    '~/components/dashboard/pr/PRReviewWorkspace.vue': { default: PRReviewWorkspaceStub },
    '~/components/dashboard/pr/PRReviewerRequestModal.vue': { default: PRReviewerRequestModalStub },
    '~/components/ui/ScrollArea.vue': { default: scrollAreaStub },
    '~/composables/useDetailOverlayChrome': {
      useDetailOverlayChrome: () => ({
        isNarrowViewport: ref(false),
        dispatch: () => {},
        setComposerAvailability: (value: { available: boolean; locked: boolean }) => {
          chromeUpdates.composer.push(value);
        },
        setMetadataCount: (count: number) => {
          chromeUpdates.metadataCount.push(count);
        },
        setPrSummary: (summary: {
          additions?: number;
          deletions?: number;
          canOpenReview: boolean;
        }) => {
          chromeUpdates.prSummary.push({
            additions: summary.additions,
            deletions: summary.deletions,
            canOpenReview: summary.canOpenReview,
          });
        },
      }),
    },
    '~/composables/usePRCommitList': { usePRCommitList },
    '~/composables/usePRDetailSession': { usePRDetailSession },
    '~/utils/formatPageMetaDescription': { formatPageMetaDescription },
    '~/utils/handleRovingTablistKeydown': { handleRovingTablistKeydown },
    'virtual:auto': autoImports,
  },
  {
    useI18n: 'virtual:auto',
    useUserSession: 'virtual:auto',
    useUserSettings: 'virtual:auto',
    usePageMeta: 'virtual:auto',
    useDetailCompactHeader: 'virtual:auto',
  }
);

let dom: ReturnType<typeof createVueDom> | undefined;

beforeEach(() => {
  apiCalls = [];
  compactHeaderResets = 0;
  hideUnrequestedCopilotSetting.value = true;
  sessionUser.value = { login: 'viewer-user' };
  chromeUpdates.composer.length = 0;
  chromeUpdates.metadataCount.length = 0;
  chromeUpdates.prSummary.length = 0;
  latestHeaderProps = {};
  latestTimelineProps = {};
  latestTimelineEmit = null;
  latestMergeBoxProps = {};
  latestMergeBoxEmit = null;
  latestActionsProps = {};
  latestActionsEmit = null;
  latestModalProps = {};
  latestModalEmit = null;
  latestLabelsProps = {};
  latestAssigneesProps = {};
  latestMilestoneProps = {};
  latestReviewWorkspaceProps = null;
  latestReviewWorkspaceEmit = null;
  latestCommitListProps = {};
  apiHandler = async (call) => {
    if (call.url.endsWith('/timeline')) {
      return { timeline: [], pageInfo: { hasNextPage: false } };
    }
    if (call.url.endsWith('/permissions')) {
      return { push: true, canEditLabels: true, canEditAssignees: true, canEditMilestone: true };
    }
    if (call.url.endsWith('/reviewers')) {
      return emptySummary();
    }
    if (call.url.endsWith('/reviewers/candidates')) {
      return {
        query: '',
        items: [],
        users: [],
        teams: [],
        warnings: [],
        canRequestReviewers: true,
        canRequestCopilot: false,
      };
    }
    if (call.url.includes('/commits')) {
      return { items: [], pagination: { page: 1, perPage: 30, hasPrev: false, hasNext: false } };
    }
    return basePullRequest();
  };
});

afterEach(async () => {
  await dom?.cleanup();
  dom = undefined;
});

describe('PRDetail behavioral safety net', () => {
  test('hydrates unhydrated PR details, loads permissions/timeline/reviewers, and resets state on PR switch', async () => {
    const pr1TimelineDeferred = createDeferred<{
      timeline: PRTimelineItem[];
      pageInfo: { hasNextPage: boolean };
    }>();
    const pr1PermissionsDeferred = createDeferred<Record<string, boolean>>();

    apiHandler = async (call) => {
      if (call.url === '/api/pulls/acme/widgets/42' && call.method === 'GET') {
        return basePullRequest({
          number: 42,
          title: 'Hydrated PR #42',
          commits: 3,
          head: { ref: 'feat/42', sha: 'hydrated-sha-42' },
        });
      }
      if (call.url === '/api/pulls/acme/widgets/42/timeline') {
        return pr1TimelineDeferred.promise;
      }
      if (call.url === '/api/repos/acme/widgets/permissions') {
        return pr1PermissionsDeferred.promise;
      }
      if (call.url === '/api/pulls/acme/widgets/42/reviewers') {
        return emptySummary({
          items: [
            {
              key: 'user:alice',
              kind: 'user',
              login: 'alice',
              name: 'Alice',
              status: 'approved',
              reviewCount: 1,
              commentCount: 0,
              requested: false,
              removable: false,
            },
          ],
        });
      }
      if (call.url === '/api/pulls/acme/widgets/42/reviewers/candidates') {
        throw createFetchError('Candidate fetch failed');
      }
      if (call.url.includes('/commits')) {
        return { items: [], pagination: { page: 1, perPage: 30, hasPrev: false, hasNext: false } };
      }
      if (call.url === '/api/pulls/acme/other/99/timeline') {
        return {
          timeline: [{ kind: 'comment', id: 'c-99', body: 'PR 99 comment' }],
          pageInfo: { hasNextPage: false },
        };
      }
      if (call.url === '/api/repos/acme/other/permissions') {
        return { push: false, triage: false, canEditLabels: false };
      }
      if (call.url === '/api/pulls/acme/other/99/reviewers') {
        return emptySummary();
      }
      return {};
    };

    dom = createVueDom();
    const currentPr = ref<PullRequestDetailViewModel>({
      id: 42,
      number: 42,
      state: 'open',
      title: 'Stub PR #42',
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
      repository_url: 'https://api.github.com/repos/acme/widgets',
    });

    const { root } = dom.mount(
      defineComponent(() => () => h(PRDetail, { pullRequest: currentPr.value }))
    );
    await flushPromises();

    // Unhydrated PR triggered full detail fetch + reviewer summary
    expect(apiCalls.some((c) => c.url === '/api/pulls/acme/widgets/42')).toBe(true);
    expect(apiCalls.some((c) => c.url === '/api/pulls/acme/widgets/42/reviewers')).toBe(true);
    expect((latestHeaderProps.pullRequest as PullRequestDetailViewModel).title).toBe(
      'Hydrated PR #42'
    );

    // Populate PR-scoped state (permissions, commits tab, Copilot effort, reviewer picker + error, quick review, review workspace)
    pr1PermissionsDeferred.resolve({
      push: true,
      canEditLabels: true,
      canEditAssignees: true,
      canEditMilestone: true,
    });
    await flushPromises();
    expect(latestLabelsProps.canEditLabels).toBe(true);
    expect(latestAssigneesProps.canEditAssignees).toBe(true);
    expect(latestMilestoneProps.canEditMilestone).toBe(true);
    expect(latestActionsProps.canRequestReviewers).toBe(true);

    latestActionsEmit?.('open-commits');
    latestActionsEmit?.('update:copilot-review-effort', 'max');
    latestActionsEmit?.('review-submitted');
    latestActionsEmit?.('open-reviewers');
    await flushPromises();

    expect(
      root.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]?.getAttribute('aria-selected')
    ).toBe('true');
    expect(latestActionsProps.copilotReviewEffort).toBe('max');
    expect(latestMergeBoxProps.refreshVersion).toBe(1);
    expect(latestModalProps.isVisible).toBe(true);
    expect(latestActionsProps.reviewerError).toBe('Candidate fetch failed');
    expect(useModalState().openModalCount.value).toBe(1);

    latestActionsEmit?.('open-review');
    await flushPromises();
    expect(root.querySelector('.pr-review-workspace-stub')).not.toBeNull();

    // Switch to hydrated PR #99 before PR #42's timeline finishes
    const resetsBeforeSwitch = compactHeaderResets;
    currentPr.value = basePullRequest({
      id: 99,
      number: 99,
      title: 'Hydrated PR #99',
      repository_url: 'https://api.github.com/repos/acme/other',
      user: { login: 'viewer-user' },
    });
    await flushPromises();

    // Hydrated PR #99 skips /api/pulls/acme/other/99 detail fetch and resets all PR-scoped state
    expect(apiCalls.some((c) => c.url === '/api/pulls/acme/other/99')).toBe(false);
    expect(compactHeaderResets).toBeGreaterThan(resetsBeforeSwitch);
    expect(root.querySelector('.pr-review-workspace-stub')).toBeNull();
    expect(
      root.querySelectorAll<HTMLButtonElement>('[role="tab"]')[0]?.getAttribute('aria-selected')
    ).toBe('true');
    expect(latestModalProps.isVisible).toBe(false);
    expect(useModalState().openModalCount.value).toBe(0);
    expect(latestActionsProps.copilotReviewEffort).toBeUndefined();
    expect(latestActionsProps.reviewerError).toBe('');
    expect(latestMergeBoxProps.refreshVersion).toBe(0);
    expect(latestLabelsProps.canEditLabels).toBe(false);
    expect(latestAssigneesProps.canEditAssignees).toBe(false);
    expect(latestMilestoneProps.canEditMilestone).toBe(false);
    // Author fallback grants canManageState even without repo triage permissions
    expect(latestActionsProps.canManageState).toBe(true);
    expect(latestActionsProps.canManageItemState).toBe(false);

    // Late PR #42 timeline resolution must not overwrite PR #99 timeline
    pr1TimelineDeferred.resolve({
      timeline: [{ kind: 'comment', id: 'c-42-stale', body: 'Stale PR 42 comment' }],
      pageInfo: { hasNextPage: true },
    });
    await flushPromises();

    expect((latestTimelineProps.timeline as PRTimelineItem[]).map((item) => item.id)).toEqual([
      'c-99',
    ]);
    expect(latestTimelineProps.hasNextPage).toBe(false);
    expect(root.querySelector('.pr-detail__error')).toBeNull();
  });

  test('manages reviewer picker lifecycle, Copilot Review Effort request, re-request, removal, and error recovery', async () => {
    hideUnrequestedCopilotSetting.value = false;
    const copilotCandidate: PRReviewerCandidate = {
      key: 'user:copilot',
      kind: 'user',
      login: 'Copilot',
      name: 'Copilot',
      requested: false,
    };
    const aliceSummary: PRReviewerSummaryItem = {
      key: 'user:alice',
      kind: 'user',
      login: 'alice',
      name: 'Alice',
      status: 'requested',
      reviewCount: 0,
      commentCount: 0,
      requested: true,
      removable: true,
    };
    const bobSummary: PRReviewerSummaryItem = {
      key: 'user:bob',
      kind: 'user',
      login: 'bob',
      name: 'Bob',
      status: 'commented',
      reviewCount: 1,
      commentCount: 0,
      requested: false,
      removable: false,
    };

    let shouldFailRequest = false;
    apiHandler = async (call) => {
      if (call.url === '/api/pulls/acme/widgets/42/timeline') {
        return { timeline: [], pageInfo: { hasNextPage: false } };
      }
      if (call.url === '/api/repos/acme/widgets/permissions') {
        return { push: true };
      }
      if (call.url === '/api/pulls/acme/widgets/42/reviewers' && call.method === 'GET') {
        return emptySummary({
          canRequestCopilot: true,
          items: [aliceSummary, bobSummary],
        });
      }
      if (call.url === '/api/pulls/acme/widgets/42/reviewers/candidates') {
        return {
          query: '',
          items: [copilotCandidate],
          users: [copilotCandidate],
          teams: [],
          warnings: [],
          canRequestReviewers: true,
          canRequestCopilot: true,
          copilotReviewEfforts: ['lite', 'balanced', 'max'] as CopilotReviewEffort[],
        };
      }
      if (call.url === '/api/repos/acme/widgets/pulls/42/reviewers' && call.method === 'POST') {
        if (shouldFailRequest) {
          throw createFetchError('Copilot quota exceeded');
        }
        return {
          pullRequest: { requested_reviewers: [{ login: 'Copilot' }] },
          reviewers: emptySummary({
            canRequestCopilot: true,
            items: [
              aliceSummary,
              bobSummary,
              {
                key: 'user:copilot',
                kind: 'user',
                login: 'Copilot',
                name: 'Copilot',
                status: 'requested',
                reviewCount: 0,
                commentCount: 0,
                requested: true,
                removable: true,
                copilotReviewEffort: 'max',
              },
            ],
          }),
        };
      }
      if (call.url === '/api/repos/acme/widgets/pulls/42/reviewers' && call.method === 'DELETE') {
        return {
          pullRequest: { requested_reviewers: [] },
          reviewers: emptySummary({
            canRequestCopilot: true,
            items: [bobSummary],
          }),
        };
      }
      return {};
    };

    dom = createVueDom();
    dom.mount(defineComponent(() => () => h(PRDetail, { pullRequest: basePullRequest() })));
    await flushPromises();

    // Select Copilot Review Effort = 'max' from PRActions
    latestActionsEmit?.('update:copilot-review-effort', 'max');
    await flushPromises();
    expect(latestActionsProps.copilotReviewEffort).toBe('max');

    // Open reviewer picker -> registers modal and fetches candidates
    latestActionsEmit?.('open-reviewers');
    await flushPromises();
    expect(useModalState().openModalCount.value).toBe(1);
    expect(useModalState().isAnyModalOpen.value).toBe(true);
    expect(latestModalProps.isVisible).toBe(true);
    expect(latestModalProps.candidates).toEqual([copilotCandidate]);
    expect(latestActionsProps.copilotReviewEfforts).toEqual(['lite', 'balanced', 'max']);

    // Submit Copilot reviewer selection -> sends copilotReviewEffort: 'max'
    latestModalEmit?.('submit', { reviewers: ['Copilot'] } satisfies PRReviewerMutationPayload);
    await flushPromises();

    const postCall = apiCalls.find(
      (c) => c.url === '/api/repos/acme/widgets/pulls/42/reviewers' && c.method === 'POST'
    );
    expect(postCall?.body).toEqual({
      reviewers: ['Copilot'],
      copilotReviewEffort: 'max',
    });
    expect(latestModalProps.isVisible).toBe(false);
    expect(useModalState().openModalCount.value).toBe(0);
    expect(useModalState().isAnyModalOpen.value).toBe(false);

    // Remove removable reviewer -> DELETE request updates summary
    latestActionsEmit?.('remove-reviewer', aliceSummary);
    await flushPromises();
    const deleteCall = apiCalls.find(
      (c) => c.url === '/api/repos/acme/widgets/pulls/42/reviewers' && c.method === 'DELETE'
    );
    expect(deleteCall?.body).toEqual({ reviewers: ['alice'] });
    expect(
      (latestActionsProps.reviewers as PRReviewersSummary).items.map((item) => item.login)
    ).toEqual(['bob']);

    // Re-request non-requested reviewer with failure -> recovers by reloading summary + candidates and preserves error
    shouldFailRequest = true;
    const summaryCallsBefore = apiCalls.filter(
      (c) => c.url === '/api/pulls/acme/widgets/42/reviewers'
    ).length;
    const candidateCallsBefore = apiCalls.filter(
      (c) => c.url === '/api/pulls/acme/widgets/42/reviewers/candidates'
    ).length;

    latestActionsEmit?.('request-reviewer', bobSummary);
    await flushPromises();

    expect(
      apiCalls.filter((c) => c.url === '/api/pulls/acme/widgets/42/reviewers').length
    ).toBeGreaterThan(summaryCallsBefore);
    expect(
      apiCalls.filter((c) => c.url === '/api/pulls/acme/widgets/42/reviewers/candidates').length
    ).toBeGreaterThan(candidateCallsBefore);
    expect(latestActionsProps.reviewerError).toBe('Copilot quota exceeded');
  });

  test('paginates PR timeline and resolves/unresolves review threads with error handling', async () => {
    let timelineFetchCount = 0;
    let shouldFailResolve = false;

    apiHandler = async (call) => {
      if (call.url === '/api/pulls/acme/widgets/42/timeline') {
        const page = Number(call.query?.page ?? 1);
        if (page === 1) {
          timelineFetchCount += 1;
          return {
            timeline: [{ kind: 'comment', id: `p1-${timelineFetchCount}`, body: 'Page 1' }],
            pageInfo: { hasNextPage: true },
          };
        }
        return {
          timeline: [{ kind: 'comment', id: 'p2-1', body: 'Page 2' }],
          pageInfo: { hasNextPage: false },
        };
      }
      if (call.url === '/api/repos/acme/widgets/permissions') return {};
      if (call.url === '/api/pulls/acme/widgets/42/reviewers') return emptySummary();
      if (call.url === '/api/repos/acme/widgets/pulls/42/review-threads/PRRT_123/resolve') {
        if (shouldFailResolve) {
          throw createFetchError('Cannot resolve thread');
        }
        return { ok: true };
      }
      return {};
    };

    dom = createVueDom();
    const { root } = dom.mount(
      defineComponent(() => () => h(PRDetail, { pullRequest: basePullRequest() }))
    );
    await flushPromises();

    expect((latestTimelineProps.timeline as PRTimelineItem[]).map((i) => i.id)).toEqual(['p1-1']);
    expect(latestTimelineProps.hasNextPage).toBe(true);

    // Load page 2 -> appends items and updates hasNextPage
    latestTimelineEmit?.('load-more');
    await flushPromises();
    expect((latestTimelineProps.timeline as PRTimelineItem[]).map((i) => i.id)).toEqual([
      'p1-1',
      'p2-1',
    ]);
    expect(latestTimelineProps.hasNextPage).toBe(false);

    // Resolve review thread -> POSTs and reloads timeline page 1
    latestTimelineEmit?.('toggle-review-thread', 'PRRT_123', true);
    await flushPromises();

    const resolveCall = apiCalls.find(
      (c) => c.url === '/api/repos/acme/widgets/pulls/42/review-threads/PRRT_123/resolve'
    );
    expect(resolveCall?.method).toBe('POST');
    expect(resolveCall?.body).toEqual({ resolved: true });
    expect((latestTimelineProps.timeline as PRTimelineItem[]).map((i) => i.id)).toEqual(['p1-2']);
    expect(latestTimelineProps.resolvingReviewThreadId).toBeNull();

    // Failure surfaces detailError alert
    shouldFailResolve = true;
    latestTimelineEmit?.('toggle-review-thread', 'PRRT_123', false);
    await flushPromises();
    expect(root.querySelector('.pr-detail__error-text')?.textContent).toBe('Cannot resolve thread');
    expect(latestTimelineProps.resolvingReviewThreadId).toBeNull();
  });

  test('passes terminal Merge Box status for merged/closed PRs and null for open PRs', async () => {
    dom = createVueDom();
    const currentPr = ref<PullRequestDetailViewModel>(basePullRequest());
    dom.mount(defineComponent(() => () => h(PRDetail, { pullRequest: currentPr.value })));
    await flushPromises();

    expect(latestMergeBoxProps.initialStatus).toBeNull();

    // Merged PR
    currentPr.value = basePullRequest({
      number: 43,
      state: 'closed',
      merged: true,
      merged_at: '2026-12-03T12:00:00Z',
      merged_by: {
        login: 'maintainer',
        avatar_url: 'https://avatars.example/maintainer',
        html_url: 'https://github.com/maintainer',
      },
      merge_commit_sha: 'merge-sha-43',
      base: { ref: 'main', sha: 'base-sha-43' },
      head: { ref: 'feat/43', sha: 'head-sha-43' },
    });
    await flushPromises();

    expect(latestMergeBoxProps.initialStatus as PRMergeStatus).toEqual({
      state: 'merged',
      merged: true,
      mergedAt: '2026-12-03T12:00:00Z',
      mergedBy: {
        login: 'maintainer',
        avatarUrl: 'https://avatars.example/maintainer',
        htmlUrl: 'https://github.com/maintainer',
      },
      mergeCommitSha: 'merge-sha-43',
      mergeableState: null,
      mergeable: null,
      autoMerge: false,
      draft: false,
      reviewDecision: 'none',
      reviewSummary: { approved: 0, changesRequested: 0 },
      checkRollup: null,
      headSha: 'head-sha-43',
      headBranch: null,
      viewerCanMerge: false,
      behindBy: null,
      baseRef: 'main',
      baseSha: 'base-sha-43',
      viewerCanWriteHead: false,
    });

    // Closed unmerged PR
    currentPr.value = basePullRequest({
      number: 44,
      state: 'closed',
      merged: false,
      merged_at: null,
      draft: true,
    });
    await flushPromises();

    expect((latestMergeBoxProps.initialStatus as PRMergeStatus).state).toBe('closed');
    expect((latestMergeBoxProps.initialStatus as PRMergeStatus).merged).toBe(false);
    expect((latestMergeBoxProps.initialStatus as PRMergeStatus).draft).toBe(true);
  });

  test('toggles PR Review Workspace and Conversation/Commits panels', async () => {
    dom = createVueDom();
    const reviewActiveChanges: boolean[] = [];
    const { root } = dom.mount(
      defineComponent(
        () => () =>
          h(PRDetail, {
            pullRequest: basePullRequest(),
            'onUpdate:reviewActive': (active: boolean) => reviewActiveChanges.push(active),
          })
      )
    );
    await flushPromises();

    // Open commits panel via PRActions -> loads commits endpoint
    latestActionsEmit?.('open-commits');
    await flushPromises();
    expect(apiCalls.some((c) => c.url.includes('/api/pulls/acme/widgets/42/commits'))).toBe(true);
    expect(latestCommitListProps.items).toEqual([]);

    // Open PR Review Workspace
    latestActionsEmit?.('open-review');
    await flushPromises();
    expect(root.querySelector('.pr-review-workspace-stub')).not.toBeNull();
    expect(latestReviewWorkspaceProps?.pullNumber).toBe(42);
    expect(reviewActiveChanges.at(-1)).toBe(true);

    // Close PR Review Workspace
    latestReviewWorkspaceEmit?.('close');
    await flushPromises();
    expect(root.querySelector('.pr-review-workspace-stub')).toBeNull();
    expect(reviewActiveChanges.at(-1)).toBe(false);
  });

  test('refreshes PR details, timeline, merge box version, and reviewer summary on quick review and branch updates', async () => {
    dom = createVueDom();
    dom.mount(defineComponent(() => () => h(PRDetail, { pullRequest: basePullRequest() })));
    await flushPromises();

    expect(latestMergeBoxProps.refreshVersion).toBe(0);
    const reviewerCallsBefore = apiCalls.filter(
      (c) => c.url === '/api/pulls/acme/widgets/42/reviewers'
    ).length;
    const timelineCallsBefore = apiCalls.filter(
      (c) => c.url === '/api/pulls/acme/widgets/42/timeline'
    ).length;

    latestActionsEmit?.('review-submitted');
    await flushPromises();

    expect(latestMergeBoxProps.refreshVersion).toBe(1);
    expect(
      apiCalls.filter((c) => c.url === '/api/pulls/acme/widgets/42/reviewers').length
    ).toBeGreaterThan(reviewerCallsBefore);
    expect(
      apiCalls.filter((c) => c.url === '/api/pulls/acme/widgets/42/timeline').length
    ).toBeGreaterThan(timelineCallsBefore);

    // Merge Box merged event triggers detail + timeline refresh
    const detailCallsBefore = apiCalls.filter((c) => c.url === '/api/pulls/acme/widgets/42').length;
    latestMergeBoxEmit?.('merged');
    await flushPromises();
    expect(apiCalls.filter((c) => c.url === '/api/pulls/acme/widgets/42').length).toBeGreaterThan(
      detailCallsBefore
    );
  });

  test('inherits Copilot Review Effort from reviewer summary, supports team reviewers, auto-closes unavailable picker, and closes modal on unmount', async () => {
    hideUnrequestedCopilotSetting.value = true;
    const teamSummary: PRReviewerSummaryItem = {
      key: 'team:maintainers',
      kind: 'team',
      slug: 'maintainers',
      name: 'Maintainers',
      status: 'commented',
      reviewCount: 1,
      commentCount: 0,
      requested: false,
      removable: true,
    };
    let candidatesCanRequestReviewers = true;
    let candidatesCanRequestCopilot = false;

    apiHandler = async (call) => {
      if (call.url.endsWith('/timeline')) {
        return { timeline: [], pageInfo: { hasNextPage: false } };
      }
      if (call.url.endsWith('/permissions')) {
        return { push: true };
      }
      if (call.url.endsWith('/reviewers') && call.method === 'GET') {
        return emptySummary({
          canRequestCopilot: true,
          items: [
            teamSummary,
            {
              key: 'user:copilot',
              kind: 'user',
              login: 'Copilot',
              name: 'Copilot',
              status: 'commented',
              reviewCount: 1,
              commentCount: 0,
              requested: false,
              removable: false,
              copilotReviewEffort: 'balanced',
            },
          ],
        });
      }
      if (call.url.endsWith('/reviewers/candidates')) {
        return {
          query: '',
          items: [],
          users: [],
          teams: [],
          warnings: [],
          canRequestReviewers: candidatesCanRequestReviewers,
          canRequestCopilot: candidatesCanRequestCopilot,
        };
      }
      if (call.url.endsWith('/reviewers') && (call.method === 'POST' || call.method === 'DELETE')) {
        return { pullRequest: {}, reviewers: emptySummary({ items: [teamSummary] }) };
      }
      return {};
    };

    dom = createVueDom();
    dom.mount(defineComponent(() => () => h(PRDetail, { pullRequest: basePullRequest() })));
    await flushPromises();

    // Effort inherits from Copilot summary item when not overridden
    expect(latestActionsProps.copilotReviewEffort).toBe('balanced');

    // Re-request & remove team reviewer send teamReviewers slug payload
    latestActionsEmit?.('request-reviewer', teamSummary);
    await flushPromises();
    expect(apiCalls.find((c) => c.url.endsWith('/reviewers') && c.method === 'POST')?.body).toEqual(
      { teamReviewers: ['maintainers'] }
    );

    latestActionsEmit?.('remove-reviewer', teamSummary);
    await flushPromises();
    expect(
      apiCalls.find((c) => c.url.endsWith('/reviewers') && c.method === 'DELETE')?.body
    ).toEqual({ teamReviewers: ['maintainers'] });

    // Open picker when server responds that neither reviewers nor Copilot are available -> auto-closes
    candidatesCanRequestReviewers = false;
    candidatesCanRequestCopilot = false;
    latestActionsEmit?.('open-reviewers');
    await flushPromises();
    expect(latestModalProps.isVisible).toBe(false);
    expect(useModalState().openModalCount.value).toBe(0);
    expect(useModalState().isAnyModalOpen.value).toBe(false);

    // Reopen when available and unmount while open -> closeModal runs on cleanup
    candidatesCanRequestReviewers = true;
    await dom.cleanup();
    dom = createVueDom();
    const secondMount = dom.mount(
      defineComponent(() => () => h(PRDetail, { pullRequest: basePullRequest() }))
    );
    await flushPromises();
    latestActionsEmit?.('open-reviewers');
    await flushPromises();
    expect(latestModalProps.isVisible).toBe(true);
    expect(useModalState().openModalCount.value).toBe(1);

    secondMount.unmount();
    await nextTick();
    expect(useModalState().openModalCount.value).toBe(0);
    expect(useModalState().isAnyModalOpen.value).toBe(false);
  });

  test('surfaces detail hydration errors and reviewer summary fallback warnings without losing base PR', async () => {
    apiHandler = async (call) => {
      if (call.url === '/api/pulls/acme/widgets/42' && call.method === 'GET') {
        throw createFetchError('PR load failed');
      }
      if (call.url === '/api/pulls/acme/widgets/50/reviewers' && call.method === 'GET') {
        throw createFetchError('Reviewer summary failed');
      }
      if (call.url.endsWith('/timeline')) {
        return { timeline: [], pageInfo: { hasNextPage: false } };
      }
      if (call.url.endsWith('/permissions')) return {};
      return {};
    };

    dom = createVueDom();
    const currentPr = ref<PullRequestDetailViewModel>({
      id: 42,
      number: 42,
      state: 'open',
      title: 'Stub PR #42',
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
      repository_url: 'https://api.github.com/repos/acme/widgets',
    });

    const { root } = dom.mount(
      defineComponent(() => () => h(PRDetail, { pullRequest: currentPr.value }))
    );
    await flushPromises();

    expect(root.querySelector('.pr-detail__error-text')?.textContent).toBe('PR load failed');
    expect((latestHeaderProps.pullRequest as PullRequestDetailViewModel).title).toBe('Stub PR #42');

    // Switch to hydrated PR #50 where reviewer summary fails -> clears detailError and sets reviewer warning
    currentPr.value = basePullRequest({ id: 50, number: 50, title: 'Hydrated PR #50' });
    await flushPromises();

    expect(root.querySelector('.pr-detail__error')).toBeNull();
    expect((latestActionsProps.reviewers as PRReviewersSummary).warnings).toEqual([
      { source: 'reviewer-summary', message: 'Reviewer summary failed' },
    ]);
  });

  test('prevents overlapping review-thread resolution requests while one is in flight', async () => {
    const resolveDeferred = createDeferred<{ ok: boolean }>();
    apiHandler = async (call) => {
      if (call.url.endsWith('/timeline')) {
        return { timeline: [], pageInfo: { hasNextPage: false } };
      }
      if (call.url.endsWith('/permissions')) return {};
      if (call.url.endsWith('/reviewers')) return emptySummary();
      if (call.url.includes('/review-threads/')) {
        return resolveDeferred.promise;
      }
      return {};
    };

    dom = createVueDom();
    dom.mount(defineComponent(() => () => h(PRDetail, { pullRequest: basePullRequest() })));
    await flushPromises();

    latestTimelineEmit?.('toggle-review-thread', 'PRRT_1', true);
    await nextTick();
    expect(latestTimelineProps.resolvingReviewThreadId).toBe('PRRT_1');

    // Second toggle while in-flight is ignored
    latestTimelineEmit?.('toggle-review-thread', 'PRRT_2', true);
    await nextTick();
    expect(apiCalls.filter((c) => c.url.includes('/review-threads/'))).toHaveLength(1);

    resolveDeferred.resolve({ ok: true });
    await flushPromises();
    expect(latestTimelineProps.resolvingReviewThreadId).toBeNull();
  });
});
