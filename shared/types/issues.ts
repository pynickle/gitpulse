/**
 * Issue detail payload from the GitHub API.
 */

import type { IssueAssigneeUser } from './assignees';
import type { RepositoryLabel } from './labels';
import type { RepositoryMilestone } from './milestones';
import type { ReactionSummaryItem } from './reactions';
import type { SubIssueProgress } from './sub-issues';

export type GitHubIssueTypeColor =
  | 'gray'
  | 'blue'
  | 'green'
  | 'yellow'
  | 'orange'
  | 'red'
  | 'pink'
  | 'purple';

export interface IssueTypeSummary {
  name: string;
  color?: string | null;
}

export interface GitHubIssueType extends IssueTypeSummary {
  id: number;
  node_id: string;
  description: string | null;
  color?: GitHubIssueTypeColor | null;
  created_at?: string;
  updated_at?: string;
  is_enabled?: boolean;
}

export type IssueCloseReason = 'completed' | 'not_planned' | 'duplicate';

/** Issue reference used by the timeline, a Parent Issue, or a Duplicate Target. */
export interface IssueReferenceTarget {
  resourceType: 'issue';
  number: number;
  title?: string;
  url?: string;
  state?: string;
  repository: { name: string; nameWithOwner: string; owner: { login: string } };
}

export type IssueDuplicateTarget = IssueReferenceTarget;

export interface IssueDetailPayload {
  id: number;
  number: number;
  state: string;
  state_reason?: string | null;
  duplicate_of?: IssueDuplicateTarget | null;
  parent_issue?: IssueReferenceTarget | null;
  sub_issues_summary?: SubIssueProgress | null;
  title: string;
  body?: string | null;
  html_url?: string;
  repository_url: string;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  locked?: boolean;

  user?: {
    login: string;
    id?: number | string;
    avatar_url?: string | null;
  } | null;

  assignee?: IssueAssigneeUser | null;
  assignees?: IssueAssigneeUser[];

  labels?: RepositoryLabel[];
  milestone?: RepositoryMilestone | null;
  type?: GitHubIssueType | null;
  reactions?: ReactionSummaryItem[];
  canReact?: boolean;

  [key: string]: unknown;
}
