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

/**
 * Report a successful, server-accepted workspace action to onboarding.
 * This signal is presentation progress only; it is never used for access control.
 */
export function reportRoleOnboardingTaskVerified(taskId: string): void {
  if (typeof window === "undefined" || !VERIFIED_TASK_IDS.has(taskId)) return;
  window.dispatchEvent(new CustomEvent("dentvision:onboarding:task-verified", {
    detail: { taskId },
  }));
}

export function isRoleOnboardingTaskVerifiable(taskId: string): boolean {
  return VERIFIED_TASK_IDS.has(taskId);
}
