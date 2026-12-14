import {
  createDashboardFileTarget,
  createDashboardRepositoryTarget,
  type GitHubFileDashboardView,
} from './dashboardUrlTarget';
import { buildRepoFileDashboardQuery } from './markdownRepoPathUtils';

interface RepoFileContext {
  opensGitHubLinks: boolean;
  owner: string;
  repo: string;
  path: string;
  view: GitHubFileDashboardView;
  currentBranch: string;
  defaultBranch: string;
}

export function resolveRepoFileDestination({
  opensGitHubLinks,
  owner,
  repo,
  path,
  view,
  currentBranch,
  defaultBranch,
}: RepoFileContext) {
  const namedBranch = currentBranch && currentBranch !== defaultBranch ? currentBranch : undefined;
  if (!opensGitHubLinks) {
    return {
      kind: 'gitpulse',
      query: buildRepoFileDashboardQuery({ owner, repo, path, branch: namedBranch }),
      branch: namedBranch,
    } as const;
  }

  if (!path) {
    return {
      kind: 'github',
      target: createDashboardRepositoryTarget(owner, repo, namedBranch),
    } as const;
  }

  const branch = currentBranch || defaultBranch;
  if (!branch) return { kind: 'pending' } as const;

  return {
    kind: 'github',
    target: createDashboardFileTarget(owner, repo, path, { branch, view }),
  } as const;
}
