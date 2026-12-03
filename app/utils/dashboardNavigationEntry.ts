import type { LocationQueryRaw } from 'vue-router';

import { getQueryParamValue } from './getQueryParamValue';
import { parsePositiveInteger } from './githubPathParsing';
import type { MilestoneRouteState } from './milestoneRouteQuery';
import { parseGitHubRepoPath } from './parseGitHubRepoPath';
import {
  buildRepoDetailPanelQuery,
  type RepoDetailListSort,
  type RepoDetailListState,
  type RepoDetailSection,
} from './repoDetailPanelQuery';

export const DASHBOARD_DETAIL_QUERY_KEYS = [
  'issue',
  'pr',
  'prReview',
  'discussion',
  'release',
  'releaseTag',
  'repo',
  'path',
  'branch',
] as const;

export type DashboardDetailQueryKey = (typeof DASHBOARD_DETAIL_QUERY_KEYS)[number];

export type ReleaseDashboardRef =
  | {
      kind: 'id';
      id: number;
    }
  | {
      kind: 'tag';
      tag: string;
    };

export interface DashboardNavigationEntry {
  type:
    | 'dashboard'
    | 'issue'
    | 'pull-request'
    | 'pull-request-review'
    | 'discussion'
    | 'release'
    | 'releases-list'
    | 'branches-list'
    | 'contributors-list'
    | 'milestones-list'
    | 'milestone-detail'
    | 'repository'
    | 'notification'
    | 'file'
    | 'profile'
    | 'package'
    | 'wiki'
    | 'starred'
    | 'settings'
    | 'tabs-settings'
    | 'release-follows';
  data?: {
    owner?: string;
    repo?: string;
    number?: number;
    tab?: string;
    path?: string;
    branch?: string;
    /**
     * In-repo detail panel (`issues` / `pulls` / `commits`). Omitted for the
     * default Files panel so repository entries stay compact.
     */
    section?: RepoDetailSection;
    /** 1-based page within the active section list. Omitted when page is 1. */
    repoPage?: number;
    /**
     * Issue/PR list state filter. Omitted when `open` (the default). Only
     * meaningful for `section: 'issues' | 'pulls'`.
     */
    repoState?: RepoDetailListState;
    /**
     * Issue/PR list sort preset. Omitted when `updated-desc` (the default).
     * Only meaningful for `section: 'issues' | 'pulls'`.
     */
    repoSort?: RepoDetailListSort;
    /**
     * Additive GitHub search query for the Issues/PRs list. Omitted when empty.
     * Only meaningful for `section: 'issues' | 'pulls'`.
     */
    repoQuery?: string;
    /** Non-default state filter (`closed` | `all`) for milestones list/detail routes. */
    state?: MilestoneRouteState;
    releaseRef?: ReleaseDashboardRef;
    user?: string;
    packageType?: string;
    packageName?: string;
    packageOrganization?: boolean;
  };
}

interface DashboardNavigationQueryOptions {
  /** Fallback `tab` for repository entries recorded without one. */
  repositoryTab?: string;
}

export function clearDashboardDetailQuery(query: LocationQueryRaw): LocationQueryRaw {
  return {
    ...query,
    issue: undefined,
    pr: undefined,
    prReview: undefined,
    discussion: undefined,
    release: undefined,
    releaseTag: undefined,
    repo: undefined,
    path: undefined,
    branch: undefined,
    // Repo-local panel location is owned by the repository navigation entry;
    // strip it from residual query so Back to the dashboard is not polluted.
    section: undefined,
    repoPage: undefined,
    repoState: undefined,
    repoSort: undefined,
    repoQuery: undefined,
  };
}

interface DashboardTabSwitchQueryOptions {
  currentQuery?: LocationQueryRaw;
  resetQuery?: boolean;
}

export function buildDashboardTabSwitchQuery(
  tabId: string,
  options: DashboardTabSwitchQueryOptions = {}
): LocationQueryRaw {
  if (options.resetQuery) {
    return { tab: tabId };
  }

  return {
    ...clearDashboardDetailQuery(options.currentQuery ?? {}),
    tab: tabId,
    page: undefined,
  };
}

export function serializeDashboardDetailTarget(owner: string, repo: string, number: number) {
  return `${owner}/${repo}/${number}`;
}

export interface DashboardDetailTarget {
  owner: string;
  repo: string;
  number: number;
}

/** Inverse of {@link serializeDashboardDetailTarget} for `owner/repo/number` query values. */
export function parseDashboardDetailTarget(value: unknown): DashboardDetailTarget | null {
  const rawValue = getQueryParamValue(value);
  if (!rawValue) return null;

  const segments = rawValue.split('/').filter(Boolean);
  if (segments.length !== 3) return null;

  const [owner, repo, numberSegment] = segments;
  const number = parsePositiveInteger(numberSegment);

  if (!owner || !repo || number === null) return null;

  return { owner, repo, number };
}

export interface DashboardReleaseTarget {
  owner: string;
  repo: string;
  releaseRef: ReleaseDashboardRef;
}

/** Inverse of {@link serializeReleaseQuery} for `release`/`releaseTag` query values. */
export function parseDashboardReleaseQuery(
  releaseValue: unknown,
  releaseTagValue: unknown
): DashboardReleaseTarget | null {
  const releaseTag = getQueryParamValue(releaseTagValue);
  if (releaseTag) {
    const rawRelease = getQueryParamValue(releaseValue);
    if (!rawRelease) return null;

    const repoPath = parseGitHubRepoPath(rawRelease);
    if (!repoPath) return null;

    return {
      owner: repoPath.owner,
      repo: repoPath.repo,
      releaseRef: {
        kind: 'tag',
        tag: releaseTag,
      },
    };
  }

  const releaseIdTarget = parseDashboardDetailTarget(releaseValue);
  if (!releaseIdTarget) return null;

  return {
    owner: releaseIdTarget.owner,
    repo: releaseIdTarget.repo,
    releaseRef: {
      kind: 'id',
      id: releaseIdTarget.number,
    },
  };
}

export function serializeDashboardRepoTarget(owner: string, repo: string) {
  return `${owner}/${repo}`;
}

export function serializeReleaseQuery(
  owner: string,
  repo: string,
  releaseRef: ReleaseDashboardRef
) {
  if (releaseRef.kind === 'tag') {
    return {
      release: serializeDashboardRepoTarget(owner, repo),
      releaseTag: releaseRef.tag,
    };
  }

  return {
    release: serializeDashboardDetailTarget(owner, repo, releaseRef.id),
  };
}

export function buildDashboardQueryFromNavigationEntry(
  entry: DashboardNavigationEntry | null | undefined,
  options: DashboardNavigationQueryOptions = {}
): LocationQueryRaw | null {
  if (!entry || entry.type === 'dashboard' || entry.type === 'notification') {
    return null;
  }

  const data = entry.data;

  if (entry.type === 'issue' && data?.owner && data.repo && data.number) {
    return {
      tab: data.tab,
      issue: serializeDashboardDetailTarget(data.owner, data.repo, data.number),
    };
  }

  if (entry.type === 'pull-request' && data?.owner && data.repo && data.number) {
    return {
      tab: data.tab,
      pr: serializeDashboardDetailTarget(data.owner, data.repo, data.number),
    };
  }

  if (entry.type === 'pull-request-review' && data?.owner && data.repo && data.number) {
    return {
      tab: data.tab,
      prReview: serializeDashboardDetailTarget(data.owner, data.repo, data.number),
    };
  }

  if (entry.type === 'discussion' && data?.owner && data.repo && data.number) {
    return {
      tab: data.tab,
      discussion: serializeDashboardDetailTarget(data.owner, data.repo, data.number),
    };
  }

  if (entry.type === 'release' && data?.owner && data.repo) {
    const releaseRef =
      data.releaseRef ?? (data.number ? { kind: 'id' as const, id: data.number } : null);
    if (!releaseRef) return null;

    return {
      tab: data.tab,
      ...serializeReleaseQuery(data.owner, data.repo, releaseRef),
    };
  }

  if (entry.type === 'repository' && data?.owner && data.repo) {
    return {
      tab: data.tab ?? options.repositoryTab,
      repo: serializeDashboardRepoTarget(data.owner, data.repo),
      branch: data.branch,
      ...buildRepoDetailPanelQuery({
        section: data.section,
        repoPage: data.repoPage,
        repoState: data.repoState,
        repoSort: data.repoSort,
        repoQuery: data.repoQuery,
      }),
    };
  }

  if (entry.type === 'file' && data?.owner && data.repo) {
    return {
      tab: data.tab,
      repo: serializeDashboardRepoTarget(data.owner, data.repo),
      path: data.path ?? '',
      branch: data.branch,
    };
  }

  return null;
}

export interface DashboardChildPageRoute {
  path: string;
  query: LocationQueryRaw;
}

/**
 * Entries for pages that live on their own child route (releases list,
 * profile, package) rather than behind a dashboard query. Callers must wrap
 * `path` with `localePath()` before pushing.
 */
export function buildChildPageRouteFromNavigationEntry(
  entry: DashboardNavigationEntry | null | undefined
): DashboardChildPageRoute | null {
  if (!entry) return null;

  const data = entry.data;

  if (entry.type === 'releases-list' && data?.owner && data.repo) {
    return {
      path: '/dashboard/releases',
      query: { repo: serializeDashboardRepoTarget(data.owner, data.repo) },
    };
  }

  if (entry.type === 'branches-list' && data?.owner && data.repo) {
    return {
      path: '/dashboard/branches',
      query: { repo: serializeDashboardRepoTarget(data.owner, data.repo) },
    };
  }

  if (entry.type === 'contributors-list' && data?.owner && data.repo) {
    return {
      path: '/dashboard/contributors',
      query: { repo: serializeDashboardRepoTarget(data.owner, data.repo) },
    };
  }

  if (entry.type === 'milestones-list' && data?.owner && data.repo) {
    return {
      path: '/dashboard/milestones',
      query: {
        repo: serializeDashboardRepoTarget(data.owner, data.repo),
        ...(data.state ? { state: data.state } : {}),
      },
    };
  }

  if (
    entry.type === 'milestone-detail' &&
    data?.owner &&
    data.repo &&
    typeof data.number === 'number' &&
    Number.isSafeInteger(data.number) &&
    data.number >= 1
  ) {
    return {
      path: '/dashboard/milestones',
      query: {
        repo: serializeDashboardRepoTarget(data.owner, data.repo),
        milestone: String(data.number),
        ...(data.state ? { state: data.state } : {}),
      },
    };
  }

  // Profile entries without a user target the signed-in user's own profile.
  if (entry.type === 'profile') {
    return {
      path: '/dashboard/profile',
      query: { user: data?.user, tab: data?.tab },
    };
  }

  if (entry.type === 'package' && data?.user && data.packageType && data.packageName) {
    return {
      path: '/dashboard/package',
      query: {
        user: data.user,
        type: data.packageType,
        name: data.packageName,
        ...(data.packageOrganization ? { account: 'organization' } : {}),
      },
    };
  }

  if (entry.type === 'wiki' && data?.owner && data.repo) {
    return {
      path: '/dashboard/wiki',
      query: {
        repo: serializeDashboardRepoTarget(data.owner, data.repo),
        ...(data.path ? { page: data.path } : {}),
      },
    };
  }

  if (entry.type === 'starred') {
    return {
      path: '/dashboard/starred',
      query: data?.user ? { user: data.user } : {},
    };
  }

  if (entry.type === 'settings') {
    return { path: '/dashboard/settings', query: {} };
  }

  if (entry.type === 'tabs-settings') {
    return { path: '/dashboard/tabs', query: {} };
  }

  if (entry.type === 'release-follows') {
    return { path: '/dashboard/release-follows', query: {} };
  }

  return null;
}
