import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildRoleOnboardingContextIdentity, isRoleOnboardingTaskVerifiable, reportRoleOnboardingTaskVerified } from "./roleOnboardingVerification";

describe("role onboarding task verification events", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("allows only tasks backed by successful workspace actions", () => {
    expect(isRoleOnboardingTaskVerifiable("lab.results")).toBe(true);
    expect(isRoleOnboardingTaskVerifiable("supplier.orders")).toBe(true);
    expect(isRoleOnboardingTaskVerifiable("guide.clinic.patient-journey")).toBe(false);
    expect(isRoleOnboardingTaskVerifiable("clinic.team")).toBe(false);
    expect(isRoleOnboardingTaskVerifiable("not-a-task")).toBe(false);
  });

  it("builds the same identity used by the onboarding surface", () => {
    expect(buildRoleOnboardingContextIdentity({
      userId: "user-a",
      workspace: {
        scopeType: "CLINIC",
        scopeId: "org-a",
        organizationId: "org-a",
        branchId: "branch-a",
        roleKey: "OWNER",
      },
    })).toBe("user-a:CLINIC:org-a:branch-a:OWNER");
  });

  it("emits only allowlisted tasks with the originating workspace identity", () => {
    const dispatch = vi.spyOn(window, "dispatchEvent");
    const contextIdentity = "user-a:CLINIC:org-a:branch-a:OWNER";
    reportRoleOnboardingTaskVerified("supplier.orders", contextIdentity);
    reportRoleOnboardingTaskVerified("clinic.team", contextIdentity);
    reportRoleOnboardingTaskVerified("supplier.orders", "");

    expect(dispatch).toHaveBeenCalledTimes(1);
    const event = dispatch.mock.calls[0][0] as CustomEvent;
    expect(event.type).toBe("dentvision:onboarding:task-verified");
    expect(event.detail).toEqual({ taskId: "supplier.orders", contextIdentity });
  });
});
