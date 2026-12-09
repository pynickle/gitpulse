import type { GitHubIssueType } from './issues';

export type MilestoneState = 'open' | 'closed';

export type MilestoneStateFilter = 'open' | 'closed' | 'all';

export type MilestoneListSort = 'due_on' | 'completeness';

export type MilestoneSortDirection = 'asc' | 'desc';

export type MilestoneIssueSort = 'updated' | 'created' | 'comments';

export type MilestoneDetailItemSortKey =
  | 'updated-desc'
  | 'created-desc'
  | 'created-asc'
  | 'comments-desc';

export interface RepositoryMilestoneCreator {
  login: string;
  avatar_url?: string | null;
  html_url?: string | null;
}

export interface RepositoryMilestone {
  id: number;
  node_id?: string;
  number: number;
  title: string;
  description: string | null;
  state: MilestoneState;
  open_issues: number;
  closed_issues: number;
  due_on: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  html_url: string;
  creator?: RepositoryMilestoneCreator | null;
}

export interface MilestonePaginationMeta {
  page: number;
  perPage: number;
  hasPrev: boolean;
  hasNext: boolean;
  totalCount: number | null;
  totalPages: number | null;
}

export interface RepositoryMilestoneListResponse {
  items: RepositoryMilestone[];
  pagination: MilestonePaginationMeta;
}

export interface MilestoneIssueAssignee {
  id?: number | string;
  login: string;
  avatar_url?: string | null;
  html_url?: string | null;
}

export interface MilestoneIssueLabel {
  id?: number | string;
  name: string;
  color: string;
}

export interface MilestoneIssueItem {
  id: number;
  number: number;
  title: string;
  state: 'open' | 'closed';
  state_reason?: string | null;
  draft?: boolean;
  merged_at?: string | null;
  isPullRequest: boolean;
  pull_request?: {
    url?: string;
    html_url?: string;
    merged_at?: string | null;
  };
  comments: number;
  repository_url: string;
  html_url: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  user: {
    login: string;
    avatar_url?: string | null;
  } | null;
  assignees: MilestoneIssueAssignee[];
  labels: MilestoneIssueLabel[];
  type?: GitHubIssueType | null;
  [key: string]: unknown;
}

export interface MilestoneIssuesListResponse {
  items: MilestoneIssueItem[];
  pagination: MilestonePaginationMeta;
}

export interface CreateMilestonePayload {
  title: string;
  due_on?: string | null;
  description?: string | null;
  state?: MilestoneState;
}

export interface UpdateMilestonePayload {
  title?: string;
  due_on?: string | null;
  description?: string | null;
  state?: MilestoneState;
}

export interface AssignIssueMilestonePayload {
  milestone: number | null;
}

export interface AssignIssueMilestoneResponse {
  milestone: RepositoryMilestone | null;
}

export interface ActiveMilestoneRef {
  number: number;
  title: string;
}
