import type { Octokit } from '@octokit/core';

import { normalizeCopilotReviewEffort } from '#shared/utils/copilot-review';

import { getPartialGraphQLData, fetchGraphQLConnectionNodes } from './github-graphql-utils';
import {
  fetchPRReviewThreads,
  PR_REVIEW_THREADS_FIELDS,
  type PRReviewThreadsGraphQLResponse,
  type TimelineReviewThreadPayload,
} from './github-pr-review-threads-utils';
import { mapOptionalCommit } from './github-timeline-mappers';
import type { SortableTimelineItem, TimelineReviewMetadata } from './github-timeline-types';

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

export async function fetchPRReviewMetadata(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number,
  startCursor?: string | null
): Promise<Map<string, TimelineReviewMetadata>> {
  const nodes = await fetchGraphQLConnectionNodes<
    PRReviewMetadataNode,
    PRReviewMetadataGraphQLResponse
  >(
    octokit,
    PR_REVIEW_METADATA_QUERY,
    { owner, repo, pullNumber },
    (response) => response.repository?.pullRequest?.reviews,
    startCursor
  );
  const metadataByReviewId = new Map<string, TimelineReviewMetadata>();
  collectReviewMetadata(nodes, metadataByReviewId);
  return metadataByReviewId;
}

/** The branch and both ends of every force push on a pull request. REST omits all three. */
export async function fetchPRForcePushRefs(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number,
  startCursor?: string | null
): Promise<TimelineForcePushRef[]> {
  const nodes = await fetchGraphQLConnectionNodes<
    PRForcePushGraphQLNode,
    PRForcePushesGraphQLResponse
  >(
    octokit,
    PR_FORCE_PUSH_QUERY,
    { owner, repo, pullNumber },
    (response) => response.repository?.pullRequest?.timelineItems,
    startCursor
  );
  return toForcePushRefs(nodes);
}

/** Both bases of every automatic base change. REST omits them. */
export async function fetchPRAutomaticBaseChanges(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number,
  startCursor?: string | null
): Promise<TimelineAutomaticBaseChange[]> {
  const nodes = await fetchGraphQLConnectionNodes<
    PRAutomaticBaseChangeGraphQLNode,
    PRAutomaticBaseChangesGraphQLResponse
  >(
    octokit,
    PR_AUTOMATIC_BASE_CHANGE_QUERY,
    { owner, repo, pullNumber },
    (response) => response.repository?.pullRequest?.automaticBaseChanges,
    startCursor
  );
  return toAutomaticBaseChanges(nodes);
}

/** The stack number of every membership change. REST omits it. */
export async function fetchPRStackChanges(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number,
  startCursor?: string | null
): Promise<TimelineStackChange[]> {
  const nodes = await fetchGraphQLConnectionNodes<
    PRStackChangeGraphQLNode,
    PRStackChangesGraphQLResponse
  >(
    octokit,
    PR_STACK_CHANGE_QUERY,
    { owner, repo, pullNumber },
    (response) => response.repository?.pullRequest?.stackChanges,
    startCursor
  );
  return toStackChanges(nodes);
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
  octokit: Octokit,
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
