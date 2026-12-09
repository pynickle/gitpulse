import { restCommentModeration } from './comment-moderation-utils';
import { stringifyGitHubId } from './github-id-utils';
import {
  mapActor,
  mapBlockedSubject,
  mapCommitPayload,
  mapIssueType,
  mapLabel,
  mapOptionalCommit,
  mapProject,
  mapReactionAggregate,
  mapReference,
  mapReferencedSource,
  mapRequestedReviewer,
  mapTimelineReferenceTarget,
  mapTransferredRepository,
  normalizeReviewState,
} from './github-timeline-mappers';
import type { SortableTimelineItem, TimelineRepoContext } from './github-timeline-types';

type BaseTimelineItem = Omit<SortableTimelineItem, 'kind'>;

export const SKIPPED_TIMELINE_EVENTS = new Set(['mentioned', 'subscribed', 'unsubscribed']);

export function omitSkippedTimelineEvents<T extends { event?: unknown }>(
  events: readonly T[]
): T[] {
  return events.filter((rawEvent) => {
    const eventName = rawEvent.event;
    return typeof eventName !== 'string' || !SKIPPED_TIMELINE_EVENTS.has(eventName);
  });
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
