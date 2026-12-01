import { describe, expect, mock, test } from 'bun:test';

import * as githubSearchSyntax from '../shared/utils/github-search-syntax';

void mock.module('#shared/utils/github-search-syntax', () => githubSearchSyntax);

const {
  buildRepoIssuePrSearchQuery,
  inspectRepoIssuePrUserQuery,
  normalizeGitHubRepoIssuePrLaunchQuery,
  normalizeRepoIssuePrSort,
  normalizeRepoIssuePrState,
  stripRepoIssuePrSortQualifiers,
  stripRepoIssuePrStateQualifiers,
} = await import('../app/utils/repoIssuePrSearchQuery');

describe('repo issue/PR list search query', () => {
  test('defaults to open items scoped to the repository', () => {
    expect(buildRepoIssuePrSearchQuery('acme', 'widgets', 'issues')).toBe(
      'is:issue archived:false repo:acme/widgets state:open sort:updated-desc'
    );

    expect(buildRepoIssuePrSearchQuery('acme', 'widgets', 'pulls', 'open')).toBe(
      'is:pr archived:false repo:acme/widgets state:open sort:updated-desc'
    );
  });

  test('keeps closed and merged pull request searches mutually exclusive', () => {
    expect(buildRepoIssuePrSearchQuery('acme', 'widgets', 'pulls', 'closed')).toBe(
      'is:pr archived:false repo:acme/widgets state:closed -is:merged sort:updated-desc'
    );

    expect(buildRepoIssuePrSearchQuery('acme', 'widgets', 'pulls', 'merged')).toBe(
      'is:pr archived:false repo:acme/widgets is:merged sort:updated-desc'
    );
  });

  test('omits state qualifiers when showing all items', () => {
    expect(buildRepoIssuePrSearchQuery('acme', 'widgets', 'issues', 'all')).toBe(
      'is:issue archived:false repo:acme/widgets sort:updated-desc'
    );
  });

  test('normalizes merged state away for issues', () => {
    expect(normalizeRepoIssuePrState('issues', 'merged')).toBe('open');
    expect(normalizeRepoIssuePrState('pulls', 'merged')).toBe('merged');
    expect(buildRepoIssuePrSearchQuery('acme', 'widgets', 'issues', 'merged')).toBe(
      'is:issue archived:false repo:acme/widgets state:open sort:updated-desc'
    );
  });

  test('appends additive user queries and selected sort presets', () => {
    expect(
      buildRepoIssuePrSearchQuery('acme', 'widgets', 'issues', 'open', {
        query: 'label:"good first issue" author:octocat memory leak',
        sort: 'reactions-desc',
      })
    ).toBe(
      'is:issue archived:false repo:acme/widgets state:open label:"good first issue" author:octocat memory leak sort:reactions-desc'
    );
  });

  test('lets explicit user state and sort qualifiers override defaults', () => {
    expect(
      buildRepoIssuePrSearchQuery('acme', 'widgets', 'issues', 'open', {
        query: 'label:bug is:closed sort:interactions-desc',
        sort: 'created-desc',
      })
    ).toBe('is:issue archived:false repo:acme/widgets label:bug is:closed sort:interactions-desc');

    expect(
      buildRepoIssuePrSearchQuery('acme', 'widgets', 'pulls', 'open', {
        query: 'is:merged author:alice',
      })
    ).toBe('is:pr archived:false repo:acme/widgets is:merged author:alice sort:updated-desc');
  });

  test('strips cross-repository and cross-type qualifiers while preserving GitHub issue type: qualifiers', () => {
    expect(
      buildRepoIssuePrSearchQuery('acme', 'widgets', 'issues', 'open', {
        query: 'repo:other/repo org:evil user:bob is:pr type:pr type:Bug label:bug',
      })
    ).toBe(
      'is:issue archived:false repo:acme/widgets state:open type:Bug label:bug sort:updated-desc'
    );
  });

  test('omits archived:false for archived repositories or explicit archived qualifiers', () => {
    expect(
      buildRepoIssuePrSearchQuery('acme', 'widgets', 'issues', 'open', {
        repoArchived: true,
      })
    ).toBe('is:issue repo:acme/widgets state:open sort:updated-desc');

    expect(
      buildRepoIssuePrSearchQuery('acme', 'widgets', 'issues', 'open', {
        query: 'archived:true bug',
      })
    ).toBe('is:issue repo:acme/widgets state:open archived:true bug sort:updated-desc');
  });

  test('inspects user queries for state/sort overrides and /api/search/issues syntax errors', () => {
    expect(inspectRepoIssuePrUserQuery('label:bug is:closed')).toEqual({
      hasStateOverride: true,
      hasSortOverride: false,
      hasArchivedQualifier: false,
      syntaxError: null,
    });

    expect(inspectRepoIssuePrUserQuery('sort:comments-asc memory leak')).toEqual({
      hasStateOverride: false,
      hasSortOverride: true,
      hasArchivedQualifier: false,
      syntaxError: null,
    });

    expect(inspectRepoIssuePrUserQuery('label:"good first')).toMatchObject({
      syntaxError: { code: 'unclosed-quote' },
    });

    expect(inspectRepoIssuePrUserQuery('label:bug OR label:docs')).toMatchObject({
      syntaxError: { code: 'unsupported-operator' },
    });

    expect(inspectRepoIssuePrUserQuery('bogus:value')).toMatchObject({
      syntaxError: { code: 'unknown-qualifier' },
    });
  });

  test('strips state or sort qualifiers cleanly including adjacent dangling operators', () => {
    expect(stripRepoIssuePrStateQualifiers('label:bug state:closed -is:merged author:alice')).toBe(
      'label:bug author:alice'
    );
    expect(stripRepoIssuePrStateQualifiers('(is:open OR is:closed) label:bug')).toBe('label:bug');
    expect(stripRepoIssuePrStateQualifiers('is:open AND label:bug')).toBe('label:bug');
    expect(stripRepoIssuePrSortQualifiers('label:bug sort:created-asc author:alice')).toBe(
      'label:bug author:alice'
    );
    expect(stripRepoIssuePrSortQualifiers('label:bug AND sort:comments-desc')).toBe('label:bug');
  });

  test('normalizes sort presets to valid values', () => {
    expect(normalizeRepoIssuePrSort('comments-desc')).toBe('comments-desc');
    expect(normalizeRepoIssuePrSort('bogus')).toBe('updated-desc');
    expect(normalizeRepoIssuePrSort(undefined)).toBe('updated-desc');
  });

  test('normalizes GitHub Browser Launch Link ?q= queries for repo issues and pulls', () => {
    expect(
      normalizeGitHubRepoIssuePrLaunchQuery({
        kind: 'issues',
        rawQuery: 'is:issue state:open label:bug',
      })
    ).toEqual({
      repoState: undefined,
      repoSort: undefined,
      repoQuery: 'label:bug',
    });

    expect(
      normalizeGitHubRepoIssuePrLaunchQuery({
        kind: 'pulls',
        rawQuery: 'is:pr repo:octo/widgets is:closed sort:comments-desc author:alice',
      })
    ).toEqual({
      repoState: 'closed',
      repoSort: 'comments-desc',
      repoQuery: 'author:alice',
    });

    expect(
      normalizeGitHubRepoIssuePrLaunchQuery({
        kind: 'pulls',
        rawQuery: 'is:pr is:merged sort:interactions-desc',
      })
    ).toEqual({
      repoState: 'merged',
      repoSort: undefined,
      repoQuery: 'sort:interactions-desc',
    });

    expect(
      normalizeGitHubRepoIssuePrLaunchQuery({
        kind: 'issues',
        rawQuery: 'memory leak',
      })
    ).toEqual({
      repoState: 'all',
      repoSort: undefined,
      repoQuery: 'memory leak',
    });

    expect(
      normalizeGitHubRepoIssuePrLaunchQuery({
        kind: 'issues',
        rawState: 'open',
        rawQuery: 'label:bug',
      })
    ).toEqual({
      repoState: undefined,
      repoSort: undefined,
      repoQuery: 'label:bug',
    });

    expect(
      normalizeGitHubRepoIssuePrLaunchQuery({
        kind: 'issues',
        rawQuery: 'is:open AND label:bug',
      })
    ).toEqual({
      repoState: undefined,
      repoSort: undefined,
      repoQuery: 'is:open AND label:bug',
    });

    expect(
      normalizeGitHubRepoIssuePrLaunchQuery({
        kind: 'issues',
        rawQuery: '(is:open OR is:closed) label:bug',
      })
    ).toEqual({
      repoState: undefined,
      repoSort: undefined,
      repoQuery: '(is:open OR is:closed) label:bug',
    });
  });
});
