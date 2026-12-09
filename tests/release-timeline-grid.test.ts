import { describe, expect, test } from 'bun:test';

import { buildReleaseTimelineGridRows } from '../app/utils/buildReleaseTimelineGridRows';
import {
  resolveReleaseTimelineBackToTopDurationMs,
  resolveReleaseTimelineBackToTopFrame,
} from '../app/utils/resolveReleaseTimelineBackToTopFrame';
import {
  resolveReleaseTimelineColumnCount,
  RELEASE_TIMELINE_PHONE_MEDIA,
  RELEASE_TIMELINE_TABLET_MEDIA,
  resolveReleaseTimelineColumnCountFromMedia,
} from '../app/utils/resolveReleaseTimelineColumnCount';
import { resolveReleaseTimelineVisibleRange } from '../app/utils/resolveReleaseTimelineVisibleRange';
import { shouldShowReleaseTimelineBackToTop } from '../app/utils/shouldShowReleaseTimelineBackToTop';
import type { ReleaseTimelineGroup, TimelineRelease } from '../shared/types/release-follows';

const release = (id: number, overrides: Partial<TimelineRelease> = {}): TimelineRelease => ({
  repository: { id: 'R_widgets', owner: 'octo', name: 'widgets' },
  id,
  tagName: `v${id}`,
  title: `Release ${id}`,
  publishedAt: '2026-08-22T12:00:00.000Z',
  changelog: 'notes',
  changelogTruncated: false,
  assetCount: 0,
  isPrerelease: false,
  isOldestShown: false,
  htmlUrl: null,
  reactions: [],
  ...overrides,
});

const group = (date: string, ids: number[]): ReleaseTimelineGroup => ({
  date,
  items: ids.map((id) => release(id, { publishedAt: `${date}T12:00:00.000Z` })),
});

describe('resolveReleaseTimelineColumnCount', () => {
  test('uses one column at the phone breakpoint and below', () => {
    expect(resolveReleaseTimelineColumnCount(320)).toBe(1);
    expect(resolveReleaseTimelineColumnCount(700)).toBe(1);
  });

  test('uses two columns between the phone and tablet breakpoints', () => {
    expect(resolveReleaseTimelineColumnCount(701)).toBe(2);
    expect(resolveReleaseTimelineColumnCount(1100)).toBe(2);
  });

  test('uses three columns above the tablet breakpoint', () => {
    expect(resolveReleaseTimelineColumnCount(1101)).toBe(3);
    expect(resolveReleaseTimelineColumnCount(1920)).toBe(3);
  });

  test('uses the same 1 / 2 / 3 mapping as CSS max-width media queries', () => {
    const media = (phone: boolean, tablet: boolean) => ({
      matches: (query: string) => {
        if (query === RELEASE_TIMELINE_PHONE_MEDIA) return phone;
        if (query === RELEASE_TIMELINE_TABLET_MEDIA) return tablet;
        return false;
      },
    });

    expect(resolveReleaseTimelineColumnCountFromMedia(media(true, true))).toBe(1);
    expect(resolveReleaseTimelineColumnCountFromMedia(media(false, true))).toBe(2);
    expect(resolveReleaseTimelineColumnCountFromMedia(media(false, false))).toBe(3);
  });
});

describe('buildReleaseTimelineGridRows', () => {
  test('returns no rows for an empty timeline', () => {
    expect(buildReleaseTimelineGridRows([], 3)).toEqual([]);
  });

  test("places each date divider as its own full-width row ahead of that day's cards", () => {
    const rows = buildReleaseTimelineGridRows(
      [group('2026-08-22', [1, 2]), group('2026-08-21', [3])],
      3
    );

    expect(rows.map((row) => row.type)).toEqual(['date', 'cards', 'date', 'cards']);
    expect(rows[0]).toMatchObject({ type: 'date', date: '2026-08-22' });
    expect(rows[2]).toMatchObject({ type: 'date', date: '2026-08-21' });
  });

  test('packs cards into rows of the current column count and leaves a short final row', () => {
    const rows = buildReleaseTimelineGridRows([group('2026-08-22', [1, 2, 3, 4, 5])], 3);

    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ type: 'date', date: '2026-08-22' });
    expect(rows[1]).toMatchObject({ type: 'cards' });
    expect(rows[2]).toMatchObject({ type: 'cards' });
    if (rows[1]?.type !== 'cards' || rows[2]?.type !== 'cards') {
      throw new Error('expected card rows');
    }
    expect(rows[1].items.map((item) => item.id)).toEqual([1, 2, 3]);
    expect(rows[2].items.map((item) => item.id)).toEqual([4, 5]);
  });

  test('uses one card per row when the timeline is a single column', () => {
    const rows = buildReleaseTimelineGridRows([group('2026-08-22', [1, 2, 3])], 1);

    expect(rows.map((row) => row.type)).toEqual(['date', 'cards', 'cards', 'cards']);
    expect(
      rows.filter((row) => row.type === 'cards').map((row) => row.items.map((item) => item.id))
    ).toEqual([[1], [2], [3]]);
  });

  test('gives every row a unique key', () => {
    const rows = buildReleaseTimelineGridRows(
      [group('2026-08-22', [1, 2, 3, 4]), group('2026-08-21', [5, 6])],
      2
    );
    const keys = rows.map((row) => row.key);

    expect(keys.every((key) => key.length > 0)).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('resolveReleaseTimelineVisibleRange', () => {
  const metrics = Array.from({ length: 10 }, (_, index) => ({
    top: index * 100,
    height: 100,
  }));

  test('returns an empty range when there are no rows', () => {
    expect(
      resolveReleaseTimelineVisibleRange({
        metrics: [],
        viewportTop: 0,
        viewportBottom: 400,
      })
    ).toEqual({ start: 0, end: 0 });
  });

  test('keeps only rows that intersect the viewport', () => {
    expect(
      resolveReleaseTimelineVisibleRange({
        metrics,
        viewportTop: 250,
        viewportBottom: 450,
        overscanPx: 0,
        overscanRows: 0,
        minVisibleRows: 1,
      })
    ).toEqual({ start: 2, end: 5 });
  });

  test('extends the window by overscan so nearby date and card rows stay mounted', () => {
    expect(
      resolveReleaseTimelineVisibleRange({
        metrics,
        viewportTop: 250,
        viewportBottom: 450,
        overscanPx: 0,
        overscanRows: 1,
        minVisibleRows: 1,
      })
    ).toEqual({ start: 1, end: 6 });
  });

  test('returns an empty range when the viewport does not overlap the list', () => {
    expect(
      resolveReleaseTimelineVisibleRange({
        metrics,
        viewportTop: 2000,
        viewportBottom: 2400,
        overscanPx: 0,
        overscanRows: 0,
        minVisibleRows: 1,
      })
    ).toEqual({ start: 0, end: 0 });
  });
});

describe('release timeline back-to-top scrolling', () => {
  test('shows the control only after scrolling one viewport with a known viewport height', () => {
    expect(shouldShowReleaseTimelineBackToTop(0, 800)).toBe(false);
    expect(shouldShowReleaseTimelineBackToTop(799, 800)).toBe(false);
    expect(shouldShowReleaseTimelineBackToTop(800, 800)).toBe(true);
    expect(shouldShowReleaseTimelineBackToTop(400, 0)).toBe(false);
  });

  test('jumps instantly under reduced motion and scales duration monotonically with distance up to a cap', () => {
    expect(resolveReleaseTimelineBackToTopDurationMs(2400, true)).toBe(0);

    const short = resolveReleaseTimelineBackToTopDurationMs(800, false);
    const medium = resolveReleaseTimelineBackToTopDurationMs(2400, false);
    const huge = resolveReleaseTimelineBackToTopDurationMs(40_000, false);
    expect(short).toBeGreaterThan(0);
    expect(medium).toBeGreaterThanOrEqual(short);
    expect(huge).toBeGreaterThanOrEqual(medium);
    expect(huge).toBe(resolveReleaseTimelineBackToTopDurationMs(100_000, false));
  });

  test('eases out toward the top and completes at the duration or immediately when duration is 0', () => {
    expect(
      resolveReleaseTimelineBackToTopFrame({
        startScrollTop: 1600,
        elapsedMs: 0,
        durationMs: 0,
      })
    ).toEqual({ scrollTop: 0, done: true });

    const start = resolveReleaseTimelineBackToTopFrame({
      startScrollTop: 800,
      elapsedMs: 0,
      durationMs: 400,
    });
    const mid = resolveReleaseTimelineBackToTopFrame({
      startScrollTop: 800,
      elapsedMs: 200,
      durationMs: 400,
    });
    const end = resolveReleaseTimelineBackToTopFrame({
      startScrollTop: 800,
      elapsedMs: 400,
      durationMs: 400,
    });

    expect(start).toEqual({ scrollTop: 800, done: false });
    expect(mid.done).toBe(false);
    expect(mid.scrollTop).toBeGreaterThan(0);
    expect(mid.scrollTop).toBeLessThan(400);
    expect(end).toEqual({ scrollTop: 0, done: true });
  });
});
