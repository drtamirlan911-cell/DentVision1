import { safeErrorKind } from '../../lib/safeError.js';
import { resolveUserPermissionOverrides } from '../../lib/resolvePermissions.js';
import { canSupplierWorkspacePermission, resolveSupplierWorkspacePermissions, type SupplierWorkspacePermission } from './supplierAccessPolicy.js';
import { Router } from 'express';
import type { Response, NextFunction } from 'express';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { uid } from '../../lib/helpers.js';
import { serializeBigInt, tengeToMinor, parseTengeToMinor } from '../../lib/money.js';
import { getOrCreateWallet } from '../finance/finance.service.js';
import { requestPayout, PayoutError } from '../finance/payout.service.js';
import { parsePayoutAmountMinor } from '../finance/payoutAmount.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { buildSupplierDashboard, buildSupplierInsights, getSupplierOrders, projectSupplierAnalyticsForRole, projectSupplierDashboardForRole, projectSupplierInsightsForRole } from './supplierDashboard.js';
import { canTransitionOrder } from '../../lib/orderStatus.js';
import { writeAuditLog } from '../compliance/audit.service.js';
import { parseSupplierDeliveryZoneInput } from './supplierDeliveryZone.js';
import { areAllSupplierShipmentsDelivered, orderHasSupplierLine, resolveOrderSupplierIds, canSupplierCancelBeforeDispatch } from './supplierOrderOwnership.js';
import { parseSupplierProductInput } from './supplierProductInput.js';
import { planSupplierPromotionReplacement } from './supplierPromotionReplacement.js';
import { parseSupplierDocumentInput } from './supplierDocument.js';
import { getChangedSupplierIdentityFields } from './supplierProfilePolicy.js';
import { parseSupplierProfilePatch } from './supplierProfileInput.js';
import { supplierWorkspaceProfileSelect } from '../suppliers/supplierPublicProjection.js';

// ─────────────────────────────────────────────────────────────────────────────
// Supplier Workspace (self-service cabinet). All routes operate strictly on the
// supplier from the active SUPPLIER context (req.user.supplierId).
// ─────────────────────────────────────────────────────────────────────────────
export const supplierWorkspaceRouter = Router();

supplierWorkspaceRouter.use(authenticate);

async function requireSupplierContext(req: AuthRequest, res: Response, next: NextFunction) {
  const supplierId = String(req.user?.supplierId || '').trim();
  const userId = String(req.user?.id || '').trim();
  if (!supplierId || !userId) {
    return res.status(403).json({ ok: false, error: 'Требуется контекст поставщика (switch-context)' } satisfies ApiResponse);
  }

  try {
    // The scoped JWT is a context selector, not an everlasting membership grant.
    // Re-read the live membership on every request so a removed employee loses
    // access immediately, without waiting for token expiry.
    const membership = await prisma.supplierMember.findUnique({
      where: { userId_supplierId: { userId, supplierId } },
      select: { role: true },
    });
    if (!membership) {
      return res.status(403).json({ ok: false, error: 'Доступ к компании поставщика отозван', code: 'SUPPLIER_MEMBERSHIP_REVOKED' } satisfies ApiResponse);
    }

    // Bind the organization claim to the same live supplier membership before
    // loading any personal ALLOW/DENY records. A stale or foreign organization
    // id must never be used as a cross-tenant permission source.
    let organizationId = String(req.user?.organizationId || '').trim();
    const organization = organizationId
      ? await prisma.organization.findUnique({
          where: { id: organizationId },
          select: { id: true, type: true, originalType: true, originalId: true, archivedAt: true },
        })
      : await prisma.organization.findFirst({
          where: { type: 'SUPPLIER_COMPANY', originalType: 'Supplier', originalId: supplierId },
          select: { id: true, type: true, originalType: true, originalId: true, archivedAt: true },
        });

    if (organization) {
      if (organization.archivedAt
        || String(organization.type || '').toUpperCase() !== 'SUPPLIER_COMPANY'
        || String(organization.originalType || '').toLowerCase() !== 'supplier'
        || String(organization.originalId || '') !== supplierId) {
        return res.status(403).json({
          ok: false,
          error: 'Активный контекст не соответствует компании поставщика',
          code: 'SUPPLIER_CONTEXT_MISMATCH',
        } satisfies ApiResponse);
      }
      organizationId = organization.id;
      req.user!.organizationId = organization.id;
    } else if (String(req.user?.organizationId || '').trim()) {
      return res.status(403).json({
        ok: false,
        error: 'Активный контекст не соответствует компании поставщика',
        code: 'SUPPLIER_CONTEXT_MISMATCH',
      } satisfies ApiResponse);
    }

    req.user!.supplierRole = String(membership.role || '');
    return next();
  } catch (error) {
    console.error('[supplier-workspace] membership check failed:', safeErrorKind(error));
    return res.status(503).json({ ok: false, error: 'Не удалось проверить доступ к компании поставщика' } satisfies ApiResponse);
  }
}

async function getSupplierScopedPermissionOverrides(req: AuthRequest) {
  // Resolve overrides only from the exact active Organization context.
  // Legacy memberships without a canonical Organization retain their member
  // baseline and cannot inherit another tenant's overrides.
  const organizationId = String(req.user?.organizationId || '').trim();
  return organizationId
    ? resolveUserPermissionOverrides(req.user!.id, organizationId)
    : { allowed: [], denied: [] };
}

function requireSupplierPermission(permission: SupplierWorkspacePermission, message: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const overrides = await getSupplierScopedPermissionOverrides(req);

      if (!canSupplierWorkspacePermission(req.user?.supplierRole, permission, overrides)) {
        return res.status(403).json({ ok: false, error: message, code: 'SUPPLIER_PERMISSION_REQUIRED' } satisfies ApiResponse);
      }
      return next();
    } catch (error) {
      console.error('[supplier-workspace] permission resolution failed:', safeErrorKind(error));
      return res.status(503).json({ ok: false, error: 'Не удалось проверить права доступа поставщика', code: 'SUPPLIER_PERMISSION_UNAVAILABLE' } satisfies ApiResponse);
    }
  };
}

const requireSupplierWrite = requireSupplierPermission('shop.write', 'Недостаточно прав для изменения данных компании поставщика');
const requireSupplierBillingRead = requireSupplierPermission('billing.read', 'Финансовый раздел доступен только сотрудникам с правом просмотра финансов');
const requireSupplierPayout = requireSupplierPermission('billing.manage', 'Недостаточно прав для управления выплатами поставщика');
const requireSupplierTeamManage = requireSupplierPermission('staff.manage', 'Управление командой требует отдельного права staff.manage');
const requireSupplierOrdersRead = requireSupplierPermission('orders.read', 'Просмотр заказов и данных покупателей требует отдельного права orders.read');
const requireSupplierOrdersManage = requireSupplierPermission('orders.manage', 'Управление заказами требует отдельного права orders.manage');
const requireSupplierCatalogRead = requireSupplierPermission('shop.read', 'Просмотр каталога поставщика требует права shop.read');

supplierWorkspaceRouter.use(requireSupplierContext);

// Team management uses the existing SupplierMember + Person graph.
supplierWorkspaceRouter.get('/team', requireSupplierTeamManage, async (req: AuthRequest, res) => {
  try {
    const supplierId = req.user!.supplierId!;
    const memberships = await prisma.supplierMember.findMany({
      where: { supplierId },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, userId: true, role: true, createdAt: true },
    });
    const users = await prisma.user.findMany({
      where: { id: { in: memberships.map((member) => member.userId) } },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
    const usersById = new Map(users.map((user) => [user.id, user]));
    return res.json({
      ok: true,
      data: memberships.map((member) => {
        const user = usersById.get(member.userId);
        return {
          id: member.id,
          userId: member.userId,
          role: member.role,
          createdAt: member.createdAt,
          firstName: user?.firstName || '',
          lastName: user?.lastName || '',
          email: user?.email || '',
        };
      }),
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[supplier-workspace] team list failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить команду компании' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.delete('/team/:memberId', requireSupplierTeamManage, async (req: AuthRequest, res) => {
  const supplierId = req.user!.supplierId!;
  const memberId = String(req.params.memberId || '').trim();
  if (!memberId) return res.status(400).json({ ok: false, error: 'memberId обязателен' } satisfies ApiResponse);

  try {
    const target = await prisma.supplierMember.findFirst({
      where: { id: memberId, supplierId },
      select: { id: true, userId: true, role: true },
    });
    if (!target) return res.status(404).json({ ok: false, error: 'Сотрудник не найден в этой компании' } satisfies ApiResponse);
    if (target.role === 'owner') {
      return res.status(409).json({ ok: false, error: 'Нельзя удалить владельца компании из команды' } satisfies ApiResponse);
    }

    await prisma.$transaction(async (tx) => {
      const removed = await tx.supplierMember.deleteMany({
        // Match the role observed above, not only managers. If it changes concurrently
        // (especially to owner), deleteMany affects no row and the transaction aborts.
        where: { id: target.id, supplierId, userId: target.userId, role: target.role },
      });
      if (removed.count !== 1) {
        throw Object.assign(new Error('Состав команды изменился. Обновите список сотрудников.'), { status: 409 });
      }
      const person = await tx.person.findFirst({
        where: { originalType: 'SupplierMember', originalId: target.id },
        select: { id: true, organizationId: true },
      });
      if (person) {
        await tx.branchMember.deleteMany({ where: { personId: person.id } });
        if (person.organizationId) {
          await tx.personRole.deleteMany({
            where: { personId: person.id, scopeType: 'organization', scopeId: person.organizationId },
          });
        }
        // The Person is retained for historical attribution. Expire, rather
        // than delete, personal exceptions so audit history remains available
        // and re-invitation cannot restore stale permissions.
        if (person.organizationId) {
          await tx.personPermissionOverride.updateMany({
            where: { personId: person.id, scopeType: 'organization', scopeId: person.organizationId },
            data: { expiresAt: new Date() },
          });
        }
      }
      // Keep the Person identity so old orders, invoices and audit references
      // remain attributable after the user's supplier access is revoked.
      await writeAuditLog({
        userId: req.user!.id,
        action: 'supplier.member_removed',
        entity: 'supplier_member',
        entityId: target.id,
        details: { supplierId, removedUserId: target.userId, removedRole: target.role },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
    });

    return res.json({ ok: true, data: { id: target.id, removed: true } } satisfies ApiResponse);
  } catch (error) {
    const status = Number((error as { status?: number })?.status);
    if (status === 409) return res.status(409).json({ ok: false, error: (error as Error).message } satisfies ApiResponse);
    console.error('[supplier-workspace] team removal failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось удалить сотрудника из команды' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.get('/me', requireSupplierCatalogRead, async (req: AuthRequest, res) => {
  try {
    const overrides = await getSupplierScopedPermissionOverrides(req);
    const supplier = await prisma.supplier.findUnique({
      where: { id: req.user!.supplierId },
      select: supplierWorkspaceProfileSelect(
        canSupplierWorkspacePermission(req.user!.supplierRole, 'shop.write', overrides),
      ),
    });
    if (!supplier) {
      return res.status(404).json({ ok: false, error: 'Поставщик не найден' } satisfies ApiResponse);
    }
    const workspacePermissions = resolveSupplierWorkspacePermissions(req.user!.supplierRole, overrides);
    return res.json({
      ok: true,
      data: { ...supplier, myRole: req.user!.supplierRole, workspacePermissions },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[supplier-workspace] profile/permission load failed:', safeErrorKind(error));
    return res.status(503).json({
      ok: false,
      error: 'Не удалось загрузить профиль и права компании поставщика',
      code: 'SUPPLIER_WORKSPACE_PROFILE_UNAVAILABLE',
    } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.patch('/me', requireSupplierWrite, async (req: AuthRequest, res) => {
  const parsed = parseSupplierProfilePatch(req.body);
  if (parsed.ok === false) {
    return res.status(400).json({
      ok: false,
      error: parsed.error,
      code: 'SUPPLIER_PROFILE_INVALID',
    } satisfies ApiResponse);
  }
  const b = parsed.data;
  try {
    const supplierId = req.user!.supplierId!;
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe<Array<{ id: string }>>(
        'SELECT "id" FROM "suppliers" WHERE "id" = $1 FOR UPDATE',
        supplierId,
      );
      const current = await tx.supplier.findUnique({
        where: { id: supplierId },
        select: { id: true, status: true, name: true, bin: true, legalAddress: true, contactPerson: true },
      });
      if (!current) return { kind: 'not_found' as const };

      const changedIdentityFields = getChangedSupplierIdentityFields(current, b);
      if (current.status !== 'pending' && changedIdentityFields.length > 0) {
        return { kind: 'identity_locked' as const, fields: changedIdentityFields };
      }

      const supplier = await tx.supplier.update({
        where: { id: supplierId },
        data: {
          ...(b.name !== undefined && { name: b.name }),
          ...(b.bin !== undefined && { bin: b.bin }),
          ...(b.legalAddress !== undefined && { legalAddress: b.legalAddress }),
          ...(b.city !== undefined && { city: b.city }),
          ...(b.contactPerson !== undefined && { contactPerson: b.contactPerson }),
          ...(b.phone !== undefined && { phone: b.phone }),
          ...(b.email !== undefined && { email: b.email }),
        },
        select: supplierWorkspaceProfileSelect(true),
      });

      // Keep the canonical Organization presentation fields aligned with the
      // supplier record used by context switching and member-access screens.
      await tx.organization.updateMany({
        where: {
          type: 'SUPPLIER_COMPANY',
          originalType: 'Supplier',
          originalId: supplierId,
          archivedAt: null,
        },
        data: {
          name: supplier.name,
          phone: supplier.phone,
          email: supplier.email,
        },
      });

      await writeAuditLog({
        userId: req.user!.id,
        action: 'supplier.profile_updated',
        entity: 'supplier',
        entityId: supplierId,
        details: {
          changedFields: Object.keys(b),
          identityFields: changedIdentityFields,
        },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return { kind: 'updated' as const, supplier };
    });

    if (result.kind === 'not_found') {
      return res.status(404).json({ ok: false, error: 'Поставщик не найден' } satisfies ApiResponse);
    }
    if (result.kind === 'identity_locked') {
      return res.status(409).json({
        ok: false,
        code: 'SUPPLIER_LEGAL_IDENTITY_LOCKED',
        error: `Юридические данные нельзя менять после отправки документов на проверку. Изменённые поля: ${result.fields.join(', ')}. Обратитесь в поддержку платформы для изменения данных и повторной проверки.`,
      } satisfies ApiResponse);
    }
    return res.json({ ok: true, data: result.supplier } satisfies ApiResponse);
  } catch (error) {
    console.error('[supplier-workspace] profile update failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось сохранить профиль компании' } satisfies ApiResponse);
  }
});

// Supplier legal/compliance documents are deliberately limited to company owners and managers.
// The seller role must not receive document URLs through either /me or this resource.
supplierWorkspaceRouter.get('/documents', requireSupplierWrite, async (req: AuthRequest, res) => {
  try {
    const documents = await prisma.supplierDocument.findMany({
      where: { supplierId: req.user!.supplierId! },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: { id: true, type: true, url: true, verified: true, createdAt: true },
    });
    return res.json({ ok: true, data: documents } satisfies ApiResponse);
  } catch (error) {
    console.error('[supplier-workspace] document list failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить документы компании' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.post('/documents', requireSupplierWrite, async (req: AuthRequest, res) => {
  const parsed = parseSupplierDocumentInput(req.body);
  if ('error' in parsed) {
    return res.status(400).json({ ok: false, error: parsed.error, code: 'SUPPLIER_DOCUMENT_INVALID' } satisfies ApiResponse);
  }

  try {
    const supplierId = req.user!.supplierId!;
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe<Array<{ id: string }>>(
        'SELECT "id" FROM "suppliers" WHERE "id" = $1 FOR UPDATE',
        supplierId,
      );
      const supplier = await tx.supplier.findUnique({ where: { id: supplierId }, select: { status: true } });
      if (!supplier) return { kind: 'supplier_not_found' as const };
      if (!['pending', 'documents_review'].includes(supplier.status)) return { kind: 'profile_locked' as const };

      const created = await tx.supplierDocument.create({
        data: { supplierId, type: parsed.data.type, url: parsed.data.url },
        select: { id: true, type: true, url: true, verified: true, createdAt: true },
      });
      await writeAuditLog({
        userId: req.user!.id,
        action: 'supplier.document_added',
        entity: 'supplier_document',
        entityId: created.id,
        details: { supplierId, type: created.type },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return { kind: 'created' as const, document: created };
    });
    if (result.kind === 'supplier_not_found') return res.status(404).json({ ok: false, error: 'Поставщик не найден' } satisfies ApiResponse);
    if (result.kind === 'profile_locked') return res.status(409).json({ ok: false, error: 'Документы компании нельзя изменить после подтверждения. Обратитесь в поддержку.' } satisfies ApiResponse);
    return res.status(201).json({ ok: true, data: result.document } satisfies ApiResponse);
  } catch (error) {
    console.error('[supplier-workspace] document create failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось добавить документ компании' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.delete('/documents/:documentId', requireSupplierWrite, async (req: AuthRequest, res) => {
  const documentId = String(req.params.documentId || '').trim();
  if (!documentId || documentId.length > 128) {
    return res.status(400).json({ ok: false, error: 'Некорректный идентификатор документа' } satisfies ApiResponse);
  }

  try {
    const supplierId = req.user!.supplierId!;
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe<Array<{ id: string; status: string }>>(
        'SELECT "id", "status" FROM "suppliers" WHERE "id" = $1 FOR UPDATE',
        supplierId,
      );
      const supplier = await tx.supplier.findUnique({ where: { id: supplierId }, select: { status: true } });
      if (!supplier) return { kind: 'supplier_not_found' as const };
      if (supplier.status !== 'pending') return { kind: 'review_locked' as const };

      const document = await tx.supplierDocument.findFirst({
        where: { id: documentId, supplierId },
        select: { id: true, type: true },
      });
      if (!document) return { kind: 'document_not_found' as const };

      const removed = await tx.supplierDocument.deleteMany({
        where: { id: document.id, supplierId },
      });
      if (removed.count !== 1) throw new Error('SUPPLIER_DOCUMENT_DELETE_CONFLICT');

      await writeAuditLog({
        userId: req.user!.id,
        action: 'supplier.document_removed',
        entity: 'supplier_document',
        entityId: document.id,
        details: { supplierId, type: document.type },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return { kind: 'removed' as const, document };
    });

    if (result.kind === 'supplier_not_found') return res.status(404).json({ ok: false, error: 'Поставщик не найден' } satisfies ApiResponse);
    if (result.kind === 'document_not_found') return res.status(404).json({ ok: false, error: 'Документ не найден в этой компании' } satisfies ApiResponse);
    if (result.kind === 'review_locked') return res.status(409).json({ ok: false, error: 'Во время проверки документы нельзя удалять. Дождитесь решения платформы.' } satisfies ApiResponse);
    return res.json({ ok: true, data: { id: result.document.id, removed: true } } satisfies ApiResponse);
  } catch (error) {
    console.error('[supplier-workspace] document removal failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось удалить документ компании' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.get('/dashboard', requireSupplierCatalogRead, async (req: AuthRequest, res) => {
  try {
    const [data, overrides] = await Promise.all([
      buildSupplierDashboard(req.user!.supplierId!),
      getSupplierScopedPermissionOverrides(req),
    ]);
    const roleScopedData = projectSupplierDashboardForRole(data, req.user!.supplierRole, overrides);
    return res.json({ ok: true, data: serializeBigInt(roleScopedData) } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier dashboard error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить кабинет' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.get('/insights', requireSupplierCatalogRead, async (req: AuthRequest, res) => {
  try {
    const [insights, overrides] = await Promise.all([
      buildSupplierInsights(req.user!.supplierId!),
      getSupplierScopedPermissionOverrides(req),
    ]);
    return res.json({
      ok: true,
      data: projectSupplierInsightsForRole(insights, req.user!.supplierRole, overrides),
    } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier insights error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить рекомендации' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.get('/orders', requireSupplierOrdersRead, async (req: AuthRequest, res) => {
  try {
    const orders = await getSupplierOrders(req.user!.supplierId!);
    return res.json({ ok: true, data: orders } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier orders error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить заказы' } satisfies ApiResponse);
  }
});


function isSecureEvidenceUrl(value: unknown): boolean {
  const raw = String(value || '').trim();
  if (raw.length < 8 || raw.length > 2048) return false;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && Boolean(url.hostname);
  } catch {
    return false;
  }
}

supplierWorkspaceRouter.get('/orders/:id/fulfillment', requireSupplierOrdersRead, async (req: AuthRequest, res) => {
  try {
    const supplierId = req.user!.supplierId!;
    const orderId = String(req.params.id);
    const mine = await getSupplierOrders(supplierId);
    if (!(mine as any[]).some((order) => order.id === orderId)) {
      return res.status(404).json({ ok: false, error: 'Заказ не найден в текущем кабинете поставщика' } satisfies ApiResponse);
    }
    const [shipment, events] = await Promise.all([
      prisma.supplierShipment.findFirst({ where: { orderId, supplierId }, orderBy: { createdAt: 'desc' } }),
      prisma.supplierShipmentEvent.findMany({ where: { orderId, supplierId }, orderBy: { createdAt: 'asc' } }),
    ]);
    return res.json({ ok: true, data: { shipment, events } } satisfies ApiResponse);
  } catch {
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить данные отгрузки' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.post('/orders/:id/shipments', requireSupplierOrdersManage, async (req: AuthRequest, res) => {
  try {
    const supplierId = req.user!.supplierId!;
    const orderId = String(req.params.id);
    const mine = await getSupplierOrders(supplierId);
    if (!(mine as any[]).some((order) => order.id === orderId)) return res.status(404).json({ ok: false, error: 'Заказ не найден в текущем кабинете поставщика' });
    const carrier = String(req.body?.carrier || '').trim().slice(0, 100);
    const trackingNumber = String(req.body?.trackingNumber || '').trim().slice(0, 120);
    const trackingUrl = req.body?.trackingUrl ? String(req.body.trackingUrl).trim() : null;
    if (carrier.length < 2 || trackingNumber.length < 4) return res.status(400).json({ ok: false, error: 'Укажите перевозчика и корректный трек-номер' } satisfies ApiResponse);
    if (trackingUrl && !isSecureEvidenceUrl(trackingUrl)) return res.status(400).json({ ok: false, error: 'Ссылка отслеживания должна быть защищённым HTTPS-адресом' } satisfies ApiResponse);

    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ id: string; status: string; supplierId: string | null; items: unknown }>>(
        `SELECT "id","status","supplierId","items" FROM "orders" WHERE "id"=$1 FOR UPDATE`, orderId,
      );
      if (!locked[0]) return { kind: 'not_found' as const };
      const ownedProducts = await tx.product.findMany({ where: { supplierId }, select: { id: true } });
      const ownedProductIds = new Set(ownedProducts.map((product) => product.id));
      if (!orderHasSupplierLine(locked[0].items, supplierId, ownedProductIds, locked[0].supplierId)) return { kind: 'foreign_supplier' as const };
      const existing = await tx.supplierShipment.findFirst({ where: { orderId, supplierId } });
      if (existing) {
        const same = existing.carrier === carrier && existing.trackingNumber === trackingNumber && existing.trackingUrl === trackingUrl;
        return same ? { kind: 'idempotent' as const, shipment: existing, orderStatus: locked[0].status } : { kind: 'already_exists' as const };
      }
      if (!['packing', 'shipped'].includes(locked[0].status)) return { kind: 'invalid_status' as const };
      const shipment = await tx.supplierShipment.create({
        data: { id: uid(), orderId, supplierId, carrier, trackingNumber, trackingUrl, status: 'shipped', shippedAt: new Date(), createdByUserId: req.user!.id },
      });
      await tx.supplierShipmentEvent.create({
        data: {
          id: uid(), shipmentId: shipment.id, orderId, supplierId,
          eventType: 'DISPATCHED', toStatus: 'shipped',
          note: 'Отгрузка зарегистрирована поставщиком.', actorUserId: req.user!.id,
          metadata: { carrier, trackingNumber, trackingUrl },
        },
      });
      let orderStatus = locked[0].status;
      if (locked[0].supplierId === supplierId && locked[0].status === 'packing') {
        const update = await tx.order.updateMany({ where: { id: orderId, status: 'packing', supplierId }, data: { status: 'shipped' } });
        if (update.count !== 1) throw new Error('Статус заказа изменился. Обновите страницу.');
        orderStatus = 'shipped';
      }
      await writeAuditLog({
        action: 'SUPPLIER_SHIPMENT_CREATED',
        entity: 'supplier_shipment',
        entityId: shipment.id,
        details: { orderId, supplierId, carrier, trackingNumber },
        userId: req.user!.id,
      }, tx);
      return { kind: 'created' as const, shipment, orderStatus };
    });
    if (result.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Заказ не найден' } satisfies ApiResponse);
    if (result.kind === 'foreign_supplier') return res.status(403).json({ ok: false, error: 'Заказ закреплён за другим поставщиком' } satisfies ApiResponse);
    if (result.kind === 'already_exists') return res.status(409).json({ ok: false, error: 'Для этого заказа уже зарегистрирована отгрузка', code: 'SUPPLIER_SHIPMENT_ALREADY_EXISTS' } satisfies ApiResponse);
    if (result.kind === 'invalid_status') return res.status(409).json({ ok: false, error: 'Сначала переведите заказ в сборку', code: 'SUPPLIER_ORDER_NOT_PACKED' } satisfies ApiResponse);
    return res.status(result.kind === 'created' ? 201 : 200).json({ ok: true, data: { shipment: result.shipment, orderStatus: result.orderStatus, idempotent: result.kind === 'idempotent' } } satisfies ApiResponse);
  } catch (error: any) {
    if (String(error?.code || '') === 'P2002') return res.status(409).json({ ok: false, error: 'Этот трек-номер уже используется поставщиком', code: 'SUPPLIER_TRACKING_DUPLICATE' } satisfies ApiResponse);
    console.error('Supplier shipment create error:', safeErrorKind(error));
    return res.status(400).json({ ok: false, error: 'Не удалось зарегистрировать отгрузку' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.post('/orders/:id/delivery-confirmation', requireSupplierOrdersManage, async (req: AuthRequest, res) => {
  try {
    const supplierId = req.user!.supplierId!;
    const orderId = String(req.params.id);
    const mine = await getSupplierOrders(supplierId);
    if (!(mine as any[]).some((order) => order.id === orderId)) return res.status(404).json({ ok: false, error: 'Заказ не найден в текущем кабинете поставщика' });
    const proofUrl = String(req.body?.proofUrl || '').trim();
    const recipientName = String(req.body?.recipientName || '').trim().slice(0, 120);
    const deliveryNote = String(req.body?.note || '').trim().slice(0, 500) || null;
    if (!isSecureEvidenceUrl(proofUrl)) return res.status(400).json({ ok: false, error: 'Для подтверждения доставки нужна HTTPS-ссылка на доказательство вручения' } satisfies ApiResponse);
    if (recipientName.length < 2) return res.status(400).json({ ok: false, error: 'Укажите имя получателя' } satisfies ApiResponse);

    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ id: string; status: string; supplierId: string | null; items: unknown }>>(
        `SELECT "id","status","supplierId","items" FROM "orders" WHERE "id"=$1 FOR UPDATE`, orderId,
      );
      if (!locked[0]) return { kind: 'not_found' as const };
      const ownedProducts = await tx.product.findMany({ where: { supplierId }, select: { id: true } });
      const ownedProductIds = new Set(ownedProducts.map((product) => product.id));
      if (!orderHasSupplierLine(locked[0].items, supplierId, ownedProductIds, locked[0].supplierId)) return { kind: 'foreign_supplier' as const };
      const orderLines = Array.isArray(locked[0].items) ? locked[0].items as Array<Record<string, unknown>> : [];
      const legacyProductIds = locked[0].supplierId ? [] : [...new Set(orderLines.flatMap((line) => {
        const lineSupplierId = String(line.supplier_id ?? line.supplierId ?? '').trim();
        const productId = String(line.product_id ?? line.productId ?? '').trim();
        return !lineSupplierId && productId ? [productId] : [];
      }))];
      const legacyProducts = legacyProductIds.length > 0
        ? await tx.product.findMany({
            where: { id: { in: legacyProductIds } },
            select: { id: true, supplierId: true },
          })
        : [];
      const legacyProductOwners = new Map(legacyProducts.map((product) => [product.id, product.supplierId]));
      const shipment = await tx.supplierShipment.findFirst({ where: { orderId, supplierId } });
      if (!shipment) return { kind: 'shipment_required' as const };
      if (shipment.status === 'delivered') {
        const same = shipment.proofOfDeliveryUrl === proofUrl && shipment.recipientName === recipientName;
        if (!same) return { kind: 'already_delivered' as const };
        const orderShipments = await tx.supplierShipment.findMany({
          where: { orderId },
          select: { supplierId: true, status: true },
        });
        const allSuppliersDelivered = areAllSupplierShipmentsDelivered(
          locked[0].items,
          orderShipments,
          locked[0].supplierId,
          legacyProductOwners,
        );
        let orderCompleted = false;
        if (allSuppliersDelivered) {
          const orderUpdate = await tx.order.updateMany({
            where: { id: orderId, status: { in: ['packing', 'shipped'] } },
            data: { status: 'delivered', deliveredAt: new Date() },
          });
          // A previously completed order is also eligible for safe retry of
          // idempotent cashback release and inventory restock.
          orderCompleted = orderUpdate.count === 1 || locked[0].status === 'delivered';
        }
        return { kind: 'idempotent' as const, shipment, orderCompleted };
      }
      if (shipment.status !== 'shipped') return { kind: 'invalid_shipment_status' as const };
      const updated = await tx.supplierShipment.updateMany({
        where: { id: shipment.id, status: 'shipped' },
        data: { status: 'delivered', deliveredAt: new Date(), proofOfDeliveryUrl: proofUrl, recipientName, deliveryNote, deliveredByUserId: req.user!.id },
      });
      if (updated.count !== 1) throw new Error('Состояние отгрузки уже изменилось. Обновите страницу.');
      await tx.supplierShipmentEvent.create({
        data: {
          id: uid(), shipmentId: shipment.id, orderId, supplierId,
          eventType: 'DELIVERED', fromStatus: 'shipped', toStatus: 'delivered',
          note: deliveryNote || 'Поставка вручена получателю; доказательство сохранено.',
          actorUserId: req.user!.id, metadata: { proofOfDeliveryUrl: proofUrl, recipientName },
        },
      });
      const orderShipments = await tx.supplierShipment.findMany({
        where: { orderId },
        select: { supplierId: true, status: true },
      });
      const allSuppliersDelivered = areAllSupplierShipmentsDelivered(
        locked[0].items,
        orderShipments,
        locked[0].supplierId,
        legacyProductOwners,
      );
      let orderCompleted = false;
      if (allSuppliersDelivered) {
        // Only the transition from a non-completed order runs downstream
        // cashback release and inventory restock, regardless of which seller
        // recorded the final shipment proof.
        const orderUpdate = await tx.order.updateMany({
          where: { id: orderId, status: { in: ['packing', 'shipped'] } },
          data: { status: 'delivered', deliveredAt: new Date() },
        });
        orderCompleted = orderUpdate.count === 1;
      }
      await writeAuditLog({
        action: 'SUPPLIER_DELIVERY_CONFIRMED',
        entity: 'supplier_shipment',
        entityId: shipment.id,
        details: { orderId, supplierId, orderCompleted, recipientName },
        userId: req.user!.id,
      }, tx);
      return { kind: 'delivered' as const, shipment: await tx.supplierShipment.findUnique({ where: { id: shipment.id } }), orderCompleted };
    });
    if (result.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Заказ не найден' } satisfies ApiResponse);
    if (result.kind === 'foreign_supplier') return res.status(403).json({ ok: false, error: 'Заказ закреплён за другим поставщиком' } satisfies ApiResponse);
    if (result.kind === 'shipment_required') return res.status(409).json({ ok: false, error: 'Сначала зарегистрируйте отгрузку и трек-номер', code: 'SUPPLIER_SHIPMENT_REQUIRED' } satisfies ApiResponse);
    if (result.kind === 'invalid_shipment_status') return res.status(409).json({ ok: false, error: 'Отгрузка не находится в пути', code: 'SUPPLIER_SHIPMENT_NOT_IN_TRANSIT' } satisfies ApiResponse);
    if (result.kind === 'already_delivered') return res.status(409).json({ ok: false, error: 'Доставка уже подтверждена другим доказательством', code: 'SUPPLIER_DELIVERY_ALREADY_CONFIRMED' } satisfies ApiResponse);
    if ((result.kind === 'delivered' || result.kind === 'idempotent') && result.orderCompleted) {
      // These operations are idempotent. Repeating the same delivery proof
      // retries any post-delivery work that previously failed without creating
      // another shipment, ledger transfer or inventory movement.
      const { releaseOrderCashback } = await import('../dentcash/cashback.engine.js');
      await releaseOrderCashback(orderId).catch((error) => console.error('[dentcash release]', safeErrorKind(error)));
      const { restockFromOrder } = await import('../inventory/orderRestock.js');
      await restockFromOrder(orderId).catch((error) => console.error('[inventory restock]', safeErrorKind(error)));
    }
    return res.status(200).json({
      ok: true,
      data: {
        shipment: result.shipment,
        orderCompleted: result.kind === 'delivered' || result.kind === 'idempotent' ? result.orderCompleted : false,
        idempotent: result.kind === 'idempotent',
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier delivery confirmation error:', safeErrorKind(error));
    return res.status(400).json({ ok: false, error: 'Не удалось подтвердить доставку' } satisfies ApiResponse);
  }
});



async function supplierOwnsOrderLine(supplierId: string, disputeId: string, orderId: string, client: any = prisma): Promise<boolean> {
  const [order, requestedItems] = await Promise.all([
    client.order.findUnique({ where: { id: orderId }, select: { id: true, items: true, supplierId: true } }),
    client.marketplaceReturnItem.findMany({
      where: { disputeId, orderId, OR: [{ supplierId }, { supplierId: null }] },
      select: { lineIndex: true, productId: true, supplierId: true },
    }),
  ]);
  if (!order || requestedItems.length === 0) return false;
  const lines = Array.isArray(order.items) ? order.items as Array<Record<string, unknown>> : [];
  const productIds = [...new Set(requestedItems.map((item: { productId: string }) => item.productId))];
  const products = await client.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, supplierId: true },
  });
  const productOwners = new Map(products.map((product: { id: string; supplierId: string | null }) => [product.id, product.supplierId]));

  return requestedItems.some((item: { lineIndex: number; productId: string; supplierId: string | null }) => {
    const line = lines[item.lineIndex];
    if (!line || typeof line !== 'object' || Array.isArray(line)) return false;
    const productId = String(line.product_id ?? line.productId ?? '').trim();
    const lineSupplierId = String(line.supplier_id ?? line.supplierId ?? '').trim();
    const expectedSupplierId = lineSupplierId
      || String(order.supplierId || '').trim()
      || String(productOwners.get(productId) || '').trim();
    const itemSupplierMatches = !item.supplierId || item.supplierId === expectedSupplierId;
    return productId === item.productId && expectedSupplierId === supplierId && itemSupplierMatches;
  });
}

// Supplier answers are evidence for platform adjudication, not a financial instruction.
// Lock the canonical dispute while checking state, ownership and recording the response.
supplierWorkspaceRouter.post('/returns/:id/respond', requireSupplierOrdersManage, async (req: AuthRequest, res) => {
  const supplierId = req.user!.supplierId!;
  const disputeId = String(req.params.id);
  const responseType = String(req.body?.responseType || '').trim().toUpperCase();
  const note = String(req.body?.note || '').trim();
  if (!['ACKNOWLEDGE_RETURN_REQUEST', 'CONTEST_RETURN_REQUEST'].includes(responseType)) {
    return res.status(400).json({ ok: false, error: 'Выберите корректную позицию по претензии' } satisfies ApiResponse);
  }
  if (note.length < 10 || note.length > 2000) {
    return res.status(400).json({ ok: false, error: 'Комментарий должен содержать от 10 до 2000 символов' } satisfies ApiResponse);
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; refType: string; refId: string; status: string }>>`
        SELECT "id", "refType", "refId", "status"
        FROM "disputes"
        WHERE "id" = ${disputeId}
        FOR UPDATE
      `;
      const dispute = locked[0];
      // Non-owned and unsupported references return the same result to avoid claim enumeration.
      if (!dispute || !['order', 'shop_order'].includes(dispute.refType.trim().toLowerCase())) {
        return { status: 404, body: { ok: false, error: 'Претензия не найдена в заказах текущего поставщика' } };
      }
      if (!await supplierOwnsOrderLine(supplierId, disputeId, dispute.refId, tx)) {
        return { status: 404, body: { ok: false, error: 'Претензия не найдена в заказах текущего поставщика' } };
      }
      if (!['open', 'review', 'pending'].includes(dispute.status.trim().toLowerCase())) {
        return { status: 409, body: { ok: false, error: 'Претензия уже закрыта и не принимает ответы' } };
      }

      const existing = await tx.supplierDisputeResponse.findUnique({
        where: { disputeId_supplierId: { disputeId, supplierId } },
      });
      if (existing) {
        const same = existing.responseType === responseType && existing.note === note;
        if (!same) {
          return { status: 409, body: { ok: false, error: 'Ответ уже зарегистрирован; новая позиция требует рассмотрения платформой' } };
        }
        return { status: 200, body: { ok: true, data: { response: existing, idempotent: true } } };
      }

      const created = await tx.supplierDisputeResponse.create({
        data: { id: uid(), disputeId, orderId: dispute.refId, supplierId, responseType, note, actorUserId: req.user!.id },
      });
      await writeAuditLog({
        action: 'SUPPLIER_DISPUTE_RESPONDED',
        entity: 'supplier_dispute_response',
        entityId: created.id,
        details: { disputeId, orderId: dispute.refId, supplierId, responseType },
        userId: req.user!.id,
      }, tx);
      return { status: 201, body: { ok: true, data: { response: created, idempotent: false } } };
    });
    return res.status(outcome.status).json(outcome.body as ApiResponse);
  } catch (error: any) {
    console.error('Supplier dispute response error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось зарегистрировать ответ по претензии' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.patch('/orders/:id/status', requireSupplierOrdersManage, async (req: AuthRequest, res) => {
  try {
    const status = String(req.body?.status || '').toLowerCase();
    if (status === 'shipped') return res.status(409).json({ ok: false, error: 'Зарегистрируйте перевозчика и трек-номер в форме отгрузки', code: 'SUPPLIER_SHIPMENT_REQUIRED' } satisfies ApiResponse);
    if (status === 'delivered') return res.status(409).json({ ok: false, error: 'Доставка закрывается только с подтверждением вручения', code: 'SUPPLIER_DELIVERY_PROOF_REQUIRED' } satisfies ApiResponse);
    const allowed = ['packing', 'cancelled'];
    if (!allowed.includes(status)) return res.status(400).json({ ok: false, error: 'Недопустимый статус' } satisfies ApiResponse);

    const mine = await getSupplierOrders(req.user!.supplierId!);
    const owned = (mine as any[]).find((o) => o.id === req.params.id);
    if (!owned) {
      return res.status(404).json({ ok: false, error: 'Заказ не найден' } satisfies ApiResponse);
    }

    // Repeated cancellation requests are also the retry channel for a pending DentCash reversal.
    const cancellationRetry = status === 'cancelled' && owned.status === 'cancelled';
    // Enforce the order status state machine — no arbitrary jumps (audit F-2).
    if (!cancellationRetry && !canTransitionOrder(owned.status, status)) {
      return res.status(409).json({
        ok: false,
        error: `Недопустимый переход статуса: ${owned.status} → ${status}`,
      } satisfies ApiResponse);
    }

    let order;
    if (status === 'cancelled') {
      // Cancellation is order-wide. A supplier may initiate it only when every
      // line belongs to that supplier and the order is still unpaid cash-on-delivery.
      // Online payments require platform adjudication and a Finance Core refund;
      // a seller cannot cancel another seller's fulfilment or restore its stock.
      const supplierId = req.user!.supplierId!;
      const outcome = await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{
          id: string;
          status: string;
          paymentStatus: string;
          paymentMethod: string | null;
          meta: unknown;
          items: unknown;
          supplierId: string | null;
          cancelReason: string | null;
        }>>`
          SELECT "id", "status", "paymentStatus", "paymentMethod", "meta", "items", "supplierId", "cancelReason"
          FROM "orders"
          WHERE "id" = ${owned.id}
          FOR UPDATE
        `;
        if (!locked.length) return { kind: 'not_found' as const };
        const current = locked[0];
        const rawLines = Array.isArray(current.items) ? current.items : [];
        const legacyProductIds = [...new Set(rawLines.flatMap((rawLine) => {
          if (!rawLine || typeof rawLine !== 'object' || Array.isArray(rawLine)) return [];
          const line = rawLine as Record<string, unknown>;
          const lineSupplierId = String(line.supplier_id ?? line.supplierId ?? '').trim();
          if (lineSupplierId) return [];
          const productId = String(line.product_id ?? line.productId ?? '').trim();
          return productId ? [productId] : [];
        }))];
        const legacyProducts = !current.supplierId && legacyProductIds.length > 0
          ? await tx.product.findMany({
              where: { id: { in: legacyProductIds } },
              select: { id: true, supplierId: true },
            })
          : [];
        const legacyProductOwners = new Map(legacyProducts.map((product) => [product.id, product.supplierId]));
        const sellerIds = resolveOrderSupplierIds(current.items, current.supplierId, legacyProductOwners);
        if (!sellerIds || sellerIds.length !== 1 || sellerIds[0] !== supplierId) {
          return { kind: 'multi_supplier_or_unresolved' as const };
        }

        const shipment = await tx.supplierShipment.findFirst({
          where: { orderId: current.id },
          select: { id: true },
        });
        const meta = current.meta && typeof current.meta === 'object' && !Array.isArray(current.meta)
          ? current.meta as Record<string, unknown>
          : {};
        const paymentMethod = String(current.paymentMethod || meta.payment_method || '').trim().toLowerCase();

        if (current.status === 'cancelled') {
          if (current.cancelReason !== 'supplier_requested' || (shipment && shipment.id)) {
            return { kind: 'status_conflict' as const };
          }
          // Older supplier cancellations may have completed the order transition
          // but lost the DentCash reversal after a transient failure. Retrying
          // this endpoint is safe: reverseCashback uses ledger status claims.
          if (
            !['pending', 'cancelled'].includes(current.paymentStatus)
            || paymentMethod !== 'cash'
            || meta.paymentId
            || meta.paymentExternalId
            || meta.paymentOutcome
          ) {
            return { kind: 'platform_refund_required' as const };
          }
          const paymentIntent = await tx.payment.findFirst({
            where: {
              refType: { in: ['order', 'shop_order'] },
              refId: current.id,
              status: { in: ['pending', 'paid'] },
            },
            select: { id: true },
          });
          if (paymentIntent) return { kind: 'platform_refund_required' as const };

          const cancellation = meta.cancellation && typeof meta.cancellation === 'object' && !Array.isArray(meta.cancellation)
            ? meta.cancellation as Record<string, unknown>
            : {};
          const retryOrder = await tx.order.update({
            where: { id: current.id },
            data: {
              meta: {
                ...meta,
                cancellation: {
                  ...cancellation,
                  requestedBy: 'supplier',
                  requestedAt: typeof cancellation.requestedAt === 'string' ? cancellation.requestedAt : new Date().toISOString(),
                  refundPending: true,
                },
              },
            },
          });
          return { kind: 'refund_retry' as const, order: retryOrder };
        }

        if (!canTransitionOrder(current.status, 'cancelled')) return { kind: 'status_conflict' as const };
        if (!canSupplierCancelBeforeDispatch(current.status, Boolean(shipment))) {
          return { kind: 'after_dispatch' as const };
        }
        if (
          current.paymentStatus !== 'pending'
          || paymentMethod !== 'cash'
          || meta.paymentId
          || meta.paymentExternalId
          || meta.paymentOutcome
        ) {
          return { kind: 'platform_refund_required' as const };
        }
        const paymentIntent = await tx.payment.findFirst({
          where: {
            refType: { in: ['order', 'shop_order'] },
            refId: current.id,
            status: { in: ['pending', 'paid'] },
          },
          select: { id: true },
        });
        if (paymentIntent) return { kind: 'platform_refund_required' as const };

        const quantities = new Map<string, number>();
        for (const rawLine of rawLines) {
          if (!rawLine || typeof rawLine !== 'object' || Array.isArray(rawLine)) {
            return { kind: 'invalid_order_snapshot' as const };
          }
          const line = rawLine as Record<string, unknown>;
          const productId = String(line.product_id ?? line.productId ?? '').trim();
          const quantity = Number(line.quantity ?? line.qty ?? 1);
          if (!productId || !Number.isSafeInteger(quantity) || quantity <= 0) {
            return { kind: 'invalid_order_snapshot' as const };
          }
          quantities.set(productId, (quantities.get(productId) || 0) + quantity);
        }
        if (quantities.size === 0) return { kind: 'invalid_order_snapshot' as const };

        const products = await tx.product.findMany({
          where: { id: { in: [...quantities.keys()] } },
          select: { id: true },
        });
        if (products.length !== quantities.size) return { kind: 'inventory_product_missing' as const };

        // Compare-and-set the canonical row while the order lock is held.
        const now = new Date();
        const cancellation = meta.cancellation && typeof meta.cancellation === 'object' && !Array.isArray(meta.cancellation)
          ? meta.cancellation as Record<string, unknown>
          : {};
        const claimed = await tx.order.updateMany({
          where: { id: current.id, status: current.status, paymentStatus: 'pending' },
          data: {
            status: 'cancelled',
            paymentStatus: 'cancelled',
            cancelledAt: now,
            cancelReason: 'supplier_requested',
            meta: {
              ...meta,
              cancellation: {
                ...cancellation,
                requestedBy: 'supplier',
                requestedAt: now.toISOString(),
                refundPending: true,
              },
            },
          },
        });
        if (claimed.count !== 1) return { kind: 'status_conflict' as const };

        for (const [productId, quantity] of quantities) {
          const restored = await tx.product.updateMany({
            where: { id: productId },
            data: { stock: { increment: quantity } },
          });
          if (restored.count !== 1) throw new Error('SUPPLIER_ORDER_PRODUCT_MISSING');
        }
        return { kind: 'cancelled' as const, order: await tx.order.findUnique({ where: { id: current.id } }) };
      });

      if (outcome.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Заказ не найден' } satisfies ApiResponse);
      if (outcome.kind === 'multi_supplier_or_unresolved') {
        return res.status(409).json({
          ok: false,
          error: 'Поставщик не может отменить общий заказ с позициями других продавцов или неподтверждённым владельцем. Передайте претензию платформе.',
          code: 'SUPPLIER_MULTI_SELLER_CANCELLATION_BLOCKED',
        } satisfies ApiResponse);
      }
      if (outcome.kind === 'after_dispatch') {
        return res.status(409).json({
          ok: false,
          error: 'После регистрации отгрузки отмена и восстановление резерва выполняются только через платформенное рассмотрение.',
          code: 'SUPPLIER_CANCEL_AFTER_DISPATCH_BLOCKED',
        } satisfies ApiResponse);
      }
      if (outcome.kind === 'platform_refund_required') {
        return res.status(409).json({
          ok: false,
          error: 'Отмена оплаченного или онлайн-заказа требует решения платформы и возврата через Finance.',
          code: 'SUPPLIER_CANCEL_REQUIRES_PLATFORM_REFUND',
        } satisfies ApiResponse);
      }
      if (outcome.kind === 'invalid_order_snapshot' || outcome.kind === 'inventory_product_missing') {
        return res.status(409).json({
          ok: false,
          error: 'Состав заказа или связанные товары не позволяют безопасно восстановить резерв. Нужна проверка платформы.',
          code: 'SUPPLIER_CANCEL_INVENTORY_RECONCILIATION_REQUIRED',
        } satisfies ApiResponse);
      }
      if (outcome.kind === 'status_conflict') {
        return res.status(409).json({ ok: false, error: 'Статус заказа уже изменился' } satisfies ApiResponse);
      }
      order = outcome.order;
    } else {
      const claimed = await prisma.order.updateMany({
        where: { id: owned.id, status: owned.status },
        data: { status },
      });
      if (claimed.count === 0) return res.status(409).json({ ok: false, error: 'Статус заказа уже изменился' } satisfies ApiResponse);
      order = await prisma.order.findUnique({ where: { id: owned.id } });
    }
    if (!order) return res.status(409).json({ ok: false, error: 'Статус заказа уже изменился' } satisfies ApiResponse);

    if (status === 'delivered' || status === 'completed') {
      const { releaseOrderCashback } = await import('../dentcash/cashback.engine.js');
      // Full-order release: multi-supplier split needs per-line status (future).
      await releaseOrderCashback(order.id)
        .catch((err) => console.error('[dentcash release]', safeErrorKind(err)));

      // Коробка приехала — склад клиники должен узнать об этом сам.
      // Приход идемпотентен по ссылке на заказ, так что повторный перевод
      // в «доставлен» ничего не задвоит. Ошибка не валит смену статуса:
      // заказ доставлен независимо от того, удалось ли оприходовать.
      const { restockFromOrder } = await import('../inventory/orderRestock.js');
      await restockFromOrder(order.id)
        .catch((err) => console.error('[inventory restock]', safeErrorKind(err)));
    }
    if (!cancellationRetry) {
      await writeAuditLog({
        action: 'SUPPLIER_ORDER_STATUS_CHANGED',
        entity: 'order',
        entityId: order.id,
        details: { workflow: 'supplier-operations', queueKey: 'orders', fromStatus: owned.status, toStatus: status, supplierId: req.user!.supplierId },
        userId: req.user!.id,
      });
    }

    if (status === 'cancelled') {
      const cancellationMeta = order.meta && typeof order.meta === 'object' && !Array.isArray(order.meta)
        ? order.meta as Record<string, unknown>
        : {};
      const cancellation = cancellationMeta.cancellation && typeof cancellationMeta.cancellation === 'object' && !Array.isArray(cancellationMeta.cancellation)
        ? cancellationMeta.cancellation as Record<string, unknown>
        : {};
      try {
        const { reverseCashback } = await import('../dentcash/refund.service.js');
        await reverseCashback({
          refType: 'order',
          refId: order.id,
          reason: 'supplier_cancelled',
        });
        const completedAt = new Date().toISOString();
        const updatedOrder = await prisma.order.update({
          where: { id: order.id },
          data: {
            meta: {
              ...cancellationMeta,
              cancellation: {
                ...cancellation,
                requestedBy: 'supplier',
                refundPending: false,
                refundCompletedAt: completedAt,
              },
            },
          },
        });
        await writeAuditLog({
          action: cancellationRetry ? 'SUPPLIER_ORDER_CANCELLATION_REFUND_RETRIED' : 'SUPPLIER_ORDER_CANCELLATION_REFUNDED',
          entity: 'order',
          entityId: order.id,
          details: { supplierId: req.user!.supplierId, refundPending: false },
          userId: req.user!.id,
        }).catch(() => {});
        return res.json({ ok: true, data: updatedOrder, refundPending: false } satisfies ApiResponse & { refundPending: boolean });
      } catch (refundError) {
        console.error('[supplier order cancellation DentCash refund]', safeErrorKind(refundError));
        await prisma.order.update({
          where: { id: order.id },
          data: {
            meta: {
              ...cancellationMeta,
              cancellation: {
                ...cancellation,
                requestedBy: 'supplier',
                refundPending: true,
              },
            },
          },
        }).catch(() => {});
        await writeAuditLog({
          action: 'SUPPLIER_ORDER_CANCELLATION_REFUND_PENDING',
          entity: 'order',
          entityId: order.id,
          details: { supplierId: req.user!.supplierId, refundPending: true },
          userId: req.user!.id,
        }).catch(() => {});
        return res.status(202).json({ ok: true, data: order, refundPending: true, code: 'SUPPLIER_CANCELLATION_REFUND_PENDING' } satisfies ApiResponse & { refundPending: boolean; code: string });
      }
    }

    return res.json({ ok: true, data: order } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier order status error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось обновить статус' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.post('/promotions', requireSupplierWrite, async (req: AuthRequest, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body as Record<string, unknown>
      : {};
    const productId = String(body.productId || '').trim();
    const titleInput = typeof body.title === 'string' ? body.title.trim() : '';
    const discountPercent = Number(body.discountPercent);
    const cashbackInput = body.cashbackPercent == null ? '10' : String(body.cashbackPercent).trim();
    if (!/^(?:0|[1-9]\\d?)(?:\\.\\d{1,2})?$/.test(cashbackInput)) {
      return res.status(400).json({ ok: false, error: 'Кэшбэк должен быть от 0 до 15% с точностью до двух знаков' } satisfies ApiResponse);
    }
    const cashbackPercent = Number(cashbackInput);
    const startsAt = body.startsAt == null || body.startsAt === '' ? null : new Date(String(body.startsAt));
    const endsAt = body.endsAt == null || body.endsAt === '' ? null : new Date(String(body.endsAt));

    if (!productId) return res.status(400).json({ ok: false, error: 'productId обязателен' } satisfies ApiResponse);
    if (!Number.isSafeInteger(discountPercent) || discountPercent < 1 || discountPercent > 90) {
      return res.status(400).json({ ok: false, error: 'Скидка должна быть целым числом от 1 до 90%' } satisfies ApiResponse);
    }
    if (!Number.isFinite(cashbackPercent) || cashbackPercent < 0 || cashbackPercent > 15) {
      return res.status(400).json({ ok: false, error: 'Кэшбэк должен быть от 0 до 15%' } satisfies ApiResponse);
    }
    if (titleInput.length > 120) {
      return res.status(400).json({ ok: false, error: 'Название акции не должно превышать 120 символов' } satisfies ApiResponse);
    }
    if ((startsAt && !Number.isFinite(startsAt.getTime()))
      || (endsAt && !Number.isFinite(endsAt.getTime()))
      || (startsAt && endsAt && startsAt >= endsAt)) {
      return res.status(400).json({ ok: false, error: 'Проверьте даты начала и окончания акции' } satisfies ApiResponse);
    }

    const supplierId = req.user!.supplierId!;
    const label = titleInput || `Акция −${discountPercent}%`;
    const created = await prisma.$transaction(async (tx) => {
      // Serialize promotion target replacement per supplier. Without this lock, concurrent
      // edits can compute from the same stale productIds array and overwrite each other.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`supplier-promotions:${supplierId}`}))`;
      // Re-read the target after acquiring the supplier lock. Only an active
      // product still owned by this supplier can receive a public promotion.
      const product = await tx.product.findFirst({
        where: { id: productId, supplierId, isActive: true },
        select: { id: true, name: true },
      });
      if (!product) return null;

      // A supplier has one active product campaign and one product-scoped
      // cashback rule per product. Replacing the offer must retire both prior
      // records in the same transaction, including when cashback is set to 0.
      const priorPromotions = await tx.shopPromotion.findMany({
        where: { supplierId, isActive: true },
        select: { id: true, productIds: true, categoryIds: true },
      });
      const replacementPlan = planSupplierPromotionReplacement(priorPromotions, product.id);
      // Retire only the replaced product target. A shared product campaign
      // keeps its other targets; a category campaign remains active for its
      // category. Neither operation should silently remove unrelated offers.
      for (const update of replacementPlan.productIdUpdates) {
        await tx.shopPromotion.updateMany({
          where: { id: update.id, supplierId, isActive: true },
          data: { productIds: update.productIds },
        });
      }
      if (replacementPlan.deactivateIds.length > 0) {
        await tx.shopPromotion.updateMany({
          where: { id: { in: replacementPlan.deactivateIds }, supplierId, isActive: true },
          data: { isActive: false },
        });
      }
      const replacedCashbackRules = await tx.cashbackRule.updateMany({
        where: {
          ownerType: 'SUPPLIER',
          ownerId: supplierId,
          scope: 'PRODUCT',
          scopeKey: product.id,
          active: true,
        },
        data: { active: false },
      });

      const promotion = await tx.shopPromotion.create({
        data: {
          id: uid(),
          title: label,
          description: `Скидка ${discountPercent}% на товар «${product.name}»`,
          type: 'discount',
          discountPercent,
          productIds: [product.id],
          categoryIds: [],
          supplierId,
          minOrderAmount: null,
          usageLimit: null,
          isActive: true,
          startDate: startsAt,
          endDate: endsAt,
        },
      });
      const cashbackRateBps = Math.round(cashbackPercent * 100);
      const cashbackRule = cashbackRateBps > 0
        ? await tx.cashbackRule.create({
            data: {
              id: uid(),
              ownerType: 'SUPPLIER',
              ownerId: supplierId,
              scope: 'PRODUCT',
              scopeKey: product.id,
              rateBps: cashbackRateBps,
              active: true,
              startsAt,
              endsAt,
            },
          })
        : null;
      await writeAuditLog({
        action: 'SUPPLIER_PROMOTION_CREATED',
        entity: 'shop_promotion',
        entityId: promotion.id,
        details: {
          supplierId, productId: product.id, discountPercent, cashbackPercent,
          cashbackRateBps,
          startsAt: startsAt?.toISOString() || null,
          endsAt: endsAt?.toISOString() || null,
          replacedPromotionIds: replacementPlan.deactivateIds,
          updatedPromotionTargetIds: replacementPlan.productIdUpdates.map((item) => item.id),
          preservedCategoryPromotionIds: replacementPlan.preservedCategoryPromotionIds,
          replacedCashbackRuleCount: replacedCashbackRules.count,
        },
        userId: req.user!.id,
      }, tx);

      return {
        promotion,
        cashbackRule,
        productId: product.id,
        replacedPromotionIds: replacementPlan.deactivateIds,
        updatedPromotionTargetIds: replacementPlan.productIdUpdates.map((item) => item.id),
        preservedCategoryPromotionIds: replacementPlan.preservedCategoryPromotionIds,
        replacedCashbackRuleCount: replacedCashbackRules.count,
      };
    });
    if (!created) return res.status(404).json({ ok: false, error: 'Активный товар не найден в каталоге вашей компании' } satisfies ApiResponse);

    return res.status(201).json({
      ok: true,
      data: {
        id: created.promotion.id,
        promotion: created.promotion,
        cashbackRule: created.cashbackRule,
        productId: created.productId,
        title: label,
        discountPercent,
        cashbackPercent,
        active: true,
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier promotion error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось создать акцию' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.get('/cashback-rules', requireSupplierWrite, async (req: AuthRequest, res) => {
  try {
    const rules = await prisma.cashbackRule.findMany({
      where: { ownerType: 'SUPPLIER', ownerId: req.user!.supplierId! },
      orderBy: { updatedAt: 'desc' },
    });
    return res.json({ ok: true, data: serializeBigInt(rules) } satisfies ApiResponse);
  } catch (error) {
    console.error('Cashback rules list error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить правила кэшбэка' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.put('/cashback-rules', requireSupplierWrite, async (req: AuthRequest, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body as Record<string, unknown>
      : {};
    const supplierId = req.user!.supplierId!;
    const ruleId = typeof body.id === 'string' ? body.id.trim() : '';
    if (body.id != null && (!ruleId || ruleId.length > 128)) {
      return res.status(400).json({ ok: false, error: 'Некорректный идентификатор правила кэшбэка' } satisfies ApiResponse);
    }

    const existingById = ruleId
      ? await prisma.cashbackRule.findFirst({
          where: { id: ruleId, ownerType: 'SUPPLIER', ownerId: supplierId },
        })
      : null;
    if (ruleId && !existingById) {
      return res.status(404).json({ ok: false, error: 'Правило не найдено' } satisfies ApiResponse);
    }

    const scope = String(body.scope ?? existingById?.scope ?? 'ALL').trim().toUpperCase();
    if (!['ALL', 'CATEGORY', 'PRODUCT', 'OWN_BRAND'].includes(scope)) {
      return res.status(400).json({ ok: false, error: 'Некорректный scope' } satisfies ApiResponse);
    }

    const rawRate = body.rateBps ?? (body.percent != null ? Number(body.percent) * 100 : existingById?.rateBps);
    const numericRate = Number(rawRate);
    if (!Number.isFinite(numericRate) || numericRate < 0 || numericRate > 1500) {
      return res.status(400).json({ ok: false, error: 'Кэшбэк должен быть от 0 до 15%' } satisfies ApiResponse);
    }
    const rateBps = Math.round(numericRate);
    const active = body.active === undefined ? (existingById?.active ?? true) : body.active;
    if (typeof active !== 'boolean') {
      return res.status(400).json({ ok: false, error: 'Поле active должно быть логическим' } satisfies ApiResponse);
    }
    if (rateBps === 0 && active) {
      return res.status(400).json({ ok: false, error: 'Активное правило не может иметь нулевую ставку' } satisfies ApiResponse);
    }

    const rawScopeKey = body.scopeKey ?? body.productId ?? existingById?.scopeKey ?? null;
    let scopeKey: string | null = null;
    if (scope === 'PRODUCT') {
      if (typeof rawScopeKey !== 'string' || !rawScopeKey.trim() || rawScopeKey.trim().length > 128) {
        return res.status(400).json({ ok: false, error: 'Для правила товара укажите productId' } satisfies ApiResponse);
      }
      scopeKey = rawScopeKey.trim();
      const ownedProduct = await prisma.product.findFirst({
        where: { id: scopeKey, supplierId },
        select: { id: true },
      });
      if (!ownedProduct) {
        return res.status(404).json({ ok: false, error: 'Товар не найден в каталоге вашей компании' } satisfies ApiResponse);
      }
    } else if (scope === 'CATEGORY') {
      if (typeof rawScopeKey !== 'string' || !rawScopeKey.trim() || rawScopeKey.trim().length > 120) {
        return res.status(400).json({ ok: false, error: 'Для правила категории укажите название категории' } satisfies ApiResponse);
      }
      scopeKey = rawScopeKey.trim();
      const ownedCategoryProduct = await prisma.product.findFirst({
        where: {
          supplierId,
          category: { equals: scopeKey, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (!ownedCategoryProduct) {
        return res.status(404).json({ ok: false, error: 'В вашей компании нет товаров этой категории' } satisfies ApiResponse);
      }
    }
    // ALL and OWN_BRAND are supplier-wide selectors and never retain a foreign key.

    let startsAt: Date | null = null;
    let endsAt: Date | null = null;
    if (body.startsAt != null && body.startsAt !== '') {
      startsAt = new Date(String(body.startsAt));
      if (!Number.isFinite(startsAt.getTime())) {
        return res.status(400).json({ ok: false, error: 'Некорректная дата начала действия' } satisfies ApiResponse);
      }
    } else if (existingById && body.startsAt === undefined) {
      startsAt = existingById.startsAt;
    }
    if (body.endsAt != null && body.endsAt !== '') {
      endsAt = new Date(String(body.endsAt));
      if (!Number.isFinite(endsAt.getTime())) {
        return res.status(400).json({ ok: false, error: 'Некорректная дата окончания действия' } satisfies ApiResponse);
      }
    } else if (existingById && body.endsAt === undefined) {
      endsAt = existingById.endsAt;
    }
    if (startsAt && endsAt && startsAt >= endsAt) {
      return res.status(400).json({ ok: false, error: 'Дата окончания должна быть позже даты начала' } satisfies ApiResponse);
    }

    let capMinor: bigint | null | undefined;
    if (body.capTenge === null) capMinor = null;
    else if (body.capTenge !== undefined) {
      const capTenge = Number(body.capTenge);
      if (!Number.isFinite(capTenge) || capTenge < 0 || capTenge > 1_000_000_000) {
        return res.status(400).json({ ok: false, error: 'Некорректное ограничение суммы кэшбэка' } satisfies ApiResponse);
      }
      capMinor = capTenge > 0 ? tengeToMinor(capTenge) : null;
    } else {
      capMinor = existingById?.capMinor;
    }

    const saved = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`supplier-cashback:${supplierId}:${scope}:${scopeKey || ''}`}))`;
      const existing = ruleId
        ? await tx.cashbackRule.findFirst({
            where: { id: ruleId, ownerType: 'SUPPLIER', ownerId: supplierId },
          })
        : await tx.cashbackRule.findFirst({
            where: { ownerType: 'SUPPLIER', ownerId: supplierId, scope: scope as any, scopeKey },
            orderBy: { updatedAt: 'desc' },
          });
      if (ruleId && !existing) return null;

      const data = {
        scope: scope as any,
        scopeKey,
        rateBps,
        capMinor: capMinor === undefined ? null : capMinor,
        active,
        startsAt,
        endsAt,
      };
      const rule = existing
        ? await tx.cashbackRule.update({ where: { id: existing.id }, data })
        : await tx.cashbackRule.create({
            data: {
              id: uid(),
              ownerType: 'SUPPLIER',
              ownerId: supplierId,
              ...data,
            },
          });

      await writeAuditLog({
        userId: req.user!.id,
        action: existing ? 'supplier.cashback_rule_updated' : 'supplier.cashback_rule_created',
        entity: 'cashback_rule',
        entityId: rule.id,
        details: { supplierId, scope, scopeKey, rateBps, active },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return rule;
    });

    if (!saved) return res.status(404).json({ ok: false, error: 'Правило не найдено' } satisfies ApiResponse);
    return res.json({ ok: true, data: serializeBigInt(saved) } satisfies ApiResponse);
  } catch (error) {
    console.error('Cashback rules upsert error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось сохранить правило' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.delete('/cashback-rules/:id', requireSupplierWrite, async (req: AuthRequest, res) => {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.cashbackRule.findFirst({
        where: { id: req.params.id as string, ownerType: 'SUPPLIER', ownerId: req.user!.supplierId! },
      });
      if (!existing) return null;
      await tx.cashbackRule.delete({ where: { id: existing.id } });
      await writeAuditLog({
        userId: req.user!.id,
        action: 'supplier.cashback_rule_deleted',
        entity: 'cashback_rule',
        entityId: existing.id,
        details: { supplierId: req.user!.supplierId, scope: existing.scope, scopeKey: existing.scopeKey },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return existing;
    });
    if (!result) return res.status(404).json({ ok: false, error: 'Правило не найдено' } satisfies ApiResponse);
    return res.json({ ok: true, data: { id: result.id } } satisfies ApiResponse);
  } catch (error) {
    console.error('Cashback rule deletion error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось удалить правило' } satisfies ApiResponse);
  }
});


supplierWorkspaceRouter.get('/products', requireSupplierCatalogRead, async (req: AuthRequest, res) => {
  const products = await prisma.product.findMany({
    where: { supplierId: req.user!.supplierId },
    orderBy: { createdAt: 'desc' },
  });
  return res.json({ ok: true, data: products } satisfies ApiResponse);
});

supplierWorkspaceRouter.post('/products', requireSupplierWrite, async (req: AuthRequest, res) => {
  const parsed = parseSupplierProductInput(req.body, 'create');
  if (parsed.ok === false) {
    return res.status(400).json({ ok: false, error: parsed.error, code: 'SUPPLIER_PRODUCT_INVALID' } satisfies ApiResponse);
  }

  try {
    const product = await prisma.product.create({
      data: {
        id: uid(),
        ...parsed.data,
        supplier: { connect: { id: req.user!.supplierId! } },
      },
    });
    return res.status(201).json({ ok: true, data: product } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier create product error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при создании товара' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.patch('/products/:id', requireSupplierWrite, async (req: AuthRequest, res) => {
  try {
    const existing = await prisma.product.findFirst({
      where: { id: req.params.id as string, supplierId: req.user!.supplierId },
    });
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Товар не найден' } satisfies ApiResponse);
    }

    const parsed = parseSupplierProductInput(req.body, 'update');
    if (parsed.ok === false) {
      return res.status(400).json({ ok: false, error: parsed.error, code: 'SUPPLIER_PRODUCT_INVALID' } satisfies ApiResponse);
    }

    const product = await prisma.product.update({
      where: { id: existing.id },
      data: parsed.data,
    });
    return res.json({ ok: true, data: product } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier update product error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось обновить товар' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.delete('/products/:id', requireSupplierWrite, async (req: AuthRequest, res) => {
  const existing = await prisma.product.findFirst({
    where: { id: req.params.id as string, supplierId: req.user!.supplierId },
  });
  if (!existing) {
    return res.status(404).json({ ok: false, error: 'Товар не найден' } satisfies ApiResponse);
  }
  await prisma.product.delete({ where: { id: existing.id } });
  return res.json({ ok: true, data: { id: existing.id } } satisfies ApiResponse);
});

supplierWorkspaceRouter.get('/wallet', requireSupplierBillingRead, async (req: AuthRequest, res) => {
  const wallet = await getOrCreateWallet('SUPPLIER', req.user!.supplierId!);
  return res.json({ ok: true, data: serializeBigInt(wallet) } satisfies ApiResponse);
});

supplierWorkspaceRouter.post('/payouts', requireSupplierPayout, async (req: AuthRequest, res) => {
  const { amount, amountMinor } = req.body || {};
  if (amount === undefined && amountMinor === undefined) {
    return res.status(400).json({ ok: false, error: 'amount обязателен' } satisfies ApiResponse);
  }
  let minor: bigint;
  try {
    minor = amountMinor !== undefined ? parsePayoutAmountMinor(amountMinor) : parseTengeToMinor(amount);
  } catch {
    return res.status(400).json({ ok: false, error: 'Некорректная сумма' } satisfies ApiResponse);
  }
  // Through the service, not inline: the balance check that used to live here
  // compared against the raw wallet balance, so the same funds could be
  // requested any number of times. `requestPayout` checks what is actually
  // available — balance minus everything already requested and unresolved.
  try {
    const payout = await prisma.$transaction(async (tx) => {
      const created = await requestPayout({ ownerType: 'SUPPLIER', ownerId: req.user!.supplierId!, amountMinor: minor, idempotencyKey: req.get('Idempotency-Key') || undefined }, tx);
      await writeAuditLog({
        action: 'SUPPLIER_PAYOUT_REQUESTED',
        entity: 'payout',
        entityId: created.id,
        details: { supplierId: req.user!.supplierId!, amountMinor: created.amount.toString() },
        userId: req.user!.id,
      }, tx);
      return created;
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(payout) } satisfies ApiResponse);
  } catch (e: any) {
    if (e instanceof PayoutError) {
      return res.status(e.code === 'INSUFFICIENT_FUNDS' ? 409 : 400).json({ ok: false, error: e.message } satisfies ApiResponse);
    }
    throw e;
  }
});

supplierWorkspaceRouter.get('/analytics', requireSupplierCatalogRead, async (req: AuthRequest, res) => {
  try {
    const dash = await buildSupplierDashboard(req.user!.supplierId!);
    const analytics = {
      balanceMinor: dash.kpis.balanceMinor,
      earnedMinor: dash.kpis.earnedMinor,
      salesCount: dash.kpis.salesCount,
      productCount: dash.kpis.productCount,
      currency: dash.kpis.currency,
      orders30: dash.kpis.orders30,
      revenue30: dash.kpis.revenue30,
      avgRating: dash.kpis.avgRating,
      lowStockCount: dash.kpis.lowStockCount,
      openReturns: dash.kpis.openReturns,
      insights: dash.insights.slice(0, 5),
    };
    const overrides = await getSupplierScopedPermissionOverrides(req);
    return res.json({
      ok: true,
      data: projectSupplierAnalyticsForRole(analytics, req.user!.supplierRole, overrides),
    } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier analytics error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка аналитики' } satisfies ApiResponse);
  }
});

// ─── Delivery Zones ───

supplierWorkspaceRouter.get('/delivery-zones', requireSupplierWrite, async (req: AuthRequest, res) => {
  try {
    const zones = await prisma.deliveryZone.findMany({
      where: { supplierId: req.user!.supplierId },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    return res.json({ ok: true, data: zones } satisfies ApiResponse);
  } catch (error) {
    console.error('[supplier-workspace] delivery-zone list failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить зоны доставки' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.post('/delivery-zones', requireSupplierWrite, async (req: AuthRequest, res) => {
  const parsed = parseSupplierDeliveryZoneInput(req.body);
  if (parsed.ok === false) {
    return res.status(400).json({ ok: false, error: parsed.error, code: 'SUPPLIER_DELIVERY_ZONE_INVALID' } satisfies ApiResponse);
  }

  try {
    const zone = await prisma.$transaction(async (tx) => {
      const created = await tx.deliveryZone.create({
        data: {
          id: uid(),
          supplierId: req.user!.supplierId!,
          name: parsed.data.name!,
          cities: parsed.data.cities!,
          cost: parsed.data.cost!,
          freeFrom: parsed.data.freeFrom ?? null,
          estimatedDays: parsed.data.estimatedDays ?? null,
          isActive: parsed.data.isActive ?? true,
        },
      });
      await writeAuditLog({
        userId: req.user!.id,
        action: 'supplier.delivery_zone_created',
        entity: 'delivery_zone',
        entityId: created.id,
        details: { supplierId: req.user!.supplierId, name: created.name, cities: created.cities, cost: created.cost },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return created;
    });
    return res.status(201).json({ ok: true, data: zone } satisfies ApiResponse);
  } catch (error) {
    console.error('[supplier-workspace] delivery-zone creation failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось создать зону доставки' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.put('/delivery-zones/:id', requireSupplierWrite, async (req: AuthRequest, res) => {
  const parsed = parseSupplierDeliveryZoneInput(req.body, true);
  if (parsed.ok === false) {
    return res.status(400).json({ ok: false, error: parsed.error, code: 'SUPPLIER_DELIVERY_ZONE_INVALID' } satisfies ApiResponse);
  }

  try {
    const zone = await prisma.$transaction(async (tx) => {
      const existing = await tx.deliveryZone.findFirst({
        where: { id: req.params.id as string, supplierId: req.user!.supplierId },
      });
      if (!existing) return null;
      const updated = await tx.deliveryZone.update({
        where: { id: existing.id },
        data: parsed.data,
      });
      await writeAuditLog({
        userId: req.user!.id,
        action: 'supplier.delivery_zone_updated',
        entity: 'delivery_zone',
        entityId: updated.id,
        details: { supplierId: req.user!.supplierId, changedFields: Object.keys(parsed.data) },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return updated;
    });
    if (!zone) return res.status(404).json({ ok: false, error: 'Зона доставки не найдена' } satisfies ApiResponse);
    return res.json({ ok: true, data: zone } satisfies ApiResponse);
  } catch (error) {
    console.error('[supplier-workspace] delivery-zone update failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось обновить зону доставки' } satisfies ApiResponse);
  }
});

supplierWorkspaceRouter.delete('/delivery-zones/:id', requireSupplierWrite, async (req: AuthRequest, res) => {
  try {
    const deactivated = await prisma.$transaction(async (tx) => {
      const existing = await tx.deliveryZone.findFirst({
        where: { id: req.params.id as string, supplierId: req.user!.supplierId },
      });
      if (!existing) return false;
      await tx.deliveryZone.update({
        where: { id: existing.id },
        data: { isActive: false },
      });
      await writeAuditLog({
        userId: req.user!.id,
        action: 'supplier.delivery_zone_deactivated',
        entity: 'delivery_zone',
        entityId: existing.id,
        details: { supplierId: req.user!.supplierId, name: existing.name },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return true;
    });
    if (!deactivated) return res.status(404).json({ ok: false, error: 'Зона доставки не найдена' } satisfies ApiResponse);
    return res.json({ ok: true, data: { deactivated: true } } satisfies ApiResponse);
  } catch (error) {
    console.error('[supplier-workspace] delivery-zone deactivation failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось отключить зону доставки' } satisfies ApiResponse);
  }
});

export default supplierWorkspaceRouter;
