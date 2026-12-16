/**
 * Unified context for issued tokens.
 *
 * Every JWT should carry where the user actually is — the Organization, its
 * type, the Person type, and the legacy clinicId that the rest of the codebase
 * still queries by. Until now only `POST /iam/switch-context` populated those
 * fields: login, registration and refresh emitted a legacy `clinicId` only, and
 * refresh dropped whatever context a switch had established, silently
 * downgrading the session back to legacy on the next token rotation.
 *
 * Membership is verified here, so a context is only ever embedded once the
 * Person or ClinicMember link behind it exists. Unified organization contexts
 * additionally require an active canonical PersonRole; a revoked role must not
 * be resurrected through login/context fallback while a legacy ClinicMember row
 * still exists.
 *
 * Note on ids: `Organization.id` is NOT the id of the entity it mirrors — the
 * backfill and every creation site mint a fresh id and record the source in
 * `originalId`. A clinic's legacy id is therefore `organization.originalId`,
 * never `organization.id`.
 */

import prisma from './prisma.js';
import { resolveActivePersonRole } from '../middleware/auth.js';

export interface AuthTokenContext {
  clinicId?: string;
  supplierId?: string;
  supplierRole?: string;
  lecturerId?: string;
  organizationId?: string;
  /** Source entity id mirrored by the unified organization (clinic/center/lab). */
  organizationOriginalId?: string;
  organizationType?: string;
  organizationName?: string;
  personType?: string;
  branchId?: string;
}

type PersonWithContextRole = {
  userId: string;
  organizationId: string | null;
  personType: string;
  originalType?: string | null;
  originalId?: string | null;
  organization: { id: string; type: string; originalType?: string | null; originalId: string | null; name: string; archivedAt: Date | null } | null;
  personRoles: Array<{ scopeType: string | null; scopeId: string | null; role: { key: string } }>;
};

function contextFromPerson(person: PersonWithContextRole, organizationId: string): AuthTokenContext | null {
  if (!person.organization || person.organization.archivedAt) return null;
  if (!resolveActivePersonRole(person.personRoles, organizationId)) return null;

  const org = person.organization;
  return {
    organizationId: org.id,
    organizationOriginalId: org.originalId || undefined,
    organizationType: org.type,
    organizationName: org.name,
    personType: person.personType || undefined,
    clinicId: org.type === 'CLINIC' ? org.originalId || undefined : undefined,
    supplierId: ['SUPPLIER_COMPANY', 'SUPPLIER'].includes(org.type) ? org.originalId || undefined : undefined,
    lecturerId: person.originalType === 'Lecturer' ? person.originalId || undefined : undefined,
  };
}

const PARTNER_ROLE_PRIORITY: Record<string, number> = {
  ACADEMY_OWNER: 120,
  DIAGNOSTIC_OWNER: 100,
  MEDICAL_LAB_OWNER: 100,
  DENTAL_LAB_OWNER: 100,
  DIAGNOSTIC_ADMIN: 80,
  MEDICAL_LAB_ADMIN: 80,
  DENTAL_LAB_ADMIN: 80,
  DIAGNOSTIC_MANAGER: 70,
  MEDICAL_LAB_MANAGER: 70,
  DENTAL_LAB_MANAGER: 70,
  EMPLOYER_OWNER: 100,
  EMPLOYER_RECRUITER: 70,
  EMPLOYER_VIEWER: 40,
};

export function selectEffectiveAuthRoleKey(
  organizationRoleKey?: string | null,
  legacyClinicRole?: string | null,
  globalRole?: string | null,
): string {
  return organizationRoleKey?.trim()
    || legacyClinicRole?.trim()
    || globalRole?.trim()
    || 'USER';
}

export async function resolveOrganizationRoleKey(userId: string, organizationId: string): Promise<string | undefined> {
  const person = await prisma.person.findFirst({
    where: { userId, organizationId, organization: { archivedAt: null } },
    select: {
      personRoles: {
        where: {
          scopeType: 'organization',
          scopeId: organizationId,
        },
        select: { scopeId: true, scopeType: true, role: { select: { key: true } } },
      },
    },
  });
  if (!person) return undefined;
  const roles = person.personRoles.filter((pr) =>
    pr.scopeType === 'organization' && pr.scopeId === organizationId
  );
  roles.sort((a, b) => (PARTNER_ROLE_PRIORITY[b.role.key.toUpperCase()] || 10) - (PARTNER_ROLE_PRIORITY[a.role.key.toUpperCase()] || 10));
  return roles[0]?.role.key?.toUpperCase();
}

async function contextForOrganization(userId: string, organizationId: string): Promise<AuthTokenContext | null> {
  const person = await prisma.person.findFirst({
    where: { userId, organizationId },
    include: {
      organization: { select: { id: true, type: true, originalId: true, name: true, archivedAt: true } },
      personRoles: { select: { scopeType: true, scopeId: true, role: { select: { key: true } } } },
    },
  });
  if (!person) return null;
  return contextFromPerson(person, organizationId);
}

async function contextForClinic(userId: string, clinicId: string): Promise<AuthTokenContext | null> {
  const org = await prisma.organization.findFirst({
    where: { originalType: 'Clinic', originalId: clinicId },
    select: { id: true, archivedAt: true },
  });
  if (org?.archivedAt) return null;
  if (org) {
    const viaOrg = await contextForOrganization(userId, org.id);
    if (viaOrg) return viaOrg;

    // A unified Person exists but no active scoped role. Do not fall through to
    // the legacy ClinicMember row, or a revoked IAM role could be resurrected.
    const unifiedPerson = await prisma.person.findFirst({ where: { userId, organizationId: org.id }, select: { id: true } });
    if (unifiedPerson) return null;
  }

  const member = await prisma.clinicMember.findUnique({
    where: { userId_clinicId: { userId, clinicId } },
    select: { id: true },
  });
  return member ? { clinicId } : null;
}

/**
 * Resolve the context to embed in a freshly issued token.
 *
 * `preferred` carries what the caller is asking for — the scope from the token
 * being refreshed, or the clinic just joined. It is treated as a request, not a
 * fact: an unverifiable preference falls through to the user's default scope
 * rather than being trusted. A known unified organization with a revoked role
 * is a hard denial for that requested organization, not a reason to resurrect
 * the same scope through a legacy membership row.
 */
export async function resolveAuthContext(
  userId: string,
  preferred?: {
    organizationId?: string | null;
    organizationOriginalId?: string | null;
    organizationType?: string | null;
    clinicId?: string | null;
    supplierId?: string | null;
    lecturerId?: string | null;
    branchId?: string | null;
    clearContext?: boolean;
  },
): Promise<AuthTokenContext> {
  // Explicitly leaving an organization/clinic is different from omitting a
  // preference. Omitted preference selects the default workspace; clearContext
  // must return a global token without falling back to any membership.
  if (preferred?.clearContext) return {};
  // Platform ownership is a global identity, not a clinic/partner membership.
  // Never rehydrate a retained legacy or canonical tenant claim for this role.
  const persistedUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (String(persistedUser?.role || '').toUpperCase() === 'PLATFORM_OWNER') return {};
  if (preferred?.supplierId && preferred?.organizationOriginalId
    && preferred.supplierId !== preferred.organizationOriginalId) return {};

  const preferredOriginalId = preferred?.supplierId || preferred?.organizationOriginalId || null;
  const preferredType = String(preferred?.organizationType || '').trim().toUpperCase();
  const typeMatches = (context: AuthTokenContext | null): context is AuthTokenContext => {
    if (!context) return false;
    if (preferred?.organizationId && context.organizationId !== preferred.organizationId) return false;
    if (preferred?.organizationOriginalId && context.organizationOriginalId !== preferred.organizationOriginalId) return false;
    if (preferred?.clinicId && context.clinicId !== preferred.clinicId) return false;
    if (preferred?.supplierId && context.supplierId !== preferred.supplierId) return false;
    if (preferred?.lecturerId && context.lecturerId !== preferred.lecturerId) return false;
    const actualType = String(context.organizationType || '').toUpperCase();
    const normalizeType = (value: string) => {
      if (['SUPPLIER', 'SUPPLIER_COMPANY'].includes(value)) return 'SUPPLIER';
      if (['LABORATORY', 'DENTAL_LAB', 'MEDICAL_LAB', 'DENTAL_LABORATORY', 'MEDICAL_LABORATORY'].includes(value)) return 'LABORATORY';
      if (value === 'LECTURER') return 'ACADEMY';
      return value;
    };
    if (preferredType && actualType && normalizeType(preferredType) !== normalizeType(actualType)) return false;
    return true;
  };
  const hasPreferredIdentity = Boolean(
    preferred?.organizationId || preferredOriginalId || preferredType
    || preferred?.clinicId || preferred?.lecturerId || preferred?.branchId,
  );

  if (preferred?.organizationId && !preferred?.branchId) {
    const ctx = await contextForOrganization(userId, preferred.organizationId);
    if (ctx) return typeMatches(ctx) ? ctx : {};

    // Do not reinterpret a known unified organization as a legacy/default
    // context after its PersonRole has been revoked.
    const unifiedPerson = await prisma.person.findFirst({ where: { userId, organizationId: preferred.organizationId }, select: { id: true } });
    if (unifiedPerson) return {};
    return {};
  }

  if (preferred?.clinicId && !preferred?.branchId) {
    const ctx = await contextForClinic(userId, preferred.clinicId);
    if (ctx) return typeMatches(ctx) ? ctx : {};

    // If the clinic is represented by a unified Person without an active role,
    // do not continue into an unrelated default organization.
    const clinicOrg = await prisma.organization.findFirst({ where: { originalType: 'Clinic', originalId: preferred.clinicId }, select: { id: true, archivedAt: true } });
    if (clinicOrg?.archivedAt) return {};
    if (clinicOrg) {
      const unifiedPerson = await prisma.person.findFirst({ where: { userId, organizationId: clinicOrg.id }, select: { id: true } });
      if (unifiedPerson) return {};
    }
  }

  // Older partner tokens can carry only source-entity claims. Resolve them
  // against the exact current identity rather than treating them as a global
  // token or selecting an unrelated default organization.
  if (preferred?.lecturerId) {
    const lecturer = await prisma.lecturer.findFirst({
      where: { id: preferred.lecturerId, userId },
      select: { id: true, academyId: true },
    });
    if (!lecturer) return {};
    if (lecturer.academyId) {
      const academyOrganization = await prisma.organization.findFirst({
        where: { originalType: 'Academy', originalId: lecturer.academyId },
        select: { id: true },
      });
      if (academyOrganization) {
        const ctx = await contextForOrganization(userId, academyOrganization.id);
        if (!typeMatches(ctx) || ctx.organizationOriginalId !== lecturer.academyId) return {};
        return { ...ctx, lecturerId: lecturer.id };
      }
    }
    if (preferredOriginalId && preferredOriginalId !== lecturer.academyId) return {};
    return {
      lecturerId: lecturer.id,
      organizationOriginalId: lecturer.academyId || undefined,
      organizationType: 'LECTURER',
      personType: 'LECTURER',
    };
  }

  const originalType = ({
    SUPPLIER: 'Supplier',
    SUPPLIER_COMPANY: 'Supplier',
    DIAGNOSTIC_CENTER: 'DiagnosticCenter',
    LABORATORY: 'Laboratory',
    DENTAL_LAB: 'Laboratory',
    MEDICAL_LAB: 'Laboratory',
    ACADEMY: 'Academy',
  } as Record<string, string>)[preferredType];
  if (preferredOriginalId && originalType) {
    const organization = await prisma.organization.findFirst({
      where: { originalType, originalId: preferredOriginalId },
      select: { id: true },
    });
    if (organization) {
      const ctx = await contextForOrganization(userId, organization.id);
      if (!typeMatches(ctx)) return {};
      return preferredType === 'SUPPLIER' || preferredType === 'SUPPLIER_COMPANY'
        ? { ...ctx, supplierId: preferredOriginalId }
        : ctx;
    }

    if (preferredType === 'SUPPLIER' || preferredType === 'SUPPLIER_COMPANY') {
      const membership = await prisma.supplierMember.findUnique({
        where: { userId_supplierId: { userId, supplierId: preferredOriginalId } },
        select: { supplierId: true, role: true },
      });
      if (!membership) return {};
      return {
        supplierId: membership.supplierId,
        supplierRole: membership.role,
        organizationOriginalId: membership.supplierId,
        organizationType: 'SUPPLIER',
        personType: 'SUPPLIER_REP',
      };
    }
    if (preferredType === 'DIAGNOSTIC_CENTER') {
      const membership = await prisma.diagnosticCenterMember.findUnique({
        where: { centerId_userId: { centerId: preferredOriginalId, userId } },
        select: { centerId: true },
      });
      return membership
        ? { organizationOriginalId: membership.centerId, organizationType: 'DIAGNOSTIC_CENTER', personType: 'DIAGNOSTIC_CENTER' }
        : {};
    }
    if (['LABORATORY', 'DENTAL_LAB', 'MEDICAL_LAB'].includes(preferredType)) {
      const membership = await prisma.laboratoryMember.findUnique({
        where: { labId_userId: { labId: preferredOriginalId, userId } },
        select: { labId: true },
      });
      return membership
        ? { organizationOriginalId: membership.labId, organizationType: 'LABORATORY', personType: 'LABORATORY' }
        : {};
    }
  }

  if (preferred?.branchId) {
    const rows = await prisma.$queryRaw<Array<{
      id: string;
      organization_id: string | null;
      clinic_id: string | null;
      active: boolean;
    }>>`SELECT "id", "organization_id", "clinic_id", "active" FROM "branches" WHERE "id" = ${preferred.branchId} LIMIT 1`;
    const branch = rows[0];
    if (!branch) return {};

    // Legacy clinic branches can predate organization_id. Resolve them only
    // through their exact clinic_id -> Organization.originalId relationship.
    if (!branch.organization_id && branch.clinic_id) {
      const ctx = await contextForClinic(userId, branch.clinic_id);
      if (!ctx) return {};
      if (preferred.organizationId && ctx.organizationId !== preferred.organizationId) return {};
      if (!typeMatches(ctx)) return {};
      if (!branch.active) return ctx;

      const membership = await prisma.clinicMember.findUnique({
        where: { userId_clinicId: { userId, clinicId: branch.clinic_id } },
        select: { id: true, branchId: true },
      });
      if (!membership || membership.branchId !== preferred.branchId) return {};
      return { ...ctx, branchId: preferred.branchId };
    }

    if (!branch.organization_id) return {};
    const ctx = await contextForOrganization(userId, preferred.organizationId || branch.organization_id);
    if (!ctx || ctx.organizationId !== branch.organization_id || !typeMatches(ctx)) return {};
    // Preserve organization access while removing the stale archived branch claim.
    if (!branch.active) return ctx;
    const person = await prisma.person.findFirst({
      where: { userId, organizationId: branch.organization_id },
      select: {
        id: true,
        personRoles: { where: { scopeType: 'organization', scopeId: branch.organization_id }, select: { role: { select: { key: true } } } },
        branchMemberships: { where: { branchId: preferred.branchId, active: true, branch: { is: { active: true } } }, select: { branchId: true } },
      },
    });
    const roleKeys = (person?.personRoles || []).map((r) => r.role.key.toLowerCase());
    const orgManager = roleKeys.some((key) => ['owner', 'org_owner', 'admin', 'org_admin'].includes(key) || /_(owner|admin)$/.test(key));
    const assigned = (person?.branchMemberships?.length || 0) > 0;
    if (!orgManager && !assigned) return {};
    return { ...ctx, branchId: preferred.branchId };
  }
  // Any supplied identity that did not resolve is a hard denial. In
  // particular, never fall through from a stale supplier/lecturer/diagnostic
  // claim into the user's first clinic.
  if (hasPreferredIdentity) return {};

  // Default scope — a clinic the user belongs to takes precedence over other
  // organization types, matching the legacy "first membership" behaviour.
  const clinicPeople = await prisma.person.findMany({
    where: { userId, organization: { type: 'CLINIC', archivedAt: null } },
    include: {
      organization: { select: { id: true, type: true, originalId: true, name: true, archivedAt: true } },
      personRoles: { select: { scopeType: true, scopeId: true, role: { select: { key: true } } } },
    },
    orderBy: { createdAt: 'asc' },
  });
  for (const clinicPerson of clinicPeople) {
    const ctx = contextFromPerson(clinicPerson, clinicPerson.organizationId || clinicPerson.organization?.id || '');
    if (ctx) return ctx;
  }

  const member = await prisma.clinicMember.findFirst({
    where: { userId },
    orderBy: { joinedAt: 'asc' },
    select: { clinicId: true },
  });
  if (member) {
    const ctx = await contextForClinic(userId, member.clinicId);
    if (ctx) return ctx;
  }

  const people = await prisma.person.findMany({
    where: { userId },
    include: {
      organization: { select: { id: true, type: true, originalId: true, name: true, archivedAt: true } },
      personRoles: { select: { scopeType: true, scopeId: true, role: { select: { key: true } } } },
    },
    orderBy: { createdAt: 'asc' },
  });
  for (const person of people) {
    const orgId = person.organizationId || person.organization?.id;
    if (!orgId) continue;
    const ctx = contextFromPerson(person, orgId);
    if (ctx) return ctx;
  }

  return {};
}
