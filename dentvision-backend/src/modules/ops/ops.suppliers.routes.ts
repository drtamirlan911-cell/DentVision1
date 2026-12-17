import { safeErrorKind } from '../../lib/safeError.js';
import { Router } from 'express';
import { SupplierStatus } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePlatformOps } from '../../middleware/platformOps.js';
import { publish } from '../../lib/events.js';
import { paginate, paginatedResponse } from '../../lib/helpers.js';
import { syncPersonFromSupplierMember } from '../../lib/syncMembership.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { writeAuditLog } from '../compliance/audit.service.js';
import { areSupplierDocumentsVerified } from './supplierDocumentVerification.js';
import { parseSupplierDocumentInput } from '../supplier-workspace/supplierDocument.js';

/**
 * Hidden platform ops — supplier governance.
 * Mounted at /api/ops/suppliers. Not linked from any public UI.
 * Requires the SUPERADMIN role (see requirePlatformOps — no request header is checked).
 */
export const opsSuppliersRouter = Router();

opsSuppliersRouter.use(authenticate);
opsSuppliersRouter.use(requirePlatformOps);

const STATUS_TRANSITIONS: Record<SupplierStatus, SupplierStatus[]> = {
  pending: ['documents_review', 'suspended'],
  documents_review: ['verified', 'pending', 'suspended'],
  verified: ['official_partner', 'suspended'],
  official_partner: ['verified', 'suspended'],
  suspended: ['verified', 'pending'],
};

opsSuppliersRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
    const { skip, take } = paginate(page, limit);
    const { status, search } = req.query as Record<string, string | undefined>;
    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (search) where.name = { contains: search, mode: 'insensitive' as const };

    const [data, total] = await Promise.all([
      prisma.supplier.findMany({
        where,
        skip,
        take,
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        include: {
          _count: { select: { products: true, documents: true, members: true } },
          members: { select: { userId: true, role: true, createdAt: true } },
          documents: { select: { verified: true } },
        },
      }),
      prisma.supplier.count({ where }),
    ]);

    return res.json({ ok: true, data: paginatedResponse(data, total, page, limit) } satisfies ApiResponse);
  } catch (error) {
    console.error('Ops list suppliers error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка' } satisfies ApiResponse);
  }
});

opsSuppliersRouter.get('/:id', async (req: AuthRequest, res) => {
  try {
    const supplier = await prisma.supplier.findUnique({
      where: { id: req.params.id as string },
      include: {
        documents: true,
        members: true,
        _count: { select: { products: true } },
      },
    });
    if (!supplier) return res.status(404).json({ ok: false, error: 'Not found' } satisfies ApiResponse);
    return res.json({ ok: true, data: supplier } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка' } satisfies ApiResponse);
  }
});

opsSuppliersRouter.post('/:id/status', async (req: AuthRequest, res) => {
  try {
    const target = String(req.body?.status || '').trim().toLowerCase() as SupplierStatus;
    if (!target || !(target in STATUS_TRANSITIONS)) {
      return res.status(400).json({ ok: false, error: 'Некорректный статус' } satisfies ApiResponse);
    }

    const transition = await prisma.$transaction(async (tx) => {
      const supplierId = String(req.params.id || '');
      await tx.$queryRawUnsafe<Array<{ id: string }>>(
        'SELECT "id" FROM "suppliers" WHERE "id" = $1 FOR UPDATE',
        supplierId,
      );
      const existing = await tx.supplier.findUnique({ where: { id: supplierId } });
      if (!existing) return { kind: 'not_found' as const };
      if (existing.status === target) return { kind: 'unchanged' as const, supplier: existing };
      const allowed = STATUS_TRANSITIONS[existing.status] || [];
      if (!allowed.includes(target)) return { kind: 'invalid_transition' as const, from: existing.status };

      if (existing.status === 'documents_review' && target === 'verified') {
        const documents = await tx.supplierDocument.findMany({
          where: { supplierId: existing.id },
          select: { verified: true },
        });
        if (!areSupplierDocumentsVerified(documents)) return { kind: 'documents_unverified' as const };
      }

      const supplier = await tx.supplier.update({
        where: { id: existing.id },
        data: { status: target },
      });
      return { kind: 'updated' as const, supplier, from: existing.status };
    });

    if (transition.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Not found' } satisfies ApiResponse);
    if (transition.kind === 'invalid_transition') {
      return res.status(409).json({ ok: false, error: `Недопустимый переход: ${transition.from} → ${target}` } satisfies ApiResponse);
    }
    if (transition.kind === 'documents_unverified') {
      return res.status(409).json({
        ok: false,
        code: 'SUPPLIER_DOCUMENTS_NOT_VERIFIED',
        error: 'Нельзя подтвердить компанию, пока каждый документ не проверен платформой',
      } satisfies ApiResponse);
    }
    if (transition.kind === 'updated') {
      publish('supplier.status_changed', {
        supplierId: transition.supplier.id,
        from: transition.from,
        to: target,
        status: target,
        userId: req.user?.id,
      });
    }
    return res.json({ ok: true, data: transition.supplier } satisfies ApiResponse);
  } catch (error) {
    console.error('Ops supplier status error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка' } satisfies ApiResponse);
  }
});

opsSuppliersRouter.patch('/:id/documents/:documentId/verification', async (req: AuthRequest, res) => {
  const verified = req.body?.verified;
  if (typeof verified !== 'boolean') {
    return res.status(400).json({ ok: false, error: 'Поле verified должно быть boolean' } satisfies ApiResponse);
  }

  try {
    const supplierId = String(req.params.id || '');
    const documentId = String(req.params.documentId || '');
    const result = await prisma.$transaction(async (tx) => {
      // Serialize document verification against status promotion and supplier document changes.
      await tx.$queryRawUnsafe<Array<{ id: string }>>(
        'SELECT "id" FROM "suppliers" WHERE "id" = $1 FOR UPDATE',
        supplierId,
      );
      const supplier = await tx.supplier.findUnique({
        where: { id: supplierId },
        select: { id: true, status: true },
      });
      if (!supplier) return { kind: 'supplier_not_found' as const };
      if (supplier.status !== 'documents_review') return { kind: 'not_in_review' as const };

      const document = await tx.supplierDocument.findFirst({
        where: { id: documentId, supplierId },
        select: { id: true, type: true, url: true, verified: true },
      });
      if (!document) return { kind: 'document_not_found' as const };
      if (verified && !parseSupplierDocumentInput({ type: document.type, url: document.url }).ok) {
        return { kind: 'unsafe_document' as const };
      }
      if (document.verified === verified) return { kind: 'unchanged' as const, document };

      const updated = await tx.supplierDocument.update({
        where: { id: document.id },
        data: { verified },
        select: { id: true, type: true, verified: true, createdAt: true },
      });
      await writeAuditLog({
        userId: req.user!.id,
        action: verified ? 'supplier.document_verified' : 'supplier.document_unverified',
        entity: 'supplier_document',
        entityId: document.id,
        details: { supplierId, type: document.type, verified },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return { kind: 'updated' as const, document: updated };
    });

    if (result.kind === 'supplier_not_found') return res.status(404).json({ ok: false, error: 'Поставщик не найден' } satisfies ApiResponse);
    if (result.kind === 'document_not_found') return res.status(404).json({ ok: false, error: 'Документ не найден у этого поставщика' } satisfies ApiResponse);
    if (result.kind === 'not_in_review') return res.status(409).json({ ok: false, error: 'Проверка документов доступна только в статусе documents_review' } satisfies ApiResponse);
    if (result.kind === 'unsafe_document') return res.status(409).json({ ok: false, code: 'SUPPLIER_DOCUMENT_URL_UNSAFE', error: 'Нельзя подтвердить документ с небезопасной или неподдерживаемой ссылкой' } satisfies ApiResponse);
    return res.json({ ok: true, data: { id: result.document.id, type: result.document.type, verified: result.document.verified } } satisfies ApiResponse);
  } catch (error) {
    console.error('[ops/suppliers] document verification failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось сохранить результат проверки документа' } satisfies ApiResponse);
  }
});

opsSuppliersRouter.post('/:id/members', async (req: AuthRequest, res) => {
  try {
    const { userId, email, role } = req.body || {};
    const supplier = await prisma.supplier.findUnique({ where: { id: req.params.id as string } });
    if (!supplier) return res.status(404).json({ ok: false, error: 'Not found' } satisfies ApiResponse);

    let resolvedUserId = userId as string | undefined;
    if (!resolvedUserId && email) {
      const u = await prisma.user.findUnique({
        where: { email: String(email).toLowerCase().trim() },
        select: { id: true },
      });
      if (!u) return res.status(404).json({ ok: false, error: 'Пользователь не найден' } satisfies ApiResponse);
      resolvedUserId = u.id;
    }
    if (!resolvedUserId) {
      return res.status(400).json({ ok: false, error: 'userId или email обязателен' } satisfies ApiResponse);
    }

    const member = await prisma.supplierMember.upsert({
      where: { userId_supplierId: { userId: resolvedUserId, supplierId: supplier.id } },
      create: { userId: resolvedUserId, supplierId: supplier.id, role: role || 'owner' },
      update: { role: role || 'owner' },
    });
    await syncPersonFromSupplierMember(member.id, supplier.id, resolvedUserId);
    return res.status(201).json({ ok: true, data: member } satisfies ApiResponse);
  } catch (error) {
    console.error('Ops add member error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка' } satisfies ApiResponse);
  }
});

export default opsSuppliersRouter;
