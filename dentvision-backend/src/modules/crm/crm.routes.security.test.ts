import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('CRM treatment-plan route security contracts', () => {
  const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/crm/crm.routes.ts'), 'utf8');

  it('requires full chart authorization for plan versions and medical write for stage updates', () => {
    expect(source).toContain("crmRouter.get('/treatment-plans/:id/releases', requireClinicalChartRead");
    expect(source).toContain("crmRouter.patch('/treatment-plans/:id/stages/:stageId', requirePermission('patient.write', 'medical.read', 'medical.write')");
  });

  it('exposes aggregate presentation funnel through analytics permission, not patient record access', () => {
    expect(source).toContain("crmRouter.get('/presentation-funnel', requirePermission('analytics.read')");
  });

  it('enforces current IAM branch scope on plans, releases and patient presentations', () => {
    expect(source).toContain("from './treatmentPlanBranchScope.js'");
    expect(source).toContain('await resolveTreatmentPlanBranchScope({');
    expect(source).toContain('treatmentPlanPatientBranchWhere(branchScope)');
    expect(source).toContain('assertTreatmentPlanPatientBranchAccess(req, res,');
    expect(source).toContain('existingPlan.patientId !== patientId');
    expect(source).toContain('branchScope.organizationWide ? null : branchScope.branchIds');
    expect(source).toContain("select: { clinicId: true, branchId: true }");
    expect(source).toContain("include: { release: { select: { patient: { select: { clinicId: true, branchId: true } } } }");
  });

  it('validates doctor and linked appointment/invoice references against the patient clinic', () => {
    expect(source).toContain('await assertTreatmentPlanDoctorInClinic(doctorId, patient.clinicId)');
    expect(source).toContain("await assertTreatmentPlanReferencesInClinic(plan.patient?.clinicId || '', { patientId: plan.patientId, appointmentId, invoiceId })");
    expect(source).toContain('TreatmentPlanReferenceError');
  });
});
