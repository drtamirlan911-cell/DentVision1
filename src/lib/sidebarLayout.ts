/**
 * First-visit sidebar density. Explicit user preference takes precedence.
 * Tablets default to the compact icon rail to preserve working-canvas width.
 */
export function resolveSidebarCollapsedPreference(
  storedPreference: string | null,
  viewportWidth: number,
): boolean {
  if (storedPreference === '1') return true;
  if (storedPreference === '0') return false;
  return Number.isFinite(viewportWidth) && viewportWidth >= 768 && viewportWidth < 1024;
}
