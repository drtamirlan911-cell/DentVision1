import { Router } from 'express';
import type { Response, NextFunction } from 'express';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { uid } from '../../lib/helpers.js';
import { serializeBigInt, parseTengeToMinor } from '../../lib/money.js';
import { getOrCreateWallet } from '../finance/finance.service.js';
import { requestPayout, PayoutError } from '../finance/payout.service.js';
import { syncPersonFromLecturer } from '../../lib/syncMembership.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { normalizeSchoolFormat, formatLabel } from '../school/schoolFormats.js';
import { writeAuditLog } from '../compliance/audit.service.js';

// ─────────────────────────────────────────────────────────────────────────────
// School Workspace — Lecturer cabinet (self-service). All routes operate on the
// lecturer from the active LECTURER context (req.user.lecturerId), so a lecturer
// only ever sees/manages their own courses/wallet. Enter via
// POST /api/iam/switch-context { scopeType: "LECTURER", scopeId }.
// ─────────────────────────────────────────────────────────────────────────────
export const lecturerRouter = Router();

lecturerRouter.use(authenticate);

/** Self-serve: create lecturer profile for the current user (no prior context needed). */
lecturerRouter.post('/register', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const requestedAcademyId = String(req.body?.academyId ?? '').trim();
    if (requestedAcademyId) {
      return res.status(403).json({
        ok: false,
        error: 'Подключение к академии возможно только по приглашению владельца',
        code: 'ACADEMY_INVITATION_REQUIRED',
      } satisfies ApiResponse);
    }
    const existing = await prisma.lecturer.findUnique({ where: { userId } });
    if (existing) {
      return res.json({ ok: true, data: existing } satisfies ApiResponse);
    }
    const lecturer = await prisma.lecturer.create({
      data: {
        id: uid(),
        userId,
        level: 'new',
        bio: typeof req.body?.bio === 'string' ? req.body.bio : null,
        academyId: null,
      },
    });
    await getOrCreateWallet('LECTURER', lecturer.id).catch(() => null);
    await syncPersonFromLecturer(lecturer.id, userId, null);
    return res.status(201).json({ ok: true, data: lecturer } satisfies ApiResponse);
  } catch (error) {
    console.error('Lecturer register error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось создать профиль лектора' } satisfies ApiResponse);
  }
});

function requireLecturerContext(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.user?.lecturerId) {
    return res.status(403).json({ ok: false, error: 'Требуется контекст лектора (switch-context)' } satisfies ApiResponse);
  }
  next();
}

lecturerRouter.use(requireLecturerContext);

/**
 * `/register` above creates every lecturer at `level: 'new'` with zero
 * vetting — self-serve is the point. But nothing downstream checked level
 * before letting a brand-new profile sell paid courses or pull money out of
 * its wallet, so "self-serve signup" quietly doubled as "self-serve payout
 * eligibility." The only thing that moves a lecturer off `new` is platform
 * staff calling `POST /academies/lecturers/:id/level` (academy.manage,
 * SUPERADMIN-only after the earlier permission fix) — that promotion is the
 * moderation step; this just makes money-affecting routes actually wait for it.
 */
async function requireVerifiedLecturer(req: AuthRequest, res: Response, next: NextFunction) {
  const lecturer = await prisma.lecturer.findUnique({ where: { id: req.user!.lecturerId! }, select: { level: true } });
  if (!lecturer || lecturer.level === 'new') {
    return res.status(403).json({
      ok: false,
      error: 'Профиль лектора ожидает подтверждения администрацией — платные продукты и выплаты станут доступны после проверки',
    } satisfies ApiResponse);
  }
  next();
}

// ─── Profile ───
lecturerRouter.get('/me', async (req: AuthRequest, res) => {
  const lecturer = await prisma.lecturer.findUnique({
    where: { id: req.user!.lecturerId },
    include: { academy: { select: { id: true, name: true } }, _count: { select: { courses: true } } },
  });
  if (!lecturer) {
    return res.status(404).json({ ok: false, error: 'Лектор не найден' } satisfies ApiResponse);
  }
  return res.json({ ok: true, data: lecturer } satisfies ApiResponse);
});

// Update own bio. Expert level stays platform-controlled (verification pipeline).
lecturerRouter.patch('/me', async (req: AuthRequest, res) => {
  const { bio } = req.body || {};
  const lecturer = await prisma.lecturer.update({
    where: { id: req.user!.lecturerId },
    data: { ...(bio !== undefined && { bio: bio || null }) },
  });
  return res.json({ ok: true, data: lecturer } satisfies ApiResponse);
});

// ─── Own offerings (courses / webinars / textbooks / office) ───
lecturerRouter.get('/courses', async (req: AuthRequest, res) => {
  const format = req.query.format ? normalizeSchoolFormat(req.query.format) : null;
  const courses = await prisma.course.findMany({
    where: {
      lecturerId: req.user!.lecturerId,
      ...(format ? { format } : {}),
    },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { enrollments: true, lessons: true, assessmentAttempts: true, certificates: true } } },
  });
  return res.json({
    ok: true,
    data: courses.map((c) => ({
      ...c,
      formatLabel: formatLabel(normalizeSchoolFormat(c.format)),
    })),
  } satisfies ApiResponse);
});

lecturerRouter.post('/courses', requireVerifiedLecturer, async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    if (!b.title) {
      return res.status(400).json({ ok: false, error: 'title обязателен' } satisfies ApiResponse);
    }
    const format = normalizeSchoolFormat(b.format);
    const lecturer = await prisma.lecturer.findUnique({ where: { id: req.user!.lecturerId } });
    const lecturerUser = await prisma.user.findUnique({
      where: { id: lecturer?.userId || req.user!.id },
      select: { firstName: true, lastName: true },
    });

    const meta: Record<string, unknown> = {};
    if (Array.isArray(b.includes)) meta.includes = b.includes;
    if (b.pages != null) meta.pages = Number(b.pages) || b.pages;
    if (b.venue) meta.venue = String(b.venue);
    if (b.certificate != null) meta.certificate = Boolean(b.certificate);

    const fullName = lecturerUser
      ? [lecturerUser.firstName, lecturerUser.lastName].filter(Boolean).join(' ').trim()
      : '';
    const author =
      (typeof b.author === 'string' && b.author.trim())
      || fullName
      || null;

    const course = await prisma.course.create({
      data: {
        id: uid(),
        title: String(b.title).trim(),
        description: b.description || null,
        category: b.category || null,
        price: b.price !== undefined && b.price !== '' ? Number(b.price) : null,
        duration: b.duration || null,
        imageUrl: typeof b.imageUrl === 'string' && b.imageUrl.trim() ? b.imageUrl.trim() : null,
        format,
        startsAt: b.startsAt ? new Date(b.startsAt) : null,
        seats: b.seats !== undefined && b.seats !== '' ? Number(b.seats) : (format === 'webinar' || format === 'office' ? 50 : null),
        fileUrl: typeof b.fileUrl === 'string' && b.fileUrl.trim() ? b.fileUrl.trim() : null,
        meta: Object.keys(meta).length ? (meta as object) : undefined,
        lecturerId: req.user!.lecturerId,
        academyId: lecturer?.academyId || null,
        author,
      },
    });
    return res.status(201).json({
      ok: true,
      data: { ...course, formatLabel: formatLabel(format) },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('Lecturer create course error:', error);
    return res.status(500).json({ ok: false, error: 'Ошибка при создании продукта' } satisfies ApiResponse);
  }
});

lecturerRouter.patch('/courses/:id', async (req: AuthRequest, res) => {
  const existing = await prisma.course.findFirst({
    where: { id: req.params.id as string, lecturerId: req.user!.lecturerId },
  });
  if (!existing) {
    return res.status(404).json({ ok: false, error: 'Продукт не найден' } satisfies ApiResponse);
  }
  const b = req.body || {};
  if (b.publicationStatus !== undefined && b.publicationStatus !== 'published' && b.publicationStatus !== 'archived') {
    return res.status(400).json({ ok: false, error: 'publicationStatus должен быть published или archived' } satisfies ApiResponse);
  }
  if (b.publicationStatus === 'published') {
    const lecturer = await prisma.lecturer.findUnique({
      where: { id: req.user!.lecturerId },
      select: { level: true },
    });
    if (!lecturer || !['verified', 'expert', 'international_speaker'].includes(lecturer.level)) {
      return res.status(403).json({
        ok: false,
        error: 'Публикация доступна после проверки профиля лектора',
        code: 'LECTURER_VERIFICATION_REQUIRED',
      } satisfies ApiResponse);
    }
  }

  const nextMeta = {
    ...((existing.meta && typeof existing.meta === 'object' ? existing.meta : {}) as Record<string, unknown>),
  };
  if (Array.isArray(b.includes)) nextMeta.includes = b.includes;
  if (b.pages != null) nextMeta.pages = Number(b.pages) || b.pages;
  if (b.venue !== undefined) nextMeta.venue = b.venue || null;
  if (b.certificate != null) nextMeta.certificate = Boolean(b.certificate);

  const course = await prisma.$transaction(async (tx) => {
    const updated = await tx.course.update({
      where: { id: existing.id },
      data: {
        ...(b.title !== undefined && { title: b.title }),
        ...(b.description !== undefined && { description: b.description || null }),
        ...(b.category !== undefined && { category: b.category || null }),
        ...(b.price !== undefined && { price: Number(b.price) }),
        ...(b.duration !== undefined && { duration: b.duration || null }),
        ...(b.imageUrl !== undefined && {
          imageUrl: typeof b.imageUrl === 'string' && b.imageUrl.trim() ? b.imageUrl.trim() : null,
        }),
        ...(b.format !== undefined && { format: normalizeSchoolFormat(b.format) }),
        ...(b.startsAt !== undefined && { startsAt: b.startsAt ? new Date(b.startsAt) : null }),
        ...(b.seats !== undefined && { seats: b.seats === '' || b.seats == null ? null : Number(b.seats) }),
        ...(b.fileUrl !== undefined && {
          fileUrl: typeof b.fileUrl === 'string' && b.fileUrl.trim() ? b.fileUrl.trim() : null,
        }),
        ...(b.publicationStatus !== undefined && { publicationStatus: b.publicationStatus }),
        meta: nextMeta as object,
      },
    });
    if (b.publicationStatus !== undefined && b.publicationStatus !== existing.publicationStatus) {
      await writeAuditLog({
        action: b.publicationStatus === 'archived' ? 'LECTURER_COURSE_ARCHIVED' : 'LECTURER_COURSE_PUBLISHED',
        entity: 'course',
        entityId: existing.id,
        details: { publicationStatus: b.publicationStatus },
        userId: req.user!.id,
      }, tx);
    }
    return updated;
  });
  return res.json({
    ok: true,
    data: { ...course, formatLabel: formatLabel(normalizeSchoolFormat(course.format)) },
  } satisfies ApiResponse);
});

lecturerRouter.delete('/courses/:id', async (req: AuthRequest, res) => {
  try {
    // Course has cascading relations to enrollments, assessment attempts and
    // certificates. Never let a lecturer's catalogue cleanup erase a learner's
    // academic record. Serializable isolation also closes the check/delete race
    // with a concurrent enrollment or assessment insert.
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.course.findFirst({
        where: { id: req.params.id as string, lecturerId: req.user!.lecturerId },
        select: { id: true },
      });
      if (!existing) return { kind: 'not-found' as const };

      const [enrollmentCount, attemptCount, certificateCount] = await Promise.all([
        tx.schoolEnrollment.count({ where: { courseId: existing.id } }),
        tx.schoolAssessmentAttempt.count({ where: { courseId: existing.id } }),
        tx.schoolCertificate.count({ where: { courseId: existing.id } }),
      ]);

      if (enrollmentCount + attemptCount + certificateCount > 0) {
        return { kind: 'has-history' as const };
      }

      await tx.course.delete({ where: { id: existing.id } });
      return { kind: 'deleted' as const, id: existing.id };
    }, { isolationLevel: 'Serializable' });

    if (result.kind === 'not-found') {
      return res.status(404).json({ ok: false, error: 'Курс не найден' } satisfies ApiResponse);
    }
    if (result.kind === 'has-history') {
      return res.status(409).json({
        ok: false,
        error: 'Удаление запрещено: у курса есть история обучения. Зачисления, результаты оценивания и сертификаты должны оставаться доступными учащимся.',
      } satisfies ApiResponse);
    }
    return res.json({ ok: true, data: { id: result.id } } satisfies ApiResponse);
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : null;
    if (code === 'P2034') {
      return res.status(409).json({
        ok: false,
        error: 'Курс одновременно изменяется. Обновите список и повторите действие.',
      } satisfies ApiResponse);
    }
    throw error;
  }
});

// ─── Wallet + payouts ───
lecturerRouter.get('/wallet', async (req: AuthRequest, res) => {
  const wallet = await getOrCreateWallet('LECTURER', req.user!.lecturerId!);
  return res.json({ ok: true, data: serializeBigInt(wallet) } satisfies ApiResponse);
});

lecturerRouter.post('/payouts', requireVerifiedLecturer, async (req: AuthRequest, res) => {
  const { amount, amountMinor } = req.body || {};
  if (amount === undefined && amountMinor === undefined) {
    return res.status(400).json({ ok: false, error: 'amount обязателен' } satisfies ApiResponse);
  }
  let minor: bigint;
  try {
    minor = amountMinor !== undefined ? BigInt(amountMinor) : parseTengeToMinor(amount);
  } catch {
    return res.status(400).json({ ok: false, error: 'Некорректная сумма' } satisfies ApiResponse);
  }
  // Through the service, not inline: the balance check that used to live here
  // compared against the raw wallet balance, so the same funds could be
  // requested any number of times. `requestPayout` checks what is actually
  // available — balance minus everything already requested and unresolved.
  try {
    const payout = await requestPayout({
      ownerType: 'LECTURER',
      ownerId: req.user!.lecturerId!,
      amountMinor: minor,
      idempotencyKey: req.get('Idempotency-Key') || undefined,
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(payout) } satisfies ApiResponse);
  } catch (e: any) {
    if (e instanceof PayoutError) {
      const status = ['INSUFFICIENT_FUNDS', 'IDEMPOTENCY_CONFLICT'].includes(e.code) ? 409 : 400;
      return res.status(status).json({ ok: false, error: e.message, code: e.code } satisfies ApiResponse);
    }
    throw e;
  }
});

// ─── Analytics (own wallet ledger + enrollments) ───
lecturerRouter.get('/analytics', async (req: AuthRequest, res) => {
  const wallet = await getOrCreateWallet('LECTURER', req.user!.lecturerId!);
  const courses = await prisma.course.findMany({
    where: { lecturerId: req.user!.lecturerId },
    select: { id: true },
  });
  const courseIds = courses.map((c) => c.id);
  const [creditAgg, students] = await Promise.all([
    prisma.ledgerEntry.aggregate({
      where: { walletId: wallet.id, direction: 'credit' },
      _sum: { amount: true },
      _count: true,
    }),
    courseIds.length ? prisma.schoolEnrollment.count({ where: { courseId: { in: courseIds } } }) : Promise.resolve(0),
  ]);
  return res.json({
    ok: true,
    data: {
      balanceMinor: wallet.balance.toString(),
      earnedMinor: (creditAgg._sum.amount ?? 0n).toString(),
      salesCount: creditAgg._count,
      courseCount: courseIds.length,
      studentCount: students,
      currency: wallet.currency,
    },
  } satisfies ApiResponse);
});

export default lecturerRouter;
