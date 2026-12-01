import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

import { defineComponent, h, nextTick, ref } from 'vue';

import * as githubSearchSyntax from '../shared/utils/github-search-syntax';
import { compileVue } from './helpers/compile-vue';
import { createVueDom } from './helpers/vue-dom';

void mock.module('#shared/utils/github-search-syntax', () => githubSearchSyntax);

const repoIssuePrSearchQuery = await import('../app/utils/repoIssuePrSearchQuery');

const i18n = {
  useI18n: () => ({
    t: (key: string) => key,
    locale: ref('en'),
  }),
};

const compactCount = {
  useCompactCount: () => ({
    compact: (value: number) => String(value),
    exact: (value: number) => String(value),
  }),
};

const iconStub = defineComponent({
  setup: () => () => h('span', { class: 'icon-stub' }),
});

const dropdownStub = defineComponent({
  props: {
    modelValue: { type: String, default: '' },
    options: { type: Array, default: () => [] },
    placeholder: { type: String, default: '' },
    disabled: { type: Boolean, default: false },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h(
        'button',
        {
          type: 'button',
          class: 'dropdown-stub',
          'data-model-value': props.modelValue,
          'data-options-count': String(props.options.length),
          disabled: props.disabled,
          onClick: () => emit('update:modelValue', 'comments-desc'),
        },
        props.modelValue || props.placeholder
      );
  },
});

const buttonStub = defineComponent({
  props: {
    variant: { type: String, default: 'primary' },
    size: { type: String, default: 'normal' },
  },
  setup(_, { slots, attrs }) {
    return () => h('button', { type: 'button', ...attrs }, slots.default?.());
  },
});

const RepoIssuePrSearchBar = await compileVue(
  'app/components/dashboard/detail/RepoIssuePrSearchBar.vue',
  {
    '@lucide/vue': {
      ArrowUpDownIcon: iconStub,
      CornerDownLeftIcon: iconStub,
      MilestoneIcon: iconStub,
      SearchIcon: iconStub,
      XIcon: iconStub,
    },
    '~/components/ui/FilterDropdown.vue': { default: dropdownStub },
    '~/utils/repoIssuePrSearchQuery': repoIssuePrSearchQuery,
    'virtual:i18n': i18n,
    'virtual:compact': compactCount,
  },
  {
    useI18n: 'virtual:i18n',
    useCompactCount: 'virtual:compact',
  }
);

const RepoIssuePrList = await compileVue(
  'app/components/dashboard/detail/RepoIssuePrList.vue',
  {
    '@lucide/vue': {
      TriangleExclamationPointIcon: iconStub,
      LoaderCircleIcon: iconStub,
    },
    '~/components/dashboard/IssuePrNotificationItem.vue': { default: iconStub },
    '~/components/ui/Button.vue': { default: buttonStub },
    'virtual:i18n': i18n,
  },
  {
    useI18n: 'virtual:i18n',
  }
);

describe('RepoIssuePrSearchBar', () => {
  let dom: ReturnType<typeof createVueDom>;

  beforeEach(() => {
    dom = createVueDom();
  });

  afterEach(async () => {
    await dom.cleanup();
  });

  test('submits explicitly on form submit and marks unsaved drafts dirty', async () => {
    const submitted: string[] = [];
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(RepoIssuePrSearchBar, {
            kind: 'issues',
            query: '',
            sort: 'updated-desc',
            onSubmit: (value: string) => submitted.push(value),
          }),
      })
    );

    const input = view.root.querySelector('input[type="search"]') as HTMLInputElement;
    const submitBtn = view.root.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submitBtn.classList.contains('repo-issue-pr-search__submit--dirty')).toBe(false);

    input.value = '  label:bug author:octocat  ';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await nextTick();

    expect(submitted).toEqual([]);
    expect(submitBtn.classList.contains('repo-issue-pr-search__submit--dirty')).toBe(true);

    const form = view.root.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await nextTick();

    expect(submitted).toEqual(['label:bug author:octocat']);
    view.unmount();
  });

  test('clears draft locally without emitting clear, and emits clear when a search is active', async () => {
    let clears = 0;
    const activeQuery = ref('');

    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(RepoIssuePrSearchBar, {
            kind: 'pulls',
            query: activeQuery.value,
            sort: 'updated-desc',
            totalCount: 14,
            onClear: () => {
              clears += 1;
            },
          }),
      })
    );

    const input = view.root.querySelector('input[type="search"]') as HTMLInputElement;
    input.value = 'draft only';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await nextTick();

    const clearBtn = view.root.querySelector('.repo-issue-pr-search__clear') as HTMLButtonElement;
    clearBtn.click();
    await nextTick();

    expect(input.value).toBe('');
    expect(clears).toBe(0);

    activeQuery.value = 'author:alice';
    await nextTick();

    expect(view.root.querySelector('.repo-issue-pr-search__count')?.textContent?.trim()).toBe('14');
    (view.root.querySelector('.repo-issue-pr-search__clear') as HTMLButtonElement).click();
    await nextTick();

    expect(clears).toBe(1);
    view.unmount();
  });

  test('shows an inline syntax error and blocks submit on unclosed quotes', async () => {
    const submitted: string[] = [];
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(RepoIssuePrSearchBar, {
            kind: 'issues',
            query: '',
            sort: 'updated-desc',
            onSubmit: (value: string) => submitted.push(value),
          }),
      })
    );

    const input = view.root.querySelector('input[type="search"]') as HTMLInputElement;
    input.value = 'label:"good first';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await nextTick();

    const alert = view.root.querySelector('[role="alert"]');
    expect(alert?.textContent?.trim()).toBe(
      'dashboard.tabsSettings.syntaxDiagnostic.unclosed-quote'
    );

    const form = view.root.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await nextTick();

    expect(submitted).toEqual([]);
    view.unmount();
  });

  test('reflects sort override state and emits normalized sort selection', async () => {
    const sorts: string[] = [];
    const sortOverridden = ref(false);

    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(RepoIssuePrSearchBar, {
            kind: 'issues',
            query: '',
            sort: 'updated-desc',
            sortOverridden: sortOverridden.value,
            'onUpdate:sort': (value: string) => sorts.push(value),
          }),
      })
    );

    const sortWrap = view.root.querySelector('.repo-issue-pr-search__sort') as HTMLElement;
    const dropdown = view.root.querySelector('.dropdown-stub') as HTMLButtonElement;

    // 5 sort presets + 1 separator = 6 items
    expect(dropdown.getAttribute('data-options-count')).toBe('6');
    expect(dropdown.getAttribute('data-model-value')).toBe('updated-desc');
    expect(sortWrap.classList.contains('repo-issue-pr-search__sort--overridden')).toBe(false);

    sortOverridden.value = true;
    await nextTick();

    expect(dropdown.getAttribute('data-model-value')).toBe('');
    expect(sortWrap.classList.contains('repo-issue-pr-search__sort--overridden')).toBe(true);

    dropdown.click();
    await nextTick();
    expect(sorts).toEqual(['comments-desc']);
    view.unmount();
  });

  test('resets an unsaved draft when switching between issues and pulls', async () => {
    const kind = ref<'issues' | 'pulls'>('issues');
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(RepoIssuePrSearchBar, {
            kind: kind.value,
            query: '',
            sort: 'updated-desc',
          }),
      })
    );

    const input = view.root.querySelector('input[type="search"]') as HTMLInputElement;
    input.value = 'unsaved draft';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await nextTick();
    expect(input.value).toBe('unsaved draft');

    kind.value = 'pulls';
    await nextTick();
    expect(input.value).toBe('');
    view.unmount();
  });
});

describe('RepoIssuePrList empty search state', () => {
  let dom: ReturnType<typeof createVueDom>;

  beforeEach(() => {
    dom = createVueDom();
  });

  afterEach(async () => {
    await dom.cleanup();
  });

  test('shows a clear-search button only when an active search has zero results', async () => {
    let cleared = 0;
    const hasActiveSearch = ref(false);

    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(RepoIssuePrList, {
            kind: 'issues',
            items: [],
            loading: false,
            error: '',
            emptyMessage: 'No results',
            hasActiveSearch: hasActiveSearch.value,
            onClearSearch: () => {
              cleared += 1;
            },
          }),
      })
    );

    expect(view.root.querySelector('button')).toBeNull();

    hasActiveSearch.value = true;
    await nextTick();

    const clearBtn = view.root.querySelector('button') as HTMLButtonElement;
    expect(clearBtn).not.toBeNull();
    clearBtn.click();
    await nextTick();

    expect(cleared).toBe(1);
    view.unmount();
  });

  test('renders a milestones entry link next to sort controls when milestonesTo is provided', async () => {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(RepoIssuePrSearchBar, {
            kind: 'pulls',
            query: '',
            sort: 'updated-desc',
            loading: false,
            milestonesTo: '/dashboard/milestones?repo=acme/widgets',
          }),
      })
    );
    await nextTick();

    const link = view.root.querySelector('[data-testid="repo-milestones-entry"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain('repoDetail.milestones');
    view.unmount();
  });
});
