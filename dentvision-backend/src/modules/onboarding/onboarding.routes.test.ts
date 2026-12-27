import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/prisma.js", () => ({ default: {} }));
vi.mock("../../lib/authContext.js", () => ({ resolveOrganizationRoleKey: vi.fn() }));
vi.mock("../../middleware/auth.js", () => ({ authenticate: (_req: unknown, _res: unknown, next: () => void) => next() }));

import {
  buildOnboardingContextKey,
  mergeCompletedOnboardingSteps,
} from "./onboarding.routes.js";

describe("onboarding progress identity", () => {
  it("isolates progress by organization context and active role", () => {
    const clinicOwner = buildOnboardingContextKey({
      scopeType: "CLINIC",
      scopeId: "org-clinic-a",
      roleKey: "OWNER",
    });
    const clinicDoctor = buildOnboardingContextKey({
      scopeType: "CLINIC",
      scopeId: "org-clinic-a",
      roleKey: "DOCTOR",
    });
    const otherClinicOwner = buildOnboardingContextKey({
      scopeType: "CLINIC",
      scopeId: "org-clinic-b",
      roleKey: "OWNER",
    });

    expect(clinicOwner).not.toBe(clinicDoctor);
    expect(clinicOwner).not.toBe(otherClinicOwner);
  });

  it("does not merge progress across platform owner and superadmin contexts", () => {
    expect(buildOnboardingContextKey({ scopeType: "PERSONAL", scopeId: "PERSONAL", roleKey: "PLATFORM_OWNER" }))
      .not.toBe(buildOnboardingContextKey({ scopeType: "PERSONAL", scopeId: "PERSONAL", roleKey: "SUPERADMIN" }));
  });

  it("deduplicates checklist updates and ignores invalid identifiers", () => {
    expect(mergeCompletedOnboardingSteps(["clinic.profile", "clinic.team", "clinic.profile"], "clinic.services", ["clinic.finance", "clinic.team", "clinic.lab"]))
      .toEqual(["clinic.profile", "clinic.team", "clinic.services", "clinic.finance", "clinic.lab"]);
    expect(mergeCompletedOnboardingSteps(["clinic.patient-123"], "clinic.profile?iin=123"))
      .toEqual([]);
  });

  it("keeps only valid step ids from persisted JSON", () => {
    expect(mergeCompletedOnboardingSteps(["clinic.profile", 42, null, "not-a-real-step", "x".repeat(120)]))
      .toEqual(["clinic.profile"]);
  });
});
