import type { Octokit } from '@octokit/core';

export interface PaginationMeta {
  page: number;
  perPage: number;
  hasPrev: boolean;
  hasNext: boolean;
  totalCount: number | null;
  totalPages: number | null;
}

interface PaginateCollectionOptions {
  page: number;
  perPage: number;
  maxAccessibleItems?: number;
}

type PaginationLinkRel = 'first' | 'prev' | 'next' | 'last';

const positiveIntegerPattern = /^\d+$/;

export function parsePaginationNumber(value: unknown, fallback: number, max?: number) {
  const rawValue = Array.isArray(value) ? value[0] : value;

  if (typeof rawValue !== 'string' || !positiveIntegerPattern.test(rawValue)) {
    return fallback;
  }

  const parsedValue = Number.parseInt(rawValue, 10);

  if (!Number.isSafeInteger(parsedValue) || parsedValue < 1) {
    return fallback;
  }

  return max ? Math.min(parsedValue, max) : parsedValue;
}

function getResponseLinkHeader(response: {
  headers?: Record<string, string | number | undefined>;
}) {
  const headers = response.headers;
  const linkHeader = headers?.link ?? headers?.Link;

  return typeof linkHeader === 'string' ? linkHeader : '';
}

function getResponseHasNextPage(response: {
  headers?: Record<string, string | number | undefined>;
}) {
  return Boolean(parseLinkHeader(getResponseLinkHeader(response)).next);
}

export async function fetchPaginatedArray<T>(
  octokit: Octokit,
  route: string,
  params: Record<string, unknown>,
  perPage = 100
): Promise<T[]> {
  const results: T[] = [];
  let page = 1;

  while (true) {
    const response = await octokit.request(route, {
      ...params,
      per_page: perPage,
      page,
    });

    const pageItems = Array.isArray(response.data) ? (response.data as T[]) : [];
    results.push(...pageItems);

    if (!getResponseHasNextPage(response)) {
      return results;
    }

    page += 1;
  }
}

export async function fetchTimelinePage<T>(
  octokit: Octokit,
  route: string,
  params: Record<string, unknown>,
  page: number,
  perPage = 100
): Promise<{ items: T[]; hasNextPage: boolean }> {
  const response = await octokit.request(route, {
    ...params,
    per_page: perPage,
    page,
  });

  const items = Array.isArray(response.data) ? (response.data as T[]) : [];
  const hasNextPage = getResponseHasNextPage(response);

  return { items, hasNextPage };
}

export function parseLinkHeader(linkHeader: string | undefined) {
  const links: Partial<Record<PaginationLinkRel, string>> = {};

  if (!linkHeader) {
    return links;
  }

  for (const part of linkHeader.split(',')) {
    const [rawUrl, rawRel] = part.split(';').map((segment) => segment.trim());
    const urlMatch = rawUrl?.match(/^<(.+)>$/);
    const relMatch = rawRel?.match(/^rel="(first|prev|next|last)"$/);

    if (!urlMatch || !relMatch) {
      continue;
    }

    links[relMatch[1] as PaginationLinkRel] = urlMatch[1];
  }

  return links;
}

function getPageFromLink(link: string | undefined) {
  if (!link) {
    return null;
  }

  try {
    const url = new URL(link);
    return parsePaginationNumber(url.searchParams.get('page'), 0) || null;
  } catch {
    return null;
  }
}

export function buildLinkedPaginationMeta(options: {
  page: number;
  perPage: number;
  linkHeader?: string;
  totalCount?: number | null;
}) {
  const { page, perPage, linkHeader, totalCount = null } = options;
  const links = parseLinkHeader(linkHeader);
  let normalizedPage = page;
  const hasPrev = Boolean(links.prev);
  const hasNext = Boolean(links.next);
  let totalPages = totalCount === null ? null : Math.max(1, Math.ceil(totalCount / perPage));

  if (totalPages === null) {
    const lastPage = getPageFromLink(links.last);

    if (lastPage) {
      totalPages = lastPage;
      normalizedPage = Math.min(page, lastPage);
    } else if (!hasNext) {
      totalPages = page;
    }
  } else {
    normalizedPage = Math.min(page, totalPages);
  }

  return {
    page: normalizedPage,
    perPage,
    hasPrev: normalizedPage > 1 && hasPrev,
    hasNext,
    totalCount,
    totalPages,
  } satisfies PaginationMeta;
}

export function paginateCollection<T>(items: T[], options: PaginateCollectionOptions) {
  const { page, perPage, maxAccessibleItems } = options;
  const effectiveItems = maxAccessibleItems ? items.slice(0, maxAccessibleItems) : items;
  const totalCount = effectiveItems.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / perPage));
  const normalizedPage = Math.min(page, totalPages);
  const startIndex = (normalizedPage - 1) * perPage;

  return {
    items: effectiveItems.slice(startIndex, startIndex + perPage),
    pagination: {
      page: normalizedPage,
      perPage,
      hasPrev: normalizedPage > 1,
      hasNext: normalizedPage < totalPages,
      totalCount,
      totalPages,
    } satisfies PaginationMeta,
  };
}
