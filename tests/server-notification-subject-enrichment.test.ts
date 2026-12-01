import { describe, expect, mock, test } from 'bun:test';

import * as githubGraphqlUtils from '../server/utils/github-graphql-utils';
import * as linkedPullRequestTypes from '../shared/types/linked-pull-requests';
import * as linkedPullRequests from '../shared/utils/linked-pull-requests';
import * as prChecks from '../shared/utils/pr-checks';
import * as pullRequestConflicts from '../shared/utils/pull-request-conflicts';
import * as subIssues from '../shared/utils/sub-issues';

void mock.module('#server/utils/github-graphql-utils', () => githubGraphqlUtils);
void mock.module('#shared/types/linked-pull-requests', () => linkedPullRequestTypes);
void mock.module('#shared/utils/linked-pull-requests', () => linkedPullRequests);
void mock.module('#shared/utils/pr-checks', () => prChecks);
void mock.module('#shared/utils/pull-request-conflicts', () => pullRequestConflicts);
void mock.module('#shared/utils/sub-issues', () => subIssues);

const validationUtils = await import('../server/utils/notification-subject-state-validation-utils');
const linkedPullRequestGraphql = await import('../server/utils/linked-pull-request-graphql-utils');
const checkRollupGraphql = await import('../server/utils/pr-check-rollup-graphql-utils');
const subIssueGraphql = await import('../server/utils/sub-issue-graphql-utils');

let requestBody: unknown;
let graphQLRequest: (query: string, variables: Record<string, unknown>) => Promise<unknown>;
let routedError: unknown;

(
  globalThis as unknown as {
    defineEventHandler: typeof defineEventHandler;
  }
).defineEventHandler = ((handler: unknown) => handler) as typeof defineEventHandler;
(
  globalThis as unknown as {
    readBody: typeof readBody;
  }
).readBody = (async () => requestBody) as typeof readBody;
(
  globalThis as unknown as {
    getGitHubClient: typeof getGitHubClient;
  }
).getGitHubClient = (async () => ({
  graphql: (query: string, variables: Record<string, unknown>) => graphQLRequest(query, variables),
})) as unknown as typeof getGitHubClient;

void mock.module(
  '#server/utils/notification-subject-state-validation-utils',
  () => validationUtils
);
void mock.module('#server/utils/linked-pull-request-graphql-utils', () => linkedPullRequestGraphql);
void mock.module('#server/utils/pr-check-rollup-graphql-utils', () => checkRollupGraphql);
void mock.module('#server/utils/sub-issue-graphql-utils', () => subIssueGraphql);
void mock.module('#server/utils/github-auth-utils', () => ({
  throwGitHubRouteError: (error: unknown) => {
    routedError = error;
    throw new Error('Notification Subject Enrichment route failed');
  },
}));

const handler = (await import('../server/api/notifications/subject-states.post')).default as (
  event: unknown
) => Promise<{ items: Array<Record<string, unknown>> }>;

const targets = [
  {
    key: 'acme/widgets/issues/1',
    owner: 'acme',
    repo: 'widgets',
    type: 'issues',
    number: 1,
  },
  {
    key: 'acme/widgets/pulls/2',
    owner: 'acme',
    repo: 'widgets',
    type: 'pulls',
    number: 2,
  },
  {
    key: 'acme/widgets/discussions/3',
    owner: 'acme',
    repo: 'widgets',
    type: 'discussions',
    number: 3,
  },
  {
    key: 'acme/widgets/issues/4',
    owner: 'acme',
    repo: 'widgets',
    type: 'issues',
    number: 4,
  },
] as const;

describe('Notification Subject Enrichment server endpoint', () => {
  test('returns an empty result without calling GitHub for an empty target list', async () => {
    requestBody = { targets: [] };
    let called = false;
    graphQLRequest = async () => {
      called = true;
      return {};
    };

    expect(await handler({})).toEqual({ items: [] });
    expect(called).toBe(false);
  });

  test('normalizes issues, pull requests, discussions, and inaccessible subjects', async () => {
    requestBody = { targets };
    graphQLRequest = async (query, variables) => {
      expect(query).toContain('issue(number: $number0)');
      expect(query).toContain('issue(number: $number0) { title updatedAt state stateReason');
      expect(query).toContain('closedByPullRequestsReferences(first: 1, includeClosedPrs: true)');
      expect(query).toContain('pullRequest(number: $number1)');
      expect(query).toContain('discussion(number: $number2)');
      expect(query.indexOf('closedByPullRequestsReferences')).toBeGreaterThan(
        query.indexOf('issue(number: $number0)')
      );
      expect(query.indexOf('closedByPullRequestsReferences')).toBeLessThan(
        query.indexOf('pullRequest(number: $number1)')
      );
      expect(variables).toMatchObject({
        owner0: 'acme',
        repo0: 'widgets',
        number0: 1,
        number3: 4,
      });

      return {
        subject0: {
          issue: {
            title: 'Issue title',
            updatedAt: '2026-08-12T01:00:00.000Z',
            state: 'CLOSED',
            stateReason: 'COMPLETED',
            issueType: { name: 'Bug', color: 'FF0000' },
            labels: { nodes: [{ name: 'priority', color: '00AA00' }, { name: 'invalid' }] },
            comments: { totalCount: 4 },
            author: { login: 'issue-author', avatarUrl: 'https://avatars.example/issue' },
          },
        },
        subject1: {
          pullRequest: {
            title: 'Pull title',
            updatedAt: '2026-08-12T02:00:00.000Z',
            state: 'CLOSED',
            mergedAt: '2026-08-12T02:00:00.000Z',
            isDraft: true,
            comments: { totalCount: 6 },
            author: { login: 'pull-author', avatarUrl: 'https://avatars.example/pull' },
          },
        },
        subject2: {
          discussion: {
            title: 'Discussion title',
            updatedAt: '2026-08-12T03:00:00.000Z',
            isAnswered: null,
            author: {
              login: 'discussion-author',
              avatarUrl: 'https://avatars.example/discussion',
            },
          },
        },
        subject3: null,
      };
    };

    const response = await handler({});

    expect(response.items[0]).toEqual({
      key: 'acme/widgets/issues/1',
      title: 'Issue title',
      updatedAt: '2026-08-12T01:00:00.000Z',
      state: 'closed',
      stateReason: 'completed',
      draft: undefined,
      isAnswered: undefined,
      issueType: { name: 'Bug', color: 'ff0000' },
      labels: [{ name: 'priority', color: '00AA00' }],
      comments: 4,
      authorLogin: 'issue-author',
      authorAvatarUrl: 'https://avatars.example/issue',
    });
    expect(response.items[1]).toMatchObject({
      key: 'acme/widgets/pulls/2',
      state: 'merged',
      draft: true,
      comments: 6,
    });
    expect(response.items[2]).toMatchObject({
      key: 'acme/widgets/discussions/3',
      title: 'Discussion title',
      isAnswered: false,
      authorLogin: 'discussion-author',
    });
    expect(response.items[3]).toEqual({
      key: 'acme/widgets/issues/4',
      title: undefined,
      updatedAt: undefined,
      state: undefined,
      draft: undefined,
      isAnswered: undefined,
      issueType: undefined,
      labels: undefined,
      comments: undefined,
      authorLogin: undefined,
      authorAvatarUrl: undefined,
    });
    expect(response.items[1]).not.toHaveProperty('linkedPullRequestCount');
    expect(response.items[2]).not.toHaveProperty('linkedPullRequestCount');
  });

  test('attaches development links and sub-issue progress on Issue results', async () => {
    requestBody = { targets: [targets[0]] };
    graphQLRequest = async (query) => {
      expect(query).toContain('includeClosedPrs: true');
      return {
        subject0: {
          issue: {
            title: 'Issue with Development links',
            subIssuesSummary: { completed: 2, total: 5 },
            updatedAt: '2026-08-12T01:00:00.000Z',
            state: 'OPEN',
            comments: { totalCount: 1 },
            author: { login: 'issue-author', avatarUrl: 'https://avatars.example/issue' },
            closedByPullRequestsReferences: {
              totalCount: 1,
              nodes: [
                {
                  number: 44,
                  repository: { name: 'widgets', owner: { login: 'acme' } },
                },
              ],
            },
          },
        },
      };
    };

    const response = await handler({});

    expect(response.items[0]).toMatchObject({
      key: 'acme/widgets/issues/1',
      title: 'Issue with Development links',
      linkedPullRequestCount: 1,
      linkedPullRequest: { owner: 'acme', repo: 'widgets', number: 44 },
      subIssuesSummary: { completed: 2, total: 5 },
    });
  });

  test('attaches the Check Rollup on Pull Request results with the context list capped at 100', async () => {
    requestBody = { targets: [targets[1]] };
    graphQLRequest = async (query) => {
      expect(query).toContain('statusCheckRollup');
      expect(query).toContain('contexts(first: 100)');
      expect(query).not.toContain('isRequired');
      return {
        subject0: {
          pullRequest: {
            title: 'Pull with checks',
            updatedAt: '2026-08-12T02:00:00.000Z',
            state: 'OPEN',
            comments: { totalCount: 2 },
            author: { login: 'pull-author', avatarUrl: 'https://avatars.example/pull' },
            statusCheckRollup: {
              state: 'FAILURE',
              contexts: {
                totalCount: 148,
                nodes: [
                  {
                    __typename: 'CheckRun',
                    name: 'build',
                    status: 'COMPLETED',
                    conclusion: 'SUCCESS',
                    detailsUrl: 'https://github.com/acme/widgets/runs/1',
                    checkSuite: { app: { name: 'GitHub Actions' } },
                  },
                  {
                    __typename: 'StatusContext',
                    context: 'legacy/ci',
                    state: 'FAILURE',
                    targetUrl: 'https://ci.example/legacy',
                    creator: { login: 'old-bot' },
                  },
                ],
              },
            },
          },
        },
      };
    };

    const response = await handler({});

    expect(response.items[0]).toMatchObject({
      key: 'acme/widgets/pulls/2',
      checkRollup: {
        state: 'FAILURE',
        contexts: {
          totalCount: 148,
          nodes: [
            {
              __typename: 'CheckRun',
              name: 'build',
              status: 'COMPLETED',
              conclusion: 'SUCCESS',
              detailsUrl: 'https://github.com/acme/widgets/runs/1',
              checkSuite: { app: { name: 'GitHub Actions' } },
              creator: null,
            },
            {
              __typename: 'StatusContext',
              name: 'legacy/ci',
              conclusion: 'FAILURE',
              status: null,
              detailsUrl: 'https://ci.example/legacy',
              checkSuite: null,
              creator: { login: 'old-bot' },
            },
          ],
        },
      },
    });
  });

  test('attaches conflicting mergeability on Pull Request results only', async () => {
    requestBody = { targets: [targets[0], targets[1]] };
    graphQLRequest = async (query) => {
      expect(query).toContain('mergeable');
      return {
        subject0: {
          issue: {
            title: 'Issue',
            updatedAt: '2026-08-12T01:00:00.000Z',
            state: 'OPEN',
            author: { login: 'issue-author', avatarUrl: 'https://avatars.example/issue' },
          },
        },
        subject1: {
          pullRequest: {
            title: 'Pull with conflicts',
            updatedAt: '2026-08-12T02:00:00.000Z',
            state: 'OPEN',
            isDraft: false,
            mergeable: 'CONFLICTING',
            author: { login: 'pull-author', avatarUrl: 'https://avatars.example/pull' },
          },
        },
      };
    };

    const response = await handler({});

    expect(response.items[0]).not.toHaveProperty('mergeable');
    expect(response.items[1]).toMatchObject({
      key: 'acme/widgets/pulls/2',
      mergeable: 'conflicting',
    });
  });

  test('omits the Check Rollup when GitHub reports none', async () => {
    requestBody = { targets: [targets[1]] };
    graphQLRequest = async () => ({
      subject0: {
        pullRequest: {
          title: 'Pull without checks',
          updatedAt: '2026-08-12T02:00:00.000Z',
          state: 'OPEN',
          author: { login: 'pull-author', avatarUrl: 'https://avatars.example/pull' },
        },
      },
    });

    const response = await handler({});

    expect(response.items[0]).not.toHaveProperty('checkRollup');
  });

  test('routes GitHub failures through the endpoint error policy', async () => {
    requestBody = { targets: [targets[0]] };
    const githubError = new Error('GraphQL failed');
    graphQLRequest = async () => {
      throw githubError;
    };
    routedError = null;
    const originalConsoleError = console.error;
    console.error = () => {};

    try {
      await expect(handler({})).rejects.toThrow('Notification Subject Enrichment route failed');
      expect(routedError).toBe(githubError);
    } finally {
      console.error = originalConsoleError;
    }
  });
});
