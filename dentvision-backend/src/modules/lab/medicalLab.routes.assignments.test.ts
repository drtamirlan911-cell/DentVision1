import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const routes = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/lab/medicalLab.routes.ts'),
  'utf8',
);
const partnerVerification = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/partner-network/partnerReferralVerification.ts'),
  'utf8',
);
const partnerReferralAccess = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/partner-network/partnerReferralAccess.ts'),
  'utf8',
);
const migration = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261204100000_medical_lab_order_assignments/migration.sql'),
  'utf8',
);

describe('medical laboratory assigned-work authorization contract', () => {
  it('does not grant order access from laboratory membership alone', () => {
    const access = routes.slice(
      routes.indexOf('async function canAccessOrder'),
      routes.indexOf('async function recordEvent'),
    );
    expect(access).toContain('resolveMedicalLabOrderAccessScope(roleKeys, activeBranchId)');
    expect(access).toContain("if (scope.kind === 'organization') return true");
    expect(access).toContain("if (scope.kind === 'branch') return order.laboratoryBranchId === scope.branchId");
    expect(access).toContain("if (scope.kind === 'assigned')");
    expect(access).toContain('hasMedicalLabOrderAssignment(order.id, order.labId, user.id, scope.assignmentRoles, write)');
    expect(access).not.toContain('return Boolean(order.labId && (await resolveLaboratoryScopeId(user)) === order.labId)');
  });

  it('filters the laboratory order list by active branch or active user assignment', () => {
    const listStart = routes.indexOf("medicalLabLifecycleRouter.get('/orders'");
    const listEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders'", listStart);
    const listRoute = routes.slice(listStart, listEnd);
    expect(listRoute).toContain('resolveActiveMedicalLabBranchId(req.user, labId)');
    expect(listRoute).toContain('o."laboratoryBranchId"');
    expect(listRoute).toContain('"medical_lab_order_assignments"');
    expect(listRoute).toContain('assignment."assigneeUserId"');
    expect(listRoute).toContain("assignment." + '"status" = \'active\'');
    expect(listRoute).toContain('assignment."assignmentRole" = ANY(');
    expect(listRoute).toContain('o."laboratoryBranchId" = $');
    expect(listRoute).toContain('assignment."assigneeUserId" = $');
    expect(listRoute).toContain('assignment."assignmentRole" = ANY($');
    expect(listRoute).toContain("scope.assignmentRoles.includes('validator')");
    expect(listRoute).toContain('NOT EXISTS');
    expect(listRoute).toContain('authored_test."metadata" ->> \'resultEnteredByUserId\'');
    expect(listRoute).not.toContain('assignment."assigneeUserId" = ${assigneeParameter}');
    expect(listRoute).not.toContain('assignment."assignmentRole" = ANY(${rolesParameter}::text[])');
  });

  it('offers only specialists with the matching organization-scoped canonical role', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.get('/assignment-candidates'");
    const end = routes.indexOf('async function canAccessOrder', start);
    const route = routes.slice(start, end);
    expect(route).toContain("canManageMedicalLabOrderAssignments(req.user)");
    expect(route).toContain("role: { key: roleKey }");
    expect(route).toContain("scopeType: 'organization'");
    expect(route).toContain('scopeId: organization.id');
    expect(route).toContain('person: { organizationId: organization.id, userId: { not: null } }');
  });

  it('validates the target role and stage before creating an assignment', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/assignments'");
    const end = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/assignments/:assignmentId/revoke'", start);
    const route = routes.slice(start, end);
    expect(route).toContain("requireMedicalLabCapability(req.user, 'order.assign')");
    expect(route).not.toContain("medicalLabRoleAllows(roleKeys, 'order.assign')");
    expect(route).toContain("role: { key: expectedRoleKey }");
    expect(route).toContain("assignmentRole === 'validator'");
    expect(route).toContain("qualityControl.decision !== 'passed'");
    expect(route).toContain("String(qualityControl.performedByUserId) === assigneeUserId");
    expect(route).toContain("String(qc.performedByUserId) === assigneeUserId");
    expect(route).toContain("MEDICAL_LAB_VALIDATOR_SELF_QC");
    expect(route).toContain("MEDICAL_LAB_VALIDATOR_SELF_AUTHORED_RESULT");
    expect(route).toContain('"metadata" ->> \'resultEnteredByUserId\'');
    expect(route).toContain('lockedAuthoredResults');
    expect(route.indexOf('lockedAuthoredResults')).toBeGreaterThan(route.indexOf('FOR UPDATE'));
    expect(route).toContain("Валидатор не может быть назначен на результат");
    expect(route).toContain("locked[0].status !== 'verified'");
    expect(route).toContain('await prisma.$transaction');
    expect(route).toContain(`SET "status"='revoked'`);
    expect(route).toContain('INSERT INTO "medical_lab_order_assignments"');
    expect(route).toContain("action: 'MEDICAL_LAB_ORDER_ASSIGNED'");
    expect(route).toContain("publish('medicalLabOrder.assigned'");
    expect(route).toContain("action: 'MEDICAL_LAB_ORDER_ASSIGNED'");
    expect(route).toContain('details: { assignmentId: assignment.id, assignmentRole, assigneeUserId }');
    expect(route).toContain('}, tx);');
    expect(route).toContain('if (assignmentChanged)');

  });

  it('does not allow the generic status endpoint to bypass protected result release endpoints', () => {
    const statusStart = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/status'");
    const statusEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/results'", statusStart);
    const statusRoute = routes.slice(statusStart, statusEnd);
    expect(statusRoute).toContain("if (next === 'result_ready' || next === 'verified')");
    expect(statusRoute).toContain('LAB_RESULT_RELEASE_WORKFLOW_REQUIRED');
  });

  it('requires an active personal assignment at the release and interpretation write endpoints', () => {
    const verifyStart = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/verify'");
    const verifyEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/interpretation'", verifyStart);
    const verifyRoute = routes.slice(verifyStart, verifyEnd);
    expect(verifyRoute).toContain("hasMedicalLabOrderAssignment(order.id, order.labId, req.user!.id, ['validator'], true)");
    expect(verifyRoute).toContain('MEDICAL_LAB_VALIDATOR_ASSIGNMENT_REQUIRED');

    const interpretationStart = verifyEnd;
    const interpretationEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/specimens'", interpretationStart);
    const interpretationRoute = routes.slice(interpretationStart, interpretationEnd);
    expect(interpretationRoute).toContain("hasMedicalLabOrderAssignment(order.id, order.labId, req.user!.id, ['doctor'], true)");
    expect(interpretationRoute).toContain('MEDICAL_LAB_DOCTOR_ASSIGNMENT_REQUIRED');
  });

  it('serializes result entry, review and assignment revocation on the order row', () => {
    const resultStart = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/results'");
    const resultEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/quality-control'", resultStart);
    const resultRoute = routes.slice(resultStart, resultEnd);
    expect(resultRoute).toContain('SELECT "status" FROM "medical_lab_orders" WHERE "id"=$1 AND "labId"=$2 FOR UPDATE');
    expect(resultRoute).toContain('WHERE "orderId"=$1 ORDER BY "createdAt" ASC FOR UPDATE');

    const verifyStart = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/verify'");
    const verifyEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/interpretation'", verifyStart);
    const verifyRoute = routes.slice(verifyStart, verifyEnd);
    const verifyOrderLock = verifyRoute.indexOf('SELECT "status","metadata" FROM "medical_lab_orders"');
    const verifyAssignmentLock = verifyRoute.indexOf('SELECT "id" FROM "medical_lab_order_assignments"');
    expect(verifyOrderLock).toBeGreaterThanOrEqual(0);
    expect(verifyAssignmentLock).toBeGreaterThan(verifyOrderLock);
    expect(verifyRoute.slice(verifyAssignmentLock)).toContain('FOR UPDATE');
    expect(verifyRoute).toContain('if (completed !== 1)');

    const interpretationStart = verifyEnd;
    const interpretationEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/assignments'", interpretationStart);
    const interpretationRoute = routes.slice(interpretationStart, interpretationEnd);
    const interpretationOrderLock = interpretationRoute.indexOf('SELECT "status","interpretation" FROM "medical_lab_orders"');
    const interpretationAssignmentLock = interpretationRoute.indexOf('SELECT "id" FROM "medical_lab_order_assignments"');
    expect(interpretationOrderLock).toBeGreaterThanOrEqual(0);
    expect(interpretationAssignmentLock).toBeGreaterThan(interpretationOrderLock);
    expect(interpretationRoute.slice(interpretationAssignmentLock)).toContain('FOR UPDATE');
    expect(interpretationRoute).toContain('if (completed !== 1)');
  });

  it('rechecks an existing QC decision under the order lock before updating it', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/quality-control'");
    const end = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/verify'", start);
    const route = routes.slice(start, end);
    const lock = route.indexOf('SELECT "id","status","metadata" FROM "medical_lab_orders"');
    const guard = route.indexOf('lockedPreviousQualityControl.performedAt');
    const update = route.indexOf('UPDATE "medical_lab_orders"');
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(guard).toBeGreaterThan(lock);
    expect(guard).toBeLessThan(update);
    expect(route).toContain('MEDICAL_LAB_QC_ALREADY_RECORDED');
  });

  it('revokes by order, laboratory and assignment identity without deleting history', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/assignments/:assignmentId/revoke'");
    const end = routes.indexOf('async function recordEvent', start);
    const route = routes.slice(start, end);
    expect(route).toContain('"orderId"=$4 AND "labId"=$5 AND "status"=\'active\'');
    expect(route).toContain(`SET "status"='revoked'`);
    expect(route).toContain("action: 'MEDICAL_LAB_ORDER_ASSIGNMENT_REVOKED'");
    expect(route).toContain('}, tx);');
    expect(route).toContain('const rows = await prisma.$transaction(async (tx) =>');
    expect(route).toContain('canManageMedicalLabOrderAssignments(req.user)');
    expect(route).toContain('canManageMedicalLabOrderAssignments(req.user)');
    expect(route).toContain('canAccessOrder(req.user!, order, true)');
    expect(route).not.toContain('DELETE FROM "medical_lab_order_assignments"');
  });

  it('marks assigned review work completed when the reviewer releases or interprets the result', () => {
    expect(routes).toContain(`SET "status"='completed',"completedAt"=CURRENT_TIMESTAMP`);
    expect(routes).toContain(`"assignmentRole"='validator'`);
    expect(routes).toContain(`"assignmentRole"='doctor'`);
    expect(routes).toContain('"completedByUserId"=$1');
  });

  it('revokes the previous validator assignment when a result is returned for rework', () => {
    const statusStart = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/status'");
    const statusEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/results'", statusStart);
    const statusRoute = routes.slice(statusStart, statusEnd);
    const reworkStart = statusRoute.indexOf("else if (next === 'processing' && order.status === 'result_ready')");
    const reworkEnd = statusRoute.indexOf("if (changed !== 1)", reworkStart);
    const rework = statusRoute.slice(reworkStart, reworkEnd);

    expect(rework).toContain('medical_lab_order_assignments');
    expect(rework).toContain("\"assignmentRole\"='validator'");
    expect(rework).toContain("\"status\"='revoked'");
    expect(rework).toContain('FOR UPDATE');
    expect(rework).toContain("action: 'MEDICAL_LAB_ORDER_ASSIGNMENT_REVOKED'");
    expect(rework).toContain("reason: 'rework'");
    expect(statusRoute).toContain("publish('medicalLabOrder.assignment_revoked'");
    expect(statusRoute).not.toContain('DELETE FROM "medical_lab_order_assignments"');
  });

  it('requires verified organizations and an active scoped partner assignment before sharing clinic patient data with a medical lab', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders'");
    const end = routes.indexOf("medicalLabLifecycleRouter.get('/orders/:id'", start);
    const route = routes.slice(start, end);

    expect(route).toContain('validatePartnerReferralAssignment({');
    expect(route).toContain('partnerAssignment.ok === false');
    expect(route).toContain('partnerAssignment.partnerConnectionId');
    expect(route).toContain('partnerAssignment.partnerWorkLocationId');
    expect(route).toContain('partnerAssignment.partnerServiceMappingId');
    expect(route).toContain('MEDICAL_LAB_PARTNER_ASSIGNMENT_REQUIRED');
    expect(partnerReferralAccess).toContain('canExchangeClinicalReferralData(clinicOrganization.settings)');
    expect(partnerReferralAccess).toContain('canExchangeClinicalReferralData(partnerOrganization.settings)');
    expect(partnerReferralAccess).toContain("connection.status !== 'ACTIVE'");
    expect(partnerReferralAccess).toContain("publicationStatus: 'VERIFIED'");
    expect(partnerReferralAccess).toContain("hostApprovalStatus: 'APPROVED'");

    expect(partnerVerification).toContain('ACTIVE_VERIFIED');
    expect(partnerVerification).toContain("verification === 'APPROVED'");
    expect(partnerVerification).toContain('ecosystemVisible === true');
  });

  it('creates a distinct laboratory branch scope and a durable, single-active-role assignment history', () => {
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "laboratoryBranchId" TEXT');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS "medical_lab_order_assignments"');
    expect(migration).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "medical_lab_order_assignments_one_active_role_idx"');
    expect(migration).toContain('WHERE "status" = \'active\'');
    expect(migration).toContain('"status" IN (\'active\',\'revoked\',\'completed\')');
    expect(migration).toContain('"completedAt" TIMESTAMP(3)');
  });
 
  it('offers only specialists with the matching organization-scoped canonical role', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.get('/assignment-candidates'");
    const end = routes.indexOf('async function canAccessOrder', start);
    const route = routes.slice(start, end);
    expect(route).toContain("canManageMedicalLabOrderAssignments(req.user)");
    expect(route).toContain("role: { key: roleKey }");
    expect(route).toContain("scopeType: 'organization'");
    expect(route).toContain('scopeId: organization.id');
    expect(route).toContain('person: { organizationId: organization.id, userId: { not: null } }');
  });

  it('validates the target role and stage before creating an assignment', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/assignments'");
    const end = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/assignments/:assignmentId/revoke'", start);
    const route = routes.slice(start, end);
    expect(route).toContain("requireMedicalLabCapability(req.user, 'order.assign')");
    expect(route).not.toContain("medicalLabRoleAllows(roleKeys, 'order.assign')");
    expect(route).toContain("role: { key: expectedRoleKey }");
    expect(route).toContain("assignmentRole === 'validator'");
    expect(route).toContain("qualityControl.decision !== 'passed'");
    expect(route).toContain("String(qualityControl.performedByUserId) === assigneeUserId");
    expect(route).toContain("String(qc.performedByUserId) === assigneeUserId");
    expect(route).toContain("MEDICAL_LAB_VALIDATOR_SELF_QC");
    expect(route).toContain("Валидатор не может быть назначен на результат");
    expect(route).toContain("locked[0].status !== 'verified'");
    expect(route).toContain('await prisma.$transaction');
    expect(route).toContain(`SET "status"='revoked'`);
    expect(route).toContain('INSERT INTO "medical_lab_order_assignments"');
    expect(route).toContain("action: 'MEDICAL_LAB_ORDER_ASSIGNED'");
    expect(route).toContain("publish('medicalLabOrder.assigned'");
    expect(route).toContain("action: 'MEDICAL_LAB_ORDER_ASSIGNED'");
    expect(route).toContain('details: { assignmentId: assignment.id, assignmentRole, assigneeUserId }');
    expect(route).toContain('}, tx);');
    expect(route).toContain('if (assignmentChanged)');

  });

  it('does not allow the generic status endpoint to bypass protected result release endpoints', () => {
    const statusStart = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/status'");
    const statusEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/results'", statusStart);
    const statusRoute = routes.slice(statusStart, statusEnd);
    expect(statusRoute).toContain("if (next === 'result_ready' || next === 'verified')");
    expect(statusRoute).toContain('LAB_RESULT_RELEASE_WORKFLOW_REQUIRED');
  });

  it('requires an active personal assignment at the release and interpretation write endpoints', () => {
    const verifyStart = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/verify'");
    const verifyEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/interpretation'", verifyStart);
    const verifyRoute = routes.slice(verifyStart, verifyEnd);
    expect(verifyRoute).toContain("hasMedicalLabOrderAssignment(order.id, order.labId, req.user!.id, ['validator'], true)");
    expect(verifyRoute).toContain('MEDICAL_LAB_VALIDATOR_ASSIGNMENT_REQUIRED');

    const interpretationStart = verifyEnd;
    const interpretationEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/specimens'", interpretationStart);
    const interpretationRoute = routes.slice(interpretationStart, interpretationEnd);
    expect(interpretationRoute).toContain("hasMedicalLabOrderAssignment(order.id, order.labId, req.user!.id, ['doctor'], true)");
    expect(interpretationRoute).toContain('MEDICAL_LAB_DOCTOR_ASSIGNMENT_REQUIRED');
  });

  it('serializes result entry, review and assignment revocation on the order row', () => {
    const resultStart = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/results'");
    const resultEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/quality-control'", resultStart);
    const resultRoute = routes.slice(resultStart, resultEnd);
    expect(resultRoute).toContain('SELECT "status" FROM "medical_lab_orders" WHERE "id"=$1 AND "labId"=$2 FOR UPDATE');
    expect(resultRoute).toContain('WHERE "orderId"=$1 ORDER BY "createdAt" ASC FOR UPDATE');

    const verifyStart = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/verify'");
    const verifyEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/interpretation'", verifyStart);
    const verifyRoute = routes.slice(verifyStart, verifyEnd);
    const verifyOrderLock = verifyRoute.indexOf('SELECT "status","metadata" FROM "medical_lab_orders"');
    const verifyAssignmentLock = verifyRoute.indexOf('SELECT "id" FROM "medical_lab_order_assignments"');
    expect(verifyOrderLock).toBeGreaterThanOrEqual(0);
    expect(verifyAssignmentLock).toBeGreaterThan(verifyOrderLock);
    expect(verifyRoute.slice(verifyAssignmentLock)).toContain('FOR UPDATE');
    expect(verifyRoute).toContain('if (completed !== 1)');

    const interpretationStart = verifyEnd;
    const interpretationEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/assignments'", interpretationStart);
    const interpretationRoute = routes.slice(interpretationStart, interpretationEnd);
    const interpretationOrderLock = interpretationRoute.indexOf('SELECT "status","interpretation" FROM "medical_lab_orders"');
    const interpretationAssignmentLock = interpretationRoute.indexOf('SELECT "id" FROM "medical_lab_order_assignments"');
    expect(interpretationOrderLock).toBeGreaterThanOrEqual(0);
    expect(interpretationAssignmentLock).toBeGreaterThan(interpretationOrderLock);
    expect(interpretationRoute.slice(interpretationAssignmentLock)).toContain('FOR UPDATE');
    expect(interpretationRoute).toContain('if (completed !== 1)');
  });

  it('rechecks an existing QC decision under the order lock before updating it', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/quality-control'");
    const end = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/verify'", start);
    const route = routes.slice(start, end);
    const lock = route.indexOf('SELECT "id","status","metadata" FROM "medical_lab_orders"');
    const guard = route.indexOf('lockedPreviousQualityControl.performedAt');
    const update = route.indexOf('UPDATE "medical_lab_orders"');
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(guard).toBeGreaterThan(lock);
    expect(guard).toBeLessThan(update);
    expect(route).toContain('MEDICAL_LAB_QC_ALREADY_RECORDED');
  });

  it('revokes by order, laboratory and assignment identity without deleting history', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/assignments/:assignmentId/revoke'");
    const end = routes.indexOf('async function recordEvent', start);
    const route = routes.slice(start, end);
    expect(route).toContain('"orderId"=$4 AND "labId"=$5 AND "status"=\'active\'');
    expect(route).toContain(`SET "status"='revoked'`);
    expect(route).toContain("action: 'MEDICAL_LAB_ORDER_ASSIGNMENT_REVOKED'");
    expect(route).toContain('}, tx);');
    expect(route).toContain('const rows = await prisma.$transaction(async (tx) =>');

    expect(route).not.toContain('DELETE FROM "medical_lab_order_assignments"');
  });

  it('marks assigned review work completed when the reviewer releases or interprets the result', () => {
    expect(routes).toContain(`SET "status"='completed',"completedAt"=CURRENT_TIMESTAMP`);
    expect(routes).toContain(`"assignmentRole"='validator'`);
    expect(routes).toContain(`"assignmentRole"='doctor'`);
    expect(routes).toContain('"completedByUserId"=$1');
  });

  it('creates a distinct laboratory branch scope and a durable, single-active-role assignment history', () => {
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "laboratoryBranchId" TEXT');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS "medical_lab_order_assignments"');
    expect(migration).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "medical_lab_order_assignments_one_active_role_idx"');
    expect(migration).toContain('WHERE "status" = \'active\'');
    expect(migration).toContain('"status" IN (\'active\',\'revoked\',\'completed\')');
    expect(migration).toContain('"completedAt" TIMESTAMP(3)');
  });
});
