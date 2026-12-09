import type { LocationQueryRaw } from 'vue-router';

import { getQueryParamValue } from './getQueryParamValue';

/** Panels inside repository detail (URL `section=`). */
export type RepoDetailSection = 'commits' | 'issues' | 'pulls';

/** Issue/PR list filter state inside repository detail (URL `repoState=`). */
export type RepoDetailListState = 'open' | 'closed' | 'merged' | 'all';

/** Issue/PR list sort preset inside repository detail (URL `repoSort=`). */
export type RepoDetailListSort =
  | 'updated-desc'
  | 'created-desc'
  | 'created-asc'
  | 'comments-desc'
  | 'reactions-desc';

const REPO_DETAIL_SECTIONS = new Set<string>(['commits', 'issues', 'pulls']);
const REPO_DETAIL_LIST_STATES = new Set<string>(['open', 'closed', 'merged', 'all']);
const REPO_DETAIL_LIST_SORTS = new Set<string>([
  'updated-desc',
  'created-desc',
  'created-asc',
  'comments-desc',
  'reactions-desc',
]);

/** Parse `section` for repository detail; default Files panel yields `undefined`. */
export function parseRepoDetailSection(value: unknown): RepoDetailSection | undefined {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || raw === 'files' || !REPO_DETAIL_SECTIONS.has(raw)) {
    return undefined;
  }
  return raw as RepoDetailSection;
}

/** Parse `repoPage`; page 1 / missing / invalid yield `undefined`. */
export function parseRepoDetailPage(value: unknown): number | undefined {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || !/^\d+$/.test(raw)) {
    return undefined;
  }
  const page = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(page) || page < 2) {
    return undefined;
  }
  return page;
}

/** Parse `repoState`; `open` / missing / invalid yield `undefined`. */
export function parseRepoDetailListState(value: unknown): RepoDetailListState | undefined {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || raw === 'open' || !REPO_DETAIL_LIST_STATES.has(raw)) {
    return undefined;
  }
  return raw as RepoDetailListState;
}

/** Parse `repoSort`; `updated-desc` / missing / invalid yield `undefined`. */
export function parseRepoDetailListSort(value: unknown): RepoDetailListSort | undefined {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || raw === 'updated-desc' || !REPO_DETAIL_LIST_SORTS.has(raw)) {
    return undefined;
  }
  return raw as RepoDetailListSort;
}

/** Parse `repoQuery`; blank / missing values yield `undefined`. */
export function parseRepoDetailListQuery(value: unknown): string | undefined {
  const raw = getQueryParamValue(value)?.trim();
  return raw || undefined;
}

/** Serialize repository panel location into dashboard query keys. */
export function buildRepoDetailPanelQuery(options: {
  section?: RepoDetailSection;
  repoPage?: number;
  repoState?: RepoDetailListState;
  repoSort?: RepoDetailListSort;
  repoQuery?: string;
}): LocationQueryRaw {
  const section = options.section;
  const isListSection = section === 'issues' || section === 'pulls';
  const repoPage =
    typeof options.repoPage === 'number' &&
    Number.isSafeInteger(options.repoPage) &&
    options.repoPage >= 2
      ? String(options.repoPage)
      : undefined;
  const repoState = isListSection
    ? options.repoState && options.repoState !== 'open'
      ? options.repoState
      : undefined
    : undefined;
  const repoSort = isListSection
    ? options.repoSort && options.repoSort !== 'updated-desc'
      ? options.repoSort
      : undefined
    : undefined;
  const trimmedQuery = options.repoQuery?.trim();
  const repoQuery = isListSection && trimmedQuery ? trimmedQuery : undefined;

  return {
    section: section || undefined,
    repoPage,
    repoState,
    repoSort,
    repoQuery,
  };
}
