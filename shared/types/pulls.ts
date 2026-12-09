import type { IssueAssigneeUser } from './assignees';
import type { RepositoryLabel } from './labels';
import type { RepositoryMilestone } from './milestones';
import type { PullRequestReviewersSummary } from './pr-reviewers';
import type { ReactionSummaryItem } from './reactions';

/**
 * Pull Request types from the GitPulse pull request detail API.
 */

export interface PullRequestUserSummary {
  id?: number | string;
  login: string;
  avatar_url?: string | null;
  html_url?: string | null;
  url?: string | null;
}

export interface PullRequestTeamSummary {
  id?: number | string;
  node_id?: string;
  slug?: string;
  name?: string | null;
  description?: string | null;
  html_url?: string | null;
  url?: string | null;
}

export interface PullRequestRepositorySummary {
  id?: number;
  name?: string;
  full_name?: string;
  url?: string;
  default_branch?: string | null;
  permissions?: {
    admin?: boolean;
    maintain?: boolean;
    push?: boolean;
    triage?: boolean;
    pull?: boolean;
  } | null;
  owner?: PullRequestUserSummary;
}

export interface PullRequestBranchSummary {
  ref?: string;
  sha?: string;
  label?: string;
  repo?: PullRequestRepositorySummary | null;
}

export type PullRequestHeadBranchUnavailableReason =
  | 'not_closed_or_merged'
  | 'missing_head'
  | 'missing_repository'
  | 'missing_permission'
  | 'default_branch'
  | 'protected_branch'
  | 'open_pull_request'
  | 'branch_exists'
  | 'branch_missing'
  | 'unknown';

export interface PullRequestHeadBranchState {
  ref: string | null;
  sha: string | null;
  label: string | null;
  repo: PullRequestRepositorySummary | null;
  exists: boolean | null;
  protected: boolean | null;
  default_branch: string | null;
  open_pull_requests_count: number | null;
  can_delete: boolean;
  can_restore: boolean;
  unavailable_reason: PullRequestHeadBranchUnavailableReason | null;
}

export type PullRequestStackLayerState = 'open' | 'draft' | 'closed' | 'merged';

/** Archiving a pull request is a GraphQL-only moderation action. */
export type PullRequestArchiveAction = 'archive' | 'unarchive';

export interface PullRequestArchiveResult {
  archived: boolean;
}

/** In progress until GitHub lands the Stack, queues it, or fails it. */
export type StackMergeOutcome = 'in-progress' | 'landed' | 'queued' | 'failed';

export type StackRebaseLayerOutcome =
  | 'current'
  | 'rebased'
  | 'failed'
  | 'skipped'
  | 'merged'
  | 'closed';

export interface StackRebaseLayerResult {
  number: number;
  outcome: StackRebaseLayerOutcome;
  message?: string;
}

export interface StackRebaseResult {
  ok: boolean;
  results: StackRebaseLayerResult[];
  error?: string;
}

/** Whether each open layer contains the tip of its base branch. */
export type PullRequestStackHistory = 'linear' | 'not-linear' | 'unknown';

export interface PullRequestStackLayer {
  number: number;
  title: string;
  state: PullRequestStackLayerState;
  headSha?: string;
  baseSha?: string;
  baseRef?: string;
  /** Commits on this Layer's base ref absent from its head. Only populated on active Layers. */
  behindBy?: number | null;
}

export interface PullRequestStack {
  number?: number;
  trunk: string;
  count: number;
  /** 1 is the Layer closest to the Trunk. */
  place: number;
  /** From the first Layer to the top. */
  layers: PullRequestStackLayer[];
  history: PullRequestStackHistory;
}

export interface PullRequestDetailPayload {
  id: number;
  number: number;
  state: string;
  title: string;
  body?: string | null;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  merged_at?: string | null;
  merged_by?: PullRequestUserSummary | null;
  merge_commit_sha?: string | null;
  repository_url?: string;
  html_url?: string;

  // Base and head branches
  base?: PullRequestBranchSummary;
  head?: PullRequestBranchSummary;
  head_branch?: PullRequestHeadBranchState | null;

  // User info
  user?: PullRequestUserSummary;
  assignee?: PullRequestUserSummary | null;
  assignees?: IssueAssigneeUser[];

  // Labels
  labels?: RepositoryLabel[];
  milestone?: RepositoryMilestone | null;
  reactions?: ReactionSummaryItem[];
  canReact?: boolean;

  // Reviewers
  requested_reviewers?: PullRequestUserSummary[];
  requested_teams?: PullRequestTeamSummary[];
  reviewers?: PullRequestReviewersSummary;

  // Merge status
  mergeable?: boolean | null;
  mergeable_state?: string;
  merged?: boolean;
  draft?: boolean;
  locked?: boolean;
  active_lock_reason?: string | null;

  // Stats
  commits?: number;
  changed_files?: number;
  additions?: number;
  deletions?: number;

  /** Null when GitHub has not linked this pull request into a Stack. */
  stack?: PullRequestStack | null;
  /** Whether this deployment can run Git, which decides whether Stack Rebase is offered. */
  git?: GitAvailability | null;
}

/**
 * Whether this deployment can run Git. `disabled` is `NUXT_GITPULSE_GIT_ENABLED`
 * switched off; `git_missing` is the capability switched on with no `git` on the server.
 */
export type GitUnavailableReason = 'disabled' | 'git_missing';

/** A union, so "available" and "has a reason" can never both be true. */
export type GitAvailability =
  | { available: true }
  | { available: false; reason: GitUnavailableReason };

/**
 * GitHub GraphQL `MergeableState`, stored lowercased.
 * `conflicting` means the pull request has conflicts that must be resolved.
 */
export type PullRequestMergeability = 'conflicting' | 'mergeable' | 'unknown';

export type PullRequestDetailResponse = PullRequestDetailPayload;

export interface PullRequestDetailViewModel extends PullRequestDetailPayload {
  repository_url?: string;
}
