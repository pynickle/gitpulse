import type { MilestoneState } from '../types/milestones';

const CALENDAR_DATE_PREFIX_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;

/**
 * Extracts a validated `YYYY-MM-DD` calendar date from a GitHub milestone `due_on`
 * string or `<input type="date">` value without shifting across local timezones.
 */
export function extractMilestoneCalendarDate(value: string | null | undefined): string | null {
  if (!value) return null;

  const trimmed = value.trim();
  const match = trimmed.match(CALENDAR_DATE_PREFIX_PATTERN);
  if (!match) return null;

  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);
  const utc = new Date(Date.UTC(year, month - 1, day));

  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() + 1 !== month ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Serializes a milestone calendar date into an ISO 8601 UTC date string expected
 * by GitHub's milestones REST API (`YYYY-MM-DDT00:00:00Z`).
 */
export function serializeMilestoneDueOn(value: string | null | undefined): string | null {
  const calendarDate = extractMilestoneCalendarDate(value);
  return calendarDate ? `${calendarDate}T00:00:00Z` : null;
}

function formatLocalCalendarDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Open milestones whose calendar due date is strictly before today's local date are overdue. */
export function isMilestoneOverdue(
  dueOn: string | null | undefined,
  state: MilestoneState,
  now: Date = new Date()
): boolean {
  if (state !== 'open') return false;

  const dueDate = extractMilestoneCalendarDate(dueOn);
  if (!dueDate) return false;

  return dueDate < formatLocalCalendarDate(now);
}

export function getMilestoneCompletionPercent(openIssues: number, closedIssues: number): number {
  const open = Math.max(0, Number.isFinite(openIssues) ? Math.trunc(openIssues) : 0);
  const closed = Math.max(0, Number.isFinite(closedIssues) ? Math.trunc(closedIssues) : 0);
  const total = open + closed;
  if (total === 0) return 0;

  return Math.round((closed / total) * 100);
}

/** Formats a milestone's calendar due date in UTC so local timezones never shift the day. */
export function formatMilestoneDueDate(
  dueOn: string | null | undefined,
  locale: string = 'en'
): string | null {
  const calendarDate = extractMilestoneCalendarDate(dueOn);
  if (!calendarDate) return null;

  const [yearStr, monthStr, dayStr] = calendarDate.split('-');
  const utcDate = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr)));

  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }).format(utcDate);
  } catch {
    return calendarDate;
  }
}
