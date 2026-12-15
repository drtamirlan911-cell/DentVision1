export interface EmployerWorkspaceAccess {
  canManageHiring: boolean;
  canPublishVacancies: boolean;
  canSearchCandidates: boolean;
  canInviteCandidates: boolean;
}

/**
 * Organization verification and a member's capabilities are separate gates.
 * Viewing resumes requires jobs.read; hiring mutations require jobs.write.
 */
export function resolveEmployerWorkspaceAccess(
  hasJobsRead: boolean,
  hasJobsWrite: boolean,
  organizationCanPublish: boolean,
): EmployerWorkspaceAccess {
  return {
    canManageHiring: hasJobsWrite,
    canPublishVacancies: hasJobsWrite && organizationCanPublish,
    canSearchCandidates: hasJobsRead && organizationCanPublish,
    canInviteCandidates: hasJobsWrite && organizationCanPublish,
  };
}


/** The employer workspace uses the scoped owner membership for its team entry point. */
export function isEmployerOwnerWorkspaceRole(role?: string | null): boolean {
  return String(role || '')
    .toLowerCase()
    .split(/[\\s,]+/)
    .some((token) => token === 'employer_owner' || token === 'employer.owner')
}
