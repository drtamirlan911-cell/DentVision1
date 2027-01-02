import { Router } from 'express';
import type { AuthRequest } from '../../types/index.js';
import { createHash } from 'node:crypto';
import { authenticate } from '../../middleware/auth.js';
import { requireSuperadmin } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import prisma from '../../lib/prisma.js';
import { getDashboardStats, createDocumentFromTemplate, changeDocumentStatus, onboardPartner } from './legal.service.js';
import { writeAuditLog } from './legal.audit.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { exportDocument } from './legal.export.js';
import { explainDocument, diffVersions, checkConflicts } from './legal.ai.js';
import { getPlatformSettings, updatePlatformSettings } from './legal.platform-settings.js';
import { CONSENT_LEGAL_TEMPLATE_TYPES, inspectLegalConsentDocument, inspectLegalTemplateApproval } from '../compliance/consentDocuments.service.js';
import {
  createBlockSchema, updateBlockSchema, createTemplateSchema, updateTemplateSchema,
  createPartnerSchema, createDocumentSchema, updateDocumentStatusSchema,
  createDocumentVersionSchema, createInvoiceSchema, updateInvoiceStatusSchema,
  aiExplainSchema, aiDiffSchema, aiCheckSchema,
} from './legal.schemas.js';

const router = Router();

router.use(authenticate);
router.use(requireSuperadmin);

function uid(req: any): string { return req.user?.id || 'unknown'; }
function qs(req: any, key: string): string | undefined { return req.query[key] as string | undefined; }

function hashLegalContent(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

router.get('/dashboard', async (_req, res, next) => {
  try { res.json({ ok: true, data: await getDashboardStats() }); }
  catch (err) { next(err); }
});

router.get('/templates', async (_req, res, next) => {
  try {
    const templates = await prisma.legalTemplate.findMany({
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
      orderBy: { updatedAt: 'desc' },
    });
    res.json({ ok: true, data: templates });
  } catch (err) { next(err); }
});

router.post('/templates', validate(createTemplateSchema), async (req, res, next) => {
  try {
    const { type, name, description, blocks, variables } = req.body;
    const template = await prisma.$transaction(async (tx) => {
      const created = await tx.legalTemplate.create({
        data: { type, name, description, blocks, variables, createdBy: uid(req) },
      });
      await tx.legalTemplateVersion.create({
        data: { templateId: created.id, version: 1, content: '', createdBy: uid(req) },
      });
      await auditFromReq(req as unknown as AuthRequest, {
        action: 'legal.template_created',
        entity: 'legal_template',
        entityId: created.id,
        details: { type, name, version: 1, status: 'DRAFT', contentSha256: hashLegalContent('') },
      }, tx);
      return created;
    });
    return res.status(201).json({ ok: true, data: template });
  } catch (err) { next(err); }
});

router.get('/templates/:id', async (req, res, next) => {
  try {
    const template = await prisma.legalTemplate.findUnique({
      where: { id: req.params.id as string },
      include: { versions: { orderBy: { version: 'desc' } } },
    });
    if (!template) return res.status(404).json({ ok: false, error: 'Template not found' });
    return res.json({ ok: true, data: template });
  } catch (err) { next(err); }
});

router.put('/templates/:id', validate(updateTemplateSchema), async (req, res, next) => {
  try {
    const templateId = String(req.params.id);
    const { name, description, blocks, variables } = req.body;
    const updateData: any = {};
    if (name !== undefined) updateData.name = name;
    if (description !== undefined) updateData.description = description;
    if (blocks !== undefined) updateData.blocks = blocks;
    if (variables !== undefined) updateData.variables = variables;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "legal_templates" WHERE "id" = ${templateId} FOR UPDATE`;
      const existing = await tx.legalTemplate.findUnique({ where: { id: templateId } });
      if (!existing) return null;
      const latestVersion = await tx.legalTemplateVersion.findFirst({
        where: { templateId },
        orderBy: { version: 'desc' },
        select: { content: true },
      });
      const newVersion = existing.currentVersion + 1;
      const template = await tx.legalTemplate.update({
        where: { id: templateId },
        data: { ...updateData, currentVersion: newVersion },
      });
      await tx.legalTemplateVersion.create({
        data: {
          templateId: template.id,
          version: newVersion,
          content: latestVersion?.content || '',
          status: 'DRAFT',
          changelog: `Metadata updated; draft copied from previous content at v${newVersion}`,
          createdBy: uid(req),
        },
      });
      await auditFromReq(req as unknown as AuthRequest, {
        action: 'legal.template_metadata_updated',
        entity: 'legal_template',
        entityId: template.id,
        details: {
          fromVersion: existing.currentVersion,
          toVersion: newVersion,
          changedFields: Object.keys(updateData),
          status: 'DRAFT',
          contentSha256: hashLegalContent(latestVersion?.content || ''),
        },
      }, tx);
      return template;
    });

    if (!updated) return res.status(404).json({ ok: false, error: 'Template not found' });
    return res.json({ ok: true, data: updated });
  } catch (err) { next(err); }
});

/**
 * Append a new draft version. Existing published and signed document
 * snapshots are never edited in place.
 */
router.post('/templates/:id/versions', async (req, res, next) => {
  try {
    const templateId = String(req.params.id);
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const changelog = typeof req.body?.changelog === 'string' ? req.body.changelog.trim() : '';
    if (content.trim().length < 100 || content.length > 250_000) {
      return res.status(400).json({
        ok: false,
        error: 'Текст новой редакции должен содержать от 100 до 250 000 символов.',
        code: 'LEGAL_TEMPLATE_CONTENT_INVALID',
      });
    }
    if (changelog.length > 1_000) {
      return res.status(400).json({ ok: false, error: 'Описание изменений слишком длинное.' });
    }

    const version = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "legal_templates" WHERE "id" = ${templateId} FOR UPDATE`;
      const template = await tx.legalTemplate.findUnique({ where: { id: templateId } });
      if (!template) return null;
      const nextVersion = template.currentVersion + 1;
      await tx.legalTemplate.update({
        where: { id: templateId },
        data: { currentVersion: nextVersion },
      });
      const created = await tx.legalTemplateVersion.create({
        data: {
          templateId,
          version: nextVersion,
          content,
          status: 'DRAFT',
          changelog: changelog || `Новая редакция v${nextVersion}`,
          createdBy: uid(req),
        },
      });
      await auditFromReq(req as unknown as AuthRequest, {
        action: 'legal.template_version_created',
        entity: 'legal_template',
        entityId: templateId,
        details: { versionId: created.id, version: nextVersion, status: 'DRAFT', changelog: changelog || null, contentSha256: hashLegalContent(content) },
      }, tx);
      return created;
    });

    if (!version) return res.status(404).json({ ok: false, error: 'Шаблон не найден' });
    return res.status(201).json({ ok: true, data: version });
  } catch (err) { next(err); }
});

router.post('/templates/:id/publish', async (req, res, next) => {
  try {
    const versionId = String(req.body?.versionId || '');
    if (!versionId) return res.status(400).json({ ok: false, error: 'versionId required' });
    const templateId = String(req.params.id);

    const publication = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "legal_templates" WHERE "id" = ${templateId} FOR UPDATE`;
      const version = await tx.legalTemplateVersion.findFirst({
        where: { id: versionId, templateId },
        include: { template: { select: { id: true, type: true } } },
      });
      if (!version) return { error: { status: 404, body: { ok: false, error: 'Version not found for this template' } } };

      // Publication is a maker-checker action. A reviewer must be a different
      // authenticated user from the person who created this exact draft.
      // Legacy drafts without an attributable author fail closed and must be
      // re-created as a version by an accountable editor before review.
      if (!version.createdBy || version.createdBy === uid(req)) {
        const reason = version.createdBy ? 'SAME_AUTHOR' : 'AUTHOR_NOT_RECORDED';
        await auditFromReq(req as unknown as AuthRequest, {
          action: 'legal.template_publication_blocked',
          entity: 'legal_template',
          entityId: templateId,
          details: { versionId, version: version.version, reason, attemptedBy: uid(req) },
        }, tx);
        return {
          error: {
            status: 409,
            body: {
              ok: false,
              error: 'Нельзя опубликовать собственную редакцию. Требуется проверка другим уполномоченным пользователем.',
              code: 'LEGAL_SECOND_PERSON_REVIEW_REQUIRED',
              reason,
            },
          },
        };
      }

      const approval = inspectLegalTemplateApproval(version.content);
      if (!approval.ready) {
        return {
          error: {
            status: 409,
            body: {
              ok: false,
              error: 'Шаблон нельзя опубликовать: требуется юридически проверенная редакция с указанным языком.',
              code: 'LEGAL_TEMPLATE_NOT_APPROVED',
              reason: approval.reason,
            },
          },
        };
      }

      const isPatientConsentTemplate = Object.values(CONSENT_LEGAL_TEMPLATE_TYPES).includes(String(version.template.type));
      if (isPatientConsentTemplate) {
        const readiness = inspectLegalConsentDocument(version.content);
        if (!readiness.ready) {
          return {
            error: {
              status: 409,
              body: {
                ok: false,
                error: 'Согласие нельзя опубликовать: заполните текст и метаданные юридического утверждения.',
                code: 'LEGAL_CONSENT_DOCUMENT_NOT_READY',
                reason: readiness.reason,
                unresolvedVariables: readiness.unresolvedVariables,
              },
            },
          };
        }
      }

      const updated = await tx.legalTemplateVersion.update({
        where: { id: versionId },
        data: { status: 'PUBLISHED', publishedAt: new Date(), approvedBy: uid(req) },
      });
      await auditFromReq(req as unknown as AuthRequest, {
        action: 'legal.template_version_published',
        entity: 'legal_template',
        entityId: templateId,
        details: {
          versionId,
          version: version.version,
          type: version.template.type,
          fromStatus: version.status,
          toStatus: 'PUBLISHED',
          approvedBy: uid(req),
          contentSha256: hashLegalContent(version.content),
        },
      }, tx);
      return { updated };
    });

    if ('error' in publication) return res.status(publication.error.status).json(publication.error.body);
    return res.json({ ok: true, data: publication.updated });
  } catch (err) { next(err); }
});

router.post('/templates/:id/archive', async (req, res, next) => {
  try {
    const templateId = String(req.params.id);
    const archived = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "legal_templates" WHERE "id" = ${templateId} FOR UPDATE`;
      const template = await tx.legalTemplate.findUnique({
        where: { id: templateId },
        select: { id: true, type: true, name: true },
      });
      if (!template) return null;
      const versions = await tx.legalTemplateVersion.findMany({
        where: { templateId, status: 'PUBLISHED' },
        select: { id: true, version: true, content: true },
        orderBy: { version: 'asc' },
      });
      await tx.legalTemplateVersion.updateMany({
        where: { templateId, status: 'PUBLISHED' },
        data: { status: 'ARCHIVED' },
      });
      await auditFromReq(req as unknown as AuthRequest, {
        action: 'legal.template_archived',
        entity: 'legal_template',
        entityId: templateId,
        details: {
          type: template.type,
          name: template.name,
          archivedVersions: versions.map((version) => ({ id: version.id, version: version.version, contentSha256: hashLegalContent(version.content) })),
        },
      }, tx);
      return versions;
    });
    if (!archived) return res.status(404).json({ ok: false, error: 'Template not found' });
    return res.json({ ok: true, data: { archivedVersions: archived.length } });
  } catch (err) { next(err); }
});

router.get('/blocks', async (_req, res, next) => {
  try {
    const blocks = await prisma.legalBlock.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
    res.json({ ok: true, data: blocks });
  } catch (err) { next(err); }
});

router.post('/blocks', validate(createBlockSchema), async (req, res, next) => {
  try {
    const { name, category, content, variables } = req.body;
    const block = await prisma.$transaction(async (tx) => {
      const created = await tx.legalBlock.create({
        data: { name, category, content, variables, createdBy: uid(req) },
      });
      await auditFromReq(req as unknown as AuthRequest, {
        action: 'legal.block_created',
        entity: 'legal_block',
        entityId: created.id,
        details: {
          name,
          category,
          variables,
          contentSha256: hashLegalContent(content),
          status: 'ACTIVE',
        },
      }, tx);
      return created;
    });
    return res.status(201).json({ ok: true, data: block });
  } catch (err) { next(err); }
});

router.put('/blocks/:id', validate(updateBlockSchema), async (req, res, next) => {
  try {
    const blockId = String(req.params.id);
    const { name, category, content, variables } = req.body;
    const updateData: any = {};
    if (name !== undefined) updateData.name = name;
    if (category !== undefined) updateData.category = category;
    if (content !== undefined) updateData.content = content;
    if (variables !== undefined) updateData.variables = variables;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "legal_blocks" WHERE "id" = ${blockId} FOR UPDATE`;
      const existing = await tx.legalBlock.findUnique({ where: { id: blockId } });
      if (!existing) return null;
      const block = await tx.legalBlock.update({ where: { id: blockId }, data: updateData });
      await auditFromReq(req as unknown as AuthRequest, {
        action: 'legal.block_updated',
        entity: 'legal_block',
        entityId: blockId,
        details: {
          name: block.name,
          category: block.category,
          changedFields: Object.keys(updateData),
          fromContentSha256: hashLegalContent(existing.content),
          toContentSha256: hashLegalContent(block.content),
          fromActive: existing.isActive,
          toActive: block.isActive,
        },
      }, tx);
      return block;
    });
    if (!updated) return res.status(404).json({ ok: false, error: 'Legal block not found' });
    return res.json({ ok: true, data: updated });
  } catch (err) { next(err); }
});

router.delete('/blocks/:id', async (req, res, next) => {
  try {
    const blockId = String(req.params.id);
    const archived = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "legal_blocks" WHERE "id" = ${blockId} FOR UPDATE`;
      const existing = await tx.legalBlock.findUnique({ where: { id: blockId } });
      if (!existing) return null;
      const block = await tx.legalBlock.update({
        where: { id: blockId },
        data: { isActive: false },
      });
      await auditFromReq(req as unknown as AuthRequest, {
        action: 'legal.block_archived',
        entity: 'legal_block',
        entityId: blockId,
        details: {
          name: block.name,
          category: block.category,
          contentSha256: hashLegalContent(existing.content),
          fromActive: existing.isActive,
          toActive: false,
        },
      }, tx);
      return block;
    });
    if (!archived) return res.status(404).json({ ok: false, error: 'Legal block not found' });
    return res.json({ ok: true, data: { id: archived.id, isActive: archived.isActive } });
  } catch (err) { next(err); }
});
router.get('/partners', async (_req, res, next) => {
  try {
    const partners = await prisma.legalPartner.findMany({
      include: { _count: { select: { documents: true, invoices: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ ok: true, data: partners });
  } catch (err) { next(err); }
});

router.post('/partners', validate(createPartnerSchema), async (req, res, next) => {
  try {
    const result = await onboardPartner(req.body, uid(req));
    if (result.unsupportedType) {
      return res.status(422).json({
        ok: false,
        error: 'Для указанного типа партнёра не настроен полный перечень обязательных документов.',
        code: 'LEGAL_DOCUMENT_TYPES_UNSUPPORTED',
      });
    }
    if (result.missingTypes.length) {
      return res.status(409).json({
        ok: false,
        error: 'Партнёр не создан: отсутствуют опубликованные обязательные шаблоны.',
        code: 'LEGAL_TEMPLATES_MISSING',
        missingTypes: result.missingTypes,
      });
    }
    if (!result.partner) {
      return res.status(409).json({
        ok: false,
        error: 'Не удалось сформировать полный юридический пакет партнёра.',
        code: 'LEGAL_PACKAGE_INCOMPLETE',
      });
    }
    res.status(201).json({ ok: true, data: result });
  } catch (err) { next(err); }
});

router.get('/partners/:id', async (req, res, next) => {
  try {
    const partner = await prisma.legalPartner.findUnique({
      where: { id: req.params.id as string },
      include: { documents: { include: { template: true }, orderBy: { createdAt: 'desc' } }, invoices: { orderBy: { createdAt: 'desc' } } },
    });
    if (!partner) return res.status(404).json({ ok: false, error: 'Partner not found' });
    res.json({ ok: true, data: partner });
  } catch (err) { next(err); }
});

router.get('/documents', async (req, res, next) => {
  try {
    const where: any = {};
    const status = qs(req, 'status');
    const templateId = qs(req, 'templateId');
    const partnerId = qs(req, 'partnerId');
    const search = qs(req, 'search');
    if (status) where.status = status;
    if (templateId) where.templateId = templateId;
    if (partnerId) where.partnerId = partnerId;
    if (search) {
      where.OR = [
        { documentNumber: { contains: search, mode: 'insensitive' } },
        { content: { contains: search, mode: 'insensitive' } },
      ];
    }
    const docs = await prisma.legalDocument.findMany({
      where,
      include: { template: true, partner: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ ok: true, data: docs });
  } catch (err) { next(err); }
});

router.post('/documents', validate(createDocumentSchema), async (req, res, next) => {
  try {
    const { templateId, partnerId, variables, effectiveDate, expirationDate, linkedDocs } = req.body;
    const doc = await createDocumentFromTemplate(templateId, partnerId, variables, uid(req), { effectiveDate, expirationDate, linkedDocs });
    res.status(201).json({ ok: true, data: doc });
  } catch (err) { next(err); }
});

router.get('/documents/:id', async (req, res, next) => {
  try {
    const doc = await prisma.legalDocument.findUnique({
      where: { id: req.params.id as string },
      include: { template: true, partner: true, versions: { orderBy: { version: 'desc' } }, auditLogs: { include: { performer: { select: { firstName: true, lastName: true } } }, orderBy: { createdAt: 'desc' } } },
    });
    if (!doc) return res.status(404).json({ ok: false, error: 'Document not found' });
    res.json({ ok: true, data: doc });
  } catch (err) { next(err); }
});

router.put('/documents/:id/status', validate(updateDocumentStatusSchema), async (req, res, next) => {
  try {
    const doc = await changeDocumentStatus(req.params.id as string, req.body.status, uid(req), req.body.changelog);
    res.json({ ok: true, data: doc });
  } catch (err) { next(err); }
});

router.post('/documents/:id/version', validate(createDocumentVersionSchema), async (req, res, next) => {
  try {
    const documentId = String(req.params.id);
    const result = await prisma.$transaction(async (tx) => {
      // Serialize version increments so parallel edits cannot create competing
      // versions from the same previous revision.
      await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "legal_documents" WHERE "id" = ${documentId} FOR UPDATE`;
      const doc = await tx.legalDocument.findUnique({ where: { id: documentId } });
      if (!doc) return null;

      const latestSnapshot = await tx.legalDocumentVersion.findFirst({
        where: { documentId: doc.id },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const newVersion = Math.max(doc.version, latestSnapshot?.version || 0) + 1;
      const version = await tx.legalDocumentVersion.create({
        data: {
          documentId: doc.id,
          version: newVersion,
          content: req.body.content,
          status: 'DRAFT',
          changelog: req.body.changelog,
          createdBy: uid(req),
        },
      });

      // A signature is valid only for the exact content and version it signed.
      // Any edit invalidates every prior provider/certificate/signature field.
      await tx.legalDocument.update({
        where: { id: doc.id },
        data: {
          version: newVersion,
          content: req.body.content,
          status: 'DRAFT',
          approvedBy: null,
          ecpStatus: null,
          ecpSignedAt: null,
          ecpCertSerial: null,
          ecpProvider: null,
          ecpSignature: null,
          ecpVerificationStatus: null,
          ecpVerifiedAt: null,
          ecpCertificateFingerprint: null,
          ecpSignedPayloadHash: null,
        },
      });
      return { version, previousVersion: doc.version, previousStatus: doc.status };
    });

    if (!result) return res.status(404).json({ ok: false, error: 'Document not found' });
    await writeAuditLog({
      documentId: documentId,
      action: 'VERSION_ADDED',
      fromStatus: result.previousStatus,
      toStatus: 'DRAFT',
      fromVersion: result.previousVersion,
      toVersion: result.version.version,
      diff: { changelog: req.body.changelog, edsEvidenceInvalidated: true, priorStatus: result.previousStatus },
      performedBy: uid(req),
    });
    return res.status(201).json({ ok: true, data: result.version });
  } catch (err) { next(err); }
});

router.get('/documents/:id/versions', async (req, res, next) => {
  try {
    const versions = await prisma.legalDocumentVersion.findMany({
      where: { documentId: req.params.id as string },
      orderBy: { version: 'desc' },
    });
    res.json({ ok: true, data: versions });
  } catch (err) { next(err); }
});

router.get('/documents/:id/audit', async (req, res, next) => {
  try {
    const logs = await prisma.legalAuditLog.findMany({
      where: { documentId: req.params.id as string },
      include: { performer: { select: { firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ ok: true, data: logs });
  } catch (err) { next(err); }
});

router.get('/documents/:id/export', async (req, res, next) => {
  try {
    const format = qs(req, 'format') || 'html';
    const result = await exportDocument(req.params.id as string, format, uid(req));
    if (format === 'html') { res.setHeader('Content-Type', 'text/html'); res.send(result.content); }
    else if (format === 'json') res.json(result);
    else res.status(400).json({ ok: false, error: result.content as string });
  } catch (err) { next(err); }
});

router.get('/invoices', async (_req, res, next) => {
  try {
    const invoices = await prisma.legalInvoice.findMany({
      include: { partner: true, document: { select: { documentNumber: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ ok: true, data: invoices });
  } catch (err) { next(err); }
});

router.post('/invoices', validate(createInvoiceSchema), async (req, res, next) => {
  try {
    const { partnerId, documentId, amountKzt, dueAt, description } = req.body;
    const count = await prisma.legalInvoice.count();
    const invoiceNumber = `DV-INV-${new Date().getFullYear()}-${String(count + 1).padStart(5, '0')}`;
    const invoice = await prisma.legalInvoice.create({
      data: { invoiceNumber, partnerId, documentId, amountKzt: BigInt(amountKzt), dueAt: dueAt ? new Date(dueAt) : undefined, description, createdBy: uid(req) },
    });
    res.status(201).json({ ok: true, data: invoice });
  } catch (err) { next(err); }
});

router.get('/invoices/:id', async (req, res, next) => {
  try {
    const invoice = await prisma.legalInvoice.findUnique({
      where: { id: req.params.id as string },
      include: { partner: true, document: { select: { documentNumber: true } } },
    });
    if (!invoice) return res.status(404).json({ ok: false, error: 'Invoice not found' });
    res.json({ ok: true, data: invoice });
  } catch (err) { next(err); }
});

router.put('/invoices/:id/status', validate(updateInvoiceStatusSchema), async (req, res, next) => {
  try {
    const invoice = await prisma.legalInvoice.findUnique({ where: { id: req.params.id as string } });
    if (!invoice) return res.status(404).json({ ok: false, error: 'Invoice not found' });
    const updateData: any = { status: req.body.status };
    if (req.body.status === 'paid') updateData.paidAt = new Date();
    const updated = await prisma.legalInvoice.update({ where: { id: req.params.id as string }, data: updateData });
    await writeAuditLog({ documentId: invoice.documentId || 'none', action: 'INVOICE_STATUS_CHANGED', diff: { invoiceId: invoice.id, from: invoice.status, to: req.body.status }, performedBy: uid(req) });
    res.json({ ok: true, data: updated });
  } catch (err) { next(err); }
});

router.get('/audit', async (_req, res, next) => {
  try {
    const logs = await prisma.legalAuditLog.findMany({
      include: { performer: { select: { firstName: true, lastName: true } }, document: { select: { documentNumber: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ ok: true, data: logs });
  } catch (err) { next(err); }
});

router.get('/settings', async (_req, res) => {
  res.json({ ok: true, data: { platformName: 'DentVision', legalVersion: '1.0', supportedLanguages: ['ru', 'kz', 'en'], defaultLanguage: 'ru', ecpEnabled: false } });
});

router.post('/ai/explain', validate(aiExplainSchema), async (req, res, next) => {
  try {
    const result = await explainDocument(req.body.content, req.body.language, 'ai', uid(req));
    res.json({ ok: true, data: result });
  } catch (err) { next(err); }
});

router.post('/ai/diff', validate(aiDiffSchema), async (req, res, next) => {
  try {
    const result = await diffVersions(req.body.v1, req.body.v2, 'ai', uid(req));
    res.json({ ok: true, data: result });
  } catch (err) { next(err); }
});

router.post('/ai/check', validate(aiCheckSchema), async (req, res, next) => {
  try {
    const result = await checkConflicts(req.body.content, 'ai', uid(req));
    res.json({ ok: true, data: result });
  } catch (err) { next(err); }
});

router.get('/platform-settings', async (_req, res, next) => {
  try {
    const settings = await getPlatformSettings();
    res.json({ ok: true, data: settings });
  } catch (err) { next(err); }
});

router.put('/platform-settings', async (req, res, next) => {
  try {
    const settings = await updatePlatformSettings(req.body);
    res.json({ ok: true, data: settings });
  } catch (err) { next(err); }
});

export { router as legalRouter };
