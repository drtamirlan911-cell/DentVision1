import { Router } from 'express';
import { createHash } from 'node:crypto';
import type { Prisma, UserRole } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { requireSuperadmin } from '../../middleware/rbac.js';
import { hasOrganizationLegalOwnerAuthority } from '../../lib/organizationLegalAccess.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { uid, paginate, paginatedResponse } from '../../lib/helpers.js';
import branchesRouter from '../branches/branches.routes.js';
import { ensureOrganizationBranchStatusHistoryBaseline, recordOrganizationBranchStatusEvent } from '../branches/branchStatusHistory.js';
import { generateTokens } from '../../lib/jwt.js';
import { resolveAuthContext, resolveOrganizationRoleKey } from '../../lib/authContext.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { createNotificationForMany, NOTIFICATION_TYPES } from '../../services/notification.service.js';
import { ensureLegalTrustPackage, getLegalPartnerForContext, hasVerifiedKazakhstanEds } from '../legal/legal.trust.service.js';
import { requiredLegalDocumentTypes } from '../legal/legal.service.js';
import { normalizeKazakhstanLegalIdentifiers } from '../legal/kazakhstanLegalIdentifiers.js';
import { TRIAL_DAYS } from '../billing/clinicSubscription.service.js';
import { resolveClinicAccess as resolveClinicSubscriptionAccess } from '../billing/planEntitlements.js';

export const organizationsRouter = Router();

organizationsRouter.use(authenticate);
organizationsRouter.use('/branches', branchesRouter);

/** Universal self-service onboarding for every organization type already supported by the backend. */
const SELF_SERVICE_TYPES = {
  clinic: { orgType: 'CLINIC', nextPath: '/crm/schedule' },
  dental_lab: { orgType: 'LABORATORY', nextPath: '/diagnostics/lab' },
  medical_lab: { orgType: 'LABORATORY', nextPath: '/diagnostics/lab?workspace=medical-lab' },
  diagnostic_center: { orgType: 'DIAGNOSTIC_CENTER', nextPath: '/diagnostics/center' },
  academy: { orgType: 'ACADEMY', nextPath: '/academy/workspace' },
  supplier: { orgType: 'SUPPLIER_COMPANY', nextPath: '/supplier' },
  employer: { orgType: 'EMPLOYER', nextPath: '/employer' },
} as const;

type SelfServiceType = keyof typeof SELF_SERVICE_TYPES;

function selfServiceRoleKey(type: SelfServiceType): string {
  switch (type) {
    case 'clinic': return 'owner';
    case 'diagnostic_center': return 'diagnostic_owner';
    case 'medical_lab': return 'medical_lab_owner';
    case 'dental_lab': return 'dental_lab_owner';
    case 'supplier': return 'seller';
    case 'academy': return 'academy_owner';
    case 'employer': return 'employer_owner';
  }
}

function selfServiceType(value: unknown): SelfServiceType | null {
  const key = String(value || '').trim().toLowerCase() as SelfServiceType;
  return Object.prototype.hasOwnProperty.call(SELF_SERVICE_TYPES, key) ? key : null;
}

async function ensurePersonRole(
  tx: Prisma.TransactionClient,
  userId: string,
  organizationId: string,
  roleKey: string,
) {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, firstName: true, lastName: true, email: true } });
  if (!user) throw new Error('Пользователь не найден');
  const organization = await tx.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true } });
  if (!organization) throw new Error('Организация не найдена');
  const person = await tx.person.upsert({
    where: { originalType_originalId: { originalType: 'SelfServiceOwner', originalId: `${organizationId}:${userId}` } },
    update: { fullName: `${user.firstName} ${user.lastName}`.trim() || organization.name, organizationId, userId: user.id, email: user.email },
    create: { id: uid(), fullName: `${user.firstName} ${user.lastName}`.trim() || organization.name, personType: 'STAFF', organizationId, userId: user.id, email: user.email, originalType: 'SelfServiceOwner', originalId: `${organizationId}:${userId}` },
  });
  const role = await tx.role.findUnique({ where: { key: roleKey } });
  if (!role) throw new Error(`Роль ${roleKey} не найдена`);
  const scopeKey = `organization:${organizationId}`;
  await tx.personRole.upsert({
    where: { personId_roleId_scopeKey: { personId: person.id, roleId: role.id, scopeKey } },
    update: { scopeType: 'organization', scopeId: organizationId },
    create: { personId: person.id, roleId: role.id, scopeType: 'organization', scopeId: organizationId, scopeKey },
  });
  return person.id;
}

/** Upgrade a legacy self-service Academy assignment without granting platform-wide academy.manage. */
async function ensureAcademyOwnerPersonRole(
  tx: Prisma.TransactionClient,
  userId: string,
  academyId: string,
  organizationId: string,
  personId: string,
) {
  const academy = await tx.academy.findFirst({ where: { id: academyId, ownerId: userId }, select: { id: true } });
  if (!academy) throw new Error('Только зарегистрированный владелец может управлять этой академией');
  const role = await tx.role.findUnique({ where: { key: 'academy_owner' } });
  if (!role) throw new Error('Роль academy_owner не найдена. Выполните обновление ролей IAM.');
  const scopeKey = `organization:${organizationId}`;
  await tx.personRole.deleteMany({
    where: { personId, scopeType: 'organization', scopeId: organizationId, role: { key: { in: ['owner', 'lecturer'] } } },
  });
  await tx.personRole.upsert({
    where: { personId_roleId_scopeKey: { personId, roleId: role.id, scopeKey } },
    update: { scopeType: 'organization', scopeId: organizationId },
    create: { personId, roleId: role.id, scopeType: 'organization', scopeId: organizationId, scopeKey },
  });
}

/** Expired clinic trials retain read access but cannot mutate the canonical organization context. */
async function requireOrganizationClinicWritable(req: AuthRequest, res: any, next: any) {
  if (req.user?.role === 'SUPERADMIN') return next();
  const candidateId = String(
    req.user?.organizationId ||
    req.header('X-DentVision-Organization-Id') ||
    req.header('X-DentVision-Workspace-Id') ||
    req.user?.clinicId || '',
  ).trim();
  if (!candidateId) return next();
  try {
    const organization = await prisma.organization.findFirst({
      where: { OR: [{ id: candidateId }, { originalType: 'Clinic', originalId: candidateId }] },
      select: { type: true, originalId: true, archivedAt: true },
    });
    if (organization?.archivedAt) return res.status(404).json({ ok: false, error: 'Организация не найдена' });
    const clinicId = organization?.type === 'CLINIC' ? organization.originalId : (!organization ? candidateId : null);
    if (!clinicId) return next();
    const access = await resolveClinicSubscriptionAccess(clinicId);
    if (!access) return res.status(404).json({ ok: false, error: 'Клиника не найдена' });
    if (access.writeBlocked) return res.status(402).json({ ok: false, error: 'Срок пробного периода завершён. Организационные изменения доступны только после продления подписки.', code: 'SUBSCRIPTION_EXPIRED', data: { upgradePath: '/crm/billing' } });
    return next();
  } catch (error) {
    console.error('[organizations] subscription write guard', error);
    return res.status(503).json({ ok: false, error: 'Не удалось проверить подписку организации', code: 'CLINIC_ACCESS_UNVERIFIED' });
  }
}

async function currentOrganizationPerson(userId: string, requestedOrganizationId?: string | null) {
  const organizationId = String(requestedOrganizationId || '').trim();
  return prisma.person.findFirst({
    where: {
      userId,
      organizationId: { not: null },
      ...(organizationId ? { organizationId } : {}),
      organization: { archivedAt: null },
      personRoles: {
        some: organizationId
          ? { scopeType: 'organization', scopeId: organizationId }
          : { scopeType: 'organization' },
      },
    },
    orderBy: { createdAt: 'asc' },
    include: { organization: true },
  });
}

function setAuthCookies(res: any, accessToken: string, refreshToken: string) {
  res.cookie('accessToken', accessToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', maxAge: 24 * 60 * 60 * 1000, path: '/' });
  res.cookie('refreshToken', refreshToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', maxAge: 7 * 24 * 60 * 60 * 1000, path: '/' });
}

organizationsRouter.post('/self-service', async (req: AuthRequest, res) => {
  try {
    const type = selfServiceType(req.body?.type);
    if (!type) return res.status(400).json({ ok: false, error: `Неподдерживаемый тип. Доступно: ${Object.keys(SELF_SERVICE_TYPES).join(', ')}` } satisfies ApiResponse);
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ ok: false, error: 'Название обязательно' } satisfies ApiResponse);

    const city = req.body?.city ? String(req.body.city).trim() : null;
    const address = req.body?.address ? String(req.body.address).trim() : null;
    const phone = req.body?.phone ? String(req.body.phone).trim() : null;
    const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : req.user?.email || null;
    const taxId = req.body?.taxId ? String(req.body.taxId).trim() : null;
    // Self-service submissions must be retry-safe. Prefer the client idempotency key;
    // keep a deterministic compatibility key for older callers that do not send one.
    const suppliedIdempotencyKey = String(req.header('Idempotency-Key') || req.body?.idempotencyKey || '').trim();
    const idempotencyKey = suppliedIdempotencyKey || createHash('sha256')
      .update([req.user!.id, type, name, city || '', address || '', phone || '', email || '', taxId || ''].join('|'))
      .digest('hex');

    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dentvision.onboarding:${idempotencyKey}`}))`;
      const existingPeople = await tx.person.findMany({ where: { userId: req.user!.id, organizationId: { not: null }, organization: { archivedAt: null } }, include: { organization: true } });
      const existing = existingPeople.find((person) => {
        const settings = person.organization?.settings;
        return settings && typeof settings === 'object' && !Array.isArray(settings) && (settings as any).onboardingKey === idempotencyKey;
      });
      if (existing?.organization) {
        const org = existing.organization;
        const settings = (org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings)) ? org.settings as Record<string, unknown> : {};
        const originalId = String(org.originalId || '');
        if (type === 'academy' && originalId) await ensureAcademyOwnerPersonRole(tx, req.user!.id, originalId, org.id, existing.id);
        // Repair a legacy self-service clinic that predates trial bootstrap
        // without resetting the clock on idempotent retries.
        if (type === 'clinic' && originalId && settings.selfServiceType === 'clinic') {
          const existingSubscription = await tx.subscription.findUnique({ where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: originalId } } });
          if (!existingSubscription) {
            const originalClinic = await tx.clinic.findUnique({ where: { id: originalId }, select: { id: true, createdAt: true, plan: true } });
            if (originalClinic) {
              const periodEnd = new Date(originalClinic.createdAt);
              periodEnd.setDate(periodEnd.getDate() + TRIAL_DAYS);
              await tx.subscription.create({
                data: {
                  ownerType: 'CLINIC',
                  ownerId: originalId,
                  plan: 'enterprise',
                  status: periodEnd.getTime() <= Date.now() ? 'expired' : 'trialing',
                  periodEnd,
                },
              });
              if (originalClinic.plan === 'DEMO') {
                await tx.clinic.update({ where: { id: originalId }, data: { plan: 'ENTERPRISE' } });
              }
            }
          }
        }
        const defaultBranch = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "branches" WHERE "organization_id" = ${org.id} ORDER BY "isDefault" DESC, "created_at" ASC LIMIT 1
        `;
        return { entityId: originalId, organizationId: org.id, entity: null, personId: existing.id, branchId: defaultBranch[0]?.id || null, idempotent: true, existingSettings: settings };
      }
      let entityId: string;
      let organizationId: string;
      let entity: unknown;

      if (type === 'clinic') {
        entityId = uid();
        const periodEnd = new Date();
        periodEnd.setDate(periodEnd.getDate() + TRIAL_DAYS);
        entity = await tx.clinic.create({ data: { id: entityId, name, city, address, phone, plan: 'ENTERPRISE', active: true } });
        await tx.subscription.create({ data: { ownerType: 'CLINIC', ownerId: entityId, plan: 'enterprise', status: 'trialing', periodEnd } });
        organizationId = uid();
        await tx.organization.create({ data: { id: organizationId, name, type: 'CLINIC' as any, taxId, address, phone, email, originalType: 'Clinic', originalId: entityId, settings: { lifecycle: 'PENDING_VERIFICATION', verification: 'PENDING', ecosystemVisible: false, legal: { status: 'PENDING' }, onboardingKey: idempotencyKey, selfServiceType: type } as any } });
        await tx.clinicMember.create({ data: { userId: req.user!.id, clinicId: entityId, role: 'OWNER' } });
      } else if (type === 'diagnostic_center') {
        entityId = uid();
        entity = await tx.diagnosticCenter.create({ data: { id: entityId, name, city: city || undefined, address: address || undefined, phone: phone || undefined, email: email || undefined, active: true } });
        const canonicalOrganization = await tx.organization.upsert({ where: { originalType_originalId: { originalType: 'DiagnosticCenter', originalId: entityId } }, update: { name, address, phone, email, taxId, settings: { lifecycle: 'PENDING_VERIFICATION', verification: 'PENDING', ecosystemVisible: false, legal: { status: 'PENDING' }, onboardingKey: idempotencyKey, selfServiceType: type } as any }, create: { id: uid(), name, type: 'DIAGNOSTIC_CENTER' as any, address, phone, email, taxId, contacts: city ? { city } : undefined, originalType: 'DiagnosticCenter', originalId: entityId, settings: { lifecycle: 'PENDING_VERIFICATION', verification: 'PENDING', ecosystemVisible: false, legal: { status: 'PENDING' }, onboardingKey: idempotencyKey, selfServiceType: type } as any } });
        organizationId = canonicalOrganization.id;
        await tx.diagnosticCenterMember.create({ data: { id: uid(), centerId: entityId, userId: req.user!.id, role: 'owner' } });
      } else if (type === 'dental_lab' || type === 'medical_lab') {
        entityId = uid();
        entity = await tx.laboratory.create({ data: { id: entityId, name, city: city || undefined, address: address || undefined, phone: phone || undefined, email: email || undefined, active: true } });
        const canonicalOrganization = await tx.organization.upsert({ where: { originalType_originalId: { originalType: 'Laboratory', originalId: entityId } }, update: { name, address, phone, email, taxId, settings: { lifecycle: 'PENDING_VERIFICATION', verification: 'PENDING', ecosystemVisible: false, legal: { status: 'PENDING' }, laboratoryType: type === 'dental_lab' ? 'DENTAL_LAB' : 'MEDICAL_LAB', onboardingKey: idempotencyKey, selfServiceType: type } as any }, create: { id: uid(), name, type: 'LABORATORY' as any, address, phone, email, taxId, originalType: 'Laboratory', originalId: entityId, settings: { lifecycle: 'PENDING_VERIFICATION', verification: 'PENDING', ecosystemVisible: false, legal: { status: 'PENDING' }, laboratoryType: type === 'dental_lab' ? 'DENTAL_LAB' : 'MEDICAL_LAB', onboardingKey: idempotencyKey, selfServiceType: type } as any } });
        organizationId = canonicalOrganization.id;
        await tx.laboratoryMember.create({ data: { id: uid(), labId: entityId, userId: req.user!.id, role: 'owner' } });
      } else if (type === 'supplier') {
        entityId = uid();
        entity = await tx.supplier.create({ data: { id: entityId, name, kind: 'SUPPLIER', bin: taxId, legalAddress: address, contactPerson: `${req.user!.firstName} ${req.user!.lastName}`.trim() || null, phone, email, status: 'pending', commissionRate: 800, members: { create: { userId: req.user!.id, role: 'owner' } } } });
        organizationId = uid();
        await tx.organization.create({ data: { id: organizationId, name, type: 'SUPPLIER_COMPANY' as any, taxId, address, phone, email, originalType: 'Supplier', originalId: entityId, settings: { lifecycle: 'PENDING_VERIFICATION', verification: 'PENDING', ecosystemVisible: false, legal: { status: 'PENDING' }, onboardingKey: idempotencyKey, selfServiceType: type } as any } });
      } else if (type === 'academy') {
        entityId = uid();
        entity = await tx.academy.create({ data: { id: entityId, name, city: city || null, ownerId: req.user!.id } });
        organizationId = uid();
        await tx.organization.create({ data: { id: organizationId, name, type: 'ACADEMY' as any, taxId, address, phone, email, originalType: 'Academy', originalId: entityId, settings: { lifecycle: 'PENDING_VERIFICATION', verification: 'PENDING', ecosystemVisible: false, legal: { status: 'PENDING' }, onboardingKey: idempotencyKey, selfServiceType: type } as any } });
      } else {
        // Employer is a first-class organization workspace, not a clinicName field
        // or a platform-global job poster. The canonical owner role is scoped
        // below by ensurePersonRole() and the initial branch is assigned to that owner.
        entityId = uid();
        organizationId = uid();
        entity = await tx.organization.create({
          data: {
            id: organizationId,
            name,
            type: 'EMPLOYER',
            taxId,
            address,
            phone,
            email,
            originalType: 'JobEmployer',
            originalId: entityId,
            settings: { lifecycle: 'PENDING_VERIFICATION', verification: 'PENDING', ecosystemVisible: false, legal: { status: 'PENDING' }, onboardingKey: idempotencyKey, selfServiceType: type, hiringEnabled: false } as any,
          },
        });
      }

      const scopedRoleKey = selfServiceRoleKey(type);
      const personId = await ensurePersonRole(tx, req.user!.id, organizationId, scopedRoleKey);

      // Every self-service organization starts with one real operational branch.
      // Establish the branch-history baseline before the initial branch is inserted.
      const branchId = uid();
      const branchCode = (name.trim().toUpperCase().replace(/[^A-ZА-Я0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 32) || 'MAIN');
      await ensureOrganizationBranchStatusHistoryBaseline(tx, organizationId);
      await tx.$executeRaw`
        INSERT INTO "branches"
          ("id", "organization_id", "clinic_id", "code", "name", "city", "address", "phone", "active", "isDefault", "created_at", "updated_at", "settings")
        VALUES
          (${branchId}, ${organizationId}, ${type === 'clinic' ? entityId : null}, ${branchCode}, ${name.trim()}, ${city}, ${address}, ${phone}, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
      `;
      await recordOrganizationBranchStatusEvent(tx, {
        branchId, organizationId, active: true, actorUserId: req.user!.id, source: 'created',
      });
      await tx.branchMember.upsert({
        where: { personId_branchId: { personId, branchId } },
        update: {},
        create: { id: uid(), personId, branchId },
      });

      // Global user role must not become an authorization shortcut for partner
      // organizations. Clinic ownership keeps the legacy OWNER role for clinic
      // compatibility; partner/academy ownership is scoped by PersonRole + JWT
      // Active Workspace context.
      if (type === 'clinic') {
        await tx.user.update({ where: { id: req.user!.id }, data: { role: 'OWNER' } });
      }
      return { entityId, organizationId, entity, personId, branchId, scopedRoleKey, idempotent: false, existingSettings: null };
    });

    if (result.idempotent) {
      const authContext = await resolveAuthContext(req.user!.id, { organizationId: result.organizationId });
      if (authContext.organizationId !== result.organizationId) throw new Error('Не удалось установить контекст существующей организации');
      const scopedRoleKey = await resolveOrganizationRoleKey(req.user!.id, result.organizationId);
      const role = String(scopedRoleKey || selfServiceRoleKey(type)).toUpperCase();
      const tokens = generateTokens({ sub: req.user!.id, email: req.user!.email, role: role as UserRole, ...authContext, branchId: result.branchId || undefined, sessionId: req.user!.sessionId });
      setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
      return res.status(200).json({ ok: true, data: { entityId: result.entityId, organizationId: result.organizationId, type, verification: String((result.existingSettings as any)?.verification || 'PENDING'), nextPath: SELF_SERVICE_TYPES[type].nextPath, idempotent: true, ...tokens } } satisfies ApiResponse);
    }

    const superadmins = await prisma.user.findMany({ where: { role: 'SUPERADMIN' }, select: { id: true } });
    await createNotificationForMany(superadmins.map((u) => u.id), { type: NOTIFICATION_TYPES.NEW_ORGANIZATION, title: 'Новая организация создана', message: `Создана организация «${name}». Требуется проверка юридических данных и оформление документов.`, link: `/admin/organizations?organizationId=${result.organizationId}`, force: true });

    // The JWT must carry the scoped partner role. Global User.role remains a
    // legacy compatibility field and must never become a tenant-wide OWNER
    // authorization shortcut for partner workspaces.
    const authContext = await resolveAuthContext(req.user!.id, { organizationId: result.organizationId });
    if (authContext.organizationId !== result.organizationId) {
      throw new Error('Не удалось установить контекст созданной организации');
    }
    const tokens = generateTokens({
      sub: req.user!.id,
      email: req.user!.email,
      role: String(result.scopedRoleKey || '').toUpperCase() as UserRole,
      ...authContext,
      branchId: result.branchId,
      sessionId: req.user!.sessionId,
    });
    setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

    return res.status(201).json({ ok: true, data: { ...result, type, verification: 'PENDING', nextPath: SELF_SERVICE_TYPES[type].nextPath, ...tokens } } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] self-service onboarding error:', error);
    return res.status(400).json({ ok: false, error: error instanceof Error ? error.message : 'Не удалось создать организацию' } satisfies ApiResponse);
  }
});


// Owner-facing organization control center. These routes deliberately live
// before the SuperAdmin-only management surface below.
organizationsRouter.get('/me', async (req: AuthRequest, res) => {
  try {
    const requestedOrganizationId = String(
      req.user?.organizationId ||
      req.header('X-DentVision-Organization-Id') ||
      req.header('X-DentVision-Workspace-Id') ||
      '',
    ).trim();
    const person = await currentOrganizationPerson(req.user!.id, requestedOrganizationId);
    if (!person?.organization) return res.status(404).json({ ok: false, error: 'У вас нет организации' } satisfies ApiResponse);

    const org = person.organization;
    const canManageLegal = await hasOrganizationLegalOwnerAuthority(
      req.user!.id,
      org.id,
      org.type,
    );
    const branches = await prisma.$queryRaw<Array<{
      id: string; code: string; name: string; city: string | null; address: string | null;
      phone: string | null; active: boolean; is_default: boolean; settings: unknown;
    }>>`
      SELECT "id","code","name","city","address","phone","active","isDefault" AS is_default,"settings"
      FROM "branches" WHERE "organization_id" = ${org.id}
      ORDER BY "isDefault" DESC, "created_at" ASC
    `;
    return res.json({ ok: true, data: { organization: org, person, branches, canManageLegal } } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] me error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить организацию' } satisfies ApiResponse);
  }
});

organizationsRouter.patch('/me', requireOrganizationClinicWritable, async (req: AuthRequest, res) => {
  try {
    const requestedOrganizationId = String(
      req.user?.organizationId ||
      req.header('X-DentVision-Organization-Id') ||
      req.header('X-DentVision-Workspace-Id') ||
      '',
    ).trim();
    const person = await currentOrganizationPerson(req.user!.id, requestedOrganizationId);
    if (!person?.organization) return res.status(404).json({ ok: false, error: 'У вас нет организации' });
    const current = person.organization;
    // Partner organization identity is owner-governed. A member with access to
    // operational settings must not be able to rename the tenant or change its
    // official contact details by calling this endpoint directly.
    if (
      ['DIAGNOSTIC_CENTER', 'LABORATORY'].includes(String(current.type || '').toUpperCase()) &&
      !(await hasOrganizationLegalOwnerAuthority(req.user!.id, current.id, current.type))
    ) {
      return res.status(403).json({
        ok: false,
        error: 'Изменять профиль партнёрской организации может только её владелец',
        code: 'ORGANIZATION_LEGAL_OWNER_REQUIRED',
      });
    }
    const body = req.body || {};
    const data = {
      name: body.name === undefined ? current.name : String(body.name).trim(),
      taxId: body.taxId === undefined ? current.taxId : (body.taxId ? String(body.taxId).trim() : null),
      address: body.address === undefined ? current.address : (body.address ? String(body.address).trim() : null),
      phone: body.phone === undefined ? current.phone : (body.phone ? String(body.phone).trim() : null),
      email: body.email === undefined ? current.email : (body.email ? String(body.email).trim().toLowerCase() : null),
      logo: body.logo === undefined ? current.logo : (body.logo ? String(body.logo).trim() : null),
      contacts: body.contacts === undefined ? current.contacts : body.contacts,
    };
    if (!data.name) return res.status(400).json({ ok: false, error: 'Название организации обязательно' });
    const updated = await prisma.$transaction(async (tx) => {
      const organization = await tx.organization.update({ where: { id: current.id }, data });

      // Diagnostic and laboratory workspaces still read several profile fields
      // from their legacy operational tables. Keep both representations in sync
      // atomically so the profile form and every workspace list show one identity.
      if (current.type === 'DIAGNOSTIC_CENTER') {
        if (current.originalType !== 'DiagnosticCenter' || !current.originalId) {
          throw new Error('Не удалось связать профиль с диагностическим центром');
        }
        await tx.diagnosticCenter.update({
          where: { id: current.originalId },
          data: { name: data.name, address: data.address, phone: data.phone, email: data.email },
        });
      } else if (current.type === 'LABORATORY') {
        if (current.originalType !== 'Laboratory' || !current.originalId) {
          throw new Error('Не удалось связать профиль с лабораторией');
        }
        await tx.laboratory.update({
          where: { id: current.originalId },
          data: { name: data.name, address: data.address, phone: data.phone, email: data.email },
        });
      }

      return organization;
    });
    await auditFromReq(req, { action: 'organization.profile_updated', entity: 'organization', entityId: current.id });
    return res.json({ ok: true, data: updated } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] me update error:', error);
    return res.status(400).json({ ok: false, error: 'Не удалось сохранить профиль организации' } satisfies ApiResponse);
  }
});

organizationsRouter.get('/me/legal', async (req: AuthRequest, res) => {
  try {
    const requestedOrganizationId = String(
      req.user?.organizationId ||
      req.header('X-DentVision-Organization-Id') ||
      req.header('X-DentVision-Workspace-Id') ||
      '',
    ).trim();
    const person = await currentOrganizationPerson(req.user!.id, requestedOrganizationId);
    if (!person?.organization) {
      return res.status(404).json({ ok: false, error: 'У вас нет активной организации' } satisfies ApiResponse);
    }

    const organization = person.organization;
    if (!(await hasOrganizationLegalOwnerAuthority(req.user!.id, organization.id, organization.type))) {
      return res.status(403).json({
        ok: false,
        error: 'Юридические реквизиты доступны только уполномоченному владельцу организации',
        code: 'ORGANIZATION_LEGAL_OWNER_REQUIRED',
      } satisfies ApiResponse);
    }

    // Read only the legal package bound to this exact organization. A newly
    // registered workspace legitimately has no package yet; return null rather
    // than falling back to a legacy profile attached to the same user.
    const partner = await getLegalPartnerForContext(req.user!.id, organization.id);
    if (!partner) return res.json({ ok: true, data: null } satisfies ApiResponse);

    return res.json({
      ok: true,
      data: {
        id: partner.id,
        legalName: partner.legalName,
        bin: partner.bin,
        director: partner.director,
        address: partner.address,
        iban: partner.iban,
        phone: partner.phone,
        email: partner.email,
        type: partner.type,
        plan: partner.plan,
        legalDetails: partner.legalDetails,
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] me legal profile error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить юридический профиль организации' } satisfies ApiResponse);
  }
});

organizationsRouter.post('/me/legal', requireOrganizationClinicWritable, async (req: AuthRequest, res) => {
  try {
    const requestedOrganizationId = String(
      req.user?.organizationId ||
      req.header('X-DentVision-Organization-Id') ||
      req.header('X-DentVision-Workspace-Id') ||
      '',
    ).trim();
    const person = await currentOrganizationPerson(req.user!.id, requestedOrganizationId);
    if (!person?.organization) return res.status(404).json({ ok: false, error: 'У вас нет организации' });
    const org = person.organization; const body = req.body || {};
    if (!(await hasOrganizationLegalOwnerAuthority(req.user!.id, org.id, org.type))) {
      return res.status(403).json({ ok: false, error: 'Юридические документы может оформлять только уполномоченный владелец организации', code: 'ORGANIZATION_LEGAL_OWNER_REQUIRED' });
    }
    const legalName = String(body.legalName || '').trim();
    // Never infer a legal signatory from the logged-in user. The organisation
    // owner must enter the actual representative or authorised signatory.
    const director = String(body.director || '').trim();
    const address = String(body.address || '').trim();
    const phone = String(body.phone || org.phone || '').trim();
    const identifierResult = normalizeKazakhstanLegalIdentifiers({
      bin: body.bin || '',
      iban: body.iban || '',
      email: body.email || org.email || req.user!.email || '',
    });
    if (!legalName || !director || !address) {
      return res.status(400).json({
        ok: false,
        error: 'Заполните юридическое наименование, руководителя и юридический адрес.',
        code: 'LEGAL_REQUIRED_FIELDS_MISSING',
      });
    }
    if (identifierResult.ok === false) {
      return res.status(400).json({
        ok: false,
        error: identifierResult.error,
        code: identifierResult.code,
      });
    }
    const { bin, iban, email } = identifierResult;
    const orgSettings = (org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings)) ? org.settings as Record<string, unknown> : {};
    const laboratoryType = String(orgSettings.laboratoryType || '').toUpperCase();
    const legalTypeByOrganization: Record<string, string> = {
      CLINIC: 'CLINIC',
      CORPORATE: 'CORPORATE',
      DIAGNOSTIC_CENTER: 'DIAGNOSTIC_CENTER',
      ACADEMY: 'EDUCATION_CENTER',
      SUPPLIER_COMPANY: 'SUPPLIER',
      SUPPLIER: 'SUPPLIER',
    };
    const type = org.type === 'LABORATORY'
      ? (laboratoryType === 'DENTAL_LAB' ? 'DENTAL_LAB' : 'LABORATORY')
      : legalTypeByOrganization[String(org.type || '').toUpperCase()];
    if (!type) {
      return res.status(422).json({
        ok: false,
        error: 'Для этого типа организации юридический шаблон ещё не утверждён. Нельзя подменять его договором другого типа.',
        code: 'LEGAL_ORGANIZATION_TYPE_UNSUPPORTED',
      });
    }
    const pkg = await ensureLegalTrustPackage({ userId: req.user!.id, organizationId: org.id, type, legalName, bin, director, address, iban, phone, email, legalDetails: body.legalDetails });
    if (pkg.unsupportedType) {
      return res.status(422).json({
        ok: false,
        error: 'Для этого типа организации не настроен перечень юридических документов.',
        code: 'LEGAL_DOCUMENT_TYPES_UNSUPPORTED',
      });
    }
    if (pkg.missingTypes.length) {
      return res.status(409).json({
        ok: false,
        error: 'Пакет не сформирован: отсутствуют опубликованные обязательные шаблоны.',
        code: 'LEGAL_TEMPLATES_MISSING',
        missingTypes: pkg.missingTypes,
      });
    }
    if (!pkg.partner) {
      return res.status(409).json({
        ok: false,
        error: 'Не удалось сформировать полный юридический пакет организации.',
        code: 'LEGAL_PACKAGE_INCOMPLETE',
      });
    }
    const settings = (org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings)) ? org.settings as Record<string, unknown> : {};
    const updated = await prisma.organization.update({ where: { id: org.id }, data: { taxId: bin, address, settings: { ...settings, lifecycle: 'SIGNATURE_PENDING', verification: 'SUBMITTED', ecosystemVisible: false, legal: { status: 'DOCUMENTS_READY', partnerId: pkg.partner.id, ownerSigned: false, platformSigned: false } } } });
    await auditFromReq(req, { action: 'organization.legal_package_created', entity: 'organization', entityId: org.id, details: { partnerId: pkg.partner.id } });
    return res.json({ ok: true, data: { organization: updated, partner: pkg.partner, documents: pkg.documents, createdDocuments: pkg.createdDocuments || [] } });
  } catch (error) { return res.status(400).json({ ok: false, error: error instanceof Error ? error.message : 'Не удалось оформить юридический пакет' }); }
});

organizationsRouter.post('/me/verification', requireOrganizationClinicWritable, async (req: AuthRequest, res) => {
  try {
    const requestedOrganizationId = String(
      req.user?.organizationId ||
      req.header('X-DentVision-Organization-Id') ||
      req.header('X-DentVision-Workspace-Id') ||
      '',
    ).trim();
    const person = await currentOrganizationPerson(req.user!.id, requestedOrganizationId);
    if (!person?.organization) return res.status(404).json({ ok: false, error: 'У вас нет организации' });
    const org = person.organization;
    if (!(await hasOrganizationLegalOwnerAuthority(req.user!.id, org.id, org.type))) {
      return res.status(403).json({ ok: false, error: 'Юридическую подпись может подтвердить только уполномоченный владелец организации', code: 'ORGANIZATION_LEGAL_OWNER_REQUIRED' });
    }
    const partner = await getLegalPartnerForContext(req.user!.id, org.id);
    if (!partner) return res.status(400).json({ ok: false, error: 'Сначала заполните юридические реквизиты и сформируйте документы.' });
    const docs = await prisma.legalDocument.findMany({
      where: { partnerId: partner.id },
      include: { template: { select: { type: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const expectedTypes = requiredLegalDocumentTypes(partner.type);
    if (expectedTypes.length === 0) {
      return res.status(422).json({
        ok: false,
        error: 'Для этого типа юридического профиля не настроен утверждённый перечень документов.',
        code: 'LEGAL_DOCUMENT_TYPES_UNSUPPORTED',
      });
    }
    const documentsByType = new Map<string, (typeof docs)[number]>();
    for (const document of docs) {
      const type = String(document.template.type).toUpperCase();
      if (!documentsByType.has(type)) documentsByType.set(type, document);
    }
    const missingTypes = expectedTypes.filter((type) => !documentsByType.has(type));
    if (missingTypes.length) {
      return res.status(409).json({
        ok: false,
        error: 'Юридический пакет неполный. Не сформированы все обязательные документы.',
        code: 'LEGAL_DOCUMENTS_MISSING',
        missingTypes,
      });
    }
    const requiredDocs = expectedTypes.map((type) => documentsByType.get(type)!);
    const unsigned = requiredDocs.filter((document) => !hasVerifiedKazakhstanEds(document));
    if (unsigned.length) return res.status(409).json({
      ok: false,
      error: 'Для юридической верификации требуется действительная подпись ЭЦП НУЦ РК через подключённого провайдера. Внутреннее подтверждение DentVision не заменяет ЭЦП.',
      code: 'KAZAKHSTAN_EDS_REQUIRED',
      documentIds: unsigned.map((document) => document.id),
    });
    const settings = (org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings)) ? org.settings as Record<string, unknown> : {};
    const legal = (settings.legal && typeof settings.legal === 'object') ? settings.legal as Record<string, unknown> : {};
    const updated = await prisma.organization.update({ where: { id: org.id }, data: { settings: { ...settings, lifecycle: 'SIGNATURE_PENDING', verification: 'OWNER_SIGNED', ecosystemVisible: false, legal: { ...legal, ownerSigned: true, ownerSignedAt: new Date().toISOString() } } } });
    await auditFromReq(req, { action: 'organization.owner_signature_completed', entity: 'organization', entityId: org.id });
    const superadmins = await prisma.user.findMany({ where: { role: 'SUPERADMIN' }, select: { id: true } });
    await createNotificationForMany(superadmins.map((u) => u.id), { type: NOTIFICATION_TYPES.NEW_ORGANIZATION, title: 'Документы организации подписаны', message: `Организация «${org.name}» ожидает подпись DentVision.`, link: `/admin/organizations?organizationId=${org.id}`, force: true });
    return res.json({ ok: true, data: { organization: updated, verification: 'OWNER_SIGNED', ecosystemVisible: false } });
  } catch (error) { return res.status(400).json({ ok: false, error: 'Не удалось завершить подпись организации' }); }
});

// Soft-archive only the canonical organization context. The original Clinic,
// branches, memberships, documents, and clinical history remain intact.
organizationsRouter.delete('/:id', async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id || '').trim();
    // Organization lifecycle/archiving is owner governance, not routine ADMIN work.
    // Use the same canonical legal-owner contract as document signing. In
    // particular, an Academy lecturer is not automatically the Academy owner.
    const org = await prisma.organization.findFirst({ where: { id, archivedAt: null } });
    if (!org) return res.status(404).json({ ok: false, error: 'Организация не найдена или нет прав владельца' } satisfies ApiResponse);
    if (req.user?.role !== 'SUPERADMIN' && !(await hasOrganizationLegalOwnerAuthority(req.user!.id, org.id, org.type))) {
      return res.status(404).json({ ok: false, error: 'Организация не найдена или нет прав владельца' } satisfies ApiResponse);
    }

    // Resolve owner authorization before subscription status. This avoids
    // exposing another tenant's trial state to a caller who cannot archive it.
    if (req.user?.role !== 'SUPERADMIN' && org.type === 'CLINIC') {
      const clinicId = String(org.originalId || '').trim();
      if (!clinicId) return res.status(503).json({ ok: false, error: 'Не удалось подтвердить клинику организации', code: 'CLINIC_ACCESS_UNVERIFIED' } satisfies ApiResponse);
      try {
        const access = await resolveClinicSubscriptionAccess(clinicId);
        if (!access) return res.status(404).json({ ok: false, error: 'Клиника не найдена' } satisfies ApiResponse);
        if (access.writeBlocked) return res.status(402).json({
          ok: false,
          error: 'Срок пробного периода завершён. Данные доступны только для чтения; продлите подписку перед изменением организации.',
          code: 'SUBSCRIPTION_EXPIRED',
          data: { upgradePath: '/crm/billing' },
        } satisfies ApiResponse);
      } catch (error) {
        console.error('[organizations] archive subscription guard', error);
        return res.status(503).json({ ok: false, error: 'Не удалось проверить подписку организации', code: 'CLINIC_ACCESS_UNVERIFIED' } satisfies ApiResponse);
      }
    }

    const previousSettings = org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings)
      ? org.settings as Prisma.InputJsonObject : {};
    const archivedAt = new Date();
    const updated = await prisma.organization.update({
      where: { id },
      data: {
        archivedAt,
        settings: {
          ...previousSettings,
          archivePreviousLifecycle: typeof previousSettings.lifecycle === 'string' ? previousSettings.lifecycle : null,
          lifecycle: 'ARCHIVED',
          archivedAt: archivedAt.toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
    await auditFromReq(req, { action: 'organization.archived', entity: 'organization', entityId: id, details: { originalType: org.originalType, originalId: org.originalId, retained: true } });
    return res.json({ ok: true, data: { organization: updated, archived: true, retained: true } } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] archive error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось архивировать организацию' } satisfies ApiResponse);
  }
});

// Partner members also use this lookup; register it before the platform-only router guard.
organizationsRouter.get('/partner-lab-workspace', async (req: AuthRequest, res) => {
  try {
    const lookupId = String(req.query.organizationId || '').trim();
    if (!lookupId) {
      return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
    }

    const organizationSelect = { id: true, originalId: true, type: true, settings: true } as const;
    const canonicalOrganization = await prisma.organization.findFirst({
      where: { id: lookupId, type: 'LABORATORY', archivedAt: null },
      select: organizationSelect,
    });
    let organization = canonicalOrganization;
    if (!organization) {
      const legacyOrganizations = await prisma.organization.findMany({
        where: {
          type: 'LABORATORY',
          originalType: 'Laboratory',
          originalId: lookupId,
          archivedAt: null,
        },
        select: organizationSelect,
        take: 2,
      });
      if (legacyOrganizations.length > 1) {
        return res.status(409).json({ ok: false, error: 'Не удалось однозначно определить лабораторию по старому идентификатору' } satisfies ApiResponse);
      }
      organization = legacyOrganizations[0] || null;
    }
    if (!organization) {
      return res.status(404).json({ ok: false, error: 'Лаборатория не найдена' } satisfies ApiResponse);
    }

    // Platform Super Admin may inspect a selected catalogue workspace without
    // switching the signed-in user's active organization context.
    if (req.user?.role !== 'SUPERADMIN') {
      const requestedContextId = String(
        req.user?.organizationId ||
        req.header('X-DentVision-Organization-Id') ||
        req.header('X-DentVision-Workspace-Id') ||
        '',
      ).trim();
      if (requestedContextId !== organization.id) {
        return res.status(403).json({ ok: false, error: 'Активный контекст не соответствует лаборатории' } satisfies ApiResponse);
      }

      const [person, legacyMember] = await Promise.all([
        currentOrganizationPerson(req.user!.id, organization.id),
        organization.originalId
          ? prisma.laboratoryMember.findFirst({
              where: { labId: organization.originalId, userId: req.user!.id },
              select: { userId: true },
            })
          : Promise.resolve(null),
      ]);
      if (!person?.organization || person.organization.id !== organization.id) {
        if (!legacyMember) {
          return res.status(403).json({ ok: false, error: 'Нет доступа к настройкам лаборатории' } satisfies ApiResponse);
        }
      }
    }

    const sourceSettings = organization.settings && typeof organization.settings === 'object' && !Array.isArray(organization.settings)
      ? organization.settings as Record<string, unknown>
      : {};
    const laboratoryType = String(sourceSettings.laboratoryType || '').trim().toUpperCase();
    const selfServiceType = String(sourceSettings.selfServiceType || '').trim().toUpperCase();

    // Expose only the two public discriminator fields needed by the Team tab.
    return res.json({
      ok: true,
      data: {
        organization: {
          id: organization.id,
          type: organization.type,
          settings: { laboratoryType, selfServiceType },
        },
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] partner lab workspace settings error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось определить тип лаборатории' } satisfies ApiResponse);
  }
});

organizationsRouter.use(requireSuperadmin);

// Platform recovery path for an accidentally archived organization. Only the
// organization context is restored; linked domain data was never changed.
organizationsRouter.post('/:id/restore', async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const org = await prisma.organization.findUnique({ where: { id } });
    if (!org) return res.status(404).json({ ok: false, error: 'Организация не найдена' } satisfies ApiResponse);
    if (!org.archivedAt) return res.json({ ok: true, data: { organization: org, restored: false } } satisfies ApiResponse);
    const old = org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings)
      ? org.settings as Record<string, unknown> : {};
    const { archivePreviousLifecycle, archivedAt: _archivedAt, lifecycle: _lifecycle, ...settings } = old;
    const restored = await prisma.organization.update({
      where: { id },
      data: {
        archivedAt: null,
        settings: {
          ...settings,
          lifecycle: typeof archivePreviousLifecycle === 'string' ? archivePreviousLifecycle : 'PENDING_VERIFICATION',
        } as Prisma.InputJsonValue,
      },
    });
    await auditFromReq(req, { action: 'organization.restored', entity: 'organization', entityId: id, details: { retained: true } });
    return res.json({ ok: true, data: { organization: restored, restored: true, retained: true } } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] restore error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось восстановить организацию' } satisfies ApiResponse);
  }
});

organizationsRouter.get('/verification/queue', requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const organizations = await prisma.organization.findMany({ where: { archivedAt: null }, orderBy: { updatedAt: 'asc' } });
    const data = organizations
      .map((org) => {
        const settings = (org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings)) ? org.settings as Record<string, unknown> : {};
        return { ...org, verification: String(settings.verification || 'PENDING').toUpperCase() };
      })
      .filter((org) => ['SUBMITTED', 'OWNER_SIGNED', 'PENDING'].includes(org.verification));
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] verification queue error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить очередь проверки' } satisfies ApiResponse);
  }
});

organizationsRouter.post('/:id/verification', requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const status = String(req.body?.status || '').toUpperCase();
    const org = await prisma.organization.findUnique({ where: { id } });
    if (!org) return res.status(404).json({ ok: false, error: 'Организация не найдена' });

    const settings = (org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings))
      ? org.settings as Record<string, unknown>
      : {};
    const legal = (settings.legal && typeof settings.legal === 'object')
      ? settings.legal as Record<string, unknown>
      : {};

    if (status === 'APPROVED') {
      if (legal.ownerSigned !== true) {
        return res.status(409).json({
          ok: false,
          error: 'Нельзя активировать организацию до подтверждённой подписи владельца ЭЦП НУЦ РК.',
          code: 'KAZAKHSTAN_EDS_REQUIRED',
        });
      }

      // The JSON settings pointer is not an ownership boundary. Resolve the
      // canonical organization -> LegalPartner relation and require both
      // identifiers to agree before reading any contract evidence.
      const canonicalPartner = await getLegalPartnerForContext(req.user!.id, id);
      if (!canonicalPartner || !legal.partnerId || String(legal.partnerId) !== canonicalPartner.id) {
        return res.status(409).json({
          ok: false,
          error: 'Юридический профиль не привязан к этой организации.',
          code: 'LEGAL_PARTNER_CONTEXT_MISMATCH',
        });
      }

      const partner = await prisma.legalPartner.findUnique({
        where: { id: canonicalPartner.id },
        include: {
          documents: {
            include: { template: { select: { type: true } } },
            orderBy: { createdAt: 'desc' },
          },
        },
      });
      if (!partner) {
        return res.status(409).json({
          ok: false,
          error: 'Не найден юридический профиль организации.',
          code: 'LEGAL_PARTNER_MISSING',
        });
      }

      const expectedTypes = requiredLegalDocumentTypes(partner.type);
      if (expectedTypes.length === 0) {
        return res.status(422).json({
          ok: false,
          error: 'Для этого типа организации не настроен утверждённый перечень юридических документов.',
          code: 'LEGAL_DOCUMENT_TYPES_UNSUPPORTED',
        });
      }

      const documentsByType = new Map<string, (typeof partner.documents)[number]>();
      for (const document of partner.documents) {
        const type = String(document.template.type).toUpperCase();
        if (!documentsByType.has(type)) documentsByType.set(type, document);
      }

      const missingTypes = expectedTypes.filter((type) => !documentsByType.has(type));
      if (missingTypes.length) {
        return res.status(409).json({
          ok: false,
          error: 'Нельзя активировать организацию: отсутствуют обязательные юридические документы.',
          code: 'LEGAL_DOCUMENTS_MISSING',
          missingTypes,
        });
      }

      const requiredDocuments = expectedTypes.map((type) => documentsByType.get(type)!);
      const unsigned = requiredDocuments.filter((document) => !hasVerifiedKazakhstanEds(document));
      if (unsigned.length) {
        return res.status(409).json({
          ok: false,
          error: 'Публикация документа и внутреннее подтверждение не заменяют действительную подпись ЭЦП НУЦ РК.',
          code: 'KAZAKHSTAN_EDS_REQUIRED',
          documentIds: unsigned.map((document) => document.id),
        });
      }

      const updated = await prisma.organization.update({
        where: { id },
        data: {
          settings: {
            ...settings,
            lifecycle: 'ACTIVE_VERIFIED',
            verification: 'APPROVED',
            ecosystemVisible: true,
            legal: { ...legal, platformSigned: true, platformSignedAt: new Date().toISOString() },
          },
        },
      });
      await auditFromReq(req, { action: 'organization.platform_signature_completed', entity: 'organization', entityId: id });
      return res.json({ ok: true, data: { organization: updated, verification: 'APPROVED', ecosystemVisible: true } });
    }

    if (!['REJECTED', 'PENDING'].includes(status)) {
      return res.status(400).json({ ok: false, error: 'Статус должен быть APPROVED, REJECTED или PENDING' });
    }

    const updated = await prisma.organization.update({
      where: { id },
      data: {
        settings: {
          ...settings,
          lifecycle: status === 'REJECTED' ? 'REJECTED' : 'PENDING_VERIFICATION',
          verification: status,
          ecosystemVisible: false,
          verificationReviewedAt: new Date().toISOString(),
          verificationReviewedBy: req.user!.id,
        },
      },
    });
    await auditFromReq(req, { action: 'organization.verification_reviewed', entity: 'organization', entityId: id, details: { status } });
    return res.json({ ok: true, data: { organization: updated, verification: status, ecosystemVisible: false } });
  } catch (error) {
    console.error('[organizations] verification review failed:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось изменить статус проверки' });
  }
});

organizationsRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
    const type = req.query.type as string | undefined;
    const search = (req.query.search as string) || '';
    const where: Record<string, unknown> = {};
    if (type) where.type = type;
    if (search) where.name = { contains: search, mode: 'insensitive' };
    if (req.query.includeArchived !== 'true') where.archivedAt = null;
    const { skip, take } = paginate(page, limit);
    const [data, total] = await Promise.all([
      prisma.organization.findMany({ where, skip, take, orderBy: { name: 'asc' } }),
      prisma.organization.count({ where }),
    ]);
    return res.json({ ok: true, ...paginatedResponse(data, total, page, limit) } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] list error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить список организаций' } satisfies ApiResponse);
  }
});

organizationsRouter.get('/platform/partner-workspaces', requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const requestedType = String(req.query.type || '').trim().toUpperCase();
    if (!['DIAGNOSTIC_CENTER', 'LABORATORY'].includes(requestedType)) {
      return res.status(400).json({ ok: false, error: 'type должен быть DIAGNOSTIC_CENTER или LABORATORY' } satisfies ApiResponse);
    }
    const originalType = requestedType === 'DIAGNOSTIC_CENTER' ? 'DiagnosticCenter' : 'Laboratory';
    const organizations = await prisma.organization.findMany({
      where: {
        type: requestedType,
        originalType,
        originalId: { not: null },
        archivedAt: null,
      },
      select: { id: true, name: true, originalId: true },
      orderBy: { name: 'asc' },
    });
    const entityIds = organizations
      .map((organization) => organization.originalId)
      .filter((id): id is string => Boolean(id));
    const entities = requestedType === 'DIAGNOSTIC_CENTER'
      ? await prisma.diagnosticCenter.findMany({
          where: { id: { in: entityIds }, active: true },
          select: { id: true, name: true, city: true },
        })
      : await prisma.laboratory.findMany({
          where: { id: { in: entityIds }, active: true },
          select: { id: true, name: true, city: true },
        });
    const entityById = new Map(entities.map((entity) => [entity.id, entity]));
    const data = organizations.flatMap((organization) => {
      const entityId = organization.originalId;
      const entity = entityId ? entityById.get(entityId) : undefined;
      if (!entity || !entityId) return [];
      return [{
        id: entity.id,
        organizationId: organization.id,
        name: organization.name || entity.name,
        city: entity.city || null,
      }];
    });
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] platform partner workspace catalogue error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить каталог партнёрских организаций' } satisfies ApiResponse);
  }
});

organizationsRouter.get('/:id', async (req: AuthRequest, res) => {
  try {
    const org = await prisma.organization.findUnique({ where: { id: String(req.params.id) } });
    if (!org) return res.status(404).json({ ok: false, error: 'Организация не найдена' } satisfies ApiResponse);
    return res.json({ ok: true, data: org } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] get error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось получить организацию' } satisfies ApiResponse);
  }
});

organizationsRouter.post('/', async (req: AuthRequest, res) => {
  try {
    const { name, type, taxId, address, phone, email, logo, contacts, settings } = req.body as {
      name: string; type: string; taxId?: string; address?: string; phone?: string;
      email?: string; logo?: string; contacts?: Prisma.InputJsonValue; settings?: Prisma.InputJsonValue;
    };
    if (!name || !type) return res.status(400).json({ ok: false, error: 'name и type обязательны' } satisfies ApiResponse);
    const org = await prisma.organization.create({ data: { id: uid(), name, type, taxId, address, phone, email, logo, contacts, settings } });
    return res.status(201).json({ ok: true, data: org } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] create error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось создать организацию' } satisfies ApiResponse);
  }
});

organizationsRouter.patch('/:id', async (req: AuthRequest, res) => {
  try {
    const { name, type, taxId, address, phone, email, logo, contacts, settings } = req.body as {
      name?: string; type?: string; taxId?: string; address?: string; phone?: string;
      email?: string; logo?: string; contacts?: Prisma.InputJsonValue; settings?: Prisma.InputJsonValue;
    };
    const existing = await prisma.organization.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) return res.status(404).json({ ok: false, error: 'Организация не найдена' } satisfies ApiResponse);
    const org = await prisma.organization.update({ where: { id: String(req.params.id) }, data: { name, type, taxId, address, phone, email, logo, contacts, settings } });
    return res.json({ ok: true, data: org } satisfies ApiResponse);
  } catch (error) {
    console.error('[organizations] update error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось обновить организацию' } satisfies ApiResponse);
  }
});
