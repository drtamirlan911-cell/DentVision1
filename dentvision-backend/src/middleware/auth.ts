import type { Response, NextFunction } from 'express';
import { verifyAccessToken } from '../lib/jwt.js';
import prisma from '../lib/prisma.js';
import { hasActiveSession } from '../modules/compliance/session.service.js';
import { isGuestEmail } from '../lib/guestAiQuota.js';
import { setCsrfCookie } from './csrf.js';
import type { AuthRequest, AuthUser } from '../types/index.js';
import type { UserRole } from '@prisma/client';
import { PARTNER_ROLE_BY_KEY } from '../lib/roleAccessRegistry.js';
import { audienceForRole } from '../modules/compliance/consent.catalog.js';
import { getRequiredConsents } from '../modules/compliance/compliance.service.js';
import { shouldEnforceConsentGate } from './consentGatePolicy.js';

const ROLE_KEY_MAP: Record<string, UserRole> = {
  SUPERADMIN: 'SUPERADMIN', superadmin: 'SUPERADMIN',
  PLATFORM_OWNER: 'PLATFORM_OWNER', platform_owner: 'PLATFORM_OWNER',
  OWNER: 'OWNER', owner: 'OWNER', org_owner: 'OWNER', DIRECTOR: 'OWNER', director: 'OWNER',
  ADMIN: 'ADMIN', admin: 'ADMIN', org_admin: 'ADMIN',
  MANAGER: 'MANAGER', manager: 'MANAGER',
  DOCTOR: 'DOCTOR', doctor: 'DOCTOR',
  ASSISTANT: 'ASSISTANT', assistant: 'ASSISTANT',
  RECEPTIONIST: 'ASSISTANT', receptionist: 'ASSISTANT',
  CASHIER: 'CASHIER', cashier: 'CASHIER',
  LAB: 'LAB', lab: 'LAB',
  STUDENT: 'STUDENT', student: 'STUDENT',
  // ACCOUNTANT is an organization-scoped PersonRole, not a global UserRole.
  // STUDENT is only the compatibility identity used by legacy middleware.
  ACCOUNTANT: 'STUDENT', accountant: 'STUDENT',
  SUPPORT: 'SUPPORT', support: 'SUPPORT',
  PATIENT: 'PATIENT', patient: 'PATIENT',
  // Partner-only roles live in the unified Role table but have no UserRole enum
  // equivalent. STUDENT is the least-privileged compatibility identity; the
  // actual seller/lecturer permissions remain authoritative in PersonRole.
  SELLER: 'STUDENT', seller: 'STUDENT',
  LECTURER: 'STUDENT', lecturer: 'STUDENT',
  ACADEMY_OWNER: 'STUDENT', academy_owner: 'STUDENT',
  EMPLOYER_OWNER: 'OWNER', employer_owner: 'OWNER',
  EMPLOYER_RECRUITER: 'MANAGER', employer_recruiter: 'MANAGER',
  EMPLOYER_VIEWER: 'ASSISTANT', employer_viewer: 'ASSISTANT',
  DIAGNOSTIC_OWNER: 'STUDENT', diagnostic_owner: 'STUDENT',
  DIAGNOSTIC_ADMIN: 'STUDENT', diagnostic_admin: 'STUDENT',
  DIAGNOSTIC_MANAGER: 'STUDENT', diagnostic_manager: 'STUDENT',
  DIAGNOSTIC_OPERATOR: 'STUDENT', diagnostic_operator: 'STUDENT',
  RADIOLOGIST: 'STUDENT', radiologist: 'STUDENT',
  RADIOLOGY_TECHNICIAN: 'STUDENT', radiology_technician: 'STUDENT',
  DIAGNOSTIC_RECEPTION: 'STUDENT', diagnostic_reception: 'STUDENT',
  DIAGNOSTIC_FINANCE: 'STUDENT', diagnostic_finance: 'STUDENT',
  DIAGNOSTIC_QUALITY: 'STUDENT', diagnostic_quality: 'STUDENT',
  MEDICAL_LAB_OWNER: 'STUDENT', medical_lab_owner: 'STUDENT',
  MEDICAL_LAB_ADMIN: 'STUDENT', medical_lab_admin: 'STUDENT',
  MEDICAL_LAB_MANAGER: 'STUDENT', medical_lab_manager: 'STUDENT',
  MEDICAL_LAB_RECEPTION: 'STUDENT', medical_lab_reception: 'STUDENT',
  MEDICAL_LAB_TECHNICIAN: 'STUDENT', medical_lab_technician: 'STUDENT',
  MEDICAL_LAB_VALIDATOR: 'STUDENT', medical_lab_validator: 'STUDENT',
  MEDICAL_LAB_DOCTOR: 'STUDENT', medical_lab_doctor: 'STUDENT',
  MEDICAL_LAB_FINANCE: 'STUDENT', medical_lab_finance: 'STUDENT',
  MEDICAL_LAB_QUALITY: 'STUDENT', medical_lab_quality: 'STUDENT',
  DENTAL_LAB_OWNER: 'STUDENT', dental_lab_owner: 'STUDENT',
  DENTAL_LAB_ADMIN: 'STUDENT', dental_lab_admin: 'STUDENT',
  DENTAL_LAB_MANAGER: 'STUDENT', dental_lab_manager: 'STUDENT',
  LAB_COORDINATOR: 'STUDENT', lab_coordinator: 'STUDENT',
  DENTAL_TECHNICIAN: 'STUDENT', dental_technician: 'STUDENT',
  CAD_DESIGNER: 'STUDENT', cad_designer: 'STUDENT',
  CERAMIST: 'STUDENT', ceramist: 'STUDENT',
  ORTHODONTIC_TECHNICIAN: 'STUDENT', orthodontic_technician: 'STUDENT',
  QC_SPECIALIST: 'STUDENT', qc_specialist: 'STUDENT',
  LAB_FINANCE: 'STUDENT', lab_finance: 'STUDENT',
};

const ROLE_PRIORITY: Record<UserRole, number> = {
  PLATFORM_OWNER: 110, SUPERADMIN: 100, OWNER: 90, ADMIN: 80, MANAGER: 70, DOCTOR: 60,
  LAB: 50, ASSISTANT: 40, CASHIER: 30, STUDENT: 20, PATIENT: 15, SUPPORT: 10,
};

function normalizeScopedRole(roleKey: string): UserRole | undefined {
  return ROLE_KEY_MAP[roleKey] || ROLE_KEY_MAP[roleKey.toUpperCase()];
}

/** Platform ownership is a global-only identity, never a tenant workspace role. */
export function shouldHydrateTenantContext(userRole: string | null | undefined, isGuest: boolean): boolean {
  return !isGuest && String(userRole || '').toUpperCase() !== 'PLATFORM_OWNER';
}


/** Merge canonical BranchMember assignments with legacy clinic memberships. */
export function shouldUseLegacyClinicFallback(
  effectiveOrganizationId?: string | null,
  effectiveClinicId?: string | null,
  hasOrganizationClaim = false,
): boolean {
  // A supplied organization claim is authoritative. If that organization or
  // PersonRole cannot be revalidated, never fall back to a retained clinicId.
  // This prevents a stale/revoked partner token from re-entering a clinic via
  // an unrelated legacy ClinicMember row.
  return !hasOrganizationClaim && !effectiveOrganizationId && !effectiveClinicId;
}

export function mergeBranchIds(unifiedBranchIds: readonly string[], legacyBranchIds: readonly string[]): string[] {
  return Array.from(new Set([...unifiedBranchIds, ...legacyBranchIds].filter(Boolean)));
}

/**
 * Resolve a compatibility branch hint without overriding an organization-wide
 * multi-branch context. A single technical BranchMember row must not silently
 * select one branch when OWNER/ADMIN can operate across several active branches.
 */
export function resolveAssignedBranchId(
  selectedBranchId: string | undefined,
  clinicAssignedBranchIds: readonly string[],
  organizationWideBranchIds: readonly string[],
): string | undefined {
  if (selectedBranchId) return selectedBranchId;
  if (organizationWideBranchIds.length > 1) return undefined;
  if (organizationWideBranchIds.length === 1) return organizationWideBranchIds[0];
  return clinicAssignedBranchIds.length === 1 ? clinicAssignedBranchIds[0] : undefined;
}

const BRANCH_CONTEXT_RECOVERY_PATHS = new Set([
  '/api/auth/me', '/api/auth/refresh', '/api/auth/logout',
  '/api/iam/me/contexts', '/api/iam/switch-context',
]);

export function isBranchContextRecoveryPath(pathname: string): boolean {
  return BRANCH_CONTEXT_RECOVERY_PATHS.has(String(pathname || '').split('?')[0]);
}

/**
 * A revoked branch assignment must block operational APIs, but it must not
 * trap the caller inside an obsolete tenant context. Identity/context recovery
 * endpoints are allowed to proceed without restoring that stale branch claim.
 */
/** Canonical partner roles with ORGANIZATION scope may select any active branch in their own tenant. */
export function isOrganizationWidePartnerRoleKey(roleKey: string): boolean {
  const normalized = String(roleKey || '').trim().replace(/\./g, '_').toUpperCase();
  return PARTNER_ROLE_BY_KEY[normalized]?.defaultScope === 'ORGANIZATION';
}

export function shouldRejectUnassignedBranchSelection(
  pathname: string,
  isOrganizationManager: boolean,
  hasActiveAssignment: boolean,
): boolean {
  return !isOrganizationManager && !hasActiveAssignment && !isBranchContextRecoveryPath(pathname);
}

export function isOrganizationBranchManagerRoleKey(roleKey: string): boolean {
  const key = String(roleKey || '').trim().toLowerCase().replace(/\./g, '_');
  // Global governance identities must never inherit tenant branch scope from a
  // matching role-name suffix. Their platform capabilities are checked separately.
  if (key.startsWith('platform_')) return false;
  return ['owner', 'org_owner', 'admin', 'org_admin'].includes(key) || /_(owner|admin)$/.test(key);
}

/** A legacy clinic branch may have no organization_id; only then may clinic_id map it to the canonical clinic Organization. */
export function branchMatchesOrganization(
  branch: { organizationId: string | null; clinicId: string | null },
  organization: { id: string; type: string; originalId: string | null },
): boolean {
  if (branch.organizationId) return branch.organizationId === organization.id;
  return organization.type === 'CLINIC' && Boolean(organization.originalId) && branch.clinicId === organization.originalId;
}

export function resolveActivePersonRole(
  personRoles: Array<{ scopeType: string | null; scopeId: string | null; role: { key: string } }>,
  organizationId: string,
): UserRole | undefined {
  // Organization context is authoritative: only an explicit organization-scoped
  // PersonRole for this exact organization may activate tenant permissions.
  // Null/legacy scope rows are never treated as active here.
  const activeRoles = personRoles
    .filter((pr) => pr.scopeType === 'organization' && pr.scopeId === organizationId)
    .map((pr) => normalizeScopedRole(pr.role.key))
    .filter((role): role is UserRole => Boolean(role));

  return activeRoles.sort((a, b) => ROLE_PRIORITY[b] - ROLE_PRIORITY[a])[0];
}

export async function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    let token = '';
    if (header?.startsWith('Bearer ')) token = header.slice(7);
    else if (req.cookies?.accessToken) token = req.cookies.accessToken;
    if (!token) return res.status(401).json({ ok: false, error: 'Требуется авторизация' });
    const payload = verifyAccessToken(token);

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true, email: true, firstName: true, lastName: true, role: true, isActive: true,
        memberships: { select: { id: true, clinicId: true, role: true, branchId: true, branch: { select: { active: true } } } },
      },
    });
    if (!user) return res.status(401).json({ ok: false, error: 'Пользователь не найден' });
    const guestByEmail = isGuestEmail(user.email);
    if (!guestByEmail) {
      if (!payload.sessionId) return res.status(401).json({ ok: false, error: 'Сессия отсутствует или недействительна' });
      try {
        const activeSession = await hasActiveSession(payload.sessionId, user.id);
        if (!activeSession) return res.status(401).json({ ok: false, error: 'Сессия истекла или отозвана' });
      } catch {
        return res.status(401).json({ ok: false, error: 'Unable to verify session' });
      }
    }

    if (!user.isActive) return res.status(403).json({ ok: false, error: 'Учётная запись отключена. Обратитесь к владельцу платформы.', code: 'ACCOUNT_DISABLED' });
    setCsrfCookie(res);

    const hasMembership = (user.memberships?.length || 0) > 0;
    const isGuest = guestByEmail && !hasMembership;
    const canHydrateTenantContext = shouldHydrateTenantContext(user.role, isGuest);
    let effectiveOrgId: string | undefined;
    let effectiveOrgOriginalId: string | undefined;
    let effectiveOrgType: string | undefined;
    let effectivePersonType: string | undefined;
    let effectiveClinicId: string | undefined;
    let effectiveSupplierId: string | undefined;
    let unifiedBranchIds: string[] = [];
    let organizationWideBranchIds: string[] = [];
    let hasOrganizationWidePartnerScope = false;
    let effectiveRole = user.role;
    let effectiveBranchId: string | undefined;

    if (canHydrateTenantContext) {
      if (payload.organizationId) {
        const person = await prisma.person.findFirst({
          where: { userId: user.id, organizationId: payload.organizationId },
          include: {
            organization: { select: { type: true, originalId: true, archivedAt: true } },
            personRoles: { select: { scopeType: true, scopeId: true, role: { select: { key: true } } } },
            branchMemberships: { where: { active: true, branch: { is: { active: true } } }, select: { branchId: true } },
          },
        });
        if (person?.organization) {
          const requestPath = String(req.originalUrl || req.url || '').split('?')[0];
          const canRecoverArchivedContext = [
            '/api/iam/switch-context',
            '/api/iam/me/contexts',
            '/api/auth/refresh',
            '/api/auth/logout',
          ].includes(requestPath);
          if (person.organization.archivedAt && !['SUPERADMIN', 'PLATFORM_OWNER'].includes(user.role) && !canRecoverArchivedContext) {
            return res.status(403).json({ ok: false, error: 'Контекст организации архивирован. Выберите другую организацию.', code: 'ORGANIZATION_ARCHIVED' });
          }
          const scopedRole = resolveActivePersonRole(person.personRoles, payload.organizationId);
          if (!scopedRole) {
            // The old tenant token may outlive an offboarding action. Permit
            // identity/context recovery so the client can load another active
            // workspace or choose a valid one; operational APIs remain denied.
            if (!isBranchContextRecoveryPath(requestPath)) {
              return res.status(403).json({ ok: false, error: 'У вас нет активной роли в этой организации' });
            }
          } else {
          effectiveOrgId = payload.organizationId;
          effectiveOrgOriginalId = person.organization.originalId || undefined;
          effectiveOrgType = person.organization.type;
          effectivePersonType = person.personType;
          effectiveRole = scopedRole;
          const activeOrganizationRoleKeys = person.personRoles
            .filter((pr) => pr.scopeType === 'organization' && pr.scopeId === payload.organizationId)
            .map((pr) => pr.role.key);
          hasOrganizationWidePartnerScope = activeOrganizationRoleKeys.some(isOrganizationWidePartnerRoleKey);
          unifiedBranchIds = person.branchMemberships.map((membership) => membership.branchId);
          if (payload.branchId) {
            const requestedBranch = await prisma.$queryRaw<Array<{ id: string; organization_id: string | null; clinic_id: string | null; active: boolean }>>`SELECT "id", "organization_id", "clinic_id", "active" FROM "branches" WHERE "id" = ${payload.branchId} LIMIT 1`;
            if (!requestedBranch[0] || !branchMatchesOrganization(
              { organizationId: requestedBranch[0].organization_id, clinicId: requestedBranch[0].clinic_id },
              { id: payload.organizationId, type: person.organization.type, originalId: person.organization.originalId },
            )) return res.status(403).json({ ok: false, error: 'Филиал не относится к активной организации' });
            const roleKeys = person.personRoles
              .filter((pr) => pr.scopeType === 'organization' && pr.scopeId === payload.organizationId)
              .map((pr) => pr.role.key.toLowerCase());
            const hasOrganizationBranchScope = roleKeys.some(isOrganizationBranchManagerRoleKey)
              || roleKeys.some(isOrganizationWidePartnerRoleKey);
            if (!requestedBranch[0].active) {
              if (!hasOrganizationBranchScope && !isBranchContextRecoveryPath(requestPath)) return res.status(403).json({ ok: false, error: 'Филиал архивирован. Выберите активный филиал или обратитесь к руководителю.', code: 'BRANCH_ARCHIVED' });
            } else {
              const legacyAssignedBranch = person.organization.type === 'CLINIC' && person.organization.originalId
                ? user.memberships?.some((membership) =>
                    membership.clinicId === person.organization.originalId &&
                    membership.branchId === payload.branchId &&
                    membership.branch?.active === true,
                  )
                : false;
              const hasActiveBranchAssignment = unifiedBranchIds.includes(payload.branchId) || legacyAssignedBranch;
              if (shouldRejectUnassignedBranchSelection(requestPath, hasOrganizationBranchScope, hasActiveBranchAssignment)) {
                return res.status(403).json({ ok: false, error: 'У вас нет доступа к выбранному филиалу' });
              }
              // Recovery requests intentionally clear stale branch context; a
              // valid branch claim is restored only after current scope/assignment is proven.
              if (hasOrganizationBranchScope || hasActiveBranchAssignment) effectiveBranchId = payload.branchId;
            }
          }
          if (person.organization.type === 'CLINIC') effectiveClinicId = person.organization.originalId || undefined;
          }
        }
      }

      if (shouldUseLegacyClinicFallback(effectiveOrgId, effectiveClinicId, Boolean(payload.organizationId)) && payload.clinicId) {
        const activeMember = user.memberships?.find((m) => m.clinicId === payload.clinicId);
        if (activeMember) {
          const requestPath = String(req.originalUrl || req.url || '').split('?')[0];
          if (activeMember.branchId && activeMember.branch?.active !== true && !['OWNER', 'ADMIN'].includes(activeMember.role) && !isBranchContextRecoveryPath(requestPath)) {
            return res.status(403).json({ ok: false, error: 'Филиал архивирован. Рабочий доступ к нему отключён.', code: 'BRANCH_ARCHIVED' });
          }
          const canRecoverArchivedContext = isBranchContextRecoveryPath(requestPath);
          const archivedClinicOrganization = await prisma.organization.findFirst({
            where: { originalType: 'Clinic', originalId: payload.clinicId, archivedAt: { not: null } },
            select: { id: true },
          });
          if (archivedClinicOrganization && !['SUPERADMIN', 'PLATFORM_OWNER'].includes(user.role) && !canRecoverArchivedContext) {
            return res.status(403).json({ ok: false, error: 'Контекст организации архивирован. Выберите другую организацию.', code: 'ORGANIZATION_ARCHIVED' });
          }
          if (!archivedClinicOrganization || canRecoverArchivedContext || ['SUPERADMIN', 'PLATFORM_OWNER'].includes(user.role)) {
            effectiveClinicId = payload.clinicId;
            effectiveOrgId = payload.clinicId;
            effectiveOrgType = 'CLINIC';
            effectiveRole = activeMember.role;
          }
        }
      }
      if (!effectiveOrgId && payload.supplierId) effectiveSupplierId = payload.supplierId;
    }

    // Organization owners/admins are scoped to every ACTIVE branch in their
    // current organization. This is a positive branch list, not a wildcard:
    // archived branches remain excluded from normal operational routes.
    if (['OWNER', 'ADMIN'].includes(String(effectiveRole).toUpperCase()) || hasOrganizationWidePartnerScope) {
      const activeBranches = effectiveOrgType === 'CLINIC' && effectiveOrgOriginalId && effectiveOrgId
        ? await prisma.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "branches"
              WHERE "active" = true
                AND (
                  "organization_id" = ${effectiveOrgId}
                  OR ("organization_id" IS NULL AND "clinic_id" = ${effectiveOrgOriginalId})
                )`
        : effectiveClinicId
          ? await prisma.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "branches" WHERE "clinic_id" = ${effectiveClinicId} AND "active" = true`
          : effectiveOrgId
            ? await prisma.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "branches" WHERE "organization_id" = ${effectiveOrgId} AND "active" = true`
            : [];
      organizationWideBranchIds = activeBranches.map((branch) => branch.id);
    }

    const legacyBranchIds = user.memberships
      ?.filter((membership) => membership.clinicId === effectiveClinicId && membership.branchId && membership.branch?.active === true)
      .map((membership) => membership.branchId as string) || [];
    const clinicAssignedBranchIds = mergeBranchIds(unifiedBranchIds, legacyBranchIds);
    const branchIds = mergeBranchIds(clinicAssignedBranchIds, organizationWideBranchIds);
    // A branch hint is a selected context, not "the first branch returned by
    // the database". Narrow roles with multiple active assignments must choose
    // one explicitly; otherwise patient writes could silently land in another
    // branch than the lab/finance API would authorize.
    const assignedBranchId = resolveAssignedBranchId(
      effectiveBranchId,
      clinicAssignedBranchIds,
      organizationWideBranchIds,
    );

    req.user = {
      id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName,
      role: effectiveRole, clinicId: effectiveClinicId,
      supplierId: canHydrateTenantContext ? (payload.supplierId || effectiveSupplierId) : undefined,
      supplierRole: canHydrateTenantContext ? payload.supplierRole : undefined,
      lecturerId: canHydrateTenantContext ? payload.lecturerId : undefined,
      organizationId: effectiveOrgId, organizationOriginalId: effectiveOrgOriginalId, organizationType: effectiveOrgType, personType: effectivePersonType,
      branchIds, assignedBranchId, branchId: effectiveBranchId, sessionId: payload.sessionId, isGuest,
    } satisfies AuthUser;

    // A hidden frontend gate is not an authorization boundary. Check the current
    // role-derived consent set on every protected API request; database errors fail closed.
    const consentGatePath = String(req.originalUrl || req.url || '').split('?')[0];
    if (!isGuest && shouldEnforceConsentGate(effectiveRole, consentGatePath, req.method)) {
      try {
        let audience = audienceForRole({
          role: effectiveRole,
          organizationType: effectiveOrgType,
          personType: effectivePersonType,
        });
        // Compatibility accounts created before explicit PATIENT signup may
        // still carry STUDENT as their global role. Only a direct patient-card
        // link can move that request into the patient consent audience.
        if (audience !== 'patient' && String(effectiveRole).toUpperCase() === 'STUDENT') {
          const linkedPatient = await prisma.patient.findFirst({
            where: { userId: user.id, deletedAt: null },
            select: { id: true },
          });
          if (linkedPatient) audience = 'patient';
        }
        const consentStatus = await getRequiredConsents(user.id, audience);
        if (!consentStatus.allSatisfied) {
          return res.status(403).json({
            ok: false,
            error: 'Для доступа к рабочему пространству необходимо завершить проверку обязательных юридических документов.',
            code: 'CONSENT_REQUIRED',
            audience,
            pending: consentStatus.pending,
            items: consentStatus.items.filter((item) => item.mandatory && item.status !== 'accepted'),
          });
        }
      } catch {
        return res.status(503).json({
          ok: false,
          error: 'Не удалось проверить юридические согласия. Доступ к защищённым данным временно закрыт.',
          code: 'CONSENT_STATUS_UNAVAILABLE',
        });
      }
    }
    next();
  } catch (err: any) {
    const code = err?.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : undefined;
    return res.status(401).json({ ok: false, error: 'Невалидный токен', code });
  }
}

export async function optionalAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : req.cookies?.accessToken || '';
  if (!token) return next();

  // Optional means a request may omit credentials; it does not mean a supplied
  // authenticated token may bypass session revocation, account deactivation or
  // canonical tenant/branch hydration. Ignore malformed/expired tokens as
  // anonymous, but route every valid token through the same full verifier as
  // protected routes. This is especially important for AI routes, which accept
  // guest tokens but can also read patient data for authenticated staff.
  try {
    verifyAccessToken(token);
  } catch {
    return next();
  }
  return authenticate(req, res, next);
}
