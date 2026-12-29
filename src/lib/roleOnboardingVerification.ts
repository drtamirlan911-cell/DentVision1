const VERIFIED_TASK_IDS = new Set([
  "academy.courses",
  "clinic.finance",
  "diagnostic.results",
  "employer.vacancy",
  "lab.direct-channel",
  "lab.production",
  "lab.results",
  "supplier.catalog",
  "supplier.orders",
]);

export interface RoleOnboardingWorkspaceIdentity {
  scopeType?: string | null;
  scopeId?: string | null;
  organizationId?: string | null;
  branchId?: string | null;
  roleKey?: string | null;
  role?: string | null;
}

export function buildRoleOnboardingContextIdentity(input: {
  userId?: string | null;
  workspace?: RoleOnboardingWorkspaceIdentity | null;
  effectiveRole?: string | null;
  role?: string | null;
}): string {
  const workspace = input.workspace;
  return [
    input.userId || "anonymous",
    workspace?.scopeType || "PERSONAL",
    workspace?.organizationId || workspace?.scopeId || "PERSONAL",
    workspace?.branchId || "NO_BRANCH",
    workspace?.roleKey || input.effectiveRole || input.role || "UNKNOWN",
  ].join(":");
}

/**
 * Report a successful, server-accepted workspace action to onboarding.
 * Include the identity captured by the operation so a late response from a
 * workspace that has since been switched cannot complete the new context.
 */
export function reportRoleOnboardingTaskVerified(taskId: string, contextIdentity: string): void {
  if (typeof window === "undefined" || !VERIFIED_TASK_IDS.has(taskId) || !contextIdentity) return;
  window.dispatchEvent(new CustomEvent("dentvision:onboarding:task-verified", {
    detail: { taskId, contextIdentity },
  }));
}

export function isRoleOnboardingTaskVerifiable(taskId: string): boolean {
  return VERIFIED_TASK_IDS.has(taskId);
}
