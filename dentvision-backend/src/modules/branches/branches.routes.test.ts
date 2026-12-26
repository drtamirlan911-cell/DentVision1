import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('branch route authorization contract', () => {
  const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/branches/branches.routes.ts'), 'utf8');
  it('uses organization-aware branch persistence fields', () => {
    expect(source).toContain('organization_id'); expect(source).toContain('clinic_id'); expect(source).toContain('organizationId');
  });
  it('resolves a unique legacy partner entity ID to the canonical Organization before listing branches', () => {
    const start = source.indexOf("branchesRouter.get('/',");
    const end = source.indexOf("branchesRouter.", start + 1);
    const route = source.slice(start, end);
    expect(route).toContain('prisma.organization.findUnique({');
    expect(route).toContain('where: { originalId: organizationId, archivedAt: null }');
    expect(route).toContain('if (legacyOrganizations.length > 1)');
    expect(route).toContain('organizationMembership(req.user!.id, resolvedOrganizationId)');
    expect(route).toContain('resolveUserPermissions(req.user!.id, resolvedOrganizationId, roleKey)');
    expect(route).toContain('"organization_id" = ${resolvedOrganizationId}');
    expect(route).toContain('AND (${canReadAllBranches} OR "id" = ANY(${assignedBranchIds}::text[]))');
  });

  it('resolves restricted branch directory access from live assignments, not stale JWT claims', () => {
    const start = source.indexOf("branchesRouter.get('/',");
    const end = source.indexOf("branchesRouter.post('/',", start);
    const route = source.slice(start, end);
    expect(route).toContain('organizationPerson(req.user!.id, resolvedOrganizationId)');
    expect(route).toContain('FROM "branch_members" bm');
    expect(route).toContain('bm."active" = true');
    expect(route).toContain('b."organization_id" = ${resolvedOrganizationId}');
    expect(route).toContain('b."active" = true');
    expect(route).toContain('ANY(${assignedBranchIds}::text[])');
    expect(route).not.toContain('req.user?.branchIds');
  });
  it('routes mutations through the shared branch authorization layer', () => {
    expect(source).toContain("from '../../lib/branchAuthorization.js'");
    expect(source).toContain('authorizeMemberBranch'); expect(source).toContain('mutation = false');
  });
  it('keeps platform governance roles out of organization branch administration', () => {
    expect(source).toContain("if (normalized.startsWith('platform_')) return false");
    expect(source).toContain("return ['owner', 'org_owner', 'admin', 'org_admin'].includes(normalized)");
    expect(source).toContain("String(member.role_key || '').toLowerCase().startsWith('platform_')");
  });
  it('normalizes dotted organization owner/admin aliases but excludes platform aliases', () => {
    expect(source).toContain("const normalized = String(role || '').trim().toLowerCase().replace(/\\./g, '_')");
    expect(source).toContain("if (normalized.startsWith('platform_')) return false");
    expect(source).toContain("|| /_(owner|admin)$/.test(normalized)");
  });

  it('applies effective staff permissions to legacy clinic branch reads and writes', () => {
    expect(source).toContain('const permissionScopeId = resolvedOrganizationId ?? `legacy:${clinicId}`');
    expect(source).toContain('resolveUserPermissions(req.user!.id, permissionScopeId, member.role)');
    expect(source).toContain("['OWNER', 'ADMIN'].includes(member.role)");
    expect(source).toContain("clinicPermissions.has('staff.read')");
    expect(source).toContain("clinicPermissions.has('staff.write')");
    expect(source).toContain("clinicPermissions.has('staff.manage')");
    expect(source).toContain('canReadAllClinicBranches');
  });
  it('uses an isolated synthetic scope for legacy clinics without an organization', () => {
    expect(source).toContain("const expectedOrganizationId = clinicOrganizationId ?? `legacy:${clinicId}`");
    expect(source).toContain('resolveUserPermissions(userId, expectedOrganizationId, member.role)');
    expect(source).toContain("const permissionScopeId = resolvedOrganizationId ?? `legacy:${clinicId}`");
    expect(source).not.toContain('resolveUserPermissions(req.user!.id, resolvedOrganizationId, member.role)');
  });
  it('requires effective billing.read for branch billing quotes', () => {
    expect(source).toContain("billingPermissions.has('billing.read')");
    expect(source).toContain('Нет эффективного разрешения billing.read');
  });
  it('aligns partner branch directory visibility with canonical organization role scope', () => {
    expect(source).toContain("effectivePermissions.has('staff.read')");
    expect(source).toContain('scopedRoleKeys.some(isOrganizationWidePartnerRoleKey)');
    expect(source).toContain('hasOrganizationManagerRole ? hasStaffRead : hasOrganizationScopeRole');
    expect(source).toContain('canReadAllBranches} OR "id" = ANY');
    expect(source).toContain('assignedBranchIds');
  });
  it('keeps explicit clinic directory resolution inside the route error boundary', () => {
    const start = source.indexOf("branchesRouter.get('/',");
    const end = source.indexOf("branchesRouter.post('/',", start);
    const route = source.slice(start, end);
    expect(route.indexOf('try {')).toBeLessThan(route.indexOf('resolveOrganizationIdForClinic(clinicId)'));
  });

  it('allows retained members to be disabled or unassigned after role offboarding', () => {
    const syncStart = source.indexOf('async function syncClinicBranchAssignment');
    const syncEnd = source.indexOf('return prisma.$transaction', syncStart);
    const sync = source.slice(syncStart, syncEnd);
    expect(syncStart).toBeGreaterThanOrEqual(0);
    expect(sync).toContain('const person = organizationId');
    expect(sync).toContain('active\n        ? await organizationPerson(userId, organizationId)');
    expect(sync).toContain(': await retainedOrganizationPerson(userId, organizationId)');

    const statusStart = source.indexOf("branchesRouter.patch('/:id/members/:userId/status'");
    const statusEnd = source.indexOf("branchesRouter.delete('/:id/members/:userId'", statusStart);
    const status = source.slice(statusStart, statusEnd);
    expect(status).toContain('const targetPerson = active');
    expect(status).toContain('? await organizationPerson(userId, canonicalClinicId)');
    expect(status).toContain('await retainedOrganizationPerson(userId, canonicalClinicId)');
    expect(status).toContain('const person=active');
    expect(status).toContain('? await organizationPerson(userId,branch.organization_id)');
    expect(status).toContain('await retainedOrganizationPerson(userId,branch.organization_id)');

    const deleteStart = source.indexOf("branchesRouter.delete('/:id/members/:userId'");
    const deleteEnd = source.indexOf("branchesRouter.post('/:id/default'", deleteStart);
    expect(source.slice(deleteStart, deleteEnd)).toContain('retainedOrganizationPerson(userId,branch.organization_id)');
  });

  it('constrains canonical clinic and partner roster rows to the exact Person organization', () => {
    expect(source).toContain('p."organization_id" = ${canonicalClinicId}');
    expect(source).toContain('p."organization_id" = ${branch.organization_id}');
  });

  it('normalizes clinicId-only branch creation to canonical Organization authorization', () => {
    const start = source.indexOf("branchesRouter.post('/',");
    const end = source.indexOf("branchesRouter.patch('/:id'", start);
    const route = source.slice(start, end);
    expect(route).toContain("organizationId = (await resolveOrganizationIdForClinic(clinicId)) || ''");
    expect(route).toContain('const authz = targetClinicId');
    expect(route).toContain('authorizeMemberBranch(req.user!.id, targetClinicId, candidateBranch, true');
    const canonicalStart = route.indexOf('if (organizationId) {');
    const legacyStart = route.indexOf('const member = await membership(req.user!.id, clinicId)', canonicalStart);
    const canonicalRoute = route.slice(canonicalStart, legacyStart);
    expect(canonicalRoute).not.toContain('const member = await membership(req.user!.id, clinicId)');
  });

  it('checks clinic branch codes across canonical and legacy ownership rows', () => {
    expect(source).toContain('clinicId?: string | null');
    expect(source).toContain('"organization_id" = ${organizationId || null}');
    expect(source).toContain('"clinic_id" = ${clinicId || null}');
    expect(source).toContain('branchCodeTaken(branch.organization_id, nextCode, branchId, branch.clinic_id)');
  });

  it('uses the canonical Clinic resolver for clinic branch routes instead of ClinicMember-only authorization', () => {
    expect(source).toContain("import { resolveClinicBranchAccess } from '../../lib/clinicBranchAccess.js'");
    expect(source).toContain('requestedBranchId: branch.id');
    expect(source).toContain('allowInactiveBranchForManager: true');
    expect(source).toContain('access.canManageBranches');
  });

  it('lists canonical clinic employees from BranchMember and active PersonRole records', () => {
    expect(source).toContain('STRING_AGG(DISTINCT r."key",');
    expect(source).toContain('FROM "branch_members" bm');
    expect(source).toContain('JOIN "person_roles" pr');
    expect(source).toContain('organizationPerson(userId, canonicalClinicId)');
  });

  it('allows a Person-only canonical clinic employee to be assigned without a ClinicMember shadow row', () => {
    expect(source).toContain('const targetPerson = await organizationPerson(userId, canonicalClinicId)');
    expect(source).toContain('if (!targetPerson) return res.status(404)');
    expect(source).toContain('syncClinicBranchAssignment(userId, branch.clinic_id, branchId, true)');
  });

  it('allows organization-scope clinic billing readers without granting branch mutation rights', () => {
    expect(source).toContain('clinicBillingAccess.roleScope === \'ORGANIZATION\'');
    expect(source).toContain('billingPermissions.has(\'billing.read\')');
    expect(source).toContain('access.canManageBranches');
  });

  it('authorizes branch workspace by canonical scope and live assignment, not staff.read', () => {
    const start = source.indexOf("branchesRouter.post('/:id/workspace'");
    const end = source.indexOf("branchesRouter.get('/:id/members'", start);
    const route = source.slice(start, end);
    expect(route).toContain('authorizeOrganizationBranchWorkspace(req.user!.id, branch.organization_id, branch)');
    expect(route).toContain('authorizeMemberBranch(req.user!.id, branch.clinic_id, branch, false, false');
  });

  it('keeps branch workspace scope limited to ORGANIZATION roles or active BRANCH assignments', () => {
    const start = source.indexOf('async function authorizeOrganizationBranchWorkspace');
    const end = source.indexOf('async function organizationPerson', start);
    const helper = source.slice(start, end);
    expect(helper).toContain('roleKeys.some(isOrganizationWidePartnerRoleKey)');
    expect(helper).toContain("defaultScope === 'BRANCH'");
    expect(helper).toContain('branchId: branch.id');
    expect(helper).toContain('active: true');
    expect(helper).toContain('branch: { is: { organizationId } }');
    expect(helper).not.toContain("permissions.has('staff.read')");
  });
  it('resolves roster access from every active organization role, not one arbitrary role row', () => {
    const start = source.indexOf('async function authorizeOrganizationBranch(');
    const end = source.indexOf('async function authorizeOrganizationBranchWorkspace(', start);
    const helper = source.slice(start, end);
    expect(helper).toContain('const organizationRoleRows = await prisma.personRole.findMany');
    expect(helper).toContain('organizationRoleKeys.some(isOrganizationBranchManagerRole)');
    expect(helper).toContain('organizationRoleKeys.some((roleKey) =>');
    expect(helper).toContain("defaultScope === 'BRANCH'");
    expect(helper).not.toContain('roleDefinition?.defaultScope');
  });

  it('allows branch-scoped managers to read only their assigned branch roster', () => {
    const start = source.indexOf('async function authorizeOrganizationBranch');
    const end = source.indexOf('async function organizationPerson', start);
    const helper = source.slice(start, end);
    expect(helper).toContain('const hasBranchScopedRole = organizationRoleKeys.some');
    expect(helper).toContain("defaultScope === 'BRANCH'");
    expect(helper).toContain("permissions.has('staff.read')");
    expect(helper).toContain('branchId: branch.id');
    expect(helper).toContain("branch: { is: { organizationId, active: true } }");
    expect(helper).toContain('if (mutation)');
    expect(helper).toContain("if (!isOrganizationManager)");
    expect(helper).toContain("Нет эффективного разрешения staff.write");
  });

  it('requires a live organization-scoped role before partner branch assignment or roster disclosure', () => {
    const helperStart = source.indexOf('async function organizationPerson');
    const helperEnd = source.indexOf('async function syncClinicBranchAssignment', helperStart);
    const helper = source.slice(helperStart, helperEnd);
    expect(helper).toContain("personRoles:");
    expect(helper).toContain("some: { scopeType: 'organization', scopeId: organizationId }");

    const rosterStart = source.indexOf("branchesRouter.get('/:id/members'");
    const rosterEnd = source.indexOf("branchesRouter.post('/:id/members/:userId'", rosterStart);
    const roster = source.slice(rosterStart, rosterEnd);
    expect(roster).toContain('EXISTS (');
    expect(roster).toContain('FROM "person_roles" pr');
    expect(roster).toContain("pr." + '"scopeType" = \'organization\'');
    expect(roster).toContain('pr."scopeId" = ${branch.organization_id}');
  });

  it('keeps the explicit Super Admin branch bypass separate from partner IAM overrides', () => {
    expect(source).toContain('isSuperadmin = false');
    expect(source).toContain("new Set(isSuperadmin ? ['*'] : await resolveUserPermissions(userId, organizationId, role))");
    expect(source).toContain("req.user?.role === 'SUPERADMIN'");
  });
  it('enforces effective staff permissions for organization branch operations', () => {
    expect(source).toContain("import { resolveUserPermissions } from '../../lib/resolvePermissions.js'");
    expect(source).toContain("permissions.has('staff.write') || permissions.has('staff.manage')");
    expect(source).toContain("permissions.has('staff.read') || hasStaffWrite");
    expect(source).toContain('false, true');
  });
  it('keeps manager/assigned roles fail-closed for branch mutations', () => {
    expect(source).toContain("case 'MANAGER':"); expect(source).toContain("case 'DOCTOR':");
    expect(source).toContain("case 'ASSISTANT':");
    expect(source).toContain("if (mutation && !['OWNER', 'ADMIN'].includes(member.role))");
  });
  it('derives branch billing from the target canonical organization, not the active JWT workspace', () => {
    const quoteStart = source.indexOf("branchesRouter.get('/billing-quote'");
    const quoteEnd = source.indexOf("branchesRouter.get('/',", quoteStart);
    const quoteRoute = source.slice(quoteStart, quoteEnd);
    expect(quoteRoute).toContain('targetOrganization.type, targetOrganization.settings');
    expect(quoteRoute).toContain('targetOrganization.originalId');
    expect(quoteRoute).not.toContain('req.user?.organizationType');

    const createStart = source.indexOf("branchesRouter.post('/',");
    const createEnd = source.indexOf("branchesRouter.patch('/:id'", createStart);
    const createRoute = source.slice(createStart, createEnd);
    expect(createRoute).toContain('where: { id: organizationId, archivedAt: null }');
    expect(createRoute).toContain('targetOrganization.type, targetOrganization.settings');
    expect(createRoute).toContain('branchClinicId');
    expect(createRoute).not.toContain('req.user?.organizationType');
  });

  it('enforces partner branch subscription economics on organization creation', () => {
    expect(source).toContain('quoteBranchSubscription(billingType, activeBranches + 1)');
    expect(source).toContain('if (!quote.enabled)');
    expect(source).toContain("code: 'BRANCH_PLAN_REQUIRED'");
  });

  it('does not silently expose every branch to scoped members', () => {
    expect(source).toContain('canReadAllClinicBranches');
    expect(source).toContain('member.branch_id ??');
    expect(source).toContain('assignedBranchIds');
  });
  it('returns userId for organization branch members so unassignment can target the same membership', () => {
    expect(source).toContain('p."userId" AS user_id');
    expect(source).toContain('userId:r.user_id');
  });

  it('prevents archiving the only active default branch', () => {
    expect(source).toContain("if (active === false && branch.is_default)");
    expect(source).toContain('Нельзя отключить единственный активный филиал');
  });

  it('includes legacy clinic branches in a canonical organization directory and live assignment scope', () => {
    const start = source.indexOf("branchesRouter.get('/',");
    const end = source.indexOf("branchesRouter.post('/',", start);
    const route = source.slice(start, end);
    expect(route).toContain('targetOrganization.type');
    expect(route).toContain('targetOrganization.originalId');
    expect(route).toContain('"organization_id" IS NULL');
    expect(route).toContain('"clinic_id" = ${targetClinicId}');
    expect(route).toContain('OR (');
    expect(route).toContain('"clinic_id" = ${targetClinicId}');
  });

  it('keeps legacy ClinicMember branch assignments visible during BranchMember migration', () => {
    const start = source.indexOf("branchesRouter.get('/',");
    const end = source.indexOf("branchesRouter.post('/',", start);
    const route = source.slice(start, end);
    expect(route).toContain('resolveClinicBranchAccess({');
    expect(route).toContain('allowUnselectedBranchList: true');
    expect(route).toContain('assignedBranchIds = clinicAccess.allowedBranchIds');
    expect(route).not.toContain('req.user?.branchIds');
  });

  it('counts legacy clinic rows for billing, plan caps, defaults and last-active-branch protection', () => {
    expect(source).toContain('"clinic_id" = ${targetClinicId}');
    expect(source).toContain('"clinic_id" = ${branchClinicId}');
    expect(source).toContain('(${clinicId || null}::text IS NOT NULL AND "clinic_id" = ${clinicId || null})');
    expect(source).toContain('"clinic_id" = ${branch.clinic_id}');
  });

  it('exposes an authorization-gated branch workspace context endpoint', () => {
    expect(source).toContain("branchesRouter.post('/:id/workspace'");
    expect(source).toContain('context: { organizationId: branch.organization_id, clinicId: branch.clinic_id, branchId: branch.id }');
  });

  it('exposes explicit staff disable/enable semantics and active filtering', () => {
    expect(source).toContain("branchesRouter.patch('/:id/members/:userId/status'");
    expect(source).toContain("member_enabled");
    expect(source).toContain("member_disabled");
    expect(source).toContain('bm."active" = true');
    expect(source).toContain('updateMany({where:{personId:person.id,branchId},data:{active}})');
    expect(source).toContain('SET "branch_id"=${branchId},"updatedAt"=CURRENT_TIMESTAMP');
    expect(source).toContain("if (!active && target.branchId !== branchId)");
    expect(source).toContain("BRANCH_MEMBER_ASSIGNED_ELSEWHERE");
  });

  it('keeps archived branches out of operational workspace and staff assignment', () => {
    expect(source).toContain("if (!branch.active) return res.status(409)");
    expect(source).toContain("code: 'BRANCH_ARCHIVED'");
    expect(source).toContain("if (active && !branch.active)");
    expect(source).toContain("if (!branch.active && !['OWNER', 'ADMIN'].includes(member.role))");
  });

  it('authorizes branch access before disclosing archive state', () => {
    const workspaceStart = source.indexOf("branchesRouter.post('/:id/workspace'");
    const workspaceEnd = source.indexOf("branchesRouter.get('/:id/members'", workspaceStart);
    const workspaceRoute = source.slice(workspaceStart, workspaceEnd);
    expect(workspaceRoute.indexOf('if (!authz.allowed)')).toBeLessThan(workspaceRoute.indexOf("code: 'BRANCH_ARCHIVED'"));

    const assignmentStart = source.indexOf("branchesRouter.post('/:id/members/:userId'");
    const assignmentEnd = source.indexOf("branchesRouter.patch('/:id/members/:userId/status'", assignmentStart);
    const assignmentRoute = source.slice(assignmentStart, assignmentEnd);
    expect(assignmentRoute.indexOf('if(!authz.allowed)')).toBeLessThan(assignmentRoute.indexOf('Нельзя назначать сотрудников в архивный филиал'));

    const statusStart = source.indexOf("branchesRouter.patch('/:id/members/:userId/status'");
    const statusEnd = source.indexOf("branchesRouter.delete('/:id/members/:userId'", statusStart);
    const statusRoute = source.slice(statusStart, statusEnd);
    expect(statusRoute.indexOf('if(!authz.allowed)')).toBeLessThan(statusRoute.indexOf('Нельзя включить сотрудника в архивном филиале'));
  });


  it('authorizes a caller before disclosing the archived state of an organization branch', () => {
    const workspace = source.slice(
      source.indexOf("branchesRouter.post('/:id/workspace'"),
      source.indexOf("branchesRouter.get('/:id/members'"),
    );
    expect(workspace.indexOf('if (!authz.allowed)')).toBeGreaterThanOrEqual(0);
    expect(workspace.indexOf('if (!branch.active)')).toBeGreaterThan(workspace.indexOf('if (!authz.allowed)'));

    const assignment = source.slice(
      source.indexOf("branchesRouter.post('/:id/members/:userId'"),
      source.indexOf("branchesRouter.patch('/:id/members/:userId/status'"),
    );
    const authorizationIndex = Math.max(
      assignment.indexOf('if(!authz.allowed)'),
      assignment.indexOf('if (!authz.allowed)'),
    );
    expect(authorizationIndex).toBeGreaterThanOrEqual(0);
    expect(assignment.indexOf('BRANCH_ARCHIVED')).toBeGreaterThan(authorizationIndex);
  });

  it('keeps ClinicMember and canonical BranchMember assignments synchronized', () => {
    expect(source).toContain('async function syncClinicBranchAssignment(');
    expect(source).toContain('tx.branchMember.upsert(');
    expect(source).toContain('tx.branchMember.updateMany(');
    expect(source).toContain('syncClinicBranchAssignment(userId, branch.clinic_id, branchId, true)');
    expect(source).toContain('syncClinicBranchAssignment(userId, branch.clinic_id, branchId, active)');
    expect(source).toContain('syncClinicBranchAssignment(userId, branch.clinic_id, branchId, false)');
  });

});
