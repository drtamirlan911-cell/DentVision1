import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('medical lab branch isolation contract', () => {
  const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/lab/medicalLab.routes.ts'), 'utf8');

  it('checks branch membership for clinic medical-lab orders', () => {
    expect(source).toContain("from '../../lib/clinicBranchAccess.js'");
    expect(source).toContain('await resolveClinicBranchAccess({');
    expect(source).toContain('requestedBranchId: requestedBranchId || undefined');
    expect(source).toContain("access.roleScope === 'ORGANIZATION'");
    expect(source).toContain("const organizationWide = access.roleScope === 'ORGANIZATION' && access.branchId === null");
    expect(source).toContain('if (!organizationWide && !branchIds.length) return false;');
    expect(source).toContain('const orderBranchId = order.clinicBranchId || patient.branchId');
    expect(source).toContain('o."clinicId" = $1');
    expect(source).not.toContain('o."clinicId" = ${args.length}');
    expect(source).toContain('o."labId" = $1');
    expect(source).not.toContain('o."labId" = ${args.length}');
    expect(source).toContain('o."clinicBranchId" = ANY($${allowedBranchesParam}::text[])');
    expect(source).toContain('o."clinicBranchId" IS NULL');
    const branchPlaceholderDeclaration = "const patientBranchPlaceholder = " + "'" + String.fromCharCode(36) + "'" + " + String(allowedBranchesParam);";
    expect(source).toContain(branchPlaceholderDeclaration);
    expect(source).not.toContain('p."branchId" = ANY(${allowedBranchesParam}::text[])');
    expect(source).toContain('const branchInput = {');
    expect(source).toContain('requestedBranchId: requestedBranchId || undefined');
    expect(source).toContain('allowUnselectedBranchList: true');
    expect(source).toContain("permissionsSatisfy(new Set(permissionPolicy.permissions), 'lab.read')");
    expect(source).toContain("requirePermission('patient.read', 'lab.write')");
    expect(source).toContain("async function requireMedicalLabOrderReadContext(req: AuthRequest, res: Response, next: NextFunction)");
    expect(source).toContain("!permissionPolicy.denied.includes('billing.read')");
    expect(source).toContain('partnerPriceMinorSnapshot: canReadFinancialDetails');
    expect(source).toContain("const canReadFinance = capabilities.includes('finance.read')");
    expect(source).toContain("const canReadDirectCustomerIdentity = capabilities.includes('intake.read')");
    expect(source).toContain("...(!canReadDirectCustomerIdentity ? {");
    expect(source).not.toContain('const branchIds = (req.user?.branchIds ?? []).filter(Boolean)');
  });

  it('keeps optional medical-lab order filters bound after the tenant scope parameter', () => {
    expect(source).toContain('o."patientId" = $${args.length}');
    expect(source).toContain('o."treatmentCaseId" = $${args.length}');
    expect(source).toContain('o."status" = $${args.length}');
  });

  it('blocks creation from patients outside the selected active clinic branch', () => {
    expect(source).toContain('branchAccess.allowedBranchIds.includes(clinicBranchId)');
    expect(source).toContain('MEDICAL_LAB_PATIENT_BRANCH_MISMATCH');
  });


  it('uses the canonical Clinic.id → Organization.id resolver for clinic-scoped access', () => {
    expect(source).toContain("import { assertClinicOrgAccess, resolveOrganizationIdForClinic } from '../../lib/orgContext.js';");
    // A direct-origin laboratory order has no clinic tenant and must never
    // become visible through a retained clinic membership.
    expect(source).toContain('if (!order.clinicId || !user?.id || user.clinicId !== order.clinicId) return false;');
    expect(source).toContain('assertClinicOrgAccess(req.user!, clinicId)');
    expect(source).not.toContain('if (!write && order.clinicId) return assertClinicOrgAccess(user!, order.clinicId)');
    expect(source).not.toContain('assertOrgAccess(user!, order.clinicId)');
    expect(source).not.toContain('assertOrgAccess(req.user!, clinicId)');
  });

  it('uses the unique authenticated branch assignment when no branch is explicitly selected', () => {
    const start = source.indexOf('async function resolveActiveMedicalLabBranchId');
    const end = source.indexOf('async function resolveDefaultMedicalLabBranchId', start);
    const resolver = source.slice(start, end);
    expect(resolver).toContain('user?.branchId || user?.assignedBranchId');
  });

  it('resolves laboratory scope from the original organization entity id', () => {
    expect(source).toContain('organizationOriginalId ||');
  });

  it('exposes the team directory only through the active laboratory staff.read capability', () => {
    expect(source).toContain("medicalLabLifecycleRouter.get('/team'");
    expect(source).toContain("medicalLabRoleAllows(roleKeys, 'staff.read')");
    expect(source).toContain('prisma.laboratoryMember.findMany');
    expect(source).toContain('firstName: member.user.firstName');
    expect(source).toContain('userId: member.userId');
    const teamRoute = source.slice(source.indexOf("medicalLabLifecycleRouter.get('/team'"), source.indexOf("medicalLabLifecycleRouter.get('/finance'"));
    expect(teamRoute).not.toContain('req.query.labId');
    expect(teamRoute).not.toContain('req.body.labId');
    expect(teamRoute).not.toContain('req.body.organizationId');
  });

  it('scopes the team directory to the active laboratory and staff.read role', () => {
    const teamStart = source.indexOf("medicalLabLifecycleRouter.get('/team'");
    const teamEnd = source.indexOf("medicalLabLifecycleRouter.get('/assignment-candidates'", teamStart);
    const teamRoute = source.slice(teamStart, teamEnd);
    expect(teamRoute).toContain("medicalLabRoleAllows(roleKeys, 'staff.read')");
    expect(teamRoute).toContain('await resolveUserPermissionPolicy(req.user.id, organizationId)');
    expect(teamRoute).toContain("permissionPolicy.denied.includes('staff.read')");
    expect(teamRoute).toContain('resolveLaboratoryScopeId(req.user)');
    expect(teamRoute).toContain('resolveMedicalLabTeamAccessScope(roleKeys, activeBranchId)');
    expect(teamRoute).toContain("teamScope.kind === 'branch'");
    expect(teamRoute).toContain('branchMemberships: {');
    expect(teamRoute).toContain('branchId: teamScope.branchId');
    expect(teamRoute).toContain('branch: { is: { active: true, organizationId } }');
    expect(teamRoute).toContain('where: { labId }');
    expect(teamRoute).toContain('include: {');
    expect(teamRoute).not.toContain('resolveMedicalLabOrderAccessScope');
    expect(teamRoute).not.toContain('req.query.labId');
    expect(teamRoute).not.toContain('req.body.labId');
  });

  it('allows Super Admin to read only the selected active medical laboratory roster', () => {
    const teamStart = source.indexOf("medicalLabLifecycleRouter.get('/team'");
    const teamEnd = source.indexOf("medicalLabLifecycleRouter.get('/assignment-candidates'", teamStart);
    const teamRoute = source.slice(teamStart, teamEnd);
    expect(teamRoute).toContain("req.user?.role === 'SUPERADMIN'");
    expect(teamRoute).toContain('id: requestedOrganizationId');
    expect(teamRoute).toContain("type: 'LABORATORY'");
    expect(teamRoute).toContain("originalType: 'Laboratory'");
    expect(teamRoute).toContain("settings.laboratoryType || settings.selfServiceType || '').trim().toUpperCase() !== 'MEDICAL_LAB'");
    expect(teamRoute).toContain('teamScope = { kind: \'organization\' }');
    expect(teamRoute).toContain('active: true');
    expect(teamRoute).toContain("permissionPolicy.denied.includes('staff.read')");
  });

  it('exposes medical-lab finance only through the active laboratory role capabilities', () => {
    expect(source).toContain("medicalLabLifecycleRouter.get('/capabilities'");
    expect(source).toContain("medicalLabLifecycleRouter.get('/finance'");
    expect(source).toContain("medicalLabLifecycleRouter.post('/payouts'");
    expect(source).toContain("requireMedicalLabCapability(req.user, 'finance.read')");
    expect(source).toContain("requireMedicalLabCapability(req.user, 'finance.manage')");
    expect(source).toContain("getOrCreateWallet('PARTNER', labId)");
    expect(source).toContain('getPartnerEconomicsTransparency({');
    expect(source).toContain("vertical: 'MEDICAL_ANALYSIS'");
    expect(source).toContain('partnerId: labId');
    expect(source).toContain("prisma.$transaction(async (tx) =>");
    expect(source).toContain("requestPayout({ ownerType: 'PARTNER', ownerId: labId, amountMinor, idempotencyKey: req.get('Idempotency-Key') || undefined }, tx)");
    expect(source).toContain("action: 'MEDICAL_LAB_PAYOUT_REQUESTED'");
    expect(source).toContain('}, tx);');
    const payoutRoute = source.slice(source.indexOf("medicalLabLifecycleRouter.post('/payouts'"), source.indexOf("medicalLabLifecycleRouter.get('/orders'"));
    expect(payoutRoute).toContain('parseTengeToMinor(rawAmount)');
    expect(payoutRoute).toContain('MEDICAL_LAB_PAYOUT_REQUESTED');
    expect(payoutRoute).not.toContain('req.body.labId');
    expect(payoutRoute).not.toContain('req.body.ownerId');
  });

  it('marks canonical medical-lab owners in the visible team roster', () => {
    const start = source.indexOf("medicalLabLifecycleRouter.get('/team'");
    const end = source.indexOf("medicalLabLifecycleRouter.get('/assignment-candidates'", start);
    const teamRoute = source.slice(start, end);
    expect(teamRoute).toContain("isPartnerOrganizationOwnerRole(assignment.role.key, 'MEDICAL_LAB')");
    expect(teamRoute).toContain('canonicalAssignedUserIds.add(userId)');
    expect(teamRoute).toContain('person: { organizationId, userId: { in: visibleUserIds } }');
    expect(teamRoute).toContain('scopeType: true');
    expect(teamRoute).toContain('scopeId: true');
    const queryStart = teamRoute.indexOf('const canonicalAssignments = await prisma.personRole.findMany');
    const queryEnd = teamRoute.indexOf('for (const assignment of canonicalAssignments)', queryStart);
    const assignmentQuery = teamRoute.slice(queryStart, queryEnd);
    expect(assignmentQuery).not.toContain("scopeType: 'organization'");
    expect(assignmentQuery).not.toContain('scopeId: organizationId');
    expect(teamRoute).toContain("assignment.scopeType === 'organization'");
    expect(teamRoute).toContain('assignment.scopeId === organizationId');
    expect(teamRoute).toContain('canonicalAssignedUserIds.has(member.userId)');
    expect(teamRoute).toContain('canonicalOwnerUserIds.has(member.userId)');
    expect(teamRoute).toContain(": String(member.role).toLowerCase() === 'owner'");
    expect(teamRoute).toContain('role: member.role');
  });


  it('allows Super Admin to inspect only an exact active medical-lab organization roster', () => {
    const start = source.indexOf("medicalLabLifecycleRouter.get('/team'");
    const end = source.indexOf("medicalLabLifecycleRouter.get('/assignment-candidates'", start);
    const teamRoute = source.slice(start, end);
    expect(teamRoute).toContain("req.user?.role === 'SUPERADMIN' && Boolean(requestedOrganizationId)");
    expect(teamRoute).toContain("id: requestedOrganizationId");
    expect(teamRoute).toContain("type: 'LABORATORY'");
    expect(teamRoute).toContain("originalType: 'Laboratory'");
    expect(teamRoute).toContain("settings.laboratoryType || settings.selfServiceType || '').trim().toUpperCase() !== 'MEDICAL_LAB'");
    expect(teamRoute).toContain("requestedOrganizationId !== String(req.user?.organizationId || '').trim()");
    expect(teamRoute).toContain("!isPlatformTarget && teamScope.kind === 'branch'");
  });

});
 + String(allowedBranchesParam);");
    expect(source).toContain("p.branch_id = ANY(${patientBranchPlaceholder}::text[])");
    expect(source).not.toContain('p."branchId" = ANY(${allowedBranchesParam}::text[])');
    expect(source).toContain('const branchInput = {');
    expect(source).toContain('requestedBranchId: requestedBranchId || undefined');
    expect(source).toContain('allowUnselectedBranchList: true');
    expect(source).toContain("permissionsSatisfy(new Set(permissionPolicy.permissions), 'lab.read')");
    expect(source).toContain("requirePermission('patient.read', 'lab.write')");
    expect(source).toContain("async function requireMedicalLabOrderReadContext(req: AuthRequest, res: Response, next: NextFunction)");
    expect(source).toContain("!permissionPolicy.denied.includes('billing.read')");
    expect(source).toContain('partnerPriceMinorSnapshot: canReadFinancialDetails');
    expect(source).toContain("const canReadFinance = capabilities.includes('finance.read')");
    expect(source).toContain("const canReadDirectCustomerIdentity = capabilities.includes('intake.read')");
    expect(source).toContain("...(!canReadDirectCustomerIdentity ? {");
    expect(source).not.toContain('const branchIds = (req.user?.branchIds ?? []).filter(Boolean)');
  });

  it('keeps optional medical-lab order filters bound after the tenant scope parameter', () => {
    expect(source).toContain('o."patientId" = $${args.length}');
    expect(source).toContain('o."treatmentCaseId" = $${args.length}');
    expect(source).toContain('o."status" = $${args.length}');
  });

  it('blocks creation from patients outside the selected active clinic branch', () => {
    expect(source).toContain('branchAccess.allowedBranchIds.includes(clinicBranchId)');
    expect(source).toContain('MEDICAL_LAB_PATIENT_BRANCH_MISMATCH');
  });


  it('uses the canonical Clinic.id → Organization.id resolver for clinic-scoped access', () => {
    expect(source).toContain("import { assertClinicOrgAccess, resolveOrganizationIdForClinic } from '../../lib/orgContext.js';");
    // A direct-origin laboratory order has no clinic tenant and must never
    // become visible through a retained clinic membership.
    expect(source).toContain('if (!order.clinicId || !user?.id || user.clinicId !== order.clinicId) return false;');
    expect(source).toContain('assertClinicOrgAccess(req.user!, clinicId)');
    expect(source).not.toContain('if (!write && order.clinicId) return assertClinicOrgAccess(user!, order.clinicId)');
    expect(source).not.toContain('assertOrgAccess(user!, order.clinicId)');
    expect(source).not.toContain('assertOrgAccess(req.user!, clinicId)');
  });

  it('uses the unique authenticated branch assignment when no branch is explicitly selected', () => {
    const start = source.indexOf('async function resolveActiveMedicalLabBranchId');
    const end = source.indexOf('async function resolveDefaultMedicalLabBranchId', start);
    const resolver = source.slice(start, end);
    expect(resolver).toContain('user?.branchId || user?.assignedBranchId');
  });

  it('resolves laboratory scope from the original organization entity id', () => {
    expect(source).toContain('organizationOriginalId ||');
  });

  it('exposes the team directory only through the active laboratory staff.read capability', () => {
    expect(source).toContain("medicalLabLifecycleRouter.get('/team'");
    expect(source).toContain("medicalLabRoleAllows(roleKeys, 'staff.read')");
    expect(source).toContain('prisma.laboratoryMember.findMany');
    expect(source).toContain('firstName: member.user.firstName');
    expect(source).toContain('userId: member.userId');
    const teamRoute = source.slice(source.indexOf("medicalLabLifecycleRouter.get('/team'"), source.indexOf("medicalLabLifecycleRouter.get('/finance'"));
    expect(teamRoute).not.toContain('req.query.labId');
    expect(teamRoute).not.toContain('req.body.labId');
    expect(teamRoute).not.toContain('req.body.organizationId');
  });

  it('scopes the team directory to the active laboratory and staff.read role', () => {
    const teamStart = source.indexOf("medicalLabLifecycleRouter.get('/team'");
    const teamEnd = source.indexOf("medicalLabLifecycleRouter.get('/assignment-candidates'", teamStart);
    const teamRoute = source.slice(teamStart, teamEnd);
    expect(teamRoute).toContain("medicalLabRoleAllows(roleKeys, 'staff.read')");
    expect(teamRoute).toContain('await resolveUserPermissionPolicy(req.user.id, organizationId)');
    expect(teamRoute).toContain("permissionPolicy.denied.includes('staff.read')");
    expect(teamRoute).toContain('resolveLaboratoryScopeId(req.user)');
    expect(teamRoute).toContain('resolveMedicalLabTeamAccessScope(roleKeys, activeBranchId)');
    expect(teamRoute).toContain("teamScope.kind === 'branch'");
    expect(teamRoute).toContain('branchMemberships: {');
    expect(teamRoute).toContain('branchId: teamScope.branchId');
    expect(teamRoute).toContain('branch: { is: { active: true, organizationId } }');
    expect(teamRoute).toContain('where: { labId }');
    expect(teamRoute).toContain('include: {');
    expect(teamRoute).not.toContain('resolveMedicalLabOrderAccessScope');
    expect(teamRoute).not.toContain('req.query.labId');
    expect(teamRoute).not.toContain('req.body.labId');
  });

  it('allows Super Admin to read only the selected active medical laboratory roster', () => {
    const teamStart = source.indexOf("medicalLabLifecycleRouter.get('/team'");
    const teamEnd = source.indexOf("medicalLabLifecycleRouter.get('/assignment-candidates'", teamStart);
    const teamRoute = source.slice(teamStart, teamEnd);
    expect(teamRoute).toContain("req.user?.role === 'SUPERADMIN'");
    expect(teamRoute).toContain('id: requestedOrganizationId');
    expect(teamRoute).toContain("type: 'LABORATORY'");
    expect(teamRoute).toContain("originalType: 'Laboratory'");
    expect(teamRoute).toContain("settings.laboratoryType || settings.selfServiceType || '').trim().toUpperCase() !== 'MEDICAL_LAB'");
    expect(teamRoute).toContain('teamScope = { kind: \'organization\' }');
    expect(teamRoute).toContain('active: true');
    expect(teamRoute).toContain("permissionPolicy.denied.includes('staff.read')");
  });

  it('exposes medical-lab finance only through the active laboratory role capabilities', () => {
    expect(source).toContain("medicalLabLifecycleRouter.get('/capabilities'");
    expect(source).toContain("medicalLabLifecycleRouter.get('/finance'");
    expect(source).toContain("medicalLabLifecycleRouter.post('/payouts'");
    expect(source).toContain("requireMedicalLabCapability(req.user, 'finance.read')");
    expect(source).toContain("requireMedicalLabCapability(req.user, 'finance.manage')");
    expect(source).toContain("getOrCreateWallet('PARTNER', labId)");
    expect(source).toContain('getPartnerEconomicsTransparency({');
    expect(source).toContain("vertical: 'MEDICAL_ANALYSIS'");
    expect(source).toContain('partnerId: labId');
    expect(source).toContain("prisma.$transaction(async (tx) =>");
    expect(source).toContain("requestPayout({ ownerType: 'PARTNER', ownerId: labId, amountMinor, idempotencyKey: req.get('Idempotency-Key') || undefined }, tx)");
    expect(source).toContain("action: 'MEDICAL_LAB_PAYOUT_REQUESTED'");
    expect(source).toContain('}, tx);');
    const payoutRoute = source.slice(source.indexOf("medicalLabLifecycleRouter.post('/payouts'"), source.indexOf("medicalLabLifecycleRouter.get('/orders'"));
    expect(payoutRoute).toContain('parseTengeToMinor(rawAmount)');
    expect(payoutRoute).toContain('MEDICAL_LAB_PAYOUT_REQUESTED');
    expect(payoutRoute).not.toContain('req.body.labId');
    expect(payoutRoute).not.toContain('req.body.ownerId');
  });

  it('marks canonical medical-lab owners in the visible team roster', () => {
    const start = source.indexOf("medicalLabLifecycleRouter.get('/team'");
    const end = source.indexOf("medicalLabLifecycleRouter.get('/assignment-candidates'", start);
    const teamRoute = source.slice(start, end);
    expect(teamRoute).toContain("isPartnerOrganizationOwnerRole(assignment.role.key, 'MEDICAL_LAB')");
    expect(teamRoute).toContain('canonicalAssignedUserIds.add(userId)');
    expect(teamRoute).toContain('person: { organizationId, userId: { in: visibleUserIds } }');
    expect(teamRoute).toContain('scopeType: true');
    expect(teamRoute).toContain('scopeId: true');
    const queryStart = teamRoute.indexOf('const canonicalAssignments = await prisma.personRole.findMany');
    const queryEnd = teamRoute.indexOf('for (const assignment of canonicalAssignments)', queryStart);
    const assignmentQuery = teamRoute.slice(queryStart, queryEnd);
    expect(assignmentQuery).not.toContain("scopeType: 'organization'");
    expect(assignmentQuery).not.toContain('scopeId: organizationId');
    expect(teamRoute).toContain("assignment.scopeType === 'organization'");
    expect(teamRoute).toContain('assignment.scopeId === organizationId');
    expect(teamRoute).toContain('canonicalAssignedUserIds.has(member.userId)');
    expect(teamRoute).toContain('canonicalOwnerUserIds.has(member.userId)');
    expect(teamRoute).toContain(": String(member.role).toLowerCase() === 'owner'");
    expect(teamRoute).toContain('role: member.role');
  });


  it('allows Super Admin to inspect only an exact active medical-lab organization roster', () => {
    const start = source.indexOf("medicalLabLifecycleRouter.get('/team'");
    const end = source.indexOf("medicalLabLifecycleRouter.get('/assignment-candidates'", start);
    const teamRoute = source.slice(start, end);
    expect(teamRoute).toContain("req.user?.role === 'SUPERADMIN' && Boolean(requestedOrganizationId)");
    expect(teamRoute).toContain("id: requestedOrganizationId");
    expect(teamRoute).toContain("type: 'LABORATORY'");
    expect(teamRoute).toContain("originalType: 'Laboratory'");
    expect(teamRoute).toContain("settings.laboratoryType || settings.selfServiceType || '').trim().toUpperCase() !== 'MEDICAL_LAB'");
    expect(teamRoute).toContain("requestedOrganizationId !== String(req.user?.organizationId || '').trim()");
    expect(teamRoute).toContain("!isPlatformTarget && teamScope.kind === 'branch'");
  });

});
