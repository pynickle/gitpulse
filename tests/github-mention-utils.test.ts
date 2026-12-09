import { afterEach, describe, expect, mock, test } from 'bun:test';

import { fetchRepositoryMentionSuggestions } from '../server/utils/github-mention-utils';

const collaborators = [
  {
    login: 'octocat',
    name: 'The Octocat',
    avatar_url: 'https://avatars.githubusercontent.com/u/583231',
    html_url: 'https://github.com/octocat',
  },
  {
    login: 'hubot',
    name: null,
    avatar_url: null,
    html_url: 'https://github.com/hubot',
  },
];

const octokitRequest = mock(async () => ({
  data: collaborators,
  headers: {},
}));

describe('fetchRepositoryMentionSuggestions', () => {
  afterEach(() => {
    octokitRequest.mockClear();
  });

  test('reuses repository collaborators for repeated queries in the same token scope', async () => {
    const octokit = { request: octokitRequest } as any;

    await fetchRepositoryMentionSuggestions(octokit, 'OWNER', 'Repo', {
      accessTokenCacheKey: 'token-a',
      query: 'octo',
    });
    await fetchRepositoryMentionSuggestions(octokit, 'owner', 'repo', {
      accessTokenCacheKey: 'token-a',
      query: 'hub',
    });

    expect(octokitRequest).toHaveBeenCalledTimes(1);
  });

  test('keeps collaborator caches isolated by access token', async () => {
    const octokit = { request: octokitRequest } as any;

    await fetchRepositoryMentionSuggestions(octokit, 'owner', 'repo-two', {
      accessTokenCacheKey: 'token-c',
      query: '',
    });
    await fetchRepositoryMentionSuggestions(octokit, 'owner', 'repo-two', {
      accessTokenCacheKey: 'token-d',
      query: '',
    });

    expect(octokitRequest).toHaveBeenCalledTimes(2);
  });
});
