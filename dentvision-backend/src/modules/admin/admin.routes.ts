import { Router } from 'express';
import prisma from '../../lib/prisma.js';
import { env } from '../../config.js';
import { wipeApplicationData } from '../../../prisma/lib/reset-database.js';
import {
  seedDemoEnvironment,
  TEST_USER_PASSWORD,
  TEST_USERS,
  DEMO_CLINIC,
  DEMO_PATIENTS,
} from '../../../prisma/lib/seed-test-users.js';
import { authenticate } from '../../middleware/auth.js';
import { requireRole, requireSuperadmin, requireSuperAdminOperator, requirePlatformOwner, requirePlatformAdmin } from '../../middleware/rbac.js';
import { assertPasswordPolicy, hashPassword } from '../../lib/password.js';
import { writeAuditLog } from '../compliance/audit.service.js';
import { uid } from '../../lib/helpers.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { onboardPartner } from '../legal/legal.service.js';
import { CLINIC_SAAS_PLANS } from '../billing/clinicSubscription.service.js';
import { startOfZonedDay, startOfNextZonedDay, startOfZonedMonth } from './platformCalendar.js';
import { syncPersonFromClinicMember, syncPersonFromSupportUser } from '../../lib/syncMembership.js';
import { UserRole, type ClinicPlan, type Prisma } from '@prisma/client';

export const adminRouter = Router();

function randomTempPassword(): string {
  // 128 bits of random temporary credential material, shown only once.
  return uid().replace(/-/g, '');
}

function paginationParams(query: Record<string, unknown>, defaultLimit = 500) {
  const limit = Math.min(Math.max(parseInt(String(query.limit ?? defaultLimit), 10) || defaultLimit, 1), 2000);
  const page = Math.max(parseInt(String(query.page ?? '1'), 10) || 1, 1);
  return { take: limit, skip: (page - 1) * limit, page, limit };
}

function serializeUser(u: {
  id: string; email: string; firstName: string; lastName: string; role: string; createdAt: Date;
  memberships?: Array<{ clinicId: string }>;
}) {
  return {
    id: u.id,
    name: `${u.firstName} ${u.lastName}`.trim(),
    login: u.email,
    email: u.email,
    role: u.role,
    platformRole: u.role,
    clinicId: u.memberships?.[0]?.clinicId || null,
    createdAt: u.createdAt,
  };
}

function checkSeedSecret(req: { headers: Record<string, string | string[] | undefined> }, res: { status: (n: number) => { json: (b: unknown) => void } }) {
  const secret = process.env.SEED_SECRET;
  if (!secret || secret.length < 16) {
    res.status(503).json({
      ok: false,
      error: 'SEED_SECRET not configured on server (min 16 chars in Render env)',
    });
    return false;
  }
  const provided = String(req.headers['x-seed-secret'] || req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (provided !== secret) {
    res.status(403).json({ ok: false, error: 'Invalid seed secret' });
    return false;
  }
  return true;
}

/** POST /api/admin/reset-demo — wipe DB, seed test users + one demo clinic + patients */
adminRouter.post('/reset-demo', authenticate, requireRole('SUPERADMIN'), async (req: AuthRequest, res) => {
  if (env.NODE_ENV === 'production') {
    res.status(403).json({ ok: false, error: 'Database reset is disabled in production' });
    return;
  }
  if (!checkSeedSecret(req, res)) return;

  try {
    await wipeApplicationData(prisma);
    const { users, clinic, patients } = await seedDemoEnvironment(prisma);

    res.json({
      ok: true,
      message: 'Database reset. Test users, one demo clinic, and sample patients.',
      // Only echo password when explicitly configured via env (never a baked-in default in prod).
      password: process.env.DEMO_USER_PASSWORD ? TEST_USER_PASSWORD : undefined,
      clinic: { id: clinic.id, name: clinic.name, city: clinic.city },
      patientCount: patients.length,
      patients: patients.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`, phone: p.phone })),
      users: users.map((u) => ({ email: u.email, role: u.role })),
      accounts: TEST_USERS.map((u) => ({ email: u.email, role: u.role })),
    });
  } catch (e) {
    console.error('[admin/reset-demo]', e);
    res.status(500).json({ ok: false, error: 'Reset failed' });
  }
});

adminRouter.get('/test-accounts', (req, res) => {
  // Never expose demo passwords publicly in production.
  if (process.env.NODE_ENV === 'production' || process.env.LOCK_DEMO_ACCOUNTS === '1') {
    if (!checkSeedSecret(req, res)) return;
  }
  res.json({
    ok: true,
    password: process.env.NODE_ENV === 'production' ? undefined : TEST_USER_PASSWORD,
    passwordHint: process.env.NODE_ENV === 'production'
      ? 'Password only returned with valid X-Seed-Secret header'
      : undefined,
    clinic: DEMO_CLINIC,
    patients: DEMO_PATIENTS.map((p) => `${p.firstName} ${p.lastName}`),
    note: 'Demo accounts are for staging only. Rotate DEMO_USER_PASSWORD after seed.',
    accounts: TEST_USERS.map((u) => ({
      email: u.email,
      role: u.role,
      name: `${u.firstName} ${u.lastName}`,
    })),
  });
});

// ─── Platform administration (SuperAdmin panel) ─────────────────────────
// Requires SUPERADMIN. Clinic.active + Subscription power stats/plan/toggle/extend.

adminRouter.get('/stats', authenticate, requirePlatformAdmin, async (_req: AuthRequest, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const now = new Date();
    const platformTimeZone = process.env.PLATFORM_TIME_ZONE || 'Asia/Almaty';
    const startOfToday = startOfZonedDay(now, platformTimeZone);
    const startOfTomorrow = startOfNextZonedDay(now, platformTimeZone);
    const startOfMonth = startOfZonedMonth(now, platformTimeZone);
    const in14d = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const [
      totalClinics, activeClinics, totalUsers, expiringSoon, activeSubs,
      todayAppointments, newClinicsThisMonth, supportActive, openSupportTickets,
      activeOrganizations, activeDiagnosticCenters, activeMedicalLabs, activeSuppliers, academies,
      totalSuperAdmins, activeSuperAdmins,
    ] = await Promise.all([
      prisma.clinic.count(),
      prisma.clinic.count({ where: { active: true } }),
      prisma.user.count(),
      prisma.subscription.count({
        where: { ownerType: 'CLINIC', status: 'active', periodEnd: { gte: now, lte: in14d } },
      }),
      prisma.subscription.findMany({ where: { ownerType: 'CLINIC', status: 'active' }, select: { plan: true } }),
      prisma.appointment.count({
        where: { date: { gte: startOfToday, lt: startOfTomorrow }, status: { notIn: ['cancelled', 'no_show'] } },
      }),
      prisma.clinic.count({ where: { createdAt: { gte: startOfMonth } } }),
      prisma.user.count({ where: { role: 'SUPPORT', isActive: true } }),
      prisma.supportTicket.count({ where: { status: { not: 'CLOSED' } } }),
      prisma.organization.count({ where: { archivedAt: null } }),
      prisma.diagnosticCenter.count({ where: { active: true } }),
      prisma.laboratory.count({ where: { active: true } }),
      prisma.supplier.count({ where: { isActive: true, status: { in: ['verified', 'official_partner'] } } }),
      prisma.academy.count(),
      prisma.user.count({ where: { role: 'SUPERADMIN' } }),
      prisma.user.count({ where: { role: 'SUPERADMIN', isActive: true } }),
    ]);
    const monthlyPriceByPlan = new Map<string, number>(
      CLINIC_SAAS_PLANS.map((plan) => [plan.id, plan.priceTenge]),
    );
    const mrr = activeSubs.reduce((sum, subscription) => sum + (monthlyPriceByPlan.get(subscription.plan) || 0), 0);

    res.json({
      ok: true,
      data: {
        totalClinics,
        activeClinics,
        blockedClinics: totalClinics - activeClinics,
        expiringSoon,
        totalUsers,
        mrr,
        todayAppointments,
        newClinicsThisMonth,
        supportActive,
        openSupportTickets,
        activeOrganizations,
        activeDiagnosticCenters,
        activeMedicalLabs,
        activeSuppliers,
        academies,
        totalSuperAdmins,
        activeSuperAdmins,
        platformTimeZone,
        mrrBasis: 'active_clinic_subscriptions_by_canonical_clinic_saas_plan_catalog',
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/stats]', error);
    res.status(500).json({ ok: false, error: 'Failed to load platform stats' });
  }
});

adminRouter.get('/clinics', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { take, skip, page, limit } = paginationParams(req.query);
    const [clinics, total] = await Promise.all([
      prisma.clinic.findMany({
        orderBy: { createdAt: 'desc' },
        take,
        skip,
        include: { _count: { select: { members: true, patients: true } } },
      }),
      prisma.clinic.count(),
    ]);
    const subs = await prisma.subscription.findMany({
      where: { ownerType: 'CLINIC', ownerId: { in: clinics.map((c) => c.id) } },
    });
    const subBy = Object.fromEntries(subs.map((s) => [s.ownerId, s]));

    res.json({
      ok: true,
      data: clinics.map((c) => {
        const sub = subBy[c.id];
        return {
          id: c.id,
          name: c.name,
          city: c.city,
          address: c.address,
          phone: c.phone,
          email: null,
          plan: c.plan.toLowerCase(),
          active: c.active,
          subscription: sub
            ? { plan: sub.plan, status: sub.status, endDate: sub.periodEnd, periodEnd: sub.periodEnd }
            : null,
          _count: { memberships: c._count.members, patients: c._count.patients },
          createdAt: c.createdAt,
        };
      }),
      pagination: { page, limit, total },
    } satisfies ApiResponse & { pagination: { page: number; limit: number; total: number } });
  } catch (error) {
    console.error('[admin/clinics]', error);
    res.status(500).json({ ok: false, error: 'Failed to load clinics' });
  }
});

adminRouter.post('/clinics', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { name, city, phone, address, plan, legalName, bin, director: directorName, iban } = req.body as {
      name: string; city?: string; phone?: string; address?: string; plan?: string;
      legalName?: string; bin?: string; director?: string; iban?: string;
    };
    if (!name?.trim()) {
      return res.status(400).json({ ok: false, error: 'Название клиники обязательно' } satisfies ApiResponse);
    }

    const clinicId = uid();
    const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12) || 'clinic';
    const directorEmail = `admin_${slug}_${clinicId.slice(0, 6)}@dentvision.local`;
    const tempPassword = randomTempPassword();

    const [clinic, director] = await prisma.$transaction([
      prisma.clinic.create({
        data: {
          id: clinicId,
          name: name.trim(),
          city: city || null,
          address: address || null,
          phone: phone || null,
          plan: ((plan || 'starter').toUpperCase() === 'STARTER' ? 'STANDARD' : (plan || 'STANDARD').toUpperCase()) as ClinicPlan,
        },
      }),
      prisma.user.create({
        data: {
          id: uid(),
          email: directorEmail,
          password: await hashPassword(tempPassword),
          firstName: 'Директор',
          lastName: name.trim(),
          role: 'OWNER',
        },
      }),
    ]);

    await prisma.clinicMember.create({
      data: { id: uid(), userId: director.id, clinicId: clinic.id, role: 'OWNER' },
    });

    // Unified model: Organization + Person/PersonRole for the director, so this
    // clinic works with the IAM path immediately instead of waiting on the next
    // deploy's backfill (prisma/migrate-unified-schema.ts).
    await prisma.organization.upsert({
      where: { originalType_originalId: { originalType: 'Clinic', originalId: clinic.id } },
      update: { name: clinic.name, address: clinic.address, phone: clinic.phone },
      create: {
        id: uid(),
        name: clinic.name,
        type: 'CLINIC',
        address: clinic.address || null,
        phone: clinic.phone || null,
        contacts: city ? { city } : undefined,
        originalType: 'Clinic',
        originalId: clinic.id,
      },
    });
    await syncPersonFromClinicMember(clinic.id, director.id, 'OWNER');

    // Auto-create LegalPartner + generate clinic agreement
    try {
      await onboardPartner({
        type: 'CLINIC',
        legalName: legalName || name.trim(),
        bin: bin || '',
        director: directorName || '',
        address: address || '',
        iban: iban || '',
        phone: phone || '',
        email: directorEmail,
        userId: director.id,
      }, req.user?.id || 'system');
    } catch (e) {
      console.warn('[admin/clinics] Legal onboarding failed (non-fatal):', (e as Error).message);
    }

    res.status(201).json({
      ok: true,
      data: { ...clinic, directorLogin: directorEmail, tempPassword },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/clinics create]', error);
    res.status(500).json({ ok: false, error: 'Failed to create clinic' });
  }
});

adminRouter.put('/clinics/:id', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    const { name, city, phone, address } = req.body as {
      name?: string; city?: string; phone?: string; address?: string;
    };

    const clinic = await prisma.clinic.update({
      where: { id },
      data: {
        ...(name !== undefined && { name }),
        ...(city !== undefined && { city: city || null }),
        ...(phone !== undefined && { phone: phone || null }),
        ...(address !== undefined && { address: address || null }),
      },
    });

    res.json({ ok: true, data: clinic } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/clinics update]', error);
    res.status(500).json({ ok: false, error: 'Failed to update clinic' });
  }
});

adminRouter.delete('/clinics/:id', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  const { id } = req.params as { id: string };
  const clinic = await prisma.clinic.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!clinic) return res.status(404).json({ ok: false, error: 'Clinic not found' } satisfies ApiResponse);

  // Permanent deletion is not a routine platform-admin action. Use suspension
  // for immediate containment; a reviewed archival/retention workflow must own
  // permanent erasure so finance, legal and clinical records cannot disappear.
  await writeAuditLog({
    userId: req.user!.id,
    action: 'admin.clinic.permanent_delete_blocked',
    entity: 'clinic',
    entityId: id,
    details: { reason: 'reviewed_data_erasure_workflow_required' },
    ip: req.ip || req.socket?.remoteAddress,
  });
  return res.status(409).json({
    ok: false,
    error: 'Постоянное удаление клиники отключено. Для немедленного ограничения доступа используйте блокировку; архивирование и удаление данных выполняются только через отдельную проверяемую процедуру.',
    code: 'CLINIC_ERASURE_WORKFLOW_REQUIRED',
  } satisfies ApiResponse);
});

adminRouter.patch('/clinics/:id/toggle', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    const existing = await prisma.clinic.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ ok: false, error: 'Clinic not found' } satisfies ApiResponse);
    const clinic = await prisma.clinic.update({
      where: { id },
      data: { active: !existing.active },
    });
    await prisma.subscription.upsert({
      where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: id } },
      create: {
        ownerType: 'CLINIC',
        ownerId: id,
        plan: existing.plan === 'PRO' || existing.plan === 'DEMO' ? 'professional' : existing.plan === 'ENTERPRISE' ? 'enterprise' : 'starter',
        status: clinic.active ? 'active' : 'suspended',
      },
      update: { status: clinic.active ? 'active' : 'suspended' },
    });
    res.json({ ok: true, data: clinic } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/clinics toggle]', error);
    res.status(500).json({ ok: false, error: 'Failed to toggle clinic' });
  }
});

adminRouter.patch('/clinics/:id/plan', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    const { plan } = req.body as { plan: string };
    const normalized = (plan === 'starter' ? 'STANDARD' : plan === 'professional' ? 'PRO' : plan).toUpperCase() as ClinicPlan;

    const clinic = await prisma.clinic.update({ where: { id }, data: { plan: normalized } });
    const saas =
      normalized === 'PRO' || normalized === 'DEMO' ? 'professional'
        : normalized === 'ENTERPRISE' ? 'enterprise'
          : 'starter';
    await prisma.subscription.upsert({
      where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: id } },
      create: { ownerType: 'CLINIC', ownerId: id, plan: saas, status: 'active' },
      update: { plan: saas },
    });
    res.json({ ok: true, data: clinic } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/clinics plan]', error);
    res.status(500).json({ ok: false, error: 'Failed to change plan' });
  }
});

adminRouter.patch('/clinics/:id/extend', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    const months = Math.min(Math.max(parseInt(String((req.body as any)?.months || 1), 10) || 1, 1), 24);
    const clinic = await prisma.clinic.findUnique({ where: { id } });
    if (!clinic) return res.status(404).json({ ok: false, error: 'Clinic not found' } satisfies ApiResponse);

    const existing = await prisma.subscription.findUnique({
      where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: id } },
    });
    const base = existing?.periodEnd && existing.periodEnd > new Date() ? existing.periodEnd : new Date();
    const periodEnd = new Date(base);
    periodEnd.setMonth(periodEnd.getMonth() + months);
    const saas =
      clinic.plan === 'PRO' ? 'professional'
        : clinic.plan === 'ENTERPRISE' ? 'enterprise'
          : clinic.plan === 'DEMO' ? 'free' : 'starter';

    const sub = await prisma.subscription.upsert({
      where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: id } },
      create: { ownerType: 'CLINIC', ownerId: id, plan: saas, status: 'active', periodEnd },
      update: { periodEnd, status: 'active', plan: saas },
    });
    if (!clinic.active) {
      await prisma.clinic.update({ where: { id }, data: { active: true } });
    }
    res.json({ ok: true, data: { ...clinic, subscription: sub, periodEnd } } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/clinics extend]', error);
    res.status(500).json({ ok: false, error: 'Failed to extend subscription' });
  }
});

adminRouter.get('/users', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { clinicId } = req.query as { clinicId?: string };
    const { take, skip, page, limit } = paginationParams(req.query);
    const where: Prisma.UserWhereInput = {
      role: { notIn: ['SUPERADMIN', 'PLATFORM_OWNER', 'SUPPORT'] },
      ...(clinicId && { memberships: { some: { clinicId } } }),
    };
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        include: { memberships: { select: { clinicId: true }, take: 1 } },
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      }),
      prisma.user.count({ where }),
    ]);

    res.json({
      ok: true,
      data: users.map(serializeUser),
      pagination: { page, limit, total },
    } satisfies ApiResponse & { pagination: { page: number; limit: number; total: number } });
  } catch (error) {
    console.error('[admin/users]', error);
    res.status(500).json({ ok: false, error: 'Failed to load users' });
  }
});

adminRouter.get('/users/:id', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const user = await prisma.user.findFirst({
      where: { id, role: { notIn: ['SUPERADMIN', 'PLATFORM_OWNER', 'SUPPORT'] } },
      include: { memberships: { select: { clinicId: true }, take: 1 } },
    });
    if (!user) return res.status(404).json({ ok: false, error: 'User not found' } satisfies ApiResponse);
    res.json({ ok: true, data: serializeUser(user) } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/users/:id]', error);
    res.status(500).json({ ok: false, error: 'Failed to load user' });
  }
});

adminRouter.post('/users', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { login, email, name, role, clinicId, password } = req.body as {
      login: string; email?: string; name: string; role?: string; clinicId?: string; password?: string;
    };
    if (!login?.trim() || !name?.trim()) {
      return res.status(400).json({ ok: false, error: 'Логин и имя обязательны' } satisfies ApiResponse);
    }

    const requestedRole = (role || 'DOCTOR').toUpperCase();
    if (!Object.values(UserRole).includes(requestedRole as UserRole)) {
      return res.status(400).json({ ok: false, error: `Недопустимая роль: ${requestedRole}` } satisfies ApiResponse);
    }
    if (requestedRole === 'SUPERADMIN' || requestedRole === 'PLATFORM_OWNER' || requestedRole === 'SUPPORT') {
      return res.status(403).json({ ok: false, error: 'Роли SUPPORT и привилегированные платформенные роли создаются только через специальные защищённые процедуры' } satisfies ApiResponse);
    }
    // The product has no separate cashier — `normalizeStaffRole` in
    // clinics.routes.ts already folds it into ADMIN, and this console was the
    // one remaining way to mint a CASHIER row that nothing else could produce.
    // Normalising rather than rejecting keeps any existing caller working.
    const roleUpper = requestedRole === 'CASHIER' ? 'ADMIN' : requestedRole;

    const [firstName, ...rest] = name.trim().split(' ');
    const tempPassword = password || randomTempPassword();
    const resolvedEmail = email?.trim() || (login.includes('@') ? login.trim() : `${login.trim()}-${uid().slice(0, 4)}@dentvision.local`);

    const user = await prisma.user.create({
      data: {
        id: uid(),
        email: resolvedEmail,
        password: await hashPassword(tempPassword),
        firstName: firstName || name.trim(),
        lastName: rest.join(' ') || '',
        role: roleUpper as UserRole,
      },
    });

    if (clinicId) {
      await prisma.clinicMember.create({
        data: { id: uid(), userId: user.id, clinicId, role: roleUpper as UserRole },
      }).then(
        () => syncPersonFromClinicMember(clinicId, user.id, roleUpper),
        (e) => console.warn('[admin/users create] membership skipped:', e?.message),
      );
    }

    await writeAuditLog({
      userId: req.user!.id, action: 'admin.user.created', entity: 'user', entityId: user.id,
      details: { role: roleUpper, clinicLinked: Boolean(clinicId) }, ip: req.ip || req.socket?.remoteAddress,
    });
    res.status(201).json({ ok: true, data: { ...serializeUser(user), tempPassword } } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/users create]', error);
    res.status(500).json({ ok: false, error: 'Failed to create user' });
  }
});

adminRouter.patch('/users/:id/password', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    const { password } = req.body as { password: string };
    const policyError = assertPasswordPolicy(password);
    if (policyError) return res.status(400).json({ ok: false, error: policyError } satisfies ApiResponse);

    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true } });
    if (!target) return res.status(404).json({ ok: false, error: 'User not found' } satisfies ApiResponse);
    if (target.role === 'SUPERADMIN' || target.role === 'PLATFORM_OWNER' || target.role === 'SUPPORT') {
      return res.status(403).json({ ok: false, error: 'Нельзя менять пароль привилегированного администратора через управление обычными пользователями' } satisfies ApiResponse);
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { password: await hashPassword(password) } });
      // A credential change invalidates every existing device/session for the account.
      await tx.userSession.updateMany({
        where: { userId: id, expiredAt: { gt: new Date() } },
        data: { expiredAt: new Date() },
      });
      await writeAuditLog({
        userId: req.user!.id, action: 'admin.user.password_reset', entity: 'user', entityId: id,
        details: { targetRole: target.role }, ip: req.ip || req.socket?.remoteAddress,
      }, tx);
    });
    res.json({ ok: true, data: { reset: true, sessionsRevoked: true } } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/users password]', error);
    res.status(500).json({ ok: false, error: 'Failed to reset password' });
  }
});

adminRouter.delete('/users/:id', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true } });
    if (!target) return res.status(404).json({ ok: false, error: 'User not found' } satisfies ApiResponse);
    if (target.role === 'SUPERADMIN' || target.role === 'PLATFORM_OWNER' || target.role === 'SUPPORT' || id === req.user!.id) {
      return res.status(403).json({ ok: false, error: 'Нельзя удалить текущий или привилегированный платформенный аккаунт' } satisfies ApiResponse);
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.delete({ where: { id } });
      await writeAuditLog({
        userId: req.user!.id, action: 'admin.user.deleted', entity: 'user', entityId: id,
        details: { targetRole: target.role }, ip: req.ip || req.socket?.remoteAddress,
      }, tx);
    });
    res.json({ ok: true, data: { deleted: true, sessionsRevoked: true } } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/users delete]', error);
    res.status(500).json({ ok: false, error: 'Failed to delete user' });
  }
});

// ─── Platform governance: Super Admin lifecycle (PLATFORM_OWNER only) ───

adminRouter.get('/platform-admins', authenticate, requirePlatformOwner, async (_req: AuthRequest, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const admins = await prisma.user.findMany({
      where: { role: 'SUPERADMIN' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, isActive: true, createdAt: true },
    });
    return res.json({ ok: true, data: admins });
  } catch (error) {
    console.error('[admin/platform-admins]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить платформенных администраторов' });
  }
});

adminRouter.post('/platform-admins', authenticate, requirePlatformOwner, async (req: AuthRequest, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const { name, email } = req.body as { name: string; email: string };
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!name?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ ok: false, error: 'Укажите имя и действующий рабочий email администратора' } satisfies ApiResponse);
    }

    const [firstName, ...rest] = name.trim().split(' ');
    const tempPassword = randomTempPassword();
    const admin = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          id: uid(),
          email: normalizedEmail,
          password: await hashPassword(tempPassword),
          firstName: firstName || name.trim(),
          lastName: rest.join(' ') || '',
          role: 'SUPERADMIN',
          isActive: true,
        },
      });

      const role = await tx.role.upsert({
        where: { key: 'superadmin' },
        update: { name: 'Суперадминистратор', isSystem: true },
        create: {
          id: uid(),
          key: 'superadmin',
          name: 'Суперадминистратор',
          description: 'Platform operations administrator',
          isSystem: true,
        },
        select: { id: true },
      });
      const person = await tx.person.create({
        data: {
          id: uid(),
          fullName: `${created.firstName} ${created.lastName}`.trim(),
          personType: 'STAFF',
          userId: created.id,
          email: normalizedEmail,
        },
        select: { id: true },
      });
      await tx.personRole.upsert({
        where: { personId_roleId_scopeKey: { personId: person.id, roleId: role.id, scopeKey: 'platform' } },
        update: { scopeType: 'platform', scopeId: null },
        create: { id: uid(), personId: person.id, roleId: role.id, scopeType: 'platform', scopeId: null, scopeKey: 'platform' },
      });
      await writeAuditLog({
        userId: req.user!.id,
        action: 'admin.platform_admin.created',
        entity: 'user',
        entityId: created.id,
        details: { role: 'SUPERADMIN', email: normalizedEmail },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return created;
    });

    return res.status(201).json({ ok: true, data: { ...serializeUser(admin), isActive: true, tempPassword } } satisfies ApiResponse);
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') {
      return res.status(409).json({ ok: false, error: 'Пользователь с таким email уже существует' } satisfies ApiResponse);
    }
    console.error('[admin/platform-admins create]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось создать Super Admin' });
  }
});

adminRouter.patch('/platform-admins/:id/status', authenticate, requirePlatformOwner, async (req: AuthRequest, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const { id } = req.params as { id: string };
    const { isActive } = req.body as { isActive: boolean };
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ ok: false, error: 'isActive должен быть true или false' } satisfies ApiResponse);
    }
    const target = await prisma.user.findFirst({
      where: { id, role: 'SUPERADMIN' },
      select: { id: true, isActive: true, email: true },
    });
    if (!target) return res.status(404).json({ ok: false, error: 'Super Admin не найден' } satisfies ApiResponse);

    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: { isActive },
        select: { id: true, email: true, firstName: true, lastName: true, role: true, isActive: true, createdAt: true },
      });
      const revoked = isActive ? 0 : (await tx.userSession.updateMany({
        where: { userId: id, expiredAt: { gt: now } },
        data: { expiredAt: now },
      })).count;
      await writeAuditLog({
        userId: req.user!.id,
        action: isActive ? 'admin.platform_admin.activated' : 'admin.platform_admin.deactivated',
        entity: 'user',
        entityId: id,
        details: { previousActive: target.isActive, isActive, sessionsRevoked: revoked },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return { updated, sessionsRevoked: revoked };
    });
    return res.json({ ok: true, data: result } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/platform-admins status]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось изменить статус администратора' });
  }
});

adminRouter.post('/platform-admins/:id/reset-password', authenticate, requirePlatformOwner, async (req: AuthRequest, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const { id } = req.params as { id: string };
    const target = await prisma.user.findFirst({
      where: { id, role: 'SUPERADMIN' },
      select: { id: true, email: true, isActive: true },
    });
    if (!target) return res.status(404).json({ ok: false, error: 'Super Admin не найден' } satisfies ApiResponse);
    if (!target.isActive) return res.status(409).json({ ok: false, error: 'Сначала включите учётную запись администратора' } satisfies ApiResponse);

    const tempPassword = randomTempPassword();
    const now = new Date();
    const sessionsRevoked = await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { password: await hashPassword(tempPassword) } });
      const revoked = (await tx.userSession.updateMany({
        where: { userId: id, expiredAt: { gt: now } },
        data: { expiredAt: now },
      })).count;
      await writeAuditLog({
        userId: req.user!.id,
        action: 'admin.platform_admin.password_reset',
        entity: 'user',
        entityId: id,
        details: { sessionsRevoked: revoked },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return revoked;
    });
    return res.json({ ok: true, data: { tempPassword, sessionsRevoked } } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/platform-admins password]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось сбросить пароль Super Admin' });
  }
});

adminRouter.get('/support', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { take, skip, page, limit } = paginationParams(req.query);
    const where = { role: 'SUPPORT' as const };
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take,
        skip,
        select: { id: true, email: true, firstName: true, lastName: true, role: true, createdAt: true },
      }),
      prisma.user.count({ where }),
    ]);
    res.json({
      ok: true,
      data: users.map(serializeUser),
      pagination: { page, limit, total },
    } satisfies ApiResponse & { pagination: { page: number; limit: number; total: number } });
  } catch (error) {
    console.error('[admin/support]', error);
    res.status(500).json({ ok: false, error: 'Failed to load support users' });
  }
});

adminRouter.post('/support', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { name, email } = req.body as { name: string; email: string };
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!name?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ ok: false, error: 'Укажите имя сотрудника и действующий рабочий email' } satisfies ApiResponse);
    }

    const [firstName, ...rest] = name.trim().split(' ');
    const tempPassword = randomTempPassword();
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          id: uid(),
          email: normalizedEmail,
          password: await hashPassword(tempPassword),
          firstName: firstName || name.trim(),
          lastName: rest.join(' ') || '',
          role: 'SUPPORT',
        },
      });
      await syncPersonFromSupportUser(created.id, tx);
      await writeAuditLog({
        userId: req.user!.id, action: 'admin.support.created', entity: 'user', entityId: created.id,
        details: { role: 'SUPPORT', email: normalizedEmail }, ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return created;
    });

    res.status(201).json({ ok: true, data: { ...serializeUser(user), tempPassword } } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/support create]', error);
    if ((error as { code?: string })?.code === 'P2002') {
      return res.status(409).json({ ok: false, error: 'Пользователь с таким email уже существует' } satisfies ApiResponse);
    }
    res.status(500).json({ ok: false, error: 'Failed to create support user' });
  }
});

adminRouter.post('/support/:id/reset-password', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    const target = await prisma.user.findFirst({
      where: { id, role: 'SUPPORT' },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!target) return res.status(404).json({ ok: false, error: 'Support user not found' } satisfies ApiResponse);

    const tempPassword = randomTempPassword();
    const sessionsRevoked = await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { password: await hashPassword(tempPassword) } });
      const sessions = await tx.userSession.updateMany({
        where: { userId: id, expiredAt: { gt: new Date() } },
        data: { expiredAt: new Date() },
      });
      await writeAuditLog({
        userId: req.user!.id,
        action: 'admin.support.password_reset',
        entity: 'user',
        entityId: id,
        details: { sessionsRevoked: sessions.count },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return sessions.count;
    });

    return res.json({ ok: true, data: { id, name: `${target.firstName} ${target.lastName}`.trim(), tempPassword, sessionsRevoked } } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/support password reset]', error);
    return res.status(500).json({ ok: false, error: 'Failed to reset support password' });
  }
});

adminRouter.post('/support/:id/sessions/expire-all', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    const target = await prisma.user.findFirst({
      where: { id, role: 'SUPPORT' },
      select: { id: true },
    });
    if (!target) return res.status(404).json({ ok: false, error: 'Support user not found' } satisfies ApiResponse);

    const now = new Date();
    const sessionsRevoked = await prisma.$transaction(async (tx) => {
      const result = await tx.userSession.updateMany({
        where: { userId: id, expiredAt: { gt: now } },
        data: { expiredAt: now },
      });
      await writeAuditLog({
        userId: req.user!.id,
        action: 'admin.support.sessions_revoked',
        entity: 'user',
        entityId: id,
        details: { sessionsRevoked: result.count, reason: 'superadmin_security_action' },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return result.count;
    });

    return res.json({ ok: true, data: { sessionsRevoked } } satisfies ApiResponse);
  } catch (error) {
    console.error('[admin/support sessions revoke]', error);
    return res.status(500).json({ ok: false, error: 'Failed to revoke support sessions' });
  }
});

adminRouter.delete('/support/:id', authenticate, requireSuperAdminOperator, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params as { id: string };
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user || user.role !== 'SUPPORT') {
      return res.status(404).json({ ok: false, error: 'Support user not found' } satisfies ApiResponse);
    }
    await prisma.$transaction(async (tx) => {
      const assignedOpenTickets = await tx.supportTicket.count({
        where: { assigneeUserId: id, status: { not: 'CLOSED' } },
      });
      if (assignedOpenTickets > 0) {
        throw new Error('SUPPORT_HAS_OPEN_TICKETS');
      }
      await tx.user.delete({ where: { id } });
      await writeAuditLog({
        userId: req.user!.id, action: 'admin.support.deleted', entity: 'user', entityId: id,
        details: { role: 'SUPPORT' }, ip: req.ip || req.socket?.remoteAddress,
      }, tx);
    });
    res.json({ ok: true, data: { deleted: true, sessionsRevoked: true } } satisfies ApiResponse);
  } catch (error) {
    if ((error as Error)?.message === 'SUPPORT_HAS_OPEN_TICKETS') {
      return res.status(409).json({ ok: false, error: 'Сначала переназначьте все открытые обращения сотрудника поддержки' } satisfies ApiResponse);
    }
    console.error('[admin/support delete]', error);
    res.status(500).json({ ok: false, error: 'Failed to delete support user' });
  }
});
