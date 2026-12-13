import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import prisma from '../../lib/prisma.js';
import { uid } from '../../lib/helpers.js';
import { emit } from '../../lib/events.js';
import { safeErrorKind } from '../../lib/safeError.js';
import { isLabManagerRole } from '../lab/labPlatform.authorization.js';
import {
  isPublishedDentalLabSettings,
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

    const inquiry = await prisma.dentalLabInquiry.create({
      data: {
        id: uid(),
        labId,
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

    return res.status(201).json({
      ok: true,
      data: { id: inquiry.id, labName: published.lab.name, status: inquiry.status },
    });
  } catch (error) {
    console.error('[Public] dental-lab inquiry creation', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось отправить запрос лаборатории' });
  }
});
