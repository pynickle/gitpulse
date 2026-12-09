import { afterAll, beforeEach, expect, mock, test } from 'bun:test';

import type { H3Event } from 'h3';

import * as realGithubAuth from '../server/utils/github-auth-utils';
import * as realTimelineHistory from '../server/utils/timeline-history-utils';
import * as realUserSettings from '../server/utils/user-settings-utils';
import type { TimelineHistory } from '../shared/types/timeline-history';

let stored: TimelineHistory | null = null;
let failSave = false;
let followCount = 1;
let graphqlResponse: unknown = {};
let duringReadMs = 0;

const history = realTimelineHistory.createTimelineHistoryService({
  read: async () => stored,
  write: async (_, value) => {
    stored = value;
  },
  update: async (_, updater) => {
    if (failSave) throw new Error('Storage down');
    stored = await updater(stored);
    return stored;
  },
});

const provider = {
  graphql: async () => {
    duringReadMs = Date.now();
    return graphqlResponse;
  },
};

void mock.module('../server/utils/github-auth-utils', () => ({
  ...realGithubAuth,
  getGitHubSessionContext: async () => ({ octokit: provider, userLogin: 'octo' }),
}));
void mock.module('../server/utils/user-settings-utils', () => ({
  ...realUserSettings,
  readUserSettings: async () => ({
    followedRepositories: Array.from({ length: followCount }, (_, index) => ({
      id: String.fromCharCode(65 + index),
      owner: 'octo',
      name: String.fromCharCode(65 + index),
    })),
  }),
  renameFollowedRepositories: async () => {},
}));
void mock.module('../server/utils/timeline-history-utils', () => ({
  ...realTimelineHistory,
  createTimelineHistoryService: () => history,
}));

afterAll(() => {
  void mock.module('../server/utils/github-auth-utils', () => realGithubAuth);
  void mock.module('../server/utils/user-settings-utils', () => realUserSettings);
  void mock.module('../server/utils/timeline-history-utils', () => realTimelineHistory);
});

const { loadReleaseTimelineRound } = await import('../server/utils/release-timeline-utils');

function eventWithQuery(query: Record<string, string | string[]>): H3Event {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else {
      params.set(key, value);
    }
  }
  const qs = params.toString();
  const path = qs ? `/api/releases/timeline?${qs}` : '/api/releases/timeline';
  return {
    path,
    node: { req: { url: path } },
  } as unknown as H3Event;
}

beforeEach(() => {
  stored = null;
  failSave = false;
  followCount = 1;
  duringReadMs = 0;
  graphqlResponse = {
    repo0: { id: 'A', releases: { pageInfo: { hasNextPage: false }, nodes: [] } },
  };
});

test('refresh captures server time before GitHub reads, accepts empty success and keeps the previous baseline', async () => {
  const before = Date.now();
  const first = await loadReleaseTimelineRound(eventWithQuery({ timeZone: 'UTC' }), true);
  expect(first.refresh?.previousBaseline).toBeNull();
  const startedMs = Date.parse(first.refresh!.startedAt);
  expect(startedMs).toBeGreaterThanOrEqual(before);
  expect(startedMs).toBeLessThanOrEqual(duringReadMs);
  expect((await history.read('octo')).baseline).toBe(first.refresh!.startedAt);

  const second = await loadReleaseTimelineRound(eventWithQuery({}), true);
  expect(second.refresh?.previousBaseline).toBe(first.refresh!.startedAt);
});

test('HTTP-success total failure and ordinary GET/history reads never advance the baseline', async () => {
  await history.advanceBaseline('octo', '2026-01-01T00:00:00Z');
  graphqlResponse = {};
  const failure = await loadReleaseTimelineRound(eventWithQuery({}), true);
  expect(failure.transientIds).toEqual(['A']);
  expect((await history.read('octo')).baseline).toBe('2026-01-01T00:00:00Z');

  graphqlResponse = {
    repo0: { id: 'A', releases: { nodes: [], pageInfo: { hasNextPage: false } } },
  };
  await loadReleaseTimelineRound(eventWithQuery({ cursors: JSON.stringify({ A: 'cursor' }) }));
  await loadReleaseTimelineRound(eventWithQuery({}));
  expect((await history.read('octo')).baseline).toBe('2026-01-01T00:00:00Z');
});

test('a baseline persistence failure returns usable GitHub data and an explicit save error', async () => {
  failSave = true;
  const result = await loadReleaseTimelineRound(eventWithQuery({}), true);
  expect(result.pages.A?.status).toBe('available');
  expect(result.persistenceError).toBeTruthy();
  expect((await history.read('octo')).baseline).toBeNull();
});

test('partial refresh success advances the baseline despite another repository failing', async () => {
  followCount = 2;
  graphqlResponse = {
    repo0: { id: 'A', releases: { nodes: [], pageInfo: { hasNextPage: false } } },
    repo1: null,
  };
  const result = await loadReleaseTimelineRound(eventWithQuery({}), true);
  expect(result.unavailableIds).toEqual(['B']);
  expect((await history.read('octo')).baseline).toBe(result.refresh!.startedAt);
});

test.each([true, false])(
  'timeline round supplies complete readable note text (refresh=%s)',
  async (refresh) => {
    graphqlResponse = {
      repo0: {
        id: 'A',
        releases: {
          pageInfo: { hasNextPage: false },
          nodes: [
            {
              databaseId: 1,
              tagName: 'v1',
              publishedAt: '2026-10-20T12:00:00Z',
              description: `${'intro '.repeat(120)}修复 **登录** 问题 [docs](https://example.com/HIDDENPATH) ![badge](https://img.example/HIDDENSRC) <img src="HIDDENIMAGE" alt="RawAlt">`,
            },
            { databaseId: 2, description: null },
          ],
        },
      },
    };
    const result = await loadReleaseTimelineRound(eventWithQuery({}), refresh);
    const page = result.pages.A;
    if (page?.status !== 'available') throw new Error('Expected an available release page');
    expect(page.releases[0]!.notesSearchText.endsWith('修复 登录 问题 docs badge rawalt')).toBe(
      true
    );
    expect(page.releases[0]!.notesSearchText).not.toContain('hidden');
    expect(page.releases[1]!.notesSearchText).toBe('');
  }
);

test('rejects a cursors parameter that is not a single string with a 400', async () => {
  // A repeated `?cursors=` parameter reaches the handler as an array. The payload is
  // valid JSON, so only the string type check can reject it.
  const error = await loadReleaseTimelineRound(
    eventWithQuery({ cursors: [JSON.stringify({ A: 'cursor' }), JSON.stringify({ A: 'cursor2' })] })
  ).catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(Error);
  expect((error as Error & { statusCode?: number }).statusCode).toBe(400);
  expect((error as Error).message).toBe('Invalid timeline cursors');
});
