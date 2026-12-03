/** Decode one path segment, keeping the raw text when percent-encoding is invalid. */
export function decodePathSegment(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Split a path into decoded, non-empty segments. */
export function decodePathSegments(path?: string | null) {
  return (path || '').split('/').filter(Boolean).map(decodePathSegment);
}

/** Parse a decimal segment as a positive safe integer. */
export function parsePositiveInteger(value: string | null | undefined) {
  if (!value || !/^\d+$/.test(value)) {
    return null;
  }

  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}
