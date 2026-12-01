import { describe, expect, mock, test } from 'bun:test';

import * as githubGraphqlUtils from '../server/utils/github-graphql-utils';
import * as prChecks from '../shared/utils/pr-checks';
import * as pullRequestConflicts from '../shared/utils/pull-request-conflicts';

void mock.module('#server/utils/github-graphql-utils', () => githubGraphqlUtils);
void mock.module('#shared/utils/pr-checks', () => prChecks);
void mock.module('#shared/utils/pull-request-conflicts', () => pullRequestConflicts);

const {
  PR_CHECK_ROLLUP_NODE_FIELDS,
  attachPullRequestCheckRollups,
  fetchCommitCheckRollups,
  mapPullRequestCheckRollup,
} = await import('../server/utils/pr-check-rollup-graphql-utils');

describe('Check Rollup GraphQL mapping', () => {
  test('maps a CheckRun rollup into the near-raw rollup shape with presentation fields', () => {
    expect(
      mapPullRequestCheckRollup({
        state: 'FAILURE',
        contexts: {
          totalCount: 2,
          nodes: [
            {
              __typename: 'CheckRun',
              name: 'build',
              status: 'COMPLETED',
              conclusion: 'SUCCESS',
              detailsUrl: 'https://github.com/acme/widgets/runs/1',
              title: 'Build passed cleanly',
              startedAt: '2026-11-27T08:00:00Z',
              completedAt: '2026-11-27T08:01:36Z',
              checkSuite: {
                app: {
                  name: 'GitHub Actions',
                  logoUrl: 'https://avatars.githubusercontent.com/in/15368',
                },
              },
            },
            {
              __typename: 'CheckRun',
              name: 'test',
              status: 'IN_PROGRESS',
              conclusion: null,
              startedAt: '2026-11-27T08:02:00Z',
              checkSuite: { app: { name: 'GitHub Actions' } },
            },
          ],
        },
      })
    ).toEqual({
      state: 'FAILURE',
      contexts: {
        totalCount: 2,
        nodes: [
          {
            __typename: 'CheckRun',
            name: 'build',
            status: 'COMPLETED',
            conclusion: 'SUCCESS',
            detailsUrl: 'https://github.com/acme/widgets/runs/1',
            title: 'Build passed cleanly',
            startedAt: '2026-11-27T08:00:00Z',
            completedAt: '2026-11-27T08:01:36Z',
            description: null,
            avatarUrl: null,
            createdAt: null,
            checkSuite: {
              app: {
                name: 'GitHub Actions',
                logoUrl: 'https://avatars.githubusercontent.com/in/15368',
              },
            },
            creator: null,
          },
          {
            __typename: 'CheckRun',
            name: 'test',
            status: 'IN_PROGRESS',
            conclusion: null,
            detailsUrl: null,
            title: null,
            startedAt: '2026-11-27T08:02:00Z',
            completedAt: null,
            description: null,
            avatarUrl: null,
            createdAt: null,
            checkSuite: { app: { name: 'GitHub Actions', logoUrl: null } },
            creator: null,
          },
        ],
      },
    });
  });

  test('maps a legacy StatusContext onto the same context shape', () => {
    // GitHub reports a StatusContext's outcome on `state`, its name on `context`,
    // and its link on `targetUrl`; the rollup shape carries one field each.
    const rollup = mapPullRequestCheckRollup({
      state: 'SUCCESS',
      contexts: {
        totalCount: 1,
        nodes: [
          {
            __typename: 'StatusContext',
            context: 'legacy/ci',
            state: 'SUCCESS',
            targetUrl: 'https://ci.example/legacy',
            description: 'All legacy checks green',
            avatarUrl: 'https://avatars.githubusercontent.com/u/123',
            createdAt: '2026-11-27T07:50:00Z',
            creator: { login: 'old-bot' },
          },
        ],
      },
    });

    expect(rollup?.contexts?.nodes).toEqual([
      {
        __typename: 'StatusContext',
        name: 'legacy/ci',
        conclusion: 'SUCCESS',
        status: null,
        detailsUrl: 'https://ci.example/legacy',
        title: null,
        startedAt: null,
        completedAt: null,
        description: 'All legacy checks green',
        avatarUrl: 'https://avatars.githubusercontent.com/u/123',
        createdAt: '2026-11-27T07:50:00Z',
        checkSuite: null,
        creator: { login: 'old-bot' },
      },
    ]);
  });

  test('returns null for a rollup GitHub did not report', () => {
    expect(mapPullRequestCheckRollup(null)).toBeNull();
    expect(mapPullRequestCheckRollup(undefined)).toBeNull();
    expect(mapPullRequestCheckRollup({ contexts: null })).toBeNull();
  });

  test('keeps a truncated rollup total so the chip can hide the passed fraction', () => {
    const rollup = mapPullRequestCheckRollup({
      state: 'SUCCESS',
      contexts: { totalCount: 148, nodes: [{ __typename: 'CheckRun', name: 'build' }] },
    });

    expect(rollup?.contexts?.totalCount).toBe(148);
    expect(rollup?.contexts?.nodes).toHaveLength(1);
  });

  test('asks for lightweight presentation fields capped at 100 and never for isRequired or workflowRun', () => {
    // `CheckRun.isRequired` cannot be requested inside a rollup query: GitHub
    // answers UNPROCESSABLE and blanks every CheckRun node. `workflowRun` is
    // omitted to keep 50-PR batch queries well within complexity limits.
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).toContain('statusCheckRollup');
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).toContain('contexts(first: 100)');
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).toContain('logoUrl');
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).toContain('startedAt');
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).toContain('completedAt');
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).toContain('title');
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).toContain('avatarUrl');
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).toContain('description');
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).toContain('createdAt');
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).not.toContain('isRequired');
    expect(PR_CHECK_ROLLUP_NODE_FIELDS).not.toContain('workflowRun');
  });
});

describe('attach Check Rollups to Search items', () => {
  const pullItem = (id: number, number: number, repository = 'acme/widgets') => ({
    id,
    number,
    title: `Pull ${number}`,
    repository_url: `https://api.github.com/repos/${repository}`,
    pull_request: { url: `https://api.github.com/repos/${repository}/pulls/${number}` },
  });

  test('attaches the rollup only to pull request items', async () => {
    const items = [
      pullItem(1, 10),
      {
        id: 2,
        number: 11,
        title: 'Issue',
        repository_url: 'https://api.github.com/repos/acme/widgets',
      },
      pullItem(3, 12),
    ];

    const octokit = {
      graphql: async (query: string, variables: Record<string, unknown>) => {
        expect(query).toContain('statusCheckRollup');
        expect(query).not.toContain('closedByPullRequestsReferences');
        expect(variables).toMatchObject({
          owner0: 'acme',
          repo0: 'widgets',
          number0: 10,
          number1: 12,
        });

        return {
          subject0: {
            pullRequest: {
              statusCheckRollup: {
                state: 'SUCCESS',
                contexts: { totalCount: 2, nodes: [{ __typename: 'CheckRun', name: 'build' }] },
              },
            },
          },
          subject1: null,
        };
      },
    };

    const next = await attachPullRequestCheckRollups(octokit, items);

    expect(next[0]).toMatchObject({
      id: 1,
      checkRollup: {
        state: 'SUCCESS',
        contexts: { totalCount: 2, nodes: [{ __typename: 'CheckRun', name: 'build' }] },
      },
    });
    expect(next[1]).toEqual(items[1]);
    expect(next[1]).not.toHaveProperty('checkRollup');
    expect(next[2]).not.toHaveProperty('checkRollup');
  });

  test('attaches mergeability on the same query, including a pull request with no rollup', async () => {
    const items = [pullItem(1, 10), pullItem(2, 12)];
    const octokit = {
      graphql: async (query: string) => {
        expect(query).toContain('mergeable');
        return {
          subject0: {
            pullRequest: {
              mergeable: 'CONFLICTING',
              statusCheckRollup: {
                state: 'SUCCESS',
                contexts: { totalCount: 1, nodes: [] },
              },
            },
          },
          subject1: { pullRequest: { mergeable: 'MERGEABLE' } },
        };
      },
    };

    const next = await attachPullRequestCheckRollups(octokit, items);

    expect(next[0]).toMatchObject({ mergeable: 'conflicting', checkRollup: { state: 'SUCCESS' } });
    expect(next[1]).toMatchObject({ mergeable: 'mergeable' });
    expect(next[1]).not.toHaveProperty('checkRollup');
  });

  test('chunks targets at 50 per aliased query', async () => {
    const items = Array.from({ length: 120 }, (_, index) => pullItem(index + 1, index + 1));
    const chunkSizes: number[] = [];

    const octokit = {
      graphql: async (_query: string, variables: Record<string, unknown>) => {
        chunkSizes.push(Object.keys(variables).filter((key) => key.startsWith('number')).length);
        return {};
      },
    };

    await attachPullRequestCheckRollups(octokit, items);

    expect(chunkSizes).toEqual([50, 50, 20]);
  });

  test('keeps the rollup from a partially failed GraphQL response', async () => {
    const items = [pullItem(1, 10)];
    const rollup = { state: 'FAILURE', contexts: { totalCount: 1, nodes: [] } };

    const octokit = {
      graphql: async () => {
        const error = new Error('GraphQL partial') as Error & { data: unknown };
        error.data = { subject0: { pullRequest: { statusCheckRollup: rollup } } };
        throw error;
      },
    };

    const next = await attachPullRequestCheckRollups(octokit, items);
    expect(next[0]).toMatchObject({ checkRollup: rollup });
  });

  test('leaves Search items unchanged when the rollup pass fails', async () => {
    const items = [pullItem(1, 10)];

    const octokit = {
      graphql: async () => {
        throw new Error('GraphQL 502');
      },
    };

    expect(await attachPullRequestCheckRollups(octokit, items)).toEqual(items);
  });

  test('skips the GraphQL pass when no item is a pull request', async () => {
    const items = [
      { id: 1, number: 2, repository_url: 'https://api.github.com/repos/acme/widgets' },
    ];
    let called = false;

    const octokit = {
      graphql: async () => {
        called = true;
        return {};
      },
    };

    expect(await attachPullRequestCheckRollups(octokit, items)).toEqual(items);
    expect(called).toBe(false);
  });

  test('skips items without a resolvable repository or number', async () => {
    const items = [
      { id: 1, pull_request: {} },
      { id: 2, number: 'nope', repository_url: 'https://api.github.com/repos/acme/widgets' },
      { id: 3, number: 3, repository_url: 'not-a-repo-url', pull_request: {} },
      {
        id: 4,
        number: 4,
        repository_url: 'https://api.github.com/repos/acme/widgets',
        pull_request: {},
      },
    ];
    let variables: Record<string, unknown> = {};

    const octokit = {
      graphql: async (_query: string, passed: Record<string, unknown>) => {
        variables = passed;
        return {};
      },
    };

    await attachPullRequestCheckRollups(octokit, items);

    expect(Object.keys(variables)).toEqual(['owner0', 'repo0', 'number0']);
    expect(variables).toMatchObject({ owner0: 'acme', repo0: 'widgets', number0: 4 });
  });
});

describe('fetch commit Check Rollups', () => {
  const rollup = {
    state: 'SUCCESS',
    contexts: {
      totalCount: 1,
      nodes: [
        {
          __typename: 'CheckRun',
          name: 'lint',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
        },
      ],
    },
  };

  test('reads checks in the requested repository even when the commit comes from a fork', async () => {
    const octokit = {
      graphql: async (query: string, variables: Record<string, unknown>) => {
        // The same SHA has different Commit node ids in a fork and the base repo.
        // The fork node has no checks; only the base repository ran this CI.
        if (query.includes('nodes(ids:')) return { nodes: [{ statusCheckRollup: null }, null] };
        expect(variables).toEqual({
          owner: 'acme',
          repo: 'widgets',
          oid0: 'commit-a',
          oid1: 'commit-b',
        });
        return { repository: { commit0: { statusCheckRollup: rollup }, commit1: null } };
      },
    };

    const result = await fetchCommitCheckRollups(octokit, 'acme', 'widgets', [
      'commit-a',
      'commit-b',
      'commit-a',
      '',
    ]);

    expect(result.get('commit-a')).toMatchObject({
      state: 'SUCCESS',
      contexts: { totalCount: 1, nodes: [{ name: 'lint', conclusion: 'SUCCESS' }] },
    });
    expect(result.has('commit-b')).toBe(false);
  });

  test('chunks commit SHAs at 50', async () => {
    const chunkSizes: number[] = [];
    const octokit = {
      graphql: async (_query: string, variables: Record<string, unknown>) => {
        chunkSizes.push(Object.keys(variables).filter((key) => key.startsWith('oid')).length);
        return { repository: {} };
      },
    };

    await fetchCommitCheckRollups(
      octokit,
      'acme',
      'widgets',
      Array.from({ length: 60 }, (_, index) => `commit-${index}`)
    );

    expect(chunkSizes).toEqual([50, 10]);
  });

  test('keeps rollups from a partially failed response', async () => {
    const octokit = {
      graphql: async () => {
        const error = new Error('GraphQL partial') as Error & { data: unknown };
        error.data = { repository: { commit0: { statusCheckRollup: rollup } } };
        throw error;
      },
    };

    const result = await fetchCommitCheckRollups(octokit, 'acme', 'widgets', ['commit-a']);
    expect(result.get('commit-a')).toMatchObject({ state: 'SUCCESS' });
  });

  test('returns an empty map when the rollup pass fails', async () => {
    const octokit = {
      graphql: async () => {
        throw new Error('GraphQL 502');
      },
    };
    const originalConsoleWarn = console.warn;
    console.warn = () => {};

    try {
      expect(await fetchCommitCheckRollups(octokit, 'acme', 'widgets', ['commit-a'])).toEqual(
        new Map()
      );
    } finally {
      console.warn = originalConsoleWarn;
    }
  });

  test('skips GraphQL when there are no commit SHAs', async () => {
    let called = false;
    const octokit = {
      graphql: async () => {
        called = true;
        return {};
      },
    };

    expect(
      await fetchCommitCheckRollups(octokit, 'acme', 'widgets', [null, undefined, '  '])
    ).toEqual(new Map());
    expect(called).toBe(false);
  });
});
