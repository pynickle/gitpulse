import type { ReactionContent, ReactionSummaryItem } from '#shared/types/reactions';
import { ISSUE_COMMENT_REACTION_CONTENTS } from '#shared/utils/reactions';

import type {
  TimelineActorPayload,
  TimelineCommitPayload,
  TimelineLabelPayload,
  TimelineRepoContext,
} from './github-timeline-types';
import { mapCommitVerification } from './repo-latest-commit-utils';

interface RestUserLike {
  login?: string;
  avatar_url?: string;
  avatarUrl?: string;
  html_url?: string;
  htmlUrl?: string;
  url?: string;
  name?: string;
  slug?: string;
  type?: string;
}

const reactionContentKeys: ReactionContent[] = ISSUE_COMMENT_REACTION_CONTENTS;

const GITHUB_WEB_HOSTS = new Set(['github.com', 'www.github.com']);
const GITHUB_REPO_PATH_PATTERN = /^\/([^/]+)\/([^/]+)(?:\/|$)/;
const GITHUB_PULL_REFERENCE_PATH_PATTERN = /^\/[^/]+\/[^/]+\/pull\/\d+(?:\/|$)/;

export function mapReactionAggregate(value: unknown): ReactionSummaryItem[] {
  if (!value || typeof value !== 'object') {
    return [];
  }

  const reactions = value as Record<string, unknown>;

  return reactionContentKeys.flatMap((content) => {
    const count = Number(reactions[content]);

    if (!Number.isSafeInteger(count) || count < 1) {
      return [];
    }

    return [
      {
        content,
        count,
        viewerHasReacted: false,
        viewerReactionId: null,
      },
    ];
  });
}

export function normalizeReviewState(state: unknown) {
  if (typeof state !== 'string') {
    return undefined;
  }

  return state.toLowerCase();
}

export function mapActor(user: RestUserLike | undefined | null): TimelineActorPayload | undefined {
  if (!user) return undefined;

  return {
    resourceType: user.type,
    login: user.login,
    avatarUrl: user.avatar_url ?? user.avatarUrl,
    url: user.html_url ?? user.htmlUrl ?? user.url,
    name: user.name,
    slug: user.slug,
  };
}

export function mapLabel(
  label: Record<string, any> | undefined | null
): TimelineLabelPayload | undefined {
  if (!label) return undefined;

  return {
    name: label.name,
    color: label.color,
  };
}

export function mapIssueType(issueType: Record<string, any> | undefined | null) {
  if (!issueType) return undefined;

  return {
    id: issueType.id,
    name: issueType.name,
    color: issueType.color,
  };
}

export function mapProject(projectUrl?: string, projectId?: number | string) {
  if (!projectUrl && !projectId) {
    return undefined;
  }

  return {
    title: projectId ? `Project ${projectId}` : 'Project',
    name: projectId ? `Project ${projectId}` : 'Project',
    url: projectUrl,
  };
}

export function mapRequestedReviewer(reviewer: Record<string, any> | undefined | null) {
  if (!reviewer) return undefined;

  return {
    resourceType: reviewer.type,
    login: reviewer.login,
    name: reviewer.name,
    slug: reviewer.slug,
    avatarUrl: reviewer.avatar_url,
    url: reviewer.html_url ?? reviewer.url,
  };
}

export function mapOptionalCommit(commitId?: string, commitUrl?: string) {
  if (!commitId && !commitUrl) {
    return undefined;
  }

  return {
    oid: commitId,
    commitUrl,
    url: commitUrl,
  };
}

export function mapTransferredRepository(
  rawEvent: Record<string, any>,
  context: TimelineRepoContext
) {
  const fromRepository = rawEvent.from_repository ?? rawEvent.repository;

  if (!fromRepository) {
    return {
      name: context.repo,
      nameWithOwner: `${context.owner}/${context.repo}`,
      owner: {
        login: context.owner,
      },
      url: `https://github.com/${context.owner}/${context.repo}`,
    };
  }

  return {
    name: fromRepository.name,
    nameWithOwner: fromRepository.full_name,
    owner: {
      login: fromRepository.owner?.login,
    },
    url: fromRepository.html_url,
  };
}

export function mapBlockedSubject(user: RestUserLike | undefined | null) {
  if (!user) return undefined;

  return {
    login: user.login,
    url: user.html_url ?? user.url,
  };
}

export function mapReferencedSource(source: Record<string, any> | undefined) {
  return mapTimelineReferenceTarget(source?.issue ?? source?.pull_request ?? source);
}

export function mapTimelineReferenceTarget(item: Record<string, any> | undefined) {
  if (!item || !Number.isInteger(item.number) || item.number < 1) return undefined;

  const address = parseGitHubRepoPath(item.html_url);
  const owner = item.repository?.owner?.login || address?.owner;
  const repo = item.repository?.name || address?.repo;
  return owner && repo ? mapReference(item, { owner, repo }) : undefined;
}

export function mapReference(item: Record<string, any> | undefined, context: TimelineRepoContext) {
  if (!item) return undefined;

  const htmlUrl = parseGitHubWebUrl(item.html_url);
  const repository = mapRepository(item, context);

  return {
    resourceType:
      item.pull_request ||
      item.type === 'pull_request' ||
      GITHUB_PULL_REFERENCE_PATH_PATTERN.test(htmlUrl?.pathname ?? '')
        ? 'pull-request'
        : 'issue',
    number: item.number,
    title: item.title ?? item.issue?.title,
    url: item.html_url,
    state: item.state,
    repository,
  };
}

export function mapCommitPayload(commit: Record<string, any>): TimelineCommitPayload {
  const verification = mapCommitVerification(commit.commit?.verification ?? commit.verification);

  return {
    oid: commit.sha ?? commit.commit_id,
    message: commit.commit?.message ?? commit.message,
    url: commit.html_url ?? commit.commit_url,
    commitUrl: commit.html_url ?? commit.commit_url,
    committedDate:
      commit.commit?.author?.date ??
      commit.author?.date ??
      commit.committer?.date ??
      commit.created_at,
    author: {
      name: commit.commit?.author?.name ?? commit.author?.name,
      user: mapActor(commit.author_user ?? commit.author ?? commit.user ?? commit.actor),
    },
    ...(verification ? { verification } : {}),
  };
}

function mapRepository(item: Record<string, any>, context: TimelineRepoContext) {
  const repoPath = parseGitHubRepoPath(item.html_url);

  return {
    name: item.repository?.name ?? repoPath?.repo ?? context.repo,
    nameWithOwner:
      item.repository?.full_name ??
      (repoPath ? `${repoPath.owner}/${repoPath.repo}` : `${context.owner}/${context.repo}`),
    owner: {
      login: item.repository?.owner?.login ?? repoPath?.owner ?? context.owner,
    },
  };
}

function parseGitHubRepoPath(value: unknown): { owner: string; repo: string } | null {
  const url = parseGitHubWebUrl(value);
  if (!url) return null;

  const repoMatch = url.pathname.match(GITHUB_REPO_PATH_PATTERN);
  if (!repoMatch) return null;

  const [, owner, repo] = repoMatch;
  if (!owner || !repo) return null;

  return { owner, repo };
}

function parseGitHubWebUrl(value: unknown): URL | null {
  if (typeof value !== 'string') return null;

  try {
    const url = new URL(value);
    return GITHUB_WEB_HOSTS.has(url.hostname.toLowerCase()) ? url : null;
  } catch {
    return null;
  }
}
