import { safeErrorKind } from '../../lib/safeError.js';
import { validatePartnerReferralAssignment } from '../partner-network/partnerReferralAccess.js';
import { resolvePartnerReferralPaymentCost } from './partnerReferralPayment.js';
import { Router, type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import path from 'node:path';
import { authenticate, optionalAuth } from '../../middleware/auth.js';
import { requireSuperadmin } from '../../middleware/rbac.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { parseDiagnosticRegistrationRequest } from './diagnosticRegistrationInput.js';
import { resolveReferralListScope } from './referral-list-scope.js';
import * as svc from './diagnostics.service.js';
import { isAcceptedFilePayload } from '../files/fileValidation.js';
import prisma from '../../lib/prisma.js';
import { parseTengeToMinor, serializeBigInt } from '../../lib/money.js';
import { getOrCreateWallet } from '../finance/finance.service.js';
import { availableBalanceMinor, requestPayout, PayoutError } from '../finance/payout.service.js';
import { getPartnerEconomicsTransparency } from '../finance/partner-economics.service.js';
import { assertClinicOrgAccess, assertOrgAccess, resolveClinicAccess, resolveOrganizationIdForClinic } from '../../lib/orgContext.js';
import { resolveClinicBranchAccess } from '../../lib/clinicBranchAccess.js';
import { permissionAllowedWithOverrides, resolveUserPermissionOverrides, resolveUserPermissions } from '../../lib/resolvePermissions.js';
import { permissionsSatisfy } from '../../lib/permissions.js';
import { CLINIC_ROLE_BY_KEY } from '../../lib/clinicRoleAccessRegistry.js';
import { PARTNER_ROLE_BY_KEY, isPartnerOrganizationOwnerRole } from '../../lib/roleAccessRegistry.js';
import { resolveClinicAccess as resolveClinicSubscriptionAccess } from '../billing/planEntitlements.js';
import { IinValidationError } from '../../lib/patientIin.js';
import { canAccessReferralBranch, isActiveClinicContext, resolveReferralBranchId } from '../../lib/diagnosticReferralBranchPolicy.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { DIAGNOSTIC_RESULT_SIGNER_ROLE_KEYS, LAB_RESULT_SIGNER_ROLE_KEYS, hasScopedPartnerSignerRole } from './signingAuthorization.js';
import { assertClinicDoctorSignoff, ClinicalSignoffAuthorizationError } from './clinicalSignoffAuthorization.js';
import { authorizeDiagnosticCenterStatusTransition, canReadDiagnosticCenterClinicalDetail } from './diagnosticCenterWorkflow.js';
import { parseDicomPart10Metadata } from './dicomMetadata.js';
import { listSettlements, paySettlement, type SettlementOwnerType } from './settlement.service.js';
import { getPartnerCashRegister, parsePartnerCashPaymentMethod, recordPartnerCashPayment } from './partnerCashRegister.service.js';
import {
  buildPartnerFinanceBranchPresentation,
  closePartnerFinancePeriod,
  getPartnerFinanceLedgerRows,
  reconcilePartnerFinance,
  recordPartnerRefund,
  listPartnerFinancePeriodCloses,
  PartnerFinanceError,
} from '../finance/partner-finance-ledger.service.js';
import { resolveActivePartnerSettlementScope, resolveSettlementPaymentPublicError, settlementBelongsToActiveScope } from './settlementAccess.js';
import { canManageDiagnosticCenterCatalogRoleKeys, canManageDiagnosticCenterTeamRoleKeys, resolveDiagnosticCenterTeamBranchId } from './diagnosticCenterTeamAccess.js';
import { resolveCenterBookingAccess, hasCenterBookingStaffWriteAccess, hasCenterBookingClinicalReadAccess, hasCenterBookingFinanceReadAccess, hasCenterBookingFinanceManageAccess, hasCenterBookingWriteAccess } from '../public/diagnosticCenterBookingAccess.js';

const diagnosticRegistrationLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Слишком много заявок. Попробуйте позже.' },
});

export async function claimReferralPaid(referralId: string, data: { paid: boolean; paidAt?: Date; cost?: number }): Promise<boolean> { const result = await (prisma as any).referral.updateMany({ where: { id: referralId, paid: false }, data }); return result.count === 1; }

function minorUnitsToDecimalString(amountMinor: bigint): string {
  const negative = amountMinor < 0n;
  const absolute = negative ? -amountMinor : amountMinor;
  const whole = absolute / 100n;
  const fraction = String(absolute % 100n).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

function parseReferralCost(value: unknown, options: { allowZero: boolean }): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  try {
    const amountMinor = parseTengeToMinor(value);
    if (options.allowZero ? amountMinor < 0n : amountMinor <= 0n) return null;
    return minorUnitsToDecimalString(amountMinor);
  } catch {
    return null;
  }
}

/**
 * Trial expiry blocks clinic-side writes to referrals, while diagnostic-center
 * and laboratory actors may still finish existing partner workflows. That
 * preserves already-ordered diagnostics and their audit trail without letting
 * the expired clinic itself create/change its business data.
 */
async function ensureClinicSubscriptionWritableIfClinicActor(req: AuthRequest, res: any, clinicId: string): Promise<boolean> {
  if (req.user?.role === 'SUPERADMIN') return true;
  try {
    const isClinicActor = await assertClinicOrgAccess(req.user!, clinicId);
    if (!isClinicActor) return true;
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
    console.error('[diagnostics] clinic write gate', safeErrorKind(error));
    res.status(503).json({ ok: false, error: 'Не удалось проверить подписку клиники', code: 'CLINIC_ACCESS_UNVERIFIED' });
    return false;
  }
}

function sameOrgContext(user: AuthRequest['user'], type: 'DiagnosticCenter' | 'Laboratory', id: string): boolean { if (!user || !id) return false; if (user.role === 'SUPERADMIN') return true; const expected = type === 'DiagnosticCenter' ? 'DIAGNOSTIC_CENTER' : 'LABORATORY'; const entityId = (user as any).organizationOriginalId || user.organizationId; return entityId === id && (user as any).organizationType === expected; }

/**
 * Resolve the referral IDs visible to the active diagnostic-center data scope.
 * Referral.branchId belongs to the originating clinic and must never be used
 * as a diagnostic-center branch boundary. The explicit booking/referral bridge
 * is the authoritative source for clinic referrals assigned to a center branch.
 */
async function resolveDiagnosticCenterReferralIds(
  centerId: string,
  access: NonNullable<Awaited<ReturnType<typeof resolveCenterBookingAccess>>>,
): Promise<string[] | undefined> {
  if (access.scope === 'organization') return undefined;

  if (access.scope === 'assigned') {
    const radiologist = await prisma.radiologist.findFirst({
      where: { centerId, userId: access.userId, active: true },
      select: { id: true },
    });
    if (!radiologist) return [];
    const assigned = await prisma.referral.findMany({
      where: { centerId, radiologistId: radiologist.id },
      select: { id: true },
    });
    return assigned.map((referral) => referral.id);
  }

  // A booking-to-referral link is the authoritative branch assignment. Legacy
  // clinic referrals without that link remain visible only when assigned to
  // active staff in this branch, or when the center has exactly one active
  // branch (so there is no ambiguous branch choice).
  const scoped = await prisma.$queryRaw<Array<{ referralId: string }>>`
    SELECT DISTINCT referral."id" AS "referralId"
    FROM "referrals" AS referral
    WHERE referral."centerId" = ${centerId}
      AND (
        EXISTS (
          SELECT 1
          FROM "diagnostic_booking_referrals" AS link
          INNER JOIN "diagnostic_bookings" AS booking
            ON booking."id" = link."booking_id"
          WHERE link."referral_id" = referral."id"
            AND link."center_id" = ${centerId}
            AND booking."centerId" = ${centerId}
            AND booking."branch_id" = ${access.branchId}
        )
        OR (
          NOT EXISTS (
            SELECT 1
            FROM "diagnostic_booking_referrals" AS any_link
            WHERE any_link."referral_id" = referral."id"
          )
          AND (
            EXISTS (
              SELECT 1
              FROM "operators" AS operator
              INNER JOIN "persons" AS person
                ON person."userId" = operator."userId"
               AND person."organization_id" = ${access.organizationId}
              INNER JOIN "branch_members" AS member
                ON member."personId" = person."id"
               AND member."branchId" = ${access.branchId}
               AND member."active" = true
              INNER JOIN "branches" AS branch
                ON branch."id" = member."branchId"
               AND branch."organization_id" = ${access.organizationId}
               AND branch."active" = true
              WHERE operator."id" = referral."operatorId"
                AND operator."centerId" = ${centerId}
                AND operator."active" = true
            )
            OR EXISTS (
              SELECT 1
              FROM "radiologists" AS radiologist
              INNER JOIN "persons" AS person
                ON person."userId" = radiologist."userId"
               AND person."organization_id" = ${access.organizationId}
              INNER JOIN "branch_members" AS member
                ON member."personId" = person."id"
               AND member."branchId" = ${access.branchId}
               AND member."active" = true
              INNER JOIN "branches" AS branch
                ON branch."id" = member."branchId"
               AND branch."organization_id" = ${access.organizationId}
               AND branch."active" = true
              WHERE radiologist."id" = referral."radiologistId"
                AND radiologist."centerId" = ${centerId}
                AND radiologist."active" = true
            )
            OR (
              SELECT COUNT(*)
              FROM "branches"
              WHERE "organization_id" = ${access.organizationId}
                AND "active" = true
            ) = 1
          )
        )
      )
  `;
  return scoped.map((row) => row.referralId);
}
/**
 * Partner role checks must use the canonical organization-scoped PersonRole.
 * Auth middleware maps partner-only roles to the least-privileged STUDENT
 * compatibility enum, so req.user.role is not the permission source.
 */
async function activePartnerRoleKeys(user: AuthRequest['user']): Promise<string[]> {
  const organizationId = user?.organizationId;
  if (!user || !organizationId) return [];
  const memberships = await prisma.personRole.findMany({
    where: {
      scopeType: 'organization',
      scopeId: organizationId,
      person: { userId: user.id, organizationId },
    },
    select: { role: { select: { key: true } } },
  });
  return memberships.map((membership) => String(membership.role.key || '').trim().toLowerCase()).filter(Boolean);
}
function hasPartnerManagementSuffix(keys: string[], allowCashier: boolean): boolean {
  const suffix = allowCashier
    ? /(?:^|_)(OWNER|ADMIN|MANAGER|DIRECTOR|CASHIER|FINANCE)$/
    : /(?:^|_)(OWNER|ADMIN|MANAGER|DIRECTOR|FINANCE)$/;
  return keys.some((key) => suffix.test(key.toUpperCase()));
}
async function canManagePartnerBilling(user: AuthRequest['user']): Promise<boolean> {
  return hasPartnerScopedPermission(user, 'billing.manage');
}
async function canManagePartnerSettlement(user: AuthRequest['user']): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  // Settlement rows aggregate a whole partner organization. Branch finance
  // roles can operate their own branch but must not read/pay organization totals.
  const roles = await activePartnerRoleKeys(user);
  const hasOrganizationFinanceRole = roles.some((key) => {
    const definition = PARTNER_ROLE_BY_KEY[String(key || '').toUpperCase()];
    return definition?.defaultScope === 'ORGANIZATION'
      && (definition.permissions.includes('billing.manage') || definition.permissions.includes('billing.read'));
  });
  return hasOrganizationFinanceRole && hasPartnerScopedPermission(user, 'billing.manage');
}

async function canReadPartnerSettlements(user: AuthRequest['user']): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  const roles = await activePartnerRoleKeys(user);
  const hasOrganizationFinanceRole = roles.some((key) => {
    const definition = PARTNER_ROLE_BY_KEY[String(key || '').toUpperCase()];
    return definition?.defaultScope === 'ORGANIZATION'
      && (definition.permissions.includes('billing.read') || definition.permissions.includes('billing.manage'));
  });
  return hasOrganizationFinanceRole && hasPartnerScopedPermission(user, 'billing.read');
}

/**
 * A lab referral has no trusted partner-side branch field of its own.
 * Use its diagnostic-booking link as the branch authority, never Referral.branchId
 * (that field belongs to the originating clinic). Unlinked legacy referrals are
 * intentionally hidden from branch-scoped cashier roles.
 */
async function resolveLaboratoryCashierReferralIds(
  labId: string,
  user: AuthRequest['user'],
): Promise<string[] | undefined> {
  if (user?.role === 'SUPERADMIN') return undefined;
  if (!user?.id) return [];
  const roles = await activePartnerRoleKeys(user);
  const definitions = roles
    .map((key) => PARTNER_ROLE_BY_KEY[String(key || '').toUpperCase()])
    .filter((definition): definition is NonNullable<typeof definition> => Boolean(definition));
  // The caller has already validated effective billing.manage. The role's
  // canonical default scope still caps what can be collected.
  const canReadOrganizationBilling = definitions.some((definition) => definition.defaultScope === 'ORGANIZATION');
  if (canReadOrganizationBilling) return undefined;
  const hasBranchFinanceRole = definitions.some((definition) => definition.defaultScope === 'BRANCH');
  if (!hasBranchFinanceRole) return [];
  const branchId = String(user.branchId || user.assignedBranchId || '').trim();
  const activeBranchIds = new Set((user.branchIds || []).map((id) => String(id)));
  if (!branchId || !activeBranchIds.has(branchId)) return [];
  const rows = await prisma.$queryRaw<Array<{ referralId: string }>>`
    SELECT DISTINCT referral."id" AS "referralId"
    FROM "referrals" AS referral
    INNER JOIN "diagnostic_bookings" AS booking
      ON booking."referralId" = referral."id"
     AND booking."labId" = ${labId}
     AND booking."branch_id" = ${branchId}
    WHERE referral."labId" = ${labId}
  `;
  return rows.map((row) => row.referralId);
}
async function canManagePartnerCatalog(user: AuthRequest['user']): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  // Keep the vertical-specific manager-role boundary, but also enforce the
  // current scoped IAM grant so a personal DENY cannot be bypassed by title.
  return hasPartnerManagementSuffix(await activePartnerRoleKeys(user), false)
    && hasPartnerScopedPermission(user, 'lab.write');
}

async function canManageDiagnosticCenterTeam(user: AuthRequest['user']): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  return canManageDiagnosticCenterTeamRoleKeys(await activePartnerRoleKeys(user));
}
async function hasClinicScopedPermission(
  user: AuthRequest['user'],
  clinicId: string,
  permission: string,
): Promise<boolean> {
  if (!user || !clinicId) return false;
  if (user.role === 'SUPERADMIN') return true;
  const access = await resolveClinicAccess(user.id, clinicId);
  if (!access) return false;
  const organizationId = await resolveOrganizationIdForClinic(clinicId) || clinicId;
  const permissions = await resolveUserPermissions(user.id, organizationId, access.role);
  return permissions.includes(permission)
    || (permission === 'diagnostics.read' && permissions.includes('diagnostics.manage'));
}

async function referralBranchAllowed(user: AuthRequest['user'], referral: { clinicId: string; branchId?: string | null }): Promise<boolean> {
  if (user.role === 'SUPERADMIN') return true;
  return canAccessReferralBranch(user, { clinicId: referral.clinicId, branchId: referral.branchId ?? null });
}
/**
 * Branch IDs are sourced from the authenticated active organization, active
 * PersonRole, active BranchMember and exact legacy clinic assignment.
 * Legacy ClinicMember is only a narrow compatibility hint, never the primary
 * authority for canonical-only clinic members.
 */
export function resolveTrustedReferralBranchIds(
  user: AuthRequest['user'],
  clinicId?: string,
): string[] | undefined {
  if (!clinicId || user.role === 'SUPERADMIN') return undefined;
  if (!isActiveClinicContext(user, clinicId)) return [];
  return Array.from(new Set(
    [user.branchId, user.assignedBranchId, ...(user.branchIds ?? [])]
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  ));
}

async function referralListBranchIds(user: AuthRequest['user'], clinicId?: string): Promise<string[] | undefined> {
  let branchIds = resolveTrustedReferralBranchIds(user, clinicId);
  if (branchIds === undefined) return undefined;
  if (!isActiveClinicContext(user, clinicId!)) return [];
  if (!(await assertClinicOrgAccess(user, clinicId!))) return [];

  // Older clinic sessions may carry an exact active ClinicMember assignment
  // without the corresponding branchIds claim. Re-read only that clinic row
  // and include its branch only while the referenced branch remains active.
  const membership = await prisma.$queryRaw<Array<{ branch_id: string | null; branch_active: boolean }>>`
    SELECT cm."branch_id",
      CASE WHEN cm."branch_id" IS NULL THEN false ELSE COALESCE(b."active", false) END AS branch_active
    FROM "clinic_members" cm
    LEFT JOIN "branches" b ON b."id" = cm."branch_id"
    WHERE cm."userId" = ${user.id} AND cm."clinicId" = ${clinicId}
    LIMIT 1
  `;
  const legacyBranchId = membership[0]?.branch_active ? membership[0].branch_id : null;
  branchIds = Array.from(new Set([...branchIds, legacyBranchId].filter((id): id is string => Boolean(id))));

  if (['OWNER', 'ADMIN'].includes(String(user.role || '').toUpperCase()) && membership[0]) {
    const activeBranches = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "branches"
      WHERE "clinic_id" = ${clinicId} AND "active" = true
      ORDER BY "isDefault" DESC, "created_at" ASC
    `;
    branchIds = Array.from(new Set([...branchIds, ...activeBranches.map((branch) => branch.id)]));
  }
  return branchIds;
}

export function requireReferralAccess(includeCenterLab = false) {
  return async (req: AuthRequest, res: any, next: any) => {
    try {
      const id = req.params.id || req.body?.referralId;
      if (!id) return res.status(400).json({ ok: false, error: 'Referral ID required' });
      const referral = await (prisma as any).referral.findUnique({
        where: { id },
        select: { clinicId: true, branchId: true, doctorId: true, centerId: true, labId: true },
      });
      if (!referral) return res.status(404).json({ ok: false, error: 'Referral not found' });
      const isWriteRequest = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
      if (req.user!.role === 'SUPERADMIN') return next();

      const isClinicActor = referral.doctorId === req.user!.id
        || await assertClinicOrgAccess(req.user!, referral.clinicId);
      if (isClinicActor) {
        if (!(await hasClinicScopedPermission(req.user!, referral.clinicId, 'diagnostics.read'))) {
          return res.status(403).json({
            ok: false,
            error: 'Доступ к направлениям диагностики требует diagnostics.read.',
          });
        }
        if (!(await referralBranchAllowed(req.user!, referral))) {
          return res.status(403).json({ ok: false, error: 'Нет доступа к филиалу направления' });
        }
        if (isWriteRequest && !(await ensureClinicSubscriptionWritableIfClinicActor(req, res, referral.clinicId))) return;
        return next();
      }
      if (includeCenterLab) {
        if (referral.centerId && sameOrgContext(req.user, 'DiagnosticCenter', referral.centerId)) {
          const centerAccess = await resolveCenterBookingAccess(req.user, referral.centerId);
          if (!centerAccess) return res.status(403).json({ ok: false, error: 'Нет активного контекста диагностического центра' });
          if (!centerAccess.permissions.includes('diagnostics.read') && !centerAccess.permissions.includes('*')) {
            return res.status(403).json({ ok: false, error: 'Доступ к направлениям центра требует diagnostics.read' });
          }
          const scopedReferralIds = await resolveDiagnosticCenterReferralIds(referral.centerId, centerAccess);
          if (scopedReferralIds && !scopedReferralIds.includes(String(id))) {
            return res.status(404).json({ ok: false, error: 'Направление не найдено в активном филиале центра' });
          }
          return next();
        }
        if (referral.labId && sameOrgContext(req.user, 'Laboratory', referral.labId)) {
          if (!(await hasPartnerScopedPermission(req.user, 'lab.read'))) {
            return res.status(403).json({ ok: false, error: 'Доступ к направлениям лаборатории требует lab.read' });
          }
          return next();
        }
      }
      return res.status(403).json({ ok: false, error: 'Нет доступа к направлению' });
    } catch {
      return res.status(500).json({ ok: false, error: 'Access check failed' });
    }
  };
}

export async function authorizeReferralListScope(user: AuthRequest['user'], scope: { clinicId?: string; centerId?: string; labId?: string }): Promise<{ ok: boolean; status?: number; error?: string }> { if (user?.role === 'SUPERADMIN') return { ok: true }; const { clinicId, centerId, labId } = scope; if (!clinicId && !centerId && !labId) return { ok: false, status: 400, error: 'Укажите clinicId, centerId или labId' }; if (centerId && !sameOrgContext(user, 'DiagnosticCenter', centerId)) return { ok: false, status: 403, error: 'Нет доступа к центру' }; if (labId && !sameOrgContext(user, 'Laboratory', labId)) return { ok: false, status: 403, error: 'Нет доступа к лаборатории' }; if (clinicId && !centerId && !labId) {
  // A retained clinicId claim must not be usable from an active partner workspace.
  if (!isActiveClinicContext(user, clinicId)) return { ok: false, status: 403, error: 'Нет доступа к активному контексту клиники' };
  if (!(await assertClinicOrgAccess(user!, clinicId))) return { ok: false, status: 403, error: 'Нет доступа к клинике' };
} return { ok: true }; }
async function patientBelongsToClinic(patientId: string | undefined, clinicId: string): Promise<boolean> { if (!patientId) return true; const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { clinicId: true } }); return !!patient && patient.clinicId === clinicId; }
async function patientBranch(patientId: string | undefined, clinicId: string): Promise<string | null> { if (!patientId) return null; const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { clinicId: true, branchId: true } }); return patient?.clinicId === clinicId ? patient.branchId : null; }
export const diagnosticsRouter = Router();
const MAX_DIAGNOSTIC_ATTACHMENT_BYTES = 60 * 1024 * 1024;
const MAX_CONCURRENT_DIAGNOSTIC_UPLOADS = 2;
let activeDiagnosticUploads = 0;

const diagnosticAttachmentParser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DIAGNOSTIC_ATTACHMENT_BYTES, files: 1, fields: 0 },
  fileFilter: (_req, file, callback) => {
    const allowed = new Set([
      '.jpg', '.jpeg', '.png', '.gif', '.webp', '.pdf',
      '.doc', '.docx', '.xls', '.xlsx', '.dcm', '.dicom', '.stl', '.obj',
    ]);
    const extension = path.extname(file.originalname).toLowerCase();
    if (!allowed.has(extension)) return callback(new Error('Недопустимый формат файла.'));
    callback(null, true);
  },
});

function limitConcurrentDiagnosticUploads(_req: Request, res: Response, next: NextFunction) {
  if (activeDiagnosticUploads >= MAX_CONCURRENT_DIAGNOSTIC_UPLOADS) {
    return res.status(429).json({ ok: false, error: 'Слишком много одновременных загрузок. Повторите позже.', code: 'UPLOAD_BUSY' });
  }
  activeDiagnosticUploads += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    activeDiagnosticUploads = Math.max(0, activeDiagnosticUploads - 1);
  };
  res.once('finish', release);
  res.once('close', release);
  next();
}

function parseDiagnosticAttachment(req: Request, res: Response, next: NextFunction) {
  diagnosticAttachmentParser.single('file')(req, res, (error: any) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ ok: false, error: 'Файл превышает допустимый размер 60 МБ.', code: 'FILE_TOO_LARGE' });
    }
    return res.status(400).json({ ok: false, error: error.message || 'Не удалось прочитать файл.' });
  });
}

export function partnerCatalogReadPermission(type: 'DiagnosticCenter' | 'Laboratory'): string {
  return type === 'DiagnosticCenter' ? 'diagnostics.read' : 'lab.read';
}

export function partnerReferralReadPermission(scope: { centerId?: string | null; labId?: string | null }): string | null {
  if (scope.centerId) return partnerCatalogReadPermission('DiagnosticCenter');
  if (scope.labId) return partnerCatalogReadPermission('Laboratory');
  return null;
}

export function partnerRoleKeysHavePermission(roleKeys: readonly string[], permission: string): boolean {
  const canonicalRoleAliases: Record<string, string> = {
    DIAGNOSTIC_RADIOLOGIST: 'RADIOLOGIST',
    CENTER_RECEPTION: 'DIAGNOSTIC_RECEPTION',
    RECEPTION: 'DIAGNOSTIC_RECEPTION',
    RECEPTIONIST: 'DIAGNOSTIC_RECEPTION',
    MODALITY_TECHNICIAN: 'RADIOLOGY_TECHNICIAN',
  };
  return roleKeys.some((key) => {
    const roleKey = String(key).trim().toUpperCase();
    const canonicalRoleKey = canonicalRoleAliases[roleKey] || roleKey;
    // Older partner memberships may still carry the shared org_owner/org_admin
    // key. Preserve read-only access to their own workspace during migration,
    // without inheriting billing, clinical, file-write or management powers.
    if (canonicalRoleKey === 'ORG_OWNER' || canonicalRoleKey === 'ORG_ADMIN') {
      return permission === 'diagnostics.read' || permission === 'lab.read';
    }
    return Boolean(PARTNER_ROLE_BY_KEY[canonicalRoleKey]?.permissions.includes(permission));
  });
}

async function hasPartnerScopedPermission(
  user: AuthRequest['user'],
  permission: string,
): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;

  // Diagnostic-center permissions must come from the active context resolver,
  // not just the user's base role. This preserves per-user grants and denies.
  if (String((user as any).organizationType || '').toUpperCase() === 'DIAGNOSTIC_CENTER') {
    const centerId = String((user as any).organizationOriginalId || user.organizationId || '');
    if (!centerId) return false;
    const access = await resolveCenterBookingAccess(user, centerId);
    return Boolean(access && (access.permissions.includes(permission) || access.permissions.includes('*')));
  }

  const organizationId = String(user.organizationId || '').trim();
  if (!organizationId) return false;
  const [roleKeys, overrides] = await Promise.all([
    activePartnerRoleKeys(user),
    resolveUserPermissionOverrides(user.id, organizationId),
  ]);
  return permissionAllowedWithOverrides(
    permission,
    partnerRoleKeysHavePermission(roleKeys, permission),
    overrides,
  );
}

async function canManageDiagnosticCenterCatalog(
  user: AuthRequest['user'],
  centerId: string,
): Promise<boolean> {
  if (!user || !centerId) return false;
  if (user.role === 'SUPERADMIN') return true;
  // The catalogue is center-wide, so a branch manager's personal ALLOW cannot
  // turn a branch-scoped role into global equipment/pricing administration.
  const roleKeys = await activePartnerRoleKeys(user);
  return canManageDiagnosticCenterCatalogRoleKeys(roleKeys)
    && await hasDiagnosticCenterPermission(user, centerId, 'diagnostics.manage');
}

async function hasDiagnosticCenterPermission(
  user: AuthRequest['user'],
  centerId: string,
  permission: string,
): Promise<boolean> {
  if (!user || !centerId) return false;
  const access = await resolveCenterBookingAccess(user, centerId);
  return Boolean(access && permissionsSatisfy(new Set(access.permissions), permission));
}

/**
 * Monetary and settlement details require billing.read. The boolean `paid`
 * remains visible as an operational work-queue signal; timestamps and amounts
 * stay finance-gated.
 */
const PARTNER_FINANCE_FIELDS = [
  'cost',
  'platformFee',
  'paidAt',
  'settlementId',
  'commissionMinor',
  'commissionBps',
  'partnerRevenueMinor',
  'partnerPayoutMinor',
  'contributionMarginMinor',
  'contributionMarginBps',
] as const;

/** Remove organization financial values from partner operational responses. */
export function redactPartnerReferralFinancials<T extends object>(referral: T): T {
  if (!referral || typeof referral !== 'object') return referral;
  const safe = { ...referral } as Record<string, unknown>;
  for (const field of PARTNER_FINANCE_FIELDS) delete safe[field];
  return safe as T;
}

async function canReadCenterClinicalFiles(user: AuthRequest['user'], centerId?: string | null): Promise<boolean> {
  if (!user || !centerId) return false;
  if (user.role === 'SUPERADMIN') return true;
  if (!sameOrgContext(user, 'DiagnosticCenter', centerId)) return false;
  return hasPartnerScopedPermission(user, 'files.read');
}

async function canReadClinicDiagnosticFiles(
  user: AuthRequest['user'],
  referral: { clinicId: string; branchId?: string | null; doctorId?: string | null },
): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  if (!(await assertClinicOrgAccess(user, referral.clinicId))) return false;

  const organizationId = await resolveOrganizationIdForClinic(referral.clinicId);
  if (organizationId) {
    const memberships = await prisma.personRole.findMany({
      where: {
        scopeType: 'organization',
        scopeId: organizationId,
        person: { userId: user.id, organizationId },
      },
      select: { role: { select: { key: true } } },
    });
    return memberships.some((membership) => {
      const roleKey = String(membership.role.key || '').toUpperCase();
      const canonicalRoleKey = ({
        ORG_OWNER: 'OWNER',
        ORG_ADMIN: 'ADMIN',
        DIRECTOR: 'OWNER',
        NURSE: 'ASSISTANT',
      } as Record<string, string>)[roleKey] || roleKey;
      const role = CLINIC_ROLE_BY_KEY[canonicalRoleKey];
      return Boolean(role?.permissions.includes('medical.read'));
    });
  }

  const access = await resolveClinicAccess(user.id, referral.clinicId);
  return ['OWNER', 'DIRECTOR', 'ADMIN', 'MANAGER', 'DOCTOR', 'ASSISTANT']
    .includes(String(access?.role || '').toUpperCase());
}

async function canWriteClinicDiagnosticFiles(
  user: AuthRequest['user'],
  referral: { clinicId: string; branchId?: string | null; doctorId?: string | null },
): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  if (!(await assertClinicOrgAccess(user, referral.clinicId))) return false;
  const organizationId = await resolveOrganizationIdForClinic(referral.clinicId);
  if (organizationId) {
    const memberships = await prisma.personRole.findMany({
      where: {
        scopeType: 'organization',
        scopeId: organizationId,
        person: { userId: user.id, organizationId },
      },
      select: { role: { select: { key: true } } },
    });
    return memberships.some((membership) => {
      const roleKey = String(membership.role.key || '').toUpperCase();
      const canonicalRoleKey = ({
        ORG_OWNER: 'OWNER',
        ORG_ADMIN: 'ADMIN',
        DIRECTOR: 'OWNER',
      } as Record<string, string>)[roleKey] || roleKey;
      const role = CLINIC_ROLE_BY_KEY[canonicalRoleKey];
      return Boolean(role?.permissions.includes('medical.write'));
    });
  }
  const access = await resolveClinicAccess(user.id, referral.clinicId);
  return ['OWNER', 'DIRECTOR', 'ADMIN', 'DOCTOR'].includes(String(access?.role || '').toUpperCase());
}

async function canDeleteClinicDiagnosticFiles(user: AuthRequest['user'], clinicId: string): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  if (!(await assertClinicOrgAccess(user, clinicId))) return false;
  const organizationId = await resolveOrganizationIdForClinic(clinicId);
  if (organizationId) {
    const memberships = await prisma.personRole.findMany({
      where: {
        scopeType: 'organization',
        scopeId: organizationId,
        person: { userId: user.id, organizationId },
      },
      select: { role: { select: { key: true } } },
    });
    return memberships.some(({ role }) =>
      ['OWNER', 'ORG_OWNER', 'DIRECTOR', 'ADMIN', 'ORG_ADMIN'].includes(String(role.key || '').toUpperCase()),
    );
  }
  const access = await resolveClinicAccess(user.id, clinicId);
  return ['OWNER', 'DIRECTOR', 'ADMIN'].includes(String(access?.role || '').toUpperCase());
}

async function canManagePartnerDiagnosticFiles(user: AuthRequest['user']): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  return (await activePartnerRoleKeys(user)).some((key) =>
    /(?:^|_)(OWNER|ADMIN|MANAGER|DIRECTOR)$/.test(key.toUpperCase()),
  );
}

async function canReadReferralClinicalFiles(
  user: AuthRequest['user'],
  referral: { clinicId: string; branchId?: string | null; doctorId?: string | null; centerId?: string | null; labId?: string | null },
): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  if (referral.centerId && sameOrgContext(user, 'DiagnosticCenter', referral.centerId)) {
    return canReadCenterClinicalFiles(user, referral.centerId);
  }
  if (referral.labId && sameOrgContext(user, 'Laboratory', referral.labId)) {
    return hasPartnerScopedPermission(user, 'files.read');
  }
  return canReadClinicDiagnosticFiles(user, referral);
}

async function canWriteReferralClinicalFiles(
  user: AuthRequest['user'],
  referral: { clinicId: string; branchId?: string | null; doctorId?: string | null; centerId?: string | null; labId?: string | null },
): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  if (referral.centerId && sameOrgContext(user, 'DiagnosticCenter', referral.centerId)) {
    return hasPartnerScopedPermission(user, 'files.write');
  }
  if (referral.labId && sameOrgContext(user, 'Laboratory', referral.labId)) {
    return hasPartnerScopedPermission(user, 'files.write');
  }
  return canWriteClinicDiagnosticFiles(user, referral);
}

async function canReadReferralMedicalDetail(
  user: AuthRequest['user'],
  referral: { clinicId: string; branchId?: string | null; doctorId?: string | null; centerId?: string | null; labId?: string | null },
): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'SUPERADMIN') return true;
  if (referral.centerId && sameOrgContext(user, 'DiagnosticCenter', referral.centerId)) {
    return hasPartnerScopedPermission(user, 'medical.read');
  }
  if (referral.labId && sameOrgContext(user, 'Laboratory', referral.labId)) {
    return hasPartnerScopedPermission(user, 'medical.read');
  }
  return canReadClinicDiagnosticFiles(user, referral);
}

function redactPartnerOperationalReferral<T extends object>(referral: T): T {
  if (!referral || typeof referral !== 'object') return referral;
  const operational = { ...referral } as Record<string, unknown>;
  for (const key of [
    'patientId',
    'patientIin',
    'patientBirth',
    'patientAge',
    'patientGender',
    'patientPhone',
    'patientEmail',
    'pregnancy',
    'allergies',
    'specialNotes',
    'patientPhoto',
    'anatomicalSites',
    'preliminaryDx',
    'complaints',
    'commentForDoctor',
    'commentForLab',
    'studyGoal',
    'treatmentCaseId',
    'doctorPhone',
    'doctorEmail',
    'result',
    'comments',
  ]) {
    delete operational[key];
  }
  return operational as T;
}

/** Apply three independent partner capabilities to referral list/detail projections. */
export function redactPartnerReferralForList<T extends object>(
  referral: T,
  access: { canReadClinical: boolean; canReadFinance: boolean; canReadFiles: boolean; canReadPatient?: boolean },
): T {
  if (!referral || typeof referral !== 'object') return referral;
  let visible = { ...referral } as Record<string, unknown>;
  if (!access.canReadFinance) visible = redactPartnerReferralFinancials(visible);
  if (!access.canReadClinical) visible = redactPartnerOperationalReferral(visible);
  if (!access.canReadFiles) delete visible.files;
  // Clinic patient identity is independently governed by patients.read;
  // clinical details remain governed by medical.read.
  if (access.canReadPatient === false) {
    delete visible.patientId;
    delete visible.patientName;
    delete visible.patient;
  } else if (access.canReadPatient === true && 'patientId' in referral) {
    visible.patientId = (referral as Record<string, unknown>).patientId;
  } else if (!access.canReadClinical) {
    // Partner reception may use the display-name snapshot for order intake,
    // but the linked clinic patient record is not part of that role's scope.
    delete visible.patient;
  }
  return visible as T;
}

export function redactPartnerDashboardStats<T extends { recent?: object[] }>(
  stats: T,
  access: { canReadClinical: boolean; canReadFinance: boolean; canReadFiles: boolean },
): T {
  const recent = access.canReadClinical
    ? (stats.recent || []).map((item) => redactPartnerReferralForList(item, access))
    : [];
  return { ...stats, recent } as T;
}

diagnosticsRouter.post('/register', diagnosticRegistrationLimiter, optionalAuth, async (req: AuthRequest, res) => {
  const input = parseDiagnosticRegistrationRequest(req.body);
  if (!input) {
    return res.status(400).json({
      ok: false,
      error: 'Укажите тип партнёра, название и корректный телефон или email. Проверьте длину полей.',
    } satisfies ApiResponse);
  }

  try {
    const data = await svc.createRegistrationRequest({ ...input, userId: (req.user as any)?.id });
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] public partner registration failed', safeErrorKind(error));
    return res.status(500).json({
      ok: false,
      error: 'Не удалось отправить заявку на подключение диагностического центра. Попробуйте позже.',
    } satisfies ApiResponse);
  }
});
diagnosticsRouter.use(authenticate);


async function auditSettlementPaymentRequestOnce(
  req: AuthRequest,
  settlement: { id: string; ownerType: string; ownerId: string },
): Promise<void> {
  const key = `audit:diagnostics.settlement.payment.requested:${settlement.id}`;
  try {
    await prisma.$transaction(async (tx) => {
      // The unique idempotency key and audit row commit together. A retry or
      // concurrent request cannot create a duplicate audit event.
      await tx.idempotencyRecord.create({
        data: { key, expiresAt: new Date('9999-12-31T23:59:59.999Z') },
      });
      await auditFromReq(req, {
        action: 'diagnostics.settlement.payment.requested',
        entity: 'settlement',
        entityId: settlement.id,
        details: { ownerType: settlement.ownerType, ownerId: settlement.ownerId },
      }, tx);
    });
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'P2002') return;
    throw error;
  }
}

diagnosticsRouter.get('/settlements', async (req: AuthRequest, res) => {
  try {
    const isSuperadmin = req.user?.role === 'SUPERADMIN';
    const activeScope = resolveActivePartnerSettlementScope(req.user);
    const canReadSettlements = isSuperadmin || await canReadPartnerSettlements(req.user);
    if (!activeScope && !isSuperadmin || !canReadSettlements) {
      return res.status(403).json({ ok: false, error: 'Расчёты доступны сотрудникам с правом billing.read в активном партнёрском кабинете.' } satisfies ApiResponse);
    }
    if (!isSuperadmin) {
      // Partner users cannot widen their own scope with URL parameters.
      if (req.query.ownerType || req.query.ownerId) {
        return res.status(400).json({ ok: false, error: 'Область расчётов определяется активным рабочим пространством.' } satisfies ApiResponse);
      }
    }

    const requestedOwnerType = typeof req.query.ownerType === 'string' ? req.query.ownerType : undefined;
    const requestedOwnerId = typeof req.query.ownerId === 'string' ? req.query.ownerId : undefined;
    if (requestedOwnerType && !['CENTER', 'LAB'].includes(requestedOwnerType)) {
      return res.status(400).json({ ok: false, error: 'Недопустимый тип владельца расчётов.' } satisfies ApiResponse);
    }
    const requestedStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    if (requestedStatus && !['open', 'invoiced', 'paid', 'void'].includes(requestedStatus)) {
      return res.status(400).json({ ok: false, error: 'Недопустимый статус расчётов.' } satisfies ApiResponse);
    }

    const filter = isSuperadmin
      ? {
          ...(requestedOwnerType ? { ownerType: requestedOwnerType as SettlementOwnerType } : {}),
          ...(requestedOwnerId ? { ownerId: requestedOwnerId } : {}),
          ...(requestedStatus ? { status: requestedStatus } : {}),
        }
      : { ...activeScope!, ...(requestedStatus ? { status: requestedStatus } : {}) };
    const settlements = await listSettlements(filter);
    return res.json({
      ok: true,
      data: {
        items: settlements.map((settlement) => ({
          ...settlement,
          commissionMinor: settlement.commissionMinor.toString(),
        })),
        count: settlements.length,
        canRequestPayment: await canManagePartnerSettlement(req.user),
      },
    } satisfies ApiResponse);
  } catch (error: any) {
    console.error('[diagnostics] settlement list failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить расчёты.' } satisfies ApiResponse);
  }
});

diagnosticsRouter.get('/centers/:id/finance/access', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (req.user?.role !== 'SUPERADMIN' && !sameOrgContext(req.user, 'DiagnosticCenter', centerId)) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к центру' } satisfies ApiResponse);
    }
    const financeAccess = req.user?.role === 'SUPERADMIN'
      ? { scope: 'organization' as const }
      : await resolveCenterBookingAccess(req.user, centerId);
    const organizationScope = financeAccess?.scope === 'organization';
    return res.json({
      ok: true,
      data: {
        canReadOrganizationFinance: organizationScope && await canReadPartnerSettlements(req.user),
        canManageOrganizationFinance: organizationScope && await canManagePartnerSettlement(req.user),
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] center finance access read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось определить финансовые права центра' } satisfies ApiResponse);
  }
});

diagnosticsRouter.get('/laboratories/:id/finance/access', async (req: AuthRequest, res) => {
  try {
    const laboratoryId = String(req.params.id);
    if (req.user?.role !== 'SUPERADMIN' && !sameOrgContext(req.user, 'Laboratory', laboratoryId)) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к лаборатории' } satisfies ApiResponse);
    }
    return res.json({
      ok: true,
      data: {
        canReadOrganizationFinance: await canReadPartnerSettlements(req.user),
        canManageOrganizationFinance: await canManagePartnerSettlement(req.user),
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] laboratory finance access read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось определить финансовые права лаборатории' } satisfies ApiResponse);
  }
});

diagnosticsRouter.get('/centers/:id/finance', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId) || !(await canReadPartnerSettlements(req.user))) {
      return res.status(403).json({ ok: false, error: 'Баланс и выплаты доступны только финансовым и руководящим ролям на уровне организации центра' } satisfies ApiResponse);
    }
    const financeAccess = req.user?.role === 'SUPERADMIN'
      ? { scope: 'organization' as const }
      : await resolveCenterBookingAccess(req.user, centerId);
    if (!financeAccess || financeAccess.scope !== 'organization') {
      return res.status(403).json({ ok: false, error: 'Общий кошелёк и выплаты недоступны из филиального контекста' } satisfies ApiResponse);
    }
    const wallet = await getOrCreateWallet('PARTNER', centerId);
    const [available, payouts, economics] = await Promise.all([
      availableBalanceMinor(wallet.id),
      prisma.payout.findMany({
        where: { walletId: wallet.id },
        select: { id: true, amount: true, status: true, createdAt: true, updatedAt: true },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      getPartnerEconomicsTransparency({ vertical: 'DIAGNOSTIC_3D', partnerId: centerId }),
    ]);
    return res.json({
      ok: true,
      data: serializeBigInt({
        wallet,
        availableBalanceMinor: available,
        canRequestPayout: await canManagePartnerSettlement(req.user),
        payouts,
        economics: {
          period: economics.period,
          totals: economics.totals,
          rows: economics.rows.slice(0, 50),
          discrepancies: economics.discrepancies,
        },
      }),
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] center finance read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить финансы диагностического центра' } satisfies ApiResponse);
  }
});

diagnosticsRouter.post('/centers/:id/payouts', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId) || !(await canManagePartnerSettlement(req.user))) {
      return res.status(403).json({ ok: false, error: 'Запрос выплаты требует руководящей или финансовой роли с правом billing.manage на уровне организации центра' } satisfies ApiResponse);
    }
    const financeAccess = req.user?.role === 'SUPERADMIN'
      ? { scope: 'organization' as const }
      : await resolveCenterBookingAccess(req.user, centerId);
    if (!financeAccess || financeAccess.scope !== 'organization') {
      return res.status(403).json({ ok: false, error: 'Запрашивать выплату можно только из организационного финансового контекста центра' } satisfies ApiResponse);
    }
    const rawAmount = req.body?.amount;
    if (typeof rawAmount !== 'string' && typeof rawAmount !== 'number') {
      return res.status(400).json({ ok: false, error: 'Укажите сумму выплаты в тенге' } satisfies ApiResponse);
    }
    let amountMinor: bigint;
    try {
      amountMinor = parseTengeToMinor(rawAmount);
    } catch {
      return res.status(400).json({ ok: false, error: 'Некорректная сумма выплаты' } satisfies ApiResponse);
    }
    try {
      const payout = await prisma.$transaction(async (tx) => {
        const created = await requestPayout({ ownerType: 'PARTNER', ownerId: centerId, amountMinor, idempotencyKey: req.get('Idempotency-Key') || undefined }, tx);
        await auditFromReq(req, {
          action: 'DIAGNOSTIC_CENTER_PAYOUT_REQUESTED',
          entity: 'payout',
          entityId: created.id,
          details: { centerId, amountMinor: created.amount.toString() },
        }, tx);
        return created;
      });
      return res.status(201).json({ ok: true, data: serializeBigInt(payout) } satisfies ApiResponse);
    } catch (error) {
      if (error instanceof PayoutError) {
        return res.status(['INSUFFICIENT_FUNDS', 'IDEMPOTENCY_CONFLICT'].includes(error.code) ? 409 : 400)
          .json({ ok: false, error: error.message, code: error.code } satisfies ApiResponse);
      }
      throw error;
    }
  } catch (error) {
    console.error('[diagnostics] center payout request failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось создать запрос на выплату диагностического центра' } satisfies ApiResponse);
  }
});

function parsePartnerFinanceDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

diagnosticsRouter.get('/centers/:id/finance/ledger', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к центру' } satisfies ApiResponse);
    }
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access || !hasCenterBookingFinanceReadAccess(access)) {
      return res.status(403).json({ ok: false, error: 'Журнал требует права billing.read в активном финансовом контексте центра' } satisfies ApiResponse);
    }
    const from = req.query.from ? parsePartnerFinanceDate(req.query.from) : undefined;
    const to = req.query.to ? parsePartnerFinanceDate(req.query.to) : undefined;
    if ((req.query.from && !from) || (req.query.to && !to) || (from && to && from >= to)) {
      return res.status(400).json({ ok: false, error: 'Некорректный период финансового журнала' } satisfies ApiResponse);
    }
    const requestedBranchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : '';
    const branchId = access.scope === 'branch' ? access.branchId : requestedBranchId || undefined;
    if (access.scope === 'branch' && !branchId) {
      return res.status(403).json({ ok: false, error: 'Для финансового журнала нужен филиальный или организационный контекст' } satisfies ApiResponse);
    }
    if (access.scope === 'organization' && branchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: branchId, organizationId: req.user!.organizationId, active: true },
        select: { id: true },
      });
      if (!branch) return res.status(404).json({ ok: false, error: 'Филиал не принадлежит активному диагностическому центру' } satisfies ApiResponse);
    }
    const filter = { vertical: 'DIAGNOSTIC_3D' as const, partnerId: centerId, branchId, from: from || undefined, to: to || undefined };
    const [rows, reconciliation] = await Promise.all([
      getPartnerFinanceLedgerRows(filter),
      reconcilePartnerFinance(filter),
    ]);
    const branchPresentation = await buildPartnerFinanceBranchPresentation({
      organizationId: String(req.user?.organizationId || centerId),
      allowedBranchId: access.scope === 'branch' ? branchId : undefined,
      transactions: rows.map((row) => ({ type: row.type, amount: BigInt(row.amount), meta: row.meta })),
    });
    return res.json({
      ok: true,
      data: {
        scope: { partnerId: centerId, branchId: branchId ?? null },
        period: { from: from ?? null, to: to ?? null },
        records: rows.slice(-300).map((row) => ({
          id: row.id, type: row.type, amountMinor: row.amount.toString(),
          operationId: row.refId, meta: row.meta, createdAt: row.createdAt,
        })),
        reconciliation,
        branchBreakdown: branchId ? [] : branchPresentation.branchBreakdown,
        availableBranches: branchPresentation.availableBranches,
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] center finance ledger read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить финансовый ledger центра' } satisfies ApiResponse);
  }
});

diagnosticsRouter.post('/centers/:id/finance/refunds', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к центру' } satisfies ApiResponse);
    }
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access || !hasCenterBookingFinanceManageAccess(access)) {
      return res.status(403).json({ ok: false, error: 'Возврат требует права billing.manage в активном филиале или организации' } satisfies ApiResponse);
    }
    const operationId = String(req.body?.operationId || '').trim();
    if (!operationId) return res.status(400).json({ ok: false, error: 'Укажите исходную операцию' } satisfies ApiResponse);
    const source = await prisma.transaction.findFirst({
      where: { type: 'partner_economics', refType: 'DIAGNOSTIC_3D', refId: operationId },
      select: { meta: true },
    });
    const sourceMeta = (source?.meta || {}) as Record<string, unknown>;
    if (!source || sourceMeta.partnerId !== centerId) {
      return res.status(404).json({ ok: false, error: 'Исходная операция центра не найдена' } satisfies ApiResponse);
    }
    const sourceBranchId = typeof sourceMeta.branchId === 'string' ? sourceMeta.branchId : null;
    if (access.scope === 'branch' && sourceBranchId !== access.branchId) {
      return res.status(404).json({ ok: false, error: 'Операция не найдена в активном филиале' } satisfies ApiResponse);
    }
    const amountMinor = req.body?.amountMinor !== undefined
      ? BigInt(String(req.body.amountMinor))
      : parseTengeToMinor(req.body?.amount);
    const result = await prisma.$transaction(async (tx) => {
      const refund = await recordPartnerRefund({
        vertical: 'DIAGNOSTIC_3D', partnerId: centerId, operationId, amountMinor,
        reason: String(req.body?.reason || ''),
        externalReference: String(req.body?.externalReference || ''),
        idempotencyKey: String(req.body?.idempotencyKey || ''),
        actorUserId: req.user!.id,
      }, tx);
      await auditFromReq(req, {
        action: 'partner_finance.refund_recorded',
        entity: 'transaction',
        entityId: refund.id,
        details: { vertical: 'DIAGNOSTIC_3D', centerId, operationId, branchId: sourceBranchId, amountMinor: amountMinor.toString() },
      }, tx);
      return refund;
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(result) } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof PartnerFinanceError) {
      const status = error.code === 'SOURCE_NOT_FOUND' ? 404 : ['REFUND_LIMIT', 'PERIOD_CLOSED', 'IDEMPOTENCY_CONFLICT'].includes(error.code) ? 409 : 400;
      return res.status(status).json({ ok: false, error: error.message, code: error.code } satisfies ApiResponse);
    }
    console.error('[diagnostics] center refund failed', safeErrorKind(error));
    return res.status(400).json({ ok: false, error: error instanceof Error ? error.message : 'Не удалось провести возврат центра' } satisfies ApiResponse);
  }
});

diagnosticsRouter.get('/centers/:id/finance/period-closes', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) return res.status(403).json({ ok: false, error: 'Нет доступа к центру' } satisfies ApiResponse);
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access || !hasCenterBookingFinanceReadAccess(access)) {
      return res.status(403).json({ ok: false, error: 'История закрытия требует права billing.read' } satisfies ApiResponse);
    }
    const requestedBranchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : '';
    const branchId = access.scope === 'branch' ? access.branchId : requestedBranchId || undefined;
    if (access.scope === 'branch' && !branchId) {
      return res.status(403).json({ ok: false, error: 'История закрытия требует филиального или организационного контекста' } satisfies ApiResponse);
    }
    if (access.scope === 'organization' && branchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: branchId, organizationId: req.user!.organizationId, active: true },
        select: { id: true },
      });
      if (!branch) return res.status(404).json({ ok: false, error: 'Филиал не принадлежит активному диагностическому центру' } satisfies ApiResponse);
    }
    const closes = await listPartnerFinancePeriodCloses({ vertical: 'DIAGNOSTIC_3D', partnerId: centerId, branchId });
    return res.json({ ok: true, data: serializeBigInt(closes) } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] center period closes read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить закрытые периоды центра' } satisfies ApiResponse);
  }
});

diagnosticsRouter.post('/centers/:id/finance/period-closes', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) return res.status(403).json({ ok: false, error: 'Нет доступа к центру' } satisfies ApiResponse);
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access || !hasCenterBookingFinanceManageAccess(access)) {
      return res.status(403).json({ ok: false, error: 'Закрытие периода требует права billing.manage' } satisfies ApiResponse);
    }
    const periodStart = parsePartnerFinanceDate(req.body?.periodStart);
    const periodEnd = parsePartnerFinanceDate(req.body?.periodEnd);
    if (!periodStart || !periodEnd) return res.status(400).json({ ok: false, error: 'Укажите начало и конец периода' } satisfies ApiResponse);
    const requestedBranchId = typeof req.body?.branchId === 'string' ? req.body.branchId.trim() : '';
    const branchId = access.scope === 'branch' ? access.branchId : requestedBranchId || null;
    if (access.scope === 'branch' && !branchId) {
      return res.status(403).json({ ok: false, error: 'Закрытие периода требует филиального или организационного контекста' } satisfies ApiResponse);
    }
    if (access.scope === 'organization' && branchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: branchId, organizationId: req.user!.organizationId, active: true },
        select: { id: true },
      });
      if (!branch) return res.status(404).json({ ok: false, error: 'Филиал не принадлежит активному диагностическому центру' } satisfies ApiResponse);
    }
    const close = await prisma.$transaction(async (tx) => {
      const result = await closePartnerFinancePeriod({
        vertical: 'DIAGNOSTIC_3D', partnerId: centerId, branchId,
        periodStart, periodEnd, actorUserId: req.user!.id,
      }, tx);
      await auditFromReq(req, {
        action: 'partner_finance.period_closed',
        entity: 'partner_finance_period_close',
        entityId: result.id,
        details: { vertical: 'DIAGNOSTIC_3D', centerId, branchId, periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString(), snapshotHash: result.snapshotHash },
      }, tx);
      return result;
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(close) } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof PartnerFinanceError) return res.status((error.code === 'PERIOD_NOT_ELAPSED' || error.code === 'CLOSE_CONFLICT') ? 409 : 400).json({ ok: false, error: error.message, code: error.code } satisfies ApiResponse);
    console.error('[diagnostics] center period close failed', safeErrorKind(error));
    return res.status(400).json({ ok: false, error: error instanceof Error ? error.message : 'Не удалось закрыть период центра' } satisfies ApiResponse);
  }
});

diagnosticsRouter.post('/settlements/:id/pay', async (req: AuthRequest, res) => {
  try {
    const isSuperadmin = req.user?.role === 'SUPERADMIN';
    const activeScope = resolveActivePartnerSettlementScope(req.user);
    if (!isSuperadmin && (!activeScope || !(await canManagePartnerSettlement(req.user)))) {
      return res.status(403).json({ ok: false, error: 'Выставлять оплату по расчётам могут только финансовые и руководящие роли партнёра.' } satisfies ApiResponse);
    }

    const settlement = await prisma.settlement.findUnique({
      where: { id: req.params.id },
      select: { id: true, ownerType: true, ownerId: true, status: true },
    });
    if (!settlement) return res.status(404).json({ ok: false, error: 'Расчёт не найден.' } satisfies ApiResponse);
    if (settlement.status === 'void' || !['open', 'invoiced', 'paid'].includes(settlement.status)) {
      return res.status(409).json({ ok: false, error: 'Этот расчёт сейчас нельзя оплачивать.' } satisfies ApiResponse);
    }
    if (!isSuperadmin && !settlementBelongsToActiveScope(activeScope, settlement)) {
      // Conceal cross-organization identifiers rather than confirming their existence.
      return res.status(404).json({ ok: false, error: 'Расчёт не найден.' } satisfies ApiResponse);
    }

    const result = await paySettlement(settlement.id);
    const qr = (result.alreadyPaid || result.settlement.status === 'void')
      ? null
      : result.qr || (result.payment?.meta as any)?.qr || null;
    if (!result.alreadyPaid) await auditSettlementPaymentRequestOnce(req, settlement);

    return res.json({
      ok: true,
      data: {
        alreadyPaid: result.alreadyPaid,
        settlement: {
          id: result.settlement.id,
          ownerType: result.settlement.ownerType,
          ownerId: result.settlement.ownerId,
          status: result.settlement.status,
          commissionMinor: result.settlement.commissionMinor.toString(),
          periodStart: result.settlement.periodStart,
          periodEnd: result.settlement.periodEnd,
          referralCount: result.settlement.referralCount,
          dueDate: result.settlement.dueDate,
          paidAt: result.settlement.paidAt,
        },
        payment: result.payment ? {
          id: result.payment.id,
          externalId: result.payment.externalId,
          status: result.payment.status,
          amountMinor: result.payment.amount.toString(),
          qr,
        } : null,
        qr,
      },
    } satisfies ApiResponse);
  } catch (error) {
    const failure = resolveSettlementPaymentPublicError(error as { code?: unknown } | null);
    if (failure.status >= 500) console.error('[diagnostics] settlement payment request failed', safeErrorKind(error));
    return res.status(failure.status).json({
      ok: false,
      error: failure.message,
    } satisfies ApiResponse);
  }
});


diagnosticsRouter.get('/stats', requireSuperadmin, async (_req: AuthRequest, res) => {
  try {
    // Reuse the canonical diagnostics dashboard read model so the platform view
    // includes pending/completed/overdue and recent referrals, not just totals.
    const [base, groups] = await Promise.all([
      svc.getDashboardStats({}),
      prisma.referral.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    const byStatus = groups.reduce<Record<string, number>>((result, group) => {
      result[String(group.status).toUpperCase()] = group._count._all;
      return result;
    }, {});
    return res.json({ ok: true, data: { ...base, byStatus } } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics/stats]', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить статистику диагностики' } satisfies ApiResponse);
  }
});

diagnosticsRouter.get('/commission-rules', requireSuperadmin, async (_req: AuthRequest, res) => {
  try {
    const rules = await prisma.commissionRule.findMany({ where: { domain: 'diagnostics' }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] });
    return res.json({ ok: true, data: rules } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics/commission-rules:list]', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить правила комиссий' } satisfies ApiResponse);
  }
});

diagnosticsRouter.post('/commission-rules', requireSuperadmin, async (req: AuthRequest, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
  const centerId = typeof body.centerId === 'string' ? body.centerId.trim() : '';
  const labId = typeof body.labId === 'string' ? body.labId.trim() : '';
  if ((body.centerId !== undefined && body.centerId !== null && typeof body.centerId !== 'string') || (body.labId !== undefined && body.labId !== null && typeof body.labId !== 'string')) {
    return res.status(400).json({ ok: false, error: 'centerId и labId должны быть строками' } satisfies ApiResponse);
  }
  if (centerId && labId) return res.status(400).json({ ok: false, error: 'Укажите либо центр, либо лабораторию, но не оба сразу' } satisfies ApiResponse);
  if (!(typeof body.percentBps === 'number' || (typeof body.percentBps === 'string' && body.percentBps.trim().length > 0))) {
    return res.status(400).json({ ok: false, error: 'percentBps должен быть целым числом от 0 до 10000' } satisfies ApiResponse);
  }
  const percentBps = Number(body.percentBps);
  if (!Number.isInteger(percentBps) || percentBps < 0 || percentBps > 10_000) return res.status(400).json({ ok: false, error: 'percentBps должен быть целым числом от 0 до 10000' } satisfies ApiResponse);
  if (body.description !== undefined && typeof body.description !== 'string') return res.status(400).json({ ok: false, error: 'description должен быть строкой' } satisfies ApiResponse);
  const splitJson = { description: typeof body.description === 'string' ? body.description.trim().slice(0, 500) : '' };
  const scopeId = centerId || labId || null;
  try {
    if (centerId && !(await prisma.diagnosticCenter.findUnique({ where: { id: centerId }, select: { id: true } }))) return res.status(404).json({ ok: false, error: 'Диагностический центр не найден' } satisfies ApiResponse);
    if (labId && !(await prisma.laboratory.findUnique({ where: { id: labId }, select: { id: true } }))) return res.status(404).json({ ok: false, error: 'Лаборатория не найдена' } satisfies ApiResponse);
    const rule = await prisma.$transaction(async (tx) => {
      let savedRule;
      if (scopeId !== null) {
        savedRule = await tx.commissionRule.upsert({ where: { domain_scopeId: { domain: 'diagnostics', scopeId } },
          update: { percentBps, splitJson }, create: { domain: 'diagnostics', scopeId, percentBps, splitJson } });
      } else {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('commission-rules:diagnostics:global'))`;
        const current = await tx.commissionRule.findFirst({ where: { domain: 'diagnostics', scopeId: null }, orderBy: { createdAt: 'desc' } });
        savedRule = current
          ? await tx.commissionRule.update({ where: { id: current.id }, data: { percentBps, splitJson } })
          : await tx.commissionRule.create({ data: { domain: 'diagnostics', scopeId: null, percentBps, splitJson } });
      }
      await auditFromReq(req, { action: 'diagnostics.commission_rule.upsert', entity: 'commission_rule', entityId: savedRule.id }, tx);
      return savedRule;
    });
    return res.status(201).json({ ok: true, data: rule } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics/commission-rules:create]', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось сохранить правило комиссии' } satisfies ApiResponse);
  }
});
diagnosticsRouter.get('/centers', async (req: AuthRequest, res) => { try { const { search, city } = req.query as any; return res.json({ ok: true, data: await svc.listCenters(search, city) } satisfies ApiResponse); } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.get('/centers/:id', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    const isActiveCenterMember = sameOrgContext(req.user, 'DiagnosticCenter', centerId);
    if (isActiveCenterMember && !(await hasPartnerScopedPermission(req.user, partnerCatalogReadPermission('DiagnosticCenter')))) {
      return res.status(403).json({ ok: false, error: 'Каталог центра доступен сотрудникам с правом diagnostics.read' } satisfies ApiResponse);
    }
    const data = await svc.getCenter(centerId, { includePrivate: isActiveCenterMember });
    if (!data) return res.status(404).json({ ok: false, error: 'Center not found' } satisfies ApiResponse);
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse);
  }
});
diagnosticsRouter.post('/centers', requireSuperadmin, async (req: AuthRequest, res) => { try { const { name, city, address, phone, email } = req.body as any; const normalizedName = String(name || '').trim(); if (!normalizedName) return res.status(400).json({ ok: false, error: 'Название диагностического центра обязательно' }); const data = await svc.createCenter({ name: normalizedName, city: city ? String(city).trim() : undefined, address: address ? String(address).trim() : undefined, phone: phone ? String(phone).trim() : undefined, email: email ? String(email).trim().toLowerCase() : undefined }); const ownerGranted = await svc.grantDiagnosticsAccess('DiagnosticCenter', data.id, req.user!.id, 'owner'); if (!ownerGranted) return res.status(500).json({ ok: false, error: 'Не удалось назначить владельца центра' }); return res.status(201).json({ ok: true, data: { entity: data, organizationType: 'DIAGNOSTIC_CENTER', organizationId: data.id, role: 'owner', verification: 'PENDING' } } satisfies ApiResponse); } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.patch('/centers/:id', requireSuperadmin, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await svc.updateCenter(req.params.id as string, req.body) } satisfies ApiResponse); } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.get('/laboratories', async (req: AuthRequest, res) => { try { const { search } = req.query as any; return res.json({ ok: true, data: await svc.listLaboratories(search) } satisfies ApiResponse); } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.get('/laboratories/:id', async (req: AuthRequest, res) => {
  try {
    const laboratoryId = String(req.params.id);
    const isActiveLabMember = sameOrgContext(req.user, 'Laboratory', laboratoryId);
    if (isActiveLabMember && !(await hasPartnerScopedPermission(req.user, partnerCatalogReadPermission('Laboratory')))) {
      return res.status(403).json({ ok: false, error: 'Каталог лаборатории доступен сотрудникам с правом lab.read' } satisfies ApiResponse);
    }
    const data = await svc.getLaboratory(laboratoryId, { includePrivate: isActiveLabMember });
    if (!data) return res.status(404).json({ ok: false, error: 'Laboratory not found' } satisfies ApiResponse);
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse);
  }
});
diagnosticsRouter.post('/laboratories', requireSuperadmin, async (req: AuthRequest, res) => { try { const { name, city, address, phone, email } = req.body as any; const normalizedName = String(name || '').trim(); if (!normalizedName) return res.status(400).json({ ok: false, error: 'Название лаборатории обязательно' }); const data = await svc.createLaboratory({ name: normalizedName, city: city ? String(city).trim() : undefined, address: address ? String(address).trim() : undefined, phone: phone ? String(phone).trim() : undefined, email: email ? String(email).trim().toLowerCase() : undefined }); const ownerGranted = await svc.grantDiagnosticsAccess('Laboratory', data.id, req.user!.id, 'owner'); if (!ownerGranted) return res.status(500).json({ ok: false, error: 'Не удалось назначить владельца лаборатории' }); return res.status(201).json({ ok: true, data: { entity: data, organizationType: 'LABORATORY', organizationId: data.id, role: 'owner', verification: 'PENDING' } } satisfies ApiResponse); } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.patch('/laboratories/:id', requireSuperadmin, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await svc.updateLaboratory(req.params.id as string, req.body) } satisfies ApiResponse); } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.get('/registrations', requireSuperadmin, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await svc.listRegistrationRequests(req.query.status as string) } satisfies ApiResponse); } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.post('/registrations/:id/approve', requireSuperadmin, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await svc.approveRegistrationRequest(req.params.id as string, req.user!.id) } satisfies ApiResponse); } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.post('/registrations/:id/reject', requireSuperadmin, async (req: AuthRequest, res) => { try { const { reason } = req.body; return res.json({ ok: true, data: await svc.rejectRegistrationRequest(req.params.id as string, req.user!.id, reason) } satisfies ApiResponse); } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.post('/seed-test-data', requireSuperadmin, async (_req: AuthRequest, res) => { try { return res.json({ ok: true, data: await svc.seedTestData() } satisfies ApiResponse); } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.get('/studies', async (req: AuthRequest, res) => {
  try {
    const { centerId, category } = req.query as any;
    if (centerId) {
      const centerIdValue = String(centerId);
      const isActiveCenterMember = sameOrgContext(req.user, 'DiagnosticCenter', centerIdValue);
      if (isActiveCenterMember && !(await hasPartnerScopedPermission(req.user, partnerCatalogReadPermission('DiagnosticCenter')))) {
        return res.status(403).json({ ok: false, error: 'Исследования доступны сотрудникам центра с правом diagnostics.read' } satisfies ApiResponse);
      }
      const center = await svc.getCenter(centerIdValue, { includePrivate: isActiveCenterMember });
      if (!center) return res.status(404).json({ ok: false, error: 'Diagnostic center not found' } satisfies ApiResponse);
      if (!isActiveCenterMember) {
        const clinicAccess = await assertOrgAccess(req.user!, centerIdValue).catch(() => false);
        if (!clinicAccess) return res.status(403).json({ ok: false, error: 'Нет доступа к диагностическому центру' } satisfies ApiResponse);
      }
    }
    return res.json({ ok: true, data: await svc.listStudies(centerId, category) } satisfies ApiResponse);
  } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); }
});
diagnosticsRouter.get('/lab-tests', async (req: AuthRequest, res) => {
  try {
    const { labId, category } = req.query as any;
    if (labId) {
      const labIdValue = String(labId);
      const isActiveLabMember = sameOrgContext(req.user, 'Laboratory', labIdValue);
      if (isActiveLabMember && !(await hasPartnerScopedPermission(req.user, partnerCatalogReadPermission('Laboratory')))) {
        return res.status(403).json({ ok: false, error: 'Анализы доступны сотрудникам лаборатории с правом lab.read' } satisfies ApiResponse);
      }
      const lab = await svc.getLaboratory(labIdValue, { includePrivate: isActiveLabMember });
      if (!lab) return res.status(404).json({ ok: false, error: 'Laboratory not found' } satisfies ApiResponse);
      if (!isActiveLabMember) {
        const clinicAccess = await assertOrgAccess(req.user!, labIdValue).catch(() => false);
        if (!clinicAccess) return res.status(403).json({ ok: false, error: 'Нет доступа к лаборатории' } satisfies ApiResponse);
      }
    }
    return res.json({ ok: true, data: await svc.listLabTests(labId, category) } satisfies ApiResponse);
  } catch (e: any) { return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse); }
});
// Diagnostic-center / laboratory service management. These endpoints are scoped
// to the active partner organization; they never accept an arbitrary org id.
diagnosticsRouter.patch('/centers/:id/pricing', async (req: AuthRequest, res) => {
  try {
    if (!sameOrgContext(req.user, 'DiagnosticCenter', req.params.id)) return res.status(403).json({ ok: false, error: 'Нет доступа к центру' });
    if (!(await canManageDiagnosticCenterCatalog(req.user, String(req.params.id)))) return res.status(403).json({ ok: false, error: 'Недостаточно прав для управления услугами' });
    const studies = Array.isArray(req.body?.studies) ? req.body.studies : [];
    const ids = studies.map((x: any) => String(x?.id || '')).filter(Boolean);
    if (!ids.length) return res.json({ ok: true, data: [] } satisfies ApiResponse);
    const owned = await prisma.diagnosticStudy.findMany({ where: { id: { in: ids }, centerId: req.params.id }, select: { id: true } });
    if (owned.length !== ids.length) return res.status(403).json({ ok: false, error: 'Нет доступа к одной или нескольким услугам' });
    await prisma.$transaction(studies.map((x: any) => prisma.diagnosticStudy.update({
      where: { id: String(x.id) }, data: { price: Number(x.price) >= 0 ? Number(x.price) : 0 },
    })));
    return res.json({ ok: true, data: await svc.listStudies(req.params.id) } satisfies ApiResponse);
  } catch (e: any) { return res.status(400).json({ ok: false, error: e.message } satisfies ApiResponse); }
});
diagnosticsRouter.post('/centers/:id/pricing', async (req: AuthRequest, res) => {
  try {
    if (!sameOrgContext(req.user, 'DiagnosticCenter', req.params.id)) return res.status(403).json({ ok: false, error: 'Нет доступа к центру' });
    if (!(await canManageDiagnosticCenterCatalog(req.user, String(req.params.id)))) return res.status(403).json({ ok: false, error: 'Недостаточно прав для управления услугами' });
    const name = String(req.body?.name || '').trim();
    const category = String(req.body?.category || '').toUpperCase();
    if (!name || !category) return res.status(400).json({ ok: false, error: 'Название и категория обязательны' });
    const data = await prisma.diagnosticStudy.create({ data: { centerId: req.params.id, name, category: category as any, price: Number(req.body?.price) >= 0 ? Number(req.body.price) : 0, description: req.body?.description ? String(req.body.description) : undefined, durationMin: Number.isFinite(Number(req.body?.durationMin)) ? Number(req.body.durationMin) : undefined } });
    return res.status(201).json({ ok: true, data } satisfies ApiResponse);
  } catch (e: any) { return res.status(400).json({ ok: false, error: e.message } satisfies ApiResponse); }
});
diagnosticsRouter.patch('/laboratories/:id/pricing', async (req: AuthRequest, res) => {
  try {
    if (!sameOrgContext(req.user, 'Laboratory', req.params.id)) return res.status(403).json({ ok: false, error: 'Нет доступа к лаборатории' });
    if (!(await canManagePartnerCatalog(req.user))) return res.status(403).json({ ok: false, error: 'Недостаточно прав для управления услугами' });
    const tests = Array.isArray(req.body?.tests) ? req.body.tests : [];
    const ids = tests.map((x: any) => String(x?.id || '')).filter(Boolean);
    if (!ids.length) return res.json({ ok: true, data: [] } satisfies ApiResponse);
    const owned = await prisma.laboratoryTest.findMany({ where: { id: { in: ids }, labId: req.params.id }, select: { id: true } });
    if (owned.length !== ids.length) return res.status(403).json({ ok: false, error: 'Нет доступа к одному или нескольким анализам' });
    await prisma.$transaction(tests.map((x: any) => prisma.laboratoryTest.update({
      where: { id: String(x.id) }, data: { price: Number(x.price) >= 0 ? Number(x.price) : 0 },
    })));
    return res.json({ ok: true, data: await svc.listLabTests(req.params.id) } satisfies ApiResponse);
  } catch (e: any) { return res.status(400).json({ ok: false, error: e.message } satisfies ApiResponse); }
});
diagnosticsRouter.post('/laboratories/:id/pricing', async (req: AuthRequest, res) => {
  try {
    if (!sameOrgContext(req.user, 'Laboratory', req.params.id)) return res.status(403).json({ ok: false, error: 'Нет доступа к лаборатории' });
    if (!(await canManagePartnerCatalog(req.user))) return res.status(403).json({ ok: false, error: 'Недостаточно прав для управления услугами' });
    const name = String(req.body?.name || '').trim();
    const category = String(req.body?.category || '').toUpperCase();
    if (!name || !category) return res.status(400).json({ ok: false, error: 'Название и категория обязательны' });
    const data = await prisma.laboratoryTest.create({ data: { labId: req.params.id, name, category: category as any, price: Number(req.body?.price) >= 0 ? Number(req.body.price) : 0 } });
    return res.status(201).json({ ok: true, data } satisfies ApiResponse);
  } catch (e: any) { return res.status(400).json({ ok: false, error: e.message } satisfies ApiResponse); }
});

const DIAGNOSTIC_MODALITY_KINDS = new Set(['CBCT', 'OPG', 'TRG', 'INTRAORAL', 'PANORAMIC', 'CT', 'MRI', 'OTHER']);
const DIAGNOSTIC_MODALITY_STATUSES = new Set(['active', 'maintenance', 'out_of_service']);
function optionalMaintenanceDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error('Некорректная дата обслуживания оборудования');
  return date;
}

diagnosticsRouter.get('/centers/:id/modalities', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) return res.status(403).json({ ok: false, error: 'Нет доступа к оборудованию центра' });
    if (!(await hasDiagnosticCenterPermission(req.user, centerId, 'diagnostics.read'))) {
      return res.status(403).json({ ok: false, error: 'Оборудование доступно сотрудникам с правом diagnostics.read' });
    }
    return res.json({ ok: true, data: await svc.listDiagnosticModalities(centerId) } satisfies ApiResponse);
  } catch {
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить оборудование центра' } satisfies ApiResponse);
  }
});

diagnosticsRouter.post('/centers/:id/modalities', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) return res.status(403).json({ ok: false, error: 'Нет доступа к оборудованию центра' });
    if (!(await canManageDiagnosticCenterCatalog(req.user, centerId))) return res.status(403).json({ ok: false, error: 'Недостаточно прав для управления оборудованием' });
    const name = String(req.body?.name || '').trim();
    const kind = String(req.body?.kind || '').trim().toUpperCase();
    const aeTitle = String(req.body?.aeTitle || '').trim().toUpperCase();
    if (name.length < 2 || name.length > 120) return res.status(400).json({ ok: false, error: 'Название оборудования должно содержать от 2 до 120 символов' });
    if (!DIAGNOSTIC_MODALITY_KINDS.has(kind)) return res.status(400).json({ ok: false, error: 'Неизвестный тип диагностического оборудования' });
    if (aeTitle && aeTitle.length > 16) return res.status(400).json({ ok: false, error: 'DICOM AE Title не должен превышать 16 символов' });
    const data = await svc.createDiagnosticModality(centerId, {
      name, kind,
      manufacturer: String(req.body?.manufacturer || '').trim() || undefined,
      model: String(req.body?.model || '').trim() || undefined,
      serialNumber: String(req.body?.serialNumber || '').trim() || undefined,
      room: String(req.body?.room || '').trim() || undefined,
      aeTitle: aeTitle || undefined,
      nextMaintenanceAt: optionalMaintenanceDate(req.body?.nextMaintenanceAt),
    });
    await auditFromReq(req, { action: 'diagnostics.modality.create', entity: 'diagnostic_modality', entityId: data.id });
    return res.status(201).json({ ok: true, data } satisfies ApiResponse);
  } catch (error: any) {
    const duplicate = String(error?.code || '') === 'P2002';
    return res.status(400).json({ ok: false, error: duplicate ? 'Оборудование с таким серийным номером уже зарегистрировано' : (error?.message || 'Не удалось добавить оборудование') } satisfies ApiResponse);
  }
});

diagnosticsRouter.patch('/centers/:id/modalities/:modalityId', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    const modalityId = String(req.params.modalityId);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) return res.status(403).json({ ok: false, error: 'Нет доступа к оборудованию центра' });
    if (!(await canManageDiagnosticCenterCatalog(req.user, centerId))) return res.status(403).json({ ok: false, error: 'Недостаточно прав для управления оборудованием' });
    const patch: Record<string, unknown> = {};
    if ('name' in req.body) patch.name = String(req.body.name || '').trim();
    if ('kind' in req.body) patch.kind = String(req.body.kind || '').trim().toUpperCase();
    for (const key of ['manufacturer', 'model', 'serialNumber', 'room'] as const) {
      if (key in req.body) patch[key] = String(req.body[key] || '').trim() || null;
    }
    if ('aeTitle' in req.body) {
      const aeTitle = String(req.body.aeTitle || '').trim().toUpperCase();
      if (aeTitle.length > 16) return res.status(400).json({ ok: false, error: 'DICOM AE Title не должен превышать 16 символов' });
      patch.aeTitle = aeTitle || null;
    }
    if ('status' in req.body) {
      const status = String(req.body.status || '').trim();
      if (!DIAGNOSTIC_MODALITY_STATUSES.has(status)) return res.status(400).json({ ok: false, error: 'Недопустимый статус оборудования' });
      patch.status = status;
    }
    if ('lastMaintenanceAt' in req.body) patch.lastMaintenanceAt = optionalMaintenanceDate(req.body.lastMaintenanceAt);
    if ('nextMaintenanceAt' in req.body) patch.nextMaintenanceAt = optionalMaintenanceDate(req.body.nextMaintenanceAt);
    if ('kind' in patch && !DIAGNOSTIC_MODALITY_KINDS.has(String(patch.kind))) return res.status(400).json({ ok: false, error: 'Неизвестный тип диагностического оборудования' });
    if ('name' in patch && (String(patch.name).length < 2 || String(patch.name).length > 120)) return res.status(400).json({ ok: false, error: 'Некорректное название оборудования' });
    if (Object.keys(patch).length === 0) return res.status(400).json({ ok: false, error: 'Нет полей для обновления' });
    const data = await svc.updateDiagnosticModality(centerId, modalityId, patch as any);
    await auditFromReq(req, { action: 'diagnostics.modality.update', entity: 'diagnostic_modality', entityId: modalityId });
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error: any) {
    const duplicate = String(error?.code || '') === 'P2002';
    return res.status(400).json({ ok: false, error: duplicate ? 'Оборудование с таким серийным номером уже зарегистрировано' : (error?.message || 'Не удалось обновить оборудование') } satisfies ApiResponse);
  }
});

diagnosticsRouter.get('/centers/:id/worklist', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) return res.status(403).json({ ok: false, error: 'Нет доступа к рабочей очереди центра' });
    if (!(await hasPartnerScopedPermission(req.user, 'diagnostics.read'))) {
      return res.status(403).json({ ok: false, error: 'Рабочая очередь доступна только сотрудникам с правом diagnostics.read.' } satisfies ApiResponse);
    }
    const centerAccess = await resolveCenterBookingAccess(req.user, centerId);
    if (!centerAccess) return res.status(403).json({ ok: false, error: 'Нет активного контекста диагностического центра' });
    if (req.user?.role !== 'SUPERADMIN' && !centerAccess.permissions.includes('diagnostics.read')) {
      return res.status(403).json({ ok: false, error: 'Нет эффективного разрешения diagnostics.read для очереди центра' });
    }
    const referralIds = await resolveDiagnosticCenterReferralIds(centerId, centerAccess);
    const status = req.query.status ? String(req.query.status).toUpperCase() : undefined;
    const priority = req.query.priority ? String(req.query.priority).toUpperCase() : undefined;
    const allowedStatuses = new Set(['SENT', 'ACCEPTED', 'SCHEDULED', 'PATIENT_ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'REVIEWED', 'DELIVERED']);
    const allowedPriorities = new Set(['NORMAL', 'URGENT', 'EMERGENCY']);
    if (status && !allowedStatuses.has(status)) return res.status(400).json({ ok: false, error: 'Недопустимый фильтр статуса' });
    if (priority && !allowedPriorities.has(priority)) return res.status(400).json({ ok: false, error: 'Недопустимый фильтр приоритета' });
    const search = String(req.query.search || '').trim().slice(0, 80);
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    // Match the detail endpoint: worklist patient identity and financial
    // amounts are derived from effective organization permissions, not role
    // names. Explicit personal DENY must redact both fields consistently.
    const canReadClinical = req.user?.role === 'SUPERADMIN'
      || await hasPartnerScopedPermission(req.user, 'medical.read');
    const canReadFinance = req.user?.role === 'SUPERADMIN'
      || await hasPartnerScopedPermission(req.user, 'billing.read');
    const data = await svc.getDiagnosticCenterWorklist(centerId, { status, priority, search: search || undefined, limit, offset, referralIds });
    const items = data.items.map((item: any) => {
      const financeSafe = canReadFinance ? item : redactPartnerReferralFinancials(item);
      return canReadClinical ? financeSafe : { ...financeSafe, patientName: 'Пациент' };
    });
    return res.json({ ok: true, data: { ...data, items } } satisfies ApiResponse);
  } catch {
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить рабочую очередь центра' } satisfies ApiResponse);
  }
});

diagnosticsRouter.get('/centers/:id/worklist/staff', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к команде диагностического центра' });
    }
    let organizationId = String(req.user?.organizationId || '').trim();
    if (req.user?.role === 'SUPERADMIN') {
      const selectedOrganization = await prisma.organization.findFirst({
        where: {
          type: 'DIAGNOSTIC_CENTER',
          originalType: 'DiagnosticCenter',
          originalId: centerId,
          archivedAt: null,
        },
        select: { id: true },
      });
      const activeCenter = await prisma.diagnosticCenter.findFirst({
        where: { id: centerId, active: true },
        select: { id: true },
      });
      if (!selectedOrganization || !activeCenter) {
        return res.status(404).json({ ok: false, error: 'Активный диагностический центр не найден' });
      }
      organizationId = selectedOrganization.id;
    }
    const roleKeys = req.user?.role === 'SUPERADMIN' ? [] : await activePartnerRoleKeys(req.user);
    if (req.user?.role !== 'SUPERADMIN' && !canManageDiagnosticCenterTeamRoleKeys(roleKeys)) {
      return res.status(403).json({ ok: false, error: 'Состав команды доступен только владельцу и менеджерам центра' });
    }
    const centerAccess = req.user?.role === 'SUPERADMIN'
      ? null
      : await resolveCenterBookingAccess(req.user, centerId);
    if (req.user?.role !== 'SUPERADMIN' && !centerAccess) {
      return res.status(403).json({ ok: false, error: 'Нет активного контекста диагностического центра' });
    }
    if (req.user?.role !== 'SUPERADMIN' && !centerAccess!.permissions.includes('staff.read')) {
      return res.status(403).json({ ok: false, error: 'Нет эффективного разрешения staff.read для списка команды центра' });
    }
    const branchId = req.user?.role === 'SUPERADMIN'
      ? undefined
      : resolveDiagnosticCenterTeamBranchId(roleKeys, {
          branchId: req.user?.branchId,
          assignedBranchId: req.user?.assignedBranchId,
          branchIds: req.user?.branchIds,
        });
    if (branchId === null) {
      return res.status(403).json({ ok: false, error: 'Выберите назначенный филиал для управления командой центра' });
    }

    let branchUserIds: string[] | undefined;
    if (branchId) {
      const organizationId = String(req.user?.organizationId || '');
      if (!organizationId) return res.status(403).json({ ok: false, error: 'Не найден активный контекст организации центра' });
      const branchPeople = await prisma.person.findMany({
        where: {
          organizationId,
          userId: { not: null },
          branchMemberships: {
            some: {
              branchId,
              active: true,
              branch: { is: { active: true, organizationId } },
            },
          },
        },
        select: { userId: true },
      });
      branchUserIds = branchPeople.map((person) => person.userId).filter((id): id is string => Boolean(id));
    }

    const members = await prisma.diagnosticCenterMember.findMany({
      where: {
        centerId,
        role: { in: ['owner', 'operator', 'radiologist', 'manager', 'admin', 'diagnostic_reception', 'radiology_technician', 'diagnostic_finance', 'diagnostic_quality'] },
        ...(branchUserIds ? { userId: { in: branchUserIds } } : {}),
      },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    });
    const memberUserIds = members.map((member) => member.userId).filter(Boolean);
    const canonicalAssignedUserIds = new Set<string>();
    const canonicalOwnerUserIds = new Set<string>();
    if (organizationId && memberUserIds.length) {
      const canonicalAssignments = await prisma.personRole.findMany({
        where: {
          person: { organizationId, userId: { in: memberUserIds } },
        },
        select: {
          scopeType: true,
          scopeId: true,
          person: { select: { userId: true } },
          role: { select: { key: true } },
        },
      });
      for (const assignment of canonicalAssignments) {
        const userId = assignment.person.userId;
        if (!userId) continue;
        canonicalAssignedUserIds.add(userId);
        if (
          assignment.scopeType === 'organization'
          && assignment.scopeId === organizationId
          && isPartnerOrganizationOwnerRole(assignment.role.key, 'DIAGNOSTIC_CENTER')
        ) {
          canonicalOwnerUserIds.add(userId);
        }
      }
    }
    return res.json({
      ok: true,
      data: members.map((member) => ({
        id: member.id,
        userId: member.userId,
        role: member.role,
        isOwner: canonicalAssignedUserIds.has(member.userId)
          ? canonicalOwnerUserIds.has(member.userId)
          : String(member.role).toLowerCase() === 'owner',
        firstName: member.user.firstName,
        lastName: member.user.lastName,
        email: member.user.email,
      })),
    } satisfies ApiResponse);
  } catch {
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить команду диагностического центра' } satisfies ApiResponse);
  }
});


diagnosticsRouter.get('/centers/:centerId/worklist/:referralId', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.centerId);
    const referralId = String(req.params.referralId);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к карточке исследования центра' });
    }
    const roleKeys = await activePartnerRoleKeys(req.user);
    if (req.user?.role !== 'SUPERADMIN' && !canReadDiagnosticCenterClinicalDetail(roleKeys)) {
      return res.status(403).json({ ok: false, error: 'Медицинские данные направления доступны только уполномоченным клиническим сотрудникам центра.' });
    }
    const centerAccess = await resolveCenterBookingAccess(req.user, centerId);
    if (!centerAccess) return res.status(403).json({ ok: false, error: 'Нет активного контекста диагностического центра' });
    if (req.user?.role !== 'SUPERADMIN' && !centerAccess.permissions.includes('diagnostics.read')) {
      return res.status(403).json({ ok: false, error: 'Нет эффективного разрешения diagnostics.read для карточки исследования' });
    }
    const scopedReferralIds = await resolveDiagnosticCenterReferralIds(centerId, centerAccess);
    if (scopedReferralIds && !scopedReferralIds.includes(referralId)) {
      return res.status(404).json({ ok: false, error: 'Исследование не найдено в активном филиале центра' });
    }
    const referral = await prisma.referral.findFirst({ where: { id: referralId, centerId } });
    if (!referral) return res.status(404).json({ ok: false, error: 'Исследование не найдено в очереди этого центра' });
    const canReadClinical = req.user?.role === 'SUPERADMIN'
      || await hasPartnerScopedPermission(req.user, 'medical.read');
    const canReadFinance = req.user?.role === 'SUPERADMIN'
      || await hasPartnerScopedPermission(req.user, 'billing.read');
    const canReadFiles = req.user?.role === 'SUPERADMIN'
      || await hasPartnerScopedPermission(req.user, 'files.read');
    const [detail, events] = await Promise.all([
      svc.getReferral(referralId),
      prisma.auditLog.findMany({
        where: { entity: 'referral', entityId: referralId },
        select: { id: true, action: true, userName: true, details: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: 100,
      }),
    ]);
    const visibleEvents = canReadClinical
      ? events
      : events.map((event) => Object.fromEntries(
          Object.entries(event).filter(([key]) => key !== 'details'),
        ) as typeof event);
    return res.json({
      ok: true,
      data: {
        referral: redactPartnerReferralForList(detail, { canReadClinical, canReadFinance, canReadFiles }),
        events: visibleEvents,
        capabilities: { canReadClinical, canReadFiles },
      },
    } satisfies ApiResponse);
  } catch {
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить карточку исследования' } satisfies ApiResponse);
  }
});

diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/assignees', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.centerId);
    const referralId = String(req.params.referralId);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к рабочей очереди центра' });
    }
    const roleKeys = req.user?.role === 'SUPERADMIN' ? [] : await activePartnerRoleKeys(req.user);
    if (req.user?.role !== 'SUPERADMIN' && !canManageDiagnosticCenterTeamRoleKeys(roleKeys)) {
      return res.status(403).json({ ok: false, error: 'Назначать сотрудников на исследование может только владелец или менеджер центра' });
    }
    const centerAccess = req.user?.role === 'SUPERADMIN'
      ? null
      : await resolveCenterBookingAccess(req.user, centerId);
    if (req.user?.role !== 'SUPERADMIN' && !centerAccess) {
      return res.status(403).json({ ok: false, error: 'Нет активного контекста диагностического центра' });
    }
    // Resolve the manager's branch boundary before fine-grained write checks.
    // An out-of-branch referral must be indistinguishable from a missing one,
    // even when this manager lacks staff.write for an in-branch assignment.
    const branchId = req.user?.role === 'SUPERADMIN'
      ? undefined
      : resolveDiagnosticCenterTeamBranchId(roleKeys, {
          branchId: req.user?.branchId,
          assignedBranchId: req.user?.assignedBranchId,
          branchIds: req.user?.branchIds,
        });
    if (branchId === null) {
      return res.status(403).json({ ok: false, error: 'Выберите назначенный филиал для управления командой центра' });
    }
    if (branchId && centerAccess?.scope === 'branch') {
      const scopedReferralIds = await resolveDiagnosticCenterReferralIds(centerId, centerAccess);
      if (!scopedReferralIds?.includes(referralId)) {
        return res.status(404).json({ ok: false, error: 'Исследование не найдено в активном филиале центра' });
      }
    }
    if (req.user?.role !== 'SUPERADMIN' && !centerAccess!.permissions.includes('staff.read')) {
      return res.status(403).json({ ok: false, error: 'Нет эффективного разрешения staff.read для назначения сотрудников' });
    }
    if (req.user?.role !== 'SUPERADMIN' && !centerAccess!.permissions.includes('diagnostics.write')) {
      return res.status(403).json({ ok: false, error: 'Нет эффективного разрешения diagnostics.write для назначения сотрудников' });
    }
    if (req.user?.role !== 'SUPERADMIN' && !hasCenterBookingStaffWriteAccess(centerAccess!)) {
      return res.status(403).json({ ok: false, error: 'Назначение сотрудников требует эффективного права staff.write или staff.manage' });
    }
    const hasOperator = Object.prototype.hasOwnProperty.call(req.body || {}, 'operatorUserId');
    const hasRadiologist = Object.prototype.hasOwnProperty.call(req.body || {}, 'radiologistUserId');
    if (!hasOperator && !hasRadiologist) {
      return res.status(400).json({ ok: false, error: 'Укажите оператора или рентгенолога для назначения' });
    }
    const operatorUserId = hasOperator && req.body.operatorUserId ? String(req.body.operatorUserId) : null;
    const radiologistUserId = hasRadiologist && req.body.radiologistUserId ? String(req.body.radiologistUserId) : null;
    const organizationId = req.user?.organizationId;
    if (!organizationId) return res.status(403).json({ ok: false, error: 'Не найден активный контекст организации центра' });

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "referrals" WHERE "id"=${referralId} AND "centerId"=${centerId} FOR UPDATE`;
      const referral = await tx.referral.findFirst({
        where: { id: referralId, centerId },
        select: { id: true, status: true, operatorId: true, radiologistId: true },
      });
      if (!referral) return { kind: 'not_found' as const };
      if (!['SENT', 'ACCEPTED', 'SCHEDULED', 'PATIENT_ARRIVED', 'IN_PROGRESS'].includes(String(referral.status))) {
        return { kind: 'invalid_status' as const };
      }

      let operatorId = referral.operatorId;
      let radiologistId = referral.radiologistId;
      if (hasOperator) {
        if (!operatorUserId) {
          operatorId = null;
        } else {
          const member = await tx.diagnosticCenterMember.findFirst({
            where: { centerId, userId: operatorUserId, role: 'operator' },
            select: { userId: true },
          });
          const scopedRole = await tx.personRole.findFirst({
            where: {
              scopeType: 'organization',
              scopeId: organizationId,
              person: { userId: operatorUserId, organizationId },
              role: { key: { in: ['operator', 'diagnostic_operator'] } },
            },
            select: { id: true },
          });
          const branchAssignment = branchId ? await tx.person.findFirst({
            where: {
              organizationId,
              userId: operatorUserId,
              branchMemberships: {
                some: { branchId, active: true, branch: { is: { active: true, organizationId } } },
              },
            },
            select: { id: true },
          }) : true;
          if (!member || !scopedRole || !branchAssignment) return { kind: 'invalid_operator' as const };
          const operator = await tx.operator.upsert({
            where: { centerId_userId: { centerId, userId: operatorUserId } },
            update: { active: true },
            create: { centerId, userId: operatorUserId, specialty: 'Diagnostic imaging' },
          });
          operatorId = operator.id;
        }
      }
      if (hasRadiologist) {
        if (!radiologistUserId) {
          radiologistId = null;
        } else {
          const member = await tx.diagnosticCenterMember.findFirst({
            where: { centerId, userId: radiologistUserId, role: 'radiologist' },
            select: { userId: true },
          });
          const scopedRole = await tx.personRole.findFirst({
            where: {
              scopeType: 'organization',
              scopeId: organizationId,
              person: { userId: radiologistUserId, organizationId },
              role: { key: { in: ['radiologist', 'diagnostic_radiologist'] } },
            },
            select: { id: true },
          });
          const branchAssignment = branchId ? await tx.person.findFirst({
            where: {
              organizationId,
              userId: radiologistUserId,
              branchMemberships: {
                some: { branchId, active: true, branch: { is: { active: true, organizationId } } },
              },
            },
            select: { id: true },
          }) : true;
          if (!member || !scopedRole || !branchAssignment) return { kind: 'invalid_radiologist' as const };
          const radiologist = await tx.radiologist.upsert({
            where: { centerId_userId: { centerId, userId: radiologistUserId } },
            update: { active: true },
            create: { centerId, userId: radiologistUserId, specialty: 'Diagnostic imaging' },
          });
          radiologistId = radiologist.id;
        }
      }

      const updated = await tx.referral.update({
        where: { id: referralId },
        data: { operatorId, radiologistId },
        select: { id: true, operatorId: true, radiologistId: true },
      });
      await auditFromReq(req, {
        action: 'diagnostics.worklist.assignees.assign',
        entity: 'referral',
        entityId: referralId,
        details: { operatorAssigned: hasOperator, radiologistAssigned: hasRadiologist },
      }, tx);
      return { kind: 'updated' as const, data: updated };
    });

    if (result.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Исследование не найдено в очереди этого центра' });
    if (result.kind === 'invalid_status') return res.status(409).json({ ok: false, error: 'Назначить сотрудников можно после принятия направления и до его выдачи' });
    if (result.kind === 'invalid_operator') return res.status(400).json({ ok: false, error: 'Оператор должен быть активным сотрудником этого центра с ролью operator' });
    if (result.kind === 'invalid_radiologist') return res.status(400).json({ ok: false, error: 'Рентгенолог должен быть активным сотрудником этого центра с ролью radiologist' });
    return res.json({ ok: true, data: result.data } satisfies ApiResponse);
  } catch (error: any) {
    console.error('[diagnostics/worklist/assignees]', safeErrorKind(error));
    return res.status(400).json({ ok: false, error: error?.message || 'Не удалось назначить сотрудников' } satisfies ApiResponse);
  }
});

diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/modality', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.centerId);
    const referralId = String(req.params.referralId);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) return res.status(403).json({ ok: false, error: 'Нет доступа к рабочей очереди центра' });
    const centerAccess = await resolveCenterBookingAccess(req.user, centerId);
    if (!centerAccess) return res.status(403).json({ ok: false, error: 'Нет активного контекста диагностического центра' });
    const worklistManagerRoles = await activePartnerRoleKeys(req.user);
    const canManageWorklistEquipment = hasPartnerManagementSuffix(worklistManagerRoles, false)
      && hasCenterBookingWriteAccess(centerAccess);
    if (!canManageWorklistEquipment) return res.status(403).json({ ok: false, error: 'Недостаточно прав для назначения оборудования' });
    const scopedReferralIds = await resolveDiagnosticCenterReferralIds(centerId, centerAccess);
    if (scopedReferralIds && !scopedReferralIds.includes(referralId)) {
      return res.status(404).json({ ok: false, error: 'Исследование не найдено в активном филиале центра' });
    }
    const referral = await prisma.referral.findFirst({ where: { id: referralId, centerId }, select: { id: true } });
    if (!referral) return res.status(404).json({ ok: false, error: 'Исследование не найдено в очереди этого центра' });
    const modalityId = req.body?.modalityId ? String(req.body.modalityId) : null;
    if (modalityId) {
      const modality = await prisma.diagnosticModality.findFirst({ where: { id: modalityId, centerId, status: 'active' }, select: { id: true } });
      if (!modality) return res.status(400).json({ ok: false, error: 'Можно назначить только активное оборудование этого центра' });
    }
    await prisma.referral.update({ where: { id: referralId }, data: { modalityId } });
    await auditFromReq(req, { action: 'diagnostics.worklist.modality.assign', entity: 'referral', entityId: referralId });
    return res.json({ ok: true, data: { referralId, modalityId } } satisfies ApiResponse);
  } catch (error: any) {
    return res.status(400).json({ ok: false, error: error?.message || 'Не удалось назначить оборудование' } satisfies ApiResponse);
  }
});

diagnosticsRouter.get('/referrals', async (req: AuthRequest, res) => {
  try {
    const q = req.query as Record<string, string | undefined>;
    const scope = resolveReferralListScope(req.user, {
      clinicId: q.clinicId,
      centerId: q.centerId,
      labId: q.labId,
    });
    const scopeAccess = await authorizeReferralListScope(req.user, scope);
    if (scopeAccess.ok === false) return res.status(scopeAccess.status || 403).json({ ok: false, error: scopeAccess.error || 'Нет доступа' });
    if (scope.clinicId && !(await hasClinicScopedPermission(req.user, scope.clinicId, 'diagnostics.read'))) {
      return res.status(403).json({ ok: false, error: 'Операционные направления клиники доступны только сотрудникам с правом diagnostics.read.' } satisfies ApiResponse);
    }
    const referralReadPermission = partnerReferralReadPermission(scope);
    if (referralReadPermission && !(await hasPartnerScopedPermission(req.user, referralReadPermission))) {
      return res.status(403).json({
        ok: false,
        error: referralReadPermission === 'diagnostics.read'
          ? 'Операционные направления центра доступны только сотрудникам с правом diagnostics.read.'
          : 'Заказы лаборатории доступны только сотрудникам с правом lab.read.',
      } satisfies ApiResponse);
    }
    const branchIds = await referralListBranchIds(req.user, scope.clinicId);
    if (scope.clinicId && branchIds && branchIds.length === 0) return res.status(403).json({ ok: false, error: 'Нет доступа к филиалам клиники' });
    let centerReferralIds: string[] | undefined;
    if (scope.centerId && req.user?.role !== 'SUPERADMIN') {
      const centerAccess = await resolveCenterBookingAccess(req.user, scope.centerId);
      if (!centerAccess) return res.status(403).json({ ok: false, error: 'Нет активного контекста диагностического центра' });
      if (!centerAccess.permissions.includes('diagnostics.read')) {
        return res.status(403).json({ ok: false, error: 'Нет эффективного разрешения diagnostics.read для каталога направлений центра' });
      }
      centerReferralIds = await resolveDiagnosticCenterReferralIds(scope.centerId, centerAccess);
    }
    const canReadPatient = scope.clinicId
      ? await hasClinicScopedPermission(req.user, scope.clinicId, 'patients.read')
      : undefined;
    // listReferrals.search matches patientName and patientIin; do not expose
    // a count-based patient lookup oracle to a clinic role without patients.read.
    if (scope.clinicId && !canReadPatient && (q.search || q.patientId)) {
      return res.status(403).json({ ok: false, error: 'Поиск направлений по пациенту требует права patients.read.' } satisfies ApiResponse);
    }
    const data = await svc.listReferrals({
      clinicId: scope.clinicId,
      centerId: scope.centerId,
      labId: scope.labId,
      doctorId: q.doctorId,
      status: q.status,
      patientId: q.patientId,
      search: q.search,
      branchIds,
      ...(centerReferralIds !== undefined ? { referralIds: centerReferralIds } : {}),
      limit: q.limit ? Math.min(Number(q.limit) || 50, 100) : 50,
      offset: q.offset ? Math.max(Number(q.offset) || 0, 0) : 0,
    });
    const isPartnerScope = Boolean(scope.centerId || scope.labId);
    const isClinicScope = Boolean(scope.clinicId);
    const access = isPartnerScope
      ? {
          canReadClinical: await hasPartnerScopedPermission(req.user, 'medical.read'),
          canReadFinance: await hasPartnerScopedPermission(req.user, 'billing.read'),
          canReadFiles: await hasPartnerScopedPermission(req.user, 'files.read'),
        }
      : isClinicScope
        ? {
            canReadClinical: await canReadClinicDiagnosticFiles(req.user, { clinicId: scope.clinicId! }),
            canReadFinance: await hasClinicScopedPermission(req.user, scope.clinicId!, 'billing.read'),
            canReadFiles: await canReadClinicDiagnosticFiles(req.user, { clinicId: scope.clinicId! }),
            canReadPatient: canReadPatient === true,
          }
        : { canReadClinical: true, canReadFinance: true, canReadFiles: true };
    const visibleData = (isPartnerScope || isClinicScope)
      ? { ...data, items: data.items.map((item: any) => redactPartnerReferralForList(item, access)) }
      : data;
    return res.json({ ok: true, data: visibleData } satisfies ApiResponse);
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse);
  }
});
diagnosticsRouter.post('/referrals', async (req: AuthRequest, res) => {
  try {
    const body = req.body as any;
    const clinicId = String(body.clinicId || '').trim();
    const patientId = String(body.patientId || '').trim();
    if (!clinicId) return res.status(400).json({ ok: false, error: 'clinicId обязателен' });
    if (!(await assertClinicOrgAccess(req.user!, clinicId))) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к клинике' });
    }
    if (!(await ensureClinicSubscriptionWritableIfClinicActor(req, res, clinicId))) return;
    if (!patientId || !(await patientBelongsToClinic(patientId, clinicId))) {
      return res.status(403).json({ ok: false, error: 'Пациент не относится к выбранной клинике' });
    }

    // The patient's persisted branch is authoritative. A request branch may
    // confirm it, but must never move a referral into another clinic branch.
    const patientBranchId = await patientBranch(patientId, clinicId);
    const targetBranchId = resolveReferralBranchId({
      patientId,
      patientBranchId,
      requestedBranchId: body.branchId ? String(body.branchId) : null,
    });
    if (!targetBranchId) {
      return res.status(403).json({ ok: false, error: 'Филиал направления не совпадает с филиалом пациента' });
    }
    if (!(await referralBranchAllowed(req.user!, { clinicId, branchId: targetBranchId }))) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к филиалу направления' });
    }

    let doctorId = req.user!.id;
    if (body.doctorId && body.doctorId !== req.user!.id) {
      const candidateDoctorId = String(body.doctorId);
      const doctorAccess = await resolveClinicAccess(candidateDoctorId, clinicId);
      if (!doctorAccess || !['DOCTOR', 'OWNER', 'DIRECTOR'].includes(doctorAccess.role)) {
        return res.status(403).json({ ok: false, error: 'Указанный врач не имеет клинической роли в выбранной клинике' });
      }
      const doctorBranchAccess = await resolveClinicBranchAccess({
        userId: candidateDoctorId,
        clinicId,
        organizationId: req.user?.organizationId,
        role: doctorAccess.role,
        requestedBranchId: targetBranchId,
      });
      if (
        !doctorBranchAccess
        || !doctorBranchAccess.allowedBranchIds.includes(targetBranchId)
        || (doctorBranchAccess.branchId !== null && doctorBranchAccess.branchId !== targetBranchId)
      ) {
        return res.status(403).json({ ok: false, error: 'Указанный врач не имеет доступа к филиалу пациента' });
      }
      doctorId = candidateDoctorId;
    }

    if (body.centerId) {
      const center = await svc.getCenter(String(body.centerId));
      if (!center) return res.status(404).json({ ok: false, error: 'Диагностический центр не найден' });
    }
    if (body.labId) {
      // A private bilateral partner assignment is not a public-catalog lookup.
      // Confirm the legacy entity is active here; the validator below enforces
      // the canonical Organization, active connection, verified location,
      // published service mapping and bilateral branch/category scope.
      const lab = await prisma.laboratory.findFirst({
        where: { id: String(body.labId), active: true },
        select: { id: true },
      });
      if (!lab) return res.status(404).json({ ok: false, error: 'Лаборатория не найдена' });
    }

    let partnerAssignment: Awaited<ReturnType<typeof validatePartnerReferralAssignment>> | null = null;
    if (body.centerId || body.labId) {
      partnerAssignment = await validatePartnerReferralAssignment({
        clinicId,
        clinicBranchId: targetBranchId,
        centerId: body.centerId ? String(body.centerId) : null,
        labId: body.labId ? String(body.labId) : null,
        partnerConnectionId: body.partnerConnectionId ? String(body.partnerConnectionId) : null,
        partnerWorkLocationId: body.partnerWorkLocationId ? String(body.partnerWorkLocationId) : null,
        partnerServiceMappingId: body.partnerServiceMappingId ? String(body.partnerServiceMappingId) : null,
        category: String(body.category || ''),
        studyType: String(body.studyType || ''),
      });
      if (partnerAssignment.ok === false) {
        return res.status(partnerAssignment.status).json({
          ok: false,
          error: partnerAssignment.error,
          code: partnerAssignment.code,
        } satisfies ApiResponse);
      }
    } else if (body.partnerConnectionId || body.partnerWorkLocationId || body.partnerServiceMappingId) {
      return res.status(400).json({
        ok: false,
        error: 'Рабочая точка, услуга и партнёрская связь допустимы только вместе с назначением центра или лаборатории',
        code: 'PARTNER_ASSIGNMENT_TARGET_REQUIRED',
      } satisfies ApiResponse);
    }

    const data = { ...body, clinicId, patientId, branchId: targetBranchId, doctorId };
    delete data.partnerConnectionId;
    delete data.partnerWorkLocationId;
    delete data.partnerServiceMappingId;
    delete data.partnerAgreementId;
    delete data.partnerAgreementVersion;
    delete data.partnerPriceMinorSnapshot;
    if (partnerAssignment?.ok) {
      data.partnerConnectionId = partnerAssignment.partnerConnectionId;
      data.partnerWorkLocationId = partnerAssignment.partnerWorkLocationId;
      data.partnerServiceMappingId = partnerAssignment.partnerServiceMappingId;
      data.partnerAgreementId = partnerAssignment.partnerAgreementId;
      data.partnerAgreementVersion = partnerAssignment.partnerAgreementVersion;
      data.partnerPriceMinorSnapshot = partnerAssignment.partnerPriceMinorSnapshot;
    }
    delete data.id;
    delete data.status;
    delete data.cost;
    delete data.platformFee;
    delete data.paid;
    delete data.paidAt;
    delete data.settlementId;
    const referral = await svc.createReferral(data, req.user!.id);
    return res.status(201).json({ ok: true, data: referral } satisfies ApiResponse);
  } catch (e: any) {
    if (e instanceof IinValidationError) return res.status(400).json({ ok: false, error: e.message });
    return res.status(400).json({ ok: false, error: e.message } satisfies ApiResponse);
  }
});
diagnosticsRouter.get('/referrals/:id', requireReferralAccess(true), async (req: AuthRequest, res) => {
  try {
    const scope = await prisma.referral.findUnique({
      where: { id: String(req.params.id) },
      select: { clinicId: true, branchId: true, doctorId: true, centerId: true, labId: true },
    });
    if (!scope) return res.status(404).json({ ok: false, error: 'Referral not found' });
    if (!(await canReadReferralMedicalDetail(req.user, scope))) {
      return res.status(403).json({ ok: false, error: 'Клиническая карточка доступна только сотрудникам с правом medical.read.' });
    }
    const data = await svc.getReferral(req.params.id);
    if (!data) return res.status(404).json({ ok: false, error: 'Referral not found' });
    const isPartnerScope = Boolean(scope.centerId || scope.labId);
    const access = isPartnerScope
      ? {
          canReadClinical: true,
          canReadFinance: await hasPartnerScopedPermission(req.user, 'billing.read'),
          canReadFiles: await hasPartnerScopedPermission(req.user, 'files.read'),
        }
      : { canReadClinical: true, canReadFinance: true, canReadFiles: true };
    return res.json({
      ok: true,
      data: redactPartnerReferralForList(data, access),
    } satisfies ApiResponse);
  } catch (error: any) {
    console.error('[diagnostics/referrals:detail]', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить направление' } satisfies ApiResponse);
  }
});
diagnosticsRouter.patch('/referrals/:id', requireReferralAccess(), async (req: AuthRequest, res) => { try { const allowed = ['patientName', 'patientIin', 'patientBirth', 'patientGender', 'patientPhone', 'patientEmail', 'pregnancy', 'allergies', 'specialNotes', 'category', 'studyType', 'anatomicalSites', 'complaints', 'preliminaryDx', 'studyGoal', 'commentForDoctor', 'commentForLab', 'priority', 'scheduledDate', 'scheduledTime']; const data: Record<string, unknown> = {}; for (const key of allowed) if (key in req.body) data[key] = req.body[key]; if (data.centerId) { const center = await svc.getCenter(String(data.centerId)); if (!center) return res.status(404).json({ ok: false, error: 'Диагностический центр не найден' }); } if (data.labId) { const lab = await svc.getLaboratory(String(data.labId)); if (!lab) return res.status(404).json({ ok: false, error: 'Лаборатория не найдена' }); } return res.json({ ok: true, data: await svc.updateReferral(req.params.id, data, req.user!.id) } satisfies ApiResponse); } catch (e: any) { return res.status(400).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.post('/referrals/:id/status', requireReferralAccess(true), async (req: AuthRequest, res) => {
  try {
    const status = String(req.body?.status || '').trim().toUpperCase();
    const allowed = ['DRAFT', 'SENT', 'ACCEPTED', 'SCHEDULED', 'PATIENT_ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'REVIEWED', 'DELIVERED', 'CLOSED', 'CANCELLED'];
    if (!allowed.includes(status)) return res.status(400).json({ ok: false, error: 'Недопустимый статус направления' });

    const referral = await prisma.referral.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, centerId: true, status: true, radiologistId: true, result: { select: { signedAt: true } } },
    });
    if (!referral) return res.status(404).json({ ok: false, error: 'Направление не найдено' });

    const isCenterActor = Boolean(referral.centerId)
      && req.user?.role !== 'SUPERADMIN'
      && sameOrgContext(req.user, 'DiagnosticCenter', String(referral.centerId));
    let options: { expectedStatus?: any; scheduledDate?: Date; scheduledTime?: string; useCenterCatalogPrice?: boolean } | undefined;
    if (referral.centerId && req.user?.role !== 'SUPERADMIN' && !isCenterActor) {
      const cancelReason = String(req.body?.reason || '').trim();
      const mayCancelBeforeAcquisition = status === 'CANCELLED'
        && ['SENT', 'ACCEPTED', 'SCHEDULED'].includes(String(referral.status))
        && cancelReason.length >= 5;
      if (!mayCancelBeforeAcquisition) {
        return res.status(409).json({
          ok: false,
          error: 'Направление передано диагностическому центру. Его операционные этапы меняет центр; клиника может запросить отмену до начала исследования.',
          code: 'DIAGNOSTIC_CENTER_OWNS_WORKFLOW',
        } satisfies ApiResponse);
      }
      options = { expectedStatus: referral.status };
    }
    if (isCenterActor) {
      if (!(await hasPartnerScopedPermission(req.user, 'diagnostics.write'))) {
        return res.status(403).json({ ok: false, error: 'Изменение этапов исследования требует diagnostics.write' } satisfies ApiResponse);
      }
      const roleKeys = await activePartnerRoleKeys(req.user);
      let isAssignedRadiologist = false;
      if (status === 'DELIVERED' && referral.radiologistId && roleKeys.some((key) => ['radiologist', 'diagnostic_radiologist'].includes(String(key).toLowerCase()))) {
        const assigned = await prisma.radiologist.findFirst({
          where: { id: referral.radiologistId, centerId: referral.centerId!, userId: req.user!.id, active: true },
          select: { id: true },
        });
        isAssignedRadiologist = Boolean(assigned);
      }
      const decision = authorizeDiagnosticCenterStatusTransition({
        currentStatus: String(referral.status),
        nextStatus: status,
        roleKeys,
        resultSignedAt: referral.result?.signedAt,
        isAssignedRadiologist,
      });
      if (decision.allowed === false) {
        return res.status(decision.status).json({ ok: false, error: decision.reason, code: decision.code } satisfies ApiResponse);
      }
      options = { expectedStatus: referral.status, useCenterCatalogPrice: true };
      if (status === 'SCHEDULED') {
        const dateValue = String(req.body?.scheduledDate || '').trim();
        const timeValue = String(req.body?.scheduledTime || '').trim();
        const validDate = /^\d{4}-\d{2}-\d{2}$/.test(dateValue) && !Number.isNaN(new Date(dateValue + 'T00:00:00.000Z').getTime());
        const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeValue);
        if (!validDate || !validTime) {
          return res.status(400).json({ ok: false, error: 'Для записи укажите корректную дату и время исследования.', code: 'DIAGNOSTIC_SCHEDULE_REQUIRED' } satisfies ApiResponse);
        }
        options.scheduledDate = new Date(dateValue + 'T00:00:00.000Z');
        options.scheduledTime = timeValue;
      }
    }

    const cost = req.body?.cost === undefined ? undefined : Number(req.body.cost);
    if (cost !== undefined && (!Number.isFinite(cost) || cost <= 0)) {
      return res.status(400).json({ ok: false, error: 'Стоимость исследования должна быть положительным числом.' } satisfies ApiResponse);
    }
    const data = await svc.changeReferralStatus(
      req.params.id,
      status as any,
      req.user!.id,
      req.body?.reason,
      cost,
      options,
    );
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error: any) {
    const errorCode = String(error?.code || '');
    const conflict = errorCode === 'REFERRAL_STATUS_CONFLICT' || errorCode === 'PARTNER_AGREED_PRICE_MISMATCH';
    const publicError = errorCode === 'PARTNER_AGREED_PRICE_MISMATCH'
      ? 'Цена направления зафиксирована партнёрским соглашением. Для изменения цены сначала согласуйте новую версию договора.'
      : conflict
        ? 'Статус направления уже изменился. Обновите очередь и повторите действие.'
        : error.message;
    return res.status(conflict ? 409 : 400).json({
      ok: false,
      error: publicError,
      ...(conflict ? { code: errorCode } : {}),
    } satisfies ApiResponse);
  }
});

// Cashier collection is a money-state transition, not a referral status.
// Keep it separate from /status so COMPLETED and PAID cannot be conflated.
diagnosticsRouter.post('/referrals/:id/mark-paid', requireReferralAccess(true), async (req: AuthRequest, res: any) => {
  try {
    const referralScope = await prisma.referral.findUnique({
      where: { id: String(req.params.id) },
      select: { clinicId: true, centerId: true, labId: true, cost: true, partnerPriceMinorSnapshot: true },
    });
    if (!referralScope) return res.status(404).json({ ok: false, error: 'Направление не найдено' });

    const clinicId = String(referralScope.clinicId || '');
    const isSuperadmin = req.user?.role === 'SUPERADMIN';
    const isCenterContext = Boolean(referralScope.centerId)
      && sameOrgContext(req.user, 'DiagnosticCenter', String(referralScope.centerId));
    const isLabContext = Boolean(referralScope.labId)
      && sameOrgContext(req.user, 'Laboratory', String(referralScope.labId));
    const isClinicOnlyReferral = !referralScope.centerId && !referralScope.labId;
    const isClinicContext = isClinicOnlyReferral && !isCenterContext && !isLabContext && Boolean(clinicId)
      && isActiveClinicContext(req.user, clinicId)
      && await hasClinicScopedPermission(req.user, clinicId, 'diagnostics.read');

    if (!isSuperadmin) {
      if (isCenterContext) {
        const centerAccess = await resolveCenterBookingAccess(req.user, String(referralScope.centerId));
        if (!centerAccess
          || !(centerAccess.permissions.includes('diagnostics.read') || centerAccess.permissions.includes('*'))
          || !(centerAccess.permissions.includes('billing.manage') || centerAccess.permissions.includes('*'))) {
          return res.status(403).json({ ok: false, error: 'Для приёма оплаты нужны права diagnostics.read и billing.manage' });
        }
      } else if (isLabContext) {
        if (!(await canManagePartnerBilling(req.user))) {
          return res.status(403).json({ ok: false, error: 'Для приёма оплаты в лаборатории нужно billing.manage' });
        }
      } else if (isClinicContext) {
        if (!(await hasClinicScopedPermission(req.user, clinicId, 'billing.manage'))) {
          return res.status(403).json({ ok: false, error: 'Для приёма оплаты в клинике нужно billing.manage' });
        }
      } else {
        return res.status(403).json({ ok: false, error: 'Нет прав в активном контексте для приёма оплаты' });
      }
    }
    const paymentMethod = req.body?.paymentMethod === undefined
      ? 'cash'
      : parsePartnerCashPaymentMethod(req.body.paymentMethod);
    if (!paymentMethod) return res.status(400).json({ ok: false, error: 'Допустимые способы оплаты: наличные, карта или другое' });
    let cost: string | undefined;
    const shouldPersistCost = req.body?.cost !== undefined || referralScope.partnerPriceMinorSnapshot != null;
    if (shouldPersistCost) {
      const resolvedCost = resolvePartnerReferralPaymentCost({
        requestedCost: req.body?.cost,
        existingCost: referralScope.cost,
        priceMinorSnapshot: referralScope.partnerPriceMinorSnapshot,
        allowZero: true,
      });
      if (resolvedCost.ok === false) {
        return res.status(resolvedCost.code === 'PARTNER_AGREED_PRICE_MISMATCH' ? 409 : 400)
          .json({ ok: false, error: resolvedCost.error, code: resolvedCost.code });
      }
      cost = resolvedCost.costTenge;
    }
    const payment = await prisma.$transaction(async (tx) => {
      const claimed = await tx.referral.updateMany({
        where: {
          id: req.params.id,
          clinicId: referralScope.clinicId,
          paid: false,
          ...(referralScope.centerId ? { centerId: referralScope.centerId } : {}),
          ...(referralScope.labId ? { labId: referralScope.labId } : {}),
        },
        data: { paid: true, paidAt: new Date(), ...(cost !== undefined ? { cost } : {}) },
      });
      if (claimed.count !== 1) return { kind: 'already_paid' as const };
      let cashPayment: { id: string } | null = null;
      const partnerOwner = isCenterContext && referralScope.centerId
        ? { ownerType: 'CENTER' as const, ownerId: referralScope.centerId }
        : isLabContext && referralScope.labId ? { ownerType: 'LAB' as const, ownerId: referralScope.labId } : null;
      if (partnerOwner) {
        const amountMinor = parseTengeToMinor(cost ?? String(referralScope.cost ?? '0'));
        if (amountMinor > 0n) {
          const booking = await tx.diagnosticBooking.findFirst({
            where: { referralId: req.params.id, ...(partnerOwner.ownerType === 'CENTER' ? { centerId: partnerOwner.ownerId } : { labId: partnerOwner.ownerId }) },
            select: { branchId: true },
          });
          cashPayment = await recordPartnerCashPayment(tx, {
            ...partnerOwner, referralId: String(req.params.id), amountMinor,
            method: paymentMethod, actorUserId: req.user!.id, branchId: booking?.branchId ?? null,
          });
        }
      }
      await auditFromReq(req, {
        action: 'diagnostics.referral.mark_paid',
        entity: 'referral',
        entityId: req.params.id,
        details: { clinicId: referralScope.clinicId, centerId: referralScope.centerId, laboratoryId: referralScope.labId, cost: cost ?? null, paymentMethod, paymentId: cashPayment?.id ?? null },
      }, tx);
      return { kind: 'paid' as const, data: await tx.referral.findUnique({ where: { id: req.params.id } }) };
    });
    if (payment.kind === 'already_paid') return res.status(409).json({ ok: false, error: 'Направление уже оплачено' });
    const data = payment.data;
    if (!data || isSuperadmin) return res.json({ ok: true, data } satisfies ApiResponse);

    const access = isCenterContext || isLabContext
      ? {
          canReadClinical: false,
          canReadFinance: await hasPartnerScopedPermission(req.user, 'billing.read'),
          canReadFiles: await hasPartnerScopedPermission(req.user, 'files.read'),
          canReadPatient: await hasPartnerScopedPermission(req.user, 'patients.read'),
        }
      : {
          // A clinic cashier can record the payment without inheriting clinical
          // or patient-data access from billing.manage.
          canReadClinical: await hasClinicScopedPermission(req.user, clinicId, 'medical.read'),
          canReadFinance: await hasClinicScopedPermission(req.user, clinicId, 'billing.read'),
          canReadFiles: await hasClinicScopedPermission(req.user, clinicId, 'files.read'),
          canReadPatient: await hasClinicScopedPermission(req.user, clinicId, 'patients.read'),
        };
    return res.json({ ok: true, data: redactPartnerReferralForList(data, access) } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] referral payment marking failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось записать оплату по направлению' } satisfies ApiResponse);
  }
});
diagnosticsRouter.post('/centers/:id/cashier/collect', async (req: AuthRequest, res: any) => {
  try {
    if (!sameOrgContext(req.user, 'DiagnosticCenter', req.params.id)) return res.status(403).json({ ok: false, error: 'Нет доступа к центру' });
    const centerId = String(req.params.id);
    const centerAccess = await resolveCenterBookingAccess(req.user, centerId);
    if (!centerAccess) return res.status(403).json({ ok: false, error: 'Нет активного контекста диагностического центра' });
    const referralId = String(req.body?.referralId || '');
    const paymentMethod = req.body?.paymentMethod === undefined ? 'cash' : parsePartnerCashPaymentMethod(req.body.paymentMethod);
    if (!paymentMethod) return res.status(400).json({ ok: false, error: 'Допустимые способы оплаты: наличные, карта или другое' });
    if (!referralId) return res.status(400).json({ ok: false, error: 'Укажите направление для оплаты.' });
    if (centerAccess.scope !== 'organization') {
      const scopedReferralIds = await resolveDiagnosticCenterReferralIds(centerId, centerAccess);
      if (scopedReferralIds && !scopedReferralIds.includes(referralId)) {
        return res.status(404).json({ ok: false, error: 'Направление не найдено в активном филиале центра' });
      }
    }
    const referral = await prisma.referral.findUnique({
      where: { id: referralId },
      select: { id: true, centerId: true, labId: true, cost: true, partnerPriceMinorSnapshot: true },
    });
    if (!referral || referral.centerId !== req.params.id) return res.status(404).json({ ok: false, error: 'Направление центра не найдено' });
    if (req.body?.cost === undefined && referral.partnerPriceMinorSnapshot == null) return res.status(400).json({ ok: false, error: 'Укажите сумму оплаты.' });
    const resolvedPrice = resolvePartnerReferralPaymentCost({
      requestedCost: req.body?.cost,
      existingCost: referral.cost,
      priceMinorSnapshot: referral.partnerPriceMinorSnapshot,
      allowZero: false,
    });
    if (resolvedPrice.ok === false) return res.status(resolvedPrice.code === 'PARTNER_AGREED_PRICE_MISMATCH' ? 409 : 400)
      .json({ ok: false, error: resolvedPrice.error, code: resolvedPrice.code });
    const cost = resolvedPrice.costTenge;
    if (!hasCenterBookingClinicalReadAccess(centerAccess)
      || !hasCenterBookingFinanceManageAccess(centerAccess)) {
      return res.status(403).json({ ok: false, error: 'Для приёма оплаты нужны права diagnostics.read и billing.manage' });
    }
    const payment = await prisma.$transaction(async (tx) => {
      const claimed = await tx.referral.updateMany({
        where: { id: referralId, centerId, paid: false },
        data: { cost, paid: true, paidAt: new Date() },
      });
      if (claimed.count !== 1) return { kind: 'already_paid' as const };
      const booking = await tx.diagnosticBooking.findFirst({ where: { referralId, centerId }, select: { branchId: true } });
      const cashPayment = await recordPartnerCashPayment(tx, {
        ownerType: 'CENTER', ownerId: centerId, referralId,
        amountMinor: parseTengeToMinor(cost), method: paymentMethod,
        actorUserId: req.user!.id, branchId: booking?.branchId ?? null,
      });
      await auditFromReq(req, {
        action: 'diagnostics.center.cashier.collect',
        entity: 'referral',
        entityId: referralId,
        details: { centerId, cost, paymentMethod, paymentId: cashPayment.id, branchId: booking?.branchId ?? null },
      }, tx);
      return { kind: 'paid' as const, referral: await tx.referral.findFirst({ where: { id: referralId, centerId } }) };
    });
    if (payment.kind === 'already_paid') return res.status(409).json({ ok: false, error: 'Направление уже оплачено' });
    const updatedReferral = payment.referral;
    return res.json({
      ok: true,
      data: updatedReferral ? redactPartnerReferralForList(updatedReferral, {
        canReadClinical: false,
        canReadFinance: await hasPartnerScopedPermission(req.user, 'billing.read'),
        canReadFiles: await hasPartnerScopedPermission(req.user, 'files.read'),
          canReadPatient: await hasPartnerScopedPermission(req.user, 'patients.read'),
      }) : null,
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] center cashier payment failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось записать оплату в кассе центра' } satisfies ApiResponse);
  }
});
diagnosticsRouter.post('/laboratories/:id/cashier/collect', async (req: AuthRequest, res: any) => {
  try {
    if (!sameOrgContext(req.user, 'Laboratory', req.params.id)) return res.status(403).json({ ok: false, error: 'Нет доступа к лаборатории' });
    if (!(await canManagePartnerBilling(req.user))) return res.status(403).json({ ok: false, error: 'Недостаточно прав для приёма оплаты' });
    const referralId = String(req.body?.referralId || '');
    const paymentMethod = req.body?.paymentMethod === undefined ? 'cash' : parsePartnerCashPaymentMethod(req.body.paymentMethod);
    if (!paymentMethod) return res.status(400).json({ ok: false, error: 'Допустимые способы оплаты: наличные, карта или другое' });
    if (!referralId) return res.status(400).json({ ok: false, error: 'Укажите направление для оплаты.' });
    const scopedReferralIds = await resolveLaboratoryCashierReferralIds(String(req.params.id), req.user);
    if (scopedReferralIds && !scopedReferralIds.includes(referralId)) {
      return res.status(404).json({ ok: false, error: 'Направление не найдено в активном филиале лаборатории' });
    }
    const existingReferral = await prisma.referral.findUnique({
      where: { id: referralId },
      select: { id: true, labId: true, cost: true, partnerPriceMinorSnapshot: true },
    });
    if (!existingReferral || existingReferral.labId !== req.params.id) return res.status(404).json({ ok: false, error: 'Направление лаборатории не найдено' });
    if (req.body?.cost === undefined && existingReferral.partnerPriceMinorSnapshot == null) return res.status(400).json({ ok: false, error: 'Укажите сумму оплаты.' });
    const resolvedPrice = resolvePartnerReferralPaymentCost({
      requestedCost: req.body?.cost,
      existingCost: existingReferral.cost,
      priceMinorSnapshot: existingReferral.partnerPriceMinorSnapshot,
      allowZero: false,
    });
    if (resolvedPrice.ok === false) return res.status(resolvedPrice.code === 'PARTNER_AGREED_PRICE_MISMATCH' ? 409 : 400)
      .json({ ok: false, error: resolvedPrice.error, code: resolvedPrice.code });
    const cost = resolvedPrice.costTenge;
    const payment = await prisma.$transaction(async (tx) => {
      const claimed = await tx.referral.updateMany({
        where: { id: referralId, labId: req.params.id, paid: false },
        data: { cost, paid: true, paidAt: new Date() },
      });
      if (claimed.count !== 1) return { kind: 'already_paid' as const };
      const booking = await tx.diagnosticBooking.findFirst({ where: { referralId, labId: String(req.params.id) }, select: { branchId: true } });
      const cashPayment = await recordPartnerCashPayment(tx, {
        ownerType: 'LAB', ownerId: String(req.params.id), referralId,
        amountMinor: parseTengeToMinor(cost), method: paymentMethod,
        actorUserId: req.user!.id, branchId: booking?.branchId ?? null,
      });
      await auditFromReq(req, {
        action: 'diagnostics.laboratory.cashier.collect',
        entity: 'referral',
        entityId: referralId,
        details: { laboratoryId: req.params.id, cost, paymentMethod, paymentId: cashPayment.id, branchId: booking?.branchId ?? null },
      }, tx);
      return { kind: 'paid' as const, referral: await tx.referral.findFirst({ where: { id: referralId, labId: req.params.id } }) };
    });
    if (payment.kind === 'already_paid') return res.status(409).json({ ok: false, error: 'Направление уже оплачено' });
    const referral = payment.referral;
    const data = referral ? redactPartnerReferralForList(referral, {
      canReadClinical: false,
      canReadFinance: await hasPartnerScopedPermission(req.user, 'billing.read'),
      canReadFiles: await hasPartnerScopedPermission(req.user, 'files.read'),
          canReadPatient: await hasPartnerScopedPermission(req.user, 'patients.read'),
    }) : null;
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] laboratory cashier payment failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось записать оплату в кассе лаборатории' } satisfies ApiResponse);
  }
});
function parsePartnerCashRegisterRange(req: AuthRequest): { from: Date; to: Date } | null {
  const to = typeof req.query.to === 'string' ? new Date(req.query.to) : new Date();
  const from = typeof req.query.from === 'string' ? new Date(req.query.from) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) return null;
  if (to.getTime() - from.getTime() > 93 * 24 * 60 * 60 * 1000) return null;
  return { from, to };
}

diagnosticsRouter.get('/centers/:id/cashier/bookings', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к центру' } satisfies ApiResponse);
    }
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access || access.scope === 'assigned' || !hasCenterBookingFinanceReadAccess(access)) {
      return res.status(403).json({ ok: false, error: 'Очередь самостоятельных записей требует права billing.read' } satisfies ApiResponse);
    }

    const bookings = await prisma.diagnosticBooking.findMany({
      where: {
        centerId,
        source: { in: ['WALK_IN', 'PUBLIC_ONLINE'] },
        status: { in: ['confirmed', 'in_progress', 'completed'] },
        ...(access.scope === 'branch' ? { branchId: access.branchId } : {}),
      },
      select: {
        id: true, patientName: true, date: true, time: true, status: true,
        priceMinorSnapshot: true, branchId: true, source: true,
      },
      orderBy: [{ date: 'desc' }, { time: 'desc' }],
      take: 500,
    });
    if (!bookings.length) return res.json({ ok: true, data: [] } satisfies ApiResponse);

    const paymentRows = await prisma.payment.findMany({
      where: {
        domain: 'diagnostics',
        sellerType: 'DIAGNOSTIC_CENTER',
        sellerId: centerId,
        refType: 'diagnostic_booking',
        status: { in: ['created', 'pending', 'paid'] },
        refId: { in: bookings.map((booking) => booking.id) },
      },
      select: { refId: true, status: true },
    });
    const activeBookingIds = new Set(paymentRows.map((payment) => payment.refId).filter((id): id is string => Boolean(id)));
    const canReadPatient = hasCenterBookingClinicalReadAccess(access);
    const rows = bookings
      .filter((booking) => !activeBookingIds.has(booking.id))
      .map((booking) => ({
        id: booking.id,
        patientName: canReadPatient ? booking.patientName : 'Пациент',
        date: booking.date,
        time: booking.time,
        status: booking.status,
        source: booking.source,
        priceMinorSnapshot: booking.priceMinorSnapshot?.toString() ?? null,
        branchId: booking.branchId,
      }));
    return res.json({ ok: true, data: rows } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] center direct booking cashier queue failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить очередь самостоятельных записей' } satisfies ApiResponse);
  }
});

diagnosticsRouter.post('/centers/:id/cashier/bookings/collect', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к центру' } satisfies ApiResponse);
    }
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access || access.scope === 'assigned'
      || !hasCenterBookingClinicalReadAccess(access)
      || !hasCenterBookingFinanceManageAccess(access)) {
      return res.status(403).json({ ok: false, error: 'Приём оплаты требует прав diagnostics.read и billing.manage' } satisfies ApiResponse);
    }
    const bookingId = String(req.body?.bookingId || '').trim();
    const paymentMethod = req.body?.paymentMethod === undefined ? 'cash' : parsePartnerCashPaymentMethod(req.body.paymentMethod);
    if (!bookingId) return res.status(400).json({ ok: false, error: 'Укажите самостоятельную запись' } satisfies ApiResponse);
    if (!paymentMethod) return res.status(400).json({ ok: false, error: 'Допустимые способы оплаты: наличные, карта или другое' });

    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "diagnostic_bookings" WHERE "id"=${bookingId} AND "centerId"=${centerId} FOR UPDATE`;
      const booking = await tx.diagnosticBooking.findFirst({
        where: {
          id: bookingId,
          centerId,
          source: { in: ['WALK_IN', 'PUBLIC_ONLINE'] },
          status: { in: ['confirmed', 'in_progress', 'completed'] },
          ...(access.scope === 'branch' ? { branchId: access.branchId } : {}),
        },
        select: { id: true, branchId: true, source: true, priceMinorSnapshot: true },
      });
      if (!booking) return { kind: 'not_found' as const };
      if (booking.priceMinorSnapshot === null || booking.priceMinorSnapshot <= 0n) return { kind: 'invalid_amount' as const };

      const existing = await tx.payment.findFirst({
        where: {
          domain: 'diagnostics',
          sellerType: 'DIAGNOSTIC_CENTER',
          sellerId: centerId,
          refType: 'diagnostic_booking',
          refId: booking.id,
          status: { in: ['created', 'pending', 'paid'] },
        },
        select: { id: true, status: true },
      });
      if (existing) return { kind: 'payment_exists' as const, status: existing.status };

      const payment = await tx.payment.create({
        data: {
          provider: paymentMethod,
          amount: booking.priceMinorSnapshot,
          currency: 'KZT',
          status: 'paid',
          refType: 'diagnostic_booking',
          refId: booking.id,
          domain: 'diagnostics',
          sellerType: 'DIAGNOSTIC_CENTER',
          sellerId: centerId,
          meta: {
            source: 'diagnostic_center_cashier',
            centerId,
            branchId: booking.branchId,
            actorUserId: req.user!.id,
          },
        },
      });
      await auditFromReq(req, {
        action: 'DIAGNOSTICS_DIRECT_BOOKING_CASH_COLLECTED',
        entity: 'diagnostic_booking',
        entityId: booking.id,
        details: {
          centerId,
          branchId: booking.branchId,
          amountMinor: booking.priceMinorSnapshot.toString(),
          paymentMethod,
          paymentId: payment.id,
        },
      }, tx);
      return { kind: 'paid' as const, payment };
    });

    if (outcome.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Самостоятельная запись не найдена в активном филиале' } satisfies ApiResponse);
    if (outcome.kind === 'invalid_amount') return res.status(409).json({ ok: false, error: 'У записи отсутствует закреплённая положительная цена' } satisfies ApiResponse);
    if (outcome.kind === 'payment_exists') return res.status(409).json({ ok: false, error: outcome.status === 'pending' ? 'Для записи уже создан QR-платёж. Дождитесь его результата.' : 'Запись уже оплачена' } satisfies ApiResponse);
    return res.json({
      ok: true,
      data: {
        id: outcome.payment.id,
        amountMinor: outcome.payment.amount.toString(),
        paymentMethod: outcome.payment.provider,
        createdAt: outcome.payment.createdAt,
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] center direct booking cashier collection failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось принять оплату за самостоятельную запись' } satisfies ApiResponse);
  }
});

diagnosticsRouter.get('/centers/:id/cashier/register', async (req: AuthRequest, res) => {
  try {
    const centerId = String(req.params.id);
    if (!sameOrgContext(req.user, 'DiagnosticCenter', centerId)) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к центру' } satisfies ApiResponse);
    }
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access || !(access.permissions.includes('billing.read') || access.permissions.includes('*'))) {
      return res.status(403).json({ ok: false, error: 'Кассовый журнал требует права billing.read в активном контексте центра' } satisfies ApiResponse);
    }
    const period = parsePartnerCashRegisterRange(req);
    if (!period) return res.status(400).json({ ok: false, error: 'Укажите корректный период не более 93 дней' } satisfies ApiResponse);
    const allowedReferralIds = await resolveDiagnosticCenterReferralIds(centerId, access);
    const allowedBookingIds = access.scope === 'assigned' ? [] : undefined;
    const bookingBranchId = access.scope === 'branch' ? access.branchId : undefined;
    const data = await getPartnerCashRegister({
      ownerType: 'CENTER', ownerId: centerId, ...period, allowedReferralIds, allowedBookingIds, bookingBranchId,
    });
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] center cash register read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить кассовый журнал центра' } satisfies ApiResponse);
  }
});

diagnosticsRouter.get('/laboratories/:id/cashier/register', async (req: AuthRequest, res) => {
  try {
    const laboratoryId = String(req.params.id);
    if (!sameOrgContext(req.user, 'Laboratory', laboratoryId)
      || !(await hasPartnerScopedPermission(req.user, 'billing.read'))) {
      return res.status(403).json({ ok: false, error: 'Кассовый журнал требует права billing.read в активном контексте лаборатории' } satisfies ApiResponse);
    }
    const period = parsePartnerCashRegisterRange(req);
    if (!period) return res.status(400).json({ ok: false, error: 'Укажите корректный период не более 93 дней' } satisfies ApiResponse);
    const allowedReferralIds = await resolveLaboratoryCashierReferralIds(laboratoryId, req.user);
    const data = await getPartnerCashRegister({ ownerType: 'LAB', ownerId: laboratoryId, ...period, allowedReferralIds });
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[diagnostics] laboratory cash register read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить кассовый журнал лаборатории' } satisfies ApiResponse);
  }
});

diagnosticsRouter.delete('/referrals/:id', requireReferralAccess(), async (req: AuthRequest, res) => { try { await svc.deleteReferral(req.params.id, req.user!.id); return res.json({ ok: true }); } catch (e: any) { return res.status(400).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.get('/referrals/:id/files/:fileId/download-url', requireReferralAccess(true), async (req: AuthRequest, res) => {
  try {
    const referralId = String(req.params.id);
    const fileId = String(req.params.fileId);
    const referral = await prisma.referral.findUnique({
      where: { id: referralId },
      select: { clinicId: true, branchId: true, doctorId: true, centerId: true, labId: true },
    });
    if (!referral) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canReadReferralClinicalFiles(req.user, referral))) {
      return res.status(403).json({ ok: false, error: 'Доступ к медицинским вложениям запрещён для этой роли.' });
    }
    const data = await svc.getReferralFileDownloadUrl(referralId, fileId, req.user!.id);
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error: any) {
    const code = String(error?.code || '');
    const status = code === 'DIAGNOSTIC_STORAGE_UNAVAILABLE' ? 503
      : code === 'DIAGNOSTIC_FILE_NOT_FOUND' ? 404
      : code === 'DIAGNOSTIC_FILE_LEGACY_UNAVAILABLE' ? 410
      : code === 'DIAGNOSTIC_FILE_SCOPE_INVALID' ? 403
      : 400;
    return res.status(status).json({
      ok: false,
      error: error?.message || 'Не удалось подготовить безопасную ссылку на файл',
      ...(code ? { code } : {}),
    } satisfies ApiResponse);
  }
});

diagnosticsRouter.post('/referrals/:id/files/upload', requireReferralAccess(true), limitConcurrentDiagnosticUploads, parseDiagnosticAttachment, async (req: AuthRequest, res) => {
  try {
    const referralId = String(req.params.id);
    const referral = await prisma.referral.findUnique({
      where: { id: referralId },
      select: { clinicId: true, branchId: true, doctorId: true, centerId: true, labId: true },
    });
    if (!referral) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canWriteReferralClinicalFiles(req.user, referral))) {
      return res.status(403).json({ ok: false, error: 'Загружать медицинские вложения могут только сотрудники с правом files.write или medical.write.' });
    }
    const file = (req as AuthRequest & { file?: Express.Multer.File }).file;
    if (!file) return res.status(400).json({ ok: false, error: 'Выберите файл для загрузки.' });
    if (!isAcceptedFilePayload(file)) {
      return res.status(400).json({ ok: false, error: 'Содержимое файла не соответствует расширению или MIME-типу.' });
    }
    const extension = path.extname(file.originalname).toLowerCase();
    const isDicom = ['.dcm', '.dicom'].includes(extension) || String(file.mimetype).toLowerCase().includes('dicom');
    let dicomMetadata;
    if (isDicom) {
      try {
        dicomMetadata = parseDicomPart10Metadata(file.buffer);
      } catch (error: any) {
        const code = String(error?.code || 'DICOM_METADATA_INVALID');
        const unsupported = code === 'DICOM_TRANSFER_SYNTAX_UNSUPPORTED';
        return res.status(unsupported ? 415 : 400).json({
          ok: false,
          error: error?.message || 'Не удалось прочитать метаданные DICOM.',
          code,
        } satisfies ApiResponse);
      }
    }
    const data = await svc.uploadReferralFile({
      referralId,
      fileName: file.originalname,
      buffer: file.buffer,
      fileType: file.mimetype,
      fileSize: file.size,
      uploadedBy: req.user!.id,
      ...(dicomMetadata ? { dicomMetadata } : {}),
    });
    return res.status(201).json({
      ok: true,
      data: {
        id: data.id,
        referralId: data.referralId,
        fileName: data.fileName,
        fileType: data.fileType,
        fileSize: data.fileSize,
        createdAt: data.createdAt,
        downloadAvailable: true,
        unavailable: false,
        ...(data.dicomIndex ? { dicom: data.dicomIndex } : {}),
      },
    } satisfies ApiResponse);
  } catch (error: any) {
    const code = String(error?.code || '');
    const unavailable = code === 'DIAGNOSTIC_STORAGE_UNAVAILABLE';
    const conflict = ['DICOM_STUDY_LINK_CONFLICT', 'DICOM_MODALITY_LINK_CONFLICT', 'DICOM_INSTANCE_ALREADY_EXISTS'].includes(code);
    console.error('[diagnostics/referral-files:upload]', safeErrorKind(error));
    return res.status(unavailable ? 503 : conflict ? 409 : 400).json({
      ok: false,
      error: error?.message || 'Не удалось сохранить файл исследования',
      ...(code ? { code } : {}),
    } satisfies ApiResponse);
  }
});

// Backward-compatible JSON endpoint for older clients. It now validates the
// payload and writes to S3; it never stores multi-megabyte data URLs in Postgres.
diagnosticsRouter.post('/referrals/:id/files', requireReferralAccess(true), async (req: AuthRequest, res) => {
  try {
    const referralId = String(req.params.id);
    const referral = await prisma.referral.findUnique({
      where: { id: referralId },
      select: { clinicId: true, branchId: true, doctorId: true, centerId: true, labId: true },
    });
    if (!referral) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canWriteReferralClinicalFiles(req.user, referral))) {
      return res.status(403).json({ ok: false, error: 'Загружать медицинские вложения могут только сотрудники с правом files.write или medical.write.' });
    }
    const fileName = String(req.body?.fileName || '').trim();
    const fileType = String(req.body?.fileType || '').trim().toLowerCase();
    const fileData = String(req.body?.fileData || '');
    const match = fileData.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]+)$/);
    if (!fileName || !fileType || !match) {
      return res.status(400).json({ ok: false, error: 'Ожидается файл в формате data URL с Base64 содержимым.' });
    }
    const buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
    if (!buffer.length || buffer.length > MAX_DIAGNOSTIC_ATTACHMENT_BYTES) {
      return res.status(buffer.length ? 413 : 400).json({ ok: false, error: 'Некорректный размер файла.', code: 'FILE_SIZE_INVALID' });
    }
    if (!isAcceptedFilePayload({ originalname: fileName, mimetype: fileType, buffer })) {
      return res.status(400).json({ ok: false, error: 'Содержимое файла не соответствует расширению или MIME-типу.' });
    }
    const extension = path.extname(fileName).toLowerCase();
    const isDicom = ['.dcm', '.dicom'].includes(extension) || fileType.includes('dicom');
    let dicomMetadata;
    if (isDicom) {
      try {
        dicomMetadata = parseDicomPart10Metadata(buffer);
      } catch (error: any) {
        const code = String(error?.code || 'DICOM_METADATA_INVALID');
        return res.status(code === 'DICOM_TRANSFER_SYNTAX_UNSUPPORTED' ? 415 : 400).json({
          ok: false,
          error: error?.message || 'Не удалось прочитать метаданные DICOM.',
          code,
        } satisfies ApiResponse);
      }
    }
    const data = await svc.uploadReferralFile({
      referralId,
      fileName,
      buffer,
      fileType,
      fileSize: buffer.byteLength,
      uploadedBy: req.user!.id,
      ...(dicomMetadata ? { dicomMetadata } : {}),
    });
    return res.status(201).json({
      ok: true,
      data: {
        id: data.id,
        referralId,
        fileName: data.fileName,
        fileType: data.fileType,
        fileSize: data.fileSize,
        createdAt: data.createdAt,
        downloadAvailable: true,
        unavailable: false,
        ...(data.dicomIndex ? { dicom: data.dicomIndex } : {}),
      },
    } satisfies ApiResponse);
  } catch (error: any) {
    const code = String(error?.code || '');
    const unavailable = code === 'DIAGNOSTIC_STORAGE_UNAVAILABLE';
    const conflict = ['DICOM_STUDY_LINK_CONFLICT', 'DICOM_MODALITY_LINK_CONFLICT', 'DICOM_INSTANCE_ALREADY_EXISTS'].includes(code);
    return res.status(unavailable ? 503 : conflict ? 409 : 400).json({
      ok: false,
      error: error?.message || 'Не удалось сохранить файл исследования',
      ...(code ? { code } : {}),
    } satisfies ApiResponse);
  }
});
diagnosticsRouter.delete('/referral-files/:id', async (req: AuthRequest, res) => {
  try {
    const file = await prisma.referralFile.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, referralId: true, uploadedBy: true },
    });
    if (!file) return res.status(404).json({ ok: false, error: 'Файл не найден' });
    const referral = await prisma.referral.findUnique({
      where: { id: file.referralId },
      select: { clinicId: true, branchId: true, doctorId: true, centerId: true, labId: true },
    });
    if (!referral) return res.status(404).json({ ok: false, error: 'Направление файла не найдено' });

    const clinicClinicalAccess = await canReadClinicDiagnosticFiles(req.user, referral);
    const clinicAllowed = clinicClinicalAccess
      && await referralBranchAllowed(req.user!, referral)
      && (file.uploadedBy === req.user!.id || await canDeleteClinicDiagnosticFiles(req.user, referral.clinicId));
    const centerActor = Boolean(referral.centerId)
      && sameOrgContext(req.user, 'DiagnosticCenter', String(referral.centerId));
    const centerAccess = centerActor && req.user?.role !== 'SUPERADMIN'
      ? await resolveCenterBookingAccess(req.user, String(referral.centerId))
      : null;
    const centerReferralIds = centerAccess
      ? await resolveDiagnosticCenterReferralIds(String(referral.centerId), centerAccess)
      : undefined;
    const centerReferralInScope = req.user?.role === 'SUPERADMIN'
      || Boolean(centerAccess && (!centerReferralIds || centerReferralIds.includes(file.referralId)));
    const centerClinicalAccess = centerActor && await canReadCenterClinicalFiles(req.user, referral.centerId);
    const canManageOtherCenterFiles = await canManageDiagnosticCenterTeam(req.user)
      && await hasPartnerScopedPermission(req.user, 'files.write');
    const centerAllowed = centerReferralInScope && Boolean(centerClinicalAccess)
      && (file.uploadedBy === req.user!.id || canManageOtherCenterFiles);
    const labActor = Boolean(referral.labId) && sameOrgContext(req.user, 'Laboratory', String(referral.labId));
    const labClinicalAccess = labActor && await canReadReferralClinicalFiles(req.user, referral);
    const labAllowed = Boolean(labClinicalAccess)
      && (file.uploadedBy === req.user!.id || await canManagePartnerDiagnosticFiles(req.user));
    if (req.user?.role !== 'SUPERADMIN' && !clinicAllowed && !centerAllowed && !labAllowed) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к файлу' });
    }
    if (!(await ensureClinicSubscriptionWritableIfClinicActor(req, res, referral.clinicId))) return;
    await svc.deleteReferralFile(file.id, req.user!.id);
    return res.json({ ok: true });
  } catch (error: any) {
    const unavailable = error?.code === 'DIAGNOSTIC_STORAGE_UNAVAILABLE';
    return res.status(unavailable ? 503 : 400).json({
      ok: false,
      error: unavailable ? error.message : (error?.message || 'Не удалось удалить файл'),
      ...(error?.code ? { code: error.code } : {}),
    } satisfies ApiResponse);
  }
});
diagnosticsRouter.post('/referrals/:id/comments', requireReferralAccess(true), async (req: AuthRequest, res) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ ok: false, error: 'Комментарий не может быть пустым' });
    const referral = await prisma.referral.findUnique({
      where: { id: String(req.params.id) },
      select: { centerId: true, labId: true },
    });
    if (!referral) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (referral.centerId && sameOrgContext(req.user, 'DiagnosticCenter', referral.centerId)) {
      const access = await resolveCenterBookingAccess(req.user, referral.centerId);
      if (!access || (!access.permissions.includes('diagnostics.write') && !access.permissions.includes('*'))) {
        return res.status(403).json({ ok: false, error: 'Добавление комментариев требует diagnostics.write' });
      }
    } else if (referral.labId && sameOrgContext(req.user, 'Laboratory', referral.labId)) {
      if (!(await hasPartnerScopedPermission(req.user, 'lab.write'))) {
        return res.status(403).json({ ok: false, error: 'Добавление комментариев требует lab.write' });
      }
    }
    return res.status(201).json({ ok: true, data: await svc.addComment(req.params.id, req.user!.id, text) } satisfies ApiResponse);
  } catch (e: any) { return res.status(400).json({ ok: false, error: e.message } satisfies ApiResponse); }
});
diagnosticsRouter.get('/dashboard', async (req: AuthRequest, res) => {
  try {
    const q = req.query as Record<string, string | undefined>;
    const requestedScope = { clinicId: q.clinicId, centerId: q.centerId, labId: q.labId };
    const scope = await authorizeReferralListScope(req.user, requestedScope);
    if (scope.ok === false) return res.status(scope.status || 403).json({ ok: false, error: scope.error || 'Нет доступа' });
    if (requestedScope.clinicId && !(await hasClinicScopedPermission(req.user, requestedScope.clinicId, 'diagnostics.read'))) {
      return res.status(403).json({ ok: false, error: 'Сводка диагностики клиники доступна только сотрудникам с правом diagnostics.read.' } satisfies ApiResponse);
    }
    const dashboardReadPermission = partnerReferralReadPermission({ centerId: q.centerId, labId: q.labId });
    if (dashboardReadPermission && !(await hasPartnerScopedPermission(req.user, dashboardReadPermission))) {
      return res.status(403).json({
        ok: false,
        error: dashboardReadPermission === 'diagnostics.read'
          ? 'Рабочая сводка центра доступна сотрудникам с правом diagnostics.read.'
          : 'Рабочая сводка лаборатории доступна сотрудникам с правом lab.read.',
      } satisfies ApiResponse);
    }
    // The clinic dashboard must use the same verified branch allow-list as the
    // referral catalogue. Partner dashboards are scoped by their own center/lab
    // organization and must not inherit a stale clinic claim.
    const branchIds = requestedScope.clinicId && !requestedScope.centerId && !requestedScope.labId
      ? await referralListBranchIds(req.user, requestedScope.clinicId)
      : undefined;
    if (branchIds !== undefined && branchIds.length === 0) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к филиалам клиники' } satisfies ApiResponse);
    }
    let centerReferralIds: string[] | undefined;
    if (requestedScope.centerId && req.user?.role !== 'SUPERADMIN') {
      const centerAccess = await resolveCenterBookingAccess(req.user, requestedScope.centerId);
      if (!centerAccess) return res.status(403).json({ ok: false, error: 'Нет активного контекста диагностического центра' });
      if (!centerAccess.permissions.includes('diagnostics.read')) {
        return res.status(403).json({ ok: false, error: 'Нет эффективного разрешения diagnostics.read для сводки центра' });
      }
      centerReferralIds = await resolveDiagnosticCenterReferralIds(requestedScope.centerId, centerAccess);
    }
    const stats = await svc.getDashboardStats({
      ...requestedScope,
      ...(branchIds !== undefined ? { branchIds } : {}),
      ...(centerReferralIds !== undefined ? { referralIds: centerReferralIds } : {}),
    });
    const isPartnerScope = Boolean(q.centerId || q.labId);
    const isClinicScope = Boolean(requestedScope.clinicId && !requestedScope.centerId && !requestedScope.labId);
    const clinicAccess = isClinicScope
      ? {
          canReadClinical: await canReadClinicDiagnosticFiles(req.user, { clinicId: requestedScope.clinicId! }),
          canReadFinance: await hasClinicScopedPermission(req.user, requestedScope.clinicId!, 'billing.read'),
          canReadFiles: await canReadClinicDiagnosticFiles(req.user, { clinicId: requestedScope.clinicId! }),
          canReadPatient: await hasClinicScopedPermission(req.user, requestedScope.clinicId!, 'patients.read'),
        }
      : null;
    const visibleStats = isPartnerScope
      ? redactPartnerDashboardStats(stats, {
          canReadClinical: await hasPartnerScopedPermission(req.user, 'medical.read'),
          canReadFinance: await hasPartnerScopedPermission(req.user, 'billing.read'),
          canReadFiles: await hasPartnerScopedPermission(req.user, 'files.read'),
        })
      : isClinicScope
        ? redactPartnerDashboardStats(stats, clinicAccess!)
        : stats;
    return res.json({ ok: true, data: visibleStats } satisfies ApiResponse);
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e.message } satisfies ApiResponse);
  }
});
diagnosticsRouter.post('/referrals/:id/ai-result', requireReferralAccess(), async (req: AuthRequest, res) => { try { const data = await svc.aiGenerateResult(req.params.id, req.user!.id); return res.json({ ok: true, data: { result: data, requiresDoctorConfirmation: true } } satisfies ApiResponse); } catch (e: any) { return res.status(422).json({ ok: false, error: e.message } satisfies ApiResponse); } });
diagnosticsRouter.post('/referrals/:id/confirm-ai-result', requireReferralAccess(), async (req: AuthRequest, res) => {
  try {
    const referral = await prisma.referral.findUnique({ where: { id: req.params.id }, select: { clinicId: true, branchId: true, doctorId: true } });
    if (!referral) return res.status(404).json({ ok: false, error: 'Referral not found' } satisfies ApiResponse);
    await assertClinicDoctorSignoff({ userId: req.user!.id, clinicId: referral.clinicId, branchId: referral.branchId, assignedDoctorId: referral.doctorId });
    const data = await svc.confirmAiResult(req.params.id, req.user!.id);
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (e: any) {
    if (e instanceof ClinicalSignoffAuthorizationError) return res.status(403).json({ ok: false, error: e.message } satisfies ApiResponse);
    return res.status(400).json({ ok: false, error: e.message } satisfies ApiResponse);
  }
});
diagnosticsRouter.post('/referrals/:id/results/amend', requireReferralAccess(true), async (req: AuthRequest, res) => {
  try {
    const referralId = String(req.params.id);
    const referral = await prisma.referral.findUnique({
      where: { id: referralId },
      select: { id: true, centerId: true, radiologistId: true },
    });
    if (!referral) return res.status(404).json({ ok: false, error: 'Referral not found' } satisfies ApiResponse);
    if (!referral.centerId || !sameOrgContext(req.user, 'DiagnosticCenter', referral.centerId)) {
      return res.status(403).json({ ok: false, error: 'Исправлять заключение может только диагностический центр, выпустивший его.' } satisfies ApiResponse);
    }
    if (!(await hasPartnerScopedPermission(req.user, 'diagnostics.write'))) {
      return res.status(403).json({ ok: false, error: 'Исправление заключения требует diagnostics.write' } satisfies ApiResponse);
    }
    const assignedRadiologist = referral.radiologistId
      ? await prisma.radiologist.findFirst({
          where: { id: referral.radiologistId, centerId: referral.centerId, userId: req.user!.id, active: true },
          select: { id: true },
        })
      : null;
    const hasSignerRole = await hasScopedPartnerSignerRole(req.user!, DIAGNOSTIC_RESULT_SIGNER_ROLE_KEYS);
    if (!assignedRadiologist || !hasSignerRole) {
      return res.status(403).json({ ok: false, error: 'Исправление заключения доступно только назначенному рентгенологу этого центра.' } satisfies ApiResponse);
    }
    const reportText = String(req.body?.reportText || '').trim();
    const conclusion = String(req.body?.conclusion || '').trim();
    const changeReason = String(req.body?.changeReason || '').trim();
    if (reportText.length < 20 || reportText.length > 20000) {
      return res.status(400).json({ ok: false, error: 'Описание исправленного исследования должно содержать от 20 до 20000 символов.' } satisfies ApiResponse);
    }
    if (conclusion.length < 5 || conclusion.length > 5000) {
      return res.status(400).json({ ok: false, error: 'Исправленное заключение должно содержать от 5 до 5000 символов.' } satisfies ApiResponse);
    }
    if (changeReason.length < 10 || changeReason.length > 1000) {
      return res.status(400).json({ ok: false, error: 'Укажите причину исправления длиной от 10 до 1000 символов.' } satisfies ApiResponse);
    }
    const data = await svc.amendDiagnosticCenterResult({
      referralId,
      reportText,
      conclusion,
      changeReason,
      userId: req.user!.id,
    });
    return res.json({
      ok: true,
      data: {
        result: data.result,
        version: data.version,
        requiresRedelivery: data.previousStatus === 'DELIVERED',
        referralStatus: 'COMPLETED',
      },
    } satisfies ApiResponse);
  } catch (error: any) {
    const status = String(error?.code || '').includes('FORBIDDEN') ? 403
      : String(error?.code || '').includes('STAGE_INVALID') || String(error?.code || '').includes('SCOPE_CHANGED') ? 409
      : 400;
    return res.status(status).json({
      ok: false,
      error: error?.message || 'Не удалось исправить заключение',
      ...(error?.code ? { code: error.code } : {}),
    } satisfies ApiResponse);
  }
});

diagnosticsRouter.post('/referrals/:id/results/sign', requireReferralAccess(true), async (req: AuthRequest, res) => {
  try {
    const referral = await prisma.referral.findUnique({ where: { id: req.params.id }, select: { clinicId: true, doctorId: true, branchId: true, centerId: true, labId: true, radiologistId: true } });
    if (!referral) return res.status(404).json({ ok: false, error: 'Referral not found' } satisfies ApiResponse);
    // SUPERADMIN bypasses operational branch middleware, but that bypass is not
    // proof of clinical clinic membership. It may still act as a partner signer
    // only when an explicit scoped radiologist/laboratory role is present.
    const clinicAccess = req.user!.role !== 'SUPERADMIN' && await referralBranchAllowed(req.user!, referral);
    const diagnosticPartnerAccess = referral.centerId ? sameOrgContext(req.user, 'DiagnosticCenter', referral.centerId) : false;
    const laboratoryPartnerAccess = referral.labId ? sameOrgContext(req.user, 'Laboratory', referral.labId) : false;
    const partnerAccess = diagnosticPartnerAccess || laboratoryPartnerAccess;
    const diagnosticCanWrite = diagnosticPartnerAccess
      ? await hasPartnerScopedPermission(req.user, 'diagnostics.write')
      : false;
    const labCanWrite = laboratoryPartnerAccess
      ? await hasPartnerScopedPermission(req.user, 'lab.write')
      : false;
    const partnerCanSign = diagnosticPartnerAccess
      ? Boolean(
          diagnosticCanWrite
          && referral.radiologistId
          && await prisma.radiologist.findFirst({
            where: { id: referral.radiologistId, centerId: referral.centerId!, userId: req.user!.id, active: true },
            select: { id: true },
          })
          && await hasScopedPartnerSignerRole(req.user!, DIAGNOSTIC_RESULT_SIGNER_ROLE_KEYS),
        )
      : laboratoryPartnerAccess
        ? Boolean(labCanWrite && await hasScopedPartnerSignerRole(req.user!, LAB_RESULT_SIGNER_ROLE_KEYS))
        : false;
    if (!clinicAccess && !partnerAccess) return res.status(403).json({ ok: false, error: 'Нет доступа к направлению' } satisfies ApiResponse);
    if (!clinicAccess && partnerAccess && !partnerCanSign) return res.status(403).json({ ok: false, error: 'Недостаточно прав для подписания результата' } satisfies ApiResponse);

    // Prefer clinic signing only when the caller has real clinic/branch access.
    // SUPERADMIN's operational bypass is not treated as clinic membership;
    // a partner result can still be signed only with an explicit scoped partner
    // signer role and never writes a clinic Visit.
    const signerScope = clinicAccess ? 'clinic' : diagnosticPartnerAccess ? 'diagnostic_center' : 'laboratory';
    if (signerScope === 'clinic') {
      await assertClinicDoctorSignoff({ userId: req.user!.id, clinicId: referral.clinicId, branchId: referral.branchId, assignedDoctorId: referral.doctorId });
    }

    const reportText = String(req.body?.reportText || '').trim();
    if (!reportText) return res.status(400).json({ ok: false, error: 'reportText обязателен' } satisfies ApiResponse);
    const result = await svc.saveAndSignResult({
      referralId: req.params.id,
      reportText,
      conclusion: req.body?.conclusion ? String(req.body.conclusion) : undefined,
      doctorId: req.user!.id,
      signerScope,
    });
    return res.json({ ok: true, data: { result, patientRecordUpdated: signerScope === 'clinic' } } satisfies ApiResponse);
  } catch (e: any) {
    if (e instanceof ClinicalSignoffAuthorizationError) return res.status(403).json({ ok: false, error: e.message } satisfies ApiResponse);
    const code = String(e?.code || '');
    const conflict = ['DIAGNOSTIC_RESULT_ALREADY_SIGNED', 'DIAGNOSTIC_RESULT_STAGE_INVALID', 'DIAGNOSTIC_SIGNER_CHANGED'].includes(code);
    return res.status(conflict ? 409 : 400).json({
      ok: false,
      error: e.message,
      ...(code ? { code } : {}),
    } satisfies ApiResponse);
  }
});
export default diagnosticsRouter;
