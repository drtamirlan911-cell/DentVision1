import { describe, expect, it } from "vitest";

import { resolveRoleOnboardingScenario } from "./roleOnboarding";
import { resolveRoleBusinessProcesses } from "./roleBusinessProcesses";

function scenario(scopeType: string, roleKey: string) {
  return resolveRoleOnboardingScenario({
    permissions: ["*"],
    workspace: { scopeType, roleKey, roleLabel: roleKey },
  });
}

describe("role business process learning paths", () => {
  it("teaches a clinic owner the patient journey and clinic capacity as separate workflows", () => {
    const guide = resolveRoleBusinessProcesses(scenario("CLINIC", "clinic.owner"));
    expect(guide.map((item) => item.id)).toEqual([
      "clinic.patient-journey",
      "clinic.capacity-and-pricing",
    ]);
    expect(guide[0].steps.map((item) => item.title)).toContain("Закройте приём и проверьте оплату");
    expect(guide[0].pitfalls.join(" ")).toContain("доказ");
  });

  it("gives front desk, assistant, doctor, clinic lab and cashier distinct routes", () => {
    const receptionist = resolveRoleBusinessProcesses(scenario("CLINIC", "clinic.receptionist"));
    const assistant = resolveRoleBusinessProcesses(scenario("CLINIC", "clinic.assistant"));
    const doctor = resolveRoleBusinessProcesses(scenario("CLINIC", "clinic.doctor"));
    const clinicLab = resolveRoleBusinessProcesses(scenario("CLINIC", "clinic.lab"));
    const cashier = resolveRoleBusinessProcesses(scenario("CLINIC", "clinic.cashier"));

    expect(receptionist[0].id).toBe("clinic.front-desk");
    expect(assistant[0].id).toBe("clinic.assistant-workflow");
    expect(doctor[0].id).toBe("clinic.doctor-visit");
    expect(clinicLab[0].id).toBe("clinic.lab-coordination");
    expect(cashier[0].id).toBe("clinic.payment-control");
  });

  it("separates accountant reconciliation and intern supervised practice from cashier and doctor work", () => {
    const accountant = resolveRoleBusinessProcesses(scenario("CLINIC", "clinic.accountant"));
    const intern = resolveRoleBusinessProcesses(scenario("CLINIC", "clinic.intern"));
    const cashier = resolveRoleBusinessProcesses(scenario("CLINIC", "clinic.cashier"));
    expect(accountant.map((item) => item.id)).toEqual(["clinic.accounting-reconciliation"]);
    expect(intern.map((item) => item.id)).toEqual(["clinic.intern-supervised-practice"]);
    expect(cashier.map((item) => item.id)).toEqual(["clinic.payment-control"]);
    expect(accountant[0].pitfalls.join(" ")).toContain("QR-счёт");
    expect(intern[0].pitfalls.join(" ")).toContain("Не ставьте диагноз");
  });

  it("explains diagnostic referral states and direct commercial demand separately", () => {
    const owner = resolveRoleBusinessProcesses(scenario("DIAGNOSTIC_CENTER", "diagnostic_owner"));
    const operator = resolveRoleBusinessProcesses(scenario("DIAGNOSTIC_CENTER", "diagnostic_operator"));
    const finance = resolveRoleBusinessProcesses(scenario("DIAGNOSTIC_CENTER", "diagnostic_finance"));
    expect(owner.map((item) => item.id)).toEqual(["diagnostic.referral-lifecycle", "diagnostic.direct-demand"]);
    expect(operator.map((item) => item.id)).toEqual(["diagnostic.referral-lifecycle"]);
    expect(finance.map((item) => item.id)).toEqual(["diagnostic.finance-reconciliation"]);
    expect(owner[0].pitfalls.join(" ")).toContain("SENT");
  });

  it("separates medical laboratory management, walk-in intake, technical work and finance", () => {
    const owner = resolveRoleBusinessProcesses(scenario("LABORATORY", "medical_lab_owner"));
    const receptionist = resolveRoleBusinessProcesses(scenario("LABORATORY", "medical_lab_reception"));
    const technician = resolveRoleBusinessProcesses(scenario("LABORATORY", "medical_lab_technician"));
    const finance = resolveRoleBusinessProcesses(scenario("LABORATORY", "medical_lab_finance"));
    expect(owner.map((item) => item.id)).toEqual([
      "medical-lab.order-to-verified-result",
      "medical-lab-direct-intake",
    ]);
    expect(receptionist.map((item) => item.id)).toEqual(["medical-lab-direct-intake"]);
    expect(technician.map((item) => item.id)).toEqual(["medical-lab.technician-workflow"]);
    expect(finance.map((item) => item.id)).toEqual(["lab.finance-reconciliation"]);
    expect(technician[0].pitfalls.join(" ")).toContain("контроль качества");
  });

  it("keeps legacy combined laboratory technicians on a specialization-neutral workflow", () => {
    const legacy = resolveRoleOnboardingScenario({
      permissions: ["lab.read", "lab.write"],
      workspace: {
        scopeType: "LABORATORY",
        roleKey: "laboratory_technician,medical_lab_technician,dental_technician",
        roleLabel: "Лаборант",
      },
    });
    const guide = resolveRoleBusinessProcesses(legacy);
    expect(guide.map((item) => item.id)).toEqual(["laboratory.shared-technician-workflow"]);
    const content = guide.flatMap((item) => [
      item.title,
      item.purpose,
      ...item.steps.map((step) => step.instruction),
      ...item.pitfalls,
    ]).join(" ");
    expect(content).not.toContain("биоматериал");
    expect(content).not.toContain("зуботехническ");
    expect(guide[0].steps.every((step) => ["lab.orders", "lab.production", "lab.results"].includes(step.taskId || ""))).toBe(true);
  });

  it("separates dental lab production staff from owners and QC specialists", () => {
    const owner = resolveRoleBusinessProcesses(scenario("LABORATORY", "dental_lab_owner"));
    const technician = resolveRoleBusinessProcesses(scenario("LABORATORY", "dental_technician"));
    const qc = resolveRoleBusinessProcesses(scenario("LABORATORY", "qc_specialist"));
    expect(owner.some((item) => item.id === "dental-lab.production-lifecycle")).toBe(true);
    expect(technician.map((item) => item.id)).toEqual(["dental-lab.technician-workflow"]);
    expect(qc.map((item) => item.id)).toEqual(["dental-lab-remake"]);
    expect(owner[0].steps.map((item) => item.title)).toContain("Проведите контроль качества");
  });

  it("does not expose owner payout guidance in the supplier seller playbook", () => {
    const owner = resolveRoleBusinessProcesses(scenario("SUPPLIER", "supplier_owner"));
    const seller = resolveRoleBusinessProcesses(scenario("SUPPLIER", "supplier_seller"));
    expect(owner.some((item) => item.id === "supplier.order-to-delivery")).toBe(true);
    expect(seller.map((item) => item.id)).toEqual(["supplier.seller-fulfillment"]);
    expect(seller.flatMap((item) => item.steps).some((item) => item.taskId === "supplier.finance")).toBe(false);
  });

  it("teaches the employer hiring pipeline and the boundary between an accepted offer and a contract", () => {
    const guide = resolveRoleBusinessProcesses(scenario("EMPLOYER", "employer_owner"));
    expect(guide[0].id).toBe("employer.hiring-pipeline");
    expect(guide[0].pitfalls.join(" ")).toContain("трудового договора");
    expect(guide[0].steps.map((item) => item.title)).toContain("Отправьте оффер и обработайте ответ");
  });

  it("explains course publication, enrolment history and safe archiving for an academy owner", () => {
    const guide = resolveRoleBusinessProcesses(scenario("ACADEMY", "academy_owner"));
    expect(guide[0].id).toBe("academy.course-lifecycle");
    expect(guide[0].pitfalls.join(" ")).toContain("Архивация");
    expect(guide[0].pitfalls.join(" ")).toContain("учебную историю");
  });

  it("provides patient, learner, buyer and job-seeker journeys", () => {
    for (const role of ["patient", "student", "buyer", "job_seeker"]) {
      expect(resolveRoleBusinessProcesses(scenario("PERSONAL", role)).length).toBeGreaterThan(0);
    }
  });

  it("keeps support, platform owner and superadmin operating playbooks separate", () => {
    expect(resolveRoleBusinessProcesses(scenario("PERSONAL", "support"))[0].id).toBe("support.ticket-lifecycle");
    expect(resolveRoleBusinessProcesses(scenario("PERSONAL", "platform_owner"))[0].id).toBe("platform.owner-commercial-control");
    expect(resolveRoleBusinessProcesses(scenario("PERSONAL", "superadmin"))[0].id).toBe("platform.admin-safe-operations");
  });

  it("gives validator, lecturer and recruiter observer roles their own boundaries", () => {
    const diagnosticOperator = resolveRoleBusinessProcesses(scenario("DIAGNOSTIC_CENTER", "diagnostic_operator"));
    const labValidator = resolveRoleBusinessProcesses(scenario("LABORATORY", "medical_lab_validator"));
    const lecturer = resolveRoleBusinessProcesses(scenario("ACADEMY", "lecturer"));
    const employerViewer = resolveRoleBusinessProcesses(scenario("EMPLOYER", "employer_viewer"));
    expect(diagnosticOperator.map((item) => item.id)).toEqual(["diagnostic.referral-lifecycle"]);
    expect(labValidator.map((item) => item.id)).toEqual(["medical-lab.validation-release"]);
    expect(lecturer.map((item) => item.id)).toEqual(["academy.lecturer-delivery"]);
    expect(employerViewer.map((item) => item.id)).toEqual(["employer.viewer-pipeline"]);
    expect(employerViewer[0].pitfalls.join(" ")).toContain("не должна выполнять действия рекрутера");
  });

  it("provides business guidance for regular users, verified users and platform developers", () => {
    const user = resolveRoleBusinessProcesses(scenario("PERSONAL", "user"));
    const verified = resolveRoleBusinessProcesses(scenario("PERSONAL", "verified"));
    const developer = resolveRoleBusinessProcesses(scenario("PERSONAL", "developer"));
    expect(user[0].id).toBe("personal.general-ecosystem");
    expect(verified[0].id).toBe("personal.general-ecosystem");
    expect(developer[0].id).toBe("platform.developer-operations");
  });

  it("uses unique stable identifiers for every learning route and process", () => {
    const roles = [
      scenario("CLINIC", "clinic.owner"),
      scenario("CLINIC", "clinic.doctor"),
      scenario("DIAGNOSTIC_CENTER", "diagnostic_owner"),
      scenario("LABORATORY", "medical_lab_owner"),
      scenario("LABORATORY", "dental_lab_owner"),
      scenario("SUPPLIER", "supplier_owner"),
      scenario("EMPLOYER", "employer_owner"),
      scenario("ACADEMY", "academy_owner"),
    ];
    const ids = roles.flatMap((item) => resolveRoleBusinessProcesses(item).map((guide) => guide.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[a-z0-9.-]+$/.test(id))).toBe(true);
  });
});
