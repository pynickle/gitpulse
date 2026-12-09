import { describe, expect, test } from 'bun:test';

import {
  buildChildPageRouteFromNavigationEntry,
  buildDashboardQueryFromNavigationEntry,
  buildDashboardTabSwitchQuery,
} from '../app/utils/dashboardNavigationEntry';
import {
  buildGitHubUrlFromDashboardTarget,
  createDashboardFileTarget,
  createDashboardPullRequestReviewTarget,
  createDashboardReleaseTarget,
  createDashboardRepositoryTarget,
  parseDashboardUrlTarget,
} from '../app/utils/dashboardUrlTarget';
import { buildRepoRawFileUrl, parseMarkdownRepoResource } from '../app/utils/markdownRepoPathUtils';
import { parseGitHubMarkdownTarget } from '../app/utils/parseGitHubMarkdownTarget';
import { parseGitHubNotificationSubjectTarget } from '../app/utils/parseGitHubNotificationSubjectTarget';
import { parseGitHubRepoPath } from '../app/utils/parseGitHubRepoPath';

describe('parseGitHubRepoPath', () => {
  test('parses GitHub web and API repository URLs', () => {
    expect(parseGitHubRepoPath('https://github.com/vuejs/core')).toEqual({
      owner: 'vuejs',
      repo: 'core',
      fullName: 'vuejs/core',
    });

    expect(parseGitHubRepoPath('https://api.github.com/repos/nuxt/nuxt')).toEqual({
      owner: 'nuxt',
      repo: 'nuxt',
      fullName: 'nuxt/nuxt',
    });
  });

  test('parses relative repository paths and rejects non-repo targets', () => {
    expect(parseGitHubRepoPath('owner/repo')).toEqual({
      owner: 'owner',
      repo: 'repo',
      fullName: 'owner/repo',
    });
    expect(parseGitHubRepoPath('/repos/owner/repo')).toEqual({
      owner: 'owner',
      repo: 'repo',
      fullName: 'owner/repo',
    });

    expect(parseGitHubRepoPath('https://github.com/owner/repo/issues/1')).toBeNull();
    expect(parseGitHubRepoPath('https://example.com/owner/repo')).toBeNull();
    expect(parseGitHubRepoPath(null)).toBeNull();
  });
});

describe('parseGitHubMarkdownTarget', () => {
  test('parses GitHub issue, pull request, and discussion targets', () => {
    expect(parseGitHubMarkdownTarget('https://github.com/owner/repo/issues/42')).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 42,
      type: 'issue',
    });

    expect(parseGitHubMarkdownTarget('https://api.github.com/repos/owner/repo/pulls/7')).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 7,
      type: 'pull-request',
    });

    expect(parseGitHubMarkdownTarget('https://github.com/owner/repo/discussions/9')).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 9,
      type: 'discussion',
    });

    expect(
      parseGitHubMarkdownTarget('https://redirect.github.com/owner/repo/issues/42#event-1')
    ).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 42,
      type: 'issue',
      hash: '#event-1',
    });
  });

  test('rejects unsupported hosts and invalid target numbers', () => {
    expect(parseGitHubMarkdownTarget('https://example.com/owner/repo/issues/42')).toBeNull();
    expect(parseGitHubMarkdownTarget('https://github.com/owner/repo/issues/0')).toBeNull();
    expect(parseGitHubMarkdownTarget('/owner/repo/issues/42')).toBeNull();
  });
});

describe('parseGitHubNotificationSubjectTarget', () => {
  test('parses discussion Notification Subjects', () => {
    const target = parseGitHubNotificationSubjectTarget({
      type: 'Discussion',
      url: 'https://github.com/owner/repo/discussions/9',
    });

    expect(target).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 9,
      type: 'discussions',
    });
  });

  test('parses issue and pull request Notification Subjects', () => {
    const issueTarget = parseGitHubNotificationSubjectTarget({
      type: 'Issue',
      url: 'https://github.com/owner/repo/issues/42',
    });
    const pullTarget = parseGitHubNotificationSubjectTarget({
      type: 'PullRequest',
      url: 'https://github.com/owner/repo/pull/7',
    });

    expect(issueTarget).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 42,
      type: 'issues',
    });
    expect(pullTarget).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 7,
      type: 'pulls',
    });
  });

  test('parses release Notification Subjects for navigation', () => {
    const target = parseGitHubNotificationSubjectTarget({
      type: 'Release',
      url: 'https://api.github.com/repos/owner/repo/releases/123',
    });

    expect(target).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 123,
      type: 'releases',
    });
  });
});

describe('markdown repository resources', () => {
  test('parses GitHub web and raw file URLs', () => {
    expect(
      parseMarkdownRepoResource('https://github.com/owner/repo/blob/main/docs/readme.md#intro')
    ).toEqual({
      owner: 'owner',
      repo: 'repo',
      branch: 'main',
      path: 'docs/readme.md',
      hash: '#intro',
    });

    expect(
      parseMarkdownRepoResource('https://raw.githubusercontent.com/owner/repo/main/assets/logo.png')
    ).toEqual({
      owner: 'owner',
      repo: 'repo',
      branch: 'main',
      path: 'assets/logo.png',
      hash: undefined,
    });

    expect(
      parseMarkdownRepoResource(
        'https://redirect.github.com/owner/repo/blob/main/docs/readme.md#intro'
      )
    ).toEqual(
      parseMarkdownRepoResource('https://github.com/owner/repo/blob/main/docs/readme.md#intro')
    );

    expect(parseMarkdownRepoResource('https://github.com/owner/repo/tree/main/docs')).toEqual({
      owner: 'owner',
      repo: 'repo',
      branch: 'main',
      path: 'docs',
      hash: undefined,
      view: 'tree',
    });
  });

  test('resolves repository-local paths from context', () => {
    expect(
      parseMarkdownRepoResource('./images/diagram.png', {
        owner: 'owner',
        repo: 'repo',
        branch: 'main',
        basePath: 'docs/guide.md',
      })
    ).toEqual({
      owner: 'owner',
      repo: 'repo',
      branch: 'main',
      path: 'docs/images/diagram.png',
      hash: undefined,
    });
  });

  test('builds raw API URLs for parsed resources', () => {
    expect(
      buildRepoRawFileUrl({
        owner: 'owner',
        repo: 'repo',
        branch: 'feature/docs',
        path: 'docs/readme.md',
      })
    ).toBe('/api/repos/owner/repo/raw/docs/readme.md?ref=feature%2Fdocs');
  });
});

describe('parseDashboardUrlTarget', () => {
  test('parses pull request files URLs as PR diff targets', () => {
    expect(parseDashboardUrlTarget('https://github.com/owner/repo/pull/7/files#diff-abc')).toEqual({
      type: 'pull-request-review',
      owner: 'owner',
      repo: 'repo',
      number: 7,
      query: {
        prReview: 'owner/repo/7',
      },
      hash: '#diff-abc',
    });
  });

  test('parses pull request changes URLs as PR diff targets', () => {
    expect(
      parseDashboardUrlTarget('https://github.com/PCL-Community/PCL-CE/pull/3056/changes')
    ).toEqual({
      type: 'pull-request-review',
      owner: 'PCL-Community',
      repo: 'PCL-CE',
      number: 3056,
      query: {
        prReview: 'PCL-Community/PCL-CE/3056',
      },
      hash: undefined,
    });
  });

  test('parses release API URLs as release detail targets', () => {
    expect(parseDashboardUrlTarget('https://api.github.com/repos/owner/repo/releases/123')).toEqual(
      {
        type: 'release',
        owner: 'owner',
        repo: 'repo',
        releaseRef: {
          kind: 'id',
          id: 123,
        },
        query: {
          release: 'owner/repo/123',
        },
        hash: undefined,
      }
    );
  });

  test('parses release web tag URLs as release detail targets', () => {
    expect(parseDashboardUrlTarget('https://github.com/owner/repo/releases/tag/v1.2.3')).toEqual({
      type: 'release',
      owner: 'owner',
      repo: 'repo',
      releaseRef: {
        kind: 'tag',
        tag: 'v1.2.3',
      },
      query: {
        release: 'owner/repo',
        releaseTag: 'v1.2.3',
      },
      hash: undefined,
    });
  });

  test('keeps slash-delimited release tags intact', () => {
    expect(
      parseDashboardUrlTarget('https://github.com/owner/repo/releases/tag/release/2026.06')
    ).toMatchObject({
      releaseRef: {
        kind: 'tag',
        tag: 'release/2026.06',
      },
      query: {
        release: 'owner/repo',
        releaseTag: 'release/2026.06',
      },
    });
  });

  test('parses repository file URLs as dashboard file targets', () => {
    expect(parseDashboardUrlTarget('https://github.com/owner/repo/blob/main/src/app.vue')).toEqual({
      type: 'file',
      owner: 'owner',
      repo: 'repo',
      path: 'src/app.vue',
      branch: 'main',
      query: {
        repo: 'owner/repo',
        path: 'src/app.vue',
        branch: 'main',
      },
      hash: undefined,
    });
  });

  test('parses repository tree URLs as dashboard directory targets', () => {
    expect(parseDashboardUrlTarget('https://github.com/owner/repo/tree/main/src')).toEqual({
      type: 'file',
      owner: 'owner',
      repo: 'repo',
      path: 'src',
      branch: 'main',
      view: 'tree',
      query: {
        repo: 'owner/repo',
        path: 'src',
        branch: 'main',
      },
      hash: undefined,
    });
  });

  test('preserves markdown context branch for same-repo dashboard repo links', () => {
    expect(
      parseDashboardUrlTarget('https://github.com/owner/repo', {
        owner: 'owner',
        repo: 'repo',
        branch: 'feature/docs',
      })
    ).toEqual({
      type: 'repository',
      owner: 'owner',
      repo: 'repo',
      branch: 'feature/docs',
      query: {
        repo: 'owner/repo',
        branch: 'feature/docs',
      },
      hash: undefined,
    });
  });

  test('does not rewrite site-relative repo-shaped links without repo context', () => {
    expect(parseDashboardUrlTarget('/owner/repo')).toBeNull();
  });

  test('treats redirect.github.com as the same GitHub page and still links out to github.com', () => {
    const redirectTarget = parseDashboardUrlTarget(
      'https://redirect.github.com/owner/repo/pull/7/files?diff=split#diff-abc'
    );
    const githubTarget = parseDashboardUrlTarget(
      'https://github.com/owner/repo/pull/7/files?diff=split#diff-abc'
    );

    expect(redirectTarget).toEqual(githubTarget);
    expect(redirectTarget && buildGitHubUrlFromDashboardTarget(redirectTarget)).toBe(
      'https://github.com/owner/repo/pull/7/files#diff-abc'
    );
  });
});

describe('buildGitHubUrlFromDashboardTarget', () => {
  test('builds GitHub issue and pull request review URLs from dashboard targets', () => {
    const issueTarget = parseDashboardUrlTarget('https://github.com/owner/repo/issues/42#event-1');
    expect(issueTarget && buildGitHubUrlFromDashboardTarget(issueTarget)).toBe(
      'https://github.com/owner/repo/issues/42#event-1'
    );

    expect(
      buildGitHubUrlFromDashboardTarget(
        createDashboardPullRequestReviewTarget('owner', 'repo', 7, '#diff-abc')
      )
    ).toBe('https://github.com/owner/repo/pull/7/files#diff-abc');
  });

  test('builds GitHub release, repository, and file URLs from dashboard targets', () => {
    expect(
      buildGitHubUrlFromDashboardTarget(
        createDashboardReleaseTarget('owner', 'repo', {
          kind: 'tag',
          tag: 'release/2026.06',
        })
      )
    ).toBe('https://github.com/owner/repo/releases/tag/release/2026.06');

    expect(
      buildGitHubUrlFromDashboardTarget(
        createDashboardRepositoryTarget('owner', 'repo', 'feature/docs')
      )
    ).toBe('https://github.com/owner/repo/tree/feature/docs');

    expect(
      buildGitHubUrlFromDashboardTarget(
        createDashboardFileTarget('owner', 'repo', 'src/app.vue', {
          branch: 'main',
          hash: '#L1',
        })
      )
    ).toBe('https://github.com/owner/repo/blob/main/src/app.vue#L1');

    expect(
      buildGitHubUrlFromDashboardTarget(
        createDashboardFileTarget('owner', 'repo', 'packages/ui', {
          branch: 'feature/docs',
          view: 'tree',
        })
      )
    ).toBe('https://github.com/owner/repo/tree/feature/docs/packages/ui');
  });
});

describe('buildDashboardQueryFromNavigationEntry', () => {
  test('serializes pull request review navigation entries', () => {
    expect(
      buildDashboardQueryFromNavigationEntry({
        type: 'pull-request-review',
        data: {
          owner: 'owner',
          repo: 'repo',
          number: 7,
          tab: 'pulls',
        },
      })
    ).toEqual({
      tab: 'pulls',
      prReview: 'owner/repo/7',
    });
  });

  test('serializes release navigation entries', () => {
    expect(
      buildDashboardQueryFromNavigationEntry({
        type: 'release',
        data: {
          owner: 'owner',
          repo: 'repo',
          number: 123,
          releaseRef: {
            kind: 'id',
            id: 123,
          },
          tab: 'notifications',
        },
      })
    ).toEqual({
      tab: 'notifications',
      release: 'owner/repo/123',
    });
  });

  test('serializes release tag navigation entries', () => {
    expect(
      buildDashboardQueryFromNavigationEntry({
        type: 'release',
        data: {
          owner: 'owner',
          repo: 'repo',
          releaseRef: {
            kind: 'tag',
            tag: 'v1.2.3',
          },
          tab: 'notifications',
        },
      })
    ).toEqual({
      tab: 'notifications',
      release: 'owner/repo',
      releaseTag: 'v1.2.3',
    });
  });
});

describe('buildChildPageRouteFromNavigationEntry', () => {
  test('routes releases list entries to the releases child page', () => {
    expect(
      buildChildPageRouteFromNavigationEntry({
        type: 'releases-list',
        data: { owner: 'owner', repo: 'repo' },
      })
    ).toEqual({
      path: '/dashboard/releases',
      query: { repo: 'owner/repo' },
    });
  });

  test('routes branches list entries to the branches child page', () => {
    expect(
      buildChildPageRouteFromNavigationEntry({
        type: 'branches-list',
        data: { owner: 'owner', repo: 'repo' },
      })
    ).toEqual({
      path: '/dashboard/branches',
      query: { repo: 'owner/repo' },
    });
  });

  test('routes profile entries to the profile child page', () => {
    expect(
      buildChildPageRouteFromNavigationEntry({
        type: 'profile',
        data: { user: 'octocat', tab: 'packages' },
      })
    ).toEqual({
      path: '/dashboard/profile',
      query: { user: 'octocat', tab: 'packages' },
    });
  });

  test('routes package entries to the package child page', () => {
    expect(
      buildChildPageRouteFromNavigationEntry({
        type: 'package',
        data: {
          user: 'octo-org',
          packageType: 'container',
          packageName: 'app-image',
          packageOrganization: true,
        },
      })
    ).toEqual({
      path: '/dashboard/package',
      query: {
        user: 'octo-org',
        type: 'container',
        name: 'app-image',
        account: 'organization',
      },
    });
  });

  test('returns null for dashboard-query entries and incomplete data', () => {
    expect(buildChildPageRouteFromNavigationEntry(null)).toBeNull();
    expect(buildChildPageRouteFromNavigationEntry({ type: 'dashboard' })).toBeNull();
    expect(
      buildChildPageRouteFromNavigationEntry({
        type: 'issue',
        data: { owner: 'owner', repo: 'repo', number: 1 },
      })
    ).toBeNull();
    expect(
      buildChildPageRouteFromNavigationEntry({
        type: 'package',
        data: { user: 'octocat', packageType: 'npm' },
      })
    ).toBeNull();
  });

  test('routes user-less profile entries to the self profile page', () => {
    expect(buildChildPageRouteFromNavigationEntry({ type: 'profile' })).toEqual({
      path: '/dashboard/profile',
      query: { user: undefined, tab: undefined },
    });
  });
});

describe('buildDashboardTabSwitchQuery', () => {
  test('resets query state when selecting a custom tab from the page', () => {
    expect(
      buildDashboardTabSwitchQuery('custom-tab-1', {
        currentQuery: {
          tab: 'issues',
          page: 3,
          f_repo: 'owner/repo',
          f_state: 'closed',
          repo: 'detail/repo',
          issue: 'detail/repo/12',
        },
        resetQuery: true,
      })
    ).toEqual({
      tab: 'custom-tab-1',
    });
  });

  test('preserves route filters for built-in tab switches', () => {
    expect(
      buildDashboardTabSwitchQuery('pulls', {
        currentQuery: {
          tab: 'issues',
          page: 3,
          f_repo: 'owner/repo',
          issue: 'detail/repo/12',
        },
      })
    ).toEqual({
      tab: 'pulls',
      page: undefined,
      f_repo: 'owner/repo',
      issue: undefined,
      pr: undefined,
      prReview: undefined,
      discussion: undefined,
      release: undefined,
      releaseTag: undefined,
      repo: undefined,
      path: undefined,
      branch: undefined,
    });
  });
});
