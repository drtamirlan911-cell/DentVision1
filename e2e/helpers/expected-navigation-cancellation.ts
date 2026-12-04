/**
 * A SPA route transition may cancel the optional AI history read after the
 * next workspace/page is already active. Only that exact GET and cancellation
 * signature is non-fatal; all other request failures remain test failures.
 */
export function isExpectedOptionalReadNavigationCancellation(
  method: string,
  requestUrl: string,
  errorText: string | null | undefined,
  apiBaseUrl: string,
): boolean {
  if (method.toUpperCase() !== 'GET') return false
  if (!errorText || !/ERR_ABORTED|Load request cancelled/i.test(errorText)) return false

  try {
    const request = new URL(requestUrl)
    const apiBase = new URL(apiBaseUrl)
    return request.origin === apiBase.origin && request.pathname === '/api/ai/history'
  } catch {
    return false
  }
}
