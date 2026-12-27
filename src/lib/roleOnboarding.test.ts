import { describe, expect, it } from "vitest";
import { resolveRoleOnboardingScenario, resolveTourSteps } from "./roleOnboarding";

describe("resolveRoleOnboardingScenario", () => {
  it("keeps platform owner and superadmin onboarding separate", () => {
    const owner = resolveRoleOnboardingScenario({ effectiveRole: "PLATFORM_OWNER", permissions: ["bi.platform"] });
    const admin = resolveRoleOnboardingScenario({ effectiveRole: "SUPERADMIN", permissions: ["*"], pages: ["admin"] });
    expect(owner.key).toBe("platform_owner");
    expect(admin.key).toBe("superadmin");
    expect(owner.title).not.toBe(admin.title);
  });

  it("uses the active scoped role instead of a global platform role", () => {
    const scenario = resolveRoleOnboardingScenario({
      effectiveRole: "STUDENT",
      role: "student",
      permissions: ["patients.read", "appointments.read"],
      workspace: { scopeType: "CLINIC", roleKey: "clinic.doctor", roleLabel: "Врач", name: "Клиника" },
    });
    expect(scenario.key).toBe("clinic:doctor");
    expect(scenario.title).toContain("медицинской");
  });

  it("creates a finance-only cashier scenario without medical tasks", () => {
    const scenario = resolveRoleOnboardingScenario({
      permissions: ["billing.read", "billing.write"],
      workspace: { scopeType: "CLINIC", roleKey: "clinic.cashier", roleLabel: "Кассир" },
    });
    expect(scenario.key).toBe("clinic:cashier");
    expect(scenario.tasks.map((item) => item.id)).toEqual(["clinic.finance"]);
    expect(scenario.tasks.some((item) => item.id.includes("patient") || item.id.includes("medical"))).toBe(false);
  });

  it("gives an independent commercial path to diagnostic and dental laboratory owners", () => {
    const diagnostic = resolveRoleOnboardingScenario({
      permissions: ["diagnostics.manage", "diagnostics.read", "staff.read"],
      workspace: { scopeType: "DIAGNOSTIC_CENTER", roleKey: "diagnostic_owner", roleLabel: "Владелец центра" },
    });
    const dentalLab = resolveRoleOnboardingScenario({
      permissions: ["lab.manage", "lab.read", "staff.read"],
      workspace: { scopeType: "LABORATORY", roleKey: "dental_lab_owner", roleLabel: "Владелец лаборатории" },
    });
    expect(diagnostic.description).toContain("самостоятельных клиентов");
    expect(diagnostic.tasks.some((item) => item.id === "diagnostic.public-channel")).toBe(true);
    expect(dentalLab.description).toContain("самостоятельных заказчиках");
    expect(dentalLab.tasks.some((item) => item.id === "lab.direct-channel")).toBe(true);
  });

  it("does not guess medical versus dental lab for a legacy combined technician identity", () => {
    const scenario = resolveRoleOnboardingScenario({
      permissions: ["lab.read"],
      workspace: { scopeType: "LABORATORY", roleKey: "laboratory_technician,medical_lab_technician,dental_technician", roleLabel: "Лаборант" },
    });
    expect(scenario.key).toBe("laboratory:laboratory_technician");
  });

  it("uses the requested employee workflow for medical laboratory roles", () => {
    const scenario = resolveRoleOnboardingScenario({
      permissions: ["lab.read", "lab.write"],
      workspace: { scopeType: "LABORATORY", roleKey: "medical_lab_technician", roleLabel: "Лаборант" },
    });
    expect(scenario.key).toBe("medical_lab:medical_lab_technician");
    expect(scenario.title).toContain("лабораторные исследования");
    expect(scenario.tasks.every((item) => item.id.startsWith("lab."))).toBe(true);
  });

  it("does not expose financial tasks without financial permissions", () => {
    const scenario = resolveRoleOnboardingScenario({
      permissions: ["diagnostics.read"],
      workspace: { scopeType: "DIAGNOSTIC_CENTER", roleKey: "diagnostic_owner", roleLabel: "Владелец центра" },
    });
    expect(scenario.tasks.some((item) => item.id === "diagnostic.finance")).toBe(false);
  });

  it("keeps support onboarding separate from platform administration", () => {
    const support = resolveRoleOnboardingScenario({ effectiveRole: "SUPPORT", permissions: ["support.read"] });
    const admin = resolveRoleOnboardingScenario({ effectiveRole: "SUPERADMIN", permissions: ["*"] });
    expect(support.key).toBe("support");
    expect(support.tasks.map((item) => item.href)).toEqual(["/help", "/profile"]);
    expect(support.key).not.toBe(admin.key);
  });

  it("supports the existing singular clinic permission keys without inventing new grants", () => {
    const scenario = resolveRoleOnboardingScenario({
      permissions: ["patient.read", "appointment.read"],
      workspace: { scopeType: "CLINIC", roleKey: "clinic.doctor", roleLabel: "Врач" },
    });
    expect(scenario.tasks.map((item) => item.id)).toEqual([
      "clinic.schedule",
      "clinic.patients",
      "clinic.first-appointment",
    ]);
  });

  it("hides tasks when their real page is not in the server page grants", () => {
    const scenario = resolveRoleOnboardingScenario({
      permissions: ["settings.manage", "staff.read", "billing.read", "appointments.read", "patients.read", "diagnostics.read", "lab.read"],
      pages: ["schedule", "patients"],
      workspace: { scopeType: "CLINIC", roleKey: "clinic.owner", roleLabel: "Владелец" },
    });
    expect(scenario.tasks.map((item) => item.id)).toEqual(["clinic.schedule", "clinic.patients", "clinic.first-appointment"]);
  });

  it("keeps the cashier route available only when its cashier page is granted", () => {
    const scenario = resolveRoleOnboardingScenario({
      permissions: ["billing.read"],
      pages: ["cashier"],
      workspace: { scopeType: "CLINIC", roleKey: "clinic.cashier", roleLabel: "Кассир" },
    });
    expect(scenario.tasks).toHaveLength(1);
    expect(scenario.tasks[0].href).toBe("/crm/cashier");
  });

  it.each([
    ["CLINIC", "owner", "clinic:owner"],
    ["CLINIC", "director", "clinic:director"],
    ["CLINIC", "admin", "clinic:admin"],
    ["CLINIC", "manager", "clinic:manager"],
    ["CLINIC", "doctor", "clinic:doctor"],
    ["CLINIC", "assistant", "clinic:assistant"],
    ["CLINIC", "receptionist", "clinic:receptionist"],
    ["CLINIC", "cashier", "clinic:cashier"],
    ["CLINIC", "accountant", "clinic:accountant"],
    ["CLINIC", "lab", "clinic:lab"],
    ["DIAGNOSTIC_CENTER", "diagnostic_owner", "diagnostic:diagnostic_owner"],
    ["DIAGNOSTIC_CENTER", "radiologist", "diagnostic:radiologist"],
    ["DIAGNOSTIC_CENTER", "diagnostic_admin", "diagnostic:diagnostic_admin"],
    ["DIAGNOSTIC_CENTER", "diagnostic_manager", "diagnostic:diagnostic_manager"],
    ["DIAGNOSTIC_CENTER", "diagnostic_operator", "diagnostic:diagnostic_operator"],
    ["DIAGNOSTIC_CENTER", "diagnostic_radiologist", "diagnostic:diagnostic_radiologist"],
    ["DIAGNOSTIC_CENTER", "radiology_technician", "diagnostic:radiology_technician"],
    ["DIAGNOSTIC_CENTER", "diagnostic_reception", "diagnostic:diagnostic_reception"],
    ["DIAGNOSTIC_CENTER", "diagnostic_finance", "diagnostic:diagnostic_finance"],
    ["DIAGNOSTIC_CENTER", "diagnostic_quality", "diagnostic:diagnostic_quality"],
    ["LABORATORY", "medical_lab_admin", "medical_lab:medical_lab_admin"],
    ["LABORATORY", "medical_lab_manager", "medical_lab:medical_lab_manager"],
    ["LABORATORY", "medical_lab_reception", "medical_lab:medical_lab_reception"],
    ["LABORATORY", "medical_lab_technician", "medical_lab:medical_lab_technician"],
    ["LABORATORY", "medical_lab_validator", "medical_lab:medical_lab_validator"],
    ["LABORATORY", "medical_lab_doctor", "medical_lab:medical_lab_doctor"],
    ["LABORATORY", "medical_lab_finance", "medical_lab:medical_lab_finance"],
    ["LABORATORY", "medical_lab_quality", "medical_lab:medical_lab_quality"],
    ["LABORATORY", "dental_lab_admin", "dental_lab:dental_lab_admin"],
    ["LABORATORY", "dental_lab_manager", "dental_lab:dental_lab_manager"],
    ["LABORATORY", "dental_technician", "dental_lab:dental_technician"],
    ["LABORATORY", "ceramist", "dental_lab:ceramist"],
    ["LABORATORY", "orthodontic_technician", "dental_lab:orthodontic_technician"],
    ["LABORATORY", "qc_specialist", "dental_lab:qc_specialist"],
    ["LABORATORY", "lab_finance", "dental_lab:lab_finance"],
    ["SUPPLIER", "supplier_manager", "supplier:supplier_manager"],
    ["SUPPLIER", "supplier_seller", "supplier:supplier_seller"],
    ["EMPLOYER", "employer_owner", "employer:employer_owner"],
    ["EMPLOYER", "employer_viewer", "employer:employer_viewer"],
    ["CLINIC", "reception", "clinic:reception"],
    ["CLINIC", "intern", "clinic:intern"],
    ["LABORATORY", "medical_lab_owner", "medical_lab:medical_lab_owner"],
    ["LABORATORY", "dental_lab_owner", "dental_lab:dental_lab_owner"],
    ["LABORATORY", "cad_designer", "dental_lab:cad_designer"],
    ["LABORATORY", "lab_coordinator", "dental_lab:lab_coordinator"],
    ["SUPPLIER", "supplier_owner", "supplier:supplier_owner"],
    ["EMPLOYER", "employer_recruiter", "employer:employer_recruiter"],
    ["ACADEMY", "academy_owner", "academy:academy_owner"],
    ["LECTURER", "lecturer", "academy:lecturer"],
    ["PERSONAL", "patient", "personal:patient"],
    ["PERSONAL", "student", "personal:student"],
    ["PERSONAL", "buyer", "personal:buyer"],
    ["PERSONAL", "job_seeker", "personal:job_seeker"],
    ["PERSONAL", "user", "personal:user"],
    ["PERSONAL", "verified", "personal:verified"],
    ["PERSONAL", "developer", "platform_developer"],
    ["PERSONAL", "support", "support"],
    ["PERSONAL", "superadmin", "superadmin"],
    ["PERSONAL", "platform_owner", "platform_owner"],
  ])("resolves a dedicated scenario for %s / %s", (scopeType, roleKey, expectedKey) => {
    const context = scopeType === "PERSONAL"
      ? { effectiveRole: roleKey, permissions: ["*"] }
      : { permissions: ["*"], workspace: { scopeType, roleKey, roleLabel: roleKey } };
    expect(resolveRoleOnboardingScenario(context).key).toBe(expectedKey);
  });

  it("uses real patient-cabinet anchors instead of the organization shell tour", () => {
    const scenario = resolveRoleOnboardingScenario({ effectiveRole: "PATIENT", permissions: [] });
    const available = resolveTourSteps(scenario, (selector) =>
      selector.includes("patient-overview") || selector.includes("patient-navigation") || selector.includes("patient-content"),
    );
    expect(available.map((item) => item.target)).toEqual([
      "[data-onboarding='patient-overview']",
      "[data-onboarding='patient-navigation']",
      "[data-onboarding='patient-content']",
    ]);
  });

  it("keeps academy students in the personal learning scenario, not academy administration", () => {
    const scenario = resolveRoleOnboardingScenario({
      permissions: ["academy.read"],
      workspace: { scopeType: "ACADEMY", roleKey: "student", roleLabel: "Студент" },
    });
    expect(scenario.key).toBe("personal:student");
    expect(scenario.title).toContain("учебный кабинет");
    expect(scenario.tasks.some((item) => item.id === "academy.team")).toBe(false);
  });

  it("assigns distinct tours to clinic, finance, diagnostics, laboratory and commercial workspaces", () => {
    const cases = [
      { context: { permissions: ["*"], workspace: { scopeType: "CLINIC", roleKey: "clinic.owner", roleLabel: "Владелец" } }, marker: "clinic-schedule" },
      { context: { permissions: ["billing.read"], workspace: { scopeType: "CLINIC", roleKey: "clinic.cashier", roleLabel: "Кассир" } }, marker: "clinic-cashier" },
      { context: { permissions: ["*"], workspace: { scopeType: "DIAGNOSTIC_CENTER", roleKey: "diagnostic_owner", roleLabel: "Владелец центра" } }, marker: "diagnostic-workspace" },
      { context: { permissions: ["*"], workspace: { scopeType: "LABORATORY", roleKey: "medical_lab_owner", roleLabel: "Владелец лаборатории" } }, marker: "medical-lab-workspace" },
      { context: { permissions: ["*"], workspace: { scopeType: "LABORATORY", roleKey: "dental_lab_owner", roleLabel: "Владелец лаборатории" } }, marker: "dental-lab-workspace" },
      { context: { permissions: ["*"], workspace: { scopeType: "SUPPLIER", roleKey: "supplier_owner", roleLabel: "Владелец поставщика" } }, marker: "supplier-workspace" },
      { context: { permissions: ["*"], workspace: { scopeType: "EMPLOYER", roleKey: "employer_owner", roleLabel: "Работодатель" } }, marker: "employer-workspace" },
      { context: { permissions: ["*"], workspace: { scopeType: "ACADEMY", roleKey: "academy_owner", roleLabel: "Академия" } }, marker: "academy-workspace" },
    ] as const;

    const tours = cases.map(({ context }) => resolveRoleOnboardingScenario(context).tour.map((step) => step.target));
    cases.forEach(({ marker }, index) => {
      expect(tours[index].some((target) => target.includes(marker))).toBe(true);
    });
    expect(tours[0]).not.toEqual(tours[1]);
    expect(tours[3]).not.toEqual(tours[4]);
  });

  it("filters workspace tour steps to anchors present on the current route", () => {
    const scenario = resolveRoleOnboardingScenario({
      permissions: ["diagnostics.read"],
      workspace: { scopeType: "DIAGNOSTIC_CENTER", roleKey: "diagnostic_operator", roleLabel: "Оператор" },
    });
    const available = resolveTourSteps(scenario, (selector) =>
      selector.includes("workspace-switcher") || selector.includes("workspace-navigation"),
    );
    expect(available).toHaveLength(2);
    expect(available.some((step) => step.target.includes("diagnostic-workspace"))).toBe(false);
  });

  it("includes only real tour anchors available in the current shell", () => {
    const scenario = resolveRoleOnboardingScenario({ effectiveRole: "DOCTOR", permissions: ["*"] });
    const available = resolveTourSteps(scenario, (selector) => selector.includes("workspace-switcher") || selector.includes("workspace-main"));
    expect(available.map((item) => item.target)).toEqual([
      "[data-onboarding='workspace-switcher']",
      "[data-onboarding='workspace-main']",
    ]);
  });
});
