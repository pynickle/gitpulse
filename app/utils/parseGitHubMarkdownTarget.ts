import { parsePositiveInteger } from './githubPathParsing';
import { isGitHubApiHost, isGitHubWebHost, parseUrl } from './githubUrlUtils';

export interface GitHubMarkdownTarget {
  owner: string;
  repo: string;
  number: number;
  type: 'issue' | 'pull-request' | 'discussion';
  hash?: string;
}

const WEB_PATH_PATTERN = /^\/([^/]+)\/([^/]+)\/(issues|pull|discussions)\/(\d+)(?:\/|$)/;
const API_PATH_PATTERN = /^\/repos\/([^/]+)\/([^/]+)\/(issues|pulls|discussions)\/(\d+)(?:\/|$)/;

const getDetailType = (type: string): GitHubMarkdownTarget['type'] | null => {
  if (type === 'issues') return 'issue';
  if (type === 'pull' || type === 'pulls') return 'pull-request';
  if (type === 'discussions') return 'discussion';
  return null;
};

export function parseGitHubMarkdownTarget(href?: string | null): GitHubMarkdownTarget | null {
  if (!href) return null;

  const url = parseUrl(href);
  if (!url) return null;

  const match = isGitHubApiHost(url.hostname)
    ? url.pathname.match(API_PATH_PATTERN)
    : isGitHubWebHost(url.hostname)
      ? url.pathname.match(WEB_PATH_PATTERN)
      : null;
  if (!match) {
    return null;
  }

  const [, owner, repo, rawType, rawNumber] = match;
  const type = getDetailType(rawType ?? '');
  const number = parsePositiveInteger(rawNumber);

  if (!owner || !repo || !type || number === null) {
    return null;
  }

  const target: GitHubMarkdownTarget = {
    owner,
    repo,
    number,
    type,
  };

  if (url.hash) {
    target.hash = url.hash;
  }

  return target;
}
