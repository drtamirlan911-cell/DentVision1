import { Router } from 'express';
import prisma from '../../lib/prisma.js';
import { CLINIC_ROLE_BY_KEY } from '../../lib/clinicRoleAccessRegistry.js';
import { Prisma } from '@prisma/client';
import { authenticate, branchMatchesOrganization } from '../../middleware/auth.js';
import { generateTokens } from '../../lib/jwt.js';
import { resolveUserPermissions, resolveUserPermissionOverrides } from '../../lib/resolvePermissions.js';
import { resolveSupplierWorkspacePermissions } from '../supplier-workspace/supplierAccessPolicy.js';
import { uid } from '../../lib/helpers.js';
import { resolveClinicAccess } from '../../lib/orgContext.js';
import { resolveClinicAccess as resolveClinicSubscriptionAccess } from '../billing/planEntitlements.js';
import { attachWorkspaceBranchHints, buildWorkspaceContexts, roleLabelFor, shouldAttachMemberPartnerBranchHint, userRoleForPartnerRole } from './contexts.js';
import { PARTNER_ROLE_BY_KEY, isPartnerOrganizationOwnerRole, isPartnerOrganizationStaffManagerRole, type PartnerRoleFamily } from '../../lib/roleAccessRegistry.js';
import { grantDiagnosticsAccess } from '../diagnostics/diagnostics.service.js';
import type { ScopeType } from './contexts.js';
import {
  acceptInvitation,
  canManageMembers,
  canManageInvitations,
  createInvitation,
  rejectInvitation,
  isOrganizationMemberRoleAllowed,
  laboratoryTypeFromSettings,
  EMPLOYER_INVITE_ROLES,
} from './invitations.service.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import type { UserRole } from '@prisma/client';
import { auditFromReq, writeAuditLog } from '../compliance/audit.service.js';
import { canGrantMemberPermission, isProtectedOrganizationOwner, isReservedMemberPermission, validateMemberPermissionOverrides } from '../../iam/memberAccessPolicy.js';

/** Roles allowed to manage clinic staff, mirroring MEMBER_MANAGER_ROLES for the other org types. */
const CLINIC_MANAGER_ROLES = ['OWNER', 'ADMIN', 'DIRECTOR'];

export async function canManageRolesFor(
  user: { id: string; role: string },
  org: { id: string; type: string; originalId: string | null; archivedAt?: Date | null } | null,
): Promise<boolean> {
  if (org?.archivedAt) return false;
  if (user.role === 'SUPERADMIN') return true;
  if (!org) return false;
  if (org.type === 'CLINIC') {
    const clinicId = org.originalId || org.id;
    const access = await resolveClinicAccess(user.id, clinicId);
    return !!access && CLINIC_MANAGER_ROLES.includes(String(access.role).toUpperCase());
  }
  return canManageMembers(user.id, org, false);
}


/** Expired clinic trials keep IAM reads/context switching, but block staff-role mutations. */
export async function ensureClinicSubscriptionWritableForOrganization(
  req: AuthRequest,
  res: any,
  organization: { id: string; type: string; originalId: string | null } | null,
): Promise<boolean> {
  if (req.user?.role === 'SUPERADMIN' || !organization || String(organization.type).toUpperCase() !== 'CLINIC') return true;
  const clinicId = String(organization.originalId || '').trim();
  if (!clinicId) {
    res.status(503).json({ ok: false, error: 'Не удалось определить клинику для проверки подписки', code: 'CLINIC_ACCESS_UNVERIFIED' });
    return false;
  }
  try {
    const access = await resolveClinicSubscriptionAccess(clinicId);
    if (!access) {
      res.status(503).json({ ok: false, error: 'Не удалось проверить подписку клиники', code: 'CLINIC_ACCESS_UNVERIFIED' });
      return false;
    }
    if (access.writeBlocked) {
      res.status(402).json({ ok: false, error: 'Клиника работает в режиме только для чтения после окончания пробного периода.', code: 'SUBSCRIPTION_EXPIRED' });
      return false;
    }
    return true;
  } catch (error) {
    console.error('[iam] clinic subscription write gate', error);
    res.status(503).json({ ok: false, error: 'Не удалось проверить подписку клиники', code: 'CLINIC_ACCESS_UNVERIFIED' });
    return false;
  }
}

export function canAssignPlatformScope(userRole: string): boolean {
  return String(userRole).toUpperCase() === 'SUPERADMIN';
}

export const iamRouter = Router();
iamRouter.use(authenticate);

// Platform owners operate through the platform console, never a clinic or partner IAM scope.
iamRouter.use((req: AuthRequest, res, next) => {
  if (req.user?.role === 'PLATFORM_OWNER'
    && !(req.method === 'GET' && ['/permissions', '/types', '/me/contexts'].includes(req.path))) {
    return res.status(403).json({
      ok: false,
      error: 'Владелец платформы не имеет доступа к управлению организациями и их сотрудниками',
      code: 'PLATFORM_OWNER_GLOBAL_SCOPE_ONLY',
    } satisfies ApiResponse);
  }
  return next();
});

iamRouter.get('/permissions', async (req: AuthRequest, res) => {
  const role = req.user?.role;
  try {
    const scopeId = (req.user as any)?.organizationId || (req.user as any)?.clinicId;
    const permissions = await resolveUserPermissions(req.user!.id, scopeId);
    return res.json({ ok: true, data: { role, permissions, db: true } } satisfies ApiResponse);
  } catch {
    return res.status(500).json({ ok: false, error: 'Не удалось получить права' } satisfies ApiResponse);
  }
});

iamRouter.get('/types', async (_req: AuthRequest, res) => {
  try {
    const orgTypes = await prisma.organization.groupBy({ by: ['type'], _count: true });
    const personTypes = await prisma.person.groupBy({ by: ['personType'], _count: true });
    return res.json({ ok: true, data: { organizationTypes: orgTypes.map((t) => ({ type: t.type, count: t._count })), personTypes: personTypes.map((t) => ({ type: t.personType, count: t._count })) } } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM types error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить типы' } satisfies ApiResponse);
  }
});

iamRouter.get('/me/contexts', async (req: AuthRequest, res) => {
  try {
    if (req.user?.role === 'PLATFORM_OWNER') {
      return res.json({ ok: true, data: { contexts: [] } } satisfies ApiResponse);
    }
    const userId = req.user!.id;
    const [memberships, supplierMemberships, lecturer, diagnosticCenterMemberships, laboratoryMemberships] = await Promise.all([
      prisma.clinicMember.findMany({ where: { userId }, select: { id: true, role: true, clinicId: true, joinedAt: true, clinic: { select: { id: true, name: true, plan: true, logo: true } } }, orderBy: { joinedAt: 'asc' } }),
      prisma.supplierMember.findMany({ where: { userId }, select: { id: true, role: true, supplierId: true, createdAt: true, supplier: { select: { id: true, name: true, status: true } } }, orderBy: { createdAt: 'asc' } }),
      prisma.lecturer.findUnique({ where: { userId }, select: { id: true, level: true, academy: { select: { id: true, name: true } } } }),
      prisma.diagnosticCenterMember.findMany({ where: { userId }, select: { id: true, role: true, centerId: true, createdAt: true, center: { select: { id: true, name: true, logo: true } } }, orderBy: { createdAt: 'asc' } }),
      prisma.laboratoryMember.findMany({ where: { userId }, select: { id: true, role: true, labId: true, createdAt: true, lab: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' } }),
    ]);
    // Context discovery is a read-model endpoint. A broken/stale canonical Person
    // graph must not turn the entire workspace switcher into HTTP 500: legacy
    // memberships are still valid compatibility evidence and authorization remains
    // enforced by context switching endpoints.
    const persons = await prisma.person.findMany({
      where: { userId },
      include: {
        organization: { select: { id: true, name: true, type: true, logo: true, originalId: true, archivedAt: true } },
        personRoles: { include: { role: true } },
        branchMemberships: {
          where: { active: true },
          orderBy: { createdAt: 'asc' },
          select: { branchId: true, branch: { select: { organizationId: true, active: true } } },
        },
      },
    }).catch((error) => {
      console.error('IAM contexts: canonical person read failed; using legacy memberships', error);
      return [];
    });
    const archivedOrganizationIds = new Set(persons.filter((person) => person.organization?.archivedAt).map((person) => person.organization!.id));
    const archivedClinicIds = new Set([
      ...persons.filter((person) => person.organization?.archivedAt && person.organization.type === 'CLINIC' && person.organization.originalId).map((person) => person.organization!.originalId!),
      ...(await prisma.organization.findMany({
        where: {
          originalType: 'Clinic',
          originalId: { in: memberships.map((membership) => membership.clinicId) },
          archivedAt: { not: null },
        },
        select: { originalId: true },
      })).map((organization) => organization.originalId).filter((id): id is string => Boolean(id)),
    ]);
    const contexts = buildWorkspaceContexts({ memberships, supplierMemberships, lecturer, diagnosticCenterMemberships, laboratoryMemberships, persons })
      .filter((context) => !archivedOrganizationIds.has(context.organizationId || '') && !(context.scopeType === 'CLINIC' && archivedClinicIds.has(context.scopeId)));

    // Canonical partner workspaces must remain discoverable from PersonRole
    // even when a legacy DiagnosticCenterMember/LaboratoryMember row is absent
    // or temporarily stale. Only an organization-scoped PersonRole for this
    // exact user + organization can materialize the context.
    const partnerRolePattern = /^(diagnostic_|medical_lab_|dental_lab_|employer_|lab_coordinator|dental_technician|cad_designer|ceramist|orthodontic_technician|qc_specialist|lab_finance)/i;
    const academyRolePattern = /^(lecturer|academy_)/i;
    for (const person of persons) {
      const org = person.organization;
      if (!org || org.archivedAt) continue;
      const scopedRole = person.personRoles
        ?.find((personRole) =>
          personRole.scopeType === 'organization' &&
          personRole.scopeId === org.id &&
          partnerRolePattern.test(personRole.role.key),
        )?.role.key;
      if (!scopedRole) continue;
      const scopeType = ({ DIAGNOSTIC_CENTER: 'DIAGNOSTIC_CENTER', LABORATORY: 'LABORATORY', EMPLOYER: 'EMPLOYER' } as Record<string, ScopeType>)[org.type];
      if (!scopeType) continue;
      const scopeId = org.originalId || org.id;
      const id = scopeType + ':' + scopeId;
      if (!contexts.some((context) => context.id === id)) {
        contexts.push({
          id,
          scopeType,
          scopeId,
          organizationId: org.id,
          name: org.name,
          roleKey: scopedRole,
          roleLabel: roleLabelFor(scopedRole),
          personType: person.personType,
          logo: org.logo ?? null,
        });
      }
    }

    // Read the canonical PersonRole relation directly as a second read-model path.
    // This remains fail-closed: only an organization-scoped partner PersonRole can
    // materialize a partner workspace; legacy memberships alone never authorize it.
    const canonicalPartnerAssignments = await prisma.personRole.findMany({
      where: {
        scopeType: 'organization',
        scopeId: { not: null },
        person: { userId },
        role: { key: { startsWith: 'diagnostic_' } },
      },
      include: {
        role: true,
        person: {
          include: { organization: { select: { id: true, name: true, type: true, logo: true, originalId: true, archivedAt: true } } },
        },
      },
    }).catch((error) => {
      console.error('IAM contexts: diagnostic PersonRole read failed; retaining legacy/canonical base contexts', error);
      return [];
    });
    const canonicalAssignments = await prisma.personRole.findMany({
      where: {
        scopeType: 'organization',
        scopeId: { not: null },
        person: { userId },
        role: {
          key: {
            in: [
              'medical_lab_owner', 'medical_lab_admin', 'medical_lab_manager', 'medical_lab_reception',
              'medical_lab_technician', 'medical_lab_validator', 'medical_lab_doctor', 'medical_lab_finance',
              'medical_lab_quality', 'dental_lab_owner', 'dental_lab_admin', 'dental_lab_manager',
              'lab_coordinator', 'dental_technician', 'cad_designer', 'ceramist', 'orthodontic_technician',
              'qc_specialist', 'lab_finance', 'employer_owner', 'employer_recruiter', 'employer_viewer',
            ],
          },
        },
      },
      include: {
        role: true,
        person: {
          include: { organization: { select: { id: true, name: true, type: true, logo: true, originalId: true, archivedAt: true } } },
        },
      },
    }).catch((error) => {
      console.error('IAM contexts: canonical partner role read failed; retaining base contexts', error);
      return [];
    });
    for (const assignment of [...canonicalPartnerAssignments, ...canonicalAssignments]) {
      const org = assignment.person.organization;
      if (!org || org.archivedAt || !assignment.scopeId) continue;
      if (assignment.scopeId !== org.id) continue;
      const scopeType = ({ DIAGNOSTIC_CENTER: 'DIAGNOSTIC_CENTER', LABORATORY: 'LABORATORY', EMPLOYER: 'EMPLOYER' } as Record<string, ScopeType>)[org.type];
      if (!scopeType) continue;
      const scopeId = org.originalId || org.id;
      const id = scopeType + ':' + scopeId;
      const existing = contexts.find((context) => context.id === id);
      if (existing) {
        // Canonical PersonRole wins over the coarse legacy member role.
        // Keep the same workspace identity but repair its role metadata so the
        // client never observes a stale "operator/technician" role after the
        // canonical organization graph has been seeded.
        existing.organizationId = org.id;
        existing.roleKey = assignment.role.key;
        existing.roleLabel = roleLabelFor(assignment.role.key);
        existing.personType = assignment.person.personType;
        existing.logo = org.logo ?? null;
      } else {
        contexts.push({
          id,
          scopeType,
          scopeId,
          organizationId: org.id,
          name: org.name,
          roleKey: assignment.role.key,
          roleLabel: roleLabelFor(assignment.role.key),
          personType: assignment.person.personType,
          logo: org.logo ?? null,
        });
      }
    }

    // Academy owners are a first-class organization participant, but unlike
    // lecturers they do not have a Lecturer row. Discover only academies whose
    // immutable ownerId matches the authenticated user and whose canonical
    // Organization is still active. This is a read-model entry, not an access
    // grant: /switch-context and every owner endpoint re-check the scoped role
    // and the academy ownership relation.
    const ownedAcademies = await prisma.academy.findMany({
      where: { ownerId: userId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }).catch((error) => {
      console.error('IAM contexts: owned Academy lookup failed', error);
      return [];
    });
    if (ownedAcademies.length > 0) {
      const academyIds = ownedAcademies.map((academy) => academy.id);
      const academyOrganizations = await prisma.organization.findMany({
        where: {
          type: 'ACADEMY',
          originalType: 'Academy',
          originalId: { in: academyIds },
          archivedAt: null,
        },
        select: { id: true, name: true, originalId: true, logo: true },
      }).catch((error) => {
        console.error('IAM contexts: Academy owner organizations lookup failed', error);
        return [];
      });
      const organizationByAcademyId = new Map(
        academyOrganizations
          .filter((organization) => organization.originalId)
          .map((organization) => [organization.originalId as string, organization]),
      );
      for (const academy of ownedAcademies) {
        const organization = organizationByAcademyId.get(academy.id);
        if (!organization) continue;
        const id = 'ACADEMY:' + academy.id;
        if (contexts.some((context) => context.id === id)) continue;
        contexts.push({
          id,
          scopeType: 'ACADEMY',
          scopeId: academy.id,
          organizationId: organization.id,
          name: organization.name || academy.name,
          roleKey: 'academy_owner',
          roleLabel: 'Владелец академии',
          personType: 'ACADEMY_OWNER',
          logo: organization.logo ?? null,
        });
      }
    }

    // The active JWT already proves the user's canonical organization context.
    // Keep that context visible even if a legacy partner membership is missing
    // or was created after the Person graph. This is a read-model repair path,
    // not an authorization bypass: the Person must exist and carry an active
    // scoped role before we expose the workspace.
    if (req.user?.organizationId) {
      const activeOrgId = req.user.organizationId;
      const activePerson = persons.find((person) => person.organization?.id === activeOrgId);
      const activeRoleKeys = (activePerson?.personRoles || [])
        .filter((personRole) =>
          personRole.scopeType === 'organization' &&
          personRole.scopeId === activeOrgId &&
          (CLINIC_ROLE_BY_KEY[String(personRole.role.key || '').toUpperCase()] !== undefined ||
            /^(diagnostic_|medical_lab_|dental_lab_|employer_|lab_coordinator|dental_technician|cad_designer|ceramist|orthodontic_technician|qc_specialist|lab_finance)/i.test(personRole.role.key) ||
            academyRolePattern.test(personRole.role.key)),
        )
        .map((personRole) => personRole.role.key);
      const activeRole = Array.from(new Set(activeRoleKeys)).join(',');
      if (activePerson?.organization && !activePerson.organization.archivedAt && activeRole) {
        const org = activePerson.organization;
        const scopeType = ({ CLINIC: 'CLINIC', DIAGNOSTIC_CENTER: 'DIAGNOSTIC_CENTER', LABORATORY: 'LABORATORY', SUPPLIER_COMPANY: 'SUPPLIER', SUPPLIER: 'SUPPLIER', ACADEMY: 'ACADEMY', PARTNER: 'PARTNER', EMPLOYER: 'EMPLOYER' } as Record<string, ScopeType>)[org.type];
        const scopeId = org.originalId || org.id;
        const id = scopeType ? (scopeType + ':' + scopeId) : null;
        if (scopeType && id && !contexts.some((context) => context.id === id)) {
          const activeBranchIds: string[] = shouldAttachMemberPartnerBranchHint(activeRole)
            ? Array.from(new Set<string>(
                (activePerson.branchMemberships || []).flatMap((membership): string[] => {
                  const branchId = membership.branchId;
                  if (
                    typeof branchId !== 'string'
                    || branchId.length === 0
                    || membership.branch?.active === false
                    || membership.branch?.organizationId !== org.id
                  ) return [];
                  return [branchId];
                }),
              ))
            : [];
          const activeBranchId: string | undefined = activeBranchIds.length === 1
            ? activeBranchIds[0]
            : undefined;
          contexts.push({
            id,
            scopeType,
            scopeId,
            organizationId: org.id,
            ...(activeBranchId ? { branchId: activeBranchId } : {}),
            ...(shouldAttachMemberPartnerBranchHint(activeRole) && activeBranchIds.length !== 1
              ? { branchSelectionRequired: true }
              : {}),
            name: org.name,
            roleKey: activeRole,
            roleLabel: roleLabelFor(activeRole),
            personType: activePerson.personType,
            logo: org.logo ?? null,
          });
        }
      }
    }

    // Return only active default/selected branch display hints. The complete
    // branch inventory is fetched by the UI only when the selector is opened.
    const organizationIds = Array.from(new Set(contexts.map((context) => context.organizationId).filter((id): id is string => Boolean(id))));
    let branchRows: Array<{ organizationId: string; branchId: string; branchName: string; branchCode: string | null; isDefault: boolean }> = [];
    if (organizationIds.length) {
      const branchHintIds = Array.from(new Set([
        ...contexts.map((context) => context.branchId),
        req.user?.branchId,
      ].map((id) => String(id || '').trim()).filter(Boolean)));
      branchRows = await prisma.$queryRaw<Array<{ organizationId: string; branchId: string; branchName: string; branchCode: string | null; isDefault: boolean }>>`
        SELECT
          "organization_id" AS "organizationId",
          "id" AS "branchId",
          "name" AS "branchName",
          "code" AS "branchCode",
          "isDefault" AS "isDefault"
        FROM "branches"
        WHERE "organization_id" IN (${Prisma.join(organizationIds)})
          AND "active" = true
          AND ("isDefault" = true OR "id" = ANY(${branchHintIds}::text[]))
        ORDER BY "organization_id", "isDefault" DESC, "created_at" ASC
      `;
    }
    const resolvedContexts = attachWorkspaceBranchHints(contexts, branchRows, {
      organizationId: req.user?.organizationId,
      branchId: req.user?.branchId,
    });

    return res.json({ ok: true, data: { contexts: resolvedContexts } } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM contexts error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить контексты' } satisfies ApiResponse);
  }
});

iamRouter.post('/switch-context', async (req: AuthRequest, res) => {
  try {
    const { scopeType, scopeId, branchId } = req.body as { scopeType: string; scopeId?: string; branchId?: string };
    const user = req.user!;
    if (!scopeType || !scopeId) return res.status(400).json({ ok: false, error: 'scopeType и scopeId обязательны' } satisfies ApiResponse);
    const requestedScopeType = String(scopeType).trim().toUpperCase();
    const base = { sub: user.id, email: user.email, role: user.role, sessionId: user.sessionId };
    const orgById = await prisma.organization.findUnique({ where: { id: scopeId } });
    const org = orgById || await prisma.organization.findFirst({ where: { originalId: scopeId, archivedAt: null } });
    if (org?.archivedAt) return res.status(410).json({ ok: false, error: 'Организация архивирована', code: 'ORGANIZATION_ARCHIVED' } satisfies ApiResponse);
    if (!org && !orgById) {
      const archivedByOriginalId = await prisma.organization.findFirst({ where: { originalId: scopeId, archivedAt: { not: null } }, select: { id: true } });
      if (archivedByOriginalId) return res.status(410).json({ ok: false, error: 'Организация архивирована', code: 'ORGANIZATION_ARCHIVED' } satisfies ApiResponse);
    }
    if (org) {
      const expectedScopeTypes = new Set(
        org.type === 'SUPPLIER_COMPANY' ? ['SUPPLIER', 'SUPPLIER_COMPANY'] : [org.type],
      );
      if (!expectedScopeTypes.has(requestedScopeType)) {
        return res.status(403).json({ ok: false, error: 'Тип контекста не соответствует организации' } satisfies ApiResponse);
      }
      let person = await prisma.person.findFirst({ where: { userId: user.id, organizationId: org.id }, include: { personRoles: { include: { role: true } } } });
      if (!person && org.originalId) {
        person = await prisma.person.findFirst({ where: { userId: user.id, originalId: `${org.originalId}:${user.id}` }, include: { personRoles: { include: { role: true } } } });
        if (person) await prisma.person.update({ where: { id: person.id }, data: { organizationId: org.id } }).catch(() => {});
      }
      if (person) {
        // Organization workspaces must be authorized by an organization-scoped PersonRole.
        // A platform role must never become an implicit authorization fallback for an org context.
        const scopedRoleKey = person.personRoles
          ?.find((pr) => pr.scopeType === 'organization' && pr.scopeId === org.id)?.role.key;
        if (!scopedRoleKey) {
          return res.status(403).json({ ok: false, error: 'У вас нет роли в выбранной организации' } satisfies ApiResponse);
        }
        const userRoleValues = new Set<UserRole>(['OWNER', 'DOCTOR', 'ASSISTANT', 'ADMIN', 'CASHIER', 'LAB', 'MANAGER', 'STUDENT', 'SUPERADMIN', 'SUPPORT', 'PATIENT']);
        const scopedRole: UserRole = userRoleValues.has(String(scopedRoleKey).toUpperCase() as UserRole)
          ? String(scopedRoleKey).toUpperCase() as UserRole
          : userRoleForPartnerRole(scopedRoleKey, user.role);
        const entityId = org.originalId || org.id;
        let supplierContext = {};
        if (org.type === 'SUPPLIER_COMPANY') {
          const member = await prisma.supplierMember.findUnique({ where: { userId_supplierId: { userId: user.id, supplierId: entityId } } });
          if (member) supplierContext = { supplierId: entityId, supplierRole: member.role };
        }
        const roleRows = await prisma.personRole.findMany({
          where: { personId: person.id, scopeType: 'organization', scopeId: org.id },
          include: { role: true },
        });
        const roleDefinitions = roleRows
          .map((row) => PARTNER_ROLE_BY_KEY[String(row.role.key || '').trim().toUpperCase()])
          .filter((definition): definition is NonNullable<typeof definition> => Boolean(definition));
        const hasOrganizationPartnerRole = roleDefinitions.some((definition) => definition.defaultScope === 'ORGANIZATION');
        const hasBranchPartnerRole = roleDefinitions.some((definition) => definition.defaultScope === 'BRANCH');
        const hasAssignedPartnerRole = roleDefinitions.some((definition) => definition.defaultScope === 'ASSIGNED' || definition.defaultScope === 'OWN');
        const legacyOrganizationManager = roleRows.some((row) => {
          const key = String(row.role.key || '').toLowerCase();
          if (['owner', 'admin', 'manager', 'director'].includes(key)) return true;
          if (org.type === 'CLINIC') return ['org_owner', 'org_admin'].includes(key);
          if (org.type === 'EMPLOYER') return key === 'employer_owner';
          return false;
        });
        const orgManager = hasOrganizationPartnerRole || legacyOrganizationManager;
        let selectedBranchId: string | undefined;
        if (branchId) {
          const rows = await prisma.$queryRaw<Array<{ id: string; organization_id: string | null; clinic_id: string | null; active: boolean }>>`SELECT "id", "organization_id", "clinic_id", "active" FROM "branches" WHERE "id" = ${branchId} LIMIT 1`;
          if (!rows[0] || !branchMatchesOrganization(
            { organizationId: rows[0].organization_id, clinicId: rows[0].clinic_id },
            { id: org.id, type: org.type, originalId: org.originalId },
          )) {
            return res.status(403).json({ ok: false, error: 'Филиал не относится к выбранной организации' });
          }
          if (!rows[0].active) {
            return res.status(409).json({ ok: false, error: 'Архивный филиал нельзя выбрать рабочим контекстом', code: 'BRANCH_ARCHIVED' });
          }
          if (hasAssignedPartnerRole && !hasOrganizationPartnerRole && !hasBranchPartnerRole) {
            return res.status(403).json({ ok: false, error: 'Эта роль работает по назначенным задачам, а не по филиалу' });
          }
          const assigned = await prisma.branchMember.findFirst({
            where: { personId: person.id, branchId, active: true, branch: { is: { active: true } } },
          });
          const legacyAssigned = org.type === 'CLINIC' && org.originalId
            ? await prisma.clinicMember.findFirst({
                where: { userId: user.id, clinicId: org.originalId, branchId },
                select: { id: true },
              })
            : null;
          if (!orgManager && !assigned && !legacyAssigned) {
            return res.status(403).json({ ok: false, error: 'У вас нет доступа к выбранному филиалу' });
          }
          selectedBranchId = branchId;
        } else if (hasBranchPartnerRole && !hasOrganizationPartnerRole) {
          const memberships = await prisma.branchMember.findMany({
            where: {
              personId: person.id,
              active: true,
              branch: { organizationId: org.id, active: true },
            },
            orderBy: { createdAt: 'asc' },
            select: { branchId: true },
          });
          if (memberships.length === 0) {
            return res.status(403).json({ ok: false, error: 'Для этой роли сначала назначьте филиал', code: 'BRANCH_ASSIGNMENT_REQUIRED' });
          }
          if (memberships.length > 1) {
            return res.status(400).json({ ok: false, error: 'Выберите филиал для входа в рабочий контекст', code: 'BRANCH_SELECTION_REQUIRED' });
          }
          selectedBranchId = memberships[0].branchId;
        }
        const tokens = generateTokens({ ...base, role: scopedRole, organizationId: org.id, organizationOriginalId: org.originalId || undefined, organizationType: org.type, personType: person.personType, ...(selectedBranchId ? { branchId: selectedBranchId } : {}), ...supplierContext, ...(org.type === 'CLINIC' && org.originalId ? { clinicId: org.originalId } : {}) });
        await writeAuditLog({ userId: user.id, action: 'auth.switch_context', entity: 'organization', entityId: org.id, details: { scopeType: org.type } });
        return res.json({ ok: true, data: tokens } satisfies ApiResponse);
      }
      // A canonical organization must never fall through to legacy membership
      // authorization: the selected workspace requires an org-scoped PersonRole.
      return res.status(403).json({ ok: false, error: 'У вас нет роли в выбранной организации' } satisfies ApiResponse);
    }
    if (scopeType === 'CLINIC') {
      const membership = await prisma.clinicMember.findUnique({ where: { userId_clinicId: { userId: user.id, clinicId: scopeId } } });
      if (membership) {
        const tokens = generateTokens({ ...base, role: membership.role, clinicId: scopeId });
        await writeAuditLog({ userId: user.id, clinicId: scopeId, action: 'auth.switch_context', entity: 'clinic', entityId: scopeId });
        return res.json({ ok: true, data: tokens } satisfies ApiResponse);
      }
    }
    if (scopeType === 'SUPPLIER') {
      const organization = await prisma.organization.findFirst({ where: { originalType: 'Supplier', originalId: scopeId } });
      if (organization) {
        const person = await prisma.person.findFirst({
          where: { userId: user.id, organizationId: organization.id },
          include: { personRoles: { include: { role: true } } },
        });
        const scopedRoleKey = person?.personRoles?.find((pr) => pr.scopeType === 'organization' && pr.scopeId === organization.id)?.role.key;
        if (!person || !scopedRoleKey) return res.status(403).json({ ok: false, error: 'У вас нет роли в выбранной организации' } satisfies ApiResponse);
        const scopedRole = userRoleForPartnerRole(scopedRoleKey, user.role);
        const member = await prisma.supplierMember.findUnique({ where: { userId_supplierId: { userId: user.id, supplierId: scopeId } } });
        const tokens = generateTokens({ ...base, role: scopedRole, supplierId: scopeId, supplierRole: member?.role || scopedRoleKey, organizationId: organization.id, organizationOriginalId: scopeId, organizationType: 'SUPPLIER', personType: person.personType });
        await writeAuditLog({ userId: user.id, action: 'auth.switch_context', entity: 'supplier', entityId: scopeId });
        return res.json({ ok: true, data: tokens } satisfies ApiResponse);
      }
      const member = await prisma.supplierMember.findUnique({ where: { userId_supplierId: { userId: user.id, supplierId: scopeId } } });
      if (member) {
        const scopedRole = userRoleForPartnerRole(member.role, user.role);
        const tokens = generateTokens({ ...base, role: scopedRole, supplierId: scopeId, supplierRole: member.role, organizationType: 'SUPPLIER', personType: 'SUPPLIER_REP' });
        await writeAuditLog({ userId: user.id, action: 'auth.switch_context', entity: 'supplier', entityId: scopeId });
        return res.json({ ok: true, data: tokens } satisfies ApiResponse);
      }
    }
    if (scopeType === 'DIAGNOSTIC_CENTER') {
      const organization = await prisma.organization.findFirst({ where: { originalType: 'DiagnosticCenter', originalId: scopeId } });
      if (organization) {
        const person = await prisma.person.findFirst({ where: { userId: user.id, organizationId: organization.id }, include: { personRoles: { include: { role: true } } } });
        const scopedRoleKey = person?.personRoles?.find((pr) => pr.scopeType === 'organization' && pr.scopeId === organization.id)?.role.key;
        if (!person || !scopedRoleKey) return res.status(403).json({ ok: false, error: 'У вас нет роли в выбранной организации' } satisfies ApiResponse);
        const member = await prisma.diagnosticCenterMember.findUnique({ where: { centerId_userId: { centerId: scopeId, userId: user.id } } });
        const scopedRole = userRoleForPartnerRole(scopedRoleKey, user.role);
        const tokens = generateTokens({ ...base, role: scopedRole, organizationId: organization.id, organizationOriginalId: scopeId, organizationType: 'DIAGNOSTIC_CENTER', personType: person.personType });
        await writeAuditLog({ userId: user.id, action: 'auth.switch_context', entity: 'diagnostic_center', entityId: scopeId, details: { role: member?.role || scopedRoleKey } });
        return res.json({ ok: true, data: tokens } satisfies ApiResponse);
      }
      const member = await prisma.diagnosticCenterMember.findUnique({ where: { centerId_userId: { centerId: scopeId, userId: user.id } } });
      if (member) {
        const scopedRole = userRoleForPartnerRole(member.role, user.role);
        const tokens = generateTokens({ ...base, role: scopedRole, organizationOriginalId: scopeId, organizationType: 'DIAGNOSTIC_CENTER' });
        await writeAuditLog({ userId: user.id, action: 'auth.switch_context', entity: 'diagnostic_center', entityId: scopeId, details: { role: member.role } });
        return res.json({ ok: true, data: tokens } satisfies ApiResponse);
      }
    }
    if (scopeType === 'LECTURER') {
      const lecturer = await prisma.lecturer.findFirst({ where: { id: scopeId, userId: user.id } });
      if (lecturer) {
        const academy = lecturer.academyId
          ? await prisma.academy.findUnique({ where: { id: lecturer.academyId }, select: { id: true, name: true } })
          : null;
        const organization = academy
          ? await prisma.organization.findFirst({ where: { originalType: 'Academy', originalId: academy.id }, select: { id: true, type: true, originalType: true } })
          : null;
        if (organization) {
          const person = await prisma.person.findFirst({
            where: { userId: user.id, organizationId: organization.id, originalType: 'Lecturer', originalId: lecturer.id },
            include: { personRoles: { include: { role: true } } },
          });
          const scopedRoleKey = person?.personRoles?.find((pr) => pr.scopeType === 'organization' && pr.scopeId === organization.id)?.role.key;
          if (!person || !scopedRoleKey) return res.status(403).json({ ok: false, error: 'У вас нет роли лектора в выбранной организации' } satisfies ApiResponse);
          const tokens = generateTokens({
            ...base,
            role: userRoleForPartnerRole(scopedRoleKey, user.role),
            lecturerId: scopeId,
            organizationId: organization.id,
            organizationOriginalId: academy!.id,
            organizationType: organization.originalType === 'Academy' ? 'ACADEMY' : organization.type,
            personType: 'LECTURER',
          });
          await writeAuditLog({ userId: user.id, action: 'auth.switch_context', entity: 'lecturer', entityId: scopeId });
          return res.json({ ok: true, data: tokens } satisfies ApiResponse);
        }
        // A self-registered lecturer may exist before an Academy organization is
        // attached. Per the unified-schema deprecation contract, keep the legacy
        // lecturer context only when no canonical Academy organization exists.
        const legacyLecturer = await prisma.lecturer.findFirst({
          where: { id: scopeId, userId: user.id },
          select: { id: true },
        });
        if (legacyLecturer) {
          const tokens = generateTokens({
            ...base,
            role: userRoleForPartnerRole('lecturer', user.role),
            lecturerId: legacyLecturer.id,
            organizationType: 'LECTURER',
            personType: 'LECTURER',
          });
          await writeAuditLog({ userId: user.id, action: 'auth.switch_context', entity: 'lecturer', entityId: legacyLecturer.id });
          return res.json({ ok: true, data: tokens } satisfies ApiResponse);
        }
        // A lecturer without an Academy organization and without a matching
        // lecturer profile is denied rather than inventing a scope.
      }
    }
    if (scopeType === 'LABORATORY') {
      const organization = await prisma.organization.findFirst({ where: { originalType: 'Laboratory', originalId: scopeId } });
      if (organization) {
        const person = await prisma.person.findFirst({ where: { userId: user.id, organizationId: organization.id }, include: { personRoles: { include: { role: true } } } });
        const scopedRoleKey = person?.personRoles?.find((pr) => pr.scopeType === 'organization' && pr.scopeId === organization.id)?.role.key;
        if (!person || !scopedRoleKey) return res.status(403).json({ ok: false, error: 'У вас нет роли в выбранной организации' } satisfies ApiResponse);
        const membership = await prisma.laboratoryMember.findUnique({ where: { labId_userId: { labId: scopeId, userId: user.id } } });
        const scopedRole = userRoleForPartnerRole(scopedRoleKey, user.role);
        const tokens = generateTokens({ ...base, role: scopedRole, organizationId: organization.id, organizationOriginalId: scopeId, organizationType: 'LABORATORY', personType: person.personType });
        await writeAuditLog({ userId: user.id, action: 'auth.switch_context', entity: 'laboratory', entityId: scopeId, details: { role: membership?.role || scopedRoleKey } });
        return res.json({ ok: true, data: tokens } satisfies ApiResponse);
      }
      const membership = await prisma.laboratoryMember.findUnique({ where: { labId_userId: { labId: scopeId, userId: user.id } } });
      if (membership) {
        const scopedRole = userRoleForPartnerRole(membership.role, user.role);
        const tokens = generateTokens({ ...base, role: scopedRole, organizationOriginalId: scopeId, organizationType: 'LABORATORY' });
        await writeAuditLog({ userId: user.id, action: 'auth.switch_context', entity: 'laboratory', entityId: scopeId, details: { role: membership.role } });
        return res.json({ ok: true, data: tokens } satisfies ApiResponse);
      }
    }
    return res.status(403).json({ ok: false, error: 'У вас нет доступа к этому контексту' } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM switch-context error:', error);
    return res.status(500).json({ ok: false, error: 'Ошибка при переключении контекста' } satisfies ApiResponse);
  }
});

iamRouter.post('/invitations', async (req: AuthRequest, res) => {
  try {
    const { organizationId, role, email, expiresInDays } = req.body as { organizationId?: string; role?: string; email?: string; expiresInDays?: number };
    if (!organizationId) return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
    const org = (await prisma.organization.findUnique({ where: { id: organizationId } })) || (await prisma.organization.findFirst({ where: { originalId: organizationId } }));
    if (!org) return res.status(404).json({ ok: false, error: 'Организация не найдена' } satisfies ApiResponse);
    if (!['DIAGNOSTIC_CENTER', 'LABORATORY', 'SUPPLIER_COMPANY', 'EMPLOYER', 'ACADEMY'].includes(String(org.type).toUpperCase())) {
      return res.status(400).json({ ok: false, error: 'Приглашения пока поддерживаются для диагностических центров, лабораторий, поставщиков, академий и работодателей' } satisfies ApiResponse);
    }
    const allowed = await canManageInvitations(req.user!.id, org, req.user!.role === 'SUPERADMIN');
    if (!allowed) return res.status(403).json({ ok: false, error: 'Только владелец или администратор может приглашать' } satisfies ApiResponse);
    const invitation = await createInvitation({ organizationId: org.id, role, email, expiresInDays, createdBy: req.user!.id });
    return res.status(201).json({ ok: true, data: invitation } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM create invitation error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось создать приглашение' } satisfies ApiResponse);
  }
});

iamRouter.get('/invitations', async (req: AuthRequest, res) => {
  try {
    const organizationId = String(req.query.organizationId || '');
    if (!organizationId) return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
    const org = (await prisma.organization.findUnique({ where: { id: organizationId } })) || (await prisma.organization.findFirst({ where: { originalId: organizationId } }));
    if (!org) return res.status(404).json({ ok: false, error: 'Организация не найдена' } satisfies ApiResponse);
    const allowed = await canManageInvitations(req.user!.id, org, req.user!.role === 'SUPERADMIN');
    if (!allowed) return res.status(403).json({ ok: false, error: 'Недостаточно прав' } satisfies ApiResponse);
    const invitations = await prisma.organizationInvitation.findMany({ where: { organizationId: org.id, usedAt: null, revokedAt: null }, orderBy: { createdAt: 'desc' }, take: 50 });
    return res.json({ ok: true, data: invitations } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM list invitations error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить приглашения' } satisfies ApiResponse);
  }
});

iamRouter.post('/invitations/:id/revoke', async (req: AuthRequest, res) => {
  try {
    const invitationId = String(req.params.id);
    const invitation = await prisma.organizationInvitation.findUnique({ where: { id: invitationId }, include: { organization: true } });
    if (!invitation) return res.status(404).json({ ok: false, error: 'Приглашение не найдено' } satisfies ApiResponse);
    const allowed = await canManageInvitations(req.user!.id, invitation.organization, req.user!.role === 'SUPERADMIN');
    if (!allowed) return res.status(403).json({ ok: false, error: 'Недостаточно прав' } satisfies ApiResponse);
    if (invitation.usedAt) return res.status(409).json({ ok: false, error: 'Приглашение уже использовано' } satisfies ApiResponse);
    if (invitation.revokedAt) return res.status(409).json({ ok: false, error: 'Приглашение уже отозвано' } satisfies ApiResponse);
    const revoked = await prisma.organizationInvitation.updateMany({
      where: { id: invitationId, usedAt: null, revokedAt: null },
      data: { revokedAt: new Date(), revokedBy: req.user!.id },
    });
    if (revoked.count !== 1) return res.status(409).json({ ok: false, error: 'Приглашение уже изменено' } satisfies ApiResponse);
    await auditFromReq(req, { action: 'organization.invitation_revoked', entity: 'organization_invitation', entityId: invitationId, details: { organizationId: invitation.organizationId } });
    return res.json({ ok: true, data: { id: invitationId, revoked: true } } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM revoke invitation error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось отозвать приглашение' } satisfies ApiResponse);
  }
});

iamRouter.get('/invitations/lookup', async (req: AuthRequest, res) => {
  try {
    const code = String(req.query.code || '').trim();
    if (!code) return res.status(400).json({ ok: false, error: 'code обязателен' } satisfies ApiResponse);
    const invitation = await prisma.organizationInvitation.findUnique({ where: { code }, include: { organization: { select: { id: true, name: true, type: true } } } });
    const rejection = rejectInvitation(invitation, { userEmail: req.user!.email });
    if (rejection) return res.status(rejection.status).json({ ok: false, error: rejection.error } satisfies ApiResponse);
    return res.json({ ok: true, data: { organization: invitation!.organization, role: invitation!.role, expiresAt: invitation!.expiresAt } } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM lookup invitation error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось проверить приглашение' } satisfies ApiResponse);
  }
});

iamRouter.post('/join-by-invite', async (req: AuthRequest, res) => {
  try {
    const code = String((req.body || {}).code || '').trim();
    if (!code) return res.status(400).json({ ok: false, error: 'code обязателен' } satisfies ApiResponse);
    const result = await acceptInvitation(code, { id: req.user!.id, email: req.user!.email });
    return res.status(201).json({ ok: true, data: result } satisfies ApiResponse);
  } catch (error) {
    const status = (error as any)?.status;
    if (status) return res.status(status).json({ ok: false, error: (error as Error).message } satisfies ApiResponse);
    console.error('IAM join-by-invite error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось присоединиться к организации' } satisfies ApiResponse);
  }
});

/**
 * Partner staff mutations always use the authenticated active organization.
 * A client-supplied organizationId is deliberately not accepted here.
 */
async function getActiveManageablePartnerOrganization(req: AuthRequest, res: any) {
  const organizationId = String(req.user?.organizationId || '').trim();
  const organizationType = String(req.user?.organizationType || '').trim().toUpperCase();
  const originalId = String((req.user as any)?.organizationOriginalId || '').trim();
  const needsLegacyOriginalId = organizationType !== 'EMPLOYER';
  if (!organizationId || (needsLegacyOriginalId && !originalId) || !['DIAGNOSTIC_CENTER', 'LABORATORY', 'EMPLOYER'].includes(organizationType)) {
    res.status(403).json({ ok: false, error: 'Откройте активный кабинет организации для управления сотрудниками' } satisfies ApiResponse);
    return null;
  }
  const organization = await prisma.organization.findFirst({
    where: { id: organizationId, archivedAt: null },
  });
  if (!organization || organization.type !== organizationType || (needsLegacyOriginalId && organization.originalId !== originalId)) {
    res.status(403).json({ ok: false, error: 'Активная организация не совпадает с контекстом сотрудника' } satisfies ApiResponse);
    return null;
  }
  // Platform Super Admin is explicitly allowed to manage the team in the
  // selected, already-validated partner organization. Do not let an unrelated
  // canonical partner membership shadow this platform-level capability.
  const canonicalManagerState = await getPartnerTeamManagerRoleState(prisma, organization, req.user!.id);
  let allowed = false;
  if (req.user!.role === 'SUPERADMIN') {
    allowed = true;
  } else if (canonicalManagerState.hasCanonicalAssignments) {
    const effectivePermissions = await resolveUserPermissions(req.user!.id, organization.id);
    allowed = canonicalManagerState.canManageTeam
      && (effectivePermissions.includes('*') || effectivePermissions.includes('staff.write') || effectivePermissions.includes('staff.manage'));
  } else {
    allowed = await canManageMembers(req.user!.id, organization, false);
    if (allowed && ['DIAGNOSTIC_CENTER', 'LABORATORY'].includes(organizationType)) {
      const legacyActor = await findPartnerMemberRole(prisma, organization, req.user!.id);
      const legacyRole = String(legacyActor?.role || '').trim().toUpperCase();
      const effectivePermissions = await resolveUserPermissions(req.user!.id, organization.id, legacyRole);
      allowed = effectivePermissions.includes('*')
        || effectivePermissions.includes('staff.write')
        || effectivePermissions.includes('staff.manage');
    }
  }
  if (allowed && organization.type === 'EMPLOYER' && req.user!.role !== 'SUPERADMIN') {
    const effectivePermissions = await resolveUserPermissions(req.user!.id, organization.id);
    allowed = effectivePermissions.includes('*') || effectivePermissions.includes('jobs.manage');
  }
  if (!allowed) {
    res.status(403).json({ ok: false, error: organization.type === 'EMPLOYER'
      ? 'Управлять командой работодателя можно только с эффективным разрешением jobs.manage'
      : 'Управлять сотрудниками может только владелец или администратор организации с разрешением staff.write' } satisfies ApiResponse);
    return null;
  }
  return organization;
}

async function findPartnerMemberRole(client: typeof prisma | Prisma.TransactionClient, organization: { id: string; type: string; originalId: string | null }, userId: string): Promise<{ id: string; role: string; personId?: string } | null> {
  const entityId = String(organization.originalId || '');
  if (organization.type === 'EMPLOYER') {
    const assignment = await client.personRole.findFirst({
      where: {
        scopeType: 'organization',
        scopeId: organization.id,
        person: { userId, organizationId: organization.id },
        role: { key: { in: ['employer_owner', ...EMPLOYER_INVITE_ROLES] } },
      },
      select: { id: true, personId: true, role: { select: { key: true } } },
    });
    return assignment ? { id: assignment.id, personId: assignment.personId, role: assignment.role.key } : null;
  }
  if (organization.type === 'DIAGNOSTIC_CENTER') {
    return client.diagnosticCenterMember.findUnique({
      where: { centerId_userId: { centerId: entityId, userId } },
      select: { id: true, role: true },
    });
  }
  if (organization.type === 'LABORATORY') {
    return client.laboratoryMember.findUnique({
      where: { labId_userId: { labId: entityId, userId } },
      select: { id: true, role: true },
    });
  }
  return null;
}

/** Canonical partner ownership/team access is authoritative when present; legacy rows are fallback only. */
async function getPartnerTeamManagerRoleState(
  client: typeof prisma | Prisma.TransactionClient,
  organization: { id: string; type: string; settings?: unknown },
  userId: string,
): Promise<{ hasCanonicalAssignments: boolean; isOwner: boolean; canManageTeam: boolean }> {
  const organizationType = String(organization.type || '').toUpperCase();
  const family: PartnerRoleFamily | null = organizationType === 'DIAGNOSTIC_CENTER'
    ? 'DIAGNOSTIC_CENTER'
    : organizationType === 'LABORATORY'
      ? (laboratoryTypeFromSettings(organization.settings) === 'DENTAL_LAB' ? 'DENTAL_LAB' : 'MEDICAL_LAB')
      : null;
  if (!family) return { hasCanonicalAssignments: false, isOwner: false, canManageTeam: false };

  const assignments = await client.personRole.findMany({
    where: {
      scopeType: 'organization',
      scopeId: organization.id,
      person: { userId, organizationId: organization.id },
    },
    select: { role: { select: { key: true } } },
  });
  return {
    hasCanonicalAssignments: assignments.length > 0,
    isOwner: assignments.some((assignment) => isPartnerOrganizationOwnerRole(assignment.role?.key, family)),
    canManageTeam: assignments.some((assignment) => isPartnerOrganizationStaffManagerRole(assignment.role?.key, family)),
  };
}


iamRouter.get('/members', async (req: AuthRequest, res) => {
  try {
    const organization = await getActiveManageablePartnerOrganization(req, res);
    if (!organization) return;
    if (organization.type !== 'EMPLOYER') {
      return res.status(404).json({ ok: false, error: 'Список команды доступен в кабинете работодателя' } satisfies ApiResponse);
    }
    const members = await prisma.person.findMany({
      where: {
        organizationId: organization.id,
        userId: { not: null },
        personRoles: {
          some: {
            scopeType: 'organization',
            scopeId: organization.id,
            role: { key: { in: ['employer_owner', ...EMPLOYER_INVITE_ROLES] } },
          },
        },
      },
      select: {
        id: true,
        userId: true,
        fullName: true,
        email: true,
        createdAt: true,
        personRoles: {
          where: {
            scopeType: 'organization',
            scopeId: organization.id,
            role: { key: { in: ['employer_owner', ...EMPLOYER_INVITE_ROLES] } },
          },
          select: { role: { select: { key: true, name: true } } },
        },
      },
      orderBy: { fullName: 'asc' },
    });
    return res.json({
      ok: true,
      data: {
        members: members.map((person) => ({
          personId: person.id,
          userId: person.userId,
          fullName: person.fullName,
          email: person.email,
          joinedAt: person.createdAt,
          role: person.personRoles[0]?.role.key || 'employer_viewer',
          roleName: person.personRoles[0]?.role.name || 'Наблюдатель работодателя',
        })),
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM employer members list error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить команду работодателя' } satisfies ApiResponse);
  }
});

iamRouter.patch('/members/:userId/role', async (req: AuthRequest, res) => {
  try {
    const organization = await getActiveManageablePartnerOrganization(req, res);
    if (!organization) return;
    const targetUserId = String(req.params.userId || '').trim();
    const requestedRole = String(req.body?.role || '').trim().toLowerCase();
    if (!targetUserId || !requestedRole) return res.status(400).json({ ok: false, error: 'userId и role обязательны' } satisfies ApiResponse);

    const ownerRole = organization.type === 'EMPLOYER' ? 'employer_owner' : 'owner';
    const actor = await findPartnerMemberRole(prisma, organization, req.user!.id);
    const actorOwnerState = await getPartnerTeamManagerRoleState(prisma, organization, req.user!.id);
    const actorIsOwner = actorOwnerState.hasCanonicalAssignments
      ? actorOwnerState.isOwner
      : String(actor?.role || '').toLowerCase() === ownerRole;
    if ((!actor && !actorOwnerState.hasCanonicalAssignments) || !actorIsOwner) {
      return res.status(403).json({ ok: false, error: 'Изменять роли сотрудников может только владелец организации' } satisfies ApiResponse);
    }
    const roleManagementPermission = organization.type === 'EMPLOYER' ? 'jobs.manage' : 'staff.manage';
    const actorPermissions = await resolveUserPermissions(
      req.user!.id,
      organization.id,
      organization.type === 'EMPLOYER' || actorOwnerState.hasCanonicalAssignments
        ? undefined
        : String(actor?.role || '').trim().toUpperCase(),
    );
    if (!actorPermissions.includes('*') && !actorPermissions.includes(roleManagementPermission)) {
      return res.status(403).json({ ok: false, error: organization.type === 'EMPLOYER'
        ? 'Для изменения ролей работодателя требуется эффективное право jobs.manage'
        : 'Для изменения ролей требуется эффективное право staff.manage' } satisfies ApiResponse);
    }
    if (!isOrganizationMemberRoleAllowed(organization, requestedRole)) {
      return res.status(400).json({ ok: false, error: 'Эта роль не поддерживается данным типом организации' } satisfies ApiResponse);
    }

    const outcome = await prisma.$transaction(async (tx) => {
      const actorInTransaction = await findPartnerMemberRole(tx, organization, req.user!.id);
      const actorOwnerStateInTransaction = await getPartnerTeamManagerRoleState(tx, organization, req.user!.id);
      const actorIsOwnerInTransaction = actorOwnerStateInTransaction.hasCanonicalAssignments
        ? actorOwnerStateInTransaction.isOwner
        : String(actorInTransaction?.role || '').toLowerCase() === ownerRole;
      if ((!actorInTransaction && !actorOwnerStateInTransaction.hasCanonicalAssignments) || !actorIsOwnerInTransaction) return { kind: 'forbidden' as const };
      const target = await findPartnerMemberRole(tx, organization, targetUserId);
      if (!target) return { kind: 'not_found' as const };
      const targetOwnerState = await getPartnerTeamManagerRoleState(tx, organization, targetUserId);
      const targetIsOwner = targetOwnerState.hasCanonicalAssignments
        ? targetOwnerState.isOwner
        : String(target.role).toLowerCase() === ownerRole;
      if (targetIsOwner) return { kind: 'protected_owner' as const };

      if (organization.type === 'EMPLOYER') {
        if (!target.personId) return { kind: 'not_found' as const };
        const role = await tx.role.findUnique({ where: { key: requestedRole }, select: { id: true } });
        if (!role) return { kind: 'not_found' as const };
        await tx.personRole.deleteMany({
          where: { personId: target.personId, scopeType: 'organization', scopeId: organization.id, role: { key: { in: [...EMPLOYER_INVITE_ROLES] } } },
        });
        const scopeKey = `organization:${organization.id}`;
        await tx.personRole.upsert({
          where: { personId_roleId_scopeKey: { personId: target.personId, roleId: role.id, scopeKey } },
          update: { scopeType: 'organization', scopeId: organization.id },
          create: { id: uid(), personId: target.personId, roleId: role.id, scopeType: 'organization', scopeId: organization.id, scopeKey },
        });
      } else {
      const person = await tx.person.findFirst({
        where: {
          userId: targetUserId,
          organizationId: organization.id,
          originalType: organization.type === 'DIAGNOSTIC_CENTER' ? 'DiagnosticCenterMember' : 'LaboratoryMember',
          originalId: `${organization.originalId}:${targetUserId}`,
        },
        select: { id: true },
      });
      if (person) {
        await tx.branchMember.deleteMany({ where: { personId: person.id } });
        await tx.personRole.deleteMany({
          where: { personId: person.id, scopeType: 'organization', scopeId: organization.id },
        });
      }

      const granted = await grantDiagnosticsAccess(
        organization.type === 'DIAGNOSTIC_CENTER' ? 'DiagnosticCenter' : 'Laboratory',
        String(organization.originalId),
        targetUserId,
        requestedRole,
        tx,
      );
      if (!granted) return { kind: 'not_found' as const };
      }

      await auditFromReq(req, {
        action: 'organization.member_role_changed',
        entity: 'organization_member',
        entityId: targetUserId,
        details: { organizationId: organization.id, previousRole: target.role, nextRole: requestedRole },
      }, tx);
      return { kind: 'updated' as const };
    });

    if (outcome.kind === 'forbidden') return res.status(403).json({ ok: false, error: 'Недостаточно прав для изменения роли' } satisfies ApiResponse);
    if (outcome.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Сотрудник не найден в этой организации' } satisfies ApiResponse);
    if (outcome.kind === 'protected_owner') return res.status(409).json({ ok: false, error: 'Нельзя менять роль владельца организации' } satisfies ApiResponse);
    return res.json({ ok: true, data: { userId: targetUserId, role: requestedRole } } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM partner member role update error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось изменить роль сотрудника' } satisfies ApiResponse);
  }
});

iamRouter.delete('/members/:userId', async (req: AuthRequest, res) => {
  try {
    const organization = await getActiveManageablePartnerOrganization(req, res);
    if (!organization) return;
    const targetUserId = String(req.params.userId || '').trim();
    if (!targetUserId) return res.status(400).json({ ok: false, error: 'userId обязателен' } satisfies ApiResponse);

    const outcome = await prisma.$transaction(async (tx) => {
      const actor = await findPartnerMemberRole(tx, organization, req.user!.id);
      const actorRole = String(actor?.role || '').toLowerCase();
      const employerOwner = organization.type === 'EMPLOYER';
      const actorManagerState = await getPartnerTeamManagerRoleState(tx, organization, req.user!.id);
      const actorCanManageTeam = actorManagerState.hasCanonicalAssignments
        ? actorManagerState.canManageTeam
        : (employerOwner ? actorRole === 'employer_owner' : ['owner', 'admin'].includes(actorRole));
      if ((!actor && !actorManagerState.hasCanonicalAssignments) || !actorCanManageTeam) return { kind: 'forbidden' as const };
      const target = await findPartnerMemberRole(tx, organization, targetUserId);
      if (!target) return { kind: 'not_found' as const };
      const ownerRole = employerOwner ? 'employer_owner' : 'owner';
      const targetManagerState = await getPartnerTeamManagerRoleState(tx, organization, targetUserId);
      const targetIsOwner = targetManagerState.hasCanonicalAssignments
        ? targetManagerState.isOwner
        : String(target.role).toLowerCase() === ownerRole;
      const targetIsAdmin = targetManagerState.hasCanonicalAssignments
        ? targetManagerState.canManageTeam && !targetManagerState.isOwner
        : String(target.role).toLowerCase() === 'admin';
      if (targetIsOwner) return { kind: 'protected_owner' as const };
      const actorIsOwner = actorManagerState.hasCanonicalAssignments
        ? actorManagerState.isOwner
        : actorRole === (employerOwner ? 'employer_owner' : 'owner');
      if (targetIsAdmin && !actorIsOwner) return { kind: 'forbidden' as const };

      if (employerOwner) {
        if (!target.personId) return { kind: 'not_found' as const };
        await tx.personRole.deleteMany({
          where: { personId: target.personId, scopeType: 'organization', scopeId: organization.id, role: { key: { in: [...EMPLOYER_INVITE_ROLES] } } },
        });
        await tx.branchMember.deleteMany({ where: { personId: target.personId } });
        await tx.personPermissionOverride.updateMany({
          where: { personId: target.personId, scopeType: 'organization', scopeId: organization.id },
          data: { expiresAt: new Date() },
        });
      } else {
      const personType = organization.type === 'DIAGNOSTIC_CENTER' ? 'DiagnosticCenterMember' : 'LaboratoryMember';
      const person = await tx.person.findFirst({
        where: {
          userId: targetUserId,
          organizationId: organization.id,
          originalType: personType,
          originalId: `${organization.originalId}:${targetUserId}`,
        },
        select: { id: true },
      });

      if (organization.type === 'DIAGNOSTIC_CENTER') {
        await tx.diagnosticCenterMember.deleteMany({
          where: { centerId: String(organization.originalId), userId: targetUserId },
        });
        await tx.radiologist.updateMany({
          where: { centerId: String(organization.originalId), userId: targetUserId },
          data: { active: false },
        });
      } else {
        await tx.laboratoryMember.deleteMany({
          where: { labId: String(organization.originalId), userId: targetUserId },
        });
      }
      if (person) {
        await tx.branchMember.deleteMany({ where: { personId: person.id } });
        await tx.personRole.deleteMany({
          where: { personId: person.id, scopeType: 'organization', scopeId: organization.id },
        });
        // Retain the historical Person, but expire personal permission exceptions
        // in this organization so a future re-invite cannot restore old access.
        await tx.personPermissionOverride.updateMany({
          where: { personId: person.id, scopeType: 'organization', scopeId: organization.id },
          data: { expiresAt: new Date() },
        });
        // Removing the scoped role + active branch memberships revokes workspace
        // access without erasing the employee's historical identity.
      }

      }

      await auditFromReq(req, {
        action: 'organization.member_removed',
        entity: 'organization_member',
        entityId: targetUserId,
        details: { organizationId: organization.id, role: target.role },
      }, tx);
      return { kind: 'removed' as const, role: target.role };
    });

    if (outcome.kind === 'forbidden') return res.status(403).json({ ok: false, error: 'Недостаточно прав для удаления этого сотрудника' } satisfies ApiResponse);
    if (outcome.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Сотрудник не найден в этой организации' } satisfies ApiResponse);
    if (outcome.kind === 'protected_owner') return res.status(409).json({ ok: false, error: 'Владельца организации нельзя удалить из команды' } satisfies ApiResponse);
    return res.json({ ok: true, data: { userId: targetUserId, removed: true } } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM partner member removal error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось удалить сотрудника' } satisfies ApiResponse);
  }
});


/**
 * Resolve the organization from the authenticated workspace token. A caller
 * cannot choose a different tenant by passing organizationId in the request.
 */
async function getMemberAccessOrganization(req: AuthRequest, res: any) {
  const activeOrganizationId = String(req.user?.organizationId || '').trim();
  const activeClinicId = String(req.user?.clinicId || '').trim();
  const organization = activeOrganizationId
    ? await prisma.organization.findUnique({ where: { id: activeOrganizationId } })
    : activeClinicId
      ? await prisma.organization.findFirst({ where: { originalType: 'Clinic', originalId: activeClinicId } })
      : null;

  if (!organization) {
    res.status(403).json({ ok: false, error: 'Сначала откройте кабинет организации' } satisfies ApiResponse);
    return null;
  }
  if (organization.archivedAt) {
    res.status(410).json({ ok: false, error: 'Организация архивирована' } satisfies ApiResponse);
    return null;
  }
  const rawTokenType = String(req.user?.organizationType || '').trim().toUpperCase().replace(/[ -]+/g, '_');
  const tokenTypeAliases: Record<string, string> = {
    DENTAL_LAB: 'LABORATORY',
    MEDICAL_LAB: 'LABORATORY',
    LAB: 'LABORATORY',
    SUPPLIER: 'SUPPLIER_COMPANY',
    DIAGNOSTICS_CENTER: 'DIAGNOSTIC_CENTER',
    DIAGNOSTIC_CENTRE: 'DIAGNOSTIC_CENTER',
  };
  const tokenType = tokenTypeAliases[rawTokenType] || rawTokenType;
  if (tokenType && tokenType !== String(organization.type).toUpperCase()) {
    res.status(403).json({ ok: false, error: 'Активный контекст не соответствует организации' } satisfies ApiResponse);
    return null;
  }
  return organization;
}

async function resolveMemberAccessActorPermissions(
  userId: string,
  organization: NonNullable<Awaited<ReturnType<typeof getMemberAccessOrganization>>>,
  fallbackRole?: string,
): Promise<string[]> {
  if (String(organization.type || '').toUpperCase() === 'SUPPLIER_COMPANY') {
    const supplierId = String(organization.originalId || organization.id);
    const membership = await prisma.supplierMember.findUnique({
      where: { userId_supplierId: { userId, supplierId } },
      select: { role: true },
    });
    if (!membership) return [];
    const overrides = await resolveUserPermissionOverrides(userId, organization.id);
    return resolveSupplierWorkspacePermissions(membership.role, overrides);
  }

  return resolveUserPermissions(userId, organization.id, fallbackRole);
}

async function canManageMemberAccess(req: AuthRequest, organization: NonNullable<Awaited<ReturnType<typeof getMemberAccessOrganization>>>): Promise<boolean> {
  const user = req.user!;
  if (user.role === 'SUPERADMIN') return true;

  const organizationType = String(organization.type || '').toUpperCase();
  const scopedPermissions = await resolveMemberAccessActorPermissions(
    user.id,
    organization,
    organizationType === 'CLINIC' ? user.role : undefined,
  );
  if (scopedPermissions.includes('*')) return true;

  if (organizationType === 'SUPPLIER_COMPANY') return scopedPermissions.includes('staff.manage');
  if (organizationType === 'EMPLOYER') return scopedPermissions.includes('jobs.manage');
  if (organizationType === 'ACADEMY') return scopedPermissions.includes('academy.manage');

  return scopedPermissions.includes('staff.write') || scopedPermissions.includes('staff.manage');
}

async function findOrganizationPerson(userId: string, organizationId: string) {
  return prisma.person.findFirst({
    where: { userId, organizationId },
    include: {
      personRoles: {
        where: { scopeType: 'organization', scopeId: organizationId },
        include: { role: { select: { key: true, name: true } } },
      },
    },
  });
}

async function isProtectedMember(person: { personRoles?: Array<{ role?: { key?: string | null } | null }> }, organization: { id: string; type: string; originalId: string | null }, userId: string): Promise<boolean> {
  const roleKeys = (person.personRoles || []).map((item) => String(item.role?.key || ''));
  if (isProtectedOrganizationOwner(roleKeys)) return true;
  const entityId = String(organization.originalId || organization.id || '');
  if (organization.type === 'CLINIC' && entityId) {
    const membership = await prisma.clinicMember.findUnique({
      where: { userId_clinicId: { userId, clinicId: entityId } },
      select: { role: true },
    });
    if (['OWNER', 'DIRECTOR'].includes(String(membership?.role || '').toUpperCase())) return true;
  }
  if (organization.type === 'SUPPLIER_COMPANY' && entityId) {
    const membership = await prisma.supplierMember.findUnique({
      where: { userId_supplierId: { userId, supplierId: entityId } },
      select: { role: true },
    });
    if (String(membership?.role || '').toLowerCase() === 'owner') return true;
  }
  if (organization.type === 'DIAGNOSTIC_CENTER' || organization.type === 'LABORATORY') {
    const membership = await findPartnerMemberRole(prisma, organization, userId);
    if (String(membership?.role || '').toLowerCase() === 'owner') return true;
  }
  return false;
}

function publicMemberPermissionCatalog(rows: Array<{ key: string; name: string; description: string | null; domain: string }>, actorPermissions: string[]) {
  return rows
    .filter((permission) => !isReservedMemberPermission(permission.key))
    .map((permission) => ({
      ...permission,
      canGrant: canGrantMemberPermission(permission.key, actorPermissions),
    }));
}

async function loadMemberAccessPayload(userId: string, organization: { id: string; type: string; originalId: string | null }, actorPermissions: string[], actorUserId: string) {
  const person = await findOrganizationPerson(userId, organization.id);
  if (!person) return null;
  const isSupplierOrganization = String(organization.type || '').toUpperCase() === 'SUPPLIER_COMPANY';
  const supplierId = String(organization.originalId || organization.id);
  const [resolvedPermissions, supplierMembership, supplierOverrides, overrides, permissionRows, protectedOwner] = await Promise.all([
    resolveUserPermissions(userId, organization.id),
    isSupplierOrganization
      ? prisma.supplierMember.findUnique({
          where: { userId_supplierId: { userId, supplierId } },
          select: { role: true },
        })
      : Promise.resolve(null),
    isSupplierOrganization
      ? resolveUserPermissionOverrides(userId, organization.id)
      : Promise.resolve({ allowed: [], denied: [] }),
    prisma.personPermissionOverride.findMany({
      where: { personId: person.id, scopeType: 'organization', scopeId: organization.id, scopeKey: `organization:${organization.id}` },
      include: { permission: { select: { key: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.permission.findMany({
      orderBy: [{ domain: 'asc' }, { key: 'asc' }],
      select: { key: true, name: true, description: true, domain: true },
    }),
    isProtectedMember(person, organization, userId),
  ]);
  const effectivePermissions = isSupplierOrganization
    ? (supplierMembership
        ? resolveSupplierWorkspacePermissions(supplierMembership.role, supplierOverrides)
        : [])
    : resolvedPermissions;
  const supplierRole = String(supplierMembership?.role || '').toLowerCase();
  const roles = isSupplierOrganization && supplierMembership
    ? [{
        key: `supplier.${supplierRole}`,
        name: ({ owner: 'Владелец поставщика', manager: 'Менеджер поставщика', seller: 'Сотрудник поставщика' } as Record<string, string>)[supplierRole] || 'Сотрудник поставщика',
      }]
    : person.personRoles.map((assignment) => ({
        key: assignment.role?.key || '',
        name: assignment.role?.name || assignment.role?.key || '',
      }));
  return {
    userId,
    personId: person.id,
    fullName: person.fullName,
    roles,
    effectivePermissions,
    overrides: overrides.map((override) => ({
      permissionKey: override.permission.key,
      effect: String(override.effect).toUpperCase(),
      reason: override.reason,
      expiresAt: override.expiresAt,
    })),
    availablePermissions: publicMemberPermissionCatalog(permissionRows, actorPermissions),
    readOnly: protectedOwner || userId === actorUserId,
    scope: { type: 'organization', id: organization.id },
    note: 'Персональные права не расширяют доступ к филиалам и назначенным задачам. Эти ограничения настраиваются отдельно.',
  };
}

iamRouter.get('/members/:userId/access', async (req: AuthRequest, res) => {
  try {
    const organization = await getMemberAccessOrganization(req, res);
    if (!organization) return;
    if (!(await canManageMemberAccess(req, organization))) {
      return res.status(403).json({ ok: false, error: 'Недостаточно прав для настройки доступа сотрудников' } satisfies ApiResponse);
    }
    const targetUserId = String(req.params.userId || '').trim();
    if (!targetUserId) return res.status(400).json({ ok: false, error: 'userId обязателен' } satisfies ApiResponse);
    const actorPermissions = await resolveMemberAccessActorPermissions(
      req.user!.id,
      organization,
      organization.type === 'CLINIC' ? req.user!.role : undefined,
    );
    const payload = await loadMemberAccessPayload(targetUserId, organization, actorPermissions, req.user!.id);
    if (!payload) return res.status(404).json({ ok: false, error: 'Сотрудник не найден в этой организации' } satisfies ApiResponse);
    return res.json({ ok: true, data: payload } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM member access read error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить персональные права сотрудника' } satisfies ApiResponse);
  }
});

iamRouter.put('/members/:userId/access', async (req: AuthRequest, res) => {
  try {
    const organization = await getMemberAccessOrganization(req, res);
    if (!organization) return;
    if (!(await canManageMemberAccess(req, organization))) {
      return res.status(403).json({ ok: false, error: 'Недостаточно прав для настройки доступа сотрудников' } satisfies ApiResponse);
    }
    if (!(await ensureClinicSubscriptionWritableForOrganization(req, res, organization))) return;
    const targetUserId = String(req.params.userId || '').trim();
    if (!targetUserId || targetUserId === req.user!.id) {
      return res.status(400).json({ ok: false, error: 'Нельзя изменять собственные разрешения этим способом' } satisfies ApiResponse);
    }

    const person = await findOrganizationPerson(targetUserId, organization.id);
    if (!person) return res.status(404).json({ ok: false, error: 'Сотрудник не найден в этой организации' } satisfies ApiResponse);
    if (await isProtectedMember(person, organization, targetUserId)) {
      return res.status(409).json({ ok: false, error: 'Персональные ограничения владельца организации защищены' } satisfies ApiResponse);
    }

    const actorPermissions = await resolveMemberAccessActorPermissions(
      req.user!.id,
      organization,
      organization.type === 'CLINIC' ? req.user!.role : undefined,
    );
    const requested = req.body?.overrides;
    const requestedKeys = Array.isArray(requested)
      ? Array.from(new Set(requested.map((item: any) => String(item?.permissionKey || '').trim().toLowerCase()).filter(Boolean)))
      : [];
    const permissionRows = requestedKeys.length
      ? await prisma.permission.findMany({ where: { key: { in: requestedKeys } }, select: { id: true, key: true } })
      : [];
    const knownKeys = new Set(permissionRows.map((permission) => permission.key));
    // Preserve an existing ALLOW while this manager edits other rights. This
    // cannot create a new grant because only this target's active ALLOW entries
    // are added to the validation set.
    const existingAllows = await prisma.personPermissionOverride.findMany({
      where: {
        personId: person.id,
        scopeType: 'organization',
        scopeId: organization.id,
        scopeKey: `organization:${organization.id}`,
        effect: 'ALLOW',
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      include: { permission: { select: { key: true } } },
    });
    const validationActorPermissions = [
      ...actorPermissions,
      ...existingAllows.map((item) => String(item.permission?.key || '')).filter(Boolean),
    ];
    const validation = validateMemberPermissionOverrides(requested, knownKeys, validationActorPermissions);
    if (validation.ok === false) return res.status(400).json({ ok: false, error: validation.error } satisfies ApiResponse);
    const existingAllowByKey = new Map(existingAllows.map((item) => [
      String(item.permission?.key || ''),
      item.expiresAt ? new Date(item.expiresAt).getTime() : null,
    ]));
    for (const override of validation.overrides) {
      if (override.effect !== 'ALLOW' || canGrantMemberPermission(override.permissionKey, actorPermissions)) continue;
      const existingExpiry = existingAllowByKey.get(override.permissionKey);
      const requestedExpiry = override.expiresAt ? override.expiresAt.getTime() : null;
      if (existingExpiry === undefined || existingExpiry !== requestedExpiry) {
        return res.status(403).json({ ok: false, error: `Нельзя продлить или изменить выданное ранее право «${override.permissionKey}» без соответствующих полномочий` } satisfies ApiResponse);
      }
    }

    const permissionIdByKey = new Map(permissionRows.map((permission) => [permission.key, permission.id]));
    const scopeKey = `organization:${organization.id}`;
    await prisma.$transaction(async (tx) => {
      // Serialize edits to the same staff member so concurrent managers cannot
      // overwrite each other's full replacement of the permission policy.
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "persons" WHERE "id"=${person.id} FOR UPDATE`;
      await tx.personPermissionOverride.deleteMany({
        where: { personId: person.id, scopeType: 'organization', scopeId: organization.id, scopeKey },
      });
      if (validation.overrides.length) {
        await tx.personPermissionOverride.createMany({
          data: validation.overrides.map((override) => ({
            id: uid(),
            personId: person.id,
            permissionId: permissionIdByKey.get(override.permissionKey)!,
            scopeType: 'organization',
            scopeId: organization.id,
            scopeKey,
            effect: override.effect,
            reason: override.reason,
            expiresAt: override.expiresAt,
            createdBy: req.user!.id,
          })),
        });
      }
      await auditFromReq(req, {
        action: 'member_access.policy_updated',
        entity: 'person_permission_override',
        entityId: person.id,
        details: {
          organizationId: organization.id,
          targetUserId,
          overrides: validation.overrides.map(({ permissionKey, effect, reason, expiresAt }) => ({
            permissionKey,
            effect,
            reason,
            expiresAt: expiresAt?.toISOString() || null,
          })),
        },
      }, tx);
    });

    const payload = await loadMemberAccessPayload(targetUserId, organization, actorPermissions, req.user!.id);
    return res.json({ ok: true, data: payload } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM member access update error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось сохранить персональные права сотрудника' } satisfies ApiResponse);
  }
});

iamRouter.get('/roles', async (_req: AuthRequest, res) => {
  try {
    const roles = await prisma.role.findMany({ include: { _count: { select: { permissions: true } } }, orderBy: { name: 'asc' } });
    return res.json({ ok: true, data: roles } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM roles error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить роли' } satisfies ApiResponse);
  }
});

iamRouter.post('/persons/:personId/roles', async (req: AuthRequest, res) => {
  try {
    const personId = String(req.params.personId);
    const { roleId, scopeType, scopeId } = req.body as { roleId: string; scopeType?: string; scopeId?: string };
    const person = await prisma.person.findUnique({ where: { id: personId }, include: { organization: true } });
    if (!person) return res.status(404).json({ ok: false, error: 'Персона не найдена' } satisfies ApiResponse);
    const allowed = await canManageRolesFor(req.user!, person.organization);
    if (!allowed) return res.status(403).json({ ok: false, error: 'Недостаточно прав для назначения роли' } satisfies ApiResponse);
    if (!(await ensureClinicSubscriptionWritableForOrganization(req, res, person.organization))) return;
    const role = await prisma.role.findUnique({ where: { id: roleId } });
    if (!role) return res.status(404).json({ ok: false, error: 'Роль не найдена' } satisfies ApiResponse);
    const actorPermissions = person.organization
      ? await resolveUserPermissions(req.user!.id, person.organization.id, person.organization.type === 'CLINIC' ? req.user!.role : undefined)
      : [];
    if (req.user!.role !== 'SUPERADMIN' && !actorPermissions.includes('*') && !actorPermissions.includes('staff.manage')) {
      return res.status(403).json({ ok: false, error: 'Для назначения ролей требуется право staff.manage' } satisfies ApiResponse);
    }
    if (String(scopeType ?? 'organization').trim().toLowerCase() === 'organization' && !!person.organization && isProtectedOrganizationOwner([role.key]) && req.user!.role !== 'SUPERADMIN') {
      return res.status(409).json({ ok: false, error: 'Роль владельца или директора назначается только отдельной процедурой передачи управления' } satisfies ApiResponse);
    }
    if (String(role.key).toUpperCase() === 'SUPERADMIN' && req.user!.role !== 'SUPERADMIN') {
      return res.status(403).json({ ok: false, error: 'Роль SUPERADMIN может назначать только SUPERADMIN' } satisfies ApiResponse);
    }
    const requestedScopeType = String(scopeType ?? (person.organization ? 'organization' : 'platform')).trim().toLowerCase();
    if (requestedScopeType !== 'organization' && requestedScopeType !== 'platform') {
      return res.status(400).json({ ok: false, error: 'scopeType должен быть organization или platform' } satisfies ApiResponse);
    }
    const effectiveScopeType = requestedScopeType;
    const canonicalOrganizationId = person.organization?.id;
    if (effectiveScopeType === 'organization' && !canonicalOrganizationId) {
      return res.status(400).json({ ok: false, error: 'Для организационной роли требуется организация Person' } satisfies ApiResponse);
    }
    if (effectiveScopeType === 'organization' && scopeId && scopeId !== canonicalOrganizationId) {
      return res.status(403).json({ ok: false, error: 'scopeId не соответствует организации Person' } satisfies ApiResponse);
    }
    if (effectiveScopeType === 'platform' && !canAssignPlatformScope(req.user!.role)) {
      return res.status(403).json({ ok: false, error: 'Platform-scoped roles can be assigned only by SUPERADMIN' } satisfies ApiResponse);
    }
    if (effectiveScopeType === 'platform' && scopeId) {
      return res.status(400).json({ ok: false, error: 'Для platform-роли scopeId должен отсутствовать' } satisfies ApiResponse);
    }
    const effectiveScopeId = effectiveScopeType === 'organization' ? canonicalOrganizationId : undefined;
    const scopeKey = effectiveScopeType === 'organization' ? `organization:${effectiveScopeId}` : 'platform';
    const assignment = await prisma.personRole.upsert({
      where: { personId_roleId_scopeKey: { personId, roleId, scopeKey } },
      update: { scopeType: effectiveScopeType, scopeId: effectiveScopeId ?? null },
      create: { id: uid(), personId, roleId, scopeType: effectiveScopeType, scopeId: effectiveScopeId, scopeKey },
    });
    await auditFromReq(req, { action: 'person_role.assigned', entity: 'person_role', entityId: assignment.id, details: { personId, roleId, roleName: role.name, scopeType: effectiveScopeType, scopeId: effectiveScopeId ?? null } });
    return res.status(201).json({ ok: true, data: assignment } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM assign role error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось назначить роль' } satisfies ApiResponse);
  }
});

iamRouter.delete('/persons/:personId/roles/:roleId', async (req: AuthRequest, res) => {
  try {
    const personId = String(req.params.personId);
    const roleId = String(req.params.roleId);
    const person = await prisma.person.findUnique({ where: { id: personId }, include: { organization: true } });
    if (!person) return res.status(404).json({ ok: false, error: 'Персона не найдена' } satisfies ApiResponse);
    const allowed = await canManageRolesFor(req.user!, person.organization);
    if (!allowed) return res.status(403).json({ ok: false, error: 'Недостаточно прав для удаления роли' } satisfies ApiResponse);
    if (!(await ensureClinicSubscriptionWritableForOrganization(req, res, person.organization))) return;
    const role = await prisma.role.findUnique({ where: { id: roleId }, select: { key: true } });
    if (role && isProtectedOrganizationOwner([role.key]) && req.user!.role !== 'SUPERADMIN') {
      return res.status(409).json({ ok: false, error: 'Роль владельца или директора снимается только отдельной процедурой передачи управления' } satisfies ApiResponse);
    }
    const actorPermissions = person.organization
      ? await resolveUserPermissions(req.user!.id, person.organization.id, person.organization.type === 'CLINIC' ? req.user!.role : undefined)
      : [];
    if (req.user!.role !== 'SUPERADMIN' && !actorPermissions.includes('*') && !actorPermissions.includes('staff.manage')) {
      return res.status(403).json({ ok: false, error: 'Для изменения ролей требуется право staff.manage' } satisfies ApiResponse);
    }
    const scopeKey = person.organization ? `organization:${person.organization.id}` : 'platform';
    await prisma.personRole.deleteMany({ where: { personId, roleId, scopeKey } });
    await auditFromReq(req, { action: 'person_role.removed', entity: 'person_role', entityId: `${personId}:${roleId}`, details: { personId, roleId } });
    return res.json({ ok: true, data: null } satisfies ApiResponse);
  } catch (error) {
    console.error('IAM remove role error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось удалить роль' } satisfies ApiResponse);
  }
});

export default iamRouter;
