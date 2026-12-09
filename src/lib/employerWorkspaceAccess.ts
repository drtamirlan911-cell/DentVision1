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
