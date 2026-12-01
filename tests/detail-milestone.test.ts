import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { defineComponent, h, nextTick, ref } from 'vue';

import { getFetchErrorMessage } from '../app/utils/getFetchErrorMessage';
import { resolveNavigationEntryRoute } from '../app/utils/navigationEntryRouting';
import type {
  RepositoryMilestone,
  RepositoryMilestoneListResponse,
} from '../shared/types/milestones';
import * as milestoneUtils from '../shared/utils/milestones';
import { compileVue } from './helpers/compile-vue';
import { createVueDom } from './helpers/vue-dom';

const iconStub = defineComponent({
  setup: () => () => h('svg', { class: 'icon-stub' }),
});

const scrollAreaStub = defineComponent({
  setup(_, { slots, attrs }) {
    return () => h('div', attrs, slots.default?.());
  },
});

interface ApiCall {
  url: string;
  method: string;
  query?: Record<string, unknown>;
  body?: unknown;
}

const apiCalls: ApiCall[] = [];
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
  id: 10,
  number: 4,
  title: 'v1.4.0',
  description: 'Release milestone',
  state: 'open',
  open_issues: 2,
  closed_issues: 6,
  due_on: '2026-12-20T00:00:00Z',
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-30T12:00:00Z',
  closed_at: null,
  html_url: 'https://github.com/acme/widgets/milestone/4',
  ...overrides,
});

const autoImports = {
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
    locale: ref('en'),
  }),
  useLocalePath: () => (target: { path: string; query?: Record<string, string> } | string) => {
    if (typeof target === 'string') return target;
    const qs = target.query ? new URLSearchParams(target.query).toString() : '';
    return qs ? `${target.path}?${qs}` : target.path;
  },
  useGitPulseApiFetch: () => apiFetch,
  useModalLifecycle: () => ({ handleKeydown: () => {} }),
  useModalState: () => ({ openModal: () => {}, closeModal: () => {} }),
  resolveNavigationEntryRoute,
  getFetchErrorMessage,
};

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

const DetailMilestone = await compileVue(
  'app/components/dashboard/detail/DetailMilestone.vue',
  {
    '@lucide/vue': iconProxy,
    '#shared/utils/milestones': milestoneUtils,
    '~/components/dashboard/ConfirmModal.vue': { default: ConfirmModal },
    '~/components/dashboard/milestones/MilestoneProgressBar.vue': { default: MilestoneProgressBar },
    'virtual:auto': autoImports,
  },
  {
    useI18n: 'virtual:auto',
    useLocalePath: 'virtual:auto',
    useGitPulseApiFetch: 'virtual:auto',
    resolveNavigationEntryRoute: 'virtual:auto',
    getFetchErrorMessage: 'virtual:auto',
  }
);

const flush = async () => {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};

describe('DetailMilestone sidebar card + Metadata Editor Modal', () => {
  let dom: ReturnType<typeof createVueDom>;

  beforeEach(() => {
    dom = createVueDom();
    apiCalls.length = 0;
  });

  afterEach(async () => {
    await dom.cleanup();
  });

  test('renders attached milestone title link + mini progress bar, and empty state when unassigned', async () => {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h('div', [
            h(
              DetailMilestone,
              {
                milestone: sampleMilestone({
                  number: 4,
                  title: 'v1.4.0',
                  open_issues: 2,
                  closed_issues: 6,
                }),
                canEditMilestone: false,
                repoInfo: { owner: 'acme', repo: 'widgets' },
                number: 42,
              },
              undefined
            ),
            h(DetailMilestone, {
              milestone: null,
              canEditMilestone: false,
              repoInfo: { owner: 'acme', repo: 'widgets' },
              number: 42,
            }),
          ]),
      })
    );

    await flush();
    const titleLink = view.root.querySelector('.detail-milestone__link');
    expect(titleLink?.textContent?.trim()).toBe('v1.4.0');
    expect(titleLink?.getAttribute('to')).toBe(
      '/dashboard/milestones?repo=acme%2Fwidgets&milestone=4'
    );
    expect(view.root.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(
      '75'
    );
    expect(view.root.textContent).toContain('detailMilestone.empty');
  });

  test('fetches open milestones, retains currently assigned closed milestone, saves selection, and clears to null', async () => {
    const closedAssigned = sampleMilestone({
      id: 1,
      number: 2,
      title: 'v1.0.0',
      state: 'closed',
    });
    const openMilestone = sampleMilestone({
      id: 2,
      number: 7,
      title: 'v1.5.0',
      state: 'open',
    });

    apiHandler = async ({ url, method, body }) => {
      if (url.endsWith('/milestones') && method === 'GET') {
        return {
          items: [openMilestone],
          pagination: {
            page: 1,
            perPage: 100,
            hasPrev: false,
            hasNext: false,
            totalCount: 1,
            totalPages: 1,
          },
        } satisfies RepositoryMilestoneListResponse;
      }
      if (url.endsWith('/issues/42/milestone') && method === 'PATCH') {
        const milestoneNum = (body as { milestone: number | null }).milestone;
        return {
          milestone: milestoneNum === 7 ? openMilestone : null,
        };
      }
      return {};
    };

    const emitted: Array<RepositoryMilestone | null> = [];
    const currentMilestone = ref<RepositoryMilestone | null>(closedAssigned);

    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(DetailMilestone, {
            milestone: currentMilestone.value,
            canEditMilestone: true,
            repoInfo: { owner: 'acme', repo: 'widgets' },
            number: 42,
            'onUpdate:milestone': (next: RepositoryMilestone | null) => {
              emitted.push(next);
              currentMilestone.value = next;
            },
          }),
      })
    );
    await flush();

    // Open modal
    (view.root.querySelector('[data-testid="edit-milestone-btn"]') as HTMLButtonElement).click();
    await flush();

    expect(
      apiCalls.some(
        (c) => c.url === '/api/repos/acme/widgets/milestones' && c.query?.state === 'open'
      )
    ).toBe(true);

    // Both the closed currently-assigned milestone and open milestone + "No milestone" are present
    const radios = Array.from(
      dom.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')
    );
    expect(radios.map((radio) => radio.value)).toEqual(['', '2', '7']);
    const manageLink = dom.document.querySelector('.detail-milestone__manage-link');
    expect(manageLink?.textContent?.trim()).toBe('detailMilestone.manageLink');
    expect(manageLink?.getAttribute('to')).toBe('/dashboard/milestones?repo=acme%2Fwidgets');

    // Select open milestone #7 and save
    radios[2]!.checked = true;
    radios[2]!.dispatchEvent(new dom.window.Event('change'));
    await flush();
    (dom.document.querySelector('.label-btn-save') as HTMLButtonElement).click();
    await flush();

    expect(
      apiCalls.some(
        (c) => c.method === 'PATCH' && (c.body as { milestone: number | null }).milestone === 7
      )
    ).toBe(true);
    expect(emitted[0]?.number).toBe(7);

    // Reopen modal, choose "No milestone" (''), and save -> clears to null
    (view.root.querySelector('[data-testid="edit-milestone-btn"]') as HTMLButtonElement).click();
    await flush();
    const radios2 = Array.from(
      dom.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')
    );
    radios2[0]!.checked = true;
    radios2[0]!.dispatchEvent(new dom.window.Event('change'));
    await flush();
    (dom.document.querySelector('.label-btn-save') as HTMLButtonElement).click();
    await flush();

    expect(
      apiCalls.some(
        (c) => c.method === 'PATCH' && (c.body as { milestone: number | null }).milestone === null
      )
    ).toBe(true);
    expect(emitted[1]).toBeNull();
  });
});
