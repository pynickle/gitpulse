import type { CommentModeration } from '#shared/types/comment-moderation';
import type { PullRequestCheckRollup } from '#shared/types/pr-checks';
import type { CommitVerification } from '#shared/types/repos';
import type { CopilotReviewEffort } from '#shared/utils/copilot-review';

export interface TimelineActorPayload {
  resourceType?: string;
  login?: string;
  avatarUrl?: string;
  url?: string;
  name?: string;
  slug?: string;
}

export interface TimelineLabelPayload {
  name?: unknown;
  color?: unknown;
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

export interface TimelineCommitPayload {
  oid?: string;
  message?: string;
  messageHeadlineHTML?: string;
  url?: string;
  commitUrl?: string;
  committedDate?: string;
  author?: {
    name?: string;
    user?: TimelineActorPayload;
  };
  verification?: CommitVerification;
  checkRollup?: PullRequestCheckRollup | null;
}

export interface TimelineReviewCommentPayload {
  moderation?: CommentModeration;
  id?: string;
  threadId?: string;
  author?: TimelineActorPayload;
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
  resolvedBy?: TimelineActorPayload;
}

export interface SortableTimelineItem {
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
    actor?: TimelineActorPayload;
    createdAt?: string;
    message?: string;
    commitId?: string;
    previousState?: string;
  };
  onBehalfOf?: TimelineReviewTeamPayload[];
  review?: {
    id?: string;
    author?: TimelineActorPayload;
    state?: string;
    dismissalMessage?: string;
    dismissalCommitId?: string;
  };
  ref?: { name?: string };
  beforeCommit?: TimelineCommitPayload;
  afterCommit?: TimelineCommitPayload;
  [key: string]: unknown;
}

export interface TimelineRepoContext {
  owner: string;
  repo: string;
}
