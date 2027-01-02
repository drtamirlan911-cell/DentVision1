import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/prisma.js", () => ({ default: {} }));
vi.mock("../../lib/authContext.js", () => ({ resolveOrganizationRoleKey: vi.fn() }));
vi.mock("../../middleware/auth.js", () => ({ authenticate: (_req: unknown, _res: unknown, next: () => void) => next() }));

import {
  buildOnboardingContextKey,
  isAllowedOnboardingStep,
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

  it("isolates progress between branches without changing legacy non-branch keys", () => {
    const base = { scopeType: "CLINIC", scopeId: "org-clinic-a", roleKey: "OWNER" };
    const branchA = buildOnboardingContextKey({ ...base, branchId: "branch-a" });
    const branchB = buildOnboardingContextKey({ ...base, branchId: "branch-b" });
    const noBranch = buildOnboardingContextKey(base);

    expect(branchA).not.toBe(branchB);
    expect(branchA).not.toBe(noBranch);
    expect(noBranch).toBe("CLINIC:org-clinic-a:OWNER");
    expect(branchA).toBe("CLINIC:org-clinic-a:OWNER:BRANCH:branch-a");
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

  it("persists only allowlisted business guide learning identifiers", () => {
    expect(mergeCompletedOnboardingSteps([], undefined, [
      "guide.clinic.patient-journey",
      "guide.clinic.accounting-reconciliation",
      "guide.clinic.intern-supervised-practice",
      "guide.academy.lecturer-delivery",
      "guide.employer.viewer-pipeline",
      "guide.medical-lab.validation-release",
      "guide.platform.developer-operations",
      "guide.personal.general-ecosystem",
      "guide.medical-lab.order-to-verified-result",
      "guide.dental-lab.technician-workflow",
      "guide.supplier.order-to-delivery",
      "guide.employer.hiring-pipeline",
      "guide.academy.course-lifecycle",
      "guide.clinic.patient-journey",
      "guide.clinic.patient-journey?iin=123",
      "guide.not-a-real-process",
    ])).toEqual([
      "guide.clinic.patient-journey",
      "guide.clinic.accounting-reconciliation",
      "guide.clinic.intern-supervised-practice",
      "guide.academy.lecturer-delivery",
      "guide.employer.viewer-pipeline",
      "guide.medical-lab.validation-release",
      "guide.platform.developer-operations",
      "guide.personal.general-ecosystem",
      "guide.medical-lab.order-to-verified-result",
      "guide.dental-lab.technician-workflow",
      "guide.supplier.order-to-delivery",
      "guide.employer.hiring-pipeline",
      "guide.academy.course-lifecycle",
    ]);
  });

  it("allows verified progress only for explicit task IDs and rejects guide or arbitrary IDs", () => {
    expect(isAllowedOnboardingStep("verified.lab.results")).toBe(true);
    expect(isAllowedOnboardingStep("verified.supplier.orders")).toBe(true);
    expect(isAllowedOnboardingStep("verified.clinic.finance")).toBe(true);
    expect(isAllowedOnboardingStep("verified.guide.clinic.patient-journey")).toBe(false);
    expect(isAllowedOnboardingStep("verified.clinic.team")).toBe(false);
    expect(isAllowedOnboardingStep("verified.not-a-real-task")).toBe(false);
    expect(mergeCompletedOnboardingSteps([], undefined, [
      "verified.lab.results",
      "verified.supplier.orders",
      "verified.not-a-real-task",
      "verified.guide.clinic.patient-journey",
    ])).toEqual(["verified.lab.results", "verified.supplier.orders"]);
  });

  it("keeps only valid step ids from persisted JSON", () => {
    expect(mergeCompletedOnboardingSteps(["clinic.profile", 42, null, "not-a-real-step", "x".repeat(120)]))
      .toEqual(["clinic.profile"]);
  });
});
