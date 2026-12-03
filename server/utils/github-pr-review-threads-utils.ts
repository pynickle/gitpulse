import type { Octokit } from '@octokit/core';

import { fetchGraphQLConnectionNodes } from './github-graphql-utils';
import { stringifyGitHubId } from './github-id-utils';
import { mapActor } from './github-timeline-mappers';
import type { TimelineActorPayload, TimelineReviewCommentPayload } from './github-timeline-types';

interface TimelineReviewThreadCommentPayload {
  id?: string;
  databaseId?: number | null;
}

export interface TimelineReviewThreadPayload {
  id?: string;
  isResolved?: boolean;
  isOutdated?: boolean;
  resolvedBy?: TimelineActorPayload;
  comments?: {
    nodes?: TimelineReviewThreadCommentPayload[];
  };
}

export interface TimelineReviewThreadMutationResult {
  id: string;
  isResolved: boolean;
  resolvedBy?: TimelineActorPayload;
}

export const PR_REVIEW_THREADS_FIELDS = `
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

export interface PRReviewThreadsGraphQLResponse {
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
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number,
  startCursor?: string | null
): Promise<TimelineReviewThreadPayload[]> {
  const nodes = await fetchGraphQLConnectionNodes<
    TimelineReviewThreadPayload,
    PRReviewThreadsGraphQLResponse
  >(
    octokit,
    PR_REVIEW_THREADS_QUERY,
    { owner, repo, pullNumber },
    (response) => response.repository?.pullRequest?.reviewThreads,
    startCursor
  );

  return nodes.filter((thread): thread is TimelineReviewThreadPayload => Boolean(thread?.id));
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
  octokit: Octokit,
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
