import { beforeEach, describe, expect, it, vi } from "vitest";

import { isRoleOnboardingTaskVerifiable, reportRoleOnboardingTaskVerified } from "./roleOnboardingVerification";

describe("role onboarding task verification events", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("allows only tasks backed by successful workspace actions", () => {
    expect(isRoleOnboardingTaskVerifiable("lab.results")).toBe(true);
    expect(isRoleOnboardingTaskVerifiable("supplier.orders")).toBe(true);
    expect(isRoleOnboardingTaskVerifiable("guide.clinic.patient-journey")).toBe(false);
    expect(isRoleOnboardingTaskVerifiable("clinic.team")).toBe(false);
    expect(isRoleOnboardingTaskVerifiable("not-a-task")).toBe(false);
  });

  it("emits a minimal task id only for allowlisted verifiable tasks", () => {
    const dispatch = vi.spyOn(window, "dispatchEvent");
    reportRoleOnboardingTaskVerified("supplier.orders");
    reportRoleOnboardingTaskVerified("clinic.team");

    expect(dispatch).toHaveBeenCalledTimes(1);
    const event = dispatch.mock.calls[0][0] as CustomEvent;
    expect(event.type).toBe("dentvision:onboarding:task-verified");
    expect(event.detail).toEqual({ taskId: "supplier.orders" });
  });
});
