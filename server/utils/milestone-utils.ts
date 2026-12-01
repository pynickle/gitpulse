import * as z from 'zod';

import { parseZodRequestBody } from '#server/utils/zod-validation-utils';
import type { GitHubIssueType } from '#shared/types/issues';
import type {
  MilestoneIssueAssignee,
  MilestoneIssueItem,
  MilestoneIssueLabel,
  MilestoneIssueSort,
  MilestoneListSort,
  MilestoneSortDirection,
  MilestoneState,
  MilestoneStateFilter,
  RepositoryMilestone,
} from '#shared/types/milestones';
import { serializeMilestoneDueOn } from '#shared/utils/milestones';

import { parsePaginationNumber } from './github-pagination';
import { getStringQueryParam } from './repo-route-utils';

const VALID_MILESTONE_STATES = new Set<MilestoneStateFilter>(['open', 'closed', 'all']);
const VALID_MILESTONE_LIST_SORTS = new Set<MilestoneListSort>(['due_on', 'completeness']);
const VALID_MILESTONE_ISSUE_SORTS = new Set<MilestoneIssueSort>(['updated', 'created', 'comments']);
const VALID_DIRECTIONS = new Set<MilestoneSortDirection>(['asc', 'desc']);

const dueOnInputSchema = z
  .string()
  .trim()
  .nullable()
  .transform((value, ctx) => {
    if (value === null || value === '') return null;
    const serialized = serializeMilestoneDueOn(value);
    if (!serialized) {
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid milestone due date',
      });
      return z.NEVER;
    }
    return serialized;
  });

const createMilestoneBodySchema = z.strictObject({
  title: z.string().trim().min(1),
  due_on: dueOnInputSchema.optional(),
  description: z.string().nullable().optional(),
  state: z.enum(['open', 'closed']).optional(),
});

const updateMilestoneBodySchema = z
  .strictObject({
    title: z.string().trim().min(1).optional(),
    due_on: dueOnInputSchema.optional(),
    description: z.string().nullable().optional(),
    state: z.enum(['open', 'closed']).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

const assignIssueMilestoneBodySchema = z.strictObject({
  milestone: z.number().int().positive().nullable(),
});

function parseEnumQueryParam<T extends string>(
  rawValue: unknown,
  validValues: ReadonlySet<T>,
  defaultValue: T,
  statusMessage: string
): T {
  const value = getStringQueryParam(rawValue);
  if (value === undefined) return defaultValue;
  if (!validValues.has(value as T)) {
    throw createError({
      statusCode: 400,
      statusMessage,
    });
  }
  return value as T;
}

export function parseMilestoneListQuery(query: Record<string, unknown>) {
  return {
    state: parseEnumQueryParam(
      query.state,
      VALID_MILESTONE_STATES,
      'open',
      'Invalid milestone state'
    ),
    sort: parseEnumQueryParam(
      query.sort,
      VALID_MILESTONE_LIST_SORTS,
      'due_on',
      'Invalid milestone sort'
    ),
    direction: parseEnumQueryParam(
      query.direction,
      VALID_DIRECTIONS,
      'asc',
      'Invalid milestone sort direction'
    ),
    page: parsePaginationNumber(query.page, 1),
    perPage: parsePaginationNumber(query.per_page, 30, 100),
  };
}

export function parseMilestoneIssuesQuery(query: Record<string, unknown>) {
  return {
    state: parseEnumQueryParam(
      query.state,
      VALID_MILESTONE_STATES,
      'open',
      'Invalid milestone issue state'
    ),
    sort: parseEnumQueryParam(
      query.sort,
      VALID_MILESTONE_ISSUE_SORTS,
      'updated',
      'Invalid milestone issue sort'
    ),
    direction: parseEnumQueryParam(
      query.direction,
      VALID_DIRECTIONS,
      'desc',
      'Invalid milestone issue sort direction'
    ),
    page: parsePaginationNumber(query.page, 1),
    perPage: parsePaginationNumber(query.per_page, 30, 100),
  };
}

export function parseCreateMilestoneBody(body: unknown) {
  return parseZodRequestBody(
    createMilestoneBodySchema,
    body,
    'Invalid create milestone request body'
  );
}

export function parseUpdateMilestoneBody(body: unknown) {
  return parseZodRequestBody(
    updateMilestoneBodySchema,
    body,
    'Invalid update milestone request body'
  );
}

export function parseAssignIssueMilestoneBody(body: unknown) {
  return parseZodRequestBody(
    assignIssueMilestoneBodySchema,
    body,
    'Invalid issue milestone request body'
  ).milestone;
}

interface RawGitHubMilestone {
  id: number;
  node_id?: string;
  number: number;
  title: string;
  description?: string | null;
  state: string;
  open_issues: number;
  closed_issues: number;
  due_on?: string | null;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  html_url: string;
  creator?: {
    login: string;
    avatar_url?: string | null;
    html_url?: string | null;
  } | null;
}

export function normalizeMilestone(raw: RawGitHubMilestone): RepositoryMilestone {
  const state: MilestoneState = raw.state === 'closed' ? 'closed' : 'open';
  return {
    id: raw.id,
    ...(raw.node_id ? { node_id: raw.node_id } : {}),
    number: raw.number,
    title: raw.title,
    description: raw.description ?? null,
    state,
    open_issues: raw.open_issues ?? 0,
    closed_issues: raw.closed_issues ?? 0,
    due_on: raw.due_on ?? null,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
    closed_at: raw.closed_at ?? null,
    html_url: raw.html_url,
    creator: raw.creator
      ? {
          login: raw.creator.login,
          avatar_url: raw.creator.avatar_url ?? null,
          html_url: raw.creator.html_url ?? null,
        }
      : null,
  };
}

interface RawGitHubIssueItem {
  id: number | bigint;
  number: number;
  title: string;
  state: string;
  state_reason?: string | null;
  draft?: boolean;
  pull_request?: {
    url?: string | null;
    html_url?: string | null;
    merged_at?: string | null;
  };
  comments?: number;
  repository_url?: string;
  html_url: string;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  user?: {
    login?: string;
    avatar_url?: string | null;
  } | null;
  assignees?: Array<{
    id?: number | bigint | string;
    login?: string;
    avatar_url?: string | null;
    html_url?: string | null;
  }> | null;
  labels?: Array<
    | string
    | {
        id?: number | bigint | string;
        name?: string;
        color?: string | null;
      }
  >;
  type?: GitHubIssueType | null;
}

export function normalizeMilestoneIssue(
  raw: RawGitHubIssueItem,
  owner: string,
  repo: string
): MilestoneIssueItem {
  const isPullRequest = Boolean(raw.pull_request);
  const mergedAt = raw.pull_request?.merged_at ?? null;
  const assignees: MilestoneIssueAssignee[] = (raw.assignees ?? [])
    .filter((assignee): assignee is NonNullable<typeof assignee> & { login: string } =>
      Boolean(assignee?.login)
    )
    .map((assignee) => ({
      ...(assignee.id !== undefined
        ? { id: typeof assignee.id === 'bigint' ? Number(assignee.id) : assignee.id }
        : {}),
      login: assignee.login,
      avatar_url: assignee.avatar_url ?? null,
      html_url: assignee.html_url ?? null,
    }));

  const labels: MilestoneIssueLabel[] = (raw.labels ?? [])
    .map((label): MilestoneIssueLabel | null => {
      if (typeof label === 'string') {
        return { name: label, color: 'ededed' };
      }
      if (!label?.name) return null;
      return {
        ...(label.id !== undefined
          ? { id: typeof label.id === 'bigint' ? Number(label.id) : label.id }
          : {}),
        name: label.name,
        color: label.color ?? 'ededed',
      };
    })
    .filter((label): label is MilestoneIssueLabel => label !== null);

  return {
    id: Number(raw.id),
    number: raw.number,
    title: raw.title,
    state: raw.state === 'closed' ? 'closed' : 'open',
    state_reason: raw.state_reason ?? null,
    ...(typeof raw.draft === 'boolean' ? { draft: raw.draft } : {}),
    ...(isPullRequest ? { merged_at: mergedAt } : {}),
    isPullRequest,
    ...(raw.pull_request
      ? {
          pull_request: {
            url: raw.pull_request.url ?? undefined,
            html_url: raw.pull_request.html_url ?? undefined,
            merged_at: mergedAt,
          },
        }
      : {}),
    comments: raw.comments ?? 0,
    repository_url: raw.repository_url || `https://api.github.com/repos/${owner}/${repo}`,
    html_url: raw.html_url,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
    closed_at: raw.closed_at ?? null,
    user: raw.user?.login
      ? {
          login: raw.user.login,
          avatar_url: raw.user.avatar_url ?? null,
        }
      : null,
    assignees,
    labels,
    ...(raw.type ? { type: raw.type } : {}),
  };
}
