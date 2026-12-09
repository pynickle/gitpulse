import {
  parseGitHubSearchSyntax,
  type GitHubSearchSyntaxDiagnostic,
  type GitHubSearchSyntaxNode,
} from '#shared/utils/github-search-syntax';

export type RepoIssuePrKind = 'issues' | 'pulls';
export type RepoIssuePrState = 'open' | 'closed' | 'merged' | 'all';
export type RepoIssuePrSort =
  | 'updated-desc'
  | 'created-desc'
  | 'created-asc'
  | 'comments-desc'
  | 'reactions-desc';

export const DEFAULT_REPO_ISSUE_PR_SORT: RepoIssuePrSort = 'updated-desc';

export const REPO_ISSUE_PR_SORT_VALUES = [
  'updated-desc',
  'created-desc',
  'created-asc',
  'comments-desc',
  'reactions-desc',
] as const satisfies readonly RepoIssuePrSort[];

const REPO_ISSUE_PR_SORT_SET = new Set<string>(REPO_ISSUE_PR_SORT_VALUES);

const LOCKED_REPO_SCOPE_QUALIFIERS = new Set([
  'repo',
  'repos',
  'repositories',
  'repository',
  'repository_id',
  'org',
  'user',
]);

const LOCKED_TYPE_VALUES = new Set(['issue', 'pr', 'pull-request']);
const STATE_IS_VALUES = new Set(['open', 'closed', 'merged', 'unmerged']);

export type RepoIssuePrSearchSyntaxError = Pick<
  GitHubSearchSyntaxDiagnostic,
  'code' | 'message' | 'start' | 'end'
>;

export interface RepoIssuePrUserQueryInspection {
  hasStateOverride: boolean;
  hasSortOverride: boolean;
  hasArchivedQualifier: boolean;
  syntaxError: RepoIssuePrSearchSyntaxError | null;
}

export interface BuildRepoIssuePrSearchQueryOptions {
  query?: string;
  sort?: RepoIssuePrSort;
  repoArchived?: boolean;
}

export interface NormalizedGitHubRepoIssuePrLaunchQuery {
  repoState: RepoIssuePrState | undefined;
  repoSort: RepoIssuePrSort | undefined;
  repoQuery: string | undefined;
}

const getQualifierName = (node: GitHubSearchSyntaxNode) => node.name?.toLowerCase() ?? '';
const getQualifierValue = (node: GitHubSearchSyntaxNode) => node.value.trim().toLowerCase();

const isLockedScopeQualifier = (node: GitHubSearchSyntaxNode) => {
  if (node.type !== 'qualifier') return false;
  const name = getQualifierName(node);
  if (LOCKED_REPO_SCOPE_QUALIFIERS.has(name)) {
    return true;
  }
  if ((name === 'is' || name === 'type') && LOCKED_TYPE_VALUES.has(getQualifierValue(node))) {
    return true;
  }
  return false;
};

const isStateQualifier = (node: GitHubSearchSyntaxNode) => {
  if (node.type !== 'qualifier') return false;
  const name = getQualifierName(node);
  if (name === 'state') return true;
  if (name === 'is' && STATE_IS_VALUES.has(getQualifierValue(node))) return true;
  return false;
};

const isSortQualifier = (node: GitHubSearchSyntaxNode) => {
  return node.type === 'qualifier' && getQualifierName(node) === 'sort';
};

const isArchivedQualifier = (node: GitHubSearchSyntaxNode) => {
  return node.type === 'qualifier' && getQualifierName(node) === 'archived';
};

const removeTextRanges = (source: string, ranges: Array<{ start: number; end: number }>) => {
  if (ranges.length === 0) {
    return source.trim();
  }

  const sorted = [...ranges].sort((left, right) => left.start - right.start);
  let cursor = 0;
  let result = '';

  for (const range of sorted) {
    if (range.start < cursor) continue;
    result += source.slice(cursor, range.start);
    cursor = range.end;
  }

  result += source.slice(cursor);
  return result.trim().replace(/\s{2,}/g, ' ');
};

const collectMatchingNodes = (
  nodes: GitHubSearchSyntaxNode[],
  predicate: (node: GitHubSearchSyntaxNode) => boolean,
  out: GitHubSearchSyntaxNode[] = []
) => {
  const removedIndices = new Set<number>();

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    if (node.type === 'group') {
      const children = node.children ?? [];
      const childMatches: GitHubSearchSyntaxNode[] = [];
      collectMatchingNodes(children, predicate, childMatches);
      const hasOnlyMatchingAndOperators =
        childMatches.length > 0 &&
        children.every((child) => child.type === 'operator' || predicate(child));
      if (hasOnlyMatchingAndOperators) {
        out.push(node);
        removedIndices.add(i);
      } else {
        out.push(...childMatches);
      }
      continue;
    }

    if (predicate(node)) {
      out.push(node);
      removedIndices.add(i);
    }
  }

  // Drop boolean operators left dangling by removed sibling nodes.
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    if (node.type !== 'operator' || removedIndices.has(i)) continue;
    if (node.value === 'NOT') {
      if (removedIndices.has(i + 1)) {
        out.push(node);
        removedIndices.add(i);
      }
      continue;
    }

    const leftRemoved = i === 0 || removedIndices.has(i - 1);
    const rightRemoved = i === nodes.length - 1 || removedIndices.has(i + 1);
    if (leftRemoved || rightRemoved) {
      out.push(node);
      removedIndices.add(i);
    }
  }

  return out;
};

/** Parse user query using the same `/api/search/issues` syntax contract (no operators). */
const parseUserQueryAst = (source: string) => {
  return parseGitHubSearchSyntax(source, { allowOperators: false });
};

const stripMatchingQualifiers = (
  userQuery: string,
  predicate: (node: GitHubSearchSyntaxNode) => boolean
): string => {
  const trimmed = userQuery.trim();
  if (!trimmed) return '';
  const ast = parseUserQueryAst(trimmed);
  const ranges = collectMatchingNodes(ast.nodes, predicate).map((node) => ({
    start: node.start,
    end: node.end,
  }));
  return removeTextRanges(trimmed, ranges);
};

/** Normalize state for the active list kind (issues cannot be merged). */
export const normalizeRepoIssuePrState = (
  kind: RepoIssuePrKind,
  state: RepoIssuePrState
): RepoIssuePrState => {
  if (kind === 'issues' && state === 'merged') {
    return 'open';
  }
  return state;
};

/** Normalize sort preset; invalid or missing values fall back to default. */
export const normalizeRepoIssuePrSort = (value: unknown): RepoIssuePrSort => {
  if (typeof value === 'string' && REPO_ISSUE_PR_SORT_SET.has(value)) {
    return value as RepoIssuePrSort;
  }
  return DEFAULT_REPO_ISSUE_PR_SORT;
};

/** Inspect a user's GitHub search query for overrides and `/api/search/issues` syntax errors. */
export const inspectRepoIssuePrUserQuery = (userQuery: string): RepoIssuePrUserQueryInspection => {
  const trimmed = userQuery.trim();
  if (!trimmed) {
    return {
      hasStateOverride: false,
      hasSortOverride: false,
      hasArchivedQualifier: false,
      syntaxError: null,
    };
  }

  const ast = parseUserQueryAst(trimmed);
  const firstError = ast.diagnostics[0];

  return {
    hasStateOverride: ast.qualifiers.some(isStateQualifier),
    hasSortOverride: ast.qualifiers.some(isSortQualifier),
    hasArchivedQualifier: ast.qualifiers.some(isArchivedQualifier),
    syntaxError: firstError
      ? {
          code: firstError.code,
          message: firstError.message,
          start: firstError.start,
          end: firstError.end,
        }
      : null,
  };
};

/** Remove state qualifiers from a user query when the reader clicks a state tab. */
export const stripRepoIssuePrStateQualifiers = (userQuery: string): string => {
  return stripMatchingQualifiers(userQuery, isStateQualifier);
};

/** Remove sort qualifiers from a user query when the reader picks a sort preset. */
export const stripRepoIssuePrSortQualifiers = (userQuery: string): string => {
  return stripMatchingQualifiers(userQuery, isSortQualifier);
};

const stripLockedScopeQualifiers = (userQuery: string): string => {
  return stripMatchingQualifiers(userQuery, isLockedScopeQualifier);
};

export const buildRepoIssuePrSearchQuery = (
  owner: string,
  repo: string,
  kind: RepoIssuePrKind,
  state: RepoIssuePrState = 'open',
  options: BuildRepoIssuePrSearchQueryOptions = {}
) => {
  const typeQualifier = kind === 'pulls' ? 'is:pr' : 'is:issue';
  const normalizedState = normalizeRepoIssuePrState(kind, state);
  const normalizedSort = normalizeRepoIssuePrSort(options.sort);
  const sanitizedUserQuery = stripLockedScopeQualifiers(options.query ?? '');
  const inspection = inspectRepoIssuePrUserQuery(sanitizedUserQuery);

  const parts = [typeQualifier];

  if (!options.repoArchived && !inspection.hasArchivedQualifier) {
    parts.push('archived:false');
  }

  parts.push(`repo:${owner}/${repo}`);

  if (!inspection.hasStateOverride) {
    if (normalizedState === 'open') {
      parts.push('state:open');
    } else if (normalizedState === 'closed') {
      parts.push('state:closed');
      if (kind === 'pulls') {
        parts.push('-is:merged');
      }
    } else if (normalizedState === 'merged') {
      parts.push('is:merged');
    }
  }

  if (sanitizedUserQuery) {
    parts.push(sanitizedUserQuery);
  }

  if (!inspection.hasSortOverride) {
    parts.push(`sort:${normalizedSort}`);
  }

  return parts.join(' ');
};

const parseRawStateParam = (
  kind: RepoIssuePrKind,
  rawState: string | null | undefined
): RepoIssuePrState | undefined => {
  if (rawState === 'closed' || rawState === 'all' || (kind === 'pulls' && rawState === 'merged')) {
    return rawState;
  }
  return undefined;
};

const isAdjacentToBooleanOperator = (nodes: GitHubSearchSyntaxNode[], index: number) => {
  const prev = nodes[index - 1];
  const next = nodes[index + 1];
  return prev?.type === 'operator' || next?.type === 'operator';
};

const resolveSimpleLaunchState = (
  kind: RepoIssuePrKind,
  stateNodes: GitHubSearchSyntaxNode[]
): RepoIssuePrState | null => {
  if (stateNodes.length === 0) return null;

  if (stateNodes.length === 1) {
    const node = stateNodes[0]!;
    if (node.negated) return null;
    const value = getQualifierValue(node);
    if (value === 'open') return 'open';
    if (value === 'closed') return 'closed';
    if (kind === 'pulls' && value === 'merged') return 'merged';
    return null;
  }

  if (kind === 'pulls' && stateNodes.length === 2) {
    const hasClosed = stateNodes.some(
      (node) => !node.negated && getQualifierValue(node) === 'closed'
    );
    const hasNegatedMerged = stateNodes.some(
      (node) =>
        node.negated && getQualifierName(node) === 'is' && getQualifierValue(node) === 'merged'
    );
    if (hasClosed && hasNegatedMerged) {
      return 'closed';
    }
  }

  return null;
};

/**
 * Normalize a GitHub repo Issues/PRs URL's `?q=` and `?state=` parameters into
 * GitPulse's `repoState`, `repoSort`, and clean additive `repoQuery`.
 */
export const normalizeGitHubRepoIssuePrLaunchQuery = (options: {
  kind: RepoIssuePrKind;
  rawQuery?: string | null;
  rawState?: string | null;
}): NormalizedGitHubRepoIssuePrLaunchQuery => {
  const fallbackState = parseRawStateParam(options.kind, options.rawState);
  const hasExplicitRawState = options.rawState === 'open' || fallbackState !== undefined;
  const trimmedRawQuery = options.rawQuery?.trim() ?? '';

  if (!trimmedRawQuery) {
    return {
      repoState: fallbackState,
      repoSort: undefined,
      repoQuery: undefined,
    };
  }

  const ast = parseUserQueryAst(trimmedRawQuery);
  const rangesToStrip: Array<{ start: number; end: number }> = [];

  for (const node of collectMatchingNodes(ast.nodes, isLockedScopeQualifier)) {
    rangesToStrip.push({ start: node.start, end: node.end });
  }

  const allStateQualifiers = ast.qualifiers.filter(isStateQualifier);
  const topLevelStateIndices = ast.nodes
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => isStateQualifier(node));

  let repoState: RepoIssuePrState | undefined = fallbackState;

  if (allStateQualifiers.length === 0) {
    if (!hasExplicitRawState) {
      repoState = 'all';
    }
  } else {
    const allTopLevelAndSimple =
      topLevelStateIndices.length === allStateQualifiers.length &&
      topLevelStateIndices.every(({ index }) => !isAdjacentToBooleanOperator(ast.nodes, index));

    if (allTopLevelAndSimple) {
      const stateNodes = topLevelStateIndices.map(({ node }) => node);
      const resolved = resolveSimpleLaunchState(options.kind, stateNodes);
      if (resolved) {
        repoState = resolved === 'open' ? undefined : resolved;
        for (const node of stateNodes) {
          rangesToStrip.push({ start: node.start, end: node.end });
        }
      } else {
        repoState = undefined;
      }
    } else {
      repoState = undefined;
    }
  }

  const allSortQualifiers = ast.qualifiers.filter(isSortQualifier);
  const topLevelSortIndices = ast.nodes
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => isSortQualifier(node));

  let repoSort: RepoIssuePrSort | undefined;

  if (
    allSortQualifiers.length === 1 &&
    topLevelSortIndices.length === 1 &&
    !isAdjacentToBooleanOperator(ast.nodes, topLevelSortIndices[0]!.index)
  ) {
    const sortNode = topLevelSortIndices[0]!.node;
    const rawSortValue = getQualifierValue(sortNode);
    if (!sortNode.negated && REPO_ISSUE_PR_SORT_SET.has(rawSortValue)) {
      const preset = rawSortValue as RepoIssuePrSort;
      repoSort = preset === DEFAULT_REPO_ISSUE_PR_SORT ? undefined : preset;
      rangesToStrip.push({ start: sortNode.start, end: sortNode.end });
    }
  }

  const cleanedQuery = removeTextRanges(trimmedRawQuery, rangesToStrip);

  return {
    repoState,
    repoSort,
    repoQuery: cleanedQuery || undefined,
  };
};
