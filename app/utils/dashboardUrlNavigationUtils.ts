import type { LocationQueryRaw } from 'vue-router';

import { getQueryParamValue } from './getQueryParamValue';
import { isGitHubApiHost, isGitHubWebHost, parseUrl } from './githubUrlUtils';
import {
  buildRepoFileDashboardQuery,
  parseMarkdownRepoResource,
  type MarkdownRepoContext,
  type MarkdownRepoResource,
} from './markdownRepoPathUtils';
import { parseGitHubMarkdownTarget } from './parseGitHubMarkdownTarget';
import { parseGitHubRepoPath } from './parseGitHubRepoPath';

type PullRequestDashboardView = 'diff';
export type GitHubFileDashboardView = 'blob' | 'tree';

const PULL_REQUEST_DIFF_VIEW_SEGMENTS = new Set(['changes', 'files']);
const GITHUB_WEB_ORIGIN = 'https://github.com';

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

/** Panels inside repository detail (URL `section=`). */
export type RepoDetailSection = 'commits' | 'issues' | 'pulls';

/** Issue/PR list filter state inside repository detail (URL `repoState=`). */
export type RepoDetailListState = 'open' | 'closed' | 'merged' | 'all';

/** Issue/PR list sort preset inside repository detail (URL `repoSort=`). */
export type RepoDetailListSort =
  | 'updated-desc'
  | 'created-desc'
  | 'created-asc'
  | 'comments-desc'
  | 'reactions-desc';

const REPO_DETAIL_SECTIONS = new Set<string>(['commits', 'issues', 'pulls']);
const REPO_DETAIL_LIST_STATES = new Set<string>(['open', 'closed', 'merged', 'all']);
const REPO_DETAIL_LIST_SORTS = new Set<string>([
  'updated-desc',
  'created-desc',
  'created-asc',
  'comments-desc',
  'reactions-desc',
]);

/** Non-default state filter serialized in `/dashboard/milestones` URLs (`open` is omitted). */
export type MilestoneRouteState = 'closed' | 'all';

const MILESTONE_ROUTE_STATES = new Set<string>(['closed', 'all']);

/** Parse `state` for milestones list/detail; `open` / missing / invalid yield `undefined`. */
export function parseMilestoneRouteState(value: unknown): MilestoneRouteState | undefined {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || raw === 'open' || !MILESTONE_ROUTE_STATES.has(raw)) {
    return undefined;
  }
  return raw as MilestoneRouteState;
}

/** Parse a milestone number strictly as a positive safe integer; returns `null` otherwise. */
export function parsePositiveMilestoneNumber(value: unknown): number | null {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || !/^\d+$/.test(raw)) {
    return null;
  }
  const number = Number.parseInt(raw, 10);
  return Number.isSafeInteger(number) && number >= 1 ? number : null;
}

/** Parse `section` for repository detail; default Files panel yields `undefined`. */
export function parseRepoDetailSection(value: unknown): RepoDetailSection | undefined {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || raw === 'files' || !REPO_DETAIL_SECTIONS.has(raw)) {
    return undefined;
  }
  return raw as RepoDetailSection;
}

/** Parse `repoPage`; page 1 / missing / invalid yield `undefined`. */
export function parseRepoDetailPage(value: unknown): number | undefined {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || !/^\d+$/.test(raw)) {
    return undefined;
  }
  const page = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(page) || page < 2) {
    return undefined;
  }
  return page;
}

/** Parse `repoState`; `open` / missing / invalid yield `undefined`. */
export function parseRepoDetailListState(value: unknown): RepoDetailListState | undefined {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || raw === 'open' || !REPO_DETAIL_LIST_STATES.has(raw)) {
    return undefined;
  }
  return raw as RepoDetailListState;
}

/** Parse `repoSort`; `updated-desc` / missing / invalid yield `undefined`. */
export function parseRepoDetailListSort(value: unknown): RepoDetailListSort | undefined {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || raw === 'updated-desc' || !REPO_DETAIL_LIST_SORTS.has(raw)) {
    return undefined;
  }
  return raw as RepoDetailListSort;
}

/** Parse `repoQuery`; blank / missing values yield `undefined`. */
export function parseRepoDetailListQuery(value: unknown): string | undefined {
  const raw = getQueryParamValue(value)?.trim();
  return raw || undefined;
}

/** Serialize repository panel location into dashboard query keys. */
export function buildRepoDetailPanelQuery(options: {
  section?: RepoDetailSection;
  repoPage?: number;
  repoState?: RepoDetailListState;
  repoSort?: RepoDetailListSort;
  repoQuery?: string;
}): LocationQueryRaw {
  const section = options.section;
  const isListSection = section === 'issues' || section === 'pulls';
  const repoPage =
    typeof options.repoPage === 'number' &&
    Number.isSafeInteger(options.repoPage) &&
    options.repoPage >= 2
      ? String(options.repoPage)
      : undefined;
  const repoState = isListSection
    ? options.repoState && options.repoState !== 'open'
      ? options.repoState
      : undefined
    : undefined;
  const repoSort = isListSection
    ? options.repoSort && options.repoSort !== 'updated-desc'
      ? options.repoSort
      : undefined
    : undefined;
  const trimmedQuery = options.repoQuery?.trim();
  const repoQuery = isListSection && trimmedQuery ? trimmedQuery : undefined;

  return {
    section: section || undefined,
    repoPage,
    repoState,
    repoSort,
    repoQuery,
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

  if (!numberSegment || !/^\d+$/.test(numberSegment)) {
    return null;
  }

  const number = Number.parseInt(numberSegment, 10);

  if (!owner || !repo || !Number.isSafeInteger(number) || number < 1) return null;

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

export type DashboardUrlTarget =
  | {
      type: 'issue';
      owner: string;
      repo: string;
      number: number;
      query: LocationQueryRaw;
      hash?: string;
    }
  | {
      type: 'pull-request';
      owner: string;
      repo: string;
      number: number;
      query: LocationQueryRaw;
      hash?: string;
    }
  | {
      type: 'pull-request-review';
      owner: string;
      repo: string;
      number: number;
      query: LocationQueryRaw;
      hash?: string;
    }
  | {
      type: 'discussion';
      owner: string;
      repo: string;
      number: number;
      query: LocationQueryRaw;
      hash?: string;
    }
  | {
      type: 'release';
      owner: string;
      repo: string;
      releaseRef: ReleaseDashboardRef;
      query: LocationQueryRaw;
      hash?: string;
    }
  | {
      type: 'repository';
      owner: string;
      repo: string;
      branch?: string;
      query: LocationQueryRaw;
      hash?: string;
    }
  | {
      type: 'file';
      owner: string;
      repo: string;
      path: string;
      branch?: string;
      view?: GitHubFileDashboardView;
      query: LocationQueryRaw;
      hash?: string;
    };

interface PullRequestUrlTarget {
  owner: string;
  repo: string;
  number: number;
  view?: PullRequestDashboardView;
  hash?: string;
}

export interface DashboardFileTargetOptions {
  branch?: string;
  hash?: string;
  view?: GitHubFileDashboardView;
}

function decodePathSegment(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function encodePathSegments(value: string) {
  return value.split('/').filter(Boolean).map(encodeURIComponent).join('/');
}

function appendHash(value: string, hash: string | undefined) {
  return hash ? `${value}${hash}` : value;
}

function getPathSegments(url: URL) {
  return url.pathname.split('/').filter(Boolean).map(decodePathSegment);
}

function parsePositiveNumber(value: string | undefined) {
  if (!value || !/^\d+$/.test(value)) {
    return null;
  }

  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function createPullRequestTarget(target: PullRequestUrlTarget): DashboardUrlTarget {
  const isReview = target.view === 'diff';
  const type = isReview ? 'pull-request-review' : 'pull-request';
  const queryKey = isReview ? 'prReview' : 'pr';

  return {
    type,
    owner: target.owner,
    repo: target.repo,
    number: target.number,
    query: {
      [queryKey]: `${target.owner}/${target.repo}/${target.number}`,
    },
    hash: target.hash,
  };
}

function parseGitHubPullRequestUrl(value: string): PullRequestUrlTarget | null {
  const url = parseUrl(value);
  if (!url) return null;

  if (isGitHubWebHost(url.hostname)) {
    const [owner, repo, kind, numberSegment, viewSegment] = getPathSegments(url);
    const number = parsePositiveNumber(numberSegment);

    if (!owner || !repo || kind !== 'pull' || !number) {
      return null;
    }

    return {
      owner,
      repo,
      number,
      view:
        PULL_REQUEST_DIFF_VIEW_SEGMENTS.has(viewSegment ?? '') || url.hash.startsWith('#diff-')
          ? 'diff'
          : undefined,
      hash: url.hash || undefined,
    };
  }

  if (isGitHubApiHost(url.hostname)) {
    const [reposSegment, owner, repo, kind, numberSegment] = getPathSegments(url);
    const number = parsePositiveNumber(numberSegment);

    if (reposSegment !== 'repos' || !owner || !repo || kind !== 'pulls' || !number) {
      return null;
    }

    return {
      owner,
      repo,
      number,
      hash: url.hash || undefined,
    };
  }

  return null;
}

function createIssueTarget(
  owner: string,
  repo: string,
  number: number,
  hash?: string
): DashboardUrlTarget {
  return {
    type: 'issue',
    owner,
    repo,
    number,
    query: {
      issue: `${owner}/${repo}/${number}`,
    },
    hash,
  };
}

function createDiscussionTarget(
  owner: string,
  repo: string,
  number: number,
  hash?: string
): DashboardUrlTarget {
  return {
    type: 'discussion',
    owner,
    repo,
    number,
    query: {
      discussion: `${owner}/${repo}/${number}`,
    },
    hash,
  };
}

function createReleaseTarget(
  owner: string,
  repo: string,
  releaseRef: ReleaseDashboardRef,
  hash?: string
): DashboardUrlTarget {
  return {
    type: 'release',
    owner,
    repo,
    releaseRef,
    query: serializeReleaseQuery(owner, repo, releaseRef),
    hash,
  };
}

function parseGitHubReleaseUrl(value: string): DashboardUrlTarget | null {
  const url = parseUrl(value);
  if (!url) return null;

  if (isGitHubWebHost(url.hostname)) {
    const [owner, repo, releasesSegment, tagSegment, ...tagParts] = getPathSegments(url);

    if (
      !owner ||
      !repo ||
      releasesSegment !== 'releases' ||
      tagSegment !== 'tag' ||
      tagParts.length === 0
    ) {
      return null;
    }

    return createReleaseTarget(
      owner,
      repo,
      {
        kind: 'tag',
        tag: tagParts.join('/'),
      },
      url.hash || undefined
    );
  }

  if (!isGitHubApiHost(url.hostname)) return null;

  const [reposSegment, owner, repo, releasesSegment, releaseIdSegment, ...tagParts] =
    getPathSegments(url);
  const number = parsePositiveNumber(releaseIdSegment);

  if (reposSegment !== 'repos' || !owner || !repo || releasesSegment !== 'releases') {
    return null;
  }

  if (number) {
    return createReleaseTarget(owner, repo, { kind: 'id', id: number }, url.hash || undefined);
  }

  if (releaseIdSegment === 'tags' && tagParts.length > 0) {
    return createReleaseTarget(
      owner,
      repo,
      {
        kind: 'tag',
        tag: tagParts.join('/'),
      },
      url.hash || undefined
    );
  }

  return null;
}

function createRepoTarget(
  owner: string,
  repo: string,
  branch?: string,
  hash?: string
): DashboardUrlTarget {
  return {
    type: 'repository',
    owner,
    repo,
    branch,
    query: {
      repo: `${owner}/${repo}`,
      branch,
    },
    hash,
  };
}

function createFileTarget(resource: MarkdownRepoResource): DashboardUrlTarget {
  const target: DashboardUrlTarget = {
    type: 'file',
    owner: resource.owner,
    repo: resource.repo,
    path: resource.path,
    branch: resource.branch,
    query: buildRepoFileDashboardQuery(resource),
    hash: resource.hash,
  };

  if (resource.view) {
    target.view = resource.view;
  }

  return target;
}

export function createDashboardIssueTarget(
  owner: string,
  repo: string,
  number: number,
  hash?: string
) {
  return createIssueTarget(owner, repo, number, hash);
}

export function createDashboardPullRequestTarget(
  owner: string,
  repo: string,
  number: number,
  hash?: string
) {
  return createPullRequestTarget({ owner, repo, number, hash });
}

export function createDashboardPullRequestReviewTarget(
  owner: string,
  repo: string,
  number: number,
  hash?: string
) {
  return createPullRequestTarget({ owner, repo, number, view: 'diff', hash });
}

export function createDashboardDiscussionTarget(
  owner: string,
  repo: string,
  number: number,
  hash?: string
) {
  return createDiscussionTarget(owner, repo, number, hash);
}

export function createDashboardReleaseTarget(
  owner: string,
  repo: string,
  releaseRef: ReleaseDashboardRef,
  hash?: string
) {
  return createReleaseTarget(owner, repo, releaseRef, hash);
}

export function createDashboardRepositoryTarget(
  owner: string,
  repo: string,
  branch?: string,
  hash?: string
) {
  return createRepoTarget(owner, repo, branch, hash);
}

export function createDashboardFileTarget(
  owner: string,
  repo: string,
  path: string,
  options: DashboardFileTargetOptions = {}
) {
  return createFileTarget({ owner, repo, path, ...options });
}

export function parseDashboardUrlTarget(
  value: string | null | undefined,
  context: MarkdownRepoContext = {}
): DashboardUrlTarget | null {
  const rawValue = value?.trim();
  if (!rawValue) return null;

  const pullRequestUrl = parseGitHubPullRequestUrl(rawValue);
  if (pullRequestUrl) {
    return createPullRequestTarget(pullRequestUrl);
  }

  const releaseUrl = parseGitHubReleaseUrl(rawValue);
  if (releaseUrl) {
    return releaseUrl;
  }

  const detailTarget = parseGitHubMarkdownTarget(rawValue);
  if (detailTarget) {
    if (detailTarget.type === 'issue') {
      return createIssueTarget(
        detailTarget.owner,
        detailTarget.repo,
        detailTarget.number,
        detailTarget.hash
      );
    }

    if (detailTarget.type === 'discussion') {
      return createDiscussionTarget(
        detailTarget.owner,
        detailTarget.repo,
        detailTarget.number,
        detailTarget.hash
      );
    }

    return createPullRequestTarget({
      owner: detailTarget.owner,
      repo: detailTarget.repo,
      number: detailTarget.number,
      hash: detailTarget.hash,
    });
  }

  const resource = parseMarkdownRepoResource(rawValue, context);
  if (resource) {
    return createFileTarget(resource);
  }

  const repoTarget = parseUrl(rawValue) ? parseGitHubRepoPath(rawValue) : null;
  if (repoTarget) {
    const branch =
      context.branch &&
      context.owner?.toLowerCase() === repoTarget.owner.toLowerCase() &&
      context.repo?.toLowerCase() === repoTarget.repo.toLowerCase()
        ? context.branch
        : undefined;

    return createRepoTarget(repoTarget.owner, repoTarget.repo, branch);
  }

  return null;
}

export function buildGitHubUrlFromDashboardTarget(target: DashboardUrlTarget) {
  const repoUrl = `${GITHUB_WEB_ORIGIN}/${encodeURIComponent(target.owner)}/${encodeURIComponent(
    target.repo
  )}`;

  if (target.type === 'issue') {
    return appendHash(`${repoUrl}/issues/${target.number}`, target.hash);
  }

  if (target.type === 'pull-request') {
    return appendHash(`${repoUrl}/pull/${target.number}`, target.hash);
  }

  if (target.type === 'pull-request-review') {
    return appendHash(`${repoUrl}/pull/${target.number}/files`, target.hash);
  }

  if (target.type === 'discussion') {
    return appendHash(`${repoUrl}/discussions/${target.number}`, target.hash);
  }

  if (target.type === 'release') {
    if (target.releaseRef.kind === 'tag') {
      return appendHash(
        `${repoUrl}/releases/tag/${encodePathSegments(target.releaseRef.tag)}`,
        target.hash
      );
    }

    return appendHash(`${repoUrl}/releases`, target.hash);
  }

  if (target.type === 'file') {
    if (target.branch && target.path) {
      const fileView = target.view ?? 'blob';
      return appendHash(
        `${repoUrl}/${fileView}/${encodePathSegments(target.branch)}/${encodePathSegments(
          target.path
        )}`,
        target.hash
      );
    }

    return appendHash(repoUrl, target.hash);
  }

  if (target.branch) {
    return appendHash(`${repoUrl}/tree/${encodePathSegments(target.branch)}`, target.hash);
  }

  return appendHash(repoUrl, target.hash);
}
