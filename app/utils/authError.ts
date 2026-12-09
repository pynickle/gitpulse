function readNumericProperty(source: unknown, key: string): number | null {
  if (typeof source !== 'object' || source === null || !(key in source)) {
    return null;
  }

  const value = (source as Record<string, unknown>)[key];
  return typeof value === 'number' ? value : null;
}

export function isRateLimitedError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const direct = readNumericProperty(error, 'statusCode') ?? readNumericProperty(error, 'status');
  if (direct === 429) {
    return true;
  }

  const responseStatus = 'response' in error ? readNumericProperty(error.response, 'status') : null;
  if (responseStatus === 429) {
    return true;
  }

  const dataStatus = 'data' in error ? readNumericProperty(error.data, 'statusCode') : null;
  return dataStatus === 429;
}
