import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/patients/patients.routes.ts'), 'utf8');

describe('patients route branch scope contract', () => {
  it('uses the shared patient branch resolver', () => {
    expect(source).toContain("from '../../lib/patientBranchScope.js'");
    expect(source).toContain('resolvePatientBranchContext');
    expect(source).toContain('organizationId: req.user?.organizationId');
    expect(source).toContain('requestedBranchId: req.user?.branchId ?? req.user?.assignedBranchId ?? null');
    expect(source).not.toContain('req.user!.branchIds');
    expect(source).toContain('getPatientIdsForBranchScope');
  });
  it('resolves selected branch context through canonical IAM instead of trusting a JWT branch array', () => {
    expect(source).toContain('requestedBranchId: req.user?.branchId ?? req.user?.assignedBranchId ?? null');
    expect(source).not.toContain('req.user!.branchIds');
  });

  it('uses only an unambiguous active/default branch for organization-wide patient creation', () => {
    expect(source).toContain('targetBranchId = context.branchId && context.scope.branchIds.includes(context.branchId)');
    expect(source).toContain('await resolveUnambiguousWriteBranch(context.scope.branchIds)');
    expect(source).not.toContain('context.scope.branchIds[0]');
  });

  it('filters patient lists by branch at query construction time', () => {
    expect(source).toContain('scopedPatientWhere');
    expect(source).toContain('prisma.patient.findMany');
    expect(source).toContain('prisma.patient.count');
  });
  it('rechecks the active branch allow-list before returning an idempotent patient replay', () => {
    expect(source).toContain('if(!canAccessPatientBranch(context,priorBranch))');
    expect(source).not.toContain("context.scope.kind!=='organization'&&!canAccessPatientBranch(context,priorBranch)");
  });

  it('checks the branch before direct patient access and mutations', () => {
    expect(source).toContain('loadClinicPatient(req,res)');
    expect(source).toContain('canAccessPatientBranch(context,patientBranchId)');
    expect(source).toContain('if(!canAccessPatientBranch(context,patientBranchId))');
    expect(source).toContain('getScopedWhere(clinicId,context.scope.branchIds,extra)');
    expect(source).toMatch(/setPatientBranch\s*\(\s*patient\.id\s*,\s*clinicId\s*,\s*targetBranchId\s*\)/);
  });

  it('requires patient permission and returns a minimized list payload', () => {
    expect(source).toContain("patientsRouter.get('/', requirePermission('patient.read')");
    expect(source).toContain('serializePatientList(patient, canReadBilling)');
    expect(source).toContain("patientsRouter.get('/:id',requireClinicalChartRead");
  });

  it('exposes odontogram history through clinical-chart access, separate from broad audit.read', () => {
    const start = source.indexOf("patientsRouter.get('/:id/odontogram-history',requireClinicalChartRead");
    const end = source.indexOf("patientsRouter.get('/:id/audit'", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const route = source.slice(start, end);
    expect(route).toContain('loadClinicPatient(req,res)');
    expect(route).toContain('details.toothChanges');
    expect(route).toContain('userName');
    expect(route).not.toContain("requirePermission('audit.read')");
  });

  it('rejects invalid FDI map keys before persistence in both collection upsert and PATCH', () => {
    const post = source.indexOf("patientsRouter.post('/',");
    const patch = source.indexOf("patientsRouter.patch('/:id'");
    const postRoute = source.slice(post, source.indexOf("patientsRouter.get('/lookup'", post));
    const patchRoute = source.slice(patch);
    for (const route of [postRoute, patchRoute]) {
      expect(route).toContain('hasOnlyValidFdiToothKeys(toothMapToSync)');
      expect(route).toContain('Карта содержит недопустимый номер зуба FDI');
      expect(route.indexOf('hasOnlyValidFdiToothKeys')).toBeLessThan(route.indexOf('prisma.$transaction'));
    }
  });

  it('synchronizes both canonical and nested odontogram payloads through the merged history map', () => {
    expect(source).toContain('getToothMapForSync(body, history)');
    expect(source).toContain('syncTeeth(existing.id, toothMapToSync, tx)');
    expect(source).not.toContain('syncTeeth(existing.id, body.teeth, tx)');
  });

  it('guards clinical record, audit and balance operations by their own permission', () => {
    expect(source).toContain("patientsRouter.get('/:id/history',requireClinicalChartRead");
    expect(source).toContain("patientsRouter.get('/:id/images',requireClinicalChartRead");
    expect(source).toContain("patientsRouter.get('/:id/treatment-plan',requireClinicalChartRead");
    expect(source).toContain("patientsRouter.get('/:id/audit',requireClinicalChartRead,requirePermission('audit.read')");
    expect(source).toMatch(/patientsRouter\.post\(\s*'\/:id\/deposit'\s*,\s*requirePermission\('billing\.write'\)/);
    expect(source).toContain("patientsRouter.get('/:id/summary',requireClinicalChartRead,requirePermission('billing.read')");
  });

  it('keeps IIN lookup inside the active clinic and never reveals cross-clinic identity', () => {
    const lookupStart = source.indexOf("patientsRouter.get('/lookup'");
    const summaryStart = source.indexOf("patientsRouter.get('/:id/summary'", lookupStart);
    const lookupRoute = source.slice(lookupStart, summaryStart);
    expect(lookupRoute).toContain('scopedPatientWhere');
    expect(lookupRoute).toContain('auditFromReq');
    expect(lookupRoute).not.toContain('clinicId:{not:clinicId}');
    expect(lookupRoute).not.toContain('suggested');
  });

  it('requires medical read/write for patient mutation responses and clinical payloads', () => {
    expect(source).toContain('function requirePatientMutationPermission');
    expect(source).toContain("requirePermission('patient.write', 'medical.read', 'medical.write')");
    expect(source).toMatch(/patientsRouter\.patch\(\s*'\/:id'\s*,\s*requirePatientMutationPermission/);
    expect(source).toContain("patientsRouter.post('/', requirePatientMutationPermission");
  });

  it('omits prepaid balance from full patient responses without effective billing permission', () => {
    expect(source).toContain('function serializePatient(p: any, includeBilling = false)');
    expect(source).toContain('async function serializePatientForCaller(p: any, req: AuthRequest)');
    expect(source).toContain("return serializePatient(p, includeBilling)");
    expect(source).toContain('data:await serializePatientForCaller(p,req)');
  });


  it('does not treat billing.read alone as permission to view a patient cash balance', () => {
    expect(source).toContain('function canReadPatientBalance(permissions: readonly string[])');
    expect(source).toContain("grants.has('billing.write')");
    expect(source).toContain("grants.has('billing.delete')");
    expect(source).toContain("grants.has('billing.manage')");
    expect(source).toContain("(grants.has('medical.manage') && grants.has('billing.read'))");
    expect(source).toContain('canReadPatientBalance(permissions)');
    expect(source).toContain('canReadPatientBalance(effectivePermissions)');
  });

  it('does not expose patient prepaid balance from billing.read alone', () => {
    expect(source).toContain("function canReadPatientBalance(permissions: readonly string[])");
    expect(source).toContain("(grants.has('medical.manage') && grants.has('billing.read'))");
    expect(source).toContain("function serializePatient(p: any, includeBilling = false)");
    expect(source).toContain('canReadPatientBalance(permissions)');
    expect(source).toContain('canReadPatientBalance(effectivePermissions)');
    expect(source).toContain('patient:await serializePatientForCaller(p,req)');
  });

  it('rejects scalar and array medical-history roots on create and PATCH', () => {
    expect(source).toContain('isStructuredMedicalHistoryRoot');
    expect(source).toContain('body.medicalHistory!==null&&!isStructuredMedicalHistoryRoot(body.medicalHistory)');
    expect(source).toContain('body.medicalHistory !== null && !isStructuredMedicalHistoryRoot(body.medicalHistory)');
    expect(source).toContain("Медицинская история должна быть объектом");
  });

  it('uses optimistic concurrency for PATCH and commits chart/branch writes with the patient row', () => {
    const patchStart = source.indexOf("patientsRouter.patch('/:id'");
    const deleteStart = source.indexOf("patientsRouter.delete('/:id'", patchStart);
    const patchRoute = source.slice(patchStart, deleteStart);
    expect(patchStart).toBeGreaterThanOrEqual(0);
    expect(deleteStart).toBeGreaterThan(patchStart);
    expect(patchRoute).toContain('await prisma.$transaction(async (tx) =>');
    expect(patchRoute).toContain('tx.patient.updateMany');
    expect(patchRoute).toContain('updatedAt: existing.updatedAt');
    expect(patchRoute).toContain("throw new Error('PATIENT_HISTORY_CONFLICT')");
    expect(patchRoute).toContain('syncTeeth(existing.id, toothMapToSync, tx)');
    expect(patchRoute).toContain('setPatientBranch(existing.id, clinicId, targetBranchId, tx)');
    expect(patchRoute).toContain('res.status(409)');
    expect(patchRoute).not.toContain('prisma.patient.update(');
    expect(patchRoute.indexOf('assertPatientBranchBelongsToClinic')).toBeGreaterThanOrEqual(0);
    expect(patchRoute.indexOf('assertPatientBranchBelongsToClinic')).toBeLessThan(patchRoute.indexOf('prisma.$transaction'));
  });

  it('uses atomic integer increments for patient deposits', () => {
    const depositStart = source.indexOf("patientsRouter.post('/:id/deposit'");
    const assignmentsStart = source.indexOf('async function serializeAssignments', depositStart);
    const depositRoute = source.slice(depositStart, assignmentsStart);
    expect(depositRoute).toContain('Number.isSafeInteger(amount)');
    expect(depositRoute).toContain('prepaidBalance: { increment: amount }');
    expect(depositRoute).toContain('previousBalance = next - amount');
    expect(depositRoute).not.toContain('prisma.patient.findFirst');
    expect(depositRoute).not.toMatch(/data:\s*\{\s*prepaidBalance:\s*next\s*\}/);
  });

  it('rejects zero, negative and non-finite patient deposits at the API boundary', () => {
    expect(source).toContain('Number.isSafeInteger(amount)');
    expect(source).toContain("requirePermission('billing.write')");
  });
});


describe('patient route tenant and staffing authorization', () => {
  it('scopes idempotency replay to the active clinic and preserves globally owned keys', () => {
    const start = source.indexOf("patientsRouter.post('/',");
    const end = source.indexOf("patientsRouter.patch('/:id'", start);
    const route = source.slice(start, end);
    expect(route).toContain('where:{id:r.resultId,clinicId}');
    expect(route).toContain('IDEMPOTENCY_KEY_SCOPE_CONFLICT');
    expect(route).toContain("if(!prior)return res.status(409)");
    expect(route).not.toContain('findUnique({where:{id:r.resultId}');
    const replayStart = route.indexOf("if(r.status==='exists')");
    const replayEnd = route.indexOf('const existing=body.id', replayStart);
    const replay = route.slice(replayStart, replayEnd);
    expect(replay).not.toContain('deleteIdempotencyKey(idempotencyKey)');
    // The handler still releases its own incomplete reservation on failure.
    expect(route).toContain('if(idempotencyKey&&!completed)await deleteIdempotencyKey(idempotencyKey).catch');
  });

  it('requires staff.write rather than patient.write to add or revoke patient assignments', () => {
    expect(source).toContain("patientsRouter.post('/:id/assignments',requirePermission('staff.write')");
    expect(source).toContain("patientsRouter.delete('/:id/assignments/:assignmentId',requirePermission('staff.write')");
    expect(source).not.toContain("patientsRouter.post('/:id/assignments',requirePermission('patient.write')");
    expect(source).not.toContain("patientsRouter.delete('/:id/assignments/:assignmentId',requirePermission('patient.write')");
  });

  it('binds assignment revocation to the route patient as well as the clinic', () => {
    const routeStart = source.indexOf("patientsRouter.delete('/:id/assignments/:assignmentId'");
    const routeEnd = source.indexOf('\n', routeStart);
    const route = source.slice(routeStart, routeEnd);
    expect(route).toContain('revokePatientAssignment({clinicId:s.clinicId,patientId:s.patientId,assignmentId:req.params.assignmentId})');
  });
});
