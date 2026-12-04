const PERSONAL_ACADEMY_TABS = new Set(['certs', 'portfolio', 'homework']);

/**
 * Personal learner workspaces must never render for a guest, even briefly
 * while an authentication transition is resetting the selected tab/state.
 */
export function canViewPersonalAcademyTab(isAuthenticated: boolean, tab: string): boolean {
  return isAuthenticated && PERSONAL_ACADEMY_TABS.has(tab);
}
