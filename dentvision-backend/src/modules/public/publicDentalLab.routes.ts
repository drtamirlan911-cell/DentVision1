import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import prisma from '../../lib/prisma.js';
import { uid } from '../../lib/helpers.js';
import { emit } from '../../lib/events.js';
import { safeErrorKind } from '../../lib/safeError.js';
import { sendEmail } from '../../services/email.js';
import { buildDentalLabOrderAcceptedEmail, buildDentalLabQuoteAccessEmail } from './dentalLabPublicEmails.js';
import { isLabManagerRole } from '../lab/labPlatform.authorization.js';
import { createDentalLabQuoteAccessCredential, verifyDentalLabQuoteAccessCredential } from '../lab/dentalLabQuoteAccess.js';
import { isDentalLabInquiryTransitionAllowed } from '../lab/dentalLabPublicIntake.js';
import {
  isPublishedDentalLabSettings,
  normalizeDentalLabPublicPhone,
  parsePublicDentalLabInquiry,
  resolvePublicDentalLabBranch,
} from '../lab/dentalLabPublicIntake.js';

export const publicDentalLabRouter = Router();

const inquiryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Слишком много запросов. Подождите минуту.' },
});

const customerQuoteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Слишком много попыток. Подождите минуту.' },
});

async function findPublishedDentalLab(labId: string) {
  const [lab, organization] = await Promise.all([
    prisma.laboratory.findFirst({
      where: { id: labId, active: true },
      select: { id: true, name: true, city: true, address: true, phone: true, email: true },
    }),
    prisma.organization.findFirst({
      where: { type: 'LABORATORY', originalType: 'Laboratory', originalId: labId, archivedAt: null },
      select: {
        id: true,
        settings: true,
        branches: {
          where: { active: true },
          select: { id: true, name: true, city: true, address: true, isDefault: true, active: true },
          orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        },
      },
    }),
  ]);
  if (!lab || !organization || !isPublishedDentalLabSettings(organization.settings)) return null;
  return { lab, organization };
}

publicDentalLabRouter.get('/dental-labs/discover', async (req, res) => {
  try {
    const organizations = await prisma.organization.findMany({
      where: { type: 'LABORATORY', originalType: 'Laboratory', archivedAt: null },
      select: {
        originalId: true,
        settings: true,
        branches: {
          where: { active: true },
          select: { id: true, name: true, city: true, address: true, isDefault: true, active: true },
          orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        },
      },
      take: 200,
    });
    const visible = organizations.filter((organization) =>
      Boolean(organization.originalId) && isPublishedDentalLabSettings(organization.settings),
    );
    const labIds = visible.map((organization) => organization.originalId as string);
    if (labIds.length === 0) return res.json({ ok: true, data: { labs: [] } });

    const labs = await prisma.laboratory.findMany({
      where: { id: { in: labIds }, active: true },
      select: {
        id: true, name: true, city: true, address: true, phone: true,
        dentalServices: {
          where: { active: true },
          select: { id: true, code: true, name: true, category: true, description: true, material: true, defaultPrice: true, turnaroundDays: true },
          orderBy: [{ category: 'asc' }, { name: 'asc' }],
          take: 100,
        },
      },
      orderBy: [{ rating: 'desc' }, { name: 'asc' }],
      take: 100,
    });
    const organizationByLabId = new Map(visible.map((organization) => [organization.originalId as string, organization]));
    const query = String(req.query.q || '').trim().toLocaleLowerCase();
    const city = String(req.query.city || '').trim().toLocaleLowerCase();
    const result = labs
      .map((lab) => {
        const organization = organizationByLabId.get(lab.id);
        const branches = organization?.branches || [];
        const defaultBranch = branches.find((branch) => branch.isDefault) || (branches.length === 1 ? branches[0] : null);
        return {
          id: lab.id,
          name: lab.name,
          city: lab.city,
          address: lab.address,
          phone: lab.phone,
          branches,
          defaultBranchId: defaultBranch?.id || null,
          services: lab.dentalServices,
        };
      })
      .filter((lab) => !city || String(lab.city || '').toLocaleLowerCase().includes(city))
      .filter((lab) => !query
        || lab.name.toLocaleLowerCase().includes(query)
        || lab.services.some((service) => (service.name + ' ' + service.category).toLocaleLowerCase().includes(query)),
      );
    return res.json({ ok: true, data: { labs: result } });
  } catch (error) {
    console.error('[Public] dental-lab discovery', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить каталог зуботехнических лабораторий' });
  }
});

publicDentalLabRouter.post('/dental-labs/:labId/quote-requests', inquiryLimiter, async (req, res) => {
  try {
    const labId = String(req.params.labId || '').trim();
    if (!labId) return res.status(400).json({ ok: false, error: 'Укажите лабораторию' });
    const parsed = parsePublicDentalLabInquiry(req.body);
    if (!parsed) {
      return res.status(400).json({
        ok: false,
        error: 'Проверьте название практики, контактные данные, описание работы и согласие на обработку данных. Не указывайте данные пациентов.',
      });
    }

    const published = await findPublishedDentalLab(labId);
    if (!published) return res.status(404).json({ ok: false, error: 'Зуботехническая лаборатория не найдена или не принимает публичные обращения' });

    const branchResolution = resolvePublicDentalLabBranch(published.organization.branches, parsed.branchId);
    if (branchResolution.ok === false) {
      return res.status(409).json({
        ok: false,
        error: branchResolution.reason === 'branch_required'
          ? 'Выберите филиал лаборатории для обращения'
          : 'Выбранный филиал больше недоступен',
        code: branchResolution.reason === 'branch_required' ? 'BRANCH_REQUIRED' : 'BRANCH_UNAVAILABLE',
      });
    }

    let service: { id: string; name: string } | null = null;
    if (parsed.serviceId) {
      service = await prisma.dentalLabService.findFirst({
        where: { id: parsed.serviceId, labId, active: true },
        select: { id: true, name: true },
      });
      if (!service) return res.status(404).json({ ok: false, error: 'Услуга больше не опубликована в каталоге лаборатории' });
    }

    const quoteCredential = createDentalLabQuoteAccessCredential();
    const inquiry = await prisma.$transaction(async (tx) => {
      const customer = await tx.dentalLabBusinessCustomer.upsert({
        where: { labId_normalizedPhone: { labId, normalizedPhone: parsed.contactPhone } },
        create: {
          id: uid(),
          labId,
          practiceName: parsed.practiceName,
          contactName: parsed.contactName,
          contactPhone: parsed.contactPhone,
          normalizedPhone: parsed.contactPhone,
          contactEmail: parsed.contactEmail,
        },
        update: {
          practiceName: parsed.practiceName,
          contactName: parsed.contactName,
          contactPhone: parsed.contactPhone,
          contactEmail: parsed.contactEmail,
          lastRequestAt: new Date(),
          totalInquiries: { increment: 1 },
        },
        select: { id: true },
      });
      return tx.dentalLabInquiry.create({
        data: {
          id: uid(),
          labId,
          customerId: customer.id,
          quoteAccessTokenHash: quoteCredential.accessTokenHash,
          branchId: branchResolution.branchId,
          serviceId: service?.id || null,
          serviceNameSnapshot: service?.name || null,
          source: 'DIRECT_B2B',
          practiceName: parsed.practiceName,
          contactName: parsed.contactName,
          contactPhone: parsed.contactPhone,
          contactEmail: parsed.contactEmail,
          doctorName: parsed.doctorName,
          requestedMaterial: parsed.requestedMaterial,
          quantity: parsed.quantity,
          requestedDueDate: parsed.requestedDueDate ? new Date(parsed.requestedDueDate + 'T00:00:00.000Z') : null,
          specification: parsed.specification,
          privacyNoticeAcceptedAt: new Date(),
          privacyNoticeVersion: 'dental-lab-b2b-v1',
        },
        select: { id: true, status: true },
      });
    });

    await emit('dentalLab.inquiry.created', {
      inquiryId: inquiry.id,
      labId,
      branchId: branchResolution.branchId || undefined,
      source: 'DIRECT_B2B',
      userId: 'system',
    });

    // Notification contains no practice contact details or work specification.
    try {
      const members = await prisma.laboratoryMember.findMany({
        where: { labId },
        select: { userId: true, role: true },
      });
      const recipients = [...new Set(members.filter((member) => isLabManagerRole(member.role)).map((member) => member.userId))];
      if (recipients.length) {
        await prisma.notification.createMany({
          data: recipients.map((userId) => ({
            id: uid(),
            userId,
            type: 'system',
            title: 'Новый прямой B2B-запрос',
            message: 'Поступил новый запрос на расчёт от внешней стоматологической практики.',
            link: '/diagnostics/lab?workspace=dental-lab&tab=inquiries',
          })),
        });
      }
    } catch (notificationError) {
      console.warn('[Public] dental-lab notification failed', safeErrorKind(notificationError));
    }

    let accessEmailSent = false;
    if (parsed.contactEmail) {
      try {
        const message = buildDentalLabQuoteAccessEmail({
          labName: published.lab.name,
          practiceName: parsed.practiceName,
          inquiryId: inquiry.id,
          accessToken: quoteCredential.accessToken,
        });
        await sendEmail({ to: parsed.contactEmail, ...message });
        accessEmailSent = true;
      } catch (emailError) {
        // The browser still receives the one-time credential as a manual fallback.
        console.warn('[Public] dental-lab access email failed', safeErrorKind(emailError));
      }
    }

    return res.status(201).json({
      ok: true,
      data: {
        id: inquiry.id,
        labName: published.lab.name,
        status: inquiry.status,
        quoteAccessToken: quoteCredential.accessToken,
        accessEmailSent,
      },
    });
  } catch (error) {
    console.error('[Public] dental-lab inquiry creation', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось отправить запрос лаборатории' });
  }
});


/**
 * A practice checks its direct B2B quote with the request ID, original phone,
 * and one-time secret. No contact data or secret is accepted in URL parameters.
 */
publicDentalLabRouter.post('/dental-labs/inquiries/:id/status', customerQuoteLimiter, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const phone = normalizeDentalLabPublicPhone(req.body?.phone);
    const accessToken = req.body?.accessToken;
    if (!id || !phone || typeof accessToken !== 'string') {
      return res.status(404).json({ ok: false, error: 'Обращение не найдено' });
    }

    const inquiry = await prisma.dentalLabInquiry.findFirst({
      where: { id, contactPhone: phone, source: 'DIRECT_B2B' },
      include: {
        lab: { select: { name: true } },
        directOrder: { select: { id: true, status: true, paymentStatus: true, acceptedAmountMinor: true, acceptedAt: true, targetCompletionAt: true } },
      },
    });
    if (!inquiry || !verifyDentalLabQuoteAccessCredential(accessToken, inquiry.quoteAccessTokenHash)) {
      return res.status(404).json({ ok: false, error: 'Обращение не найдено' });
    }
    res.setHeader('Cache-Control', 'no-store, private');
    const quoteVisible = ['quoted', 'accepted'].includes(inquiry.status);
    return res.json({
      ok: true,
      data: {
        id: inquiry.id,
        labName: inquiry.lab.name,
        status: inquiry.status,
        createdAt: inquiry.createdAt,
        quote: quoteVisible ? {
          amountMinor: inquiry.quotedAmountMinor?.toString() || null,
          turnaroundDays: inquiry.quotedTurnaroundDays,
          note: inquiry.quoteNote,
        } : null,
        directOrder: inquiry.directOrder ? {
          id: inquiry.directOrder.id,
          status: inquiry.directOrder.status,
          paymentStatus: inquiry.directOrder.paymentStatus,
          acceptedAmountMinor: inquiry.directOrder.acceptedAmountMinor.toString(),
          acceptedAt: inquiry.directOrder.acceptedAt,
          targetCompletionAt: inquiry.directOrder.targetCompletionAt,
        } : null,
      },
    });
  } catch (error) {
    console.error('[Public] dental-lab quote status lookup', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить статус обращения' });
  }
});

/** Accept a fixed quote and create one standalone production order exactly once. */
publicDentalLabRouter.post('/dental-labs/inquiries/:id/accept', customerQuoteLimiter, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const phone = normalizeDentalLabPublicPhone(req.body?.phone);
    const accessToken = req.body?.accessToken;
    if (!id || !phone || typeof accessToken !== 'string') {
      return res.status(404).json({ ok: false, error: 'Предложение не найдено' });
    }

    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT "id" FROM "dental_lab_inquiries" WHERE "id"=$1 AND "contactPhone"=$2 AND "source"=\'DIRECT_B2B\' FOR UPDATE',
        id,
        phone,
      );
      const inquiry = await tx.dentalLabInquiry.findFirst({
        where: { id, contactPhone: phone, source: 'DIRECT_B2B' },
        include: { customer: true },
      });
      if (!inquiry || !verifyDentalLabQuoteAccessCredential(accessToken, inquiry.quoteAccessTokenHash)) {
        return { kind: 'not_found' as const };
      }

      const existing = await tx.dentalLabDirectOrder.findUnique({ where: { inquiryId: inquiry.id } });
      if (existing) return { kind: 'existing' as const, order: existing };

      if (!isDentalLabInquiryTransitionAllowed(inquiry.status, 'accepted')
        || inquiry.status !== 'quoted'
        || !inquiry.customerId
        || !inquiry.quotedAmountMinor
        || inquiry.quotedAmountMinor <= 0n
        || !inquiry.quotedTurnaroundDays
        || inquiry.quotedTurnaroundDays < 1
        || inquiry.quotedTurnaroundDays > 365) {
        return { kind: 'not_acceptable' as const };
      }

      const acceptedAt = new Date();
      const targetCompletionAt = new Date(acceptedAt.getTime() + inquiry.quotedTurnaroundDays * 24 * 60 * 60 * 1000);
      const order = await tx.dentalLabDirectOrder.create({
        data: {
          id: uid(),
          labId: inquiry.labId,
          customerId: inquiry.customerId,
          inquiryId: inquiry.id,
          branchId: inquiry.branchId,
          serviceId: inquiry.serviceId,
          source: 'DIRECT_B2B',
          practiceNameSnapshot: inquiry.practiceName,
          contactNameSnapshot: inquiry.contactName,
          contactPhoneSnapshot: inquiry.contactPhone,
          contactEmailSnapshot: inquiry.contactEmail,
          doctorNameSnapshot: inquiry.doctorName,
          serviceNameSnapshot: inquiry.serviceNameSnapshot,
          requestedMaterial: inquiry.requestedMaterial,
          quantity: inquiry.quantity,
          requestedDueDate: inquiry.requestedDueDate,
          specification: inquiry.specification,
          acceptedAmountMinor: inquiry.quotedAmountMinor,
          quotedTurnaroundDays: inquiry.quotedTurnaroundDays,
          quoteNoteSnapshot: inquiry.quoteNote,
          status: 'accepted',
          paymentStatus: 'unpaid',
          acceptedAt,
          targetCompletionAt,
        },
      });
      await tx.dentalLabDirectOrderEvent.create({
        data: {
          id: uid(),
          directOrderId: order.id,
          fromStatus: null,
          toStatus: 'accepted',
          actorType: 'CUSTOMER',
          actorUserId: null,
          note: 'External practice accepted the published B2B quote.',
        },
      });
      await tx.dentalLabInquiry.update({
        where: { id: inquiry.id },
        data: { status: 'accepted', quoteAcceptedAt: acceptedAt },
      });
      await tx.dentalLabBusinessCustomer.update({
        where: { id: inquiry.customerId },
        data: { totalOrders: { increment: 1 }, lastRequestAt: acceptedAt },
      });
      return { kind: 'created' as const, order };
    });

    if (outcome.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Предложение не найдено' });
    if (outcome.kind === 'not_acceptable') return res.status(409).json({ ok: false, error: 'Смета ещё не согласована или уже недоступна', code: 'QUOTE_NOT_ACCEPTABLE' });

    if (outcome.kind === 'created') {
      const customerEmail = outcome.order.contactEmailSnapshot;
      if (customerEmail) {
        try {
          const orderLab = await prisma.laboratory.findUnique({
            where: { id: outcome.order.labId },
            select: { name: true },
          });
          const message = buildDentalLabOrderAcceptedEmail({
            labName: orderLab?.name || 'Зуботехническая лаборатория',
            practiceName: outcome.order.practiceNameSnapshot,
            orderId: outcome.order.id,
            acceptedAmountMinor: outcome.order.acceptedAmountMinor,
            targetCompletionAt: outcome.order.targetCompletionAt,
          });
          await sendEmail({ to: customerEmail, ...message });
        } catch (emailError) {
          console.warn('[Public] dental-lab order confirmation email failed', safeErrorKind(emailError));
        }
      }
      await emit('dentalLab.direct_order.accepted', {
        directOrderId: outcome.order.id,
        inquiryId: id,
        labId: outcome.order.labId,
        branchId: outcome.order.branchId || undefined,
        source: 'DIRECT_B2B',
        userId: 'system',
      });
      try {
        const members = await prisma.laboratoryMember.findMany({
          where: { labId: outcome.order.labId },
          select: { userId: true, role: true },
        });
        const recipients = [...new Set(members.filter((member) => isLabManagerRole(member.role)).map((member) => member.userId))];
        if (recipients.length) {
          await prisma.notification.createMany({
            data: recipients.map((userId) => ({
              id: uid(),
              userId,
              type: 'system',
              title: 'Новый самостоятельный B2B-заказ',
              message: 'Внешняя стоматологическая практика приняла вашу смету. Заказ появился в производственной очереди.',
              link: '/diagnostics/lab?workspace=dental-lab&tab=direct_orders',
            })),
          });
        }
      } catch (notificationError) {
        console.warn('[Public] dental-lab direct order notification failed', safeErrorKind(notificationError));
      }
    }

    const order = outcome.order;
    res.setHeader('Cache-Control', 'no-store, private');
    return res.status(outcome.kind === 'created' ? 201 : 200).json({
      ok: true,
      data: {
        id: order.id,
        status: order.status,
        paymentStatus: order.paymentStatus,
        acceptedAmountMinor: order.acceptedAmountMinor.toString(),
        targetCompletionAt: order.targetCompletionAt,
      },
    });
  } catch (error) {
    console.error('[Public] dental-lab quote acceptance', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось принять предложение лаборатории' });
  }
});
