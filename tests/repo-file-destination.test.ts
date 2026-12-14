import { expect, test } from 'bun:test';

import { buildGitHubUrlFromDashboardTarget } from '../app/utils/dashboardUrlTarget';
import { resolveRepoFileDestination } from '../app/utils/repoFileDestination';

const repository = { owner: 'octo', repo: 'app', currentBranch: '', defaultBranch: 'main' };

for (const [path, view] of [
  ['src/index.ts', 'blob'],
  ['src', 'tree'],
  ['', 'tree'],
] as const) {
  const target = { ...repository, path, view, opensGitHubLinks: false };

  test(`GitPulse keeps path "${path}" and omits the default branch`, () => {
    expect(resolveRepoFileDestination({ ...target, currentBranch: 'main' })).toEqual({
      kind: 'gitpulse',
      query: { repo: 'octo/app', path },
      branch: undefined,
    });
  });

  test(`GitPulse keeps the named branch for path "${path}"`, () => {
    expect(resolveRepoFileDestination({ ...target, currentBranch: 'feature/docs' })).toEqual({
      kind: 'gitpulse',
      query: { repo: 'octo/app', path, branch: 'feature/docs' },
      branch: 'feature/docs',
    });
  });
}

for (const [path, view, currentBranch, url] of [
  ['src/index.ts', 'blob', '', 'https://github.com/octo/app/blob/main/src/index.ts'],
  ['src', 'tree', '', 'https://github.com/octo/app/tree/main/src'],
  [
    'src/index.ts',
    'blob',
    'feature/docs',
    'https://github.com/octo/app/blob/feature/docs/src/index.ts',
  ],
  ['src', 'tree', 'feature/docs', 'https://github.com/octo/app/tree/feature/docs/src'],
  ['', 'tree', 'main', 'https://github.com/octo/app'],
  ['', 'tree', 'feature/docs', 'https://github.com/octo/app/tree/feature/docs'],
] as const) {
  test(`GitHub opens ${url}`, () => {
    const destination = resolveRepoFileDestination({
      ...repository,
      opensGitHubLinks: true,
      path,
      view,
      currentBranch,
    });
    expect(
      destination.kind === 'github' && buildGitHubUrlFromDashboardTarget(destination.target)
    ).toBe(url);
  });
}

for (const [path, view] of [
  ['src/index.ts', 'blob'],
  ['src', 'tree'],
] as const) {
  test(`GitHub waits for the branch before opening ${path}`, () => {
    expect(
      resolveRepoFileDestination({
        ...repository,
        opensGitHubLinks: true,
        defaultBranch: '',
        path,
        view,
      })
    ).toEqual({ kind: 'pending' });
  });
}
