import { Router } from 'express';
import prisma from '../../lib/prisma.js';
import { generateTokens, verifyRefreshToken } from '../../lib/jwt.js';
import { hashPassword, comparePassword, assertPasswordPolicy } from '../../lib/password.js';
import { authenticate } from '../../middleware/auth.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import type { UserRole } from '@prisma/client';
import { uid } from '../../lib/helpers.js';
import { onboardPartner } from '../legal/legal.service.js';
import { syncPersonFromClinicMember } from '../../lib/syncMembership.js';
import { resolveUserPermissions } from '../../lib/resolvePermissions.js';
import { resolveAuthContext, resolveOrganizationRoleKey, selectEffectiveAuthRoleKey } from '../../lib/authContext.js';
import { pagesForCaller, capabilitiesForPermissions } from '../../lib/permissions.js';
import { resolveClinicAccess } from '../../lib/orgContext.js';
import { sendEmail } from '../../services/email.js';
import { buildPasswordResetEmail } from './passwordResetEmail.js';
import { issuePasswordResetToken, resetPasswordWithToken } from './passwordReset.service.js';
import {
  GoogleAuthError,
  googleSignInEnabled,
  namesFromProfile,
  verifyGoogleIdToken,
} from './googleAuth.js';
import { auditFromReq, writeAuditLog } from '../compliance/audit.service.js';
import { createSession } from '../compliance/session.service.js';
import { expireSession } from '../compliance/session.service.js';
import { checkLoginAttempts, recordFailedAttempt, resetAttempts } from '../../lib/loginGuard.js';
import { setCsrfCookie } from '../../middleware/csrf.js';
import { createClinicForOwner, createClinicForOwnerInTransaction, normalizeClinicInput } from '../clinics/clinicCreation.service.js';
import { TRIAL_DAYS } from '../billing/clinicSubscription.service.js';

function setAuthCookies(res: any, accessToken: string, refreshToken: string) {
  res.cookie('accessToken', accessToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', maxAge: 24 * 60 * 60 * 1000, path: '/' });
  res.cookie('refreshToken', refreshToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', maxAge: 7 * 24 * 60 * 60 * 1000, path: '/' });
  setCsrfCookie(res);
}

function clearAuthCookies(res: any) {
  res.clearCookie('accessToken', { path: '/', secure: process.env.NODE_ENV === 'production', sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax' });
  res.clearCookie('refreshToken', { path: '/', secure: process.env.NODE_ENV === 'production', sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax' });
}

function isMissingColumnError(err: unknown, column: string): boolean {
  const msg = (err as any)?.message ?? '';
  const code = (err as any)?.code;
  return typeof msg === 'string' && msg.toLowerCase().includes(String(column).toLowerCase()) && (/(column|does not exist|missing|undefined)/i.test(msg) || code === 'P2025' || code === 'P2000');
}

interface SignInUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  password?: string | null;
  memberships: Array<{ id: string; role: string; clinicId: string; joinedAt: Date; clinic: unknown }>;
}

class AuthContextSwitchError extends Error {
  constructor(message: string, readonly statusCode: number) { super(message); }
}

async function buildSignInPayload(user: SignInUser, req: any, res: any, requestedClinicId?: string | null, rotateSessionId?: string) {
  // No explicit switch during login must keep the canonical default-context
  // resolver available to non-clinic participants. Explicit null is only used
  // when the caller intentionally clears an active clinic context.
  const clearContext = requestedClinicId === null
    || (requestedClinicId === undefined && ['SUPERADMIN', 'PLATFORM_OWNER'].includes(user.role));
  const contextClinicId = requestedClinicId === undefined
    ? (['SUPERADMIN', 'PLATFORM_OWNER'].includes(user.role) ? undefined : user.memberships[0]?.clinicId)
    : requestedClinicId;
  const authContext = clearContext
    ? await resolveAuthContext(user.id, { clearContext: true })
    : contextClinicId === undefined
      ? await resolveAuthContext(user.id)
      : await resolveAuthContext(user.id, { clinicId: contextClinicId });
  const clinicId = authContext.clinicId ?? undefined;
  if (contextClinicId && clinicId !== contextClinicId) throw new AuthContextSwitchError('Нет доступа к выбранной клинике', 403);
  const activeMembership = clinicId ? user.memberships.find((m) => m.clinicId === clinicId) || null : null;
  if (clinicId && !activeMembership) throw new AuthContextSwitchError('Вы не являетесь участником выбранной клиники', 403);

  const effectivePermissions = await resolveUserPermissions(user.id, authContext.organizationId);
  const organizationRoleKey = authContext.organizationId
    ? await resolveOrganizationRoleKey(user.id, authContext.organizationId)
    : undefined;
  const legacyClinicRole = clinicId && !organizationRoleKey
    ? (await resolveClinicAccess(user.id, clinicId))?.role
    : undefined;
  const scopedRole = selectEffectiveAuthRoleKey(organizationRoleKey, legacyClinicRole, user.role);
  const session = rotateSessionId
    ? await prisma.$transaction(async (tx) => {
        const nextSession = await createSession(user.id, req.ip, req.headers['user-agent'], tx);
        const previousExpired = await expireSession(rotateSessionId, user.id, tx);
        if (!previousExpired) throw new AuthContextSwitchError('Текущая сессия уже недействительна', 401);
        await auditFromReq(req, {
          action: 'auth.switch_clinic',
          entity: 'clinic',
          entityId: requestedClinicId || 'none',
          details: { previousClinicId: req.user?.clinicId ?? null, selectedClinicId: requestedClinicId ?? null },
        }, tx);
        return nextSession;
      })
    : await createSession(user.id, req.ip, req.headers['user-agent']);
  const hasScopedContext = Boolean(
    authContext.organizationId || authContext.organizationOriginalId || authContext.organizationType
    || authContext.clinicId || authContext.supplierId || authContext.lecturerId || authContext.branchId,
  );
  const tokens = generateTokens({
    sub: user.id,
    email: user.email,
    role: scopedRole as UserRole,
    ...authContext,
    ...(!hasScopedContext ? { globalContext: true } : {}),
    sessionId: session.id,
  });
  const { password: _password, memberships, ...userWithoutPassword } = user;
  setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
  return {
    user: { ...userWithoutPassword, clinicId, organizationId: authContext.organizationId, organizationOriginalId: authContext.organizationOriginalId,
      organizationType: authContext.organizationType, organizationName: authContext.organizationName, personType: authContext.personType,
      effectiveRole: scopedRole, name: `${user.firstName} ${user.lastName}`.trim() },
    memberships: user.role === 'PLATFORM_OWNER' ? [] : memberships.map((m) => ({ id: m.id, role: m.role, clinicId: m.clinicId, joinedAt: m.joinedAt, clinic: m.clinic })),
    activeMembership: activeMembership ? { id: activeMembership.id, role: activeMembership.role, clinicId: activeMembership.clinicId,
      joinedAt: activeMembership.joinedAt, clinic: activeMembership.clinic } : null,
    permissions: effectivePermissions, pages: pagesForCaller(effectivePermissions, scopedRole),
    capabilities: capabilitiesForPermissions(effectivePermissions, scopedRole), effectiveRole: scopedRole, ...tokens,
  };
}

async function findSignInUser(userId: string): Promise<SignInUser | null> {
  return await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, firstName: true, lastName: true, role: true,
      memberships: { select: { id: true, role: true, clinicId: true, joinedAt: true,
        clinic: { select: { id: true, name: true, city: true, plan: true, logo: true, active: true } } }, orderBy: { joinedAt: 'asc' } },
    },
  }) as unknown as SignInUser | null;
}

export const authRouter = Router();

authRouter.post('/switch-clinic', authenticate, async (req: AuthRequest, res) => {
  if (req.user?.role === 'PLATFORM_OWNER') {
    return res.status(403).json({ ok: false, error: 'Владелец платформы не может переключаться в кабинет клиники', code: 'PLATFORM_OWNER_GLOBAL_SCOPE_ONLY' });
  }
  const rawClinicId = req.body?.clinicId;
  if (rawClinicId !== null && rawClinicId !== undefined && typeof rawClinicId !== 'string') {
    return res.status(400).json({ ok: false, error: 'clinicId должен быть строкой или null' });
  }
  const clinicId = typeof rawClinicId === 'string' && rawClinicId.trim() ? rawClinicId.trim() : null;
  const sessionId = req.user?.sessionId;
  if (!sessionId) return res.status(401).json({ ok: false, error: 'Недействительная сессия' });
  try {
    if (clinicId) {
      const membership = await prisma.clinicMember.findUnique({ where: { userId_clinicId: { userId: req.user!.id, clinicId } },
        select: { clinic: { select: { id: true, active: true } } } });
      if (!membership || !membership.clinic.active) return res.status(403).json({ ok: false, error: 'Нет доступа к выбранной клинике' });
    }
    const user = await findSignInUser(req.user!.id);
    if (!user) return res.status(401).json({ ok: false, error: 'Пользователь не найден' });
    const data = await buildSignInPayload(user, req, res, clinicId, sessionId);
    return res.json({ ok: true, data } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof AuthContextSwitchError) {
      if (error.statusCode === 401) clearAuthCookies(res);
      return res.status(error.statusCode).json({ ok: false, error: error.message });
    }
    clearAuthCookies(res);
    console.error('[auth/switch-clinic]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось переключить клинику' });
  }
});

authRouter.get('/invitations/lookup', async (req, res) => {
  const code = String(req.query.code || '').trim().toUpperCase();
  if (!/^[A-F0-9]{16}$/.test(code)) {
    return res.status(404).json({ ok: false, error: 'Приглашение не найдено', code: 'INVITATION_NOT_FOUND' });
  }
  try {
    const invitation = await prisma.clinicInvitation.findUnique({
      where: { code },
      include: { clinic: { select: { id: true, name: true, city: true, active: true } } },
    });
    const now = new Date();
    if (!invitation || invitation.usedAt || (invitation.expiresAt && invitation.expiresAt <= now) || !invitation.clinic.active) {
      return res.status(404).json({ ok: false, error: 'Приглашение не найдено или истекло', code: 'INVITATION_NOT_FOUND' });
    }
    const archivedOrganization = await prisma.organization.findFirst({
      where: { originalType: 'Clinic', originalId: invitation.clinicId, archivedAt: { not: null } },
      select: { id: true },
    });
    if (archivedOrganization) {
      return res.status(404).json({ ok: false, error: 'Приглашение не найдено или истекло', code: 'INVITATION_NOT_FOUND' });
    }
    const emailParts = invitation.email?.split('@') || [];
    const maskedEmail = emailParts.length === 2 ? `${emailParts[0].slice(0, 1)}***@${emailParts[1]}` : null;
    return res.json({
      ok: true,
      data: {
        clinicId: invitation.clinic.id,
        clinicName: invitation.clinic.name,
        city: invitation.clinic.city,
        role: invitation.role,
        email: maskedEmail,
        expiresAt: invitation.expiresAt?.toISOString() || null,
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[auth/invitations/lookup]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось проверить приглашение' });
  }
});

authRouter.post('/join-clinic', authenticate, async (req: AuthRequest, res) => {
  if (req.user?.role === 'PLATFORM_OWNER') {
    return res.status(403).json({ ok: false, error: 'Владелец платформы не может присоединяться к клиникам', code: 'PLATFORM_OWNER_GLOBAL_SCOPE_ONLY' });
  }
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!/^[A-F0-9]{16}$/.test(code)) {
    return res.status(400).json({ ok: false, error: 'Введите корректный код приглашения', code: 'INVALID_INVITATION_CODE' });
  }
  const now = new Date();
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const invitation = await tx.clinicInvitation.findUnique({
        where: { code },
        include: { clinic: { select: { id: true, name: true, city: true, active: true, plan: true, createdAt: true } } },
      });
      if (!invitation || !invitation.clinic.active) {
        return { ok: false as const, status: 404, code: 'INVITATION_NOT_FOUND', error: 'Приглашение не найдено' };
      }
      if (invitation.usedAt) {
        return { ok: false as const, status: 410, code: 'INVITATION_USED', error: 'Приглашение уже использовано' };
      }
      if (invitation.expiresAt && invitation.expiresAt <= now) {
        return { ok: false as const, status: 410, code: 'INVITATION_EXPIRED', error: 'Срок действия приглашения истёк' };
      }

      const user = await tx.user.findUnique({
        where: { id: req.user!.id },
        select: { id: true, email: true },
      });
      if (!user) {
        return { ok: false as const, status: 401, code: 'USER_NOT_FOUND', error: 'Пользователь не найден' };
      }

      const archivedOrganization = await tx.organization.findFirst({
        where: { originalType: 'Clinic', originalId: invitation.clinicId, archivedAt: { not: null } },
        select: { id: true },
      });
      if (archivedOrganization) {
        return { ok: false as const, status: 410, code: 'ORGANIZATION_ARCHIVED', error: 'Организация архивирована' };
      }

      if (invitation.email && invitation.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
        return {
          ok: false as const,
          status: 403,
          code: 'INVITATION_EMAIL_MISMATCH',
          error: 'Приглашение предназначено для другого адреса электронной почты',
        };
      }

      const subscription = await tx.subscription.findUnique({
        where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: invitation.clinicId } },
        select: { status: true, periodEnd: true },
      });
      const legacyDemoPeriodEnd = invitation.clinic.plan === 'DEMO'
        ? new Date(invitation.clinic.createdAt.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000)
        : null;
      const periodEnd = subscription?.periodEnd ?? legacyDemoPeriodEnd;
      if (
        subscription?.status === 'expired' ||
        subscription?.status === 'suspended' ||
        (periodEnd && periodEnd <= now)
      ) {
        return {
          ok: false as const,
          status: 402,
          code: 'SUBSCRIPTION_EXPIRED',
          error: 'Пробный период клиники завершён. Присоединение временно недоступно.',
        };
      }

      const membershipKey = { userId: req.user!.id, clinicId: invitation.clinicId };
      const claimed = await tx.clinicInvitation.updateMany({
        where: {
          id: invitation.id,
          usedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        data: { usedAt: now, usedBy: req.user!.id },
      });
      if (claimed.count !== 1) {
        return { ok: false as const, status: 410, code: 'INVITATION_USED', error: 'Приглашение уже использовано или истекло' };
      }

      const existing = await tx.clinicMember.findUnique({ where: { userId_clinicId: membershipKey } });
      if (existing) {
        return {
          ok: true as const,
          alreadyMember: true,
          clinic: invitation.clinic,
          role: existing.role,
        };
      }

      const membership = await tx.clinicMember.create({
        data: { ...membershipKey, role: invitation.role },
      });
      return {
        ok: true as const,
        alreadyMember: false,
        clinic: invitation.clinic,
        role: membership.role,
      };
    });

    if (outcome.ok === false) {
      return res.status(outcome.status).json({ ok: false, error: outcome.error, code: outcome.code });
    }
    if (!outcome.alreadyMember) {
      try {
        await syncPersonFromClinicMember(outcome.clinic.id, req.user!.id, outcome.role);
      } catch (syncError) {
        console.error('[auth/join-clinic] membership sync deferred', syncError);
      }
    }
    try {
      await auditFromReq(req, {
        action: 'clinic.invitation.accepted',
        entity: 'clinic_member',
        entityId: req.user!.id,
        details: {
          clinicId: outcome.clinic.id,
          role: outcome.role,
          alreadyMember: outcome.alreadyMember,
        },
      });
    } catch (auditError) {
      console.error('[auth/join-clinic] audit write deferred', auditError);
    }
    return res.json({
      ok: true,
      data: {
        clinic: { id: outcome.clinic.id, name: outcome.clinic.name, city: outcome.clinic.city },
        membership: { role: outcome.role },
        alreadyMember: outcome.alreadyMember,
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[auth/join-clinic]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось принять приглашение' });
  }
});

authRouter.post('/clinics', authenticate, async (req: AuthRequest, res) => {
  if (req.user?.role === 'PLATFORM_OWNER') {
    return res.status(403).json({ ok: false, error: 'Владелец платформы не может создавать клиники из глобального аккаунта', code: 'PLATFORM_OWNER_GLOBAL_SCOPE_ONLY' });
  }
  const input = normalizeClinicInput(req.body);
  if (!input) return res.status(400).json({ ok: false, error: 'Укажите корректное название клиники и проверьте контактные поля' });
  try {
    const { clinic } = await createClinicForOwner(req.user!.id, input, {
      action: 'clinic.create', entity: 'clinic', userId: req.user!.id, clinicId: req.user!.clinicId,
      ip: req.ip || req.socket?.remoteAddress,
    });
    return res.status(201).json({ ok: true, data: clinic } satisfies ApiResponse);
  } catch (error) {
    console.error('[auth/clinics]', error);
    return res.status(500).json({ ok: false, error: 'Ошибка при создании клиники' });
  }
});

authRouter.post('/demo-clinic', authenticate, async (req: AuthRequest, res) => {
  if (req.user?.role === 'PLATFORM_OWNER') {
    return res.status(403).json({ ok: false, error: 'Владелец платформы не может создавать демо-клиники из глобального аккаунта', code: 'PLATFORM_OWNER_GLOBAL_SCOPE_ONLY' });
  }
  const input = normalizeClinicInput(req.body, 'Моя демо-клиника');
  if (!input) return res.status(400).json({ ok: false, error: 'Проверьте название и контактные поля клиники' });
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${req.user!.id}))`;
      const existingCandidates = await tx.clinicMember.findMany({ where: { userId: req.user!.id, role: 'OWNER', clinic: { plan: { in: ['DEMO', 'ENTERPRISE'] }, active: true } },
        select: { clinic: true }, orderBy: { joinedAt: 'asc' } });
      for (const candidate of existingCandidates) {
        const archivedOrganization = await tx.organization.findFirst({
          where: { originalType: 'Clinic', originalId: candidate.clinic.id, archivedAt: { not: null } },
          select: { id: true },
        });
        if (!archivedOrganization) return { clinic: candidate.clinic, created: false };
      }
      const created = await createClinicForOwnerInTransaction(tx, req.user!.id, input, {
        action: 'clinic.demo.create', entity: 'clinic', userId: req.user!.id, clinicId: req.user!.clinicId,
        ip: req.ip || req.socket?.remoteAddress,
      });
      return { clinic: created.clinic, created: true };
    });
    return res.status(result.created ? 201 : 200).json({ ok: true, data: { clinic: result.clinic } } satisfies ApiResponse);
  } catch (error) {
    console.error('[auth/demo-clinic]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось подготовить демо-клинику' });
  }
});


/**
 * Public registration creates an unscoped account only. Clinic/partner roles
 * are granted later through organization onboarding or an explicit invitation,
 * where the role is attached to a verified organization/person scope.
 *
 * The requested role is intentionally ignored here: accepting OWNER/DOCTOR/LAB
 * would let an anonymous caller receive a privileged global User.role before
 * any organization membership exists. This is prohibited by the canonical IAM
 * model (Person → organization → role → permission → scope).
 */
function publicRegistrationRole(_raw: unknown): UserRole {
  return 'STUDENT';
}

authRouter.post('/register', async (req, res) => {
  try {
    const { email, password, firstName, lastName, phone, role } = req.body as { email: string; password: string; firstName: string; lastName: string; phone?: string; role?: string };
    if (!email || !password || !firstName || !lastName) return res.status(400).json({ ok: false, error: 'Все обязательные поля должны быть заполнены' });
    const passwordError = assertPasswordPolicy(password); if (passwordError) return res.status(400).json({ ok: false, error: passwordError });
    const normalizedEmail = String(email).trim().toLowerCase();
    if (!normalizedEmail.includes('@') || normalizedEmail.endsWith('@guest.local')) return res.status(400).json({ ok: false, error: 'Некорректный email' });
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) return res.status(409).json({ ok: false, error: 'Если указанный email зарегистрирован, вы получите письмо' });
    const requestedRole = publicRegistrationRole(role);
    const hashedPassword = await hashPassword(password);
    const user = await prisma.user.create({ data: { id: uid(), email: normalizedEmail, password: hashedPassword, firstName: String(firstName).trim(), lastName: String(lastName).trim(), phone: phone || null, role: requestedRole }, select: { id: true, email: true, firstName: true, lastName: true, role: true } });
    const session = await createSession(user.id, req.ip, req.headers['user-agent']);
    const tokens = generateTokens({ sub: user.id, email: user.email, role: user.role, sessionId: session.id });
    setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
    await writeAuditLog({ userId: user.id, role: user.role, action: 'auth.register', entity: 'user', entityId: user.id, ip: req.ip || req.socket?.remoteAddress });
    const response: ApiResponse = { ok: true, data: { user, ...tokens } }; res.status(201).json(response);
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') return res.status(409).json({ ok: false, error: 'Если указанный email зарегистрирован, вы получите письмо' });
    clearAuthCookies(res); res.status(500).json({ ok: false, error: 'Ошибка при регистрации' });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    const rawEmail = req.body?.email;
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    const password = req.body?.password;
    if (!email || !password) return res.status(400).json({ ok: false, error: 'Email и пароль обязательны' });
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const { allowed, remainingAttempts, lockoutMinutes } = await checkLoginAttempts(email, ip);
    if (!allowed) return res.status(429).json({ ok: false, error: `Слишком много попыток входа. Повторите через ${lockoutMinutes} мин.`, remainingAttempts: 0, lockoutMinutes });
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, firstName: true, lastName: true, role: true, password: true, isActive: true, memberships: { select: { id: true, role: true, clinicId: true, joinedAt: true, clinic: { select: { id: true, name: true, city: true, plan: true, logo: true } } } } } });
    if (!user) { await recordFailedAttempt(email, ip); return res.status(401).json({ ok: false, error: 'Неверный email или пароль' }); }
    if (!user.isActive) { return res.status(403).json({ ok: false, error: 'Учётная запись отключена. Обратитесь к владельцу платформы.', code: 'ACCOUNT_DISABLED' }); }
    if (!user.password) { await recordFailedAttempt(email, ip); return res.status(401).json({ ok: false, error: 'Этот аккаунт создан через Google. Войдите через Google или задайте пароль через «Забыли пароль?»' }); }
    const isPasswordValid = await comparePassword(password, user.password);
    if (!isPasswordValid) { await recordFailedAttempt(email, ip); const { remainingAttempts: remaining } = await checkLoginAttempts(email, ip); return res.status(401).json({ ok: false, error: 'Неверный email или пароль', remainingAttempts: remaining }); }
    await resetAttempts(email, ip);
    const signInData = await buildSignInPayload(user, req, res);
    const response: ApiResponse = { ok: true, data: signInData };
    await writeAuditLog({
      userId: user.id,
      role: signInData.effectiveRole,
      clinicId: signInData.user.clinicId,
      organizationId: signInData.user.organizationId,
      action: 'auth.login',
      entity: 'user',
      entityId: user.id,
      ip: String(ip),
    });
    res.json(response);
  } catch (error) { clearAuthCookies(res); res.status(500).json({ ok: false, error: 'Ошибка при входе' }); }
});

authRouter.post('/google', async (req, res) => {
  try {
    if (!googleSignInEnabled()) return res.status(503).json({ ok: false, error: 'Вход через Google не настроен' });
    const idToken = String((req.body || {}).idToken || (req.body || {}).credential || '');
    const profile = await verifyGoogleIdToken(idToken);
    if (!profile.emailVerified) return res.status(403).json({ ok: false, error: 'Google не подтвердил этот адрес электронной почты' });
    if (profile.email.endsWith('@guest.local')) return res.status(400).json({ ok: false, error: 'Некорректный email' });
    const membershipSelect = { id: true, email: true, firstName: true, lastName: true, role: true, password: true, isActive: true, memberships: { select: { id: true, role: true, clinicId: true, joinedAt: true, clinic: { select: { id: true, name: true, city: true, plan: true, logo: true } } } } } as const;
    let user = await prisma.user.findUnique({ where: { email: profile.email }, select: membershipSelect });
    const isNewAccount = !user;
    if (user) {
      await prisma.user.update({ where: { id: user.id }, data: { googleId: profile.googleId } }).catch((e) => console.warn('[auth/google] could not record googleId:', isMissingColumnError(e, 'googleId') ? 'column missing in live DB (run `prisma migrate deploy`)' : e?.message));
    } else {
      const { firstName, lastName } = namesFromProfile(profile);
      try { await prisma.user.create({ data: { id: uid(), email: profile.email, firstName, lastName, avatar: profile.picture || null, googleId: profile.googleId, role: 'STUDENT' } }); }
      catch (createErr: any) { if (isMissingColumnError(createErr, 'googleId')) { console.warn('[auth/google] googleId column missing; creating user without it'); await prisma.user.create({ data: { id: uid(), email: profile.email, firstName, lastName, avatar: profile.picture || null, role: 'STUDENT' } }); } else throw createErr; }
      user = await prisma.user.findUnique({ where: { email: profile.email }, select: membershipSelect });
    }
    if (!user) return res.status(500).json({ ok: false, error: 'Не удалось создать аккаунт' });
    if (!user.isActive) return res.status(403).json({ ok: false, error: 'Учётная запись отключена. Обратитесь к владельцу платформы.', code: 'ACCOUNT_DISABLED' });
    const signInData = await buildSignInPayload(user, req, res);
    await writeAuditLog({
      userId: user.id,
      role: signInData.effectiveRole,
      clinicId: signInData.user.clinicId,
      organizationId: signInData.user.organizationId,
      action: isNewAccount ? 'auth.google_signup' : 'auth.google_login',
      entity: 'user',
      entityId: user.id,
      ip: req.ip || req.socket?.remoteAddress,
    });
    return res.json({ ok: true, data: signInData });
  } catch (error) { clearAuthCookies(res); const status = (error as GoogleAuthError)?.status; if (status) return res.status(status).json({ ok: false, error: (error as Error).message }); console.error('[auth/google]', error); return res.status(500).json({ ok: false, error: 'Ошибка входа через Google' }); }
});

/**
 * Password reset requests intentionally return the same response for existing
 * and unknown addresses. The reset token is random and is only ever placed in
 * the email link; delivery failures are logged but do not disclose account
 * existence to the caller.
 */
authRouter.post('/forgot-password', async (req, res) => {
  try {
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    if (normalizedEmail.includes('@') && !normalizedEmail.endsWith('@guest.local')) {
      const user = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true, email: true, firstName: true } });
      if (user) {
        // Persist only the token digest; the raw token is delivered only via email.
        const token = await issuePasswordResetToken(user.id);
        try {
          await sendEmail({ to: user.email, ...buildPasswordResetEmail({ token, firstName: user.firstName }) });
        } catch (error) {
          console.warn('[auth/forgot-password] email delivery unavailable:', (error as Error)?.message || error);
        }
      }
    }
    return res.status(200).json({ ok: true, data: { message: 'Если указанный email зарегистрирован, вы получите письмо с инструкциями.' } });
  } catch (error) {
    console.error('[auth/forgot-password]', error);
    return res.status(200).json({ ok: true, data: { message: 'Если указанный email зарегистрирован, вы получите письмо с инструкциями.' } });
  }
});


/** Redeem a one-time password-reset token. */
authRouter.post('/reset-password', async (req, res) => {
  try {
    const rawToken = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword ?? req.body?.password ?? '');
    const result = await resetPasswordWithToken(rawToken, newPassword);
    if (result.ok === false) return res.status(result.status).json({ ok: false, error: result.error } satisfies ApiResponse);
    return res.json({ ok: true, data: { message: 'Пароль успешно изменён' } } satisfies ApiResponse);
  } catch (error) {
    console.error('[auth/reset-password]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось сменить пароль' } satisfies ApiResponse);
  }
});

authRouter.post('/logout', authenticate, async (req: AuthRequest, res) => {
  try {
    await prisma.userSession.updateMany({ where: { userId: req.user!.id, expiredAt: { gt: new Date() } }, data: { expiredAt: new Date() } }).catch(() => {});
    await auditFromReq(req, { action: 'auth.logout', entity: 'user', entityId: req.user!.id });
    clearAuthCookies(res); res.json({ ok: true, data: { message: 'Logged out' } });
  } catch { clearAuthCookies(res); res.json({ ok: true, data: { message: 'Logged out' } }); }
});

authRouter.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body as { refreshToken: string };
    if (!refreshToken) return res.status(400).json({ ok: false, error: 'Refresh токен обязателен' });
    const payload = verifyRefreshToken(refreshToken);
    const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, email: true, role: true, isActive: true } });
    if (!user) return res.status(401).json({ ok: false, error: 'Пользователь не найден' });
    if (!user.isActive) return res.status(403).json({ ok: false, error: 'Учётная запись отключена. Обратитесь к владельцу платформы.', code: 'ACCOUNT_DISABLED' });
    const sessionId = (payload as any).sessionId as string | undefined;
    if (!sessionId) return res.status(401).json({ ok: false, error: 'Сессия токена отсутствует' });
    const session = await prisma.userSession.findUnique({ where: { id: sessionId }, select: { id: true, userId: true, expiredAt: true } });
    if (!session || session.userId !== user.id || (session.expiredAt && session.expiredAt <= new Date())) return res.status(401).json({ ok: false, error: 'Сессия недействительна' });

    // A refresh token may carry a workspace context, but that context is only
    // a claim. Re-resolve it against the current Person/organization or legacy
    // ClinicMember link before rotating the session. If a scoped token points
    // at a revoked/deleted context, fail closed instead of silently falling
    // back to the global User.role or another workspace.
    const requestedOrganizationId = typeof payload.organizationId === 'string' ? payload.organizationId : undefined;
    const requestedOrganizationOriginalId = typeof payload.organizationOriginalId === 'string' ? payload.organizationOriginalId : undefined;
    const requestedOrganizationType = typeof payload.organizationType === 'string' ? payload.organizationType : undefined;
    const requestedClinicId = typeof payload.clinicId === 'string' ? payload.clinicId : undefined;
    const requestedSupplierId = typeof payload.supplierId === 'string' ? payload.supplierId : undefined;
    const requestedLecturerId = typeof payload.lecturerId === 'string' ? payload.lecturerId : undefined;
    const requestedBranchId = typeof (payload as any).branchId === 'string' ? (payload as any).branchId : undefined;
    const hadScopedContext = Boolean(
      requestedOrganizationId || requestedOrganizationOriginalId || requestedOrganizationType
      || requestedClinicId || requestedSupplierId || requestedLecturerId || requestedBranchId,
    );
    if (payload.globalContext === true && hadScopedContext) {
      return res.status(401).json({ ok: false, error: 'Некорректное сочетание глобального и организационного контекста' });
    }
    const isPlatformOwner = user.role === 'PLATFORM_OWNER';
    const authContext = isPlatformOwner
      ? await resolveAuthContext(user.id, { clearContext: true })
      : hadScopedContext
      ? await resolveAuthContext(user.id, {
          organizationId: requestedOrganizationId,
          organizationOriginalId: requestedOrganizationOriginalId,
          organizationType: requestedOrganizationType,
          clinicId: requestedClinicId,
          supplierId: requestedSupplierId,
          lecturerId: requestedLecturerId,
          branchId: requestedBranchId,
        })
      : await resolveAuthContext(user.id, { clearContext: true });
    const hasResolvedContext = Boolean(
      authContext.organizationId || authContext.organizationOriginalId || authContext.organizationType
      || authContext.clinicId || authContext.supplierId || authContext.lecturerId || authContext.branchId,
    );
    if (hadScopedContext && !hasResolvedContext && !isPlatformOwner) {
      return res.status(401).json({ ok: false, error: 'Контекст организации больше недействителен' });
    }

    const rotated = await expireSession(session.id, user.id);
    if (!rotated) return res.status(401).json({ ok: false, error: 'Сессия уже недействительна' });
    const newSession = await createSession(user.id, req.ip, req.headers['user-agent']);
    const scopedRole = authContext.organizationId
      ? await resolveOrganizationRoleKey(user.id, authContext.organizationId)
      : undefined;
    const refreshRole = isPlatformOwner ? 'PLATFORM_OWNER' : scopedRole || (hadScopedContext ? payload.role : user.role) || user.role;
    const tokens = generateTokens({
      sub: user.id,
      email: user.email,
      role: refreshRole as UserRole,
      ...authContext,
      ...(!hasResolvedContext ? { globalContext: true } : {}),
      sessionId: newSession.id,
    });
    setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
    res.json({ ok: true, data: tokens });
  } catch { clearAuthCookies(res); res.status(401).json({ ok: false, error: 'Недействительный refresh токен' }); }
});
