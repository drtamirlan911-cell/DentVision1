import { Router } from 'express';
import prisma from '../../lib/prisma.js';
import { authenticate, isOrganizationWidePartnerRoleKey } from '../../middleware/auth.js';
import { loadClinicAccess, blockClinicWrites } from '../../middleware/planGate.js';
import type { AuthRequest } from '../../types/index.js';
import { uid } from '../../lib/helpers.js';
import { authorizeBranchScope } from '../../lib/branchAuthorization.js';
import { PARTNER_ROLE_BY_KEY } from '../../lib/roleAccessRegistry.js';
import type { RoleScope } from '../../lib/roleAccessRegistry.js';
import { resolveOrganizationIdForClinic } from '../../lib/orgContext.js';
import { resolveClinicBranchAccess } from '../../lib/clinicBranchAccess.js';
import { canCreateClinicBranch, isBranchBillingOrganizationType, quoteBranchSubscription, resolveBranchBillingOrganizationType } from '../finance/branchBillingPolicy.js';
import { resolveClinicAccess as resolveClinicSubscriptionAccess } from '../billing/planEntitlements.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { resolveUserPermissions } from '../../lib/resolvePermissions.js';

export const branchesRouter = Router();
branchesRouter.use(authenticate);
branchesRouter.use(loadClinicAccess);
branchesRouter.use(blockClinicWrites);

/** Enforce the plan for the organization a branch mutation actually targets, even when the caller has another active workspace selected. */
async function enforceTargetClinicTrial(req: AuthRequest, res: any, next: any) {
  try {
    let clinicId = String(req.body?.clinicId || req.query.clinicId || '').trim();
    let organizationId = String(req.body?.organizationId || req.query.organizationId || '').trim();
    const branchId = String(req.params.id || '').trim();
    if (branchId) {
      const rows = await prisma.$queryRaw<Array<{ clinic_id: string | null; organization_id: string | null }>>`
        SELECT "clinic_id", "organization_id" FROM "branches" WHERE "id" = ${branchId} LIMIT 1
      `;
      const target = rows[0];
      if (!target) return res.status(404).json({ ok: false, error: 'Филиал не найден' });
      clinicId ||= target.clinic_id || '';
      organizationId ||= target.organization_id || '';
    }
    if (organizationId) {
      const organization = await prisma.organization.findUnique({ where: { id: organizationId }, select: { type: true, originalId: true, archivedAt: true } });
      if (!organization || organization.archivedAt) return res.status(404).json({ ok: false, error: 'Организация не найдена' });
      if (organization.type === 'CLINIC') {
        const organizationClinicId = String(organization.originalId || '').trim();
        if (!organizationClinicId || (clinicId && clinicId !== organizationClinicId)) {
          return res.status(403).json({ ok: false, error: 'Клиника не соответствует организации' });
        }
        clinicId = organizationClinicId;
      } else if (clinicId) {
        return res.status(403).json({ ok: false, error: 'Нельзя смешивать клинический и партнёрский контексты' });
      }
    }
    if (!clinicId && !organizationId) {
      organizationId = String(req.user?.organizationId || '').trim();
      if (!organizationId) clinicId = String(req.user?.clinicId || '').trim();
    }
    if (req.user?.role !== 'SUPERADMIN' && organizationId) {
      const member = await organizationMembership(req.user!.id, organizationId);
      if (!member) return res.status(403).json({ ok: false, error: 'Вы не являетесь участником этой организации' });
    } else if (req.user?.role !== 'SUPERADMIN' && clinicId) {
      const member = await membership(req.user!.id, clinicId);
      if (!member) return res.status(403).json({ ok: false, error: 'Вы не являетесь участником этой клиники' });
    }
    if (!clinicId) return next(); // non-clinic partners use their own billing contract
    const archivedClinicOrganization = await prisma.organization.findFirst({
      where: { originalType: 'Clinic', originalId: clinicId, archivedAt: { not: null } },
      select: { id: true },
    });
    if (archivedClinicOrganization) return res.status(404).json({ ok: false, error: 'Клиника не найдена', code: 'ORGANIZATION_ARCHIVED' });
    if (req.user?.role === 'SUPERADMIN') return next();
    const access = await resolveClinicSubscriptionAccess(clinicId);
    if (!access) return res.status(404).json({ ok: false, error: 'Клиника не найдена' });
    if (access.writeBlocked) return res.status(402).json({ ok: false, error: 'Срок пробного периода завершён. Филиалы и сотрудники доступны только для чтения; продлите подписку.', code: 'SUBSCRIPTION_EXPIRED', data: { upgradePath: '/crm/billing' } });
    return next();
  } catch (error) {
    console.error('[branches] target clinic write guard', error);
    return res.status(503).json({ ok: false, error: 'Не удалось проверить подписку клиники', code: 'CLINIC_ACCESS_UNVERIFIED' });
  }
}

type BranchRow = {
  id: string; organization_id: string | null; clinic_id: string | null; code: string; name: string;
  city: string | null; address: string | null; phone: string | null; active: boolean; is_default: boolean;
  settings: unknown; created_at: Date; updated_at: Date;
};
type MemberScopeRow = { role: string; branch_id: string | null; branch_active?: boolean };
type OrganizationRoleRow = { role_key: string };

function serialize(row: BranchRow) {
  return { id: row.id, organizationId: row.organization_id, clinicId: row.clinic_id, code: row.code, name: row.name, city: row.city, address: row.address, phone: row.phone, active: row.active, isDefault: row.is_default, settings: row.settings, createdAt: row.created_at, updatedAt: row.updated_at };
}
function isOrganizationBranchManagerRole(role: string): boolean {
  const normalized = String(role || '').trim().toLowerCase().replace(/\./g, '_');
  // Platform governance roles never inherit tenant branch ownership by suffix.
  if (normalized.startsWith('platform_')) return false;
  return ['owner', 'org_owner', 'admin', 'org_admin'].includes(normalized)
    || /_(owner|admin)$/.test(normalized);
}

function normalizeBranchCode(input: string | undefined, fallback = 'BRANCH'): string {
  const normalized = String(input || fallback)
    .trim()
    .toUpperCase()
    .replace(/[^A-ZА-Я0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return normalized || `${fallback}-${Date.now()}`;
}

async function branchCodeTaken(
  organizationId: string | null | undefined,
  code: string,
  excludeBranchId?: string,
  clinicId?: string | null,
): Promise<boolean> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "branches"
    WHERE (
      (${organizationId || null}::text IS NOT NULL AND "organization_id" = ${organizationId || null})
      OR (${clinicId || null}::text IS NOT NULL AND "clinic_id" = ${clinicId || null})
    )
      AND "code" = ${code}
      AND (${excludeBranchId || null}::text IS NULL OR "id" <> ${excludeBranchId || null})
    LIMIT 1
  `;
  return rows.length > 0;
}

function roleScope(role: string): RoleScope {
  const normalized = String(role || '').trim().toUpperCase();
  if (isOrganizationBranchManagerRole(normalized)) return 'ORGANIZATION';
  switch (normalized) {
    case 'MANAGER': return 'BRANCH';
    case 'DOCTOR': case 'ASSISTANT': case 'RECEPTIONIST': case 'CASHIER': return 'ASSIGNED';
    default: return 'OWN';
  }
}
async function membership(userId: string, clinicId: string): Promise<MemberScopeRow | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role === 'SUPERADMIN') return { role: 'OWNER', branch_id: null };
  const rows = await prisma.$queryRaw<MemberScopeRow[]>`
    SELECT cm."role", cm."branch_id", COALESCE(b."active", true) AS branch_active
    FROM "clinic_members" cm
    LEFT JOIN "branches" b ON b."id" = cm."branch_id"
    WHERE cm."userId" = ${userId} AND cm."clinicId" = ${clinicId} LIMIT 1
  `;
  return rows[0] ?? null;
}
async function organizationMembership(userId: string, organizationId: string): Promise<OrganizationRoleRow | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role === 'SUPERADMIN') return { role_key: 'owner' };
  const activeOrganization = await prisma.organization.findFirst({ where: { id: organizationId, archivedAt: null }, select: { id: true } });
  if (!activeOrganization) return null;
  const rows = await prisma.$queryRaw<OrganizationRoleRow[]>`
    SELECT r."key" AS role_key
    FROM "persons" p
    JOIN "person_roles" pr ON pr."personId" = p."id"
    JOIN "roles" r ON r."id" = pr."roleId"
    WHERE p."userId" = ${userId}
      AND p."organization_id" = ${organizationId}
      AND pr."scopeId" = ${organizationId}
      AND pr."scopeType" = 'organization'
    ORDER BY CASE
      WHEN LOWER(r."key") IN ('owner','org_owner') OR LOWER(r."key") LIKE '%_owner' THEN 0
      WHEN LOWER(r."key") IN ('admin','org_admin') OR LOWER(r."key") LIKE '%_admin' THEN 1
      ELSE 2
    END
    LIMIT 1
  `;
  return rows[0] ?? null;
}
async function loadBranch(branchId: string) {
  const rows = await prisma.$queryRaw<BranchRow[]>`
    SELECT "id", "organization_id", "clinic_id", "code", "name", "city", "address", "phone", "active",
      "isDefault" AS is_default, "settings", "created_at" AS created_at, "updated_at" AS updated_at
    FROM "branches" WHERE "id" = ${branchId} LIMIT 1
  `;
  return rows[0] ?? null;
}
async function authorizeOrganizationBranch(
  userId: string,
  organizationId: string,
  branch: BranchRow,
  mutation = false,
  requireStaffRead = false,
  isSuperadmin = false,
) {
  if (branch.organization_id && branch.organization_id !== organizationId) return { allowed: false as const, status: 403, error: 'Филиал принадлежит другой организации' };
  const member = await organizationMembership(userId, organizationId);
  if (!member) return { allowed: false as const, status: 403, error: 'Вы не являетесь участником этой организации' };
  const role = String(member.role_key || '').trim().toLowerCase();
  const organizationRoleRows = await prisma.personRole.findMany({
    where: {
      scopeType: 'organization',
      scopeId: organizationId,
      person: { userId, organizationId },
    },
    select: { role: { select: { key: true } } },
  });
  const organizationRoleKeys = organizationRoleRows.map((row) => String(row.role.key || '').trim());
  const isOrganizationManager = isOrganizationBranchManagerRole(role)
    || organizationRoleKeys.some(isOrganizationBranchManagerRole);

  // Resolve the active organization's effective policy so a personal DENY wins
  // over inherited role grants. A branch-scoped manager may read only the exact
  // branch they are currently assigned to; it never grants organization-wide
  // inventory or any branch/team mutation capability.
  const permissions = new Set(isSuperadmin ? ['*'] : await resolveUserPermissions(userId, organizationId, role));
  const hasStaffWrite = permissions.has('staff.write') || permissions.has('staff.manage') || permissions.has('*');
  const hasStaffRead = permissions.has('staff.read') || hasStaffWrite;

  if (mutation) {
    if (!isOrganizationManager) {
      return { allowed: false as const, status: 403, error: 'Управление филиалами и назначениями доступно только владельцу или администратору организации' };
    }
    if (!hasStaffWrite) {
      return { allowed: false as const, status: 403, error: 'Нет эффективного разрешения staff.write для изменения филиалов и назначений' };
    }
    return { allowed: true as const, member };
  }

  if (requireStaffRead) {
    if (!hasStaffRead) {
      return { allowed: false as const, status: 403, error: 'Нет эффективного разрешения staff.read для просмотра состава филиала' };
    }
    if (isOrganizationManager || isSuperadmin) {
      return { allowed: true as const, member };
    }

    const hasBranchScopedRole = organizationRoleKeys.some((roleKey) => {
      const normalized = String(roleKey || '').trim().replace(/\./g, '_').toUpperCase();
      return PARTNER_ROLE_BY_KEY[normalized]?.defaultScope === 'BRANCH';
    });
    if (!hasBranchScopedRole) {
      return { allowed: false as const, status: 403, error: 'Просмотр состава доступен только в пределах назначенного филиала' };
    }

    const person = await organizationPerson(userId, organizationId);
    if (!person) {
      return { allowed: false as const, status: 403, error: 'Не найдена активная роль сотрудника в организации' };
    }
    const assignment = await prisma.branchMember.findFirst({
      where: {
        personId: person.id,
        branchId: branch.id,
        active: true,
        branch: { is: { organizationId, active: true } },
      },
      select: { id: true },
    });
    if (!assignment) {
      return { allowed: false as const, status: 403, error: 'Нет действующего назначения в этот филиал' };
    }
    return { allowed: true as const, member };
  }

  if (!isOrganizationManager) {
    return { allowed: false as const, status: 403, error: 'Управление филиалами доступно только владельцу или администратору организации' };
  }
  return { allowed: true as const, member };
}
async function authorizeOrganizationBranchWorkspace(
  userId: string,
  organizationId: string,
  branch: BranchRow,
) {
  if (branch.organization_id && branch.organization_id !== organizationId) {
    return { allowed: false as const, status: 403, error: 'Филиал принадлежит другой организации' };
  }
  const member = await organizationMembership(userId, organizationId);
  if (!member) return { allowed: false as const, status: 403, error: 'Вы не являетесь участником этой организации' };

  const roleRows = await prisma.personRole.findMany({
    where: {
      scopeType: 'organization',
      scopeId: organizationId,
      person: { userId, organizationId },
    },
    select: { role: { select: { key: true } } },
  });
  const roleKeys = roleRows.map((row) => String(row.role.key || '').trim());
  const hasOrganizationScope = isOrganizationBranchManagerRole(member.role_key)
    || roleKeys.some(isOrganizationWidePartnerRoleKey);
  if (hasOrganizationScope) return { allowed: true as const, member };

  const hasBranchScope = roleKeys.some((roleKey) => {
    const normalized = String(roleKey || '').trim().toUpperCase().replaceAll('.', '_');
    return PARTNER_ROLE_BY_KEY[normalized]?.defaultScope === 'BRANCH';
  });
  if (!hasBranchScope) {
    return { allowed: false as const, status: 403, error: 'Роль не поддерживает рабочий контекст филиала' };
  }

  const person = await organizationPerson(userId, organizationId);
  if (!person) return { allowed: false as const, status: 403, error: 'Не найдена активная роль сотрудника в организации' };
  const assignment = await prisma.branchMember.findFirst({
    where: {
      personId: person.id,
      branchId: branch.id,
      active: true,
      branch: { is: { organizationId } },
    },
    select: { id: true },
  });
  if (!assignment) {
    return { allowed: false as const, status: 403, error: 'Нет действующего назначения в этот филиал' };
  }
  return { allowed: true as const, member };
}

async function organizationPerson(userId: string, organizationId: string) {
  // Person identities are retained after offboarding for historical records.
  // A Person row alone is not proof of current organization membership.
  return prisma.person.findFirst({
    where: {
      userId,
      organizationId,
      personRoles: {
        some: { scopeType: 'organization', scopeId: organizationId },
      },
    },
    select: { id: true },
  });
}

async function retainedOrganizationPerson(userId: string, organizationId: string) {
  // Deactivation/removal only: retained identities allow administrators to
  // clean stale BranchMember rows after a PersonRole was revoked.
  return prisma.person.findFirst({
    where: { userId, organizationId },
    select: { id: true },
  });
}

async function syncClinicBranchAssignment(userId: string, clinicId: string, branchId: string, active: boolean): Promise<boolean> {
  const organizationId = await resolveOrganizationIdForClinic(clinicId);
  const person = organizationId
    ? (active
        ? await organizationPerson(userId, organizationId)
        : await retainedOrganizationPerson(userId, organizationId))
    : null;

  return prisma.$transaction(async (tx) => {
    const legacyRows = active
      ? await tx.$executeRaw`UPDATE "clinic_members" SET "branch_id"=${branchId},"updatedAt"=CURRENT_TIMESTAMP WHERE "userId"=${userId} AND "clinicId"=${clinicId}`
      : await tx.$executeRaw`UPDATE "clinic_members" SET "branch_id"=NULL,"updatedAt"=CURRENT_TIMESTAMP WHERE "userId"=${userId} AND "clinicId"=${clinicId} AND "branch_id"=${branchId}`;

    let canonicalRows = 0;
    if (person) {
      if (active) {
        await tx.branchMember.upsert({
          where: { personId_branchId: { personId: person.id, branchId } },
          create: { id: uid(), personId: person.id, branchId, active: true },
          update: { active: true },
        });
        canonicalRows = 1;
      } else {
        const result = await tx.branchMember.updateMany({
          where: { personId: person.id, branchId },
          data: { active: false },
        });
        canonicalRows = result.count;
      }
    }
    return legacyRows > 0 || canonicalRows > 0;
  });
}
async function authorizeMemberBranch(
  userId: string,
  clinicId: string,
  branch: BranchRow,
  mutation = false,
  requireStaffRead = false,
  isSuperadmin = false,
  effectiveRole?: string,
) {
  const archivedOrganization = await prisma.organization.findFirst({
    where: { originalType: 'Clinic', originalId: clinicId, archivedAt: { not: null } },
    select: { id: true },
  });
  if (archivedOrganization) return { allowed: false as const, status: 404, error: 'Клиника не найдена' };

  const clinicOrganizationId = await resolveOrganizationIdForClinic(clinicId);
  const expectedOrganizationId = clinicOrganizationId ?? `legacy:${clinicId}`;
  if (branch.organization_id && branch.organization_id !== expectedOrganizationId) {
    return { allowed: false as const, status: 403, error: 'Филиал принадлежит другой организации' };
  }

  if (clinicOrganizationId) {
    const role = String(effectiveRole || (await membership(userId, clinicId))?.role || '').trim().toUpperCase();
    const access = isSuperadmin
      ? { roleScope: 'ORGANIZATION' as const, branchId: branch.id, allowedBranchIds: [], canManageBranches: true }
      : await resolveClinicBranchAccess({
          userId,
          clinicId,
          organizationId: clinicOrganizationId,
          role,
          requestedBranchId: branch.id,
          allowInactiveBranchForManager: true,
        });
    if (!access) return { allowed: false as const, status: 403, error: 'Нет действующего доступа к этому филиалу' };
    if (!branch.active && !access.canManageBranches && !isSuperadmin) {
      return { allowed: false as const, status: 403, error: 'Филиал архивирован' };
    }
    if (mutation && !access.canManageBranches && !isSuperadmin) {
      return { allowed: false as const, status: 403, error: 'Только владелец или администратор клиники может изменять филиалы и назначения' };
    }

    const permissions = new Set(isSuperadmin ? ['*'] : await resolveUserPermissions(userId, clinicOrganizationId, role));
    const hasStaffWrite = permissions.has('*') || permissions.has('staff.write') || permissions.has('staff.manage');
    const hasStaffRead = permissions.has('*') || permissions.has('staff.read') || hasStaffWrite;
    if (mutation && !hasStaffWrite) {
      return { allowed: false as const, status: 403, error: 'Нет эффективного разрешения staff.write для изменения филиалов и назначений' };
    }
    if (requireStaffRead && !hasStaffRead) {
      return { allowed: false as const, status: 403, error: 'Нет эффективного разрешения staff.read для просмотра состава филиала' };
    }
    return { allowed: true as const, member: { role: role || 'STUDENT', role_key: role || 'student' }, access };
  }

  const member = isSuperadmin
    ? { role: 'OWNER', branch_id: null, branch_active: true }
    : await membership(userId, clinicId);
  if (!member) return { allowed: false as const, status: 403, error: 'Вы не являетесь участником этой клиники' };
  if (member.branch_id && member.branch_active === false && !['OWNER', 'ADMIN'].includes(member.role)) return { allowed: false as const, status: 403, error: 'Доступ сотрудника к филиалу отключён' };
  if (!branch.active && !['OWNER', 'ADMIN'].includes(member.role)) return { allowed: false as const, status: 403, error: 'Филиал архивирован' };
  const result = authorizeBranchScope(
    { organizationId: expectedOrganizationId, roleScope: roleScope(member.role), branchIds: member.branch_id ? [member.branch_id] : [], assignedBranchId: member.branch_id, userId },
    { organizationId: branch.organization_id ?? expectedOrganizationId, branchId: branch.id },
  );
  if (!result.allowed) return { allowed: false as const, status: 403, error: 'Доступ к этому филиалу запрещён' };
  if (mutation && !['OWNER', 'ADMIN'].includes(member.role)) return { allowed: false as const, status: 403, error: 'Только Руководитель или Администратор может изменять филиалы' };
  if (mutation || requireStaffRead) {
    const effectivePermissions = new Set(
      isSuperadmin ? ['*'] : await resolveUserPermissions(userId, expectedOrganizationId, member.role),
    );
    const hasStaffWrite = effectivePermissions.has('*')
      || effectivePermissions.has('staff.write')
      || effectivePermissions.has('staff.manage');
    const hasStaffRead = effectivePermissions.has('*')
      || effectivePermissions.has('staff.read')
      || hasStaffWrite;
    if (mutation && !hasStaffWrite) {
      return { allowed: false as const, status: 403, error: 'Нет эффективного разрешения staff.write для изменения филиалов и назначений' };
    }
    if (requireStaffRead && !hasStaffRead) {
      return { allowed: false as const, status: 403, error: 'Нет эффективного разрешения staff.read для просмотра состава филиала' };
    }
  }
  return { allowed: true as const, member };
}

branchesRouter.get('/billing-quote', async (req: AuthRequest, res) => {
  // Explicit query scope wins; do not combine a requested organization with a
  // stale clinic ID left in a different active workspace token.
  const requestedOrganizationId = String(req.query.organizationId || '').trim();
  const requestedClinicId = String(req.query.clinicId || '').trim();
  const organizationId = requestedOrganizationId
    || (requestedClinicId ? '' : String(req.user?.organizationId || '').trim());
  const clinicId = requestedClinicId
    || (requestedOrganizationId ? '' : String(req.user?.clinicId || '').trim());
  if (!organizationId && !clinicId) return res.status(400).json({ ok: false, error: 'organizationId или clinicId обязателен' });
  try {
    const effectiveOrganizationId = organizationId || await resolveOrganizationIdForClinic(clinicId);
    if (!effectiveOrganizationId) return res.status(400).json({ ok: false, error: 'Организация не найдена' });
    const targetOrganization = await prisma.organization.findFirst({
      where: { id: effectiveOrganizationId, archivedAt: null },
      select: { id: true, type: true, originalId: true, settings: true },
    });
    if (!targetOrganization) return res.status(404).json({ ok: false, error: 'Организация не найдена' });
    const targetType = String(targetOrganization.type || '').trim().toUpperCase();
    const targetClinicId = targetType === 'CLINIC' ? String(targetOrganization.originalId || '').trim() : '';
    if (targetType === 'CLINIC' && (!targetClinicId || (clinicId && clinicId !== targetClinicId))) {
      return res.status(403).json({ ok: false, error: 'Клиника не соответствует целевой организации' });
    }
    if (targetType !== 'CLINIC' && clinicId) {
      return res.status(403).json({ ok: false, error: 'Нельзя смешивать клинический и партнёрский контексты' });
    }
    const authz = await organizationMembership(req.user!.id, effectiveOrganizationId);
    if (!authz) return res.status(403).json({ ok: false, error: 'Вы не являетесь участником этой организации' });
    const effectiveRole = String(req.user?.role || authz.role_key || '').trim();
    const clinicBillingAccess = targetClinicId
      ? (req.user?.role === 'SUPERADMIN'
          ? { roleScope: 'ORGANIZATION' as const, branchId: null, allowedBranchIds: [], canManageBranches: true }
          : await resolveClinicBranchAccess({
              userId: req.user!.id,
              clinicId: targetClinicId,
              organizationId: effectiveOrganizationId,
              role: effectiveRole,
              allowUnselectedBranchList: true,
            }))
      : null;
    const partnerOrganizationRoles = targetClinicId ? [] : (await prisma.personRole.findMany({
      where: {
        scopeType: 'organization',
        scopeId: effectiveOrganizationId,
        person: { userId: req.user!.id, organizationId: effectiveOrganizationId },
      },
      select: { role: { select: { key: true } } },
    })).map((row) => String(row.role.key || '').trim());
    const hasBillingOrganizationScope = targetClinicId
      ? Boolean(clinicBillingAccess && clinicBillingAccess.roleScope === 'ORGANIZATION')
      : isOrganizationBranchManagerRole(authz.role_key)
        || partnerOrganizationRoles.some(isOrganizationWidePartnerRoleKey);
    if (!hasBillingOrganizationScope) return res.status(403).json({ ok: false, error: 'Недостаточно прав для просмотра биллинга филиалов' });
    const billingPermissions = new Set(
      req.user?.role === 'SUPERADMIN'
        ? ['*']
        : await resolveUserPermissions(req.user!.id, effectiveOrganizationId, effectiveRole),
    );
    if (!billingPermissions.has('*') && !billingPermissions.has('billing.read') && !billingPermissions.has('billing.manage')) {
      return res.status(403).json({ ok: false, error: 'Нет эффективного разрешения billing.read для просмотра стоимости филиалов' });
    }
    const rows = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM "branches"
      WHERE "active" = true
        AND (
          "organization_id" = ${effectiveOrganizationId}
          OR (
            ${targetType === 'CLINIC' && Boolean(targetClinicId)}
            AND "organization_id" IS NULL
            AND "clinic_id" = ${targetClinicId}
          )
        )
    `;
    const activeBranches = Number(rows[0]?.count ?? 0);
    const billingType = resolveBranchBillingOrganizationType(targetOrganization.type, targetOrganization.settings);
    const organizationType = billingType || targetType;
    let plan: string | undefined;
    if (billingType === 'CLINIC') {
      const subscription = await prisma.subscription.findUnique({
        where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: targetClinicId } },
        select: { plan: true },
      });
      plan = subscription?.plan;
    }
    if (!billingType) {
      return res.json({ ok: true, data: { organizationId: effectiveOrganizationId, organizationType, activeBranches, enabled: false, monthlyAmountTenge: 0, reason: 'Для этого типа организации отдельная цена филиала ещё не утверждена' } });
    }
    const quote = quoteBranchSubscription(billingType, activeBranches, plan);
    return res.json({ ok: true, data: { organizationId: effectiveOrganizationId, ...quote } });
  } catch (error) {
    console.error('[branches] billing quote', error);
    return res.status(500).json({ ok: false, error: 'Не удалось рассчитать стоимость филиалов' });
  }
});

branchesRouter.get('/', async (req: AuthRequest, res) => {
  const clinicId = String(req.query.clinicId || '');
  // Resolve an explicit clinicId only to that clinic's canonical Organization;
  // never substitute a different currently selected organization from the token.
  let organizationId = String(req.query.organizationId || (clinicId ? '' : req.user?.organizationId || ''));
  try {
    if (!organizationId && clinicId) {
      organizationId = (await resolveOrganizationIdForClinic(clinicId)) || '';
    }
    if (organizationId) {
      // Partner catalogues expose their legacy vertical entity ID, while branch
      // records are owned by the canonical Organization ID. Resolve that alias
      // before authorization and querying; never guess when originalId collides.
      const exactOrganization = await prisma.organization.findUnique({
        where: { id: organizationId },
        select: { id: true },
      });
      let resolvedOrganizationId = exactOrganization?.id || organizationId;
      if (!exactOrganization) {
        const legacyOrganizations = await prisma.organization.findMany({
          where: { originalId: organizationId, archivedAt: null },
          select: { id: true },
          take: 2,
        });
        if (legacyOrganizations.length > 1) {
          return res.status(409).json({ ok: false, error: 'Не удалось однозначно определить организацию для списка филиалов' });
        }
        if (legacyOrganizations.length === 1) resolvedOrganizationId = legacyOrganizations[0].id;
      }
      const targetOrganization = await prisma.organization.findFirst({
        where: { id: resolvedOrganizationId, archivedAt: null },
        select: { id: true, type: true, originalId: true },
      });
      if (!targetOrganization) return res.status(404).json({ ok: false, error: 'Организация не найдена' });
      const targetClinicId = String(targetOrganization.type || '').toUpperCase() === 'CLINIC'
        ? String(targetOrganization.originalId || '').trim()
        : '';
      let canReadAllBranches = false;
      let assignedBranchIds: string[] = [];
      if (targetClinicId) {
        const clinicAccess = req.user?.role === 'SUPERADMIN'
          ? { roleScope: 'ORGANIZATION' as const, branchId: null, allowedBranchIds: [], canManageBranches: true }
          : await resolveClinicBranchAccess({
              userId: req.user!.id,
              clinicId: targetClinicId,
              organizationId: resolvedOrganizationId,
              role: String(req.user?.role || ''),
              allowUnselectedBranchList: true,
            });
        if (!clinicAccess) return res.status(403).json({ ok: false, error: 'Нет действующего доступа к филиалам этой клиники' });
        canReadAllBranches = req.user?.role === 'SUPERADMIN' || clinicAccess.roleScope === 'ORGANIZATION';
        assignedBranchIds = clinicAccess.allowedBranchIds;
      } else {
        const member = await organizationMembership(req.user!.id, resolvedOrganizationId);
        if (!member) return res.status(403).json({ ok: false, error: 'Вы не являетесь участником этой организации' });
        if (String(member.role_key || '').toLowerCase().startsWith('platform_')) {
          return res.status(403).json({ ok: false, error: 'Платформенная роль не управляет филиалами организации' });
        }
        const roleKey = String(member.role_key || '').toLowerCase();
        const effectivePermissions = new Set(
          req.user?.role === 'SUPERADMIN'
            ? ['*']
            : await resolveUserPermissions(req.user!.id, resolvedOrganizationId, roleKey),
        );
        const hasStaffRead = effectivePermissions.has('*')
          || effectivePermissions.has('staff.read')
          || effectivePermissions.has('staff.write')
          || effectivePermissions.has('staff.manage');
        const scopedRoleRows = await prisma.personRole.findMany({
          where: {
            scopeType: 'organization',
            scopeId: resolvedOrganizationId,
            person: { userId: req.user!.id, organizationId: resolvedOrganizationId },
          },
          select: { role: { select: { key: true } } },
        });
        const scopedRoleKeys = scopedRoleRows.map((row) => String(row.role.key || '').trim());
        const hasOrganizationManagerRole = scopedRoleKeys.some(isOrganizationBranchManagerRole)
          || isOrganizationBranchManagerRole(roleKey);
        const hasOrganizationScopeRole = scopedRoleKeys.some(isOrganizationWidePartnerRoleKey);
        canReadAllBranches = req.user?.role === 'SUPERADMIN'
          || (hasOrganizationManagerRole ? hasStaffRead : hasOrganizationScopeRole);

        // Resolve scoped users through the current Person → BranchMember graph.
        if (!canReadAllBranches) {
          const person = await organizationPerson(req.user!.id, resolvedOrganizationId);
          if (person) {
            const assignments = await prisma.$queryRaw<Array<{ branch_id: string }>>`
              SELECT bm."branchId" AS branch_id
              FROM "branch_members" bm
              JOIN "branches" b ON b."id" = bm."branchId"
              WHERE bm."personId" = ${person.id}
                AND bm."active" = true
                AND b."organization_id" = ${resolvedOrganizationId}
                AND b."active" = true
            `;
            assignedBranchIds = assignments.map((assignment) => assignment.branch_id);
          }
        }
      }
      const rows = await prisma.$queryRaw<BranchRow[]>`
        SELECT "id", "organization_id", "clinic_id", "code", "name", "city", "address", "phone", "active",
          "isDefault" AS is_default, "settings", "created_at" AS created_at, "updated_at" AS updated_at
        FROM "branches"
        WHERE (
            "organization_id" = ${resolvedOrganizationId}
            OR (
              ${Boolean(targetClinicId)}
              AND "organization_id" IS NULL
              AND "clinic_id" = ${targetClinicId}
            )
          )
          AND (${canReadAllBranches} OR "id" = ANY(${assignedBranchIds}::text[]))
        ORDER BY "isDefault" DESC, "created_at" ASC
      `;
      return res.json({ ok: true, data: rows.map(serialize) });
    }
    if (!clinicId) return res.status(400).json({ ok: false, error: 'clinicId или organizationId обязателен' });
    const member = await membership(req.user!.id, clinicId);
    if (!member) return res.status(403).json({ ok: false, error: 'Вы не являетесь участником этой клиники' });
    const resolvedOrganizationId = await resolveOrganizationIdForClinic(clinicId);
    // Never call the permission resolver with a null scope: null means global
    // compatibility lookup and may merge unrelated tenant/partner roles.
    const permissionScopeId = resolvedOrganizationId ?? `legacy:${clinicId}`;
    const clinicPermissions = new Set(
      req.user?.role === 'SUPERADMIN'
        ? ['*']
        : await resolveUserPermissions(req.user!.id, permissionScopeId, member.role),
    );
    const canReadAllClinicBranches = req.user?.role === 'SUPERADMIN'
      || (['OWNER', 'ADMIN'].includes(member.role)
        && (clinicPermissions.has('*') || clinicPermissions.has('staff.read')
          || clinicPermissions.has('staff.write') || clinicPermissions.has('staff.manage')));
    const rows = await prisma.$queryRaw<BranchRow[]>`
      SELECT "id", "organization_id", "clinic_id", "code", "name", "city", "address", "phone", "active",
        "isDefault" AS is_default, "settings", "created_at" AS created_at, "updated_at" AS updated_at
      FROM "branches"
      WHERE "clinic_id" = ${clinicId}
        AND (${canReadAllClinicBranches} OR "id" = ${member.branch_id ?? ''})
        AND (${resolvedOrganizationId ?? `legacy:${clinicId}`} = COALESCE("organization_id", ${resolvedOrganizationId ?? `legacy:${clinicId}`}))
      ORDER BY "isDefault" DESC, "created_at" ASC
    `;
    return res.json({ ok: true, data: rows.map(serialize) });
  } catch (error) { console.error('[branches] list', error); return res.status(500).json({ ok: false, error: 'Не удалось получить филиалы' }); }
});

branchesRouter.post('/', enforceTargetClinicTrial, async (req: AuthRequest, res) => {
  const { clinicId, code, name, city, address, phone, settings } = req.body as { clinicId?: string; organizationId?: string; code?: string; name?: string; city?: string; address?: string; phone?: string; settings?: unknown };
  let organizationId = String((req.body as { organizationId?: string }).organizationId || '').trim();
  if (!name) return res.status(400).json({ ok: false, error: 'name обязателен' });
  try {
    // A clinicId-only request must still enter canonical PersonRole authorization
    // when the clinic already has a canonical Organization record.
    if (!organizationId && clinicId) {
      organizationId = (await resolveOrganizationIdForClinic(clinicId)) || '';
    }
    if (organizationId) {
      const targetOrganization = await prisma.organization.findFirst({
        where: { id: organizationId, archivedAt: null },
        select: { id: true, type: true, originalId: true, settings: true },
      });
      if (!targetOrganization) return res.status(404).json({ ok: false, error: 'Организация не найдена' });
      const targetType = String(targetOrganization.type || '').trim().toUpperCase();
      const targetClinicId = targetType === 'CLINIC' ? String(targetOrganization.originalId || '').trim() : '';
      if (targetType === 'CLINIC' && (!targetClinicId || (clinicId && clinicId !== targetClinicId))) {
        return res.status(403).json({ ok: false, error: 'Клиника не соответствует целевой организации' });
      }
      if (targetType !== 'CLINIC' && clinicId) {
        return res.status(403).json({ ok: false, error: 'Нельзя смешивать клинический и партнёрский контексты' });
      }
      const candidateBranch: BranchRow = {
        id: '',
        organization_id: organizationId,
        clinic_id: targetClinicId || null,
        code: '',
        name: '',
        city: null,
        address: null,
        phone: null,
        active: true,
        is_default: false,
        settings: null,
        created_at: new Date(),
        updated_at: new Date(),
      };
      const authz = targetClinicId
        ? await authorizeMemberBranch(req.user!.id, targetClinicId, candidateBranch, true, false, req.user?.role === 'SUPERADMIN', req.user?.role)
        : await authorizeOrganizationBranch(req.user!.id, organizationId, candidateBranch, true, false, req.user?.role === 'SUPERADMIN');
      if (!authz.allowed) return res.status(authz.status).json({ ok: false, error: authz.error });
      const branchClinicId = targetClinicId || '';
      const billingType = resolveBranchBillingOrganizationType(targetOrganization.type, targetOrganization.settings);
      const organizationType = billingType || targetType;
      if (billingType === 'CLINIC') {
        const activeRows = await prisma.$queryRaw<Array<{ count: bigint }>>`
          SELECT COUNT(*)::bigint AS count FROM "branches"
          WHERE "active" = true
            AND (
              "organization_id" = ${organizationId}
              OR (
                ${Boolean(branchClinicId)}
                AND "organization_id" IS NULL
                AND "clinic_id" = ${branchClinicId}
              )
            )
        `;
        const activeBranches = Number(activeRows[0]?.count ?? 0);
        let plan: string | undefined;
        if (branchClinicId) {
          const subscription = await prisma.subscription.findUnique({
            where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: branchClinicId } },
            select: { plan: true },
          });
          plan = subscription?.plan;
        }
        if (!canCreateClinicBranch(activeBranches, plan)) {
          return res.status(409).json({
            ok: false,
            error: 'Для создания дополнительного филиала клиники требуется тариф NETWORK',
            code: 'BRANCH_PLAN_REQUIRED',
            data: { organizationId, organizationType, activeBranches, plan: plan || null, requiredPlan: 'NETWORK' },
          });
        }
      } else if (billingType && isBranchBillingOrganizationType(billingType)) {
        const activeRows = await prisma.$queryRaw<Array<{ count: bigint }>>`
          SELECT COUNT(*)::bigint AS count FROM "branches"
          WHERE "organization_id" = ${organizationId} AND "active" = true
        `;
        const activeBranches = Number(activeRows[0]?.count ?? 0);
        const quote = quoteBranchSubscription(billingType, activeBranches + 1);
        if (!quote.enabled) {
          return res.status(409).json({
            ok: false,
            error: quote.reason || 'Филиальная подписка недоступна для этой организации',
            code: 'BRANCH_PLAN_REQUIRED',
            data: { organizationId, organizationType, activeBranches, prospectiveBranches: activeBranches + 1, monthlyAmountTenge: quote.monthlyAmountTenge },
          });
        }
      }
      const branchCode = normalizeBranchCode(code || name);
      if (await branchCodeTaken(organizationId, branchCode, undefined, branchClinicId || null)) {
        return res.status(409).json({ ok: false, error: 'Филиал с таким кодом уже существует', code: 'BRANCH_CODE_CONFLICT' });
      }
      const branchId = uid();
      const rows = await prisma.$queryRaw<BranchRow[]>`
        INSERT INTO "branches"
          ("id", "organization_id", "clinic_id", "code", "name", "city", "address", "phone", "active", "isDefault", "created_at", "updated_at", "settings")
        VALUES
          (${branchId}, ${organizationId}, ${branchClinicId || null}, ${branchCode}, ${name.trim()}, ${city || null}, ${address || null}, ${phone || null}, true,
            NOT EXISTS (
              SELECT 1 FROM "branches" prior_branch
              WHERE prior_branch."organization_id" = ${organizationId}
                OR (
                  ${Boolean(branchClinicId)}
                  AND prior_branch."organization_id" IS NULL
                  AND prior_branch."clinic_id" = ${branchClinicId}
                )
            ), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ${settings ?? null})
        RETURNING "id", "organization_id", "clinic_id", "code", "name", "city", "address", "phone", "active", "isDefault" AS is_default, "settings", "created_at" AS created_at, "updated_at" AS updated_at
      `;
      await auditFromReq(req, { action: 'branch.created', entity: 'branch', entityId: branchId, details: { organizationId, code: branchCode } });
      return res.status(201).json({ ok: true, data: serialize(rows[0]) });
    }
    if (!clinicId) return res.status(400).json({ ok: false, error: 'organizationId или clinicId обязателен' });
    const member = await membership(req.user!.id, clinicId);
    if (!member || !['OWNER', 'ADMIN'].includes(member.role)) return res.status(403).json({ ok: false, error: 'Только Руководитель или Администратор может управлять филиалами' });
    const clinicOrganizationId = await resolveOrganizationIdForClinic(clinicId);
    const activeRows = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM "branches"
      WHERE "clinic_id" = ${clinicId} AND "active" = true
    `;
    const activeBranches = Number(activeRows[0]?.count ?? 0);
    const subscription = await prisma.subscription.findUnique({
      where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: clinicId } },
      select: { plan: true },
    });
    if (!canCreateClinicBranch(activeBranches, subscription?.plan)) {
      return res.status(409).json({
        ok: false,
        error: 'Для создания дополнительного филиала клиники требуется тариф NETWORK',
        code: 'BRANCH_PLAN_REQUIRED',
        data: { clinicId, activeBranches, plan: subscription?.plan || null, requiredPlan: 'NETWORK' },
      });
    }
    const branchCode = normalizeBranchCode(code || name);
    if (await branchCodeTaken(clinicOrganizationId, branchCode, undefined, clinicId)) {
      return res.status(409).json({ ok: false, error: 'Филиал с таким кодом уже существует', code: 'BRANCH_CODE_CONFLICT' });
    }
    const branchId = uid();
    const rows = await prisma.$queryRaw<BranchRow[]>`
      INSERT INTO "branches"
        ("id", "organization_id", "clinic_id", "code", "name", "city", "address", "phone", "active", "isDefault", "created_at", "updated_at", "settings")
      VALUES
        (${branchId}, ${clinicOrganizationId}, ${clinicId}, ${branchCode}, ${name.trim()}, ${city || null}, ${address || null}, ${phone || null}, true,
          NOT EXISTS (SELECT 1 FROM "branches" WHERE "clinic_id" = ${clinicId}), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ${settings ?? null})
      RETURNING "id", "organization_id", "clinic_id", "code", "name", "city", "address", "phone", "active", "isDefault" AS is_default, "settings", "created_at" AS created_at, "updated_at" AS updated_at
    `;
    return res.status(201).json({ ok: true, data: serialize(rows[0]) });
  } catch (error: any) {
    if (error?.code === '23505' || String(error?.message || '').includes('branches_clinic_id_code_key') || String(error?.message || '').includes('branches_organization_id_code_key')) {
      return res.status(409).json({ ok: false, error: 'Филиал с таким кодом уже существует', code: 'BRANCH_CODE_CONFLICT' });
    }
    console.error('[branches] create', error); return res.status(500).json({ ok: false, error: 'Не удалось создать филиал' });
  }
});

branchesRouter.patch('/:id', enforceTargetClinicTrial, async (req: AuthRequest, res) => {
  const branchId = String(req.params.id);
  const { name, code, city, address, phone, active, settings } = req.body as { name?: string; code?: string; city?: string; address?: string; phone?: string; active?: boolean; settings?: unknown };
  try {
    const branch = await loadBranch(branchId);
    if (!branch) return res.status(404).json({ ok: false, error: 'Филиал не найден' });
    if (branch.organization_id && !branch.clinic_id) {
      const authz = await authorizeOrganizationBranch(req.user!.id, branch.organization_id, branch, true, false, req.user?.role === 'SUPERADMIN');
      if (!authz.allowed) return res.status(authz.status).json({ ok: false, error: authz.error });
    } else if (branch.clinic_id) {
      const authz = await authorizeMemberBranch(req.user!.id, branch.clinic_id, branch, true, false, req.user?.role === 'SUPERADMIN', req.user?.role);
      if (!authz.allowed) return res.status(authz.status).json({ ok: false, error: authz.error });
    } else {
      return res.status(409).json({ ok: false, error: 'Филиал не связан с организацией' });
    }
    if (active === false && branch.is_default) {
      const counts = await prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*)::bigint AS count FROM "branches"
        WHERE "active" = true
          AND (
            "organization_id" = ${branch.organization_id}
            OR (
              ${Boolean(branch.clinic_id)}
              AND "organization_id" IS NULL
              AND "clinic_id" = ${branch.clinic_id}
            )
          )
      `;
      if (Number(counts[0]?.count ?? 0) <= 1) return res.status(409).json({ ok: false, error: 'Нельзя отключить единственный активный филиал' });
    }
    const nextCode = code === undefined ? branch.code : normalizeBranchCode(code, 'BRANCH');
    if (nextCode !== branch.code && (branch.organization_id || branch.clinic_id) && await branchCodeTaken(branch.organization_id, nextCode, branchId, branch.clinic_id)) {
      return res.status(409).json({ ok: false, error: 'Филиал с таким кодом уже существует', code: 'BRANCH_CODE_CONFLICT' });
    }
    const updated = await prisma.$queryRaw<BranchRow[]>`
      UPDATE "branches" SET "code" = ${nextCode}, "name" = COALESCE(${name ?? null}, "name"), "city" = ${city === undefined ? branch.city : city || null}, "address" = ${address === undefined ? branch.address : address || null}, "phone" = ${phone === undefined ? branch.phone : phone || null}, "active" = COALESCE(${active ?? null}, "active"), "settings" = ${settings === undefined ? branch.settings : settings}, "updated_at" = CURRENT_TIMESTAMP
      WHERE "id" = ${branchId}
      RETURNING "id", "organization_id", "clinic_id", "code", "name", "city", "address", "phone", "active", "isDefault" AS is_default, "settings", "created_at" AS created_at, "updated_at" AS updated_at
    `;
    await auditFromReq(req, { action: active === false ? 'branch.archived' : 'branch.updated', entity: 'branch', entityId: branchId, details: { active, code: nextCode } });
    return res.json({ ok: true, data: serialize(updated[0]) });
  } catch (error: any) {
    if (error?.code === '23505') return res.status(409).json({ ok: false, error: 'Филиал с таким кодом уже существует', code: 'BRANCH_CODE_CONFLICT' });
    console.error('[branches] update', error); return res.status(500).json({ ok: false, error: 'Не удалось изменить филиал' });
  }
});

branchesRouter.post('/:id/workspace', async (req: AuthRequest, res) => {
  const branchId = String(req.params.id);
  try {
    const branch = await loadBranch(branchId);
    if (!branch) return res.status(404).json({ ok: false, error: 'Филиал не найден' });
    const authz = branch.organization_id && !branch.clinic_id
      ? await authorizeOrganizationBranchWorkspace(req.user!.id, branch.organization_id, branch)
      : branch.clinic_id
        ? await authorizeMemberBranch(req.user!.id, branch.clinic_id, branch, false, false, req.user?.role === 'SUPERADMIN', req.user?.role)
        : { allowed: false, status: 404, error: 'Филиал не связан с организацией' };
    if (!authz.allowed) return res.status(authz.status).json({ ok: false, error: authz.error });
    if (!branch.active) return res.status(409).json({ ok: false, error: 'Архивный филиал нельзя открыть как рабочее пространство', code: 'BRANCH_ARCHIVED' });
    return res.json({ ok: true, data: { branch: serialize(branch), context: { organizationId: branch.organization_id, clinicId: branch.clinic_id, branchId: branch.id } } });
  } catch (error) {
    console.error('[branches] workspace', error);
    return res.status(500).json({ ok: false, error: 'Не удалось открыть рабочее пространство филиала' });
  }
});

branchesRouter.get('/:id/members', async (req: AuthRequest, res) => {
  const branchId = String(req.params.id);
  try {
    const branch = await loadBranch(branchId);
    if (!branch) return res.status(404).json({ ok: false, error: 'Филиал не найден' });
    if (branch.clinic_id) {
      const authz = await authorizeMemberBranch(req.user!.id, branch.clinic_id, branch, false, true, req.user?.role === 'SUPERADMIN', req.user?.role);
      if (!authz.allowed) return res.status(authz.status).json({ ok: false, error: authz.error });
      const canonicalClinicId = await resolveOrganizationIdForClinic(branch.clinic_id);
      if (canonicalClinicId) {
        const rows = await prisma.$queryRaw<Array<{ id: string; user_id: string | null; full_name: string; email: string | null; roles: string }>>`
          SELECT p."id", p."userId" AS user_id, p."fullName" AS full_name,
            COALESCE(u."email", p."email") AS email,
            STRING_AGG(DISTINCT r."key", ',') AS roles
          FROM "branch_members" bm
          JOIN "persons" p ON p."id" = bm."personId"
          LEFT JOIN "users" u ON u."id" = p."userId"
          JOIN "person_roles" pr ON pr."personId" = p."id"
            AND pr."scopeType" = 'organization'
            AND pr."scopeId" = ${canonicalClinicId}
          JOIN "roles" r ON r."id" = pr."roleId"
          WHERE bm."branchId" = ${branchId}
            AND bm."active" = true
            AND p."organization_id" = ${canonicalClinicId}
          GROUP BY p."id", p."userId", p."fullName", u."email", p."email"
          ORDER BY p."fullName"`;
        return res.json({ ok: true, data: rows.map((row) => ({
          id: row.id,
          userId: row.user_id,
          name: row.full_name,
          email: row.email,
          role: row.roles,
          branchId,
          active: true,
        })) });
      }
      const rows = await prisma.$queryRaw<Array<{ id:string; first_name:string|null; last_name:string|null; email:string|null; role:string; branch_id:string|null }>>`
        SELECT u."id", u."firstName" AS first_name, u."lastName" AS last_name, u."email", cm."role", cm."branch_id"
        FROM "clinic_members" cm JOIN "users" u ON u."id"=cm."userId"
        WHERE cm."clinicId"=${branch.clinic_id} AND cm."branch_id"=${branchId}
        ORDER BY u."firstName", u."lastName"`;
      return res.json({ok:true,data:rows.map(r=>({id:r.id,name:[r.first_name,r.last_name].filter(Boolean).join(' ')||r.email||'Сотрудник',email:r.email,role:r.role,branchId:r.branch_id}))});
    }
    if (!branch.organization_id) return res.status(404).json({ok:false,error:'Филиал не найден'});
    const authz = await authorizeOrganizationBranch(req.user!.id, branch.organization_id, branch, false, true, req.user?.role === 'SUPERADMIN');
    if (!authz.allowed) return res.status(authz.status).json({ok:false,error:authz.error});
    const rows = await prisma.$queryRaw<Array<{id:string;user_id:string|null;full_name:string;email:string|null;person_type:string;active:boolean}>>`
      SELECT p."id", p."userId" AS user_id, p."fullName" AS full_name, COALESCE(u."email",p."email") AS email, p."personType" AS person_type, bm."active" AS active
      FROM "branch_members" bm JOIN "persons" p ON p."id"=bm."personId"
      LEFT JOIN "users" u ON u."id"=p."userId"
      WHERE bm."branchId"=${branchId}
        AND bm."active" = true
        AND p."organization_id" = ${branch.organization_id}
        AND EXISTS (
          SELECT 1
          FROM "person_roles" pr
          WHERE pr."personId" = p."id"
            AND pr."scopeType" = 'organization'
            AND pr."scopeId" = ${branch.organization_id}
        )
      ORDER BY p."fullName"`;
    return res.json({ok:true,data:rows.map(r=>({id:r.id,userId:r.user_id,name:r.full_name,email:r.email,role:r.person_type,branchId,active:r.active}))});
  } catch(error){console.error('[branches] members list',error);return res.status(500).json({ok:false,error:'Не удалось получить сотрудников филиала'});}
});

branchesRouter.post('/:id/members/:userId', enforceTargetClinicTrial, async (req: AuthRequest, res) => {
  const branchId=String(req.params.id), userId=String(req.params.userId);
  try {
    const branch=await loadBranch(branchId);
    if(!branch)return res.status(404).json({ok:false,error:'Филиал не найден'});
    if(branch.clinic_id){
      const authz=await authorizeMemberBranch(req.user!.id,branch.clinic_id,branch,true,false,req.user?.role === 'SUPERADMIN', req.user?.role);
      if(!authz.allowed)return res.status(authz.status).json({ok:false,error:authz.error});
      if(!branch.active)return res.status(409).json({ok:false,error:'Нельзя назначать сотрудников в архивный филиал',code:'BRANCH_ARCHIVED'});
      const canonicalClinicId = await resolveOrganizationIdForClinic(branch.clinic_id);
      if (canonicalClinicId) {
        const targetPerson = await organizationPerson(userId, canonicalClinicId);
        if (!targetPerson) return res.status(404).json({ ok: false, error: 'Пользователь не является участником этой организации' });
      } else {
        const target = await prisma.clinicMember.findUnique({ where: { userId_clinicId: { userId, clinicId: branch.clinic_id } } });
        if (!target) return res.status(404).json({ ok: false, error: 'Сотрудник не является участником клиники' });
      }
      const assigned = await syncClinicBranchAssignment(userId, branch.clinic_id, branchId, true);
      if (!assigned) return res.status(404).json({ok:false,error:'Не удалось назначить сотрудника в филиал'});
      await auditFromReq(req, { action: 'branch.member_assigned', entity: 'branch', entityId: branchId, details: { userId } });
    return res.json({ok:true,data:{userId,branchId}});
    }
    if(!branch.organization_id)return res.status(404).json({ok:false,error:'Филиал не найден'});
    const authz=await authorizeOrganizationBranch(req.user!.id,branch.organization_id,branch,true,false,req.user?.role === 'SUPERADMIN');
    if(!authz.allowed)return res.status(authz.status).json({ok:false,error:authz.error});
    if(!branch.active)return res.status(409).json({ok:false,error:'Нельзя назначать сотрудников в архивный филиал',code:'BRANCH_ARCHIVED'});
    const person=await organizationPerson(userId,branch.organization_id);
    if(!person)return res.status(404).json({ok:false,error:'Пользователь не является участником этой организации'});
    await prisma.branchMember.upsert({where:{personId_branchId:{personId:person.id,branchId}},create:{id:uid(),personId:person.id,branchId,active:true},update:{active:true}});
    await auditFromReq(req, { action: 'branch.member_assigned', entity: 'branch', entityId: branchId, details: { userId } });
    return res.json({ok:true,data:{userId,branchId}});
  }catch(error){console.error('[branches] assign member',error);return res.status(500).json({ok:false,error:'Не удалось назначить сотрудника'});}
});

branchesRouter.patch('/:id/members/:userId/status', enforceTargetClinicTrial, async (req: AuthRequest, res) => {
  const branchId=String(req.params.id), userId=String(req.params.userId);
  const body = req.body as { active?: boolean };
  if (typeof body.active !== 'boolean') return res.status(400).json({ok:false,error:'active обязателен'});
  const active = body.active;
  try {
    const branch=await loadBranch(branchId);
    if(!branch)return res.status(404).json({ok:false,error:'Филиал не найден'});
    if(branch.clinic_id){
      const authz=await authorizeMemberBranch(req.user!.id,branch.clinic_id,branch,true,false,req.user?.role === 'SUPERADMIN', req.user?.role);
      if(!authz.allowed)return res.status(authz.status).json({ok:false,error:authz.error});
      if (active && !branch.active)return res.status(409).json({ok:false,error:'Нельзя включить сотрудника в архивном филиале',code:'BRANCH_ARCHIVED'});
      const canonicalClinicId = await resolveOrganizationIdForClinic(branch.clinic_id);
      if (canonicalClinicId) {
        const targetPerson = active
          ? await organizationPerson(userId, canonicalClinicId)
          : await retainedOrganizationPerson(userId, canonicalClinicId);
        if (!targetPerson) return res.status(404).json({ ok: false, error: 'Пользователь не найден в этой организации' });
      } else {
        const target = await prisma.clinicMember.findUnique({ where: { userId_clinicId: { userId, clinicId: branch.clinic_id } } });
        if (!target) return res.status(404).json({ ok: false, error: 'Сотрудник не найден в клинике' });
        if (!active && target.branchId !== branchId) return res.status(404).json({ ok: false, error: 'Сотрудник не закреплён за этим филиалом' });
        if (active && target.branchId && target.branchId !== branchId) return res.status(409).json({ ok: false, error: 'Сотрудник уже закреплён за другим филиалом', code: 'BRANCH_MEMBER_ASSIGNED_ELSEWHERE' });
      }
      const changed = await syncClinicBranchAssignment(userId, branch.clinic_id, branchId, active);
      if (!changed) return res.status(404).json({ok:false,error:'Сотрудник не закреплён за этим филиалом'});
      await auditFromReq(req,{action:active?'branch.member_enabled':'branch.member_disabled',entity:'branch',entityId:branchId,details:{userId,active}});
      return res.json({ok:true,data:{userId,branchId,active}});
    }
    if(!branch.organization_id)return res.status(404).json({ok:false,error:'Филиал не найден'});
    const authz=await authorizeOrganizationBranch(req.user!.id,branch.organization_id,branch,true,false,req.user?.role === 'SUPERADMIN');
    if(!authz.allowed)return res.status(authz.status).json({ok:false,error:authz.error});
    if (active && !branch.active)return res.status(409).json({ok:false,error:'Нельзя включить сотрудника в архивном филиале',code:'BRANCH_ARCHIVED'});
    const person=active
      ? await organizationPerson(userId,branch.organization_id)
      : await retainedOrganizationPerson(userId,branch.organization_id);
    if(!person)return res.status(404).json({ok:false,error:'Пользователь не найден в этой организации'});
    const changed=await prisma.branchMember.updateMany({where:{personId:person.id,branchId},data:{active}});
    if(!changed.count)return res.status(404).json({ok:false,error:'Сотрудник не закреплён за этим филиалом'});
    await auditFromReq(req,{action:active?'branch.member_enabled':'branch.member_disabled',entity:'branch',entityId:branchId,details:{userId,active}});
    return res.json({ok:true,data:{userId,branchId,active}});
  }catch(error){console.error('[branches] member status',error);return res.status(500).json({ok:false,error:'Не удалось изменить доступ сотрудника'});}
});
branchesRouter.delete('/:id/members/:userId', enforceTargetClinicTrial, async (req: AuthRequest, res) => {
  const branchId=String(req.params.id), userId=String(req.params.userId);
  try {
    const branch=await loadBranch(branchId);
    if(!branch)return res.status(404).json({ok:false,error:'Филиал не найден'});
    if(branch.clinic_id){
      const authz=await authorizeMemberBranch(req.user!.id,branch.clinic_id,branch,true,false,req.user?.role === 'SUPERADMIN', req.user?.role);
      if(!authz.allowed)return res.status(authz.status).json({ok:false,error:authz.error});
      const removed = await syncClinicBranchAssignment(userId, branch.clinic_id, branchId, false);
      if (!removed) return res.status(404).json({ok:false,error:'Сотрудник не закреплён за этим филиалом'});
      await auditFromReq(req, { action: 'branch.member_unassigned', entity: 'branch', entityId: branchId, details: { userId } });
    return res.json({ok:true,data:{userId,branchId:null}});
    }
    if(!branch.organization_id)return res.status(404).json({ok:false,error:'Филиал не найден'});
    const authz=await authorizeOrganizationBranch(req.user!.id,branch.organization_id,branch,true,false,req.user?.role === 'SUPERADMIN');
    if(!authz.allowed)return res.status(authz.status).json({ok:false,error:authz.error});
    const person=await retainedOrganizationPerson(userId,branch.organization_id);
    if(!person)return res.status(404).json({ok:false,error:'Пользователь не найден в этой организации'});
    await prisma.branchMember.deleteMany({where:{personId:person.id,branchId}});
    await auditFromReq(req, { action: 'branch.member_unassigned', entity: 'branch', entityId: branchId, details: { userId } });
    return res.json({ok:true,data:{userId,branchId:null}});
  }catch(error){console.error('[branches] unassign member',error);return res.status(500).json({ok:false,error:'Не удалось убрать сотрудника из филиала'});}
});

branchesRouter.post('/:id/default', enforceTargetClinicTrial, async (req: AuthRequest, res) => {
  const branchId = String(req.params.id);
  try {
    const branch = await loadBranch(branchId);
    if (!branch) return res.status(404).json({ ok: false, error: 'Филиал не найден' });
    if (branch.organization_id && !branch.clinic_id) {
      const authz = await authorizeOrganizationBranch(req.user!.id, branch.organization_id, branch, true, false, req.user?.role === 'SUPERADMIN');
      if (!authz.allowed) return res.status(authz.status).json({ ok: false, error: authz.error });
      if (!branch.active) return res.status(409).json({ ok: false, error: 'Архивный филиал нельзя назначить основным', code: 'BRANCH_ARCHIVED' });
      await prisma.$transaction(async tx => {
        await tx.$executeRaw`UPDATE "branches" SET "isDefault" = false, "updated_at" = CURRENT_TIMESTAMP WHERE "organization_id" = ${branch.organization_id}`;
        await tx.$executeRaw`UPDATE "branches" SET "isDefault" = true, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = ${branchId}`;
      });
    } else if (branch.clinic_id) {
      const authz = await authorizeMemberBranch(req.user!.id, branch.clinic_id, branch, true, false, req.user?.role === 'SUPERADMIN', req.user?.role);
      if (!authz.allowed) return res.status(authz.status).json({ ok: false, error: authz.error });
      if (!branch.active) return res.status(409).json({ ok: false, error: 'Архивный филиал нельзя назначить основным', code: 'BRANCH_ARCHIVED' });
      await prisma.$transaction(async tx => {
        await tx.$executeRaw`UPDATE "branches" SET "isDefault" = false, "updated_at" = CURRENT_TIMESTAMP WHERE "clinic_id" = ${branch.clinic_id}`;
        await tx.$executeRaw`UPDATE "branches" SET "isDefault" = true, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = ${branchId}`;
      });
    } else return res.status(409).json({ ok: false, error: 'Филиал не связан с организацией' });
    const updated = await loadBranch(branchId);
    return res.json({ ok: true, data: updated ? serialize(updated) : null });
  } catch (error) { console.error('[branches] default', error); return res.status(500).json({ ok: false, error: 'Не удалось назначить основной филиал' }); }
});

export default branchesRouter;
