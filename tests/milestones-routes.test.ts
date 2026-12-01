import { beforeEach, describe, expect, mock, test } from 'bun:test';

import {
  createApp,
  createError,
  createRouter,
  defineEventHandler,
  getQuery,
  readBody,
  toWebHandler,
  type EventHandler,
} from 'h3';

Object.assign(globalThis, {
  createError,
  defineEventHandler,
  definePrivateApiCoalescedEventHandler: (handler: EventHandler) => defineEventHandler(handler),
  getQuery,
  readBody,
});

interface RestCall {
  route: string;
  parameters: Record<string, unknown>;
}

const restCalls: RestCall[] = [];
let restHandler: (
  route: string,
  parameters: Record<string, unknown>
) => Promise<{ status: number; data: unknown; headers: Record<string, string> }> = async () => ({
  status: 200,
  data: null,
  headers: {},
});

const github = {
  request: async (route: string, parameters: Record<string, unknown>) => {
    restCalls.push({ route, parameters });
    return restHandler(route, parameters);
  },
};

const auth = await import('../server/utils/github-auth-utils');
const githubAdapter = { ...auth, getGitHubClient: async () => github };
void mock.module('#server/utils/github-auth-utils', () => githubAdapter);
void mock.module('../server/utils/github-auth-utils', () => githubAdapter);
void mock.module(
  '#server/utils/repo-route-utils',
  () => import('../server/utils/repo-route-utils')
);
void mock.module(
  '#server/utils/github-pagination',
  () => import('../server/utils/github-pagination')
);
void mock.module(
  '#server/utils/zod-validation-utils',
  () => import('../server/utils/zod-validation-utils')
);
void mock.module('#shared/utils/milestones', () => import('../shared/utils/milestones'));
void mock.module('#server/utils/milestone-utils', () => import('../server/utils/milestone-utils'));

const permissionsGet = (await import('../server/api/repos/[owner]/[repo]/permissions.get')).default;
const milestonesGet = (await import('../server/api/repos/[owner]/[repo]/milestones.get')).default;
const milestonesPost = (await import('../server/api/repos/[owner]/[repo]/milestones.post')).default;
const milestoneGet = (
  await import('../server/api/repos/[owner]/[repo]/milestones/[milestone_number].get')
).default;
const milestonePatch = (
  await import('../server/api/repos/[owner]/[repo]/milestones/[milestone_number].patch')
).default;
const milestoneDelete = (
  await import('../server/api/repos/[owner]/[repo]/milestones/[milestone_number].delete')
).default;
const milestoneIssuesGet = (
  await import('../server/api/repos/[owner]/[repo]/milestones/[milestone_number]/issues.get')
).default;
const issueMilestonePatch = (
  await import('../server/api/repos/[owner]/[repo]/issues/[issue_number]/milestone.patch')
).default;

const router = createRouter()
  .get('/api/repos/:owner/:repo/permissions', permissionsGet)
  .get('/api/repos/:owner/:repo/milestones', milestonesGet)
  .post('/api/repos/:owner/:repo/milestones', milestonesPost)
  .get('/api/repos/:owner/:repo/milestones/:milestone_number', milestoneGet)
  .patch('/api/repos/:owner/:repo/milestones/:milestone_number', milestonePatch)
  .delete('/api/repos/:owner/:repo/milestones/:milestone_number', milestoneDelete)
  .get('/api/repos/:owner/:repo/milestones/:milestone_number/issues', milestoneIssuesGet)
  .patch('/api/repos/:owner/:repo/issues/:issue_number/milestone', issueMilestonePatch);

const fetchApi = toWebHandler(createApp().use(router.handler));

const sampleMilestone = (overrides: Record<string, unknown> = {}) => ({
  id: 101,
  node_id: 'MI_kwDO1',
  number: 4,
  title: 'v1.4.0',
  description: 'Release milestone',
  state: 'open',
  open_issues: 3,
  closed_issues: 7,
  due_on: '2026-12-20T08:00:00Z',
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-30T12:00:00Z',
  closed_at: null,
  html_url: 'https://github.com/acme/widgets/milestone/4',
  creator: {
    login: 'octocat',
    avatar_url: 'https://avatars.githubusercontent.com/u/1',
    html_url: 'https://github.com/octocat',
  },
  ...overrides,
});

beforeEach(() => {
  restCalls.length = 0;
  restHandler = async () => ({ status: 200, data: null, headers: {} });
});

describe('GET /api/repos/:owner/:repo/permissions milestone capabilities', () => {
  test('derives canManageMilestones from push and canEditMilestone from triage', async () => {
    restHandler = async () => ({
      status: 200,
      headers: {},
      data: {
        owner: { type: 'User' },
        permissions: { admin: false, maintain: false, push: false, triage: true, pull: true },
      },
    });

    const response = await fetchApi(
      new Request('https://gitpulse.test/api/repos/acme/widgets/permissions')
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, boolean>;
    expect(body.canManageMilestones).toBe(false);
    expect(body.canEditMilestone).toBe(true);
  });

  test('grants both canManageMilestones and canEditMilestone for push access', async () => {
    restHandler = async () => ({
      status: 200,
      headers: {},
      data: {
        owner: { type: 'User' },
        permissions: { admin: false, maintain: false, push: true, triage: false, pull: true },
      },
    });

    const response = await fetchApi(
      new Request('https://gitpulse.test/api/repos/acme/widgets/permissions')
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, boolean>;
    expect(body.canManageMilestones).toBe(true);
    expect(body.canEditMilestone).toBe(true);
  });
});

describe('GET /api/repos/:owner/:repo/milestones', () => {
  test('proxies validated defaults and normalizes milestone items + pagination', async () => {
    restHandler = async () => ({
      status: 200,
      headers: {
        link: '<https://api.github.com/repositories/1/milestones?page=2>; rel="next", <https://api.github.com/repositories/1/milestones?page=3>; rel="last"',
      },
      data: [sampleMilestone()],
    });

    const response = await fetchApi(
      new Request('https://gitpulse.test/api/repos/acme/widgets/milestones')
    );

    expect(response.status).toBe(200);
    expect(restCalls).toEqual([
      {
        route: 'GET /repos/{owner}/{repo}/milestones',
        parameters: {
          owner: 'acme',
          repo: 'widgets',
          state: 'open',
          sort: 'due_on',
          direction: 'asc',
          page: 1,
          per_page: 30,
        },
      },
    ]);

    const body = (await response.json()) as {
      items: Array<Record<string, unknown>>;
      pagination: Record<string, unknown>;
    };
    expect(body.items).toEqual([sampleMilestone()]);
    expect(body.pagination).toEqual({
      page: 1,
      perPage: 30,
      hasPrev: false,
      hasNext: true,
      totalCount: null,
      totalPages: 3,
    });
  });

  test('passes explicit state, sort, direction, page, and per_page', async () => {
    restHandler = async () => ({ status: 200, headers: {}, data: [] });

    const response = await fetchApi(
      new Request(
        'https://gitpulse.test/api/repos/acme/widgets/milestones?state=all&sort=completeness&direction=desc&page=2&per_page=50'
      )
    );

    expect(response.status).toBe(200);
    expect(restCalls[0]?.parameters).toEqual({
      owner: 'acme',
      repo: 'widgets',
      state: 'all',
      sort: 'completeness',
      direction: 'desc',
      page: 2,
      per_page: 50,
    });
  });

  test('rejects invalid state, sort, or direction without calling GitHub', async () => {
    for (const query of ['state=merged', 'sort=updated', 'direction=sideways']) {
      const response = await fetchApi(
        new Request(`https://gitpulse.test/api/repos/acme/widgets/milestones?${query}`)
      );
      expect(response.status, query).toBe(400);
    }

    expect(restCalls).toEqual([]);
  });
});

describe('GET /api/repos/:owner/:repo/milestones/:milestone_number', () => {
  test('returns a normalized single milestone', async () => {
    restHandler = async () => ({ status: 200, headers: {}, data: sampleMilestone({ number: 9 }) });

    const response = await fetchApi(
      new Request('https://gitpulse.test/api/repos/acme/widgets/milestones/9')
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(sampleMilestone({ number: 9 }));
    expect(restCalls[0]).toEqual({
      route: 'GET /repos/{owner}/{repo}/milestones/{milestone_number}',
      parameters: { owner: 'acme', repo: 'widgets', milestone_number: 9 },
    });
  });

  test('rejects non-positive or non-numeric milestone numbers', async () => {
    for (const bad of ['0', '-2', 'abc']) {
      const response = await fetchApi(
        new Request(`https://gitpulse.test/api/repos/acme/widgets/milestones/${bad}`)
      );
      expect(response.status, bad).toBe(400);
    }

    expect(restCalls).toEqual([]);
  });
});

describe('GET /api/repos/:owner/:repo/milestones/:milestone_number/issues', () => {
  test('proxies unified issues and pull requests with normalized isPullRequest flag', async () => {
    restHandler = async () => ({
      status: 200,
      headers: {},
      data: [
        {
          id: 501,
          number: 12,
          title: 'Fix due date formatting',
          state: 'open',
          state_reason: null,
          comments: 2,
          repository_url: 'https://api.github.com/repos/acme/widgets',
          html_url: 'https://github.com/acme/widgets/issues/12',
          created_at: '2026-11-10T00:00:00Z',
          updated_at: '2026-11-29T00:00:00Z',
          closed_at: null,
          user: { login: 'alice', avatar_url: 'https://avatars.githubusercontent.com/u/2' },
          assignees: [
            { id: 2, login: 'alice', avatar_url: 'https://avatars.githubusercontent.com/u/2' },
          ],
          labels: [{ id: 10, name: 'bug', color: 'd73a4a' }],
        },
        {
          id: 502,
          number: 15,
          title: 'Add milestone API',
          state: 'closed',
          draft: false,
          pull_request: {
            url: 'https://api.github.com/repos/acme/widgets/pulls/15',
            html_url: 'https://github.com/acme/widgets/pull/15',
            merged_at: '2026-11-28T10:00:00Z',
          },
          comments: 4,
          repository_url: 'https://api.github.com/repos/acme/widgets',
          html_url: 'https://github.com/acme/widgets/pull/15',
          created_at: '2026-11-11T00:00:00Z',
          updated_at: '2026-11-28T10:00:00Z',
          closed_at: '2026-11-28T10:00:00Z',
          user: { login: 'bob', avatar_url: 'https://avatars.githubusercontent.com/u/3' },
          assignees: [],
          labels: [],
        },
      ],
    });

    const response = await fetchApi(
      new Request(
        'https://gitpulse.test/api/repos/acme/widgets/milestones/4/issues?state=all&sort=comments&direction=desc&page=1&per_page=20'
      )
    );

    expect(response.status).toBe(200);
    expect(restCalls[0]).toEqual({
      route: 'GET /repos/{owner}/{repo}/issues',
      parameters: {
        owner: 'acme',
        repo: 'widgets',
        milestone: '4',
        state: 'all',
        sort: 'comments',
        direction: 'desc',
        page: 1,
        per_page: 20,
      },
    });

    const body = (await response.json()) as {
      items: Array<{ number: number; isPullRequest: boolean; merged_at?: string | null }>;
      pagination: { page: number; perPage: number };
    };
    expect(body.items).toHaveLength(2);
    expect(body.items[0]?.isPullRequest).toBe(false);
    expect(body.items[1]?.isPullRequest).toBe(true);
    expect(body.items[1]?.merged_at).toBe('2026-11-28T10:00:00Z');
    expect(body.pagination.perPage).toBe(20);
  });

  test('rejects invalid state/sort/direction or milestone number', async () => {
    for (const url of [
      'https://gitpulse.test/api/repos/acme/widgets/milestones/0/issues',
      'https://gitpulse.test/api/repos/acme/widgets/milestones/4/issues?state=invalid',
      'https://gitpulse.test/api/repos/acme/widgets/milestones/4/issues?sort=due_on',
    ]) {
      const response = await fetchApi(new Request(url));
      expect(response.status, url).toBe(400);
    }

    expect(restCalls).toEqual([]);
  });
});

describe('POST /api/repos/:owner/:repo/milestones', () => {
  test('creates a milestone and serializes calendar due_on to UTC ISO', async () => {
    restHandler = async () => ({
      status: 201,
      headers: {},
      data: sampleMilestone({ title: 'v2.0', due_on: '2027-01-15T00:00:00Z' }),
    });

    const response = await fetchApi(
      new Request('https://gitpulse.test/api/repos/acme/widgets/milestones', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: ' v2.0 ',
          due_on: '2027-01-15',
          description: 'Next major release',
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(restCalls[0]).toEqual({
      route: 'POST /repos/{owner}/{repo}/milestones',
      parameters: {
        owner: 'acme',
        repo: 'widgets',
        title: 'v2.0',
        due_on: '2027-01-15T00:00:00Z',
        description: 'Next major release',
      },
    });
  });

  test('rejects missing or blank title and invalid due_on', async () => {
    for (const body of [{}, { title: '   ' }, { title: 'v2', due_on: 'not-a-date' }]) {
      const response = await fetchApi(
        new Request('https://gitpulse.test/api/repos/acme/widgets/milestones', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      );
      expect(response.status).toBe(400);
    }

    expect(restCalls).toEqual([]);
  });

  test('propagates GitHub 422 validation errors such as duplicate titles', async () => {
    restHandler = async () => {
      throw Object.assign(new Error('Validation Failed'), {
        status: 422,
        response: { data: { message: 'Validation Failed', errors: [{ code: 'already_exists' }] } },
      });
    };

    const response = await fetchApi(
      new Request('https://gitpulse.test/api/repos/acme/widgets/milestones', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'v1.4.0' }),
      })
    );

    expect(response.status).toBe(422);
  });
});

describe('PATCH /api/repos/:owner/:repo/milestones/:milestone_number', () => {
  test('passes explicit due_on: null to clear due date and supports state transitions', async () => {
    restHandler = async () => ({
      status: 200,
      headers: {},
      data: sampleMilestone({ state: 'closed', due_on: null }),
    });

    const response = await fetchApi(
      new Request('https://gitpulse.test/api/repos/acme/widgets/milestones/4', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state: 'closed', due_on: null }),
      })
    );

    expect(response.status).toBe(200);
    expect(restCalls[0]).toEqual({
      route: 'PATCH /repos/{owner}/{repo}/milestones/{milestone_number}',
      parameters: {
        owner: 'acme',
        repo: 'widgets',
        milestone_number: 4,
        state: 'closed',
        due_on: null,
      },
    });
  });

  test('rejects empty patch bodies and invalid fields', async () => {
    for (const body of [{}, { title: '  ' }, { state: 'all' }]) {
      const response = await fetchApi(
        new Request('https://gitpulse.test/api/repos/acme/widgets/milestones/4', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      );
      expect(response.status).toBe(400);
    }

    expect(restCalls).toEqual([]);
  });
});

describe('DELETE /api/repos/:owner/:repo/milestones/:milestone_number', () => {
  test('deletes a milestone by number', async () => {
    restHandler = async () => ({ status: 204, headers: {}, data: undefined });

    const response = await fetchApi(
      new Request('https://gitpulse.test/api/repos/acme/widgets/milestones/4', {
        method: 'DELETE',
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(restCalls[0]).toEqual({
      route: 'DELETE /repos/{owner}/{repo}/milestones/{milestone_number}',
      parameters: { owner: 'acme', repo: 'widgets', milestone_number: 4 },
    });
  });
});

describe('PATCH /api/repos/:owner/:repo/issues/:issue_number/milestone', () => {
  test('assigns a milestone and returns the normalized milestone payload', async () => {
    restHandler = async () => ({
      status: 200,
      headers: {},
      data: { number: 42, milestone: sampleMilestone({ number: 4 }) },
    });

    const response = await fetchApi(
      new Request('https://gitpulse.test/api/repos/acme/widgets/issues/42/milestone', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ milestone: 4 }),
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ milestone: sampleMilestone({ number: 4 }) });
    expect(restCalls[0]).toEqual({
      route: 'PATCH /repos/{owner}/{repo}/issues/{issue_number}',
      parameters: { owner: 'acme', repo: 'widgets', issue_number: 42, milestone: 4 },
    });
  });

  test('clears a milestone when milestone is null', async () => {
    restHandler = async () => ({
      status: 200,
      headers: {},
      data: { number: 42, milestone: null },
    });

    const response = await fetchApi(
      new Request('https://gitpulse.test/api/repos/acme/widgets/issues/42/milestone', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ milestone: null }),
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ milestone: null });
    expect(restCalls[0]?.parameters).toEqual({
      owner: 'acme',
      repo: 'widgets',
      issue_number: 42,
      milestone: null,
    });
  });

  test('rejects invalid milestone assignment values', async () => {
    for (const body of [{}, { milestone: 0 }, { milestone: -1 }, { milestone: '4' }]) {
      const response = await fetchApi(
        new Request('https://gitpulse.test/api/repos/acme/widgets/issues/42/milestone', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      );
      expect(response.status).toBe(400);
    }

    expect(restCalls).toEqual([]);
  });
});
