export interface EmployerWorkspaceAccess {
  canManageHiring: boolean;
  canPublishVacancies: boolean;
  canSearchCandidates: boolean;
}

/**
 * Organization verification and a member's role are separate gates.
 * The API also requires jobs.write for every employer-side mutation.
 */
export function resolveEmployerWorkspaceAccess(
  hasJobsWrite: boolean,
  organizationCanPublish: boolean,
): EmployerWorkspaceAccess {
  return {
    canManageHiring: hasJobsWrite,
    canPublishVacancies: hasJobsWrite && organizationCanPublish,
    canSearchCandidates: hasJobsWrite && organizationCanPublish,
  };
}
