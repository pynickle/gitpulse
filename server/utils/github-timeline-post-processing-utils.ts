import type { PullRequestCheckRollup } from '#shared/types/pr-checks';

import { restCommentModeration } from './comment-moderation-utils';
import { stringifyGitHubId } from './github-id-utils';
import {
  buildReviewThreadsByCommentId,
  buildReviewThreadStatePayload,
  getReviewThreadForComment,
  type TimelineReviewThreadPayload,
} from './github-pr-review-threads-utils';
import { mapActor, normalizeReviewState } from './github-timeline-mappers';
import type {
  SortableTimelineItem,
  TimelineActorPayload,
  TimelineCommitPayload,
  TimelineLabelPayload,
  TimelineReviewCommentPayload,
  TimelineReviewMetadata,
} from './github-timeline-types';

interface MergeableTimelineChange {
  action: string;
  value: string;
  actor?: TimelineActorPayload;
  label?: TimelineLabelPayload;
  assignee?: TimelineActorPayload;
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

function getActorDisplayName(actor: TimelineActorPayload | undefined) {
  const login = typeof actor?.login === 'string' ? actor.login.trim() : '';
  const name = typeof actor?.name === 'string' ? actor.name.trim() : '';
  return login || name;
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
