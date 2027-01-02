import { safeErrorKind } from '../../lib/safeError.js';
import { Router, type NextFunction, type Response } from 'express';
import type { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { uid } from '../../lib/helpers.js';
import { parseTengeToMinor, serializeBigInt, tengeToMinor } from '../../lib/money.js';
import { writeAuditLog } from '../compliance/audit.service.js';
import { getOrCreateWallet } from '../finance/finance.service.js';
import { availableBalanceMinor, requestPayout, PayoutError } from '../finance/payout.service.js';
import { getPartnerEconomicsTransparency } from '../finance/partner-economics.service.js';
import { assertClinicOrgAccess, resolveOrganizationIdForClinic } from '../../lib/orgContext.js';
import { permissionsSatisfy } from '../../lib/permissions.js';
import { isPartnerOrganizationOwnerRole } from '../../lib/roleAccessRegistry.js';
import { resolveUserPermissionPolicy } from '../../lib/resolvePermissions.js';
import { resolveClinicBranchAccess } from '../../lib/clinicBranchAccess.js';
import { resolveClinicAccess as resolveClinicSubscriptionAccess } from '../billing/planEntitlements.js';
import { publish } from '../../lib/events.js';
import {
  isMedicalLabAssignmentRole,
  medicalLabCapabilitiesForRoles,
  medicalLabEffectiveCapabilities,
  medicalLabRoleAllows,
  medicalLabRolesForWorkspace,
  resolveMedicalLabDirectIntakeScope,
  resolveMedicalLabOrderAccessScope,
  resolveMedicalLabFinanceAccessScope,
  resolveMedicalLabTeamAccessScope,
  selectUniqueMedicalLabMembershipId,
  type MedicalLabAssignmentRole,
  type MedicalLabCapability,
} from './medicalLabAccess.js';
import { resetMedicalLabResultForRework, validateMedicalLabResultSet } from './medicalLabResults.js';
import { reconcileMedicalLabCashRegister } from './medicalLabCashRegister.service.js';
import {
  closePartnerFinancePeriod,
  getPartnerFinanceLedgerRows,
  reconcilePartnerFinance,
  recordPartnerRefund,
  listPartnerFinancePeriodCloses,
  buildPartnerFinanceBranchPresentation,
  PartnerFinanceError,
} from '../finance/partner-finance-ledger.service.js';
import { isMedicalLabDirectOrderingEligible, requiresMedicalLabPreparationConfirmation } from './medicalLabDirectOrdering.js';
import { buildMedicalLabBarcode, isMedicalLabSpecimenTransitionAllowed, normalizeMedicalLabBarcode } from './medicalLabSpecimens.js';
import { validatePartnerReferralAssignment } from '../partner-network/partnerReferralAccess.js';

export const medicalLabLifecycleRouter = Router();
medicalLabLifecycleRouter.use(authenticate);

/** Medical-lab staff use the workspace capability gate; clinic staff need live lab.read. */
async function requireMedicalLabOrderReadContext(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (!req.user) return res.status(401).json({ ok: false, error: 'Требуется авторизация' });
    if (String(req.user.organizationType || '').toUpperCase() === 'LABORATORY'
      || req.user.role === 'SUPERADMIN') return next();

    const clinicId = String(req.user.clinicId || '');
    if (!clinicId || !(await assertClinicOrgAccess(req.user, clinicId))) {
      return res.status(403).json({ ok: false, error: 'Нет действующего доступа к клинике' } satisfies ApiResponse);
    }
    const canonicalOrganizationId = req.user.organizationId || await resolveOrganizationIdForClinic(clinicId);
    const permissionPolicy = await resolveUserPermissionPolicy(
      req.user.id,
      String(canonicalOrganizationId || clinicId),
      String(req.user.role || ''),
    );
    if (
      permissionPolicy.denied.includes('lab.read')
      || !permissionsSatisfy(new Set(permissionPolicy.permissions), 'lab.read')
    ) {
      return res.status(403).json({ ok: false, error: 'Для просмотра медицинских направлений требуется право lab.read' } satisfies ApiResponse);
    }
    return next();
  } catch (error) {
    console.error('[medical-lab] clinic read authorization failed', safeErrorKind(error));
    return res.status(503).json({ ok: false, error: 'Не удалось проверить доступ к медицинским направлениям' } satisfies ApiResponse);
  }
}

const STATUSES = ['draft', 'ordered', 'sample_collected', 'received', 'processing', 'result_ready', 'verified', 'cancelled'] as const;

class MedicalLabPendingPaymentCancellationError extends Error {}
const TRANSITIONS: Record<string, readonly string[]> = {
  draft: ['ordered', 'cancelled'],
  ordered: ['sample_collected', 'cancelled'],
  sample_collected: ['received', 'cancelled'],
  received: ['processing', 'cancelled'],
  processing: ['result_ready', 'cancelled'],
  result_ready: ['verified', 'processing'],
  verified: [],
  cancelled: [],
};

export function isMedicalLabTransitionAllowed(from: string, to: string): boolean {
  return from === to || (TRANSITIONS[from] || []).includes(to);
}

type OrderRow = {
  id: string; clinicId: string | null; clinicBranchId: string | null; patientId: string | null; treatmentCaseId: string | null;
  labId: string | null; laboratoryBranchId: string | null; partnerConnectionId: string | null; partnerWorkLocationId: string | null;
  partnerServiceMappingId: string | null; partnerAgreementId: string | null; partnerAgreementVersion: number | null;
  partnerPriceMinorSnapshot: bigint | null; orderedByUserId: string; status: string; priority: string;
  notes: string | null; specimenType: string | null; collectedAt: Date | null;
  receivedAt: Date | null; resultReadyAt: Date | null; verifiedAt: Date | null;
  interpretation: string | null; metadata: unknown; accessionRequired: boolean; createdAt: Date; updatedAt: Date | null;
  source: 'CLINIC_REFERRAL' | 'WALK_IN' | 'PUBLIC_ONLINE';
  directCustomerName: string | null; directCustomerPhone: string | null;
  privacyNoticeAcceptedAt: Date | null; identityVerifiedAt: Date | null;
  identityVerifiedByUserId: string | null; sourceIntakeId: string | null;
};

async function resolveLaboratoryScopeId(user: AuthRequest['user']): Promise<string | null> {
  if (!user?.id || String(user.organizationType || '').toUpperCase() !== 'LABORATORY') return null;

  // The active Organization.originalId is authoritative. Never recover from a
  // broken active scope by silently selecting the user's first lab membership.
  const directEntityId = String(user.organizationOriginalId || '').trim();
  if (directEntityId) {
    const direct = await prisma.laboratory.findUnique({ where: { id: directEntityId }, select: { id: true } });
    return direct?.id ?? null;
  }

  // Older tokens may not carry organizationOriginalId. Resolve the original
  // entity from the exact active Organization record, not from a global list.
  const organizationId = String(user.organizationId || '').trim();
  if (organizationId) {
    const organization = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { originalId: true, type: true },
    });
    if (String(organization?.type || '').toUpperCase() !== 'LABORATORY' || !organization.originalId) return null;
    const direct = await prisma.laboratory.findUnique({ where: { id: organization.originalId }, select: { id: true } });
    return direct?.id ?? null;
  }

  // Legacy compatibility is safe only when membership is unambiguous.
  const memberships = await prisma.laboratoryMember.findMany({
    where: { userId: user.id },
    select: { labId: true },
    take: 2,
  });
  const uniqueMembershipId = selectUniqueMedicalLabMembershipId(memberships);
  if (!uniqueMembershipId) return null;
  const memberLab = await prisma.laboratory.findUnique({
    where: { id: uniqueMembershipId },
    select: { id: true },
  });
  return memberLab?.id ?? null;
}

async function resolveMedicalLabRoleKeys(user: AuthRequest['user']): Promise<string[]> {
  if (!user?.id || String(user.organizationType || '').toUpperCase() !== 'LABORATORY' || !user.organizationId) return [];
  const person = await prisma.person.findFirst({
    where: { userId: user.id, organizationId: user.organizationId },
    select: {
      personRoles: {
        where: { scopeType: 'organization', scopeId: user.organizationId },
        select: { role: { select: { key: true } } },
      },
    },
  });
  return medicalLabRolesForWorkspace(person?.personRoles.map((assignment) => assignment.role.key) || []);
}

async function requireMedicalLabCapability(
  user: AuthRequest['user'],
  capability: MedicalLabCapability,
): Promise<boolean> {
  if (!user?.id || !user.organizationId) return false;
  const [roles, policy] = await Promise.all([
    resolveMedicalLabRoleKeys(user),
    resolveUserPermissionPolicy(user.id, user.organizationId),
  ]);
  return medicalLabEffectiveCapabilities(roles, policy).includes(capability);
}

async function resolveActiveMedicalLabBranchId(
  user: AuthRequest['user'],
  labId: string,
): Promise<string | null> {
  const branchId = String(user?.branchId || user?.assignedBranchId || '').trim();
  const userId = String(user?.id || '').trim();
  const organizationId = String(user?.organizationId || '').trim();
  if (!branchId || !userId || !organizationId) return null;

  // A branchId in a JWT is only a selected context, not a durable membership
  // grant. Re-check the active BranchMember -> Person link on every request so
  // disabling/removing an employee from a branch revokes existing tokens too.
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT branch."id"
       FROM "branches" AS branch
       JOIN "organizations" AS organization ON organization."id" = branch."organization_id"
       JOIN "branch_members" AS membership
         ON membership."branchId" = branch."id"
        AND membership."active" = true
       JOIN "persons" AS person
         ON person."id" = membership."personId"
        AND person."userId" = $4
        AND person."organization_id" = organization."id"
      WHERE branch."id" = $1
        AND branch."active" = true
        AND organization."id" = $2
        AND organization."type" = 'LABORATORY'
        AND organization."originalId" = $3
        AND organization."archivedAt" IS NULL
      LIMIT 1`,
    branchId,
    organizationId,
    labId,
    userId,
  );
  return rows[0]?.id ?? null;
}

async function resolveDefaultMedicalLabBranchId(labId: string): Promise<string | null> {
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT branch."id"
       FROM "branches" AS branch
       JOIN "organizations" AS organization ON organization."id" = branch."organization_id"
      WHERE organization."type" = 'LABORATORY'
        AND organization."originalId" = $1
        AND organization."archivedAt" IS NULL
        AND branch."active" = true
      ORDER BY branch."isDefault" DESC, branch."created_at" ASC
      LIMIT 1`,
    labId,
  );
  return rows[0]?.id ?? null;
}

async function hasMedicalLabOrderAssignment(
  orderId: string,
  labId: string,
  userId: string,
  assignmentRoles: readonly MedicalLabAssignmentRole[],
  write = false,
): Promise<boolean> {
  if (!assignmentRoles.length) return false;
  const statuses = write ? ['active'] : ['active', 'completed'];
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT "id"
       FROM "medical_lab_order_assignments"
      WHERE "orderId" = $1
        AND "labId" = $2
        AND "assigneeUserId" = $3
        AND "assignmentRole" = ANY($4::text[])
        AND "status" = ANY($5::text[])
      LIMIT 1`,
    orderId,
    labId,
    userId,
    [...assignmentRoles],
    statuses,
  );
  return rows.length > 0;
}

async function canManageMedicalLabOrderAssignments(user: AuthRequest['user']): Promise<boolean> {
  return requireMedicalLabCapability(user, 'order.assign');
}

function jsonObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

async function getOrder(id: string): Promise<OrderRow | null> {
  const rows = await prisma.$queryRawUnsafe<OrderRow[]>(`
    SELECT "id","clinicId","clinicBranchId","patientId","treatmentCaseId","labId","laboratoryBranchId","partnerConnectionId","partnerWorkLocationId","partnerServiceMappingId","partnerAgreementId","partnerAgreementVersion","partnerPriceMinorSnapshot","orderedByUserId","status","priority","notes","specimenType","collectedAt","receivedAt","resultReadyAt","verifiedAt","interpretation","metadata","accessionRequired","source","directCustomerName","directCustomerPhone","privacyNoticeAcceptedAt","identityVerifiedAt","identityVerifiedByUserId","sourceIntakeId","createdAt","updatedAt"
    FROM "medical_lab_orders" WHERE "id" = $1 LIMIT 1`, id);
  return rows[0] ?? null;
}

/** Clinic-originated writes obey trial expiry; laboratory-context work may finish an already-assigned order. */
async function ensureClinicSubscriptionWritableIfClinicActor(req: AuthRequest, res: any, clinicId: string | null): Promise<boolean> {
  if (req.user?.role === 'SUPERADMIN' || (req.user as any)?.organizationType === 'LABORATORY') return true;
  if (!clinicId) {
    res.status(403).json({ ok: false, error: 'Прямой заказ доступен только в активном контексте лаборатории' });
    return false;
  }
  try {
    const isClinicActor = await assertClinicOrgAccess(req.user!, clinicId);
    if (!isClinicActor) {
      res.status(403).json({ ok: false, error: 'Нет доступа к клинике' });
      return false;
    }
    const access = await resolveClinicSubscriptionAccess(clinicId);
    if (!access) {
      res.status(503).json({ ok: false, error: 'Не удалось проверить подписку клиники', code: 'CLINIC_ACCESS_UNVERIFIED' });
      return false;
    }
    if (access.writeBlocked) {
      res.status(402).json({
        ok: false,
        error: 'Клиника работает в режиме только для чтения после окончания пробного периода.',
        code: 'SUBSCRIPTION_EXPIRED',
        data: { upgradePath: '/crm/billing' },
      });
      return false;
    }
    return true;
  } catch (error) {
    console.error('[medical-lab] clinic subscription write gate', safeErrorKind(error));
    res.status(503).json({ ok: false, error: 'Не удалось проверить подписку клиники', code: 'CLINIC_ACCESS_UNVERIFIED' });
    return false;
  }
}

medicalLabLifecycleRouter.get('/capabilities', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    if (!labId) return res.status(403).json({ ok: false, error: 'Нет активного контекста медицинской лаборатории' } satisfies ApiResponse);
    const roles = await resolveMedicalLabRoleKeys(req.user);
    const policy = req.user?.organizationId
      ? await resolveUserPermissionPolicy(req.user.id, req.user.organizationId)
      : { permissions: [], denied: [] };
    return res.json({
      ok: true,
      data: { laboratoryId: labId, roles, capabilities: medicalLabEffectiveCapabilities(roles, policy) },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] capabilities read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить права медицинской лаборатории' } satisfies ApiResponse);
  }
});


async function resolveActiveMedicalLabOrganizationId(user: AuthRequest['user'], labId: string): Promise<string | null> {
  const organizationId = String(user?.organizationId || '').trim();
  if (!organizationId) return null;
  const [laboratory, organization] = await Promise.all([
    prisma.laboratory.findFirst({ where: { id: labId, active: true }, select: { id: true } }),
    prisma.organization.findFirst({
      where: { id: organizationId, type: 'LABORATORY', originalId: labId, archivedAt: null },
      select: { id: true },
    }),
  ]);
  return laboratory && organization ? organization.id : null;
}

type MedicalLabDirectIntakeBranch = { id: string; name: string; isDefault: boolean };

async function listMedicalLabDirectIntakeBranches(organizationId: string): Promise<MedicalLabDirectIntakeBranch[]> {
  return prisma.$queryRawUnsafe<MedicalLabDirectIntakeBranch[]>(
    `SELECT "id", "name", "isDefault"
       FROM "branches"
      WHERE "organization_id" = $1
        AND "active" = true
      ORDER BY "isDefault" DESC, "name" ASC, "id" ASC`,
    organizationId,
  );
}

function defaultMedicalLabDirectIntakeBranchId(branches: readonly MedicalLabDirectIntakeBranch[]): string | null {
  const defaults = branches.filter((branch) => branch.isDefault);
  if (defaults.length === 1) return defaults[0].id;
  if (defaults.length === 0 && branches.length === 1) return branches[0].id;
  return null;
}

function normalizeMedicalLabContactPhone(value: unknown): string {
  return String(value || '').replace(/\D/g, '');
}

medicalLabLifecycleRouter.get('/direct-intakes/catalog', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    if (!labId || !(await requireMedicalLabCapability(req.user, 'intake.read'))) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к прямым обращениям лаборатории' } satisfies ApiResponse);
    }
    const organizationId = await resolveActiveMedicalLabOrganizationId(req.user, labId);
    if (!organizationId) return res.status(403).json({ ok: false, error: 'Активная организация лаборатории не подтверждена' } satisfies ApiResponse);
    const roles = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = await resolveActiveMedicalLabBranchId(req.user, labId);
    const scope = resolveMedicalLabDirectIntakeScope(roles, activeBranchId);
    if (scope.kind === 'denied') return res.status(403).json({ ok: false, error: 'Для этой роли недоступен приём клиентов' } satisfies ApiResponse);

    const [tests, allBranches] = await Promise.all([
      prisma.laboratoryTest.findMany({
        where: { labId, active: true },
        select: { id: true, name: true, category: true, price: true, turnaroundHr: true, directOrderingEnabled: true, prescriptionRequired: true, preparationInstructions: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      listMedicalLabDirectIntakeBranches(organizationId),
    ]);
    const branches = scope.kind === 'branch' ? allBranches.filter((branch) => branch.id === scope.branchId) : allBranches;
    const defaultBranchId = scope.kind === 'branch' ? scope.branchId : defaultMedicalLabDirectIntakeBranchId(branches);
    return res.json({
      ok: true,
      data: {
        tests: tests.map((test) => ({
          id: test.id,
          name: test.name,
          category: test.category,
          priceMinor: tengeToMinor(Number(test.price ?? 0)).toString(),
          turnaroundHr: test.turnaroundHr,
          directOrderingEnabled: test.directOrderingEnabled,
          prescriptionRequired: test.prescriptionRequired,
          preparationInstructions: test.preparationInstructions,
        })),
        branches,
        defaultBranchId,
        requiresBranchSelection: branches.length > 1 && !defaultBranchId,
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] direct intake catalog failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить каталог прямого приёма' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.patch('/direct-intakes/catalog/:testId/direct-ordering', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    if (!labId || !(await requireMedicalLabCapability(req.user, 'intake.configure'))) {
      return res.status(403).json({ ok: false, error: 'Настраивать самостоятельные клинические заказы могут только владелец или администратор лаборатории' } satisfies ApiResponse);
    }
    const organizationId = await resolveActiveMedicalLabOrganizationId(req.user, labId);
    if (!organizationId) return res.status(403).json({ ok: false, error: 'Активная организация лаборатории не подтверждена' } satisfies ApiResponse);
    const { directOrderingEnabled, prescriptionRequired, preparationInstructions } = req.body || {};
    if (typeof directOrderingEnabled !== 'boolean' || typeof prescriptionRequired !== 'boolean') {
      return res.status(400).json({ ok: false, error: 'Передайте явные настройки самостоятельного заказа и требования назначения врача' } satisfies ApiResponse);
    }
    if (directOrderingEnabled && prescriptionRequired) {
      return res.status(409).json({ ok: false, code: 'PRESCRIPTION_REQUIRED_DIRECT_ORDER_DISABLED', error: 'Анализ, требующий назначения врача, нельзя разрешить к самостоятельному заказу.' } satisfies ApiResponse);
    }
    if (preparationInstructions !== undefined && (typeof preparationInstructions !== 'string' || preparationInstructions.trim().length > 1500)) {
      return res.status(400).json({ ok: false, error: 'Инструкция по подготовке должна быть текстом не длиннее 1500 символов' } satisfies ApiResponse);
    }
    const testId = String(req.params.testId || '').trim();
    const existing = await prisma.laboratoryTest.findFirst({ where: { id: testId, labId }, select: { id: true } });
    if (!existing) return res.status(404).json({ ok: false, error: 'Анализ не найден в этой лаборатории' } satisfies ApiResponse);
    const updated = await prisma.laboratoryTest.update({
      where: { id: existing.id },
      data: {
        directOrderingEnabled,
        prescriptionRequired,
        ...(preparationInstructions !== undefined ? { preparationInstructions: preparationInstructions.trim() || null } : {}),
      },
      select: { id: true, directOrderingEnabled: true, prescriptionRequired: true, preparationInstructions: true },
    });
    await writeAuditLog({
      action: 'MEDICAL_LAB_DIRECT_ORDER_POLICY_UPDATED',
      entity: 'laboratory_test',
      entityId: existing.id,
      details: { laboratoryId: labId, ...updated },
      userId: req.user!.id,
    });
    return res.json({ ok: true, data: updated } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] direct-order policy update failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось сохранить правила самостоятельного заказа' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.get('/direct-intakes', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    if (!labId || !(await requireMedicalLabCapability(req.user, 'intake.read'))) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к прямым обращениям лаборатории' } satisfies ApiResponse);
    }
    const organizationId = await resolveActiveMedicalLabOrganizationId(req.user, labId);
    if (!organizationId) return res.status(403).json({ ok: false, error: 'Активная организация лаборатории не подтверждена' } satisfies ApiResponse);
    const roles = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = await resolveActiveMedicalLabBranchId(req.user, labId);
    const scope = resolveMedicalLabDirectIntakeScope(roles, activeBranchId);
    if (scope.kind === 'denied') return res.status(403).json({ ok: false, error: 'Для этой роли недоступна очередь обращений' } satisfies ApiResponse);

    const branchFilter = scope.kind === 'branch' ? 'AND intake."branchId" = $2' : '';
    const rows = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT intake."id", intake."labId", intake."branchId", branch."name" AS "branchName",
              intake."testId", intake."testNameSnapshot", intake."priceMinorSnapshot",
              intake."customerName", intake."customerPhone", intake."source", intake."status",
              intake."privacyNoticeAcceptedAt", intake."createdByUserId", intake."createdAt", intake."updatedAt",
              test."directOrderingEnabled", test."prescriptionRequired", test."preparationInstructions",
              linked_order."id" AS "convertedOrderId"
         FROM "medical_lab_direct_intakes" AS intake
         JOIN "branches" AS branch ON branch."id" = intake."branchId"
         LEFT JOIN "laboratory_tests" AS test ON test."id" = intake."testId" AND test."labId" = intake."labId"
         LEFT JOIN "medical_lab_orders" AS linked_order ON linked_order."sourceIntakeId" = intake."id"
        WHERE intake."labId" = $1 ${branchFilter}
        ORDER BY intake."createdAt" DESC, intake."id" DESC
        LIMIT 200`,
      ...(scope.kind === 'branch' ? [labId, scope.branchId] : [labId]),
    );
    return res.json({ ok: true, data: serializeBigInt(rows) } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] direct intake queue failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить очередь прямых обращений' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.post('/direct-intakes/walk-in', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    if (!labId || !(await requireMedicalLabCapability(req.user, 'intake.manage'))) {
      return res.status(403).json({ ok: false, error: 'Нет права регистрировать прямые обращения клиентов' } satisfies ApiResponse);
    }
    const organizationId = await resolveActiveMedicalLabOrganizationId(req.user, labId);
    if (!organizationId) return res.status(403).json({ ok: false, error: 'Активная организация лаборатории не подтверждена' } satisfies ApiResponse);
    const roles = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = await resolveActiveMedicalLabBranchId(req.user, labId);
    const scope = resolveMedicalLabDirectIntakeScope(roles, activeBranchId);
    if (scope.kind === 'denied') return res.status(403).json({ ok: false, error: 'Для этой роли недоступен приём клиентов' } satisfies ApiResponse);

    const customerName = String(req.body?.customerName || '').trim();
    const customerPhone = normalizeMedicalLabContactPhone(req.body?.customerPhone || req.body?.phone);
    const testId = String(req.body?.testId || '').trim();
    if (req.body?.privacyNoticeAccepted !== true) {
      return res.status(400).json({ ok: false, error: 'Подтвердите, что клиент уведомлён об обработке контактных данных' } satisfies ApiResponse);
    }
    if (customerName.length < 2 || customerName.length > 120 || customerPhone.length < 10 || customerPhone.length > 15 || !testId) {
      return res.status(400).json({ ok: false, error: 'Проверьте ФИО, телефон и выбранный анализ' } satisfies ApiResponse);
    }

    const branchRows = await listMedicalLabDirectIntakeBranches(organizationId);
    let branchId: string | null = null;
    if (scope.kind === 'branch') {
      branchId = scope.branchId;
    } else {
      const requestedBranchId = String(req.body?.branchId || '').trim();
      if (requestedBranchId) {
        branchId = branchRows.find((branch) => branch.id === requestedBranchId)?.id ?? null;
        if (!branchId) return res.status(403).json({ ok: false, error: 'Выбранный филиал недоступен в этой лаборатории' } satisfies ApiResponse);
      } else {
        branchId = defaultMedicalLabDirectIntakeBranchId(branchRows);
      }
      if (!branchId) {
        return res.status(409).json({
          ok: false,
          error: branchRows.length ? 'Выберите филиал для регистрации обращения' : 'Сначала создайте активный филиал лаборатории',
          code: 'BRANCH_REQUIRED',
        } satisfies ApiResponse);
      }
    }

    const test = await prisma.laboratoryTest.findFirst({
      where: { id: testId, labId, active: true },
      select: { id: true, name: true, price: true },
    });
    if (!test) return res.status(404).json({ ok: false, error: 'Анализ не найден в активном каталоге этой лаборатории' } satisfies ApiResponse);

    const intakeId = uid();
    const priceMinorSnapshot = tengeToMinor(Number(test.price ?? 0));
    const privacyNoticeAcceptedAt = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_direct_intakes"
          ("id","labId","branchId","testId","testNameSnapshot","priceMinorSnapshot",
           "customerName","customerPhone","source","status","privacyNoticeAcceptedAt",
           "createdByUserId","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'WALK_IN','pending',$9,$10,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
        intakeId, labId, branchId, test.id, test.name, priceMinorSnapshot, customerName, customerPhone,
        privacyNoticeAcceptedAt, req.user!.id,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_direct_intake_events"
          ("id","intakeId","labId","branchId","fromStatus","toStatus","actorUserId","createdAt")
         VALUES ($1,$2,$3,$4,NULL,'pending',$5,CURRENT_TIMESTAMP)`,
        uid(), intakeId, labId, branchId, req.user!.id,
      );
      await writeAuditLog({
        action: 'MEDICAL_LAB_DIRECT_INTAKE_CREATED',
        entity: 'medical_lab_direct_intake',
        entityId: intakeId,
        details: { laboratoryId: labId, branchId, testId: test.id, source: 'WALK_IN' },
        userId: req.user!.id,
      }, tx);
    });

    publish('medicalLabDirectIntake.created', {
      intakeId, labId, branchId, testId: test.id, source: 'WALK_IN', userId: req.user!.id,
    });
    return res.status(201).json({
      ok: true,
      data: {
        id: intakeId, labId, branchId, testId: test.id, testNameSnapshot: test.name,
        priceMinorSnapshot: priceMinorSnapshot.toString(), customerName, customerPhone,
        source: 'WALK_IN', status: 'pending', privacyNoticeAcceptedAt,
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] direct walk-in intake failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось зарегистрировать прямое обращение' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.post('/direct-intakes/:id/convert-to-order', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    if (!labId || !(await requireMedicalLabCapability(req.user, 'intake.manage'))) {
      return res.status(403).json({ ok: false, error: 'Нет права оформлять прямые заказы лаборатории' } satisfies ApiResponse);
    }
    const organizationId = await resolveActiveMedicalLabOrganizationId(req.user, labId);
    if (!organizationId) return res.status(403).json({ ok: false, error: 'Активная организация лаборатории не подтверждена' } satisfies ApiResponse);
    const roles = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = await resolveActiveMedicalLabBranchId(req.user, labId);
    const scope = resolveMedicalLabDirectIntakeScope(roles, activeBranchId);
    if (scope.kind === 'denied') return res.status(403).json({ ok: false, error: 'Для этой роли недоступно оформление прямых заказов' } satisfies ApiResponse);

    const intakeId = String(req.params.id || '').trim();
    const specimenType = String(req.body?.specimenType || '').trim().slice(0, 120);
    const identityVerified = req.body?.identityVerified === true;
    const preparationConfirmed = req.body?.preparationConfirmed === true;
    if (!intakeId || specimenType.length < 2 || !identityVerified) {
      return res.status(400).json({ ok: false, error: 'Укажите тип биоматериала и подтвердите сверку личности клиента с документом' } satisfies ApiResponse);
    }

    const outcome = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<Array<{
        id: string; labId: string; branchId: string; testId: string; testNameSnapshot: string;
        priceMinorSnapshot: bigint | null; customerName: string; customerPhone: string;
        source: string; status: string; privacyNoticeAcceptedAt: Date;
      }>>(
        `SELECT "id","labId","branchId","testId","testNameSnapshot","priceMinorSnapshot","customerName","customerPhone","source","status","privacyNoticeAcceptedAt"
           FROM "medical_lab_direct_intakes" WHERE "id"=$1 AND "labId"=$2 FOR UPDATE`,
        intakeId, labId,
      );
      const intake = rows[0];
      if (!intake || (scope.kind === 'branch' && intake.branchId !== scope.branchId)) return { kind: 'not_found' as const };
      if (intake.source !== 'WALK_IN' && intake.source !== 'PUBLIC_ONLINE') return { kind: 'unsupported_source' as const };
      if (intake.status !== 'contacted') return { kind: 'not_contacted' as const };
      if (!intake.privacyNoticeAcceptedAt) return { kind: 'privacy_missing' as const };
      if (intake.priceMinorSnapshot === null) return { kind: 'price_missing' as const };

      const tests = await tx.$queryRawUnsafe<Array<{
        id: string; name: string; price: string | number | null; active: boolean;
        directOrderingEnabled: boolean; prescriptionRequired: boolean; preparationInstructions: string | null;
      }>>(
        `SELECT "id","name","price","active","directOrderingEnabled","prescriptionRequired","preparationInstructions"
           FROM "laboratory_tests" WHERE "id"=$1 AND "labId"=$2 LIMIT 1`,
        intake.testId, labId,
      );
      const test = tests[0];
      if (!test || !test.active) return { kind: 'test_unavailable' as const };
      if (!isMedicalLabDirectOrderingEligible(test)) return { kind: 'test_not_eligible' as const };
      if (requiresMedicalLabPreparationConfirmation(test) && !preparationConfirmed) return { kind: 'preparation_not_confirmed' as const };

      const existing = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "id" FROM "medical_lab_orders" WHERE "sourceIntakeId"=$1 LIMIT 1`,
        intake.id,
      );
      if (existing.length) return { kind: 'already_converted' as const, orderId: existing[0].id };

      const orderId = uid();
      const identityVerifiedAt = new Date();
      const preparationAcknowledgedAt = requiresMedicalLabPreparationConfirmation(test) ? identityVerifiedAt.toISOString() : null;
      const metadata = {
        source: intake.source,
        sourceIntakeId: intake.id,
        identityVerificationMethod: 'STAFF_CHECKED_DOCUMENT',
        identityVerifiedAt: identityVerifiedAt.toISOString(),
        identityVerifiedByUserId: req.user!.id,
        preparationConfirmed: Boolean(test.preparationInstructions?.trim()),
        preparationAcknowledgedAt,
      };
      // Preserve the client-visible quote captured when the enquiry was created.
      const priceMinor = intake.priceMinorSnapshot;
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_orders"
          ("id","clinicId","patientId","treatmentCaseId","labId","laboratoryBranchId","orderedByUserId",
           "status","priority","notes","specimenType","metadata","accessionRequired","source",
           "directCustomerName","directCustomerPhone","privacyNoticeAcceptedAt","identityVerifiedAt",
           "identityVerifiedByUserId","sourceIntakeId","createdAt","updatedAt")
         VALUES ($1,NULL,NULL,NULL,$2,$3,$4,'ordered','routine',NULL,$5,$6::jsonb,TRUE,$12,
                 $7,$8,$9,$10,$4,$11,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
        orderId, labId, intake.branchId, req.user!.id, specimenType, JSON.stringify(metadata),
        intake.customerName, intake.customerPhone, intake.privacyNoticeAcceptedAt, identityVerifiedAt, intake.id, intake.source,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_order_tests"
          ("id","orderId","testId","priceMinor","name","analyteCode","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
        uid(), orderId, test.id, priceMinor, intake.testNameSnapshot || test.name,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_events"
          ("id","orderId","clinicId","fromStatus","toStatus","note","actorUserId","createdAt")
         VALUES ($1,$2,NULL,NULL,'ordered','Прямое обращение преобразовано в лабораторный заказ после проверки условий.',$3,CURRENT_TIMESTAMP)`,
        uid(), orderId, req.user!.id,
      );
      const changed = await tx.$executeRawUnsafe(
        `UPDATE "medical_lab_direct_intakes"
            SET "status"='converted',"updatedByUserId"=$3,"updatedAt"=CURRENT_TIMESTAMP
          WHERE "id"=$1 AND "labId"=$2 AND "status"='contacted'`,
        intake.id, labId, req.user!.id,
      );
      if (changed !== 1) throw new Error('Обращение уже изменилось. Обновите очередь.');
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_direct_intake_events"
          ("id","intakeId","labId","branchId","fromStatus","toStatus","actorUserId","createdAt")
         VALUES ($1,$2,$3,$4,'contacted','converted',$5,CURRENT_TIMESTAMP)`,
        uid(), intake.id, labId, intake.branchId, req.user!.id,
      );
      await writeAuditLog({
        action: 'MEDICAL_LAB_DIRECT_INTAKE_CONVERTED',
        entity: 'medical_lab_order',
        entityId: orderId,
        details: { laboratoryId: labId, branchId: intake.branchId, intakeId: intake.id, testId: test.id, source: intake.source },
        userId: req.user!.id,
      }, tx);
      return { kind: 'created' as const, orderId };
    });

    if (outcome.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Обращение не найдено в доступном филиале' } satisfies ApiResponse);
    if (outcome.kind === 'unsupported_source') return res.status(409).json({ ok: false, error: 'Этот канал пока не поддерживает преобразование в лабораторный заказ' } satisfies ApiResponse);
    if (outcome.kind === 'not_contacted') return res.status(409).json({ ok: false, error: 'Сначала свяжитесь с клиентом и переведите обращение в статус «Связались»' } satisfies ApiResponse);
    if (outcome.kind === 'privacy_missing') return res.status(409).json({ ok: false, error: 'Не подтверждено уведомление об обработке контактных данных' } satisfies ApiResponse);
    if (outcome.kind === 'price_missing') return res.status(409).json({ ok: false, code: 'DIRECT_INTAKE_PRICE_MISSING', error: 'В обращении отсутствует сохранённая цена. Создайте новое обращение из актуального каталога.' } satisfies ApiResponse);
    if (outcome.kind === 'test_unavailable') return res.status(409).json({ ok: false, error: 'Анализ удалён или больше не активен' } satisfies ApiResponse);
    if (outcome.kind === 'test_not_eligible') return res.status(409).json({ ok: false, code: 'DIRECT_ORDER_NOT_ELIGIBLE', error: 'Самостоятельный заказ выключен для этого анализа или требуется назначение врача.' } satisfies ApiResponse);
    if (outcome.kind === 'preparation_not_confirmed') return res.status(400).json({ ok: false, code: 'PREPARATION_CONFIRMATION_REQUIRED', error: 'Подтвердите, что клиент ознакомлен с требованиями подготовки.' } satisfies ApiResponse);
    if (outcome.kind === 'already_converted') return res.status(409).json({ ok: false, code: 'DIRECT_INTAKE_ALREADY_CONVERTED', error: 'Обращение уже оформлено в заказ.', data: { orderId: outcome.orderId } } satisfies ApiResponse);

    publish('medicalLabOrder.created', { orderId: outcome.orderId, clinicId: null, patientId: null, treatmentCaseId: null, labId, userId: req.user!.id });
    publish('medicalLabDirectIntake.statusChanged', { intakeId, labId, status: 'converted', userId: req.user!.id });
    return res.status(201).json({ ok: true, data: serializeBigInt(await getOrder(outcome.orderId)) } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] direct intake conversion failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось оформить прямой заказ. Обновите очередь и проверьте статус.' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.post('/direct-intakes/:id/status', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    if (!labId || !(await requireMedicalLabCapability(req.user, 'intake.manage'))) {
      return res.status(403).json({ ok: false, error: 'Нет права изменять статус прямого обращения' } satisfies ApiResponse);
    }
    const organizationId = await resolveActiveMedicalLabOrganizationId(req.user, labId);
    if (!organizationId) return res.status(403).json({ ok: false, error: 'Активная организация лаборатории не подтверждена' } satisfies ApiResponse);
    const roles = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = await resolveActiveMedicalLabBranchId(req.user, labId);
    const scope = resolveMedicalLabDirectIntakeScope(roles, activeBranchId);
    if (scope.kind === 'denied') return res.status(403).json({ ok: false, error: 'Для этой роли недоступна очередь обращений' } satisfies ApiResponse);

    const intakeId = String(req.params.id || '').trim();
    const nextStatus = String(req.body?.status || '').trim();
    if (!intakeId || !['contacted', 'rejected', 'cancelled'].includes(nextStatus)) {
      return res.status(400).json({ ok: false, error: 'Недопустимый статус обращения' } satisfies ApiResponse);
    }

    const result = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<Array<{ branchId: string; status: string }>>(
        `SELECT "branchId", "status"
           FROM "medical_lab_direct_intakes"
          WHERE "id" = $1 AND "labId" = $2
          FOR UPDATE`,
        intakeId, labId,
      );
      const current = rows[0];
      if (!current || (scope.kind === 'branch' && current.branchId !== scope.branchId)) return { kind: 'not_found' as const };
      const allowed: Record<string, readonly string[]> = {
        pending: ['contacted', 'rejected', 'cancelled'],
        contacted: ['rejected', 'cancelled'],
      };
      if (!(allowed[current.status] || []).includes(nextStatus)) return { kind: 'conflict' as const, currentStatus: current.status };

      const changed = await tx.$executeRawUnsafe(
        `UPDATE "medical_lab_direct_intakes"
            SET "status" = $4, "updatedByUserId" = $5, "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = $1 AND "labId" = $2 AND "branchId" = $3 AND "status" = $6`,
        intakeId, labId, current.branchId, nextStatus, req.user!.id, current.status,
      );
      if (changed !== 1) return { kind: 'conflict' as const, currentStatus: current.status };

      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_direct_intake_events"
          ("id","intakeId","labId","branchId","fromStatus","toStatus","actorUserId","createdAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,CURRENT_TIMESTAMP)`,
        uid(), intakeId, labId, current.branchId, current.status, nextStatus, req.user!.id,
      );
      await writeAuditLog({
        action: 'MEDICAL_LAB_DIRECT_INTAKE_STATUS_CHANGED',
        entity: 'medical_lab_direct_intake',
        entityId: intakeId,
        details: { laboratoryId: labId, branchId: current.branchId, fromStatus: current.status, toStatus: nextStatus },
        userId: req.user!.id,
      }, tx);
      return { kind: 'updated' as const, status: nextStatus };
    });

    if (result.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Обращение не найдено' } satisfies ApiResponse);
    if (result.kind === 'conflict') return res.status(409).json({ ok: false, error: 'Статус обращения уже изменился или переход недоступен', data: { status: result.currentStatus } } satisfies ApiResponse);
    publish('medicalLabDirectIntake.statusChanged', { intakeId, labId, status: result.status, userId: req.user!.id });
    return res.json({ ok: true, data: { id: intakeId, status: result.status } } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] direct intake status update failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось изменить статус обращения' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.get('/team', async (req: AuthRequest, res) => {
  try {
    const requestedOrganizationId = String(req.query.organizationId || '').trim();
    const isPlatformTarget = req.user?.role === 'SUPERADMIN' && Boolean(requestedOrganizationId);
    let organizationId = '';
    let labId: string | null = null;
    let teamScope: ReturnType<typeof resolveMedicalLabTeamAccessScope> = { kind: 'denied' };

    if (isPlatformTarget) {
      const organization = await prisma.organization.findFirst({
        where: {
          id: requestedOrganizationId,
          type: 'LABORATORY',
          originalType: 'Laboratory',
          archivedAt: null,
        },
        select: { id: true, originalId: true, settings: true },
      });
      const settings = organization?.settings && typeof organization.settings === 'object' && !Array.isArray(organization.settings)
        ? organization.settings as Record<string, unknown>
        : {};
      if (!organization?.originalId || String(settings.laboratoryType || settings.selfServiceType || '').trim().toUpperCase() !== 'MEDICAL_LAB') {
        return res.status(404).json({ ok: false, error: 'Медицинская лаборатория не найдена' } satisfies ApiResponse);
      }
      const activeLaboratory = await prisma.laboratory.findFirst({
        where: { id: organization.originalId, active: true },
        select: { id: true },
      });
      if (!activeLaboratory) return res.status(404).json({ ok: false, error: 'Медицинская лаборатория не найдена' } satisfies ApiResponse);
      organizationId = organization.id;
      labId = activeLaboratory.id;
      teamScope = { kind: 'organization' };
    } else {
      if (requestedOrganizationId && requestedOrganizationId !== String(req.user?.organizationId || '').trim()) {
        return res.status(403).json({ ok: false, error: 'Запрошенная организация не совпадает с активным контекстом' } satisfies ApiResponse);
      }
      labId = await resolveLaboratoryScopeId(req.user);
      organizationId = String(req.user?.organizationId || '').trim();
      const roleKeys = await resolveMedicalLabRoleKeys(req.user);
      const permissionPolicy = organizationId && req.user?.id
        ? await resolveUserPermissionPolicy(req.user.id, organizationId)
        : { permissions: [], denied: [] };
      if (
        !labId
        || !medicalLabRoleAllows(roleKeys, 'staff.read')
        || !permissionPolicy.permissions.includes('staff.read')
        || permissionPolicy.denied.includes('staff.read')
      ) {
        return res.status(403).json({ ok: false, error: 'Состав команды доступен сотрудникам с эффективным правом staff.read' } satisfies ApiResponse);
      }

      const activeBranchId = await resolveActiveMedicalLabBranchId(req.user, labId);
      teamScope = resolveMedicalLabTeamAccessScope(roleKeys, activeBranchId);
      if (teamScope.kind === 'denied') {
        return res.status(403).json({ ok: false, error: 'Состав команды доступен только владельцу, администратору или управляющему филиала с активным филиалом' } satisfies ApiResponse);
      }
    }

    if (!labId || !organizationId) return res.status(404).json({ ok: false, error: 'Медицинская лаборатория не найдена' } satisfies ApiResponse);
    const members = await prisma.laboratoryMember.findMany({
      where: { labId },
      include: {
        user: {
          select: { id: true, firstName: true, lastName: true, email: true, avatar: true },
        },
      },
    });
    let visibleMembers = members;
    if (!isPlatformTarget && teamScope.kind === 'branch') {
      const organizationId = String(req.user?.organizationId || '').trim();
      if (!organizationId) {
        return res.status(403).json({ ok: false, error: 'Не найден активный контекст организации лаборатории' } satisfies ApiResponse);
      }
      const branchPeople = await prisma.person.findMany({
        where: {
          organizationId,
          userId: { in: members.map((member) => member.userId) },
          branchMemberships: {
            some: {
              branchId: teamScope.branchId,
              active: true,
              branch: { is: { active: true, organizationId } },
            },
          },
        },
        select: { userId: true },
      });
      const allowedUserIds = new Set(
        branchPeople.map((person) => person.userId).filter((userId): userId is string => Boolean(userId)),
      );
      visibleMembers = members.filter((member) => allowedUserIds.has(member.userId));
    }

    const visibleUserIds = visibleMembers.map((member) => member.userId).filter(Boolean);
    const canonicalAssignedUserIds = new Set<string>();
    const canonicalOwnerUserIds = new Set<string>();
    if (organizationId && visibleUserIds.length) {
      const canonicalAssignments = await prisma.personRole.findMany({
        where: {
          person: { organizationId, userId: { in: visibleUserIds } },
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
          && isPartnerOrganizationOwnerRole(assignment.role.key, 'MEDICAL_LAB')
        ) {
          canonicalOwnerUserIds.add(userId);
        }
      }
    }

    return res.json({
      ok: true,
      data: visibleMembers.map((member) => ({
        id: member.userId,
        userId: member.userId,
        role: member.role,
        isOwner: canonicalAssignedUserIds.has(member.userId)
          ? canonicalOwnerUserIds.has(member.userId)
          : String(member.role).toLowerCase() === 'owner',
        firstName: member.user.firstName,
        lastName: member.user.lastName,
        email: member.user.email,
        avatar: member.user.avatar,
      })),
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] team read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить команду медицинской лаборатории' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.get('/assignment-candidates', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    const roleValue = String(req.query.role || '').trim().toLowerCase();
    if (!labId || !req.user?.organizationId || !(await canManageMedicalLabOrderAssignments(req.user))) {
      return res.status(403).json({ ok: false, error: 'Назначать специалистов могут только уполномоченные сотрудники лаборатории' } satisfies ApiResponse);
    }
    if (!isMedicalLabAssignmentRole(roleValue)) {
      return res.status(400).json({ ok: false, error: 'Укажите роль validator или doctor' } satisfies ApiResponse);
    }
    const organization = await prisma.organization.findFirst({
      where: {
        id: String(req.user.organizationId),
        type: 'LABORATORY',
        originalId: labId,
        archivedAt: null,
      },
      select: { id: true },
    });
    if (!organization) return res.status(403).json({ ok: false, error: 'Активный контекст лаборатории не подтверждён' } satisfies ApiResponse);

    const roleKey = roleValue === 'validator' ? 'medical_lab_validator' : 'medical_lab_doctor';
    const personRoles = await prisma.personRole.findMany({
      where: {
        scopeType: 'organization',
        scopeId: organization.id,
        role: { key: roleKey },
        person: { organizationId: organization.id, userId: { not: null } },
      },
      select: { person: { select: { userId: true } } },
    });
    const userIds = Array.from(new Set(personRoles.map((row) => row.person.userId).filter((id): id is string => Boolean(id))));
    const users = userIds.length
      ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, firstName: true, lastName: true },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      })
      : [];
    return res.json({
      ok: true,
      data: users.map((user) => ({ userId: user.id, firstName: user.firstName, lastName: user.lastName, role: roleValue })),
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] assignment candidates read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить список специалистов для назначения' } satisfies ApiResponse);
  }
});

async function canAccessOrder(user: AuthRequest['user'], order: OrderRow, write = false): Promise<boolean> {
  if (user?.role === 'SUPERADMIN') return true;

  // Laboratory work access is derived from the canonical role scope, not from
  // laboratory membership alone. Branch roles and assigned specialists fail
  // closed when their branch/work-item assignment is absent or revoked.
  if (String(user?.organizationType || '').toUpperCase() === 'LABORATORY') {
    if (!user?.id || !order.labId || (await resolveLaboratoryScopeId(user)) !== order.labId) return false;
    const roleKeys = await resolveMedicalLabRoleKeys(user);
    const permissionPolicy = await resolveUserPermissionPolicy(user.id, String(user.organizationId || ''));
    if (!medicalLabEffectiveCapabilities(roleKeys, permissionPolicy).includes('order.read')) return false;
    const activeBranchId = await resolveActiveMedicalLabBranchId(user, order.labId);
    const scope = resolveMedicalLabOrderAccessScope(roleKeys, activeBranchId);

    if (scope.kind === 'organization') return true;
    if (scope.kind === 'branch') return order.laboratoryBranchId === scope.branchId;
    if (scope.kind === 'assigned') {
      return hasMedicalLabOrderAssignment(order.id, order.labId, user.id, scope.assignmentRoles, write);
    }
    return false;
  }

  // Direct-origin orders have no clinic tenant. They remain visible only to the
  // exact laboratory context above; a clinic membership must never grant access.
  if (!order.clinicId || !user?.id || user.clinicId !== order.clinicId) return false;
  const access = await resolveClinicBranchAccess({
    userId: user.id,
    clinicId: order.clinicId || undefined,
    organizationId: user.organizationId,
    role: String(user.role || ''),
    requestedBranchId: user.branchId,
  });
  if (!access || !order.patientId) return false;

  // With no branch selected, only a verified organization role may use the
  // full active branch allow-list. A selected context narrows every role to
  // that exact branch; ambiguous or revoked assignments fail closed.
  const organizationWide = access.roleScope === 'ORGANIZATION' && access.branchId === null;
  const branchIds = access.branchId
    ? [access.branchId]
    : access.allowedBranchIds;
  if (!organizationWide && !branchIds.length) return false;

  const patient = await prisma.patient.findFirst({
    where: {
      id: order.patientId,
      clinicId: order.clinicId || undefined,
    },
    select: { id: true, branchId: true },
  });
  if (!patient) return false;

  // New orders keep the originating clinic branch even if the patient is later
  // transferred. Only historical orders without a branch snapshot fall back
  // to the patient's current branch.
  const orderBranchId = order.clinicBranchId || patient.branchId;
  return organizationWide || Boolean(orderBranchId && branchIds.includes(orderBranchId));
}

medicalLabLifecycleRouter.post('/orders/:id/assignments', async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    const labId = await resolveLaboratoryScopeId(req.user);
    if (!labId || !order.labId || order.labId !== labId || !(await canAccessOrder(req.user!, order, true))) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к направлению в активной лаборатории' } satisfies ApiResponse);
    }
    if (!(await requireMedicalLabCapability(req.user, 'order.assign'))) {
      return res.status(403).json({ ok: false, error: 'Назначать валидаторов и врачей может только сотрудник с эффективным правом order.assign в активной лаборатории' } satisfies ApiResponse);
    }

    const assignmentRole = String(req.body?.role || '').trim().toLowerCase();
    if (!isMedicalLabAssignmentRole(assignmentRole)) {
      return res.status(400).json({ ok: false, error: 'Допустимые роли назначения: validator или doctor' } satisfies ApiResponse);
    }
    const assigneeUserId = String(req.body?.assigneeUserId || '').trim();
    if (!assigneeUserId) return res.status(400).json({ ok: false, error: 'Укажите сотрудника для назначения' } satisfies ApiResponse);
    const note = String(req.body?.note || '').trim().slice(0, 500) || null;
    const expectedRoleKey = assignmentRole === 'validator' ? 'medical_lab_validator' : 'medical_lab_doctor';
    const organizationId = String(req.user?.organizationId || '');
    if (!organizationId) return res.status(403).json({ ok: false, error: 'Нет подтверждённого контекста организации лаборатории' } satisfies ApiResponse);
    const organization = await prisma.organization.findFirst({
      where: { id: organizationId, type: 'LABORATORY', originalId: labId, archivedAt: null },
      select: { id: true },
    });
    if (!organization) return res.status(403).json({ ok: false, error: 'Активный контекст лаборатории не подтверждён' } satisfies ApiResponse);

    const targetRole = await prisma.personRole.findFirst({
      where: {
        scopeType: 'organization',
        scopeId: organization.id,
        role: { key: expectedRoleKey },
        person: { organizationId: organization.id, userId: assigneeUserId },
      },
      select: { id: true },
    });
    if (!targetRole) {
      return res.status(400).json({ ok: false, error: 'Выбранный сотрудник не имеет соответствующей роли в этой лаборатории', code: 'MEDICAL_LAB_ASSIGNMENT_ROLE_MISMATCH' } satisfies ApiResponse);
    }

    if (assignmentRole === 'validator') {
      const qualityControl = jsonObject(jsonObject(order.metadata).qualityControl);
      if (order.status !== 'result_ready' || qualityControl.decision !== 'passed' || !qualityControl.performedByUserId) {
        return res.status(409).json({ ok: false, error: 'Валидатора можно назначить только после успешного независимого QC', code: 'MEDICAL_LAB_QC_REQUIRED' } satisfies ApiResponse);
      }
      if (String(qualityControl.performedByUserId) === assigneeUserId) {
        return res.status(409).json({ ok: false, error: 'Сотрудник, выполнивший QC, не может валидировать тот же результат', code: 'MEDICAL_LAB_VALIDATOR_SELF_QC' } satisfies ApiResponse);
      }
      const authoredResult = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "id" FROM "medical_lab_order_tests"
          WHERE "orderId"=$1 AND "metadata" ->> 'resultEnteredByUserId' = $2
          LIMIT 1`,
        order.id, assigneeUserId,
      );
      if (authoredResult.length) {
        return res.status(409).json({
          ok: false,
          error: 'Валидатор не может быть назначен на результат, который он сам ввёл',
          code: 'MEDICAL_LAB_VALIDATOR_SELF_AUTHORED_RESULT',
        } satisfies ApiResponse);
      }
    } else if (order.status !== 'verified' || String(order.interpretation || '').trim()) {
      return res.status(409).json({ ok: false, error: 'Врача можно назначить только на проверенный результат, ожидающий интерпретации', code: 'MEDICAL_LAB_INTERPRETATION_NOT_PENDING' } satisfies ApiResponse);
    }

    let assignment: Record<string, unknown> | null = null;
    let assignmentChanged = false;
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ status: string; labId: string | null; metadata: unknown; interpretation: string | null; laboratoryBranchId: string | null }>>(
        'SELECT "status","labId","metadata","interpretation","laboratoryBranchId" FROM "medical_lab_orders" WHERE "id"=$1 FOR UPDATE',
        order.id,
      );
      if (!locked[0] || locked[0].labId !== labId) throw new Error('Направление больше не относится к активной лаборатории');
      if (assignmentRole === 'validator') {
        const qc = jsonObject(jsonObject(locked[0].metadata).qualityControl);
        if (locked[0].status !== 'result_ready' || qc.decision !== 'passed' || !qc.performedByUserId) {
          throw new Error('QC изменился. Обновите направление перед назначением валидатора.');
        }
        if (String(qc.performedByUserId) === assigneeUserId) {
          throw new Error('Валидатор не может быть назначен на результат, который он сам проверял в рамках QC.');
        }
        const lockedAuthoredResults = await tx.$queryRawUnsafe<Array<{ id: string }>>(
          `SELECT "id" FROM "medical_lab_order_tests"
            WHERE "orderId"=$1 AND "metadata" ->> 'resultEnteredByUserId' = $2
            LIMIT 1`,
          order.id, assigneeUserId,
        );
        if (lockedAuthoredResults.length) {
          throw new Error('Валидатор не может быть назначен на результат, который он сам ввёл.');
        }
      } else if (locked[0].status !== 'verified' || String(locked[0].interpretation || '').trim()) {
        throw new Error('Этап интерпретации уже завершён или больше не ожидает назначения.');
      }

      const current = await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT * FROM "medical_lab_order_assignments"
          WHERE "orderId"=$1 AND "labId"=$2 AND "assignmentRole"=$3 AND "status"='active'
          FOR UPDATE`,
        order.id, labId, assignmentRole,
      );
      if (current[0]?.assigneeUserId === assigneeUserId) {
        assignment = current[0];
        return;
      }
      if (current.length) {
        await tx.$executeRawUnsafe(
          `UPDATE "medical_lab_order_assignments"
              SET "status"='revoked',"revokedAt"=CURRENT_TIMESTAMP,"revokedByUserId"=$1,"updatedAt"=CURRENT_TIMESTAMP
            WHERE "id"=$2 AND "status"='active'`,
          req.user!.id, current[0].id,
        );
      }
      const rows = await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `INSERT INTO "medical_lab_order_assignments"
          ("id","orderId","labId","assignmentRole","assigneeUserId","assignedByUserId","status","note","assignedAt","createdAt","updatedAt")
          VALUES ($1,$2,$3,$4,$5,$6,'active',$7,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
          RETURNING *`,
        uid(), order.id, labId, assignmentRole, assigneeUserId, req.user!.id, note,
      );
      assignment = rows[0] || null;
      if (assignment) {
        assignmentChanged = true;
        await writeAuditLog({
          userId: req.user!.id,
          clinicId: order.clinicId || undefined,
          action: 'MEDICAL_LAB_ORDER_ASSIGNED',
          entity: 'medical_lab_order',
          entityId: order.id,
          details: { assignmentId: assignment.id, assignmentRole, assigneeUserId },
        }, tx);
      }
    });

    if (!assignment) return res.status(500).json({ ok: false, error: 'Не удалось сохранить назначение' } satisfies ApiResponse);
    if (assignmentChanged) {
      publish('medicalLabOrder.assigned', { orderId: order.id, labId, assignmentRole, assigneeUserId, assignedByUserId: req.user!.id });
    }
    return res.status(201).json({ ok: true, data: assignment } satisfies ApiResponse);
  } catch (error: any) {
    const message = String(error?.message || 'Не удалось назначить специалиста');
    return res.status(/уже не относится|QC изменился|Этап интерпретации|Валидатор не может быть назначен/i.test(message) ? 409 : 400)
      .json({ ok: false, error: message } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.post('/orders/:id/assignments/:assignmentId/revoke', async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    const labId = await resolveLaboratoryScopeId(req.user);
    if (!labId || !order.labId || order.labId !== labId || !(await canAccessOrder(req.user!, order, true))
      || !(await canManageMedicalLabOrderAssignments(req.user))) {
      return res.status(403).json({ ok: false, error: 'Нет права снимать назначения в этом контексте лаборатории' } satisfies ApiResponse);
    }
    const note = String(req.body?.note || '').trim().slice(0, 500) || null;
    const rows = await prisma.$transaction(async (tx) => {
      const lockedOrders = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "id" FROM "medical_lab_orders" WHERE "id"=$1 AND "labId"=$2 FOR UPDATE`,
        order.id, labId,
      );
      if (!lockedOrders[0]) return [];
      const changed = await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `UPDATE "medical_lab_order_assignments"
            SET "status"='revoked',"revokedAt"=CURRENT_TIMESTAMP,"revokedByUserId"=$1,"note"=COALESCE($2,"note"),"updatedAt"=CURRENT_TIMESTAMP
          WHERE "id"=$3 AND "orderId"=$4 AND "labId"=$5 AND "status"='active'
          RETURNING *`,
        req.user!.id, note, req.params.assignmentId, order.id, labId,
      );
      if (changed[0]) {
        await writeAuditLog({
          userId: req.user!.id,
          clinicId: order.clinicId || undefined,
          action: 'MEDICAL_LAB_ORDER_ASSIGNMENT_REVOKED',
          entity: 'medical_lab_order',
          entityId: order.id,
          details: { assignmentId: req.params.assignmentId, assignmentRole: changed[0].assignmentRole, assigneeUserId: changed[0].assigneeUserId },
        }, tx);
      }
      return changed;
    });
    if (!rows[0]) return res.status(404).json({ ok: false, error: 'Активное назначение не найдено' } satisfies ApiResponse);
    publish('medicalLabOrder.assignment_revoked', { orderId: order.id, labId, assignmentId: req.params.assignmentId, userId: req.user!.id });
    return res.json({ ok: true, data: rows[0] } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] order assignment revoke failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось снять назначение' } satisfies ApiResponse);
  }
});

async function recordEvent(orderId: string, clinicId: string | null, fromStatus: string | null, toStatus: string, userId: string, note?: string) {
  await prisma.$executeRawUnsafe(`INSERT INTO "medical_lab_events" ("id","orderId","clinicId","fromStatus","toStatus","note","actorUserId","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,CURRENT_TIMESTAMP)`, uid(), orderId, clinicId, fromStatus, toStatus, note ?? null, userId);
}

function parseMedicalLabCashRegisterRange(req: AuthRequest): { from: Date; to: Date } | null {
  const to = typeof req.query.to === 'string' ? new Date(req.query.to) : new Date();
  const from = typeof req.query.from === 'string' ? new Date(req.query.from) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) return null;
  if (to.getTime() - from.getTime() > 93 * 24 * 60 * 60 * 1000) return null;
  return { from, to };
}

medicalLabLifecycleRouter.get('/cash-register', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    const roleKeys = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = labId ? await resolveActiveMedicalLabBranchId(req.user, labId) : null;
    const financeScope = resolveMedicalLabFinanceAccessScope(roleKeys, activeBranchId);
    if (!labId || financeScope.kind === 'denied' || !(await requireMedicalLabCapability(req.user, 'finance.read'))) {
      return res.status(403).json({ ok: false, error: 'Кассовый журнал требует финансового доступа к активной организации или филиалу лаборатории' } satisfies ApiResponse);
    }

    const period = parseMedicalLabCashRegisterRange(req);
    if (!period) return res.status(400).json({ ok: false, error: 'Укажите корректный период не более 93 дней' } satisfies ApiResponse);

    // Settled partner-economics transactions form the expected side of the
    // reconciliation. They are written atomically with successful gateway
    // confirmation and contain the paymentId, branchId and immutable gross.
    const economicsWhere: Prisma.TransactionWhereInput = {
      type: 'partner_economics',
      status: 'completed',
      refType: 'MEDICAL_ANALYSIS',
      createdAt: { gte: period.from, lt: period.to },
      AND: [
        { meta: { path: ['partnerId'], equals: labId } },
        ...(financeScope.kind === 'branch'
          ? [{ meta: { path: ['branchId'], equals: financeScope.branchId } }]
          : []),
      ],
    };
    const [economicsRows, totalEconomicsRows] = await Promise.all([
      prisma.transaction.findMany({
        where: economicsWhere,
        select: { id: true, amount: true, refId: true, meta: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 1001,
      }),
      prisma.transaction.count({ where: economicsWhere }),
    ]);

    const scopedEconomicsRows = economicsRows.filter((row) => {
      const meta = (row.meta || {}) as Record<string, unknown>;
      return meta.partnerId === labId
        && (financeScope.kind !== 'branch' || meta.branchId === financeScope.branchId);
    });
    const linkedPaymentIds = [...new Set(scopedEconomicsRows
      .map((row) => String(((row.meta || {}) as Record<string, unknown>).paymentId || '').trim())
      .filter(Boolean))];

    // Include both (a) payments linked to settlements in the selected period,
    // even when the pending QR itself was created earlier, and (b) unlinked
    // paid rows created in the period, so orphan records are also visible.
    const paymentWhere: Prisma.PaymentWhereInput = {
      domain: 'medical_lab',
      sellerType: 'LABORATORY',
      sellerId: labId,
      refType: 'medical_lab_order',
      status: 'paid',
      ...(financeScope.kind === 'branch'
        ? { meta: { path: ['branchId'], equals: financeScope.branchId } }
        : {}),
      OR: [
        ...(linkedPaymentIds.length ? [{ id: { in: linkedPaymentIds } }] : []),
        { createdAt: { gte: period.from, lt: period.to } },
      ],
    };
    const [paymentRows, totalPaymentRows] = await Promise.all([
      prisma.payment.findMany({
        where: paymentWhere,
        select: { id: true, refId: true, provider: true, amount: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 1001,
      }),
      prisma.payment.count({ where: paymentWhere }),
    ]);

    const operations = scopedEconomicsRows.map((row) => {
      const meta = (row.meta || {}) as Record<string, unknown>;
      return {
        id: row.id,
        paymentId: typeof meta.paymentId === 'string' && meta.paymentId.trim() ? meta.paymentId : null,
        grossAmountMinor: row.amount,
        branchId: typeof meta.branchId === 'string' ? meta.branchId : null,
      };
    });
    const reconciliation = reconcileMedicalLabCashRegister(
      operations,
      paymentRows.map((payment) => ({
        id: payment.id,
        refId: payment.refId,
        provider: payment.provider,
        amount: payment.amount,
        createdAt: payment.createdAt,
      })),
    );

    return res.json({
      ok: true,
      data: {
        scope: financeScope,
        period,
        records: paymentRows.slice(0, 50).map((payment) => ({
          id: payment.id,
          orderId: payment.refId,
          provider: payment.provider,
          amountMinor: payment.amount.toString(),
          createdAt: payment.createdAt,
        })),
        reconciliation: {
          ...reconciliation,
          complete: totalPaymentRows <= 1000 && totalEconomicsRows <= 1000,
          totalPaymentRows,
          totalSettledOperations: totalEconomicsRows,
        },
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] cash register read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить кассовый журнал медицинской лаборатории' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.get('/finance', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    const roleKeys = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = labId ? await resolveActiveMedicalLabBranchId(req.user, labId) : null;
    const financeScope = resolveMedicalLabFinanceAccessScope(roleKeys, activeBranchId);
    if (!labId || financeScope.kind === 'denied' || !(await requireMedicalLabCapability(req.user, 'finance.read'))) {
      return res.status(403).json({ ok: false, error: 'Финансы доступны только уполномоченным сотрудникам активной лаборатории или филиала' } satisfies ApiResponse);
    }

    const economics = await getPartnerEconomicsTransparency({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: labId,
      ...(financeScope.kind === 'branch' ? { branchId: financeScope.branchId } : {}),
    });

    if (financeScope.kind === 'branch') {
      return res.json({
        ok: true,
        data: serializeBigInt({
          scope: financeScope,
          wallet: null,
          availableBalanceMinor: null,
          canRequestPayout: false,
          payouts: [],
          economics: {
            period: economics.period,
            totals: economics.totals,
            rows: economics.rows.slice(0, 50),
            discrepancies: economics.discrepancies,
          },
        }),
      } satisfies ApiResponse);
    }

    const wallet = await getOrCreateWallet('PARTNER', labId);
    const [available, payouts] = await Promise.all([
      availableBalanceMinor(wallet.id),
      prisma.payout.findMany({
        where: { walletId: wallet.id },
        select: { id: true, amount: true, status: true, createdAt: true, updatedAt: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    return res.json({
      ok: true,
      data: serializeBigInt({
        scope: financeScope,
        wallet,
        availableBalanceMinor: available,
        canRequestPayout: await requireMedicalLabCapability(req.user, 'finance.manage'),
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
    console.error('[medical-lab] finance read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить финансы медицинской лаборатории' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.post('/payouts', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    const roleKeys = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = labId ? await resolveActiveMedicalLabBranchId(req.user, labId) : null;
    const financeScope = resolveMedicalLabFinanceAccessScope(roleKeys, activeBranchId);
    if (!labId || financeScope.kind !== 'organization' || !(await requireMedicalLabCapability(req.user, 'finance.manage'))) {
      return res.status(403).json({ ok: false, error: 'Запрашивать общую выплату могут только финансовые и руководящие роли организации медицинской лаборатории' } satisfies ApiResponse);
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
        const created = await requestPayout({ ownerType: 'PARTNER', ownerId: labId, amountMinor, idempotencyKey: req.get('Idempotency-Key') || undefined }, tx);
        await writeAuditLog({
          action: 'MEDICAL_LAB_PAYOUT_REQUESTED',
          entity: 'payout',
          entityId: created.id,
          details: { laboratoryId: labId, amountMinor: created.amount.toString() },
          userId: req.user!.id,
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
    console.error('[medical-lab] payout request failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось создать запрос на выплату' } satisfies ApiResponse);
  }
});

function parseMedicalPartnerFinanceDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function resolveMedicalLabFinanceBranchId(labId: string, organizationId: string, value: unknown): Promise<string | null | undefined> {
  if (value === undefined || value === null || value === '') return null;
  const branchId = String(value).trim();
  if (!branchId) return null;
  const branch = await prisma.branch.findFirst({
    where: { id: branchId, organizationId, active: true },
    select: { id: true },
  });
  return branch?.id;
}

medicalLabLifecycleRouter.get('/finance/ledger', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    const roleKeys = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = labId ? await resolveActiveMedicalLabBranchId(req.user, labId) : null;
    const financeScope = resolveMedicalLabFinanceAccessScope(roleKeys, activeBranchId);
    if (!labId || financeScope.kind === 'denied' || !(await requireMedicalLabCapability(req.user, 'finance.read'))) {
      return res.status(403).json({ ok: false, error: 'Финансовый журнал требует права finance.read' } satisfies ApiResponse);
    }
    const from = req.query.from ? parseMedicalPartnerFinanceDate(req.query.from) : undefined;
    const to = req.query.to ? parseMedicalPartnerFinanceDate(req.query.to) : undefined;
    if ((req.query.from && !from) || (req.query.to && !to) || (from && to && from >= to)) {
      return res.status(400).json({ ok: false, error: 'Некорректный период финансового журнала' } satisfies ApiResponse);
    }
    const branchId = financeScope.kind === 'branch'
      ? financeScope.branchId
      : await resolveMedicalLabFinanceBranchId(labId, String(req.user?.organizationId || ''), req.query.branchId);
    if (financeScope.kind === 'organization' && req.query.branchId && !branchId) {
      return res.status(404).json({ ok: false, error: 'Филиал не принадлежит активной медицинской лаборатории' } satisfies ApiResponse);
    }
    const filter = { vertical: 'MEDICAL_ANALYSIS' as const, partnerId: labId, branchId: branchId || undefined, from: from || undefined, to: to || undefined };
    const [rows, reconciliation] = await Promise.all([
      getPartnerFinanceLedgerRows(filter),
      reconcilePartnerFinance(filter),
    ]);
    const branchPresentation = await buildPartnerFinanceBranchPresentation({
      organizationId: String(req.user?.organizationId || labId),
      allowedBranchId: financeScope.kind === 'branch' ? branchId : undefined,
      transactions: rows.map((row) => ({ type: row.type, amount: BigInt(row.amount), meta: row.meta })),
    });
    return res.json({
      ok: true,
      data: {
        scope: financeScope,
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
    console.error('[medical-lab] finance ledger read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить финансовый журнал медицинской лаборатории' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.post('/finance/refunds', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    const roleKeys = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = labId ? await resolveActiveMedicalLabBranchId(req.user, labId) : null;
    const financeScope = resolveMedicalLabFinanceAccessScope(roleKeys, activeBranchId);
    if (!labId || financeScope.kind === 'denied' || !(await requireMedicalLabCapability(req.user, 'finance.manage'))) {
      return res.status(403).json({ ok: false, error: 'Возврат требует права finance.manage в активной области лаборатории' } satisfies ApiResponse);
    }
    const operationId = String(req.body?.operationId || '').trim();
    if (!operationId) return res.status(400).json({ ok: false, error: 'Укажите исходную операцию' } satisfies ApiResponse);
    const source = await prisma.transaction.findFirst({
      where: { type: 'partner_economics', refType: 'MEDICAL_ANALYSIS', refId: operationId },
      select: { meta: true },
    });
    const meta = (source?.meta || {}) as Record<string, unknown>;
    if (!source || meta.partnerId !== labId) return res.status(404).json({ ok: false, error: 'Исходная операция лаборатории не найдена' } satisfies ApiResponse);
    const sourceBranchId = typeof meta.branchId === 'string' ? meta.branchId : null;
    if (financeScope.kind === 'branch' && sourceBranchId !== financeScope.branchId) {
      return res.status(404).json({ ok: false, error: 'Операция не найдена в активном филиале' } satisfies ApiResponse);
    }
    let amountMinor: bigint;
    try {
      amountMinor = req.body?.amountMinor !== undefined ? BigInt(String(req.body.amountMinor)) : parseTengeToMinor(req.body?.amount);
    } catch {
      return res.status(400).json({ ok: false, error: 'Некорректная сумма возврата' } satisfies ApiResponse);
    }
    const result = await prisma.$transaction(async (tx) => {
      const refund = await recordPartnerRefund({
        vertical: 'MEDICAL_ANALYSIS', partnerId: labId, operationId, amountMinor,
        reason: String(req.body?.reason || ''), externalReference: String(req.body?.externalReference || ''),
        idempotencyKey: String(req.body?.idempotencyKey || ''), actorUserId: req.user!.id,
      }, tx);
      await writeAuditLog({
        action: 'MEDICAL_LAB_PARTNER_REFUND_RECORDED',
        entity: 'transaction',
        entityId: refund.id,
        details: { laboratoryId: labId, operationId, branchId: sourceBranchId, amountMinor: amountMinor.toString() },
        userId: req.user!.id,
      }, tx);
      return refund;
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(result) } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof PartnerFinanceError) return res.status(['REFUND_LIMIT', 'PERIOD_CLOSED', 'IDEMPOTENCY_CONFLICT'].includes(error.code) ? 409 : 400).json({ ok: false, error: error.message, code: error.code } satisfies ApiResponse);
    console.error('[medical-lab] partner refund failed', safeErrorKind(error));
    return res.status(400).json({ ok: false, error: error instanceof Error ? error.message : 'Не удалось провести возврат' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.get('/finance/period-closes', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    const roleKeys = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = labId ? await resolveActiveMedicalLabBranchId(req.user, labId) : null;
    const financeScope = resolveMedicalLabFinanceAccessScope(roleKeys, activeBranchId);
    if (!labId || financeScope.kind === 'denied' || !(await requireMedicalLabCapability(req.user, 'finance.read'))) {
      return res.status(403).json({ ok: false, error: 'История закрытия требует права finance.read' } satisfies ApiResponse);
    }
    const branchId = financeScope.kind === 'branch'
      ? financeScope.branchId
      : await resolveMedicalLabFinanceBranchId(labId, String(req.user?.organizationId || ''), req.query.branchId);
    if (financeScope.kind === 'organization' && req.query.branchId && !branchId) {
      return res.status(404).json({ ok: false, error: 'Филиал не принадлежит активной медицинской лаборатории' } satisfies ApiResponse);
    }
    const closes = await listPartnerFinancePeriodCloses({ vertical: 'MEDICAL_ANALYSIS', partnerId: labId, branchId });
    return res.json({ ok: true, data: serializeBigInt(closes) } satisfies ApiResponse);
  } catch (error) {
    console.error('[medical-lab] period close list failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить закрытые периоды' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.post('/finance/period-closes', async (req: AuthRequest, res) => {
  try {
    const labId = await resolveLaboratoryScopeId(req.user);
    const roleKeys = await resolveMedicalLabRoleKeys(req.user);
    const activeBranchId = labId ? await resolveActiveMedicalLabBranchId(req.user, labId) : null;
    const financeScope = resolveMedicalLabFinanceAccessScope(roleKeys, activeBranchId);
    if (!labId || financeScope.kind === 'denied' || !(await requireMedicalLabCapability(req.user, 'finance.manage'))) {
      return res.status(403).json({ ok: false, error: 'Закрытие периода требует права finance.manage' } satisfies ApiResponse);
    }
    const periodStart = parseMedicalPartnerFinanceDate(req.body?.periodStart);
    const periodEnd = parseMedicalPartnerFinanceDate(req.body?.periodEnd);
    if (!periodStart || !periodEnd) return res.status(400).json({ ok: false, error: 'Укажите начало и конец периода' } satisfies ApiResponse);
    const branchId = financeScope.kind === 'branch'
      ? financeScope.branchId
      : await resolveMedicalLabFinanceBranchId(labId, String(req.user?.organizationId || ''), req.body?.branchId);
    if (financeScope.kind === 'organization' && req.body?.branchId && !branchId) {
      return res.status(404).json({ ok: false, error: 'Филиал не принадлежит активной медицинской лаборатории' } satisfies ApiResponse);
    }
    const close = await prisma.$transaction(async (tx) => {
      const result = await closePartnerFinancePeriod({
        vertical: 'MEDICAL_ANALYSIS', partnerId: labId, branchId,
        periodStart, periodEnd, actorUserId: req.user!.id,
      }, tx);
      await writeAuditLog({
        action: 'MEDICAL_LAB_PARTNER_PERIOD_CLOSED',
        entity: 'partner_finance_period_close',
        entityId: result.id,
        details: { laboratoryId: labId, branchId, periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString(), snapshotHash: result.snapshotHash },
        userId: req.user!.id,
      }, tx);
      return result;
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(close) } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof PartnerFinanceError) return res.status((error.code === 'PERIOD_NOT_ELAPSED' || error.code === 'CLOSE_CONFLICT') ? 409 : 400).json({ ok: false, error: error.message, code: error.code } satisfies ApiResponse);
    console.error('[medical-lab] period close failed', safeErrorKind(error));
    return res.status(400).json({ ok: false, error: error instanceof Error ? error.message : 'Не удалось закрыть период' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.get('/orders', requireMedicalLabOrderReadContext, async (req: AuthRequest, res) => {
  try {
    const patientId = typeof req.query.patientId === 'string' ? req.query.patientId : null;
    const caseId = typeof req.query.caseId === 'string' ? req.query.caseId : null;
    const status = typeof req.query.status === 'string' ? req.query.status : null;
    const where: string[] = [];
    const args: unknown[] = [];

    // Organization context takes precedence over any legacy clinicId carried
    // by the authentication payload. Medical-lab staff must never fall back to
    // clinic scoping for their own laboratory orders.
    if (String(req.user?.organizationType || '').toUpperCase() === 'LABORATORY') {
      const labId = await resolveLaboratoryScopeId(req.user);
      if (!labId) return res.status(403).json({ ok: false, error: 'Медицинская лаборатория не привязана к рабочему контексту' } satisfies ApiResponse);
      args.push(labId); where.push(`o."labId" = $1`);

      const roleKeys = await resolveMedicalLabRoleKeys(req.user);
      if (!(await requireMedicalLabCapability(req.user, 'order.read'))) {
        return res.status(403).json({ ok: false, error: 'Просмотр заказов требует эффективного права lab.read в активной лаборатории' } satisfies ApiResponse);
      }
      const activeBranchId = await resolveActiveMedicalLabBranchId(req.user, labId);
      const scope = resolveMedicalLabOrderAccessScope(roleKeys, activeBranchId);
      if (scope.kind === 'denied') {
        return res.status(403).json({ ok: false, error: 'Для этой роли нет доступа к операционным направлениям лаборатории' } satisfies ApiResponse);
      }
      if (scope.kind === 'branch') {
        args.push(scope.branchId);
        where.push(`o."laboratoryBranchId" = $${args.length}`);
      } else if (scope.kind === 'assigned') {
        args.push(req.user!.id);
        const assigneeParameter = args.length;
        args.push(scope.assignmentRoles);
        const rolesParameter = args.length;
        where.push(
          `EXISTS (
            SELECT 1
              FROM "medical_lab_order_assignments" assignment
             WHERE assignment."orderId" = o."id"
               AND assignment."labId" = o."labId"
               AND assignment."assigneeUserId" = $${assigneeParameter}
               AND assignment."assignmentRole" = ANY($${rolesParameter}::text[])
               AND assignment."status" = 'active'
          )`,
        );
        if (scope.assignmentRoles.includes('validator')) {
          where.push(
            `NOT EXISTS (
              SELECT 1
                FROM "medical_lab_order_tests" authored_test
               WHERE authored_test."orderId" = o."id"
                 AND authored_test."metadata" ->> 'resultEnteredByUserId' = $${assigneeParameter}
            )`,
          );
        }
      }
    } else if (req.user?.clinicId) {
      const clinicId = req.user.clinicId;
      args.push(clinicId);
      where.push(`o."clinicId" = $1`);
      const requestedBranchId = String(req.user.branchId || req.user.assignedBranchId || '').trim();

      if (req.user.role === 'SUPERADMIN') {
        // Super Admin may inspect the selected clinic context, but a selected
        // branch is still verified against that exact clinic and live status.
        if (requestedBranchId) {
          const visibleBranch = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
            `SELECT branch."id"
               FROM "branches" AS branch
               LEFT JOIN "organizations" AS organization ON organization."id" = branch."organization_id"
              WHERE branch."id" = $1
                AND branch."active" = true
                AND (
                  branch."clinic_id" = $2
                  OR (organization."type" = 'CLINIC' AND organization."originalType" = 'Clinic'
                      AND organization."originalId" = $2 AND organization."archivedAt" IS NULL)
                )
              LIMIT 1`,
            requestedBranchId,
            clinicId,
          );
          if (!visibleBranch.length) {
            return res.status(403).json({ ok: false, error: 'Выбранный филиал не принадлежит активной клинике' } satisfies ApiResponse);
          }
          args.push([requestedBranchId]);
          const allowedBranchesParam = args.length;
          const patientBranchPlaceholder = '$' + String(allowedBranchesParam);
          where.push(`(
            o."clinicBranchId" = ANY($${allowedBranchesParam}::text[])
            OR (
              o."clinicBranchId" IS NULL
              AND EXISTS (
                SELECT 1 FROM "patients" p
                 WHERE p."id" = o."patientId"
                   AND p.branch_id = ANY(${patientBranchPlaceholder}::text[])
              )
            )
          )`);
        }
      } else {
        const canonicalOrganizationId = req.user.organizationId || await resolveOrganizationIdForClinic(clinicId);
        const branchInput = {
          userId: req.user.id,
          clinicId,
          organizationId: canonicalOrganizationId || undefined,
          role: String(req.user.role || ''),
          requestedBranchId: requestedBranchId || undefined,
        };
        let branchAccess = await resolveClinicBranchAccess(branchInput);
        if (!branchAccess && !requestedBranchId) {
          // BRANCH roles may list their current live allow-list when the UI has
          // not selected one yet. ASSIGNED roles receive an empty list here.
          branchAccess = await resolveClinicBranchAccess({
            ...branchInput,
            allowUnselectedBranchList: true,
          });
        }
        if (!branchAccess) {
          return res.status(403).json({ ok: false, error: 'Выберите активный филиал, к которому у вас есть доступ' } satisfies ApiResponse);
        }

        const organizationWide = branchAccess.roleScope === 'ORGANIZATION' && branchAccess.branchId === null;
        const branchIds = branchAccess.branchId
          ? [branchAccess.branchId]
          : branchAccess.allowedBranchIds;
        if (!organizationWide) {
          if (!branchIds.length) return res.json({ ok: true, data: [] } satisfies ApiResponse);
          args.push(branchIds);
          const allowedBranchesParam = args.length;
          const patientBranchPlaceholder = '$' + String(allowedBranchesParam);
          where.push(`(
            o."clinicBranchId" = ANY($${allowedBranchesParam}::text[])
            OR (
              o."clinicBranchId" IS NULL
              AND EXISTS (
                SELECT 1 FROM "patients" p
                 WHERE p."id" = o."patientId"
                   AND p.branch_id = ANY(${patientBranchPlaceholder}::text[])
              )
            )
          )`);
        }
      }
    } else {
      return res.status(403).json({ ok: false, error: 'Нет рабочего контекста' } satisfies ApiResponse);
    }
    if (patientId) { args.push(patientId); where.push(`o."patientId" = $${args.length}`); }
    if (caseId) { args.push(caseId); where.push(`o."treatmentCaseId" = $${args.length}`); }
    if (status && STATUSES.includes(status as any)) { args.push(status); where.push(`o."status" = $${args.length}`); }
    const rows = await prisma.$queryRawUnsafe<OrderRow[]>(`SELECT o.* FROM "medical_lab_orders" o WHERE ${where.join(' AND ')} ORDER BY o."createdAt" DESC LIMIT 200`, ...args);
    let visibleRows: OrderRow[] = rows;
    const isLaboratoryWorkspace = String(req.user?.organizationType || '').toUpperCase() === 'LABORATORY';
    if (req.user?.role !== 'SUPERADMIN' && isLaboratoryWorkspace) {
      const roleKeys = await resolveMedicalLabRoleKeys(req.user);
      const permissionPolicy = req.user?.organizationId
        ? await resolveUserPermissionPolicy(req.user.id, req.user.organizationId)
        : { permissions: [], denied: [] };
      const capabilities = medicalLabEffectiveCapabilities(roleKeys, permissionPolicy);
      const canReadFinance = capabilities.includes('finance.read');
      const canReadDirectCustomerIdentity = capabilities.includes('intake.read');
      if (!canReadFinance || !canReadDirectCustomerIdentity) {
        visibleRows = rows.map((order) => ({
          ...order,
          ...(!canReadFinance ? { partnerPriceMinorSnapshot: null } : {}),
          ...(!canReadDirectCustomerIdentity ? {
            directCustomerName: null,
            directCustomerPhone: null,
          } : {}),
        }));
      }
    } else if (req.user?.role !== 'SUPERADMIN') {
      const clinicId = String(req.user?.clinicId || '');
      const canonicalOrganizationId = clinicId
        ? req.user?.organizationId || await resolveOrganizationIdForClinic(clinicId)
        : null;
      const financePolicy = clinicId
        ? await resolveUserPermissionPolicy(req.user!.id, String(canonicalOrganizationId || clinicId), String(req.user?.role || ''))
        : { permissions: [], denied: [] };
      const canReadBilling = !financePolicy.denied.includes('billing.read')
        && permissionsSatisfy(new Set(financePolicy.permissions), 'billing.read');
      if (!canReadBilling) {
        visibleRows = rows.map((order) => ({ ...order, partnerPriceMinorSnapshot: null }));
      }
    }
    return res.json({ ok: true, data: serializeBigInt(visibleRows) } satisfies ApiResponse);
  } catch (e: any) { return res.status(500).json({ ok: false, error: e.message || 'Не удалось получить медицинские анализы' } satisfies ApiResponse); }
});

medicalLabLifecycleRouter.post('/orders', requirePermission('patient.read', 'lab.write'), async (req: AuthRequest, res) => {
  try {
    const clinicId = String(req.user?.clinicId || '');
    if ((req.user as any)?.organizationType === 'LABORATORY' || !clinicId) {
      return res.status(403).json({ ok: false, error: 'Действие доступно из клиники' } satisfies ApiResponse);
    }
    if (req.body?.clinicId && String(req.body.clinicId) !== clinicId) {
      return res.status(403).json({ ok: false, error: 'Нельзя создать направление в другом активном контексте' } satisfies ApiResponse);
    }
    if (!(await assertClinicOrgAccess(req.user!, clinicId))) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к клинике' } satisfies ApiResponse);
    }
    if (!(await ensureClinicSubscriptionWritableIfClinicActor(req, res, clinicId))) return;

    const clinicBranchId = String(
      req.body?.clinicBranchId || req.body?.branchId || req.user?.branchId || req.user?.assignedBranchId || '',
    ).trim();
    if (!clinicBranchId) {
      return res.status(400).json({
        ok: false,
        error: 'Перед созданием направления выберите филиал клиники.',
        code: 'MEDICAL_LAB_CLINIC_BRANCH_REQUIRED',
      } satisfies ApiResponse);
    }

    if (req.user?.role === 'SUPERADMIN') {
      const visibleBranch = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT branch."id"
           FROM "branches" AS branch
           LEFT JOIN "organizations" AS organization ON organization."id" = branch."organization_id"
          WHERE branch."id" = $1
            AND branch."active" = true
            AND (
              branch."clinic_id" = $2
              OR (organization."type" = 'CLINIC' AND organization."originalType" = 'Clinic'
                  AND organization."originalId" = $2 AND organization."archivedAt" IS NULL)
            )
          LIMIT 1`,
        clinicBranchId,
        clinicId,
      );
      if (!visibleBranch.length) {
        return res.status(403).json({ ok: false, error: 'Филиал не принадлежит активной клинике или неактивен' } satisfies ApiResponse);
      }
    } else {
      const branchAccess = await resolveClinicBranchAccess({
        userId: req.user!.id,
        clinicId,
        organizationId: req.user?.organizationId,
        role: String(req.user?.role || ''),
        requestedBranchId: clinicBranchId,
      });
      if (!branchAccess || !branchAccess.allowedBranchIds.includes(clinicBranchId)) {
        return res.status(403).json({ ok: false, error: 'Нет доступа к выбранному филиалу клиники' } satisfies ApiResponse);
      }
    }

    let patientId = String(req.body?.patientId || '').trim() || null;
    const treatmentCaseId = String(req.body?.treatmentCaseId || '').trim() || null;
    if (treatmentCaseId) {
      const cases = await prisma.$queryRawUnsafe<Array<{ id: string; clinicId: string; patientId: string | null }>>(
        `SELECT "id","clinicId","patientId" FROM "treatment_cases" WHERE "id"=$1 LIMIT 1`,
        treatmentCaseId,
      );
      const treatmentCase = cases[0];
      if (!treatmentCase || treatmentCase.clinicId !== clinicId || (patientId && treatmentCase.patientId !== patientId)) {
        return res.status(400).json({ ok: false, error: 'Клинический кейс не принадлежит выбранному пациенту или клинике' } satisfies ApiResponse);
      }
      patientId ||= treatmentCase.patientId;
    }
    if (!patientId) {
      return res.status(400).json({
        ok: false,
        error: 'Медицинское направление должно быть связано с пациентом или клиническим кейсом.',
        code: 'MEDICAL_LAB_PATIENT_REQUIRED',
      } satisfies ApiResponse);
    }

    const patient = await prisma.patient.findFirst({
      where: { id: patientId, clinicId, branchId: clinicBranchId },
      select: { id: true },
    });
    if (!patient) {
      return res.status(400).json({
        ok: false,
        error: 'Пациент не относится к выбранному филиалу клиники.',
        code: 'MEDICAL_LAB_PATIENT_BRANCH_MISMATCH',
      } satisfies ApiResponse);
    }

    const labId = String(req.body?.labId || '').trim();
    const priority = String(req.body?.priority || 'routine').trim() || 'routine';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : null;
    const specimenType = typeof req.body?.specimenType === 'string' ? req.body.specimenType.trim() : null;
    if (!labId) {
      return res.status(400).json({
        ok: false,
        error: 'Выберите медицинскую лабораторию из подтверждённой партнёрской сети.',
        code: 'MEDICAL_LAB_PARTNER_ASSIGNMENT_REQUIRED',
      } satisfies ApiResponse);
    }

    const lab = await prisma.laboratory.findFirst({
      where: { id: labId, active: true },
      select: { id: true },
    });
    if (!lab) return res.status(404).json({ ok: false, error: 'Медицинская лаборатория недоступна' } satisfies ApiResponse);

    const partnerAssignment = await validatePartnerReferralAssignment({
      clinicId,
      clinicBranchId,
      labId,
      partnerConnectionId: req.body?.partnerConnectionId ? String(req.body.partnerConnectionId) : null,
      partnerWorkLocationId: req.body?.partnerWorkLocationId ? String(req.body.partnerWorkLocationId) : null,
      partnerServiceMappingId: req.body?.partnerServiceMappingId ? String(req.body.partnerServiceMappingId) : null,
      category: String(req.body?.category || ''),
      studyType: String(req.body?.studyType || ''),
    });
    if (partnerAssignment.ok === false) {
      return res.status(partnerAssignment.status).json({
        ok: false,
        error: partnerAssignment.error,
        code: partnerAssignment.code,
      } satisfies ApiResponse);
    }

    // The service mapping is the authority for which test may be ordered.
    // Ignore caller-supplied test IDs/names and derive the single selected test
    // from the exact mapping which passed connection, location and scope checks.
    const selectedMapping = await prisma.partnerWorkLocationService.findFirst({
      where: {
        id: partnerAssignment.partnerServiceMappingId,
        locationId: partnerAssignment.partnerWorkLocationId,
        vertical: 'MEDICAL_LAB_TEST',
        isActive: true,
      },
      select: {
        laboratoryTest: {
          select: { id: true, labId: true, name: true, category: true, active: true, price: true },
        },
      },
    });
    const selectedTest = selectedMapping?.laboratoryTest;
    if (!selectedTest || !selectedTest.active || selectedTest.labId !== labId) {
      return res.status(409).json({
        ok: false,
        error: 'Выбранный анализ больше не опубликован в этой рабочей точке лаборатории.',
        code: 'MEDICAL_LAB_SERVICE_CHANGED',
      } satisfies ApiResponse);
    }

    const partnerLocation = await prisma.partnerWorkLocation.findFirst({
      where: {
        id: partnerAssignment.partnerWorkLocationId,
        organizationId: partnerAssignment.partnerOrganizationId,
        archivedAt: null,
      },
      select: { branchId: true },
    });
    if (!partnerLocation) {
      return res.status(409).json({
        ok: false,
        error: 'Рабочая точка партнёра больше недоступна.',
        code: 'MEDICAL_LAB_LOCATION_CHANGED',
      } satisfies ApiResponse);
    }
    const laboratoryBranchId = partnerLocation.branchId || await resolveDefaultMedicalLabBranchId(labId);
    if (!laboratoryBranchId) {
      return res.status(409).json({
        ok: false,
        error: 'У выбранной лаборатории не настроен активный операционный филиал.',
        code: 'MEDICAL_LAB_PARTNER_BRANCH_REQUIRED',
      } satisfies ApiResponse);
    }

    const partnerPriceMinorSnapshot = partnerAssignment.partnerPriceMinorSnapshot == null
      ? (selectedTest.price == null ? null : parseTengeToMinor(String(selectedTest.price)))
      : BigInt(partnerAssignment.partnerPriceMinorSnapshot);
    const id = uid();
    const metadata = req.body?.metadata ?? null;

    // Re-check the live connection, scope, location, service and agreement
    // under the same transaction that writes the order. A concurrent pause,
    // scope change, publication change or agreement activation cannot race
    // the clinical patient-data handoff.
    const assignmentCategories = [
      String(req.body?.category || ''),
      String(selectedTest.category || ''),
      'MEDICAL_LAB_TEST',
      String(selectedTest.name || ''),
    ].map((value) => value.trim().toLocaleLowerCase('ru-RU')).filter(Boolean);
    const assignmentStillCurrent = await prisma.$transaction(async (tx) => {
      // Serialize with status, scope and agreement mutations in partner-network routes.
      // Lock order matches those routes: lifecycle first, then agreement version.
      await tx.$executeRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-connection-lifecycle:' + partnerAssignment.partnerConnectionId,
      );
      await tx.$executeRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-agreement-version:' + partnerAssignment.partnerConnectionId,
      );

      // Hold the exact published location, service mapping and catalogue test
      // against concurrent archive/unpublish/deactivation until the order commits.
      const lockedService = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT service_mapping."id"
           FROM "partner_work_locations" AS work_location
           JOIN "partner_work_location_services" AS service_mapping
             ON service_mapping."location_id" = work_location."id"
           JOIN "laboratory_tests" AS lab_test
             ON lab_test."id" = service_mapping."laboratory_test_id"
          WHERE work_location."id" = $1
            AND work_location."organization_id" = $2
            AND work_location."archived_at" IS NULL
            AND work_location."publication_status" = 'VERIFIED'
            AND service_mapping."id" = $3
            AND service_mapping."vertical" = 'MEDICAL_LAB_TEST'
            AND service_mapping."is_active" = true
            AND lab_test."id" = $4
            AND lab_test."labId" = $5
            AND lab_test."active" = true
          FOR SHARE OF work_location, service_mapping, lab_test`,
        partnerAssignment.partnerWorkLocationId,
        partnerAssignment.partnerOrganizationId,
        partnerAssignment.partnerServiceMappingId,
        selectedTest.id,
        labId,
      );
      if (!lockedService.length) return false;

      const [liveConnection, liveLocation, liveService, liveAgreement, liveScopes] = await Promise.all([
        tx.partnerConnection.findFirst({
          where: {
            id: partnerAssignment.partnerConnectionId,
            clinicOrganizationId: partnerAssignment.clinicOrganizationId,
            partnerOrganizationId: partnerAssignment.partnerOrganizationId,
            status: 'ACTIVE',
          },
          select: { id: true },
        }),
        tx.partnerWorkLocation.findFirst({
          where: {
            id: partnerAssignment.partnerWorkLocationId,
            organizationId: partnerAssignment.partnerOrganizationId,
            archivedAt: null,
            publicationStatus: 'VERIFIED',
            OR: [
              { locationType: { not: 'HOSTED_AT_CLINIC' } },
              { locationType: 'HOSTED_AT_CLINIC', hostApprovalStatus: 'APPROVED', hostOrganization: { is: { archivedAt: null } } },
            ],
            AND: [
              {
                OR: [
                  { locationType: { not: 'OWN_BRANCH' } },
                  { locationType: 'OWN_BRANCH', branch: { is: { active: true, organizationId: partnerAssignment.partnerOrganizationId } } },
                ],
              },
            ],
          },
          select: { id: true },
        }),
        tx.partnerWorkLocationService.findFirst({
          where: {
            id: partnerAssignment.partnerServiceMappingId,
            locationId: partnerAssignment.partnerWorkLocationId,
            vertical: 'MEDICAL_LAB_TEST',
            isActive: true,
            laboratoryTest: { is: { id: selectedTest.id, labId, active: true } },
          },
          select: { id: true },
        }),
        tx.partnerAgreement.findFirst({
          where: { connectionId: partnerAssignment.partnerConnectionId, status: 'ACTIVE' },
          orderBy: { version: 'desc' },
          select: { id: true, version: true },
        }),
        tx.$queryRawUnsafe<Array<{ id: string }>>(
          `SELECT scope."id"
             FROM "partner_connection_scopes" AS scope
            WHERE scope."connection_id" = $1
              AND scope."active" = true
              AND (scope."clinic_branch_id" IS NULL OR scope."clinic_branch_id" = $2)
              AND (scope."partner_work_location_id" IS NULL OR scope."partner_work_location_id" = $3)
              AND (
                cardinality(scope."service_categories") = 0
                OR EXISTS (
                  SELECT 1
                    FROM unnest(scope."service_categories") AS category(value)
                   WHERE lower(category.value) = '*'
                      OR lower(category.value) = ANY($4::text[])
                )
              )
            LIMIT 1`,
          partnerAssignment.partnerConnectionId,
          clinicBranchId,
          partnerAssignment.partnerWorkLocationId,
          assignmentCategories,
        ),
      ]);
      const agreementMatches = (liveAgreement?.id || null) === partnerAssignment.partnerAgreementId
        && (liveAgreement?.version || null) === partnerAssignment.partnerAgreementVersion;
      if (!liveConnection || !liveLocation || !liveService || !liveScopes.length || !agreementMatches) return false;

      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_orders"
          ("id","clinicId","clinicBranchId","patientId","treatmentCaseId","labId","laboratoryBranchId",
           "partnerConnectionId","partnerWorkLocationId","partnerServiceMappingId","partnerAgreementId",
           "partnerAgreementVersion","partnerPriceMinorSnapshot","orderedByUserId","status","priority",
           "notes","specimenType","metadata","accessionRequired","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'ordered',$15,$16,$17,$18,$19,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
        id,
        clinicId,
        clinicBranchId,
        patientId,
        treatmentCaseId,
        labId,
        laboratoryBranchId,
        partnerAssignment.partnerConnectionId,
        partnerAssignment.partnerWorkLocationId,
        partnerAssignment.partnerServiceMappingId,
        partnerAssignment.partnerAgreementId,
        partnerAssignment.partnerAgreementVersion,
        partnerPriceMinorSnapshot,
        req.user!.id,
        priority,
        notes,
        specimenType,
        metadata,
        Boolean(labId),
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_order_tests"
          ("id","orderId","testId","priceMinor","name","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
        uid(),
        id,
        selectedTest.id,
        partnerPriceMinorSnapshot,
        selectedTest.name,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_events"
          ("id","orderId","clinicId","fromStatus","toStatus","actorUserId","createdAt")
         VALUES ($1,$2,$3,'draft','ordered',$4,CURRENT_TIMESTAMP)`,
        uid(),
        id,
        clinicId,
        req.user!.id,
      );
      return true;
    });
    if (!assignmentStillCurrent) {
      return res.status(409).json({
        ok: false,
        error: 'Условия партнёрской связи изменились во время оформления. Обновите список услуг и повторите попытку.',
        code: 'MEDICAL_LAB_PARTNER_ASSIGNMENT_CHANGED',
      } satisfies ApiResponse);
    }

    publish('medicalLabOrder.created', {
      orderId: id,
      clinicId,
      clinicBranchId,
      patientId,
      treatmentCaseId,
      labId,
      partnerConnectionId: partnerAssignment.partnerConnectionId,
      partnerWorkLocationId: partnerAssignment.partnerWorkLocationId,
      partnerServiceMappingId: partnerAssignment.partnerServiceMappingId,
      partnerAgreementId: partnerAssignment.partnerAgreementId,
      partnerAgreementVersion: partnerAssignment.partnerAgreementVersion,
      partnerPriceMinorSnapshot: partnerPriceMinorSnapshot?.toString() ?? null,
      userId: req.user!.id,
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(await getOrder(id)) } satisfies ApiResponse);
  } catch (e: any) {
    console.error('[medical-lab] order creation failed', safeErrorKind(e));
    return res.status(400).json({ ok: false, error: e.message || 'Не удалось создать направление в медицинскую лабораторию' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.get('/orders/:id', requireMedicalLabOrderReadContext, async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canAccessOrder(req.user!, order))) return res.status(403).json({ ok: false, error: 'Нет доступа' });
    const [tests, events, specimens, specimenEvents, roleKeys] = await Promise.all([
      prisma.$queryRawUnsafe(`SELECT * FROM "medical_lab_order_tests" WHERE "orderId"=$1 ORDER BY "createdAt" ASC`, order.id),
      prisma.$queryRawUnsafe(`SELECT * FROM "medical_lab_events" WHERE "orderId"=$1 ORDER BY "createdAt" ASC`, order.id),
      prisma.$queryRawUnsafe(`SELECT * FROM "medical_lab_specimens" WHERE "orderId"=$1 ORDER BY "createdAt" ASC`, order.id),
      prisma.$queryRawUnsafe(`SELECT * FROM "medical_lab_specimen_events" WHERE "orderId"=$1 ORDER BY "createdAt" ASC`, order.id),
      resolveMedicalLabRoleKeys(req.user),
    ]);
    const isLaboratoryWorkspace = String(req.user?.organizationType || '').toUpperCase() === 'LABORATORY';
    const permissionPolicy = isLaboratoryWorkspace
      ? (req.user?.organizationId
        ? await resolveUserPermissionPolicy(req.user.id, req.user.organizationId)
        : { permissions: [], denied: [] })
      : order.clinicId && req.user?.role !== 'SUPERADMIN'
        ? await resolveUserPermissionPolicy(
          req.user!.id,
          String(req.user?.organizationId || await resolveOrganizationIdForClinic(order.clinicId) || order.clinicId),
          String(req.user?.role || ''),
        )
        : { permissions: [], denied: [] };
    const capabilities = medicalLabEffectiveCapabilities(roleKeys, permissionPolicy);
    const canManageAssignments = capabilities.includes('order.assign');
    const canReadFinancialDetails = isLaboratoryWorkspace
      ? capabilities.includes('finance.read')
      : (!order.clinicId || req.user?.role === 'SUPERADMIN'
        || (!permissionPolicy.denied.includes('billing.read')
          && permissionsSatisfy(new Set(permissionPolicy.permissions), 'billing.read')));
    const canReadDirectCustomerIdentity = !isLaboratoryWorkspace || capabilities.includes('intake.read');
    const isDirectLabOrder = !order.clinicId
      && order.source !== 'CLINIC_REFERRAL'
      && isLaboratoryWorkspace;
    const visibleOrder = {
      ...order,
      partnerPriceMinorSnapshot: canReadFinancialDetails ? order.partnerPriceMinorSnapshot?.toString() ?? null : null,
      ...(isLaboratoryWorkspace ? {
        directCustomerName: canReadDirectCustomerIdentity ? order.directCustomerName : null,
        directCustomerPhone: canReadDirectCustomerIdentity ? order.directCustomerPhone : null,
      } : {}),
    };
    const visibleTests = !canReadFinancialDetails
      ? (tests as Array<Record<string, unknown>>).map((test) => ({ ...test, priceMinor: null }))
      : tests;
    const currentPayment = isDirectLabOrder && capabilities.includes('finance.read')
      ? await prisma.payment.findFirst({
        where: { refType: 'medical_lab_order', refId: order.id, status: { in: ['pending', 'paid', 'refunded'] } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, status: true, amount: true, meta: true, externalId: true, createdAt: true },
      })
      : null;
    const paymentMeta = currentPayment?.meta && typeof currentPayment.meta === 'object' && !Array.isArray(currentPayment.meta)
      ? currentPayment.meta as Record<string, unknown>
      : {};
    const assignments = order.labId && String(req.user?.organizationType || '').toUpperCase() === 'LABORATORY'
      ? await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT assignment."id", assignment."assignmentRole", assignment."assigneeUserId",
                assignment."assignedByUserId", assignment."assignedAt", assignment."note",
                assignee."firstName" AS "assigneeFirstName", assignee."lastName" AS "assigneeLastName"
           FROM "medical_lab_order_assignments" AS assignment
           JOIN "users" AS assignee ON assignee."id" = assignment."assigneeUserId"
          WHERE assignment."orderId" = $1
            AND assignment."labId" = $2
            AND assignment."status" = 'active'
            AND ($3::boolean = true OR assignment."assigneeUserId" = $4)
          ORDER BY assignment."assignmentRole" ASC`,
        order.id, order.labId, canManageAssignments, req.user!.id,
      )
      : [];
    return res.json({
      ok: true,
      data: {
        order: visibleOrder,
        tests: serializeBigInt(visibleTests),
        events,
        specimens,
        specimenEvents,
        assignments,
        capabilities,
        payment: currentPayment ? {
          id: currentPayment.id,
          status: currentPayment.status,
          amountMinor: currentPayment.amount.toString(),
          qr: typeof paymentMeta.qr === 'string' ? paymentMeta.qr : null,
          externalId: currentPayment.externalId,
          createdAt: currentPayment.createdAt,
          providerProvisioning: paymentMeta.providerProvisioning || null,
        } : null,
        isLaboratoryWorkspace,
      },
    } satisfies ApiResponse);
  } catch (e: any) { return res.status(500).json({ ok: false, error: e.message || 'Ошибка направления' } satisfies ApiResponse); }
});


medicalLabLifecycleRouter.post('/orders/:id/specimens', async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canAccessOrder(req.user!, order, true))) return res.status(403).json({ ok: false, error: 'Нет доступа' });
    const isLabWorkspace = String(req.user?.organizationType || '').toUpperCase() === 'LABORATORY';
    if (!isLabWorkspace || !order.labId || !(await requireMedicalLabCapability(req.user, 'specimen.collect'))) {
      return res.status(403).json({ ok: false, error: 'Регистрация проб доступна только уполномоченной роли принимающей лаборатории', code: 'MEDICAL_LAB_SPECIMEN_ACCESSION_FORBIDDEN' });
    }
    if (!order.accessionRequired) return res.status(409).json({ ok: false, error: 'Accession-контур не включён для этого исторического направления' });
    if (!['ordered', 'sample_collected'].includes(order.status)) {
      return res.status(409).json({ ok: false, error: 'Проба регистрируется до приёмки в лаборатории' });
    }
    const specimenType = String(req.body?.specimenType || order.specimenType || '').trim().slice(0, 120);
    const containerType = String(req.body?.containerType || '').trim().slice(0, 80) || null;
    const location = String(req.body?.location || '').trim().slice(0, 120) || null;
    const volume = req.body?.volume === undefined || req.body?.volume === null || req.body?.volume === '' ? null : Number(req.body.volume);
    const volumeUnit = String(req.body?.volumeUnit || '').trim().slice(0, 16) || null;
    if (!specimenType) return res.status(400).json({ ok: false, error: 'Укажите тип биоматериала' });
    if (volume !== null && (!Number.isFinite(volume) || volume <= 0 || volume > 100000)) return res.status(400).json({ ok: false, error: 'Некорректный объём образца' });
    if (volume !== null && !volumeUnit) return res.status(400).json({ ok: false, error: 'Укажите единицу объёма' });
    const id = uid();
    const suppliedBarcode = req.body?.barcode === undefined ? null : normalizeMedicalLabBarcode(req.body.barcode);
    if (req.body?.barcode !== undefined && !suppliedBarcode) return res.status(400).json({ ok: false, error: 'Barcode имеет недопустимый формат' });
    const barcode = suppliedBarcode || buildMedicalLabBarcode(id);
    let specimen: any;
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ id: string; status: string; labId: string | null }>>(
        'SELECT "id","status","labId" FROM "medical_lab_orders" WHERE "id"=$1 FOR UPDATE', order.id,
      );
      if (!locked[0] || locked[0].labId !== order.labId || !['ordered', 'sample_collected'].includes(locked[0].status)) {
        throw new Error('Статус направления изменился. Обновите карточку.');
      }
      const rows = await tx.$queryRawUnsafe<any[]>(
        'INSERT INTO "medical_lab_specimens" ("id","orderId","labId","accessionNumber","specimenType","containerType","volume","volumeUnit","status","location","collectedAt","createdByUserId","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,\'collected\',$9,CURRENT_TIMESTAMP,$10,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING *',
        id, order.id, order.labId, barcode, specimenType, containerType, volume, volumeUnit, location, req.user!.id,
      );
      specimen = rows[0];
      await tx.$executeRawUnsafe(
        'INSERT INTO "medical_lab_specimen_events" ("id","specimenId","orderId","labId","eventType","fromStatus","toStatus","location","note","actorUserId","createdAt") VALUES ($1,$2,$3,$4,\'COLLECTED\',NULL,\'collected\',$5,$6,$7,CURRENT_TIMESTAMP)',
        uid(), id, order.id, order.labId, location, 'Образец зарегистрирован и получил accession barcode.', req.user!.id,
      );
      if (locked[0].status === 'ordered') {
        await tx.$executeRawUnsafe(
          'UPDATE "medical_lab_orders" SET "status"=\'sample_collected\',"collectedAt"=CURRENT_TIMESTAMP,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$1 AND "status"=\'ordered\'',
          order.id,
        );
        await tx.$executeRawUnsafe(
          'INSERT INTO "medical_lab_events" ("id","orderId","clinicId","fromStatus","toStatus","note","actorUserId","createdAt") VALUES ($1,$2,$3,\'ordered\',\'sample_collected\',$4,$5,CURRENT_TIMESTAMP)',
          uid(), order.id, order.clinicId, 'Первый физический образец зарегистрирован.', req.user!.id,
        );
      }
    });
    publish('medicalLabSpecimen.accessioned', { orderId: order.id, specimenId: id, labId: order.labId, accessionNumber: barcode, userId: req.user!.id });
    return res.status(201).json({ ok: true, data: specimen } satisfies ApiResponse);
  } catch (error: any) {
    const message = String(error?.message || '');
    const duplicate = /unique|duplicate/i.test(message) || String(error?.meta?.code || '') === '23505';
    return res.status(duplicate ? 409 : 400).json({ ok: false, error: duplicate ? 'Такой barcode уже зарегистрирован' : (message || 'Не удалось зарегистрировать образец'), code: duplicate ? 'MEDICAL_LAB_BARCODE_DUPLICATE' : undefined } satisfies ApiResponse);
  }
});

/** Barcode scan at receiving: update custody, audit and order state together. */
medicalLabLifecycleRouter.post('/orders/:id/specimens/scan', async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canAccessOrder(req.user!, order, true))) return res.status(403).json({ ok: false, error: 'Нет доступа' });
    const isLabWorkspace = String(req.user?.organizationType || '').toUpperCase() === 'LABORATORY';
    if (!isLabWorkspace || !order.labId || !(await requireMedicalLabCapability(req.user, 'specimen.receive'))) {
      return res.status(403).json({ ok: false, error: 'Сканирование доступно только уполномоченной роли принимающей лаборатории' });
    }
    const barcode = normalizeMedicalLabBarcode(req.body?.barcode);
    if (!barcode) return res.status(400).json({ ok: false, error: 'Отсканируйте или введите корректный barcode' });
    const action = String(req.body?.action || 'received').trim().toLowerCase();
    if (action !== 'received' && action !== 'rejected') return res.status(400).json({ ok: false, error: 'Допустимые действия: received или rejected' });
    const note = String(req.body?.note || '').trim().slice(0, 500);
    if (action === 'rejected' && !note) return res.status(400).json({ ok: false, error: 'Для отклонения образца укажите причину' });
    let specimen: any;
    let orderAdvanced = false;
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ status: string; labId: string | null }>>(
        'SELECT "status","labId" FROM "medical_lab_orders" WHERE "id"=$1 FOR UPDATE', order.id,
      );
      if (!locked[0] || locked[0].labId !== order.labId) throw new Error('Направление не относится к активной лаборатории');
      const found = await tx.$queryRawUnsafe<any[]>(
        'SELECT * FROM "medical_lab_specimens" WHERE "orderId"=$1 AND "labId"=$2 AND "accessionNumber"=$3 FOR UPDATE',
        order.id, order.labId, barcode,
      );
      if (!found[0]) throw new Error('Образец с таким barcode не найден в этом направлении');
      if (!isMedicalLabSpecimenTransitionAllowed(String(found[0].status), action as any)) {
        throw new Error('Для образца уже выполнено это или несовместимое действие');
      }
      const rows = await tx.$queryRawUnsafe<any[]>(
        'UPDATE "medical_lab_specimens" SET "status"=$1,"receivedAt"=CASE WHEN $1=\'received\' THEN CURRENT_TIMESTAMP ELSE "receivedAt" END,"receivedByUserId"=CASE WHEN $1=\'received\' THEN $2 ELSE "receivedByUserId" END,"location"=COALESCE($3,"location"),"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$4 AND "status"=$5 RETURNING *',
        action, req.user!.id, String(req.body?.location || '').trim().slice(0, 120) || null, found[0].id, found[0].status,
      );
      if (!rows[0]) throw new Error('Состояние образца изменилось. Повторите сканирование.');
      specimen = rows[0];
      await tx.$executeRawUnsafe(
        'INSERT INTO "medical_lab_specimen_events" ("id","specimenId","orderId","labId","eventType","fromStatus","toStatus","location","note","actorUserId","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CURRENT_TIMESTAMP)',
        uid(), specimen.id, order.id, order.labId, action === 'received' ? 'RECEIVED' : 'REJECTED',
        found[0].status, action, specimen.location, note || (action === 'received' ? 'Barcode scanned at laboratory intake.' : null), req.user!.id,
      );
      if (locked[0].status === 'sample_collected') {
        const countRows = await tx.$queryRawUnsafe<Array<{ pending: bigint; accepted: bigint }>>(
          'SELECT COUNT(*) FILTER (WHERE "status"=\'collected\') AS pending, COUNT(*) FILTER (WHERE "status" IN (\'received\',\'processing\',\'consumed\')) AS accepted FROM "medical_lab_specimens" WHERE "orderId"=$1 AND "labId"=$2',
          order.id, order.labId,
        );
        if (Number(countRows[0]?.pending || 0) === 0 && Number(countRows[0]?.accepted || 0) > 0) {
          const changed = await tx.$executeRawUnsafe(
            'UPDATE "medical_lab_orders" SET "status"=\'received\',"receivedAt"=CURRENT_TIMESTAMP,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$1 AND "status"=\'sample_collected\'',
            order.id,
          );
          if (changed === 1) {
            orderAdvanced = true;
            await tx.$executeRawUnsafe(
              'INSERT INTO "medical_lab_events" ("id","orderId","clinicId","fromStatus","toStatus","note","actorUserId","createdAt") VALUES ($1,$2,$3,\'sample_collected\',\'received\',$4,$5,CURRENT_TIMESTAMP)',
              uid(), order.id, order.clinicId, 'Все зарегистрированные образцы прошли barcode-приёмку.', req.user!.id,
            );
          }
        }
      }
    });
    publish('medicalLabSpecimen.scanned', { orderId: order.id, specimenId: specimen.id, labId: order.labId, action, orderAdvanced, userId: req.user!.id });
    return res.json({ ok: true, data: serializeBigInt({ specimen, order: await getOrder(order.id), orderAdvanced }) } satisfies ApiResponse);
  } catch (error: any) {
    const message = String(error?.message || 'Не удалось обработать barcode');
    return res.status(message.includes('не найден') ? 404 : 409).json({ ok: false, error: message } satisfies ApiResponse);
  }
});

/** Create a child aliquot without losing the parent specimen identity. */
medicalLabLifecycleRouter.post('/orders/:id/specimens/:specimenId/aliquots', async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canAccessOrder(req.user!, order, true))) return res.status(403).json({ ok: false, error: 'Нет доступа' });
    const isLabWorkspace = String(req.user?.organizationType || '').toUpperCase() === 'LABORATORY';
    if (!isLabWorkspace || !order.labId || !(await requireMedicalLabCapability(req.user, 'specimen.collect'))) {
      return res.status(403).json({ ok: false, error: 'Создание аликвот доступно только уполномоченной роли лаборатории' });
    }
    const id = uid();
    const supplied = req.body?.barcode === undefined ? null : normalizeMedicalLabBarcode(req.body.barcode);
    if (req.body?.barcode !== undefined && !supplied) return res.status(400).json({ ok: false, error: 'Barcode аликвоты имеет недопустимый формат' });
    const barcode = supplied || buildMedicalLabBarcode(id);
    const volume = req.body?.volume === undefined || req.body?.volume === null || req.body?.volume === '' ? null : Number(req.body.volume);
    const volumeUnit = String(req.body?.volumeUnit || '').trim().slice(0, 16) || null;
    if (volume !== null && (!Number.isFinite(volume) || volume <= 0 || volume > 100000)) return res.status(400).json({ ok: false, error: 'Некорректный объём аликвоты' });
    if (volume !== null && !volumeUnit) return res.status(400).json({ ok: false, error: 'Укажите единицу объёма аликвоты' });
    let aliquot: any;
    await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<any[]>(
        'SELECT * FROM "medical_lab_specimens" WHERE "id"=$1 AND "orderId"=$2 AND "labId"=$3 FOR UPDATE',
        req.params.specimenId, order.id, order.labId,
      );
      const parent = rows[0];
      if (!parent) throw new Error('Исходный образец не найден');
      if (String(parent.status) !== 'received') throw new Error('Аликвоту можно создать только до передачи образца в обработку');
      if (parent.volume !== null && volume === null) throw new Error('Укажите объём аликвоты для образца с известным объёмом');
      if (volume !== null && parent.volume !== null) {
        if (volumeUnit !== String(parent.volumeUnit || '')) throw new Error('Единица объёма аликвоты должна совпадать с исходным образцом');
        const allocated = await tx.$queryRawUnsafe<Array<{ total: string | number | null }>>(
          'SELECT COALESCE(SUM("volume"),0) AS total FROM "medical_lab_specimens" WHERE "parentSpecimenId"=$1 AND "status"<>\'rejected\'',
          parent.id,
        );
        if (Number(allocated[0]?.total || 0) + volume > Number(parent.volume)) throw new Error('Недостаточный остаток объёма исходного образца');
      }
      const childRows = await tx.$queryRawUnsafe<any[]>(
        'INSERT INTO "medical_lab_specimens" ("id","orderId","labId","accessionNumber","parentSpecimenId","specimenType","containerType","volume","volumeUnit","status","location","collectedAt","receivedAt","createdByUserId","receivedByUserId","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,\'received\',$10,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,$11,$11,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING *',
        id, order.id, order.labId, barcode, parent.id, String(req.body?.specimenType || parent.specimenType).trim().slice(0, 120),
        String(req.body?.containerType || 'Aliquot tube').trim().slice(0, 80), volume, volumeUnit || (volume === null ? null : parent.volumeUnit),
        String(req.body?.location || parent.location || '').trim().slice(0, 120) || null, req.user!.id,
      );
      aliquot = childRows[0];
      await tx.$executeRawUnsafe(
        'INSERT INTO "medical_lab_specimen_events" ("id","specimenId","orderId","labId","eventType","fromStatus","toStatus","location","note","actorUserId","metadata","createdAt") VALUES ($1,$2,$3,$4,\'ALIQUOT_CREATED\',NULL,\'received\',$5,$6,$7,$8::jsonb,CURRENT_TIMESTAMP)',
        uid(), id, order.id, order.labId, aliquot.location, 'Аликвота создана из образца ' + parent.accessionNumber + '.', req.user!.id,
        JSON.stringify({ parentSpecimenId: parent.id, parentBarcode: parent.accessionNumber }),
      );
    });
    publish('medicalLabSpecimen.aliquot_created', { orderId: order.id, specimenId: id, parentSpecimenId: req.params.specimenId, labId: order.labId, userId: req.user!.id });
    return res.status(201).json({ ok: true, data: aliquot } satisfies ApiResponse);
  } catch (error: any) {
    const message = String(error?.message || 'Не удалось создать аликвоту');
    const duplicate = /unique|duplicate/i.test(message);
    return res.status(duplicate ? 409 : 400).json({ ok: false, error: duplicate ? 'Такой barcode уже зарегистрирован' : message } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.post('/orders/:id/status', async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canAccessOrder(req.user!, order, true))) return res.status(403).json({ ok: false, error: 'Нет доступа' });
    if (!(await ensureClinicSubscriptionWritableIfClinicActor(req, res, order.clinicId))) return;
    const next = String(req.body?.status || '');
    if (!STATUSES.includes(next as any) || !isMedicalLabTransitionAllowed(order.status, next)) {
      return res.status(400).json({ ok: false, error: `Недопустимый переход ${order.status} → ${next}` });
    }
    const isLabWorkspace = String(req.user?.organizationType || '').toUpperCase() === 'LABORATORY';
    if (order.accessionRequired && next === 'sample_collected') {
      return res.status(409).json({ ok: false, error: 'Сначала зарегистрируйте физический образец и получите barcode', code: 'MEDICAL_LAB_ACCESSION_REQUIRED' });
    }
    if (order.accessionRequired && next === 'received') {
      return res.status(409).json({ ok: false, error: 'Приёмка выполняется сканированием barcode образца', code: 'MEDICAL_LAB_SPECIMEN_SCAN_REQUIRED' });
    }
    if (isLabWorkspace && order.accessionRequired && next === 'processing') {
      const custody = await prisma.$queryRawUnsafe<Array<{ pending: bigint; accepted: bigint }>>(
        'SELECT COUNT(*) FILTER (WHERE "status"=\'collected\') AS pending, COUNT(*) FILTER (WHERE "status" IN (\'received\',\'processing\',\'consumed\')) AS accepted FROM "medical_lab_specimens" WHERE "orderId"=$1 AND "labId"=$2',
        order.id, order.labId,
      );
      if (Number(custody[0]?.pending || 0) > 0 || Number(custody[0]?.accepted || 0) === 0) {
        return res.status(409).json({ ok: false, error: 'Все пробирки должны пройти barcode-приёмку; требуется минимум один принятый образец', code: 'MEDICAL_LAB_CUSTODY_INCOMPLETE' });
      }
    }
    // Final result and verification are dedicated, evidence-backed endpoints.
    // A generic status PATCH must never bypass result completeness, QC or sign-off.
    if (next === 'result_ready' || next === 'verified') {
      return res.status(409).json({ ok: false, error: 'Результат и его выпуск проходят через отдельные защищённые этапы', code: 'LAB_RESULT_RELEASE_WORKFLOW_REQUIRED' });
    }
    if (isLabWorkspace) {
      const requiredCapability: MedicalLabCapability | null =
        next === 'sample_collected' ? 'specimen.collect'
          : next === 'received' ? 'specimen.receive'
            : next === 'processing' ? 'order.process'
              : next === 'cancelled' ? 'order.cancel'
                : null;
      if (!requiredCapability || !(await requireMedicalLabCapability(req.user, requiredCapability))) {
        return res.status(403).json({ ok: false, error: 'Для этого этапа нужна соответствующая роль медицинской лаборатории', code: 'MEDICAL_LAB_CAPABILITY_REQUIRED' });
      }
    } else {
      // The referring clinic can record collection and cancel an order before
      // the laboratory accepts the specimen; all subsequent work belongs to
      // the receiving laboratory.
      if (!((order.status === 'ordered' && (next === 'sample_collected' || next === 'cancelled')))) {
        return res.status(403).json({ ok: false, error: 'После передачи образца дальнейшие действия доступны лаборатории', code: 'MEDICAL_LAB_PARTNER_ACTION_REQUIRED' });
      }
    }
    const revokedValidatorAssignments: Array<{ id: string; assigneeUserId: string }> = [];
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ id: string; status: string }>>(
        `SELECT "id","status" FROM "medical_lab_orders" WHERE "id"=$1 FOR UPDATE`,
        order.id,
      );
      if (!locked[0] || locked[0].status !== order.status) {
        throw new Error('Medical laboratory order changed. Refresh and retry.');
      }
      if (next === 'cancelled') {
        const pendingPayment = await tx.payment.findFirst({
          where: { refType: 'medical_lab_order', refId: order.id, status: 'pending' },
          select: { id: true },
        });
        if (pendingPayment) {
          throw new MedicalLabPendingPaymentCancellationError(
            'Сначала проверьте состояние QR-платежа. Отмена заказа заблокирована, пока платёж остаётся ожидающим.',
          );
        }
      }

      let changed: number;
      if (next === 'sample_collected') {
        changed = await tx.$executeRawUnsafe(
          `UPDATE "medical_lab_orders" SET "status"=$1,"collectedAt"=CURRENT_TIMESTAMP,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$2 AND "status"=$3`,
          next, order.id, order.status,
        );
      } else if (next === 'received') {
        changed = await tx.$executeRawUnsafe(
          `UPDATE "medical_lab_orders" SET "status"=$1,"receivedAt"=CURRENT_TIMESTAMP,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$2 AND "status"=$3`,
          next, order.id, order.status,
        );
      } else if (next === 'processing' && order.status === 'result_ready') {
        // Rework invalidates the QC decision and the validator assignment
        // tied to the previous result. Retain the assignment as revoked history.
        const activeValidatorAssignments = await tx.$queryRawUnsafe<Array<{ id: string; assigneeUserId: string }>>(
          `SELECT "id","assigneeUserId" FROM "medical_lab_order_assignments"
            WHERE "orderId"=$1 AND "labId"=$2 AND "assignmentRole"='validator' AND "status"='active'
            FOR UPDATE`,
          order.id, order.labId,
        );
        const reworkAssignmentReason = 'Назначение отозвано: заказ возвращён на повторное исследование; после нового QC требуется новое назначение валидатора.';
        for (const assignment of activeValidatorAssignments) {
          const revoked = await tx.$queryRawUnsafe<Array<{ id: string }>>(
            `UPDATE "medical_lab_order_assignments"
                SET "status"='revoked',"revokedAt"=CURRENT_TIMESTAMP,"revokedByUserId"=$1,
                    "note"=CASE WHEN COALESCE("note",'')='' THEN $2 ELSE "note" || CHR(10) || $2 END,
                    "updatedAt"=CURRENT_TIMESTAMP
              WHERE "id"=$3 AND "orderId"=$4 AND "labId"=$5 AND "status"='active'
              RETURNING "id"`,
            req.user!.id, reworkAssignmentReason, assignment.id, order.id, order.labId,
          );
          if (!revoked.length) continue;
          revokedValidatorAssignments.push(assignment);
          await writeAuditLog({
            userId: req.user!.id,
            clinicId: order.clinicId || undefined,
            action: 'MEDICAL_LAB_ORDER_ASSIGNMENT_REVOKED',
            entity: 'medical_lab_order',
            entityId: order.id,
            details: {
              assignmentId: assignment.id,
              assignmentRole: 'validator',
              assigneeUserId: assignment.assigneeUserId,
              reason: 'rework',
            },
          }, tx);
        }
        // A failed QC/rework cycle invalidates the previous QC decision and
        // clears the active result values. Preserve the previous signed-off
        // attempt in each test's immutable-in-practice resultHistory snapshot.
        const previousTests = await tx.$queryRawUnsafe<Array<{
          id: string; name: string; result: string | null; resultText: string | null;
          unit: string | null; referenceRange: string | null; flag: string | null; metadata: unknown;
        }>>(
          `SELECT "id","name","result","resultText","unit","referenceRange","flag","metadata"
             FROM "medical_lab_order_tests" WHERE "orderId"=$1 FOR UPDATE`,
          order.id,
        );
        const reworkAt = new Date().toISOString();
        for (const test of previousTests) {
          const reset = resetMedicalLabResultForRework(test, req.user!.id, reworkAt);
          await tx.$executeRawUnsafe(
            `UPDATE "medical_lab_order_tests"
               SET "result"=$1,"resultText"=$2,"unit"=$3,"referenceRange"=$4,"flag"=$5,
                   "metadata"=$6::jsonb,"updatedAt"=CURRENT_TIMESTAMP
             WHERE "id"=$7 AND "orderId"=$8`,
            reset.result, reset.resultText, reset.unit, reset.referenceRange, reset.flag,
            JSON.stringify(reset.metadata), test.id, order.id,
          );
        }
        changed = await tx.$executeRawUnsafe(
          `UPDATE "medical_lab_orders"
             SET "status"=$1,"resultReadyAt"=NULL,
                 "metadata"=COALESCE("metadata",'{}'::jsonb) - 'qualityControl',
                 "updatedAt"=CURRENT_TIMESTAMP
           WHERE "id"=$2 AND "status"=$3`,
          next, order.id, order.status,
        );
      } else {
        changed = await tx.$executeRawUnsafe(
          `UPDATE "medical_lab_orders" SET "status"=$1,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$2 AND "status"=$3`,
          next, order.id, order.status,
        );
      }
      if (changed !== 1) throw new Error('Medical laboratory order changed. Refresh and retry.');
      if (order.accessionRequired && next === 'processing' && order.status === 'received') {
        const acceptedSpecimens = await tx.$queryRawUnsafe<Array<{ id: string; status: string; location: string | null }>>(
          'SELECT "id","status","location" FROM "medical_lab_specimens" WHERE "orderId"=$1 AND "labId"=$2 AND "status"=\'received\' FOR UPDATE',
          order.id, order.labId,
        );
        for (const specimen of acceptedSpecimens) {
          await tx.$executeRawUnsafe(
            'UPDATE "medical_lab_specimens" SET "status"=\'processing\',"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$1 AND "status"=\'received\'',
            specimen.id,
          );
          await tx.$executeRawUnsafe(
            'INSERT INTO "medical_lab_specimen_events" ("id","specimenId","orderId","labId","eventType","fromStatus","toStatus","location","note","actorUserId","createdAt") VALUES ($1,$2,$3,$4,\'PROCESSING_STARTED\',\'received\',\'processing\',$5,$6,$7,CURRENT_TIMESTAMP)',
            uid(), specimen.id, order.id, order.labId, specimen.location, 'Образец передан на этап лабораторного исследования.', req.user!.id,
          );
        }
      }
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_events" ("id","orderId","clinicId","fromStatus","toStatus","note","actorUserId","createdAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,CURRENT_TIMESTAMP)`,
        uid(), order.id, order.clinicId, order.status, next,
        next === 'processing' && order.status === 'result_ready'
          ? 'Начат повторный анализ: предыдущие результаты сохранены в истории, активные значения и решение QC сброшены.'
          : (req.body?.note ? String(req.body.note) : null), req.user!.id,
      );
    });
    publish('medicalLabOrder.status_changed', { orderId: order.id, clinicId: order.clinicId || undefined, fromStatus: order.status, toStatus: next, userId: req.user!.id });
    for (const assignment of revokedValidatorAssignments) {
      publish('medicalLabOrder.assignment_revoked', { orderId: order.id, labId: order.labId, assignmentId: assignment.id, userId: req.user!.id });
    }
    return res.json({ ok: true, data: serializeBigInt(await getOrder(order.id)) } satisfies ApiResponse);
  } catch (e: any) {
    if (e instanceof MedicalLabPendingPaymentCancellationError) {
      return res.status(409).json({
        ok: false,
        error: e.message,
        code: 'MEDICAL_LAB_PAYMENT_PENDING_CANCELLATION_BLOCKED',
      } satisfies ApiResponse);
    }
    return res.status(400).json({ ok: false, error: e.message || 'Не удалось изменить статус' } satisfies ApiResponse);
  }
});

medicalLabLifecycleRouter.post('/orders/:id/results', async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canAccessOrder(req.user!, order, true))) return res.status(403).json({ ok: false, error: 'Нет доступа' });
    if (!(await ensureClinicSubscriptionWritableIfClinicActor(req, res, order.clinicId))) return;
    if (String(req.user?.organizationType || '').toUpperCase() !== 'LABORATORY'
      || !(await requireMedicalLabCapability(req.user, 'result.write'))) {
      return res.status(403).json({ ok: false, error: 'Ввод результатов доступен только уполномоченному сотруднику лаборатории', code: 'MEDICAL_LAB_RESULT_ENTRY_FORBIDDEN' });
    }
    if (order.status !== 'processing') {
      return res.status(409).json({ ok: false, error: 'Сначала переведите образец в этап исследования', code: 'MEDICAL_LAB_NOT_PROCESSING' });
    }

    const tests = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; result: string | null; resultText: string | null; metadata: unknown }>>(
      `SELECT "id","name","result","resultText","metadata" FROM "medical_lab_order_tests" WHERE "orderId"=$1 ORDER BY "createdAt" ASC`,
      order.id,
    );
    const validation = validateMedicalLabResultSet(tests, req.body?.results);
    if (validation.ok === false) return res.status(400).json({ ok: false, error: validation.message, code: validation.code });

    const submittedAt = new Date().toISOString();
    await prisma.$transaction(async (tx) => {
      const lockedOrders = await tx.$queryRawUnsafe<Array<{ status: string }>>(
        `SELECT "status" FROM "medical_lab_orders" WHERE "id"=$1 AND "labId"=$2 FOR UPDATE`,
        order.id, order.labId,
      );
      if (!lockedOrders[0] || lockedOrders[0].status !== 'processing') {
        throw new Error('Направление изменилось до сохранения результатов. Обновите карточку.');
      }
      const lockedTests = await tx.$queryRawUnsafe<Array<{ id: string; name: string; result: string | null; resultText: string | null; metadata: unknown }>>(
        `SELECT "id","name","result","resultText","metadata"
           FROM "medical_lab_order_tests" WHERE "orderId"=$1 ORDER BY "createdAt" ASC FOR UPDATE`,
        order.id,
      );
      const lockedValidation = validateMedicalLabResultSet(lockedTests, req.body?.results);
      if (lockedValidation.ok === false) throw new Error(lockedValidation.message);
      for (const result of lockedValidation.results) {
        const existing = lockedTests.find((test) => test.id === result.id);
        const metadata = {
          ...jsonObject(existing?.metadata),
          resultEnteredByUserId: req.user!.id,
          resultEnteredAt: submittedAt,
        };
        await tx.$executeRawUnsafe(
          `UPDATE "medical_lab_order_tests"
             SET "result"=$1,"unit"=$2,"referenceRange"=$3,"flag"=$4,"resultText"=$5,"metadata"=$6::jsonb,"updatedAt"=CURRENT_TIMESTAMP
           WHERE "id"=$7 AND "orderId"=$8`,
          result.result, result.unit, result.referenceRange, result.flag, result.resultText,
          JSON.stringify(metadata), result.id, order.id,
        );
      }
      const changed = await tx.$executeRawUnsafe(
        `UPDATE "medical_lab_orders" SET "status"='result_ready',"resultReadyAt"=CURRENT_TIMESTAMP,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$1 AND "status"='processing'`,
        order.id,
      );
      if (changed !== 1) throw new Error('Medical laboratory order changed while results were being saved');
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_events" ("id","orderId","clinicId","fromStatus","toStatus","note","actorUserId","createdAt")
         VALUES ($1,$2,$3,'processing','result_ready',$4,$5,CURRENT_TIMESTAMP)`,
        uid(), order.id, order.clinicId, 'Полный набор результатов сохранён; ожидает независимого QC.', req.user!.id,
      );
    });
    publish('medicalLabResult.ready', { orderId: order.id, clinicId: order.clinicId || undefined, patientId: order.patientId, treatmentCaseId: order.treatmentCaseId, userId: req.user!.id });
    return res.json({ ok: true, data: serializeBigInt(await getOrder(order.id)) } satisfies ApiResponse);
  } catch (e: any) { return res.status(400).json({ ok: false, error: e.message || 'Не удалось сохранить результаты' } satisfies ApiResponse); }
});

medicalLabLifecycleRouter.post('/orders/:id/quality-control', async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canAccessOrder(req.user!, order, true))) return res.status(403).json({ ok: false, error: 'Нет доступа' });
    if (String(req.user?.organizationType || '').toUpperCase() !== 'LABORATORY'
      || !(await requireMedicalLabCapability(req.user, 'quality.perform'))) {
      return res.status(403).json({ ok: false, error: 'Контроль качества доступен только уполномоченной роли лаборатории', code: 'MEDICAL_LAB_QC_FORBIDDEN' });
    }
    if (order.status !== 'result_ready') return res.status(409).json({ ok: false, error: 'Контроль качества возможен после внесения всех результатов' });
    const previousQualityControl = jsonObject(jsonObject(order.metadata).qualityControl);
    if (previousQualityControl.performedAt) {
      return res.status(409).json({
        ok: false,
        error: 'Решение QC уже зафиксировано. Для повторной проверки верните заказ на доработку и внесите новый полный набор результатов.',
        code: 'MEDICAL_LAB_QC_ALREADY_RECORDED',
      });
    }

    const decisionValue = String(req.body?.decision || '').trim().toLowerCase();
    if (decisionValue !== 'passed' && decisionValue !== 'failed') {
      return res.status(400).json({ ok: false, error: 'decision должен быть passed или failed' });
    }
    const decision: 'passed' | 'failed' = decisionValue;
    const qualityNote = String(req.body?.note || '').trim();
    if (decision === 'failed' && !qualityNote) {
      return res.status(400).json({ ok: false, error: 'При отклонении QC необходимо указать причину', code: 'MEDICAL_LAB_QC_REASON_REQUIRED' });
    }
    const tests = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; result: string | null; resultText: string | null; metadata: unknown }>>(
      `SELECT "id","name","result","resultText","metadata" FROM "medical_lab_order_tests" WHERE "orderId"=$1 ORDER BY "createdAt" ASC`,
      order.id,
    );
    const existingResults = tests.map((test) => ({
      id: test.id,
      result: test.result,
      resultText: test.resultText,
    }));
    const validation = validateMedicalLabResultSet(tests, existingResults);
    if (validation.ok === false) return res.status(409).json({ ok: false, error: validation.message, code: 'MEDICAL_LAB_RESULTS_INCOMPLETE' });
    const resultAuthors = new Set(tests.map((test) => String(jsonObject(test.metadata).resultEnteredByUserId || '')).filter(Boolean));
    if (resultAuthors.has(req.user!.id)) {
      return res.status(409).json({ ok: false, error: 'Контроль качества должен выполнить другой сотрудник, не вводивший результат', code: 'MEDICAL_LAB_SEPARATION_OF_DUTIES' });
    }

    const qualityControl = {
      decision,
      note: qualityNote || null,
      performedByUserId: req.user!.id,
      performedAt: new Date().toISOString(),
    };
    let qcAlreadyRecorded = false;
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ id: string; status: string; metadata: unknown }>>(
        `SELECT "id","status","metadata" FROM "medical_lab_orders" WHERE "id"=$1 FOR UPDATE`,
        order.id,
      );
      if (!locked[0] || locked[0].status !== 'result_ready') {
        throw new Error('Medical laboratory order changed before QC was recorded');
      }
      const lockedPreviousQualityControl = jsonObject(jsonObject(locked[0].metadata).qualityControl);
      if (lockedPreviousQualityControl.performedAt) {
        qcAlreadyRecorded = true;
        return;
      }
      const changed = await tx.$executeRawUnsafe(
        `UPDATE "medical_lab_orders"
           SET "metadata"=jsonb_set(COALESCE("metadata",'{}'::jsonb),'{qualityControl}',$1::jsonb,true),"updatedAt"=CURRENT_TIMESTAMP
         WHERE "id"=$2 AND "status"='result_ready'`,
        JSON.stringify(qualityControl), order.id,
      );
      if (changed !== 1) throw new Error('Medical laboratory order changed before QC was recorded');
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_events" ("id","orderId","clinicId","fromStatus","toStatus","note","actorUserId","createdAt")
         VALUES ($1,$2,$3,'result_ready',$4,$5,$6,CURRENT_TIMESTAMP)`,
        uid(), order.id, order.clinicId, decision === 'passed' ? 'qc_passed' : 'qc_failed',
        qualityControl.note, req.user!.id,
      );
    });
    if (qcAlreadyRecorded) {
      return res.status(409).json({
        ok: false,
        error: 'Решение QC уже зафиксировано. Для повторной проверки верните заказ на доработку и внесите новый полный набор результатов.',
        code: 'MEDICAL_LAB_QC_ALREADY_RECORDED',
      } satisfies ApiResponse);
    }
    publish('medicalLabQuality.completed', { orderId: order.id, clinicId: order.clinicId || undefined, patientId: order.patientId, decision, userId: req.user!.id });
    return res.json({ ok: true, data: serializeBigInt(await getOrder(order.id)) } satisfies ApiResponse);
  } catch (e: any) { return res.status(400).json({ ok: false, error: e.message || 'Не удалось выполнить контроль качества' } satisfies ApiResponse); }
});

medicalLabLifecycleRouter.post('/orders/:id/verify', async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canAccessOrder(req.user!, order, true))) return res.status(403).json({ ok: false, error: 'Нет доступа' });
    if (!(await ensureClinicSubscriptionWritableIfClinicActor(req, res, order.clinicId))) return;
    if (String(req.user?.organizationType || '').toUpperCase() !== 'LABORATORY'
      || !(await requireMedicalLabCapability(req.user, 'result.verify'))) {
      return res.status(403).json({ ok: false, error: 'Выпуск результата доступен только лабораторному валидатору', code: 'MEDICAL_LAB_VALIDATOR_REQUIRED' });
    }
    if (!order.labId || !(await hasMedicalLabOrderAssignment(order.id, order.labId, req.user!.id, ['validator'], true))) {
      return res.status(403).json({ ok: false, error: 'Для выпуска результата требуется активное персональное назначение валидатора', code: 'MEDICAL_LAB_VALIDATOR_ASSIGNMENT_REQUIRED' });
    }
    if (order.status !== 'result_ready') return res.status(409).json({ ok: false, error: 'Результат ещё не готов к верификации' });

    const tests = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; result: string | null; resultText: string | null; metadata: unknown }>>(
      `SELECT "id","name","result","resultText","metadata" FROM "medical_lab_order_tests" WHERE "orderId"=$1 ORDER BY "createdAt" ASC`,
      order.id,
    );
    const validation = validateMedicalLabResultSet(tests, tests.map((test) => ({
      id: test.id, result: test.result, resultText: test.resultText,
    })));
    if (validation.ok === false) return res.status(409).json({ ok: false, error: validation.message, code: 'MEDICAL_LAB_RESULTS_INCOMPLETE' });

    const qualityControl = jsonObject(jsonObject(order.metadata).qualityControl);
    if (qualityControl.decision !== 'passed' || !qualityControl.performedByUserId) {
      return res.status(409).json({ ok: false, error: 'До выпуска результата необходимо пройти независимый контроль качества', code: 'MEDICAL_LAB_QC_REQUIRED' });
    }
    if (qualityControl.performedByUserId === req.user!.id) {
      return res.status(409).json({ ok: false, error: 'Валидатор не может выпускать результат, который он сам проверял по QC', code: 'MEDICAL_LAB_SEPARATION_OF_DUTIES' });
    }
    const resultAuthors = new Set(tests.map((test) => String(jsonObject(test.metadata).resultEnteredByUserId || '')).filter(Boolean));
    if (resultAuthors.has(req.user!.id)) {
      return res.status(409).json({ ok: false, error: 'Валидатор не может выпустить собственный результат', code: 'MEDICAL_LAB_SEPARATION_OF_DUTIES' });
    }

    await prisma.$transaction(async (tx) => {
      // Lock order first, then the active assignment. Assignment revocation and
      // reassignment use the same lock order, so a concurrent revoke cannot
      // race between the preflight check and the final release write.
      const lockedOrders = await tx.$queryRawUnsafe<Array<{ status: string; metadata: unknown }>>(
        `SELECT "status","metadata" FROM "medical_lab_orders" WHERE "id"=$1 AND "labId"=$2 FOR UPDATE`,
        order.id, order.labId,
      );
      if (!lockedOrders[0] || lockedOrders[0].status !== 'result_ready') {
        throw new Error('Medical laboratory order changed before validation');
      }
      const activeAssignments = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "id" FROM "medical_lab_order_assignments"
          WHERE "orderId"=$1 AND "labId"=$2 AND "assignmentRole"='validator'
            AND "assigneeUserId"=$3 AND "status"='active'
          FOR UPDATE`,
        order.id, order.labId, req.user!.id,
      );
      if (!activeAssignments[0]) throw new Error('Активное назначение валидатора было отозвано до выпуска результата');

      const lockedTests = await tx.$queryRawUnsafe<Array<{ id: string; name: string; result: string | null; resultText: string | null; metadata: unknown }>>(
        `SELECT "id","name","result","resultText","metadata"
           FROM "medical_lab_order_tests" WHERE "orderId"=$1 ORDER BY "createdAt" ASC FOR UPDATE`,
        order.id,
      );
      const lockedValidation = validateMedicalLabResultSet(lockedTests, lockedTests.map((test) => ({
        id: test.id, result: test.result, resultText: test.resultText,
      })));
      if (lockedValidation.ok === false) throw new Error(lockedValidation.message);
      const lockedQualityControl = jsonObject(jsonObject(lockedOrders[0].metadata).qualityControl);
      if (lockedQualityControl.decision !== 'passed' || !lockedQualityControl.performedByUserId) {
        throw new Error('До выпуска результата необходимо пройти независимый контроль качества');
      }
      if (lockedQualityControl.performedByUserId === req.user!.id) {
        throw new Error('Валидатор не может выпускать результат, который он сам проверял по QC');
      }
      const lockedAuthors = new Set(lockedTests.map((test) => String(jsonObject(test.metadata).resultEnteredByUserId || '')).filter(Boolean));
      if (lockedAuthors.has(req.user!.id)) throw new Error('Валидатор не может выпустить собственный результат');

      const changed = await tx.$executeRawUnsafe(
        `UPDATE "medical_lab_orders" SET "status"='verified',"verifiedAt"=CURRENT_TIMESTAMP,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$1 AND "status"='result_ready'`,
        order.id,
      );
      if (changed !== 1) throw new Error('Medical laboratory order changed while being verified');
      await tx.$executeRawUnsafe(
        `UPDATE "medical_lab_order_tests" SET "verifiedAt"=CURRENT_TIMESTAMP,"verifiedByUserId"=$1,"updatedAt"=CURRENT_TIMESTAMP WHERE "orderId"=$2`,
        req.user!.id, order.id,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_events" ("id","orderId","clinicId","fromStatus","toStatus","note","actorUserId","createdAt")
         VALUES ($1,$2,$3,'result_ready','verified',$4,$5,CURRENT_TIMESTAMP)`,
        uid(), order.id, order.clinicId, 'Результат прошёл QC и независимую клиническую верификацию.', req.user!.id,
      );
      const completed = await tx.$executeRawUnsafe(
        `UPDATE "medical_lab_order_assignments"
            SET "status"='completed',"completedAt"=CURRENT_TIMESTAMP,"completedByUserId"=$1,"updatedAt"=CURRENT_TIMESTAMP
          WHERE "orderId"=$2 AND "labId"=$3 AND "assignmentRole"='validator'
            AND "assigneeUserId"=$1 AND "status"='active'`,
        req.user!.id, order.id, order.labId,
      );
      if (completed !== 1) throw new Error('Активное назначение валидатора изменилось во время выпуска результата');
    });
    publish('medicalLabResult.verified', { orderId: order.id, clinicId: order.clinicId || undefined, patientId: order.patientId, treatmentCaseId: order.treatmentCaseId, userId: req.user!.id });
    return res.json({ ok: true, data: serializeBigInt(await getOrder(order.id)) } satisfies ApiResponse);
  } catch (e: any) { return res.status(400).json({ ok: false, error: e.message || 'Не удалось подтвердить результат' } satisfies ApiResponse); }
});

medicalLabLifecycleRouter.post('/orders/:id/interpretation', async (req: AuthRequest, res) => {
  try {
    const order = await getOrder(req.params.id as string);
    if (!order) return res.status(404).json({ ok: false, error: 'Направление не найдено' });
    if (!(await canAccessOrder(req.user!, order, true))) return res.status(403).json({ ok: false, error: 'Нет доступа' });
    if (!(await ensureClinicSubscriptionWritableIfClinicActor(req, res, order.clinicId))) return;
    if (String(req.user?.organizationType || '').toUpperCase() !== 'LABORATORY'
      || !(await requireMedicalLabCapability(req.user, 'result.interpret'))) {
      return res.status(403).json({ ok: false, error: 'Клиническая интерпретация доступна только уполномоченному врачу лаборатории', code: 'MEDICAL_LAB_DOCTOR_REQUIRED' });
    }
    if (!order.labId || !(await hasMedicalLabOrderAssignment(order.id, order.labId, req.user!.id, ['doctor'], true))) {
      return res.status(403).json({ ok: false, error: 'Для интерпретации требуется активное персональное назначение врача', code: 'MEDICAL_LAB_DOCTOR_ASSIGNMENT_REQUIRED' });
    }
    if (order.status !== 'verified') return res.status(409).json({ ok: false, error: 'Интерпретация выполняется только после верификации лабораторного результата' });
    const interpretation = String(req.body?.interpretation || '').trim();
    if (!interpretation) return res.status(400).json({ ok: false, error: 'Интерпретация не может быть пустой' });
    await prisma.$transaction(async (tx) => {
      const lockedOrders = await tx.$queryRawUnsafe<Array<{ status: string; interpretation: string | null }>>(
        `SELECT "status","interpretation" FROM "medical_lab_orders" WHERE "id"=$1 AND "labId"=$2 FOR UPDATE`,
        order.id, order.labId,
      );
      if (!lockedOrders[0] || lockedOrders[0].status !== 'verified' || String(lockedOrders[0].interpretation || '').trim()) {
        throw new Error('Результат уже не ожидает врачебной интерпретации');
      }
      const activeAssignments = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "id" FROM "medical_lab_order_assignments"
          WHERE "orderId"=$1 AND "labId"=$2 AND "assignmentRole"='doctor'
            AND "assigneeUserId"=$3 AND "status"='active'
          FOR UPDATE`,
        order.id, order.labId, req.user!.id,
      );
      if (!activeAssignments[0]) throw new Error('Активное назначение врача было отозвано до сохранения интерпретации');

      const changed = await tx.$executeRawUnsafe(
        `UPDATE "medical_lab_orders" SET "interpretation"=$1,"updatedAt"=CURRENT_TIMESTAMP
          WHERE "id"=$2 AND "status"='verified' AND ("interpretation" IS NULL OR BTRIM("interpretation")='')`,
        interpretation, order.id,
      );
      if (changed !== 1) throw new Error('Результат уже был интерпретирован другим сотрудником');
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_events" ("id","orderId","clinicId","fromStatus","toStatus","note","actorUserId","createdAt")
         VALUES ($1,$2,$3,'verified','interpreted',$4,$5,CURRENT_TIMESTAMP)`,
        uid(), order.id, order.clinicId, interpretation, req.user!.id,
      );
      const completed = await tx.$executeRawUnsafe(
        `UPDATE "medical_lab_order_assignments"
            SET "status"='completed',"completedAt"=CURRENT_TIMESTAMP,"completedByUserId"=$1,"updatedAt"=CURRENT_TIMESTAMP
          WHERE "orderId"=$2 AND "labId"=$3 AND "assignmentRole"='doctor'
            AND "assigneeUserId"=$1 AND "status"='active'`,
        req.user!.id, order.id, order.labId,
      );
      if (completed !== 1) throw new Error('Активное назначение врача изменилось во время сохранения интерпретации');
    });
    publish('medicalLabResult.interpreted', { orderId: order.id, clinicId: order.clinicId || undefined, patientId: order.patientId, treatmentCaseId: order.treatmentCaseId, userId: req.user!.id, source: 'human' });
    return res.json({ ok: true, data: serializeBigInt(await getOrder(order.id)) } satisfies ApiResponse);
  } catch (e: any) { return res.status(400).json({ ok: false, error: e.message || 'Не удалось сохранить интерпретацию' } satisfies ApiResponse); }
});
