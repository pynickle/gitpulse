import { getQueryParamValue } from './getQueryParamValue';
import { parsePositiveInteger } from './githubPathParsing';

/** Non-default state filter serialized in `/dashboard/milestones` URLs (`open` is omitted). */
export type MilestoneRouteState = 'closed' | 'all';

const MILESTONE_ROUTE_STATES = new Set<string>(['closed', 'all']);

/** Parse `state` for milestones list/detail; `open` / missing / invalid yield `undefined`. */
export function parseMilestoneRouteState(value: unknown): MilestoneRouteState | undefined {
  const raw = getQueryParamValue(value)?.trim();
  if (!raw || raw === 'open' || !MILESTONE_ROUTE_STATES.has(raw)) {
    return undefined;
  }
  return raw as MilestoneRouteState;
}

/** Parse a milestone number strictly as a positive safe integer; returns `null` otherwise. */
export function parsePositiveMilestoneNumber(value: unknown): number | null {
  return parsePositiveInteger(getQueryParamValue(value)?.trim());
}
