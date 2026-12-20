/**
 * Optional AI workspace reads hydrate transcript history and decorate the shell.
 * They are deliberately excluded from route-idle waits, but response and
 * non-abort network failures remain visible to the role-design gate.
 */
const OPTIONAL_AI_READ_PATHS = new Set([
  '/api/ai/history',
  '/api/ai/proactive',
]);

export function isNonBlockingOptionalAiRead(
  method: string,
  requestUrl: string,
  apiBaseUrl: string,
): boolean {
  if (method.toUpperCase() !== 'GET') return false;

  try {
    const request = new URL(requestUrl);
    const apiBase = new URL(apiBaseUrl);
    return request.origin === apiBase.origin && OPTIONAL_AI_READ_PATHS.has(request.pathname);
  } catch {
    return false;
  }
}

/**
 * The client may abort these bounded optional reads on workspace changes,
 * component cleanup or their own timeouts. Only the exact GET endpoints and
 * known browser abort signatures are non-fatal; all other failures remain hard.
 */
export function isExpectedOptionalReadNavigationCancellation(
  method: string,
  requestUrl: string,
  errorText: string | null | undefined,
  apiBaseUrl: string,
): boolean {
  if (!isNonBlockingOptionalAiRead(method, requestUrl, apiBaseUrl)) return false;
  return Boolean(errorText && /ERR_ABORTED|Load request cancelled|AbortError|Request was aborted/i.test(errorText));
}
