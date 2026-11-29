const AUTH_ENTRY_ROUTES = ['/login', '/register', '/forgot-password', '/booking'] as const;

/** The first-run greeting belongs to AI home only; entering a real workspace reveals navigation immediately. */
export function shouldCompleteFirstRunOnNavigation(pathname: string, isAuthenticated: boolean): boolean {
  if (!isAuthenticated) return false;
  const requestedPath = String(pathname || '/').split(/[?#]/, 1)[0] || '/';
  const path = requestedPath.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/ai') return false;
  return !AUTH_ENTRY_ROUTES.some((route) => path === route || path.startsWith(route + '/'));
}
