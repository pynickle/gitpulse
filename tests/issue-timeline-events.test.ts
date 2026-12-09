import { afterEach, describe, expect, test } from 'bun:test';

import { defineComponent, h, shallowRef } from 'vue';

import { normalizeIssueTimelineItems } from '../app/composables/useIssueTimelineEvents';
import { compileVue } from './helpers/compile-vue';
import { createVueDom } from './helpers/vue-dom';

const context = {
  repoOwner: 'gitpulse',
  repoName: 'gitpulse',
  issueNumber: 42,
};

describe('issue timeline client normalization', () => {
  test('groups adjacent references and sub-issue additions without losing actors or timestamps', () => {
    const items = normalizeIssueTimelineItems(
      [
        {
          kind: 'event',
          id: 'ref-1',
          eventType: 'cross-referenced',
          createdAt: '2026-06-01T12:00:00Z',
          actor: { login: 'alice' },
          source: { number: 23, title: 'First', resourceType: 'issue' },
        },
        {
          kind: 'event',
          id: 'ref-2',
          eventType: 'cross-referenced',
          createdAt: '2026-06-01T12:01:00Z',
          actor: { login: 'alice' },
          source: { number: 24, title: 'Second', resourceType: 'issue' },
        },
        {
          kind: 'event',
          id: 'ref-3',
          eventType: 'cross-referenced',
          createdAt: '2026-06-01T12:01:30Z',
          actor: { login: 'bob' },
          source: { number: 25, title: 'Third', resourceType: 'issue' },
        },
        {
          kind: 'event',
          id: 'sub-1',
          eventType: 'sub_issue_added',
          createdAt: '2026-06-01T12:02:00Z',
          actor: { login: 'alice' },
          subIssue: { number: 27, title: 'Third', resourceType: 'issue' },
        },
        {
          kind: 'event',
          id: 'sub-2',
          eventType: 'sub_issue_added',
          createdAt: '2026-06-01T12:03:00Z',
          actor: { login: 'alice' },
          subIssue: { number: 28, title: 'Fourth', resourceType: 'issue' },
        },
      ],
      context
    );

    expect(items).toHaveLength(3);
    expect(
      items[0]?.groupedEvents?.map(({ id, actor, createdAt, source }) => ({
        id,
        actor: actor?.login,
        createdAt,
        number: source?.number,
      }))
    ).toEqual([
      { id: 'ref-1', actor: 'alice', createdAt: '2026-06-01T12:00:00Z', number: 23 },
      { id: 'ref-2', actor: 'alice', createdAt: '2026-06-01T12:01:00Z', number: 24 },
    ]);
    expect(items[1]?.id).toBe('ref-3');
    expect(items[1]?.groupedEvents).toBeUndefined();
    expect(
      items[2]?.groupedEvents?.map(({ id, createdAt, subIssue }) => ({
        id,
        createdAt,
        number: subIssue?.number,
      }))
    ).toEqual([
      { id: 'sub-1', createdAt: '2026-06-01T12:02:00Z', number: 27 },
      { id: 'sub-2', createdAt: '2026-06-01T12:03:00Z', number: 28 },
    ]);
  });

  test('groups adjacent blocked-by marks from the same actor', () => {
    const items = normalizeIssueTimelineItems(
      [
        {
          kind: 'event',
          id: 'block-1',
          eventType: 'blocked_by_added',
          createdAt: '2026-10-16T08:01:31Z',
          actor: { login: 'octocat' },
          blockedIssue: { number: 17, title: 'Settings', resourceType: 'issue' },
        },
        {
          kind: 'event',
          id: 'block-2',
          eventType: 'blocked_by_added',
          createdAt: '2026-10-16T08:01:32Z',
          actor: { login: 'octocat' },
          blockedIssue: { number: 18, title: 'Loot', resourceType: 'issue' },
        },
        {
          kind: 'event',
          id: 'block-3',
          eventType: 'blocked_by_removed',
          createdAt: '2026-10-16T08:01:33Z',
          actor: { login: 'octocat' },
          blockedIssue: { number: 18, title: 'Loot', resourceType: 'issue' },
        },
      ],
      context
    );

    expect(items).toHaveLength(2);
    expect(
      items[0]?.groupedEvents?.map(({ id, createdAt, blockedIssue }) => ({
        id,
        createdAt,
        number: blockedIssue?.number,
      }))
    ).toEqual([
      { id: 'block-1', createdAt: '2026-10-16T08:01:31Z', number: 17 },
      { id: 'block-2', createdAt: '2026-10-16T08:01:32Z', number: 18 },
    ]);
    expect(items[1]?.id).toBe('block-3');
    expect(items[1]?.groupedEvents).toBeUndefined();
  });

  test('does not group same-type references across an intervening event', () => {
    const items = normalizeIssueTimelineItems(
      [
        { kind: 'event', id: 'ref-1', eventType: 'cross-referenced', actor: { login: 'alice' } },
        { kind: 'event', id: 'label', eventType: 'labeled' },
        { kind: 'event', id: 'ref-2', eventType: 'cross-referenced', actor: { login: 'alice' } },
      ],
      context
    );

    expect(items.map(({ id, groupedEvents }) => [id, groupedEvents?.length])).toEqual([
      ['ref-1', undefined],
      ['label', undefined],
      ['ref-2', undefined],
    ]);
  });

  test('names the other side of a connected event when REST sends only the subject', () => {
    const [item] = normalizeIssueTimelineItems(
      [
        {
          kind: 'event',
          id: 'COE_1',
          eventType: 'connected',
          subject: {
            resourceType: 'pull-request',
            number: 3989,
            title: 'chore(jij): 移除 JiJ',
            repository: {
              name: 'gitpulse',
              nameWithOwner: 'gitpulse/gitpulse',
              owner: { login: 'gitpulse' },
            },
          },
        },
      ],
      context
    );

    expect(item?.otherTarget).toMatchObject({
      resourceType: 'pull-request',
      number: 3989,
      title: 'chore(jij): 移除 JiJ',
    });
  });

  test('keeps the other side when the current issue is named as the source', () => {
    const [item] = normalizeIssueTimelineItems(
      [
        {
          kind: 'event',
          id: 'COE_2',
          eventType: 'connected',
          source: {
            resourceType: 'issue',
            number: 42,
            repository: { name: 'gitpulse', owner: { login: 'gitpulse' } },
          },
          subject: {
            resourceType: 'pull-request',
            number: 7,
            title: 'Fix the gate',
            repository: { name: 'gitpulse', owner: { login: 'gitpulse' } },
          },
        },
      ],
      context
    );

    expect(item?.otherTarget).toMatchObject({ number: 7, title: 'Fix the gate' });
  });

  test('keeps issue type events in the rendered timeline', () => {
    const items = normalizeIssueTimelineItems(
      [
        {
          kind: 'event',
          id: 'ITAE_1',
          eventType: 'issue_type_added',
          createdAt: '2026-06-01T12:06:03Z',
          issueType: {
            id: 26_699_556,
            name: '\u4efb\u52a1',
            color: 'pink',
          },
        },
      ],
      context
    );

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      renderKey: 'ITAE_1',
      eventType: 'issue_type_added',
      issueType: {
        id: 26_699_556,
        name: '\u4efb\u52a1',
        color: 'pink',
      },
    });
  });
});

const timelineLabels: Record<string, string> = {
  'timeline.issueType': 'Issue',
  'timeline.pullRequestType': 'PR',
};

const useI18n = () => ({
  t: (key: string) => timelineLabels[key] ?? key,
  locale: shallowRef('en'),
});

const ReferenceSubject = await compileVue(
  'app/components/dashboard/timeline/ReferenceSubject.vue',
  { 'vue-i18n': { useI18n } },
  { computed: 'vue' }
);

const IssueReferenceEvents = await compileVue(
  'app/components/dashboard/issue/IssueTimelineReferenceEvents.vue',
  {
    'vue-i18n': { useI18n },
    '~/components/dashboard/timeline/ReferenceSubject.vue': { default: ReferenceSubject },
  }
);

let dom: ReturnType<typeof createVueDom> | undefined;
afterEach(async () => {
  await dom?.cleanup();
  dom = undefined;
});

test('a connected pull request uses the same type-and-title chip as a parent issue', () => {
  dom = createVueDom({ useI18n });
  const Harness = defineComponent({
    setup: () => () =>
      h(IssueReferenceEvents, {
        item: {
          kind: 'event',
          eventType: 'connected',
          renderKey: 'COE_1',
          otherTarget: {
            resourceType: 'pull-request',
            number: 3989,
            title: 'chore(jij): 移除 JiJ',
            repository: {
              name: 'PCL-CE',
              nameWithOwner: 'PCL-Community/PCL-CE',
              owner: { login: 'PCL-Community' },
            },
          },
        },
        repoOwner: 'PCL-Community',
        repoName: 'PCL-CE',
      }),
  });
  const root = dom.mount(Harness).root;

  const text = root.textContent?.replace(/\s+/g, ' ').trim();
  expect(text).toContain('connected this issue to');
  expect(text).toContain('PR #3989');
  expect(text).toContain('chore(jij): 移除 JiJ');
  expect(text).not.toContain('PCL-Community/PCL-CE');
});
