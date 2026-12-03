import type { Octokit } from '@octokit/core';

import type { CommentModeration } from '#shared/types/comment-moderation';
import type { PullRequestCheckRollup } from '#shared/types/pr-checks';
import type { ReactionContent, ReactionSummaryItem } from '#shared/types/reactions';
import type { CommitVerification } from '#shared/types/repos';
import {
  normalizeCopilotReviewEffort,
  type CopilotReviewEffort,
} from '#shared/utils/copilot-review';
import { ISSUE_COMMENT_REACTION_CONTENTS } from '#shared/utils/reactions';

import { restCommentModeration } from './comment-moderation-utils';
import { getPartialGraphQLData } from './github-graphql-utils';
import { stringifyGitHubId } from './github-id-utils';
import { parseLinkHeader } from './github-pagination';
import { mapCommitVerification } from './repo-latest-commit-utils';

type GitHubClient = Octokit;

export interface TimelineWarning {
  code: string;
  scope: string;
  message: string;
}

export interface TimelineCapabilities {
  source: 'rest';
  supportsHistoricalReviewRequests: boolean;
  supportsReviewThreads: 'full' | 'partial' | 'none';
  supportsReferenceSubjects: 'full' | 'partial' | 'minimal';
}

export interface TimelineErrorDescriptor {
  code: string;
  scope: string;
  retryable: boolean;
}

export interface TimelinePayload<T> {
  timeline: T[];
  warnings: TimelineWarning[];
  errors: TimelineErrorDescriptor[];
  capabilities: TimelineCapabilities;
}

interface TimelineCommitPayload {
  oid?: string;
  message?: string;
  messageHeadlineHTML?: string;
  url?: string;
  commitUrl?: string;
  committedDate?: string;
  author?: {
    name?: string;
    user?: ReturnType<typeof mapActor>;
  };
  verification?: CommitVerification;
  checkRollup?: PullRequestCheckRollup | null;
}

interface TimelineReviewCommentPayload {
  moderation?: CommentModeration;
  id?: string;
  threadId?: string;
  author?: ReturnType<typeof mapActor>;
  body?: string;
  createdAt?: string;
  path?: string;
  url?: string;
  diffHunk?: string;
  pullRequestReviewId?: string;
  inReplyToId?: string;
  position?: number;
  originalPosition?: number;
  startLine?: number;
  originalStartLine?: number;
  line?: number;
  originalLine?: number;
  startSide?: string;
  side?: string;
  isResolved?: boolean;
  isOutdated?: boolean;
  resolvedBy?: ReturnType<typeof mapActor>;
}

interface TimelineReviewThreadCommentPayload {
  id?: string;
  databaseId?: number | null;
}

export interface TimelineReviewThreadPayload {
  id?: string;
  isResolved?: boolean;
  isOutdated?: boolean;
  resolvedBy?: ReturnType<typeof mapActor>;
  comments?: {
    nodes?: TimelineReviewThreadCommentPayload[];
  };
}

export interface TimelineReviewThreadMutationResult {
  id: string;
  isResolved: boolean;
  resolvedBy?: ReturnType<typeof mapActor>;
}

export interface TimelineReviewTeamPayload {
  name?: string;
  slug?: string;
  url?: string;
  organizationLogin?: string;
}

export interface TimelineReviewMetadata {
  onBehalfOf?: TimelineReviewTeamPayload[];
  isCopilotCodeReview?: boolean;
  copilotReviewEffort?: CopilotReviewEffort;
}

interface SortableTimelineItem {
  moderation?: CommentModeration;
  kind: string;
  eventType?: string;
  id?: string;
  /** GitHub's node id, the one GraphQL reports as `id`. */
  nodeId?: string;
  createdAt?: string;
  timelineSource?: string;
  commit?: TimelineCommitPayload;
  reviewId?: string;
  commitId?: string;
  pullRequestReviewId?: string;
  inReplyToId?: string;
  reviewComments?: TimelineReviewCommentPayload[];
  dismissal?: {
    actor?: ReturnType<typeof mapActor>;
    createdAt?: string;
    message?: string;
    commitId?: string;
    previousState?: string;
  };
  onBehalfOf?: TimelineReviewTeamPayload[];
  review?: {
    id?: string;
    author?: ReturnType<typeof mapActor>;
    state?: string;
    dismissalMessage?: string;
    dismissalCommitId?: string;
  };
  ref?: { name?: string };
  beforeCommit?: TimelineCommitPayload;
  afterCommit?: TimelineCommitPayload;
  [key: string]: unknown;
}

type BaseTimelineItem = Omit<SortableTimelineItem, 'kind'>;
type TimelineActorPayload = ReturnType<typeof mapActor>;
type TimelineLabelPayload = ReturnType<typeof mapLabel>;

interface MergeableTimelineChange {
  action: string;
  value: string;
  actor?: TimelineActorPayload;
  label?: TimelineLabelPayload;
  assignee?: TimelineActorPayload;
}

const reactionContentKeys: ReactionContent[] = ISSUE_COMMENT_REACTION_CONTENTS;

interface RestUserLike {
  login?: string;
  avatar_url?: string;
  avatarUrl?: string;
  html_url?: string;
  htmlUrl?: string;
  url?: string;
  name?: string;
  slug?: string;
  type?: string;
}

interface TimelineRepoContext {
  owner: string;
  repo: string;
}

const ISSUE_UNSUPPORTED_EVENT_CLASSES = [
  'project_v2_field_history',
  'sub_issue_relationships',
  'blocking_relationships',
  'duplicate_relationships',
  'discussion_conversion_details',
  'comment_deletion_audit',
] as const;

const PR_UNSUPPORTED_EVENT_CLASSES = [
  'historical_review_requests',
  'review_thread_resolution_history',
  'auto_merge_history',
  'merge_queue_history',
  'blocking_relationships',
  'duplicate_relationships',
  'parent_sub_issue_relationships',
  'project_v2_field_history',
] as const;

export const SKIPPED_TIMELINE_EVENTS = new Set(['mentioned', 'subscribed', 'unsubscribed']);

export function omitSkippedTimelineEvents<T extends { event?: unknown }>(
  events: readonly T[]
): T[] {
  return events.filter((rawEvent) => {
    const eventName = rawEvent.event;
    return typeof eventName !== 'string' || !SKIPPED_TIMELINE_EVENTS.has(eventName);
  });
}

const GITHUB_WEB_HOSTS = new Set(['github.com', 'www.github.com']);
const GITHUB_REPO_PATH_PATTERN = /^\/([^/]+)\/([^/]+)(?:\/|$)/;
const GITHUB_PULL_REFERENCE_PATH_PATTERN = /^\/[^/]+\/[^/]+\/pull\/\d+(?:\/|$)/;

export function buildIssueTimelineCapabilities(): TimelineCapabilities {
  return {
    source: 'rest',
    supportsHistoricalReviewRequests: false,
    supportsReviewThreads: 'none',
    supportsReferenceSubjects: 'partial',
  };
}

export function buildPRTimelineCapabilities(): TimelineCapabilities {
  return {
    source: 'rest',
    supportsHistoricalReviewRequests: false,
    supportsReviewThreads: 'partial',
    supportsReferenceSubjects: 'partial',
  };
}

export function validateReviewThreadId(value: unknown): string {
  const threadId = typeof value === 'string' ? value.trim() : '';

  if (!threadId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Review thread id is required',
    });
  }

  return threadId;
}

export function createUnsupportedWarnings(scope: 'issue' | 'pull'): TimelineWarning[] {
  const eventClasses =
    scope === 'issue' ? ISSUE_UNSUPPORTED_EVENT_CLASSES : PR_UNSUPPORTED_EVENT_CLASSES;

  return eventClasses.map((eventClass) => ({
    code: 'unsupported_event_class',
    scope,
    message: `${eventClass} is not fully available from GitHub REST timeline APIs and will be degraded.`,
  }));
}

export function createSubrequestWarning(scope: string, error: unknown): TimelineWarning {
  return {
    code: getTimelineErrorCode(error),
    scope,
    message: getTimelineErrorMessage(error, scope),
  };
}

export function createSubrequestError(scope: string, error: unknown): TimelineErrorDescriptor {
  return {
    code: getTimelineErrorCode(error),
    scope,
    retryable: isRetryableGitHubError(error),
  };
}

export function throwTimelineFatalError(error: unknown, fallbackMessage: string): never {
  const statusCode = getTimelineStatusCode(error);

  throw createError({
    statusCode,
    statusMessage: getTimelineErrorMessage(error, fallbackMessage),
  });
}

function getResponseLinkHeader(response: {
  headers?: Record<string, string | number | undefined>;
}) {
  const headers = response.headers;
  const linkHeader = headers?.link ?? headers?.Link;

  return typeof linkHeader === 'string' ? linkHeader : '';
}

function getResponseHasNextPage(response: {
  headers?: Record<string, string | number | undefined>;
}) {
  const links = parseLinkHeader(getResponseLinkHeader(response));

  return Boolean(links.next);
}

function mapReactionAggregate(value: unknown): ReactionSummaryItem[] {
  if (!value || typeof value !== 'object') {
    return [];
  }

  const reactions = value as Record<string, unknown>;

  return reactionContentKeys.flatMap((content) => {
    const count = Number(reactions[content]);

    if (!Number.isSafeInteger(count) || count < 1) {
      return [];
    }

    return [
      {
        content,
        count,
        viewerHasReacted: false,
        viewerReactionId: null,
      },
    ];
  });
}

export async function fetchPaginatedArray<T>(
  octokit: GitHubClient,
  route: string,
  params: Record<string, unknown>,
  perPage = 100
): Promise<T[]> {
  const results: T[] = [];
  let page = 1;

  while (true) {
    const response = await octokit.request(route, {
      ...params,
      per_page: perPage,
      page,
    });

    const pageItems = Array.isArray(response.data) ? (response.data as T[]) : [];
    results.push(...pageItems);

    if (!getResponseHasNextPage(response)) {
      return results;
    }

    page += 1;
  }
}

export async function fetchTimelinePage<T>(
  octokit: GitHubClient,
  route: string,
  params: Record<string, unknown>,
  page: number,
  perPage = 100
): Promise<{ items: T[]; hasNextPage: boolean }> {
  const response = await octokit.request(route, {
    ...params,
    per_page: perPage,
    page,
  });

  const items = Array.isArray(response.data) ? (response.data as T[]) : [];
  const hasNextPage = getResponseHasNextPage(response);

  return { items, hasNextPage };
}

const PR_REVIEW_THREADS_FIELDS = `
  nodes {
    id
    isResolved
    isOutdated
    resolvedBy {
      login
      avatarUrl
      url
    }
    comments(first: 100) {
      nodes {
        id
        databaseId
      }
    }
  }
  pageInfo {
    hasNextPage
    endCursor
  }
`;

const PR_REVIEW_METADATA_FIELDS = `
  nodes {
    databaseId
    isCopilotCodeReview
    copilotCodeReviewEffort
    onBehalfOf(first: 10) {
      nodes {
        name
        slug
        url
        organization {
          login
        }
      }
    }
  }
  pageInfo {
    hasNextPage
    endCursor
  }
`;

const PR_FORCE_PUSH_FIELDS = `
  nodes {
    ... on HeadRefForcePushedEvent {
      id
      ref { name }
      beforeCommit { oid }
      afterCommit { oid }
    }
    ... on BaseRefForcePushedEvent {
      id
      ref { name }
      beforeCommit { oid }
      afterCommit { oid }
    }
  }
  pageInfo {
    hasNextPage
    endCursor
  }
`;

const PR_AUTOMATIC_BASE_CHANGE_FIELDS = `
  nodes {
    ... on AutomaticBaseChangeSucceededEvent {
      id
      oldBase
      newBase
    }
    ... on AutomaticBaseChangeFailedEvent {
      id
      oldBase
      newBase
    }
  }
  pageInfo {
    hasNextPage
    endCursor
  }
`;

const PR_STACK_CHANGE_FIELDS = `
  nodes {
    ... on AddedToStackEvent {
      id
      stackNumber
    }
    ... on RemovedFromStackEvent {
      id
      stackNumber
    }
  }
  pageInfo {
    hasNextPage
    endCursor
  }
`;

/**
 * One round trip for the connections the timeline needs beyond REST: review
 * threads, review provenance, force-push refs, automatic base changes, and
 * stack membership. They share no pagination state, so each brings its own
 * `pageInfo`; a connection that overflows its first page is finished by the
 * single-purpose fetchers below.
 */
const PR_TIMELINE_SUPPLEMENT_QUERY = `
  query PullRequestTimelineSupplement(
    $owner: String!
    $repo: String!
    $pullNumber: Int!
  ) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $pullNumber) {
        reviewThreads(first: 100) {
          ${PR_REVIEW_THREADS_FIELDS}
        }
        reviews(first: 100) {
          ${PR_REVIEW_METADATA_FIELDS}
        }
        timelineItems(
          first: 100
          itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT, BASE_REF_FORCE_PUSHED_EVENT]
        ) {
          ${PR_FORCE_PUSH_FIELDS}
        }
        automaticBaseChanges: timelineItems(
          first: 100
          itemTypes: [AUTOMATIC_BASE_CHANGE_SUCCEEDED_EVENT, AUTOMATIC_BASE_CHANGE_FAILED_EVENT]
        ) {
          ${PR_AUTOMATIC_BASE_CHANGE_FIELDS}
        }
        stackChanges: timelineItems(
          first: 100
          itemTypes: [ADDED_TO_STACK_EVENT, REMOVED_FROM_STACK_EVENT]
        ) {
          ${PR_STACK_CHANGE_FIELDS}
        }
      }
    }
  }
`;

const PR_REVIEW_THREADS_QUERY = `
  query PullRequestReviewThreads(
    $owner: String!
    $repo: String!
    $pullNumber: Int!
    $cursor: String
  ) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $pullNumber) {
        reviewThreads(first: 100, after: $cursor) {
          ${PR_REVIEW_THREADS_FIELDS}
        }
      }
    }
  }
`;

interface PRReviewThreadsGraphQLResponse {
  repository?: {
    pullRequest?: {
      reviewThreads?: {
        nodes?: (TimelineReviewThreadPayload | null)[] | null;
        pageInfo?: {
          hasNextPage?: boolean;
          endCursor?: string | null;
        } | null;
      } | null;
    } | null;
  } | null;
}

export async function fetchPRReviewThreads(
  octokit: GitHubClient,
  owner: string,
  repo: string,
  pullNumber: number,
  startCursor?: string | null
): Promise<TimelineReviewThreadPayload[]> {
  const threads: TimelineReviewThreadPayload[] = [];
  let cursor: string | null = startCursor ?? null;

  while (true) {
    const response = await octokit.graphql<PRReviewThreadsGraphQLResponse>(
      PR_REVIEW_THREADS_QUERY,
      {
        owner,
        repo,
        pullNumber,
        cursor,
      }
    );
    const reviewThreads = response.repository?.pullRequest?.reviewThreads;

    for (const thread of reviewThreads?.nodes ?? []) {
      if (thread?.id) {
        threads.push(thread);
      }
    }

    if (!reviewThreads?.pageInfo?.hasNextPage || !reviewThreads.pageInfo.endCursor) {
      return threads;
    }

    cursor = reviewThreads.pageInfo.endCursor;
  }
}

const PR_REVIEW_METADATA_QUERY = `
  query PullRequestReviewMetadata(
    $owner: String!
    $repo: String!
    $pullNumber: Int!
    $cursor: String
  ) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $pullNumber) {
        reviews(first: 100, after: $cursor) {
          ${PR_REVIEW_METADATA_FIELDS}
        }
      }
    }
  }
`;

interface TimelineReviewTeamNode {
  name?: string | null;
  slug?: string | null;
  url?: string | null;
  organization?: { login?: string | null } | null;
}

interface PRReviewMetadataNode {
  databaseId?: number | null;
  isCopilotCodeReview?: boolean;
  copilotCodeReviewEffort?: string | null;
  onBehalfOf?: {
    nodes?: Array<TimelineReviewTeamNode | null> | null;
  } | null;
}

interface PRReviewMetadataGraphQLResponse {
  repository?: {
    pullRequest?: {
      reviews?: {
        nodes?: Array<PRReviewMetadataNode | null> | null;
        pageInfo?: {
          hasNextPage?: boolean;
          endCursor?: string | null;
        } | null;
      } | null;
    } | null;
  } | null;
}

/**
 * GraphQL owns team attribution and Copilot provenance/effort, which REST omits.
 */
export async function fetchPRReviewMetadata(
  octokit: GitHubClient,
  owner: string,
  repo: string,
  pullNumber: number,
  startCursor?: string | null
): Promise<Map<string, TimelineReviewMetadata>> {
  const metadataByReviewId = new Map<string, TimelineReviewMetadata>();
  let cursor: string | null = startCursor ?? null;

  while (true) {
    const response = await octokit.graphql<PRReviewMetadataGraphQLResponse>(
      PR_REVIEW_METADATA_QUERY,
      {
        owner,
        repo,
        pullNumber,
        cursor,
      }
    );
    const reviews = response.repository?.pullRequest?.reviews;
    collectReviewMetadata(reviews?.nodes, metadataByReviewId);

    if (!reviews?.pageInfo?.hasNextPage || !reviews.pageInfo.endCursor) {
      return metadataByReviewId;
    }

    cursor = reviews.pageInfo.endCursor;
  }
}

/** Teams and Copilot provenance, keyed by review id, from either fetcher's nodes. */
function collectReviewMetadata(
  nodes: Array<PRReviewMetadataNode | null> | null | undefined,
  into: Map<string, TimelineReviewMetadata>
) {
  for (const review of nodes ?? []) {
    if (review?.databaseId == null) continue;

    const teams = (review.onBehalfOf?.nodes ?? []).flatMap((team) =>
      team
        ? [
            {
              name: team.name ?? undefined,
              slug: team.slug ?? undefined,
              url: team.url ?? undefined,
              organizationLogin: team.organization?.login ?? undefined,
            },
          ]
        : []
    );

    if (teams.length || review.isCopilotCodeReview) {
      into.set(String(review.databaseId), {
        ...(teams.length ? { onBehalfOf: teams } : {}),
        ...(review.isCopilotCodeReview
          ? {
              isCopilotCodeReview: true,
              copilotReviewEffort: normalizeCopilotReviewEffort(review.copilotCodeReviewEffort),
            }
          : {}),
      });
    }
  }
}

/**
 * REST reports a force push with no ref and no commits, so the branch and both
 * ends of the rewrite come from GraphQL. `id` is the same node id REST reports as
 * `node_id`, which is what joins the two.
 */
const PR_FORCE_PUSH_QUERY = `
  query PullRequestForcePushes(
    $owner: String!
    $repo: String!
    $pullNumber: Int!
    $cursor: String
  ) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $pullNumber) {
        timelineItems(
          first: 100
          after: $cursor
          itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT, BASE_REF_FORCE_PUSHED_EVENT]
        ) {
          ${PR_FORCE_PUSH_FIELDS}
        }
      }
    }
  }
`;

/**
 * REST records an automatic base change with no branch names. `id` matches the
 * node id REST reports as `node_id`.
 */
const PR_AUTOMATIC_BASE_CHANGE_QUERY = `
  query PullRequestAutomaticBaseChanges(
    $owner: String!
    $repo: String!
    $pullNumber: Int!
    $cursor: String
  ) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $pullNumber) {
        automaticBaseChanges: timelineItems(
          first: 100
          after: $cursor
          itemTypes: [AUTOMATIC_BASE_CHANGE_SUCCEEDED_EVENT, AUTOMATIC_BASE_CHANGE_FAILED_EVENT]
        ) {
          ${PR_AUTOMATIC_BASE_CHANGE_FIELDS}
        }
      }
    }
  }
`;

/**
 * REST records a stack membership change with no stack number. `id` matches the
 * node id REST reports as `node_id`.
 */
const PR_STACK_CHANGE_QUERY = `
  query PullRequestStackChanges(
    $owner: String!
    $repo: String!
    $pullNumber: Int!
    $cursor: String
  ) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $pullNumber) {
        stackChanges: timelineItems(
          first: 100
          after: $cursor
          itemTypes: [ADDED_TO_STACK_EVENT, REMOVED_FROM_STACK_EVENT]
        ) {
          ${PR_STACK_CHANGE_FIELDS}
        }
      }
    }
  }
`;

/** One force push, as GraphQL reports it. `id` matches REST's `node_id`. */
export interface TimelineForcePushRef {
  id: string;
  refName?: string;
  beforeOid?: string;
  afterOid?: string;
}

/** One automatic base change. `id` matches REST's `node_id`. */
export interface TimelineAutomaticBaseChange {
  id: string;
  oldBase: string;
  newBase: string;
}

/** One stack membership change. `id` matches REST's `node_id`. */
export interface TimelineStackChange {
  id: string;
  stackNumber?: number;
}

interface PRForcePushGraphQLNode {
  id?: string | null;
  ref?: { name?: string | null } | null;
  beforeCommit?: { oid?: string | null } | null;
  afterCommit?: { oid?: string | null } | null;
}

interface PRForcePushesGraphQLResponse {
  repository?: {
    pullRequest?: {
      timelineItems?: {
        nodes?: Array<PRForcePushGraphQLNode | null> | null;
        pageInfo?: {
          hasNextPage?: boolean;
          endCursor?: string | null;
        } | null;
      } | null;
    } | null;
  } | null;
}

interface PRAutomaticBaseChangeGraphQLNode {
  id?: string | null;
  oldBase?: string | null;
  newBase?: string | null;
}

interface PRStackChangeGraphQLNode {
  id?: string | null;
  stackNumber?: number | null;
}

interface PRTimelinePageInfo {
  hasNextPage?: boolean;
  endCursor?: string | null;
}

interface PRAutomaticBaseChangesGraphQLResponse {
  repository?: {
    pullRequest?: {
      automaticBaseChanges?: {
        nodes?: Array<PRAutomaticBaseChangeGraphQLNode | null> | null;
        pageInfo?: PRTimelinePageInfo | null;
      } | null;
    } | null;
  } | null;
}

interface PRStackChangesGraphQLResponse {
  repository?: {
    pullRequest?: {
      stackChanges?: {
        nodes?: Array<PRStackChangeGraphQLNode | null> | null;
        pageInfo?: PRTimelinePageInfo | null;
      } | null;
    } | null;
  } | null;
}

type PRTimelineSupplementGraphQLResponse = PRReviewThreadsGraphQLResponse &
  PRReviewMetadataGraphQLResponse &
  PRForcePushesGraphQLResponse &
  PRAutomaticBaseChangesGraphQLResponse &
  PRStackChangesGraphQLResponse;

/**
 * The branch and both ends of every force push on a pull request. REST omits all
 * three, so a force-push row would otherwise name no branch and no commits.
 */
export async function fetchPRForcePushRefs(
  octokit: GitHubClient,
  owner: string,
  repo: string,
  pullNumber: number,
  startCursor?: string | null
): Promise<TimelineForcePushRef[]> {
  const refs: TimelineForcePushRef[] = [];
  let cursor: string | null = startCursor ?? null;

  while (true) {
    const response = await octokit.graphql<PRForcePushesGraphQLResponse>(PR_FORCE_PUSH_QUERY, {
      owner,
      repo,
      pullNumber,
      cursor,
    });
    const items = response.repository?.pullRequest?.timelineItems;
    refs.push(...toForcePushRefs(items?.nodes));

    if (!items?.pageInfo?.hasNextPage || !items.pageInfo.endCursor) {
      return refs;
    }

    cursor = items.pageInfo.endCursor;
  }
}

/** Both bases of every automatic base change. REST omits them. */
export async function fetchPRAutomaticBaseChanges(
  octokit: GitHubClient,
  owner: string,
  repo: string,
  pullNumber: number,
  startCursor?: string | null
): Promise<TimelineAutomaticBaseChange[]> {
  const changes: TimelineAutomaticBaseChange[] = [];
  let cursor: string | null = startCursor ?? null;

  while (true) {
    const response = await octokit.graphql<PRAutomaticBaseChangesGraphQLResponse>(
      PR_AUTOMATIC_BASE_CHANGE_QUERY,
      {
        owner,
        repo,
        pullNumber,
        cursor,
      }
    );
    const items = response.repository?.pullRequest?.automaticBaseChanges;
    changes.push(...toAutomaticBaseChanges(items?.nodes));

    if (!items?.pageInfo?.hasNextPage || !items.pageInfo.endCursor) {
      return changes;
    }

    cursor = items.pageInfo.endCursor;
  }
}

/** The stack number of every membership change. REST omits it. */
export async function fetchPRStackChanges(
  octokit: GitHubClient,
  owner: string,
  repo: string,
  pullNumber: number,
  startCursor?: string | null
): Promise<TimelineStackChange[]> {
  const changes: TimelineStackChange[] = [];
  let cursor: string | null = startCursor ?? null;

  while (true) {
    const response = await octokit.graphql<PRStackChangesGraphQLResponse>(PR_STACK_CHANGE_QUERY, {
      owner,
      repo,
      pullNumber,
      cursor,
    });
    const items = response.repository?.pullRequest?.stackChanges;
    changes.push(...toStackChanges(items?.nodes));

    if (!items?.pageInfo?.hasNextPage || !items.pageInfo.endCursor) {
      return changes;
    }

    cursor = items.pageInfo.endCursor;
  }
}

export interface PRTimelineSupplement {
  reviewThreads: TimelineReviewThreadPayload[];
  reviewMetadata: Map<string, TimelineReviewMetadata>;
  forcePushRefs: TimelineForcePushRef[];
  automaticBaseChanges: TimelineAutomaticBaseChange[];
  stackChanges: TimelineStackChange[];
}

/**
 * Everything the timeline needs from GraphQL, in one round trip. A connection that
 * overflows its first page is finished by its own fetcher, which is rare enough that
 * paying a second request then beats paying one on every pull request.
 */
export async function fetchPRTimelineSupplement(
  octokit: GitHubClient,
  owner: string,
  repo: string,
  pullNumber: number
): Promise<PRTimelineSupplement> {
  let response: PRTimelineSupplementGraphQLResponse;
  try {
    response = await octokit.graphql<PRTimelineSupplementGraphQLResponse>(
      PR_TIMELINE_SUPPLEMENT_QUERY,
      {
        owner,
        repo,
        pullNumber,
      }
    );
  } catch (error) {
    const partial = getPartialGraphQLData<PRTimelineSupplementGraphQLResponse>(error);
    if (!partial) throw error;
    response = partial;
  }

  const pullRequest = response.repository?.pullRequest;
  const reviewThreads = (pullRequest?.reviewThreads?.nodes ?? []).filter(
    (thread): thread is TimelineReviewThreadPayload => Boolean(thread?.id)
  );
  const reviewMetadata = new Map<string, TimelineReviewMetadata>();
  collectReviewMetadata(pullRequest?.reviews?.nodes, reviewMetadata);
  const forcePushRefs = toForcePushRefs(pullRequest?.timelineItems?.nodes);
  const automaticBaseChanges = toAutomaticBaseChanges(pullRequest?.automaticBaseChanges?.nodes);
  const stackChanges = toStackChanges(pullRequest?.stackChanges?.nodes);

  const threadsPage = pullRequest?.reviewThreads?.pageInfo;
  const reviewsPage = pullRequest?.reviews?.pageInfo;
  const forcePushesPage = pullRequest?.timelineItems?.pageInfo;
  const baseChangesPage = pullRequest?.automaticBaseChanges?.pageInfo;
  const stackChangesPage = pullRequest?.stackChanges?.pageInfo;

  const [moreThreads, moreMetadata, moreForcePushes, moreBaseChanges, moreStackChanges] =
    await Promise.all([
      threadsPage?.hasNextPage && threadsPage.endCursor
        ? fetchPRReviewThreads(octokit, owner, repo, pullNumber, threadsPage.endCursor).catch(
            (error) => {
              console.warn('[Timeline] Failed to paginate review threads:', error);
              return [] as TimelineReviewThreadPayload[];
            }
          )
        : [],
      reviewsPage?.hasNextPage && reviewsPage.endCursor
        ? fetchPRReviewMetadata(octokit, owner, repo, pullNumber, reviewsPage.endCursor).catch(
            (error) => {
              console.warn('[Timeline] Failed to paginate review metadata:', error);
              return new Map<string, TimelineReviewMetadata>();
            }
          )
        : new Map<string, TimelineReviewMetadata>(),
      forcePushesPage?.hasNextPage && forcePushesPage.endCursor
        ? fetchPRForcePushRefs(octokit, owner, repo, pullNumber, forcePushesPage.endCursor).catch(
            (error) => {
              console.warn('[Timeline] Failed to paginate force-push refs:', error);
              return [] as TimelineForcePushRef[];
            }
          )
        : [],
      baseChangesPage?.hasNextPage && baseChangesPage.endCursor
        ? fetchPRAutomaticBaseChanges(
            octokit,
            owner,
            repo,
            pullNumber,
            baseChangesPage.endCursor
          ).catch((error) => {
            console.warn('[Timeline] Failed to paginate automatic base changes:', error);
            return [] as TimelineAutomaticBaseChange[];
          })
        : [],
      stackChangesPage?.hasNextPage && stackChangesPage.endCursor
        ? fetchPRStackChanges(octokit, owner, repo, pullNumber, stackChangesPage.endCursor).catch(
            (error) => {
              console.warn('[Timeline] Failed to paginate stack changes:', error);
              return [] as TimelineStackChange[];
            }
          )
        : [],
    ]);

  for (const [id, metadata] of moreMetadata) {
    if (!reviewMetadata.has(id)) reviewMetadata.set(id, metadata);
  }

  return {
    reviewThreads: mergeById(reviewThreads, moreThreads),
    reviewMetadata,
    forcePushRefs: mergeById(forcePushRefs, moreForcePushes),
    automaticBaseChanges: mergeById(automaticBaseChanges, moreBaseChanges),
    stackChanges: mergeById(stackChanges, moreStackChanges),
  };
}

/** Joins two pages of the same connection, keeping the first page's order. */
function mergeById<T extends { id?: string }>(first: T[], rest: T[]): T[] {
  const seen = new Set(first.map((item) => item.id));
  return [...first, ...rest.filter((item) => !seen.has(item.id))];
}

/** The node shape both force-push fragments share, as the query returns it. */
function toForcePushRefs(
  nodes: Array<PRForcePushGraphQLNode | null> | null | undefined
): TimelineForcePushRef[] {
  return (nodes ?? []).flatMap((node) =>
    node?.id
      ? [
          {
            id: node.id,
            ...(node.ref?.name ? { refName: node.ref.name } : {}),
            ...(node.beforeCommit?.oid ? { beforeOid: node.beforeCommit.oid } : {}),
            ...(node.afterCommit?.oid ? { afterOid: node.afterCommit.oid } : {}),
          },
        ]
      : []
  );
}

function toAutomaticBaseChanges(
  nodes: Array<PRAutomaticBaseChangeGraphQLNode | null> | null | undefined
): TimelineAutomaticBaseChange[] {
  return (nodes ?? []).flatMap((node) =>
    node?.id && node.oldBase && node.newBase
      ? [{ id: node.id, oldBase: node.oldBase, newBase: node.newBase }]
      : []
  );
}

function toStackChanges(
  nodes: Array<PRStackChangeGraphQLNode | null> | null | undefined
): TimelineStackChange[] {
  return (nodes ?? []).flatMap((node) => {
    if (!node?.id) return [];
    const stackNumber =
      typeof node.stackNumber === 'number' &&
      Number.isInteger(node.stackNumber) &&
      node.stackNumber >= 1
        ? node.stackNumber
        : undefined;
    return [{ id: node.id, ...(stackNumber ? { stackNumber } : {}) }];
  });
}

/**
 * Writes the GraphQL refs onto the force-push events REST already placed, keyed by
 * the node id both APIs share. An event GraphQL never named keeps what it had.
 */
export function applyPRForcePushRefs(items: SortableTimelineItem[], refs: TimelineForcePushRef[]) {
  if (!refs.length) return;

  const byId = new Map(refs.map((ref) => [ref.id, ref]));

  for (const item of items) {
    if (item.eventType !== 'head_ref_force_pushed' && item.eventType !== 'base_ref_force_pushed') {
      continue;
    }

    // `id` is REST's numeric event id; the node id is what GraphQL keys on.
    const ref = item.nodeId ? byId.get(item.nodeId) : undefined;
    if (!ref) continue;

    if (ref.refName) {
      item.ref = { ...item.ref, name: ref.refName };
    }
    if (ref.beforeOid) {
      item.beforeCommit = mapOptionalCommit(ref.beforeOid, item.beforeCommit?.commitUrl);
    }
    if (ref.afterOid) {
      item.afterCommit = mapOptionalCommit(ref.afterOid, item.afterCommit?.commitUrl);
    }
  }
}

/**
 * Writes the GraphQL bases onto the automatic base-change events REST already
 * placed, keyed by the node id both APIs share. An unmatched event keeps its
 * empty bases, and the row omits the from/to clause.
 */
export function applyPRAutomaticBaseChanges(
  items: SortableTimelineItem[],
  changes: TimelineAutomaticBaseChange[]
) {
  if (!changes.length) return;

  const byId = new Map(changes.map((change) => [change.id, change]));

  for (const item of items) {
    if (
      item.eventType !== 'automatic_base_change_succeeded' &&
      item.eventType !== 'automatic_base_change_failed'
    ) {
      continue;
    }

    const change = item.nodeId ? byId.get(item.nodeId) : undefined;
    if (!change) continue;

    item.oldBase = change.oldBase;
    item.newBase = change.newBase;
  }
}

/**
 * Writes the GraphQL stack number onto the membership events REST already placed.
 * An unmatched event stays a row with no number.
 */
export function applyPRStackChanges(items: SortableTimelineItem[], changes: TimelineStackChange[]) {
  if (!changes.length) return;

  const byId = new Map(changes.map((change) => [change.id, change]));

  for (const item of items) {
    if (item.eventType !== 'added_to_stack' && item.eventType !== 'removed_from_stack') {
      continue;
    }

    const change = item.nodeId ? byId.get(item.nodeId) : undefined;
    if (!change?.stackNumber) continue;

    item.stackNumber = change.stackNumber;
  }
}

const RESOLVE_REVIEW_THREAD_MUTATION = `
  mutation ResolveReviewThread($threadId: ID!) {
    resolveReviewThread(input: { threadId: $threadId }) {
      thread {
        id
        isResolved
        resolvedBy {
          login
          avatarUrl
          url
        }
      }
    }
  }
`;

const UNRESOLVE_REVIEW_THREAD_MUTATION = `
  mutation UnresolveReviewThread($threadId: ID!) {
    unresolveReviewThread(input: { threadId: $threadId }) {
      thread {
        id
        isResolved
        resolvedBy {
          login
          avatarUrl
          url
        }
      }
    }
  }
`;

interface ResolveReviewThreadGraphQLResponse {
  resolveReviewThread?: {
    thread?: TimelineReviewThreadPayload | null;
  } | null;
}

interface UnresolveReviewThreadGraphQLResponse {
  unresolveReviewThread?: {
    thread?: TimelineReviewThreadPayload | null;
  } | null;
}

function normalizeReviewThreadMutationResult(
  thread: TimelineReviewThreadPayload | null | undefined,
  fallbackThreadId: string,
  fallbackResolved: boolean
): TimelineReviewThreadMutationResult {
  const threadId = validateReviewThreadId(thread?.id ?? fallbackThreadId);

  return {
    id: threadId,
    isResolved: typeof thread?.isResolved === 'boolean' ? thread.isResolved : fallbackResolved,
    resolvedBy: mapActor(thread?.resolvedBy),
  };
}

export async function setPullRequestReviewThreadResolved(
  octokit: GitHubClient,
  threadId: string,
  resolved: boolean
): Promise<TimelineReviewThreadMutationResult> {
  if (resolved) {
    const response = await octokit.graphql<ResolveReviewThreadGraphQLResponse>(
      RESOLVE_REVIEW_THREAD_MUTATION,
      { threadId }
    );

    return normalizeReviewThreadMutationResult(
      response.resolveReviewThread?.thread,
      threadId,
      true
    );
  }

  const response = await octokit.graphql<UnresolveReviewThreadGraphQLResponse>(
    UNRESOLVE_REVIEW_THREAD_MUTATION,
    { threadId }
  );

  return normalizeReviewThreadMutationResult(
    response.unresolveReviewThread?.thread,
    threadId,
    false
  );
}

export function sortTimelineItems<T extends SortableTimelineItem>(timeline: T[]): T[] {
  return [...timeline].sort((left, right) => {
    const leftRecord = left as { createdAt?: string; commit?: { committedDate?: string } };
    const rightRecord = right as { createdAt?: string; commit?: { committedDate?: string } };
    const leftDate =
      Date.parse(leftRecord.createdAt ?? leftRecord.commit?.committedDate ?? '') || 0;
    const rightDate =
      Date.parse(rightRecord.createdAt ?? rightRecord.commit?.committedDate ?? '') || 0;

    if (leftDate !== rightDate) {
      return leftDate - rightDate;
    }

    return 0;
  });
}

export function normalizeTimelineStateItems<T extends SortableTimelineItem>(timeline: T[]): T[] {
  const normalized: SortableTimelineItem[] = [];

  for (const timelineItem of timeline) {
    const item = normalizeAssigneeTimelineItem(timelineItem);
    const previous = normalized[normalized.length - 1];
    const merged = mergeAdjacentTimelineStateChanges(previous, item);

    if (merged) {
      normalized[normalized.length - 1] = merged;
      continue;
    }

    normalized.push(item);
  }

  return normalized as T[];
}

export const normalizePRTimelineItems = normalizeTimelineStateItems;

function normalizeAssigneeTimelineItem(item: SortableTimelineItem): SortableTimelineItem {
  const change = getAssigneeChange(item);
  if (!change) {
    return item;
  }

  const actorLogin = getActorLogin(item.actor);
  const assigneeLogin = getActorLogin(item.assignee);

  if (item.eventType === 'assigned' && actorLogin && actorLogin === assigneeLogin) {
    return {
      ...item,
      displayText: 'self-assigned this',
    };
  }

  return {
    ...item,
    displayText: `${change.action} ${change.value}`,
  };
}

function mergeAdjacentTimelineStateChanges(
  previous: SortableTimelineItem | undefined,
  current: SortableTimelineItem
): SortableTimelineItem | undefined {
  if (!previous) {
    return undefined;
  }

  const mergedAssignees = mergeAdjacentAssigneeChanges(previous, current);
  if (mergedAssignees) {
    return mergedAssignees;
  }

  return mergeAdjacentLabelChanges(previous, current);
}

function mergeAdjacentAssigneeChanges(
  previous: SortableTimelineItem,
  current: SortableTimelineItem
): SortableTimelineItem | undefined {
  const currentChange = getAssigneeChange(current);
  if (!currentChange) {
    return undefined;
  }

  const assigneeChanges = mergeTimelineChanges(getAssigneeChanges(previous), currentChange);
  if (!assigneeChanges) {
    return undefined;
  }

  return {
    ...previous,
    id: mergeTimelineIds(previous, current),
    eventType: 'assignees_changed',
    assignee: currentChange.assignee,
    assigneeChanges,
    displayText: formatTimelineChanges(assigneeChanges),
    hasMixedActors: hasMixedChangeActors(assigneeChanges),
  };
}

function mergeAdjacentLabelChanges(
  previous: SortableTimelineItem,
  current: SortableTimelineItem
): SortableTimelineItem | undefined {
  const currentChange = getLabelChange(current);
  if (!currentChange) {
    return undefined;
  }

  const labelChanges = mergeTimelineChanges(getLabelChanges(previous), currentChange);
  if (!labelChanges) {
    return undefined;
  }

  return {
    ...previous,
    id: mergeTimelineIds(previous, current),
    eventType: 'labels_changed',
    label: currentChange.label,
    labelChanges,
    displayText: formatTimelineChanges(labelChanges),
    hasMixedActors: hasMixedChangeActors(labelChanges),
  };
}

function getAssigneeChanges(item: SortableTimelineItem): MergeableTimelineChange[] {
  if (Array.isArray(item.assigneeChanges)) {
    return item.assigneeChanges.filter(isMergeableTimelineChange);
  }

  const change = getAssigneeChange(item);
  return change ? [change] : [];
}

function getAssigneeChange(item: SortableTimelineItem): MergeableTimelineChange | undefined {
  if (item.eventType !== 'assigned' && item.eventType !== 'unassigned') {
    return undefined;
  }

  const assignee = item.assignee as TimelineActorPayload;
  const value = getActorDisplayName(assignee);
  if (!value) {
    return undefined;
  }

  return {
    action: item.eventType,
    value,
    actor: item.actor as TimelineActorPayload,
    assignee,
  };
}

function getLabelChanges(item: SortableTimelineItem): MergeableTimelineChange[] {
  if (Array.isArray(item.labelChanges)) {
    return item.labelChanges.filter(isMergeableTimelineChange);
  }

  const change = getLabelChange(item);
  return change ? [change] : [];
}

function getLabelChange(item: SortableTimelineItem): MergeableTimelineChange | undefined {
  if (item.eventType !== 'labeled' && item.eventType !== 'unlabeled') {
    return undefined;
  }

  const label = item.label as TimelineLabelPayload;
  const value = typeof label?.name === 'string' ? label.name.trim() : '';
  if (!value) {
    return undefined;
  }

  return {
    action: item.eventType === 'labeled' ? 'added label' : 'removed label',
    value,
    actor: item.actor as TimelineActorPayload,
    label,
  };
}

function mergeTimelineChanges(
  previousChanges: MergeableTimelineChange[],
  currentChange: MergeableTimelineChange
): MergeableTimelineChange[] | undefined {
  if (!previousChanges.length) {
    return undefined;
  }

  const currentActor = getActorLogin(currentChange.actor);
  if (!currentActor) {
    return undefined;
  }

  const allChangesHaveCurrentActor = previousChanges.every(
    (change) => getActorLogin(change.actor) === currentActor
  );

  return allChangesHaveCurrentActor ? [...previousChanges, currentChange] : undefined;
}

function formatTimelineChanges(changes: MergeableTimelineChange[]) {
  const hasMixedActors = hasMixedChangeActors(changes);
  const phrases = changes.map((change) => formatTimelineChangePhrase(change, hasMixedActors));

  if (phrases.length < 2) {
    return phrases[0] ?? '';
  }

  if (phrases.length === 2) {
    return `${phrases[0]} and ${phrases[1]}`;
  }

  return `${phrases.slice(0, -1).join(', ')}, and ${phrases[phrases.length - 1]}`;
}

function formatTimelineChangePhrase(change: MergeableTimelineChange, includeActor: boolean) {
  const actor = includeActor ? getActorDisplayName(change.actor) : '';
  const phrase = `${change.action} ${change.value}`;
  return actor ? `${actor} ${phrase}` : phrase;
}

function isMergeableTimelineChange(value: unknown): value is MergeableTimelineChange {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const change = value as Partial<MergeableTimelineChange>;
  return typeof change.action === 'string' && typeof change.value === 'string';
}

function hasMixedChangeActors(changes: MergeableTimelineChange[]) {
  const logins = changes
    .map((change) => getActorLogin(change.actor))
    .filter((login): login is string => Boolean(login));

  return new Set(logins).size > 1;
}

function mergeTimelineIds(previous: SortableTimelineItem, current: SortableTimelineItem) {
  const ids = [previous.id, current.id].filter((id): id is string => Boolean(id));
  return ids.length ? ids.join(':') : (previous.id ?? current.id);
}

function getActorLogin(actor: unknown) {
  const login = (actor as { login?: unknown } | undefined)?.login;
  return typeof login === 'string' ? login.trim().toLowerCase() : '';
}

function getActorDisplayName(actor: TimelineActorPayload) {
  const login = typeof actor?.login === 'string' ? actor.login.trim() : '';
  const name = typeof actor?.name === 'string' ? actor.name.trim() : '';
  return login || name;
}

export function normalizeIssueTimelineEvent(
  rawEvent: Record<string, any>,
  context: TimelineRepoContext
): SortableTimelineItem {
  const eventName = String(rawEvent.event ?? 'unknown');
  const baseItem = buildBaseTimelineItem(rawEvent);

  switch (eventName) {
    case 'commented':
      return {
        moderation: restCommentModeration('IssueComment', rawEvent),
        ...baseItem,
        kind: 'comment',
        eventType: eventName,
        author: mapActor(rawEvent.actor ?? rawEvent.user),
        body: rawEvent.body ?? '',
        url: rawEvent.html_url,
        reactions: mapReactionAggregate(rawEvent.reactions),
      };
    case 'sub_issue_added': {
      const subIssue = mapTimelineReferenceTarget(rawEvent.sub_issue);
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        subIssue,
        degraded: !subIssue,
        displayText: subIssue ? undefined : 'target issue details are unavailable',
      };
    }
    case 'parent_issue_added':
    case 'parent_issue_removed': {
      const parent = mapTimelineReferenceTarget(rawEvent.parent_issue);
      if (!parent) {
        return createUnavailableEvent(baseItem, eventName, 'parent');
      }

      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        parent,
      };
    }
    case 'cross-referenced': {
      const source = mapReferencedSource(rawEvent.source);
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        source,
        willCloseTarget: Boolean(rawEvent.source?.issue?.pull_request?.merged_at),
        degraded: !source,
        displayText: source
          ? undefined
          : 'referenced this issue from a resource that is no longer fully visible',
      };
    }
    case 'connected':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        source: mapReference(rawEvent.source?.issue ?? rawEvent.source, context),
        subject: mapReference(rawEvent.subject?.issue ?? rawEvent.subject, context),
      };
    case 'disconnected':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        source: mapReference(rawEvent.source?.issue ?? rawEvent.source, context),
        subject: mapReference(rawEvent.subject?.issue ?? rawEvent.subject, context),
      };
    case 'assigned':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        assignee: mapActor(rawEvent.assignee),
      };
    case 'unassigned':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        assignee: mapActor(rawEvent.assignee),
      };
    case 'labeled':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        label: mapLabel(rawEvent.label),
      };
    case 'unlabeled':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        label: mapLabel(rawEvent.label),
      };
    case 'issue_type_added':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        issueType: mapIssueType(rawEvent.issue_type ?? rawEvent.issueType),
      };
    case 'issue_type_changed':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        prevIssueType: mapIssueType(
          rawEvent.prev_issue_type ?? rawEvent.previous_issue_type ?? rawEvent.prevIssueType
        ),
        issueType: mapIssueType(rawEvent.issue_type ?? rawEvent.issueType),
      };
    case 'issue_type_removed':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        issueType: mapIssueType(rawEvent.issue_type ?? rawEvent.issueType),
      };
    case 'milestoned':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        milestoneTitle: rawEvent.milestone?.title,
      };
    case 'demilestoned':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        milestoneTitle: rawEvent.milestone?.title,
      };
    case 'renamed':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        previousTitle: rawEvent.rename?.from,
        currentTitle: rawEvent.rename?.to,
      };
    case 'locked':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        lockReason: rawEvent.lock_reason,
      };
    case 'unlocked':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
      };
    case 'closed':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        stateReason: rawEvent.state_reason,
        ...(rawEvent.duplicate_of ? { duplicate: rawEvent.duplicate_of } : {}),
      };
    case 'reopened':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
      };
    case 'archived':
    case 'unarchived':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
      };
    case 'pinned':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
      };
    case 'unpinned':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
      };
    case 'referenced':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        commit: {
          oid: rawEvent.commit_id,
          commitUrl: rawEvent.commit_url,
          url: rawEvent.commit_url,
          messageHeadlineHTML: rawEvent.commit_id
            ? `Referenced by commit <code>${rawEvent.commit_id.slice(0, 7)}</code>`
            : undefined,
        },
        degraded: !rawEvent.commit_id,
      };
    case 'moved_columns_in_project':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        previousProjectColumnName: rawEvent.previous_column_name,
        projectColumnName: rawEvent.project_card?.column_name ?? rawEvent.column_name,
      };
    case 'added_to_project':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        project: mapProject(rawEvent.project_card?.project_url, rawEvent.project_card?.project_id),
        projectColumnName: rawEvent.project_card?.column_name,
      };
    case 'removed_from_project':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        project: mapProject(rawEvent.project_card?.project_url, rawEvent.project_card?.project_id),
        projectColumnName: rawEvent.project_card?.column_name,
      };
    case 'converted_note_to_issue':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
      };
    case 'converted_to_discussion':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        discussion: {
          title: rawEvent.discussion?.title ?? rawEvent.title,
        },
      };
    case 'marked_as_duplicate':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        duplicate: mapReference(rawEvent.duplicate ?? rawEvent.canonical, context),
      };
    case 'unmarked_as_duplicate':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        duplicate: mapReference(rawEvent.duplicate ?? rawEvent.canonical, context),
      };
    case 'transferred':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        fromRepository: mapTransferredRepository(rawEvent, context),
      };
    case 'user_blocked':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        subject: mapBlockedSubject(rawEvent.blocked_user ?? rawEvent.subject ?? rawEvent.user),
      };
    case 'merged':
      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        commit: {
          oid: rawEvent.commit_id,
          commitUrl: rawEvent.commit_url,
          url: rawEvent.commit_url,
        },
      };
    case 'committed':
      return {
        ...baseItem,
        kind: 'commit',
        eventType: eventName,
        commit: mapCommitPayload(rawEvent),
      };
    case 'blocked_by_added':
    case 'blocked_by_removed': {
      const blockedIssue = mapTimelineReferenceTarget(rawEvent.blocked_by);
      if (!blockedIssue) {
        return createUnavailableEvent(baseItem, eventName, 'blocking');
      }

      return {
        ...baseItem,
        kind: 'event',
        eventType: eventName,
        blockedIssue,
      };
    }
    case 'blocking_added':
    case 'blocking_removed':
      return createUnavailableEvent(baseItem, eventName, 'blocking');
    default:
      return createUnsupportedRestEvent(baseItem, eventName, 'issue');
  }
}

export function normalizePRIssueTimelineEvent(
  rawEvent: Record<string, any>,
  context: TimelineRepoContext
): SortableTimelineItem {
  const eventName = String(rawEvent.event ?? 'unknown');

  switch (eventName) {
    case 'copilot_work_started':
    case 'copilot_work_finished':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        copilotWorkType:
          rawEvent.performed_via_github_app?.slug === 'copilot-pull-request-reviewer'
            ? 'review'
            : 'work',
      };
    case 'review_requested':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        requestedReviewer: mapRequestedReviewer(
          rawEvent.requested_reviewer ?? rawEvent.requested_team
        ),
      };
    case 'review_request_removed':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        requestedReviewer: mapRequestedReviewer(
          rawEvent.requested_reviewer ?? rawEvent.requested_team
        ),
      };
    case 'review_dismissed':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        review: {
          id: stringifyGitHubId(
            rawEvent.dismissed_review?.review_id ??
              rawEvent.dismissed_review?.review?.id ??
              rawEvent.review?.id
          ),
          author: mapActor(
            rawEvent.dismissed_review?.review?.user ??
              rawEvent.dismissed_review?.user ??
              rawEvent.review?.user
          ),
          state: normalizeReviewState(
            rawEvent.dismissed_review?.review?.state ??
              rawEvent.dismissed_review?.state ??
              rawEvent.review?.state
          ),
          dismissalMessage: rawEvent.dismissed_review?.dismissal_message,
          dismissalCommitId: rawEvent.dismissed_review?.dismissal_commit_id,
        },
      };
    case 'convert_to_draft':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
      };
    case 'ready_for_review':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
      };
    case 'head_ref_deleted':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        ref: {
          name: rawEvent.head_ref ?? rawEvent.ref?.name,
        },
      };
    case 'head_ref_restored':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        ref: {
          name: rawEvent.head_ref ?? rawEvent.ref?.name,
        },
      };
    // REST omits the ref and both commits for either end of a force push; the
    // GraphQL pass fills them in, so both shapes stay event rows rather than
    // degrading to an unsupported stub.
    case 'head_ref_force_pushed':
    case 'base_ref_force_pushed':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        ref: {
          name: rawEvent.head_ref ?? rawEvent.base_ref ?? rawEvent.ref?.name,
        },
        beforeCommit: mapOptionalCommit(rawEvent.before_commit_id, rawEvent.before_commit_url),
        afterCommit: mapOptionalCommit(rawEvent.after_commit_id, rawEvent.after_commit_url),
      };
    case 'base_ref_changed':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        previousRefName: rawEvent.previous_base_ref_name ?? rawEvent.previous_ref_name,
        currentRefName:
          rawEvent.current_base_ref_name ?? rawEvent.current_ref_name ?? rawEvent.base_ref,
      };
    case 'automatic_base_change_succeeded':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        oldBase: rawEvent.previous_base_ref_name ?? rawEvent.old_base,
        newBase: rawEvent.current_base_ref_name ?? rawEvent.new_base ?? rawEvent.base_ref,
      };
    case 'automatic_base_change_failed':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        oldBase: rawEvent.previous_base_ref_name ?? rawEvent.old_base,
        newBase: rawEvent.current_base_ref_name ?? rawEvent.new_base ?? rawEvent.base_ref,
      };
    // REST names the actor and nothing else. The stack number arrives from GraphQL.
    case 'added_to_stack':
    case 'removed_from_stack':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
      };
    case 'deployed':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        deployment: {
          environment: rawEvent.deployment?.environment ?? rawEvent.environment,
        },
      };
    case 'deployment_environment_changed':
      return {
        ...buildBaseTimelineItem(rawEvent),
        kind: 'event',
        eventType: eventName,
        deploymentStatus: {
          environment: rawEvent.deployment_status?.environment ?? rawEvent.environment,
        },
      };
    case 'connected':
    case 'disconnected': {
      const item = normalizeIssueTimelineEvent(rawEvent, context);
      return { ...item, source: item.source ?? item.subject };
    }
  }

  return normalizeIssueTimelineEvent(rawEvent, context);
}

export function normalizePRTimelineEvent(
  rawEvent: Record<string, any>,
  context: TimelineRepoContext
): SortableTimelineItem[] {
  const eventName = String(rawEvent.event ?? 'unknown');

  switch (eventName) {
    case 'reviewed':
      return [normalizePRReviewEvent(rawEvent)];
    case 'line_commented':
      return normalizePRReviewCommentEvents(rawEvent);
    case 'commit_commented':
      return normalizePRCommitCommentEvents(rawEvent);
    case 'committed':
      return [normalizePRCommitEvent(rawEvent)];
    default:
      return [normalizePRIssueTimelineEvent(rawEvent, context)];
  }
}

function normalizePRReviewEvent(review: Record<string, any>): SortableTimelineItem {
  const reviewId = stringifyGitHubId(review.id ?? review.node_id);

  return {
    moderation: restCommentModeration('PullRequestReview', review),
    kind: 'review',
    eventType: String(review.event ?? 'reviewed'),
    id: reviewId,
    reviewId,
    createdAt: review.submitted_at ?? review.created_at,
    author: mapActor(review.user ?? review.actor),
    body: review.body ?? review.review?.body ?? '',
    state: normalizeReviewState(review.state ?? review.review?.state),
    url: review.html_url,
    commitId: review.commit_id,
    timelineSource: 'rest.timeline',
  };
}

function normalizePRReviewCommentEvents(rawEvent: Record<string, any>): SortableTimelineItem[] {
  const comments = Array.isArray(rawEvent.comments) ? rawEvent.comments : [];

  if (!comments.length) {
    return [
      {
        moderation: restCommentModeration('PullRequestReviewComment', rawEvent),
        ...buildBaseTimelineItem(rawEvent),
        kind: rawEvent.body ? 'review-comment' : 'event',
        eventType: 'line_commented',
        actor: mapActor(rawEvent.actor ?? rawEvent.user),
        author: mapActor(rawEvent.actor ?? rawEvent.user),
        body: rawEvent.body ?? '',
        path: rawEvent.path,
        url: rawEvent.html_url,
        pullRequestReviewId: stringifyGitHubId(rawEvent.pull_request_review_id),
        inReplyToId: stringifyGitHubId(rawEvent.in_reply_to_id),
        startLine: rawEvent.start_line,
        originalStartLine: rawEvent.original_start_line,
        startSide: rawEvent.start_side,
        isResolved: false,
        isOutdated: false,
        displayText: 'commented on a review thread',
        diffHunk: rawEvent.diff_hunk,
        timelineSource: 'rest.timeline',
      },
    ];
  }

  return comments.map((comment: Record<string, any>) => ({
    moderation: restCommentModeration('PullRequestReviewComment', comment),
    kind: 'review-comment',
    eventType: 'line_commented',
    id: stringifyGitHubId(comment.id ?? comment.node_id),
    createdAt: comment.created_at ?? rawEvent.created_at,
    actor: mapActor(comment.user ?? rawEvent.actor),
    author: mapActor(comment.user ?? rawEvent.actor),
    body: comment.body ?? '',
    path: comment.path ?? rawEvent.path,
    url: comment.html_url,
    originalUrl: comment.html_url,
    pullRequestReviewUrl: comment.pull_request_review_url,
    pullRequestReviewId: stringifyGitHubId(comment.pull_request_review_id),
    inReplyToId: stringifyGitHubId(comment.in_reply_to_id),
    diffHunk: comment.diff_hunk,
    startLine: comment.start_line,
    originalStartLine: comment.original_start_line,
    startSide: comment.start_side,
    isResolved: false,
    isOutdated: false,
    timelineSource: 'rest.timeline',
  }));
}

function normalizePRCommitCommentEvents(rawEvent: Record<string, any>): SortableTimelineItem[] {
  const comments = Array.isArray(rawEvent.comments) ? rawEvent.comments : [];

  if (!comments.length) {
    return [
      {
        moderation: restCommentModeration('CommitComment', rawEvent),
        ...buildBaseTimelineItem(rawEvent),
        kind: rawEvent.body ? 'review-comment' : 'event',
        eventType: 'commit_commented',
        actor: mapActor(rawEvent.actor ?? rawEvent.user),
        author: mapActor(rawEvent.actor ?? rawEvent.user),
        body: rawEvent.body ?? '',
        path: rawEvent.path,
        url: rawEvent.html_url,
        commit: mapCommitPayload(rawEvent),
        displayText: 'commented on a commit in this PR',
        diffHunk: rawEvent.diff_hunk,
        startLine: rawEvent.start_line,
        originalStartLine: rawEvent.original_start_line,
        startSide: rawEvent.start_side,
        timelineSource: 'rest.timeline',
      },
    ];
  }

  return comments.map((comment: Record<string, any>) => ({
    moderation: restCommentModeration('CommitComment', comment),
    kind: 'review-comment',
    eventType: 'commit_commented',
    id: stringifyGitHubId(comment.id ?? comment.node_id),
    createdAt: comment.created_at ?? rawEvent.created_at,
    actor: mapActor(comment.user ?? rawEvent.actor),
    author: mapActor(comment.user ?? rawEvent.actor),
    body: comment.body ?? '',
    path: comment.path ?? rawEvent.path,
    url: comment.html_url,
    commit: mapCommitPayload({
      ...rawEvent,
      sha: comment.commit_id ?? rawEvent.commit_id,
      html_url: comment.html_url ?? rawEvent.html_url,
    }),
    diffHunk: comment.diff_hunk,
    startLine: comment.start_line,
    originalStartLine: comment.original_start_line,
    startSide: comment.start_side,
    isResolved: false,
    isOutdated: false,
    timelineSource: 'rest.timeline',
  }));
}

export function enrichPRTimelineWithReviewData(
  timeline: SortableTimelineItem[],
  reviews: Record<string, any>[],
  reviewComments: Record<string, any>[],
  reviewThreads: TimelineReviewThreadPayload[] = [],
  metadataByReviewId: Map<string, TimelineReviewMetadata> = new Map()
): SortableTimelineItem[] {
  const reviewThreadsByCommentId = buildReviewThreadsByCommentId(reviewThreads);
  const commentsByReviewId = buildReviewCommentsByReviewId(
    reviewComments,
    reviewThreadsByCommentId
  );
  const reviewsById = buildReviewsById(reviews);
  const dismissalsByReviewId = buildDismissalsByReviewId(timeline);

  const enriched = timeline.map((item) => {
    if (item.kind === 'review-comment') {
      return mergeReviewThreadState(item, reviewThreadsByCommentId);
    }

    if (item.kind !== 'review') {
      return item;
    }

    const reviewId = item.reviewId ?? item.id;
    if (!reviewId) {
      return item;
    }

    const review = reviewsById.get(reviewId);
    const dismissal = dismissalsByReviewId.get(reviewId);
    const reviewComments = commentsByReviewId.get(reviewId) ?? [];
    const metadata = metadataByReviewId.get(reviewId);
    const submittedState = normalizeReviewState(
      dismissal?.previousState ?? item.state ?? review?.state
    );

    return {
      ...item,
      reviewId,
      moderation:
        item.moderation ??
        (review ? restCommentModeration('PullRequestReview', review) : undefined),
      commitId: item.commitId ?? review?.commit_id,
      state: submittedState,
      body: item.body ?? review?.body ?? '',
      url: item.url ?? review?.html_url,
      reviewComments,
      dismissal,
      ...metadata,
    };
  });

  const reviewIdsInTimeline = new Set(
    enriched
      .filter((item) => item.kind === 'review')
      .map((item) => item.reviewId ?? item.id)
      .filter((reviewId): reviewId is string => Boolean(reviewId))
  );

  return enriched.filter((item) => {
    if (item.eventType === 'review_dismissed') {
      const review = item.review;
      return !review?.id || !reviewIdsInTimeline.has(review.id);
    }

    if (item.kind !== 'review-comment') {
      return true;
    }

    return (
      Boolean(item.inReplyToId) ||
      !item.pullRequestReviewId ||
      !reviewIdsInTimeline.has(item.pullRequestReviewId)
    );
  });
}

function buildReviewCommentsByReviewId(
  comments: Record<string, any>[],
  reviewThreadsByCommentId: Map<string, TimelineReviewThreadPayload>
) {
  const commentsByReviewId = new Map<string, TimelineReviewCommentPayload[]>();

  for (const comment of comments) {
    const reviewId = stringifyGitHubId(comment.pull_request_review_id);
    if (!reviewId) {
      continue;
    }

    if (comment.in_reply_to_id) {
      continue;
    }

    const normalizedComment = normalizeReviewCommentForReview(comment, reviewThreadsByCommentId);
    const existing = commentsByReviewId.get(reviewId) ?? [];
    existing.push(normalizedComment);
    commentsByReviewId.set(reviewId, existing);
  }

  for (const comments of commentsByReviewId.values()) {
    comments.sort((left, right) => {
      const leftDate = Date.parse(left.createdAt ?? '') || 0;
      const rightDate = Date.parse(right.createdAt ?? '') || 0;
      return leftDate - rightDate;
    });
  }

  return commentsByReviewId;
}

export function buildReviewThreadsByCommentId(reviewThreads: TimelineReviewThreadPayload[]) {
  const reviewThreadsByCommentId = new Map<string, TimelineReviewThreadPayload>();

  for (const thread of reviewThreads) {
    for (const comment of thread.comments?.nodes ?? []) {
      const ids = [comment?.id, stringifyGitHubId(comment?.databaseId)].filter((id): id is string =>
        Boolean(id)
      );

      for (const id of ids) {
        reviewThreadsByCommentId.set(id, thread);
      }
    }
  }

  return reviewThreadsByCommentId;
}

export function getReviewThreadForComment(
  comment: Record<string, any>,
  reviewThreadsByCommentId: Map<string, TimelineReviewThreadPayload>
) {
  const ids = [
    stringifyGitHubId(comment.id),
    stringifyGitHubId(comment.node_id),
    stringifyGitHubId(comment.databaseId),
  ].filter((id): id is string => Boolean(id));

  for (const id of ids) {
    const thread = reviewThreadsByCommentId.get(id);
    if (thread) {
      return thread;
    }
  }

  return undefined;
}

export function buildReviewThreadStatePayload(
  thread?: TimelineReviewThreadPayload
): Pick<TimelineReviewCommentPayload, 'threadId' | 'isResolved' | 'isOutdated' | 'resolvedBy'> {
  if (!thread?.id) {
    return {};
  }

  return {
    threadId: thread.id,
    isResolved: Boolean(thread.isResolved),
    isOutdated: Boolean(thread.isOutdated),
    resolvedBy: mapActor(thread.resolvedBy),
  };
}

function mergeReviewThreadState(
  item: SortableTimelineItem,
  reviewThreadsByCommentId: Map<string, TimelineReviewThreadPayload>
): SortableTimelineItem {
  const threadState = buildReviewThreadStatePayload(
    getReviewThreadForComment(item, reviewThreadsByCommentId)
  );

  if (!threadState.threadId) {
    return item;
  }

  return {
    ...item,
    ...threadState,
  };
}

function buildReviewsById(reviews: Record<string, any>[]) {
  const reviewsById = new Map<string, Record<string, any>>();

  for (const review of reviews) {
    const reviewId = stringifyGitHubId(review.id ?? review.node_id);
    if (reviewId) {
      reviewsById.set(reviewId, review);
    }
  }

  return reviewsById;
}

function buildDismissalsByReviewId(timeline: SortableTimelineItem[]) {
  const dismissalsByReviewId = new Map<string, NonNullable<SortableTimelineItem['dismissal']>>();

  for (const item of timeline) {
    if (item.eventType !== 'review_dismissed') {
      continue;
    }

    const review = item.review;
    const reviewId = review?.id;

    if (!reviewId) {
      continue;
    }

    dismissalsByReviewId.set(reviewId, {
      actor: item.actor as ReturnType<typeof mapActor>,
      createdAt: item.createdAt,
      message: review?.dismissalMessage,
      commitId: review?.dismissalCommitId,
      previousState: normalizeReviewState(review?.state),
    });
  }

  return dismissalsByReviewId;
}

function normalizeReviewCommentForReview(
  comment: Record<string, any>,
  reviewThreadsByCommentId: Map<string, TimelineReviewThreadPayload>
): TimelineReviewCommentPayload {
  const thread = getReviewThreadForComment(comment, reviewThreadsByCommentId);

  return {
    moderation: restCommentModeration('PullRequestReviewComment', comment),
    id: stringifyGitHubId(comment.id ?? comment.node_id),
    ...buildReviewThreadStatePayload(thread),
    author: mapActor(comment.user),
    body: comment.body ?? '',
    createdAt: comment.created_at,
    path: comment.path,
    url: comment.html_url,
    diffHunk: comment.diff_hunk,
    pullRequestReviewId: stringifyGitHubId(comment.pull_request_review_id),
    inReplyToId: stringifyGitHubId(comment.in_reply_to_id),
    position: comment.position,
    originalPosition: comment.original_position,
    startLine: comment.start_line,
    originalStartLine: comment.original_start_line,
    line: comment.line,
    originalLine: comment.original_line,
    startSide: comment.start_side,
    side: comment.side,
  };
}

function normalizeReviewState(state: unknown) {
  if (typeof state !== 'string') {
    return undefined;
  }

  return state.toLowerCase();
}

function normalizePRCommitEvent(commit: Record<string, any>): SortableTimelineItem {
  return {
    kind: 'commit',
    eventType: String(commit.event ?? 'committed'),
    id: stringifyGitHubId(commit.sha),
    timelineSource: 'rest.timeline',
    commit: mapCommitPayload(commit),
  };
}

function buildBaseTimelineItem(rawEvent: Record<string, any>): BaseTimelineItem {
  return {
    id: stringifyGitHubId(rawEvent.id ?? rawEvent.node_id),
    ...(rawEvent.node_id ? { nodeId: stringifyGitHubId(rawEvent.node_id) } : {}),
    createdAt: rawEvent.created_at,
    actor: mapActor(rawEvent.actor),
    timelineSource: 'rest.timeline',
  };
}

function createUnsupportedRestEvent(
  baseItem: Record<string, any>,
  eventName: string,
  scope: 'issue' | 'pull'
) {
  return {
    ...baseItem,
    kind: 'unsupported',
    eventType: eventName,
    degraded: true,
    displayText: `GitHub REST does not fully expose the ${eventName} ${scope} event; showing a degraded entry instead.`,
    restEvent: eventName,
  };
}

function createUnavailableEvent(baseItem: BaseTimelineItem, eventName: string, reasonCode: string) {
  return {
    ...baseItem,
    kind: 'unavailable',
    eventType: eventName,
    unavailableReasonCode: reasonCode,
  };
}

function mapActor(user: RestUserLike | undefined | null) {
  if (!user) return undefined;

  return {
    resourceType: user.type,
    login: user.login,
    avatarUrl: user.avatar_url ?? user.avatarUrl,
    url: user.html_url ?? user.htmlUrl ?? user.url,
    name: user.name,
    slug: user.slug,
  };
}

function mapLabel(label: Record<string, any> | undefined | null) {
  if (!label) return undefined;

  return {
    name: label.name,
    color: label.color,
  };
}

function mapIssueType(issueType: Record<string, any> | undefined | null) {
  if (!issueType) return undefined;

  return {
    id: issueType.id,
    name: issueType.name,
    color: issueType.color,
  };
}

function mapProject(projectUrl?: string, projectId?: number | string) {
  if (!projectUrl && !projectId) {
    return undefined;
  }

  return {
    title: projectId ? `Project ${projectId}` : 'Project',
    name: projectId ? `Project ${projectId}` : 'Project',
    url: projectUrl,
  };
}

function mapRequestedReviewer(reviewer: Record<string, any> | undefined | null) {
  if (!reviewer) return undefined;

  return {
    resourceType: reviewer.type,
    login: reviewer.login,
    name: reviewer.name,
    slug: reviewer.slug,
    avatarUrl: reviewer.avatar_url,
    url: reviewer.html_url ?? reviewer.url,
  };
}

function mapOptionalCommit(commitId?: string, commitUrl?: string) {
  if (!commitId && !commitUrl) {
    return undefined;
  }

  return {
    oid: commitId,
    commitUrl,
    url: commitUrl,
  };
}

function mapTransferredRepository(rawEvent: Record<string, any>, context: TimelineRepoContext) {
  const fromRepository = rawEvent.from_repository ?? rawEvent.repository;

  if (!fromRepository) {
    return {
      name: context.repo,
      nameWithOwner: `${context.owner}/${context.repo}`,
      owner: {
        login: context.owner,
      },
      url: `https://github.com/${context.owner}/${context.repo}`,
    };
  }

  return {
    name: fromRepository.name,
    nameWithOwner: fromRepository.full_name,
    owner: {
      login: fromRepository.owner?.login,
    },
    url: fromRepository.html_url,
  };
}

function mapBlockedSubject(user: RestUserLike | undefined | null) {
  if (!user) return undefined;

  return {
    login: user.login,
    url: user.html_url ?? user.url,
  };
}

function mapReferencedSource(source: Record<string, any> | undefined) {
  return mapTimelineReferenceTarget(source?.issue ?? source?.pull_request ?? source);
}

function mapTimelineReferenceTarget(item: Record<string, any> | undefined) {
  if (!item || !Number.isInteger(item.number) || item.number < 1) return undefined;

  const address = parseGitHubRepoPath(item.html_url);
  const owner = item.repository?.owner?.login || address?.owner;
  const repo = item.repository?.name || address?.repo;
  return owner && repo ? mapReference(item, { owner, repo }) : undefined;
}

function mapReference(item: Record<string, any> | undefined, context: TimelineRepoContext) {
  if (!item) return undefined;

  const htmlUrl = parseGitHubWebUrl(item.html_url);
  const repository = mapRepository(item, context);

  return {
    resourceType:
      item.pull_request ||
      item.type === 'pull_request' ||
      GITHUB_PULL_REFERENCE_PATH_PATTERN.test(htmlUrl?.pathname ?? '')
        ? 'pull-request'
        : 'issue',
    number: item.number,
    title: item.title ?? item.issue?.title,
    url: item.html_url,
    state: item.state,
    repository,
  };
}

function mapCommitPayload(commit: Record<string, any>) {
  const verification = mapCommitVerification(commit.commit?.verification ?? commit.verification);

  return {
    oid: commit.sha ?? commit.commit_id,
    message: commit.commit?.message ?? commit.message,
    url: commit.html_url ?? commit.commit_url,
    commitUrl: commit.html_url ?? commit.commit_url,
    committedDate:
      commit.commit?.author?.date ??
      commit.author?.date ??
      commit.committer?.date ??
      commit.created_at,
    author: {
      name: commit.commit?.author?.name ?? commit.author?.name,
      user: mapActor(commit.author_user ?? commit.author ?? commit.user ?? commit.actor),
    },
    ...(verification ? { verification } : {}),
  };
}

/** Writes each commit card's Check Rollup for its SHA on this timeline page. */
export function assignCommitCheckRollups<
  T extends { kind?: string; commit?: TimelineCommitPayload },
>(items: T[], rollups: ReadonlyMap<string, PullRequestCheckRollup>): T[] {
  for (const item of items) {
    if (item.kind !== 'commit' || !item.commit) continue;
    const sha = item.commit.oid?.trim() ?? '';
    item.commit.checkRollup = rollups.get(sha) ?? null;
  }

  return items;
}

function mapRepository(item: Record<string, any>, context: TimelineRepoContext) {
  const repoPath = parseGitHubRepoPath(item.html_url);

  return {
    name: item.repository?.name ?? repoPath?.repo ?? context.repo,
    nameWithOwner:
      item.repository?.full_name ??
      (repoPath ? `${repoPath.owner}/${repoPath.repo}` : `${context.owner}/${context.repo}`),
    owner: {
      login: item.repository?.owner?.login ?? repoPath?.owner ?? context.owner,
    },
  };
}

function parseGitHubRepoPath(value: unknown): { owner: string; repo: string } | null {
  const url = parseGitHubWebUrl(value);
  if (!url) return null;

  const repoMatch = url.pathname.match(GITHUB_REPO_PATH_PATTERN);
  if (!repoMatch) return null;

  const [, owner, repo] = repoMatch;
  if (!owner || !repo) return null;

  return { owner, repo };
}

function parseGitHubWebUrl(value: unknown): URL | null {
  if (typeof value !== 'string') return null;

  try {
    const url = new URL(value);
    return GITHUB_WEB_HOSTS.has(url.hostname.toLowerCase()) ? url : null;
  } catch {
    return null;
  }
}

function getTimelineStatusCode(error: unknown) {
  const status = Number((error as { status?: number })?.status);
  if (status === 401) return 401;
  if (status === 403) return 403;
  if (status === 404) return 404;
  return 500;
}

function getTimelineErrorCode(error: unknown) {
  const statusCode = getTimelineStatusCode(error);

  switch (statusCode) {
    case 401:
      return 'auth_required';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found_or_invisible';
    default:
      return 'upstream_failure';
  }
}

function getTimelineErrorMessage(error: unknown, fallbackMessage: string) {
  const message = (error as { message?: string })?.message;
  return message || fallbackMessage;
}

function isRetryableGitHubError(error: unknown) {
  const statusCode = getTimelineStatusCode(error);
  return statusCode >= 500;
}
