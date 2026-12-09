export interface TimelineWarning {
  code: string;
  scope: string;
  message: string;
}

export interface TimelineCapabilities {
  source: 'rest';
  supportsHistoricalReviewRequests: boolean;
  supportsReviewThreads: 'full' | 'partial' | 'none';
  supportsReferenceSubjects: 'full' | 'partial' | 'minimal';
}

export interface TimelineErrorDescriptor {
  code: string;
  scope: string;
  retryable: boolean;
}

export interface TimelinePayload<T> {
  timeline: T[];
  warnings: TimelineWarning[];
  errors: TimelineErrorDescriptor[];
  capabilities: TimelineCapabilities;
}

const ISSUE_UNSUPPORTED_EVENT_CLASSES = [
  'project_v2_field_history',
  'sub_issue_relationships',
  'blocking_relationships',
  'duplicate_relationships',
  'discussion_conversion_details',
  'comment_deletion_audit',
] as const;

const PR_UNSUPPORTED_EVENT_CLASSES = [
  'historical_review_requests',
  'review_thread_resolution_history',
  'auto_merge_history',
  'merge_queue_history',
  'blocking_relationships',
  'duplicate_relationships',
  'parent_sub_issue_relationships',
  'project_v2_field_history',
] as const;

export function buildIssueTimelineCapabilities(): TimelineCapabilities {
  return {
    source: 'rest',
    supportsHistoricalReviewRequests: false,
    supportsReviewThreads: 'none',
    supportsReferenceSubjects: 'partial',
  };
}

export function buildPRTimelineCapabilities(): TimelineCapabilities {
  return {
    source: 'rest',
    supportsHistoricalReviewRequests: false,
    supportsReviewThreads: 'partial',
    supportsReferenceSubjects: 'partial',
  };
}

export function createUnsupportedWarnings(scope: 'issue' | 'pull'): TimelineWarning[] {
  const eventClasses =
    scope === 'issue' ? ISSUE_UNSUPPORTED_EVENT_CLASSES : PR_UNSUPPORTED_EVENT_CLASSES;

  return eventClasses.map((eventClass) => ({
    code: 'unsupported_event_class',
    scope,
    message: `${eventClass} is not fully available from GitHub REST timeline APIs and will be degraded.`,
  }));
}

export function createSubrequestWarning(scope: string, error: unknown): TimelineWarning {
  return {
    code: getTimelineErrorCode(error),
    scope,
    message: getTimelineErrorMessage(error, scope),
  };
}

export function createSubrequestError(scope: string, error: unknown): TimelineErrorDescriptor {
  return {
    code: getTimelineErrorCode(error),
    scope,
    retryable: isRetryableGitHubError(error),
  };
}

export function throwTimelineFatalError(error: unknown, fallbackMessage: string): never {
  const statusCode = getTimelineStatusCode(error);

  throw createError({
    statusCode,
    statusMessage: getTimelineErrorMessage(error, fallbackMessage),
  });
}

function getTimelineStatusCode(error: unknown) {
  const status = Number((error as { status?: number })?.status);
  if (status === 401) return 401;
  if (status === 403) return 403;
  if (status === 404) return 404;
  return 500;
}

function getTimelineErrorCode(error: unknown) {
  const statusCode = getTimelineStatusCode(error);

  switch (statusCode) {
    case 401:
      return 'auth_required';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found_or_invisible';
    default:
      return 'upstream_failure';
  }
}

function getTimelineErrorMessage(error: unknown, fallbackMessage: string) {
  const message = (error as { message?: string })?.message;
  return message || fallbackMessage;
}

function isRetryableGitHubError(error: unknown) {
  const statusCode = getTimelineStatusCode(error);
  return statusCode >= 500;
}
