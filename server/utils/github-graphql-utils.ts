import type { Octokit } from '@octokit/core';

export interface GraphQLConnection<T> {
  nodes?: Array<T | null> | null;
  pageInfo?: {
    hasNextPage?: boolean | null;
    endCursor?: string | null;
  } | null;
}

/** Fetches every page of a GitHub GraphQL connection in stable node order. */
export async function fetchGraphQLConnectionNodes<T, Response>(
  octokit: Octokit,
  query: string,
  variables: Record<string, unknown>,
  getConnection: (response: Response) => GraphQLConnection<T> | null | undefined,
  startCursor?: string | null
): Promise<Array<T | null>> {
  const nodes: Array<T | null> = [];
  let cursor = startCursor ?? null;

  while (true) {
    const response = await octokit.graphql<Response>(query, { ...variables, cursor });
    const connection = getConnection(response);
    nodes.push(...(connection?.nodes ?? []));

    if (!connection?.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) {
      return nodes;
    }

    cursor = connection.pageInfo.endCursor;
  }
}

/**
 * GitHub answers a GraphQL request that partially succeeded with an error whose
 * `data` still carries the fields that did resolve. Batched aliased queries rely
 * on that salvage so one failed target never blanks the rest of the page.
 */
export function getPartialGraphQLData<T>(error: unknown): T | null {
  if (
    error &&
    typeof error === 'object' &&
    'data' in error &&
    error.data &&
    typeof error.data === 'object'
  ) {
    return error.data as T;
  }

  return null;
}
