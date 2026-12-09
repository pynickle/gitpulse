import { afterAll, describe, expect, test } from 'bun:test';

import {
  buildGitHubSearchRequestParams,
  getGitHubSearchEndpointFromEvent,
} from '../server/utils/github-search-route-utils';
import { patchGlobals } from './helpers/globals';

type CreateErrorInput = {
  statusCode: number;
  statusMessage: string;
};

type MockEvent = {
  endpoint?: string;
  query?: Record<string, unknown>;
};

const restoreGlobals = patchGlobals({
  createError: (input: CreateErrorInput) => Object.assign(new Error(input.statusMessage), input),
  getRouterParam: (event: MockEvent, name: string) =>
    name === 'endpoint' ? event.endpoint : undefined,
  getQuery: (event: MockEvent) => event.query ?? {},
});

afterAll(() => {
  restoreGlobals();
});

describe('GitHub search route utils', () => {
  test('rejects unknown dynamic search endpoints instead of falling back to issues', () => {
    expect(() => getGitHubSearchEndpointFromEvent({ endpoint: 'not-real' })).toThrow(
      'Unknown GitHub search endpoint'
    );
  });

  test('extracts labels repository_id from search syntax before forwarding q', () => {
    expect(
      buildGitHubSearchRequestParams(
        {
          endpoint: 'labels',
          query: {
            q: 'repository_id:12345 bug',
            page: '2',
            per_page: '50',
          },
        },
        'labels'
      )
    ).toEqual({
      endpoint: 'labels',
      q: 'bug',
      page: 2,
      per_page: 50,
      repository_id: 12345,
    });
  });

  test('rejects search operators for non-code endpoints', () => {
    expect(() =>
      buildGitHubSearchRequestParams(
        {
          endpoint: 'issues',
          query: { q: 'bug OR regression' },
        },
        'issues'
      )
    ).toThrow('GitHub search operators are not supported yet');
  });

  test('allows search operators for the code endpoint', () => {
    expect(
      buildGitHubSearchRequestParams(
        {
          endpoint: 'code',
          query: { q: 'bug OR regression' },
        },
        'code'
      )
    ).toEqual({
      endpoint: 'code',
      q: 'bug OR regression',
      page: 1,
      per_page: 20,
    });
  });
});
