import { Router } from 'express';
import type { UserRole } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { uid, paginate, paginatedResponse } from '../../lib/helpers.js';
import { hashPassword, assertPasswordPolicy } from '../../lib/password.js';
import {
  canManageClinicSettings,
  mergeClinicSettings,
  publicClinicSettings,
  type ClinicSettingsPayload,
} from './clinicSettings.js';
import { guardUserCreate } from '../../middleware/planGate.js';
import { resolveClinicAccess as resolveClinicSubscriptionAccess } from '../billing/planEntitlements.js';
import { upsertStaffCompensation } from '../../lib/staffCompensation.js';
import { syncPersonFromClinicMember, removePersonFromClinicMember } from '../../lib/syncMembership.js';
import { resolveClinicAccess } from '../../lib/orgContext.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { ClinicPaymentsError, validateClinicGatewayUrl } from '../payments/clinicPayments.js';
import { createClinicForOwner, normalizeClinicInput } from './clinicCreation.service.js';
import { authorizeClinicStaffMutation } from './clinicStaffAuthorization.js';
import { createClinicInvitation } from '../auth/clinicInvitations.service.js';

export const clinicsRouter = Router();

/** Enforce the subscription of the clinic addressed by :id, not just the JWT's selected clinic. */
async function requireTargetClinicWritable(req: AuthRequest, res: any, next: any) {
  const clinicId = String(req.params.id || '').trim();
  if (!clinicId) return res.status(400).json({ ok: false, error: 'Клиника не указана', code: 'CLINIC_REQUIRED' });
  try {
    const archivedOrganization = await prisma.organization.findFirst({
      where: { originalType: 'Clinic', originalId: clinicId, archivedAt: { not: null } },
      select: { id: true },
    });
    if (archivedOrganization) return res.status(404).json({ ok: false, error: 'Клиника не найдена', code: 'ORGANIZATION_ARCHIVED' });
    if (req.user?.role === 'SUPERADMIN') return next();
    const membership = await resolveClinicAccess(req.user!.id, clinicId);
    if (!membership) return res.status(403).json({ ok: false, error: 'Вы не являетесь участником этой клиники' });
    const access = await resolveClinicSubscriptionAccess(clinicId);
    if (!access) return res.status(404).json({ ok: false, error: 'Клиника не найдена' });
    if (access.writeBlocked) return res.status(402).json({ ok: false, error: 'Срок пробного периода завершён. Данные доступны только для чтения; продлите подписку.', code: 'SUBSCRIPTION_EXPIRED', data: { upgradePath: '/crm/billing' } });
    return next();
  } catch (error) {
    console.error('[clinic] subscription write guard', error);
    return res.status(503).json({ ok: false, error: 'Не удалось проверить подписку клиники', code: 'CLINIC_ACCESS_UNVERIFIED' });
  }
}

function normalizeStaffRole(role?: string): 'OWNER' | 'ADMIN' | 'CASHIER' | 'DOCTOR' | 'ASSISTANT' | 'MANAGER' | 'LAB' | 'STUDENT' {
  const raw = String(role || 'DOCTOR').toLowerCase();
  if (raw === 'owner' || raw === 'director') return 'OWNER';
  if (raw === 'admin') return 'ADMIN';
  if (raw === 'cashier') return 'CASHIER';
  if (raw === 'assistant') return 'ASSISTANT';
  if (raw === 'manager') return 'MANAGER';
  if (raw === 'lab' || raw === 'laboratory') return 'LAB';
  if (raw === 'student' || raw === 'intern') return 'STUDENT';
  return 'DOCTOR';
}

async function assertCanManageStaff(userId: string, clinicId: string) {
  const membership = await resolveClinicAccess(userId, clinicId);
  if (!membership) return { ok: false as const, status: 403, error: 'Вы не являетесь участником этой клиники' };
  if (!['OWNER', 'ADMIN', 'SUPERADMIN'].includes(membership.role)) {
    return { ok: false as const, status: 403, error: 'Недостаточно прав для управления сотрудниками' };
  }
  return { ok: true as const, membership };
}

const clinicPublicSelect = {
  id: true,
  name: true,
  city: true,
  address: true,
  phone: true,
  logo: true,
  plan: true,
  settings: true,
  createdAt: true,
} as const;

clinicsRouter.get('/', authenticate, async (req: AuthRequest, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const search = (req.query.search as string) || '';

    const where: any = search
      ? { name: { contains: search, mode: 'insensitive' as const } }
      : {};

    // Non-superadmins are scoped by canonical Organization → Person → PersonRole.
    // Legacy ClinicMember is only a compatibility fallback for users who have
    // not entered the canonical clinic model yet.
    if (req.user?.role !== 'SUPERADMIN') {
      const canonicalClinicPeople = await prisma.person.findMany({
        where: { userId: req.user!.id, organization: { type: 'CLINIC', archivedAt: null } },
        select: {
          organization: { select: { id: true, originalId: true, archivedAt: true } },
          personRoles: { select: { scopeType: true, scopeId: true } },
        },
      });
      if (canonicalClinicPeople.length) {
        const clinicIds = canonicalClinicPeople
          .filter((p) => p.organization?.originalId && !p.organization.archivedAt && p.personRoles.some((pr) =>
            pr.scopeType === 'organization' && pr.scopeId === p.organization?.id
          ))
          .map((p) => p.organization!.originalId!);
        where.id = { in: clinicIds.length ? clinicIds : ['none'] };
      } else {
        const memberClinicIds = (await prisma.clinicMember.findMany({
          where: { userId: req.user!.id },
          select: { clinicId: true },
        })).map(m => m.clinicId);
        const archivedRows = memberClinicIds.length ? await prisma.organization.findMany({
          where: { originalType: 'Clinic', originalId: { in: memberClinicIds }, archivedAt: { not: null } },
          select: { originalId: true },
        }) : [];
        const archivedClinicIds = new Set(archivedRows.map((row) => row.originalId).filter((id): id is string => Boolean(id)));
        const visibleClinicIds = memberClinicIds.filter((id) => !archivedClinicIds.has(id));
        where.id = { in: visibleClinicIds.length ? visibleClinicIds : ['none'] };
      }
    }

    const { skip, take } = paginate(page, limit);

    const [data, total] = await Promise.all([
      prisma.clinic.findMany({
        where,
        skip,
        take,
        select: {
          id: true,
          name: true,
          city: true,
          address: true,
          phone: true,
          logo: true,
          plan: true,
          createdAt: true,
          _count: { select: { members: true, patients: true } },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.clinic.count({ where }),
    ]);

    const response: ApiResponse = {
      ok: true,
      data: paginatedResponse(data, total, page, limit),
    };

    res.json(response);
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Ошибка при получении списка клиник' });
  }
});

clinicsRouter.get('/:id', authenticate, async (req, res) => {
  try {
    const id = String(req.params.id);
    const isSuperadmin = (req as any).user?.role === 'SUPERADMIN';

    // Non-superadmins must belong to the clinic they're viewing.
    if (!isSuperadmin) {
      const access = await resolveClinicAccess((req as any).user!.id, id);
      if (!access) return res.status(403).json({ ok: false, error: 'Forbidden' });
    }

    const clinic = await prisma.clinic.findUnique({
      where: { id },
      select: {
        ...clinicPublicSelect,
        members: {
          select: {
            id: true,
            role: true,
            joinedAt: true,
            commissionPercent: true,
            baseSalary: true,
            payType: true,
            user: {
              select: { id: true, firstName: true, lastName: true, avatar: true, spec: true, email: true, phone: true },
            },
          },
          orderBy: { joinedAt: 'asc' },
        },
        _count: { select: { patients: true, appointments: true } },
      },
    });

    if (!clinic) {
      return res.status(404).json({ ok: false, error: 'Клиника не найдена' });
    }

    // Fetch unified Persons for this clinic's org (non-fatal if org table missing)
    let persons: any[] = [];
    try {
      const org = await prisma.organization.findFirst({
        where: { originalType: 'Clinic', originalId: clinic.id },
        select: { id: true },
      });
      if (org) {
        try {
          persons = await prisma.person.findMany({
            where: { organizationId: org.id },
            select: {
              id: true,
              fullName: true,
              personType: true,
              specialization: true,
              phone: true,
              userId: true,
              personRoles: {
                select: { role: { select: { name: true, key: true } } },
              },
            },
          });
        } catch { /* person table missing */ }
      }
    } catch { /* organization table missing */ }

    const response: ApiResponse = {
      ok: true,
      data: {
        ...clinic,
        settings: publicClinicSettings(clinic.settings, clinic.id),
        persons,
      },
    };

    res.json(response);
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Ошибка при получении клиники' });
  }
});

clinicsRouter.post('/', authenticate, async (req: AuthRequest, res) => {
  try {
    const input = normalizeClinicInput(req.body);
    if (!input) return res.status(400).json({ ok: false, error: 'Укажите корректное название клиники и проверьте контактные поля' });
    const { clinic } = await createClinicForOwner(req.user!.id, input, {
      action: 'clinic.create', entity: 'clinic', userId: req.user!.id, clinicId: req.user!.clinicId,
      ip: req.ip || req.socket?.remoteAddress,
    });
    return res.status(201).json({ ok: true, data: clinic } satisfies ApiResponse);
  } catch (error) {
    console.error('[clinics/create]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка при создании клиники' });
  }
});

clinicsRouter.patch('/:id', authenticate, requireTargetClinicWritable, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const { name, city, address, phone, logo, settings } = req.body as {
      name?: string;
      city?: string;
      address?: string;
      phone?: string;
      logo?: string;
      settings?: ClinicSettingsPayload;
    };

    const membership = await resolveClinicAccess(req.user!.id, id);

    if (!membership) {
      return res.status(403).json({ ok: false, error: 'Вы не являетесь участником этой клиники' });
    }

    // Clinic profile + settings: only Руководитель (OWNER) and Администратор (ADMIN)
    if (!canManageClinicSettings(membership.role)) {
      return res.status(403).json({
        ok: false,
        error: 'Настройки клиники доступны только Руководителю и Администратору',
      });
    }

    const existing = await prisma.clinic.findUnique({ where: { id }, select: { settings: true } });
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Клиника не найдена' });
    }

    const nextSettings =
      settings !== undefined
        ? mergeClinicSettings(existing.settings, settings)
        : undefined;

    // Do not persist an unsafe gateway target. The same URL is revalidated
    // and DNS-pinned on every outbound gateway request.
    if (nextSettings?.payments?.mode === 'api') {
      try {
        await validateClinicGatewayUrl(String(nextSettings.payments.apiBaseUrl || ''));
      } catch (error) {
        if (error instanceof ClinicPaymentsError) {
          return res.status(error.status).json({ ok: false, error: error.message, code: error.code });
        }
        return res.status(400).json({ ok: false, error: 'API Base URL шлюза не прошёл проверку' });
      }
    }

    const clinic = await prisma.clinic.update({
      where: { id },
      data: {
        ...(name !== undefined && { name }),
        ...(city !== undefined && { city: city || null }),
        ...(address !== undefined && { address: address || null }),
        ...(phone !== undefined && { phone: phone || null }),
        ...(logo !== undefined && { logo: logo || null }),
        ...(nextSettings !== undefined && { settings: nextSettings as any }),
      },
    });

    // Sync to Organization
    await prisma.organization.upsert({
      where: { originalType_originalId: { originalType: 'Clinic', originalId: id } },
      update: {
        ...(name !== undefined && { name }),
        ...(address !== undefined && { address }),
        ...(phone !== undefined && { phone }),
        contacts: city !== undefined ? { city } : undefined,
      },
      create: {
        id: uid(),
        name: name || clinic.name,
        type: 'CLINIC',
        address: address || null,
        phone: phone || null,
        contacts: city ? { city } : undefined,
        originalType: 'Clinic',
        originalId: id,
      },
    });

    // Repair legacy clinics as they are touched: every ClinicMember must have
    // the canonical PersonRole required by the active workspace contract.
    await syncPersonFromClinicMember(id, req.user!.id, membership.role);

    const response: ApiResponse = {
      ok: true,
      data: {
        ...clinic,
        settings: publicClinicSettings(clinic.settings, clinic.id),
      },
    };

    res.json(response);
  } catch (error) {
    console.error('[Clinics] patch', error);
    res.status(500).json({ ok: false, error: 'Ошибка при обновлении клиники' });
  }
});

/** Dedicated settings endpoint (same ACL). */
clinicsRouter.get('/:id/settings', authenticate, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const membership = await resolveClinicAccess(req.user!.id, id);
    if (!membership) {
      return res.status(403).json({ ok: false, error: 'Вы не являетесь участником этой клиники' });
    }
    if (!canManageClinicSettings(membership.role)) {
      return res.status(403).json({
        ok: false,
        error: 'Настройки клиники доступны только Руководителю и Администратору',
      });
    }

    const clinic = await prisma.clinic.findUnique({
      where: { id },
      select: clinicPublicSelect,
    });
    if (!clinic) {
      return res.status(404).json({ ok: false, error: 'Клиника не найдена' });
    }

    return res.json({
      ok: true,
      data: {
        clinic: {
          id: clinic.id,
          name: clinic.name,
          city: clinic.city,
          address: clinic.address,
          phone: clinic.phone,
          logo: clinic.logo,
          plan: clinic.plan,
        },
        settings: publicClinicSettings(clinic.settings, clinic.id),
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[Clinics] get settings', error);
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить настройки' } satisfies ApiResponse);
  }
});

clinicsRouter.put('/:id/settings', authenticate, requireTargetClinicWritable, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const membership = await resolveClinicAccess(req.user!.id, id);
    if (!membership) {
      return res.status(403).json({ ok: false, error: 'Вы не являетесь участником этой клиники' });
    }
    if (!canManageClinicSettings(membership.role)) {
      return res.status(403).json({
        ok: false,
        error: 'Настройки клиники доступны только Руководителю и Администратору',
      });
    }

    const existing = await prisma.clinic.findUnique({ where: { id }, select: { settings: true } });
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Клиника не найдена' });
    }

    const body = (req.body || {}) as ClinicSettingsPayload;
    const nextSettings = mergeClinicSettings(existing.settings, body);

    const clinic = await prisma.clinic.update({
      where: { id },
      data: { settings: nextSettings as any },
      select: clinicPublicSelect,
    });

    return res.json({
      ok: true,
      data: {
        clinic: {
          id: clinic.id,
          name: clinic.name,
          city: clinic.city,
          address: clinic.address,
          phone: clinic.phone,
          logo: clinic.logo,
          plan: clinic.plan,
        },
        settings: publicClinicSettings(clinic.settings, clinic.id),
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[Clinics] put settings', error);
    return res.status(500).json({ ok: false, error: 'Не удалось сохранить настройки' } satisfies ApiResponse);
  }
});

clinicsRouter.post('/:id/invite', authenticate, requireTargetClinicWritable, guardUserCreate, async (req: AuthRequest, res) => {
  try {
    const clinicId = req.params.id as string;
    const membership = await resolveClinicAccess(req.user!.id, clinicId);
    if (!membership) return res.status(403).json({ ok: false, error: 'Вы не являетесь участником этой клиники' } satisfies ApiResponse);
    if (!['OWNER', 'ADMIN', 'SUPERADMIN'].includes(membership.role)) {
      return res.status(403).json({ ok: false, error: 'Недостаточно прав для создания приглашений' } satisfies ApiResponse);
    }

    const rawRole = String(req.body?.role || 'DOCTOR').trim().toLowerCase();
    const allowedInviteRoles = new Set(['owner', 'director', 'admin', 'cashier', 'doctor', 'assistant', 'manager', 'lab', 'laboratory', 'student', 'intern']);
    if (!allowedInviteRoles.has(rawRole)) {
      return res.status(400).json({ ok: false, error: 'Недопустимая роль для приглашения', code: 'INVALID_INVITATION_ROLE' } satisfies ApiResponse);
    }
    const role = normalizeStaffRole(rawRole);
    const ownerDecision = authorizeClinicStaffMutation({
      actorRole: membership.role,
      nextMemberRole: role,
      isSuperadmin: req.user?.role === 'SUPERADMIN',
    });
    if (ownerDecision.ok === false) {
      return res.status(ownerDecision.status).json({
        ok: false,
        error: 'Назначать владельца клиники может только действующий владелец или Superadmin',
        code: ownerDecision.code,
      } satisfies ApiResponse);
    }

    const rawDays = Number(req.body?.expiresInDays ?? 7);
    const expiresInDays = Number.isFinite(rawDays) ? Math.max(1, Math.min(90, Math.floor(rawDays))) : 7;
    const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
    const email = String(req.body?.email || '').trim().toLowerCase() || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ ok: false, error: 'Укажите корректный email для приглашения', code: 'INVALID_INVITATION_EMAIL' } satisfies ApiResponse);
    }
    const code = await createClinicInvitation({ clinicId, email, role: role as UserRole, expiresAt });
    await auditFromReq(req, {
      action: 'clinic.invitation.created',
      entity: 'clinic_invitation',
      entityId: code,
      details: {
        clinicId,
        role,
        emailBound: Boolean(email),
        expiresAt: expiresAt.toISOString(),
      },
    });
    return res.status(201).json({
      ok: true,
      data: { code, clinicId, email, role, expiresAt: expiresAt.toISOString() },
    } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка при создании приглашения' } satisfies ApiResponse);
  }
});

/** Create or attach a staff member to the clinic (manual add). */
clinicsRouter.post('/:id/staff', authenticate, requireTargetClinicWritable, guardUserCreate, async (req: AuthRequest, res) => {
  try {
    const clinicId = req.params.id as string;
    const gate = await assertCanManageStaff(req.user!.id, clinicId);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error });

    const body = req.body || {};
    const email = String(body.email || body.login || '').trim().toLowerCase();
    const password = String(body.password || '');
    const role = normalizeStaffRole(body.role);
    const ownerDecision = authorizeClinicStaffMutation({
      actorRole: gate.membership.role,
      nextMemberRole: role,
      isSuperadmin: req.user?.role === 'SUPERADMIN',
    });
    if (ownerDecision.ok === false) {
      return res.status(ownerDecision.status).json({
        ok: false,
        error: ownerDecision.code === 'OWNER_REQUIRED' ? 'Только владелец клиники может назначать другого владельца' : 'Нельзя удалить последнего владельца клиники',
        code: ownerDecision.code,
      } satisfies ApiResponse);
    }
    const rawName = String(body.name || '').trim();
    const parts = rawName.split(/\s+/).filter(Boolean);
    const firstName = String(body.firstName || parts[0] || 'Сотрудник').trim();
    const lastName = String(body.lastName || parts.slice(1).join(' ') || '').trim();
    const phone = body.phone ? String(body.phone) : null;
    const spec = body.spec ? String(body.spec) : null;

    if (!email) {
      return res.status(400).json({ ok: false, error: 'Email или логин обязателен' });
    }
    const passwordError = assertPasswordPolicy(password || '');
    if (passwordError) {
      return res.status(400).json({ ok: false, error: passwordError });
    }

    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      user = await prisma.user.create({
        data: {
          id: uid(),
          email,
          password: await hashPassword(password),
          firstName,
          lastName,
          phone,
          spec,
          role,
        },
      });
    } else {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          firstName: firstName || user.firstName,
          lastName: lastName || user.lastName,
          phone: phone ?? user.phone,
          spec: spec ?? user.spec,
        },
      });
    }

    const existing = await prisma.clinicMember.findUnique({
      where: { userId_clinicId: { userId: user.id, clinicId } },
    });
    if (existing) {
      return res.status(409).json({ ok: false, error: 'Сотрудник уже в этой клинике' });
    }

    const commissionPercent = Number.isFinite(Number(body.commissionPercent))
      ? Math.min(100, Math.max(0, Math.round(Number(body.commissionPercent))))
      : 30;
    const baseSalary = Number.isFinite(Number(body.baseSalary))
      ? Math.max(0, Number(body.baseSalary))
      : 0;
    const payTypeRaw = String(body.payType || 'commission').toLowerCase();
    const payType = ['salary', 'mixed', 'commission'].includes(payTypeRaw) ? payTypeRaw : 'commission';

    const member = await prisma.clinicMember.create({
      data: {
        id: uid(),
        userId: user.id,
        clinicId,
        role,
        commissionPercent,
        baseSalary,
        payType,
      },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true, spec: true, avatar: true } },
      },
    });
    await syncPersonFromClinicMember(clinicId, user.id, role);
    // Dual-write: ClinicMember stays the source of truth until the legacy
    // columns are retired, so the two cannot drift in the meantime.
    await upsertStaffCompensation(user.id, clinicId, {
      commissionPercent,
      baseSalary,
      payType,
    });

    await auditFromReq(req, {
      action: 'clinic_staff.added',
      entity: 'clinic_member',
      entityId: member.id,
      details: { userId: user.id, clinicId, role },
    });

    return res.status(201).json({ ok: true, data: member });
  } catch (error) {
    console.error('[Clinics] create staff', error);
    return res.status(500).json({ ok: false, error: 'Не удалось добавить сотрудника' });
  }
});

/** Update staff profile / role within clinic. */
clinicsRouter.patch('/:id/staff/:userId', authenticate, requireTargetClinicWritable, async (req: AuthRequest, res) => {
  try {
    const clinicId = req.params.id as string;
    const userId = req.params.userId as string;
    const gate = await assertCanManageStaff(req.user!.id, clinicId);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error });

    const member = await prisma.clinicMember.findUnique({
      where: { userId_clinicId: { userId, clinicId } },
    });
    if (!member) {
      return res.status(404).json({ ok: false, error: 'Сотрудник не найден в клинике' });
    }

    const body = req.body || {};
    if (body.password != null) {
      return res.status(400).json({
        ok: false,
        error: 'Пароль сотрудника меняется только через безопасную процедуру восстановления',
        code: 'PASSWORD_RESET_REQUIRED',
      } satisfies ApiResponse);
    }
    const nextRole = body.role != null ? normalizeStaffRole(body.role) : member.role;
    const ownerCount = member.role === 'OWNER' && nextRole !== 'OWNER'
      ? await prisma.clinicMember.count({ where: { clinicId, role: 'OWNER' } })
      : undefined;
    const ownerDecision = authorizeClinicStaffMutation({
      actorRole: gate.membership.role,
      currentMemberRole: member.role,
      nextMemberRole: nextRole,
      ownerCount,
      isSuperadmin: req.user?.role === 'SUPERADMIN',
    });
    if (ownerDecision.ok === false) {
      return res.status(ownerDecision.status).json({
        ok: false,
        error: ownerDecision.code === 'LAST_OWNER'
          ? 'Нельзя понизить последнего владельца клиники'
          : 'Изменять профиль владельца или назначать нового владельца может только владелец клиники',
        code: ownerDecision.code,
      } satisfies ApiResponse);
    }

    const rawName = body.name != null ? String(body.name).trim() : '';
    const parts = rawName.split(/\s+/).filter(Boolean);
    const firstName = body.firstName != null ? String(body.firstName) : parts[0];
    const lastName = body.lastName != null ? String(body.lastName) : (parts.length ? parts.slice(1).join(' ') : undefined);

    const userData: Record<string, unknown> = {};
    if (firstName !== undefined) userData.firstName = firstName;
    if (lastName !== undefined) userData.lastName = lastName;
    if (body.phone !== undefined) userData.phone = body.phone || null;
    if (body.spec !== undefined) userData.spec = body.spec || null;

    if (Object.keys(userData).length) {
      await prisma.user.update({ where: { id: userId }, data: userData as any });
    }

    const role = nextRole;
    const memberData: Record<string, unknown> = {};
    if (body.role != null) memberData.role = role;
    if (body.commissionPercent != null && Number.isFinite(Number(body.commissionPercent))) {
      memberData.commissionPercent = Math.min(100, Math.max(0, Math.round(Number(body.commissionPercent))));
    }
    if (body.baseSalary != null && Number.isFinite(Number(body.baseSalary))) {
      memberData.baseSalary = Math.max(0, Number(body.baseSalary));
    }
    if (body.payType != null) {
      const payTypeRaw = String(body.payType).toLowerCase();
      if (['salary', 'mixed', 'commission'].includes(payTypeRaw)) {
        memberData.payType = payTypeRaw;
      }
    }
    if (Object.keys(memberData).length) {
      await prisma.clinicMember.update({
        where: { userId_clinicId: { userId, clinicId } },
        data: memberData as any,
      });
    }

    const updated = await prisma.clinicMember.findUnique({
      where: { userId_clinicId: { userId, clinicId } },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true, spec: true, avatar: true } },
      },
    });
    await syncPersonFromClinicMember(clinicId, userId, role || member.role);
    if (Object.keys(memberData).length) {
      const { role: _role, ...compensationData } = memberData as Record<string, unknown>;
      if (Object.keys(compensationData).length) {
        await upsertStaffCompensation(userId, clinicId, compensationData);
      }
    }

    if (memberData.role !== undefined && memberData.role !== member.role) {
      await auditFromReq(req, {
        action: 'clinic_staff.role_changed',
        entity: 'clinic_member',
        entityId: member.id,
        details: { userId, clinicId, from: member.role, to: memberData.role },
      });
    } else if (Object.keys(memberData).length || Object.keys(userData).length) {
      await auditFromReq(req, {
        action: 'clinic_staff.updated',
        entity: 'clinic_member',
        entityId: member.id,
        details: { userId, clinicId },
      });
    }

    return res.json({ ok: true, data: updated });
  } catch (error) {
    console.error('[Clinics] update staff', error);
    return res.status(500).json({ ok: false, error: 'Не удалось обновить сотрудника' });
  }
});

/**
 * Remove a staff member from the clinic (membership only — user account kept).
 * Guards: cannot remove self, cannot remove last OWNER, ADMIN cannot remove OWNER.
 */
clinicsRouter.delete('/:id/staff/:userId', authenticate, requireTargetClinicWritable, async (req: AuthRequest, res) => {
  try {
    const clinicId = req.params.id as string;
    const targetUserId = req.params.userId as string;
    const actorId = req.user!.id;

    const gate = await assertCanManageStaff(actorId, clinicId);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error });

    // Accept either userId or membership id (UI historically mixed both).
    const member = await prisma.clinicMember.findFirst({
      where: {
        clinicId,
        OR: [{ userId: targetUserId }, { id: targetUserId }],
      },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
    });
    if (!member) {
      return res.status(404).json({ ok: false, error: 'Сотрудник не найден в клинике' } satisfies ApiResponse);
    }

    const resolvedUserId = member.userId;
    if (resolvedUserId === actorId) {
      return res.status(400).json({
        ok: false,
        error: 'Нельзя удалить самого себя. Попросите другого владельца или администратора.',
        code: 'CANNOT_REMOVE_SELF',
      } satisfies ApiResponse);
    }

    if (member.role === 'OWNER') {
      if (gate.membership.role !== 'OWNER' && req.user?.role !== 'SUPERADMIN') {
        return res.status(403).json({
          ok: false,
          error: 'Только владелец может удалить другого владельца',
          code: 'OWNER_REQUIRED',
        } satisfies ApiResponse);
      }
      const ownerCount = await prisma.clinicMember.count({
        where: { clinicId, role: 'OWNER' },
      });
      if (ownerCount <= 1) {
        return res.status(400).json({
          ok: false,
          error: 'Нельзя удалить последнего владельца клиники',
          code: 'LAST_OWNER',
        } satisfies ApiResponse);
      }
    }

    await removePersonFromClinicMember(clinicId, resolvedUserId);
    await prisma.clinicMember.delete({
      where: { userId_clinicId: { userId: resolvedUserId, clinicId } },
    });

    await auditFromReq(req, {
      action: 'clinic_staff.removed',
      entity: 'clinic_member',
      entityId: member.id,
      details: { userId: resolvedUserId, clinicId, role: member.role },
    });

    return res.json({
      ok: true,
      data: {
        removed: true,
        userId: resolvedUserId,
        clinicId,
        email: member.user.email,
        name: [member.user.firstName, member.user.lastName].filter(Boolean).join(' '),
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[Clinics] delete staff', error);
    return res.status(500).json({ ok: false, error: 'Не удалось удалить сотрудника' } satisfies ApiResponse);
  }
});
