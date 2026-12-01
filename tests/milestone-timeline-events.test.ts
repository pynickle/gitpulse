import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { defineComponent, h, nextTick } from 'vue';

import {
  formatLockReason,
  formatStateReason,
  getStateReasonClass,
} from '../app/composables/useIssueTimelineEvents';
import { getTextColorFromBackground } from '../app/utils/getTextColorFromBackground';
import {
  resolveActiveMilestoneRoute,
  resolveNavigationEntryRoute,
} from '../app/utils/navigationEntryRouting';
import { compileVue } from './helpers/compile-vue';
import { createVueDom } from './helpers/vue-dom';

const emptyStub = defineComponent({
  setup:
    (_, { slots }) =>
    () =>
      h('span', slots.default?.()),
});

const autoImports = {
  useI18n: () => ({ t: (key: string) => key }),
  useLocalePath: () => (target: unknown) => target,
  resolveNavigationEntryRoute,
  resolveActiveMilestoneRoute,
};

const IssueTimelineStateEvents = await compileVue(
  'app/components/dashboard/issue/IssueTimelineStateEvents.vue',
  {
    'vue-i18n': { useI18n: () => ({ t: (key: string) => key }) },
    '~/components/dashboard/timeline/ProjectTag.vue': { default: emptyStub },
    '~/components/ui/GitHubProfileLink.vue': { default: emptyStub },
    '~/composables/useIssueTimelineEvents': {
      formatLockReason,
      formatStateReason,
      getStateReasonClass,
    },
    '~/utils/getTextColorFromBackground': { getTextColorFromBackground },
    'virtual:auto': autoImports,
  },
  {
    useLocalePath: 'virtual:auto',
    resolveNavigationEntryRoute: 'virtual:auto',
    resolveActiveMilestoneRoute: 'virtual:auto',
  }
);

const PRTimelineStateEvents = await compileVue(
  'app/components/dashboard/pr/PRTimelineStateEvents.vue',
  {
    '~/components/ui/GitHubProfileLink.vue': { default: emptyStub },
    '~/composables/usePRTimelineEvents': {
      describeRequestedReviewer: () => ({ label: '', login: undefined, url: undefined }),
    },
    '~/utils/getTextColorFromBackground': { getTextColorFromBackground },
    'virtual:auto': autoImports,
  },
  {
    useI18n: 'virtual:auto',
    useLocalePath: 'virtual:auto',
    resolveNavigationEntryRoute: 'virtual:auto',
    resolveActiveMilestoneRoute: 'virtual:auto',
  }
);

describe('milestone timeline events (Issue & PR)', () => {
  let dom: ReturnType<typeof createVueDom>;

  beforeEach(() => {
    dom = createVueDom();
  });

  afterEach(async () => {
    await dom.cleanup();
  });

  test('IssueTimelineStateEvents links active matching milestone in-app and renders historical ones as plain tags', async () => {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h('div', [
            h('div', { id: 'active' }, [
              h(IssueTimelineStateEvents, {
                item: {
                  kind: 'event',
                  eventType: 'milestoned',
                  milestoneTitle: 'v1.4.0',
                  renderKey: 'k1',
                },
                repoOwner: 'acme',
                repoName: 'widgets',
                activeMilestone: { number: 4, title: 'v1.4.0' },
              }),
            ]),
            h('div', { id: 'historical' }, [
              h(IssueTimelineStateEvents, {
                item: {
                  kind: 'event',
                  eventType: 'demilestoned',
                  milestoneTitle: 'v1.0.0',
                  renderKey: 'k2',
                },
                repoOwner: 'acme',
                repoName: 'widgets',
                activeMilestone: { number: 4, title: 'v1.4.0' },
              }),
            ]),
          ]),
      })
    );
    await nextTick();

    const activeEl = view.root.querySelector('#active')!;
    const activeLink = activeEl.querySelector('nuxtlinklocale, nuxtlink, a');
    expect(activeLink).not.toBeNull();
    expect(activeEl.innerHTML).not.toContain('https://github.com');
    expect(activeLink?.textContent?.trim()).toBe('v1.4.0');

    const historicalEl = view.root.querySelector('#historical')!;
    expect(historicalEl.querySelector('a, nuxtlink, nuxtlinklocale')).toBeNull();
    expect(historicalEl.innerHTML).not.toContain('https://github.com');
    expect(historicalEl.textContent).toContain('v1.0.0');
  });

  test('PRTimelineStateEvents links active matching milestone in-app and renders historical ones as plain tags', async () => {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h('div', [
            h('div', { id: 'active' }, [
              h(PRTimelineStateEvents, {
                item: {
                  kind: 'event',
                  eventType: 'milestoned',
                  milestoneTitle: 'v1.4.0',
                },
                repoOwner: 'acme',
                repoName: 'widgets',
                activeMilestone: { number: 4, title: 'v1.4.0' },
              }),
            ]),
            h('div', { id: 'historical' }, [
              h(PRTimelineStateEvents, {
                item: {
                  kind: 'event',
                  eventType: 'demilestoned',
                  milestoneTitle: 'Old milestone',
                },
                repoOwner: 'acme',
                repoName: 'widgets',
                activeMilestone: null,
              }),
            ]),
          ]),
      })
    );
    await nextTick();

    const activeEl = view.root.querySelector('#active')!;
    const activeLink = activeEl.querySelector('nuxtlinklocale, nuxtlink, a');
    expect(activeLink).not.toBeNull();
    expect(activeLink?.textContent?.trim()).toBe('v1.4.0');

    const historicalEl = view.root.querySelector('#historical')!;
    expect(historicalEl.querySelector('a, nuxtlink, nuxtlinklocale')).toBeNull();
    expect(historicalEl.textContent).toContain('Old milestone');
  });
});
