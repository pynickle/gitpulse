import { computed, toValue, type MaybeRefOrGetter } from 'vue';

import type { CommentModeration } from '#shared/types/comment-moderation';
import type { ReactionSummaryItem } from '#shared/types/reactions';
import type {
  TimelineActor,
  TimelineCommit,
  TimelineIssueType,
  TimelineLabel,
  TimelineProject,
  TimelineReference,
  TimelineRepository,
  TimelineRequestedReviewer,
  TimelineStateChange,
} from '~/composables/usePRTimelineEvents';

import { groupAdjacentTimelineItems } from '../utils/groupAdjacentTimelineItems';

export interface IssueTimelineItem {
  moderation?: CommentModeration;
  kind: 'comment' | 'event' | 'commit' | 'unsupported' | 'unavailable';
  eventType?: string;
  id?: string;
  createdAt?: string;
  body?: string;
  url?: string;
  reactions?: ReactionSummaryItem[];
  canReact?: boolean;
  timelineSource?: string;
  degraded?: boolean;
  displayText?: string;
  actor?: TimelineActor;
  author?: TimelineActor;
  hasMixedActors?: boolean;
  commit?: TimelineCommit & { messageHeadlineHTML?: string };
  label?: TimelineLabel;
  labelChanges?: TimelineStateChange[];
  project?: TimelineProject;
  assignee?: TimelineRequestedReviewer;
  assigneeChanges?: TimelineStateChange[];
  deletedCommentAuthor?: { login?: string };
  discussion?: { title?: string };
  source?: TimelineReference;
  subject?: (TimelineReference & { login?: string }) | null;
  otherTarget?: TimelineReference | null;
  duplicate?: TimelineReference;
  parent?: TimelineReference;
  blockedIssue?: TimelineReference;
  subIssue?: TimelineReference;
  fromRepository?: TimelineRepository & { url?: string };
  previousStatus?: string;
  status?: string;
  previousTitle?: string;
  currentTitle?: string;
  lockReason?: string | null;
  stateReason?: string | null;
  prevIssueType?: TimelineIssueType;
  issueType?: TimelineIssueType;
  milestoneTitle?: string;
  previousProjectColumnName?: string;
  projectColumnName?: string;
  restEvent?: string;
  unavailableReasonCode?: string;
}

export interface ProcessedIssueTimelineItem extends IssueTimelineItem {
  renderKey: string;
  groupedEvents?: ProcessedIssueTimelineItem[];
  otherTarget?: TimelineReference | null;
}

export interface IssueTimelineContext {
  repoOwner: string;
  repoName: string;
  issueNumber: number;
}

const withLowercaseAliases = (entries: Record<string, string>): Record<string, string> => {
  return Object.fromEntries(
    Object.entries(entries).flatMap(([reason, value]) => [
      [reason, value],
      [reason.toLowerCase(), value],
    ])
  );
};

const lockReasonMap = withLowercaseAliases({
  OFF_TOPIC: 'Off Topic',
  RESOLVED: 'Resolved',
  SPAM: 'Spam',
  TOO_HEATED: 'Too Heated',
});

const stateReasonMap = withLowercaseAliases({
  COMPLETED: 'Completed',
  DUPLICATE: 'Duplicate',
  NOT_PLANNED: 'Not Planned',
  REOPENED: 'Reopened',
});

const stateReasonClassMap = withLowercaseAliases({
  COMPLETED: 'gp-tag--success',
  DUPLICATE: 'gp-tag--link',
  NOT_PLANNED: 'gp-tag--warning',
  REOPENED: 'gp-tag--primary',
});

export function formatLockReason(lockReason: string | undefined | null): string {
  if (!lockReason) return '';
  return lockReasonMap[lockReason] || lockReason;
}

export function formatStateReason(stateReason: string | undefined | null): string {
  if (!stateReason) return '';
  return stateReasonMap[stateReason] || stateReason;
}

export function getStateReasonClass(stateReason: string | undefined | null): string {
  if (!stateReason) return 'gp-tag--info';
  return stateReasonClassMap[stateReason] || 'gp-tag--info';
}

function isSameTarget(
  target: TimelineReference | undefined,
  owner: string,
  repo: string,
  number: number
) {
  return (
    target?.repository?.owner?.login === owner &&
    target?.repository?.name === repo &&
    target?.number === number
  );
}

function getOtherTarget(
  item: IssueTimelineItem,
  context: IssueTimelineContext
): TimelineReference | null {
  const { source, subject } = item;
  const sourceIsCurrent = isSameTarget(
    source,
    context.repoOwner,
    context.repoName,
    context.issueNumber
  );
  const subjectIsCurrent = isSameTarget(
    subject ?? undefined,
    context.repoOwner,
    context.repoName,
    context.issueNumber
  );

  if (sourceIsCurrent) return subject ?? null;
  if (subjectIsCurrent) return source ?? null;
  // REST names only the other side. The timeline's own issue is not on the event.
  if (subject && !source) return subject;
  if (source && !subject) return source;

  return null;
}

export function buildIssueTimelineItemKey(item: IssueTimelineItem, index: number): string {
  if (item.id) return item.id;
  if (item.commit?.oid) return `issue-commit-${item.commit.oid}`;

  const actor = item.actor?.login ?? item.author?.login ?? 'unknown';
  const createdAt = item.createdAt ?? 'no-date';
  const number = item.source?.number ?? item.blockedIssue?.number ?? item.parent?.number ?? index;

  return `${item.kind}-${item.eventType ?? 'unknown'}-${createdAt}-${actor}-${number}`;
}

export function normalizeIssueTimelineItems(
  timeline: IssueTimelineItem[],
  context: IssueTimelineContext
): ProcessedIssueTimelineItem[] {
  const processed = timeline.map((item, index) => ({
    ...item,
    otherTarget:
      item.eventType === 'connected' || item.eventType === 'disconnected'
        ? getOtherTarget(item, context)
        : item.otherTarget,
    renderKey: buildIssueTimelineItemKey(item, index),
  }));

  return groupAdjacentTimelineItems(processed);
}

export function useIssueTimelineEvents(
  timeline: MaybeRefOrGetter<IssueTimelineItem[]>,
  context: MaybeRefOrGetter<IssueTimelineContext>
) {
  const processedTimeline = computed(() =>
    normalizeIssueTimelineItems(toValue(timeline), toValue(context))
  );

  return {
    processedTimeline,
  };
}
