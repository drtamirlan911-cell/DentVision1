import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { authenticate } from '../../middleware/auth.js';
import prisma from '../../lib/prisma.js';
import { writeAuditLog } from './legal.audit.js';
import { createDraftDocumentsForPartner, normalizePartnerLegalDetails } from './legal.service.js';
import { normalizeKazakhstanLegalIdentifiers } from './kazakhstanLegalIdentifiers.js';
import { ensureLegalTrustPackage, getLegalPartnerForContext } from './legal.trust.service.js';
import { resolveAnyClinicMembership } from '../../lib/orgContext.js';
import { hasOrganizationLegalOwnerAuthority } from '../../lib/organizationLegalAccess.js';

const router = Router();

router.use(authenticate);

async function resolveLegalOrganizationId(req: any): Promise<string | null> {
  const requested = req.user?.organizationId as string | undefined;
  if (requested) {
    const organization = await prisma.organization.findUnique({ where: { id: requested }, select: { id: true } });
    if (organization) return organization.id;
  }

  const clinicId = req.user?.clinicId as string | undefined || (await resolveAnyClinicMembership(req.user.id))?.clinicId;
  if (!clinicId) return null;

  const organization = await prisma.organization.findFirst({
    where: { originalType: 'Clinic', originalId: clinicId },
    select: { id: true },
  });
  return organization?.id || null;
}

function legalPartnerTypeForOrganization(organization: { type: string; settings?: unknown }): string | null {
  const settings = organization.settings && typeof organization.settings === 'object' && !Array.isArray(organization.settings)
    ? organization.settings as Record<string, unknown> : {};
  switch (String(organization.type || '').toUpperCase()) {
    case 'CLINIC': return 'CLINIC';
    case 'CORPORATE': return 'CORPORATE';
    case 'DIAGNOSTIC_CENTER': return 'DIAGNOSTIC_CENTER';
    case 'LABORATORY': return String(settings.laboratoryType || '').toUpperCase() === 'DENTAL_LAB' ? 'DENTAL_LAB' : 'LABORATORY';
    case 'SUPPLIER_COMPANY':
    case 'SUPPLIER': return 'SUPPLIER';
    case 'ACADEMY': return 'EDUCATION_CENTER';
    // These organization types do not yet have an approved document template.
    // Preserve their true domain type; never silently generate a clinic agreement.
    case 'EMPLOYER': return 'EMPLOYER';
    case 'PARTNER': return 'PARTNER';
    default: return null;
  }
}

async function requireLegalOwner(req: any, res: any): Promise<boolean> {
  const organizationId = String(req.legalOrganizationId || '').trim();
  if (!organizationId) {
    res.status(403).json({ ok: false, error: 'Выберите организацию для юридического действия', code: 'ORGANIZATION_CONTEXT_REQUIRED' });
    return false;
  }
  const organization = await prisma.organization.findFirst({
    where: { id: organizationId, archivedAt: null },
    select: { id: true, type: true },
  });
  if (!organization || !(await hasOrganizationLegalOwnerAuthority(req.user.id, organization.id, organization.type))) {
    res.status(403).json({ ok: false, error: 'Юридические действия доступны только уполномоченному владельцу организации', code: 'ORGANIZATION_LEGAL_OWNER_REQUIRED' });
    return false;
  }
  return true;
}

async function resolveRequestPartner(req: any) {
  const organizationId = await resolveLegalOrganizationId(req);
  // Never fall back from an active organization to an unrelated legacy partner
  // record. Legacy unscoped records remain readable only when no organization
  // context can be resolved; write actions still require an authorized owner.
  const partner = await getLegalPartnerForContext(req.user.id, organizationId);
  return { partner, organizationId };
}

router.post('/onboard', async (req: any, res, next) => {
  try {
    const { organizationId } = await resolveRequestPartner(req);
    if (!organizationId) {
      return res.status(400).json({ ok: false, error: 'Выберите рабочую организацию перед оформлением юридического пакета.' });
    }

    const organization = await prisma.organization.findFirst({ where: { id: organizationId, archivedAt: null } });
    if (!organization) return res.status(400).json({ ok: false, error: 'Организация не найдена' });
    if (!(await hasOrganizationLegalOwnerAuthority(req.user.id, organization.id, organization.type))) {
      return res.status(403).json({ ok: false, error: 'Юридический пакет может просматривать и создавать только уполномоченный владелец организации', code: 'ORGANIZATION_LEGAL_OWNER_REQUIRED' });
    }

    const legalPartnerType = legalPartnerTypeForOrganization(organization);
    if (!legalPartnerType) {
      return res.status(422).json({ ok: false, error: 'Для этого типа организации пока не настроен юридический профиль', code: 'LEGAL_ORGANIZATION_TYPE_UNSUPPORTED' });
    }
    const legalName = String(req.body?.legalName || '').trim();
    const director = String(req.body?.director || '').trim();
    const address = String(req.body?.address || '').trim();
    if (!legalName || !director || !address) {
      return res.status(400).json({
        ok: false,
        error: 'Укажите юридическое наименование, фактического руководителя/подписанта и юридический адрес.',
        code: 'LEGAL_REQUIRED_FIELDS_MISSING',
      });
    }
    const identifiers = normalizeKazakhstanLegalIdentifiers({
      bin: req.body?.bin,
      iban: req.body?.iban,
      email: req.body?.email || organization.email || req.user.email,
    });
    if (identifiers.ok === false) {
      return res.status(400).json({ ok: false, error: identifiers.error, code: identifiers.code });
    }

    const legalPackage = await ensureLegalTrustPackage({
      userId: req.user.id,
      organizationId,
      type: legalPartnerType,
      legalName,
      bin: identifiers.bin,
      director,
      address,
      iban: identifiers.iban,
      phone: req.body?.phone || organization.phone || '',
      email: identifiers.email,
      legalDetails: normalizePartnerLegalDetails(req.body?.legalDetails),
    });
    if (legalPackage.unsupportedType) {
      return res.status(422).json({
        ok: false,
        error: 'Для этого типа юридического профиля не настроен перечень обязательных документов.',
        code: 'LEGAL_DOCUMENT_TYPES_UNSUPPORTED',
      });
    }
    if (legalPackage.missingTypes.length) {
      return res.status(409).json({
        ok: false,
        error: 'Юридический профиль не создан: не опубликованы все обязательные шаблоны.',
        code: 'LEGAL_TEMPLATES_MISSING',
        missingTypes: legalPackage.missingTypes,
      });
    }
    if (!legalPackage.partner) {
      return res.status(409).json({
        ok: false,
        error: 'Не удалось сформировать полный юридический пакет организации.',
        code: 'LEGAL_PACKAGE_INCOMPLETE',
      });
    }
    return res.json({ ok: true, data: legalPackage });
  } catch (err) { next(err); }
});
router.use(async (req: any, res, next) => {
  try {
    const { partner, organizationId } = await resolveRequestPartner(req);
    if (!partner) {
      return res.status(403).json({ ok: false, error: 'Доступ только для партнёров платформы' });
    }
    req.partner = partner;
    req.legalOrganizationId = organizationId;
    next();
  } catch (err) { next(err); }
});

router.get('/documents', async (req: any, res, next) => {
  try {
    if (!(await requireLegalOwner(req, res))) return;
    // GET must be read-only: never re-render, mutate a legal document or create
    // a version as a side effect of opening the documents list. Explicit
    // regeneration remains a separate owner-only POST action.
    const docs = await prisma.legalDocument.findMany({
      where: { partnerId: req.partner.id },
      include: { template: true, versions: { orderBy: { version: 'desc' }, take: 1 } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ ok: true, data: docs });
  } catch (err) { next(err); }
});

router.post('/documents/regenerate', async (req: any, res, next) => {
  try {
    if (!(await requireLegalOwner(req, res))) return;
    const partner = await prisma.legalPartner.findUnique({ where: { id: req.partner.id } });
    if (!partner) return res.status(404).json({ ok: false, error: 'Partner not found' });

    const result = await createDraftDocumentsForPartner(partner, req.user.id);
    if (result.unsupportedType) {
      return res.status(422).json({
        ok: false,
        error: 'Для этого типа юридического профиля не настроен перечень обязательных документов.',
        code: 'LEGAL_DOCUMENT_TYPES_UNSUPPORTED',
      });
    }
    if (result.missingTypes.length) {
      return res.status(409).json({
        ok: false,
        error: 'Не все утверждённые шаблоны опубликованы. Старые версии договоров не изменены.',
        code: 'LEGAL_TEMPLATES_MISSING',
        missingTypes: result.missingTypes,
      });
    }

    // Each returned row is a new DRAFT document with its own immutable v1
    // snapshot. Existing published/signed documents and their history stay intact.
    return res.status(201).json({
      ok: true,
      data: {
        documents: result.documents,
        createdCount: result.documents.length,
        preservedExistingVersions: true,
      },
    });
  } catch (err) { next(err); }
});

router.get('/documents/:id', async (req: any, res, next) => {
  try {
    if (!(await requireLegalOwner(req, res))) return;
    const doc = await prisma.legalDocument.findFirst({
      where: { id: req.params.id, partnerId: req.partner.id },
      include: { template: true, versions: { orderBy: { version: 'desc' } }, auditLogs: { orderBy: { createdAt: 'desc' }, take: 10 } },
    });
    if (!doc) return res.status(404).json({ ok: false, error: 'Document not found' });
    res.json({ ok: true, data: doc });
  } catch (err) { next(err); }
});

router.post('/documents/:id/sign', async (req: any, res, next) => {
  try {
    if (!(await requireLegalOwner(req, res))) return;
    const doc = await prisma.legalDocument.findFirst({
      where: { id: req.params.id, partnerId: req.partner.id },
    });
    if (!doc) return res.status(404).json({ ok: false, error: 'Document not found' });
    if (doc.status !== 'DRAFT' && doc.status !== 'REVIEW') {
      return res.status(400).json({ ok: false, error: 'Document already signed or cancelled' });
    }
    if (req.body?.acknowledged !== true) {
      return res.status(400).json({ ok: false, error: 'Требуется явное подтверждение ознакомления с документом.' });
    }
    const partner = await prisma.legalPartner.findUnique({ where: { id: req.partner.id } });
    const required = ['legalName', 'bin', 'director', 'address', 'iban'] as const;
    const missing = required.filter(k => !(partner as any)?.[k]);
    if (missing.length) {
      const labels: Record<string, string> = { legalName: 'Наименование юрлица', bin: 'БИН/ИИН', director: 'ФИО руководителя', address: 'Юридический адрес', iban: 'IBAN счёт' };
      return res.status(400).json({ ok: false, error: `Заполните реквизиты: ${missing.map(k => labels[k] || k).join(', ')}` });
    }

    // This endpoint records an explicit in-platform acknowledgement only.
    // It must never write ecpStatus='signed', publish a legal document, or
    // satisfy an EDS-based verification requirement. Real EDS will be handled
    // by a verified NCALayer / eGov integration and its server callback.
    const acknowledgedAt = new Date();
    const nonce = randomBytes(24).toString('hex');
    const evidencePayload = [
      'DentVision-Acknowledgement-Only-v1',
      doc.id,
      String(doc.version),
      req.partner.id,
      req.legalOrganizationId || '',
      req.user?.id || '',
      req.user?.email || '',
      acknowledgedAt.toISOString(),
      req.ip || '',
      req.headers['user-agent'] || '',
      nonce,
      doc.content,
    ].join('|');
    const evidenceHash = createHash('sha256').update(evidencePayload, 'utf8').digest('hex');

    await writeAuditLog({
      documentId: doc.id,
      action: 'OWNER_ACKNOWLEDGEMENT_EDS_PENDING',
      fromStatus: doc.status,
      toStatus: doc.status,
      fromVersion: doc.version,
      toVersion: doc.version,
      diff: {
        acknowledged: true,
        signatureMethod: 'DENTVISION_ACKNOWLEDGEMENT_ONLY',
        assuranceLevel: 'L1',
        evidenceHash,
        acknowledgedAt: acknowledgedAt.toISOString(),
        organizationId: req.legalOrganizationId || null,
        signerUserId: req.user?.id || null,
        signerEmail: req.user?.email || null,
        ip: req.ip || null,
        userAgent: req.headers['user-agent'] || null,
        nonce,
        edsStatus: 'PENDING_INTEGRATION',
      },
      performedBy: req.user?.id,
    });
    res.status(202).json({
      ok: true,
      data: {
        acknowledged: true,
        documentId: doc.id,
        documentStatus: doc.status,
        signature: {
          method: 'DENTVISION_ACKNOWLEDGEMENT_ONLY',
          assuranceLevel: 'L1',
          evidenceHash,
          acknowledgedAt,
          edsStatus: 'PENDING_INTEGRATION',
          legalNote: 'Зафиксировано только ознакомление внутри DentVision. Документ не подписан ЭЦП НУЦ РК и не считается исполненным для юридической верификации организации.',
        },
      },
    });
  } catch (err) { next(err); }
});

router.get('/partner', async (req: any, res, next) => {
  try {
    if (!(await requireLegalOwner(req, res))) return;
    const partner = await prisma.legalPartner.findUnique({
      where: { id: req.partner.id },
      select: { id: true, legalName: true, bin: true, director: true, address: true, iban: true, phone: true, email: true, type: true, plan: true },
    });
    res.json({ ok: true, data: partner });
  } catch (err) { next(err); }
});

router.put('/partner', async (req: any, res, next) => {
  try {
    if (!(await requireLegalOwner(req, res))) return;
    const current = await prisma.legalPartner.findUnique({ where: { id: req.partner.id } });
    if (!current) return res.status(404).json({ ok: false, error: 'Legal partner profile not found' });

    const body = req.body || {};
    const legalName = String(body.legalName ?? current.legalName ?? '').trim();
    const director = String(body.director ?? current.director ?? '').trim();
    const address = String(body.address ?? current.address ?? '').trim();
    const phone = String(body.phone ?? current.phone ?? '').trim();
    const identifiers = normalizeKazakhstanLegalIdentifiers({
      bin: body.bin ?? current.bin ?? '',
      iban: body.iban ?? current.iban ?? '',
      email: body.email ?? current.email ?? '',
    });
    if (!legalName || !director || !address) {
      return res.status(400).json({
        ok: false,
        error: 'Заполните юридическое наименование, руководителя и юридический адрес.',
        code: 'LEGAL_REQUIRED_FIELDS_MISSING',
      });
    }
    if (identifiers.ok === false) {
      return res.status(400).json({ ok: false, error: identifiers.error, code: identifiers.code });
    }

    const updates = {
      legalName,
      bin: identifiers.bin,
      director,
      address,
      iban: identifiers.iban,
      phone: phone || null,
      email: identifiers.email || null,
      ...(body.legalDetails && typeof body.legalDetails === 'object' && !Array.isArray(body.legalDetails)
        ? { legalDetails: { ...normalizePartnerLegalDetails(current.legalDetails), ...normalizePartnerLegalDetails(body.legalDetails) } }
        : {}),
    };
    const changedFields = Object.keys(updates).filter((key) => key === 'legalDetails'
      ? JSON.stringify((current as any)[key] ?? {}) !== JSON.stringify((updates as any)[key] ?? {})
      : String((current as any)[key] ?? '') !== String((updates as any)[key] ?? ''),
    );

    if (changedFields.length === 0) {
      return res.json({
        ok: true,
        data: { partner: current, documents: [], unchanged: true },
      });
    }

    const partner = await prisma.$transaction(async (tx) => {
      const updated = await tx.legalPartner.update({
        where: { id: current.id },
        data: updates,
      });

      // Keep the organization's legal identity in step with the scoped legal
      // partner profile. Display name remains an operational field.
      if (req.legalOrganizationId) {
        await tx.organization.updateMany({
          where: { id: req.legalOrganizationId, archivedAt: null },
          data: {
            taxId: updated.bin,
            address: updated.address,
            phone: updated.phone,
            email: updated.email,
          },
        });
      }
      return updated;
    });

    const draftResult = await createDraftDocumentsForPartner(partner, req.user.id);
    if (draftResult.unsupportedType) {
      return res.status(200).json({
        ok: true,
        data: {
          partner,
          documents: [],
          missingTypes: [],
          code: 'LEGAL_DOCUMENT_TYPES_UNSUPPORTED',
          warning: 'Реквизиты сохранены, но для этого типа партнёра пока нет утверждённой матрицы шаблонов.',
        },
      });
    }
    if (draftResult.missingTypes.length) {
      return res.status(200).json({
        ok: true,
        data: {
          partner,
          documents: [],
          missingTypes: draftResult.missingTypes,
          code: 'LEGAL_TEMPLATES_MISSING',
          warning: 'Реквизиты сохранены. Новые черновики не созданы, поскольку отсутствуют опубликованные утверждённые шаблоны.',
        },
      });
    }

    return res.status(200).json({
      ok: true,
      data: {
        partner,
        documents: draftResult.documents,
        changedFields,
        preservedExistingVersions: true,
        reapprovalRequired: draftResult.documents.length > 0,
      },
    });
  } catch (err) { next(err); }
});

router.get('/invoices', async (req: any, res, next) => {
  try {
    if (!(await requireLegalOwner(req, res))) return;
    const invoices = await prisma.legalInvoice.findMany({
      where: { partnerId: req.partner.id },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ ok: true, data: invoices });
  } catch (err) { next(err); }
});

router.get('/documents/:id/export', async (req: any, res, next) => {
  try {
    if (!(await requireLegalOwner(req, res))) return;
    const doc = await prisma.legalDocument.findFirst({
      where: { id: req.params.id, partnerId: req.partner.id },
    });
    if (!doc) return res.status(404).json({ ok: false, error: 'Document not found' });
    const format = (req.query.format as string) || 'html';
    if (format === 'html') { res.setHeader('Content-Type', 'text/html'); res.send(doc.content); }
    else if (format === 'json') res.json({ ok: true, data: { templateId: doc.templateId, variables: doc.variables, version: doc.version, exportedAt: new Date().toISOString(), content: doc.content } });
    else res.status(400).json({ ok: false, error: 'Unsupported format' });
  } catch (err) { next(err); }
});

router.get('/history', async (req: any, res, next) => {
  try {
    if (!(await requireLegalOwner(req, res))) return;
    const logs = await prisma.legalAuditLog.findMany({
      where: { document: { partnerId: req.partner.id } },
      include: { document: { select: { documentNumber: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ ok: true, data: logs });
  } catch (err) { next(err); }
});

export { router as legalPartnerRouter };
