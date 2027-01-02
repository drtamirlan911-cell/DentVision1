import { safeErrorKind } from '../../lib/safeError.js';
import { Router } from 'express';
import { SupplierKind, SupplierStatus } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { requirePlatformOps } from '../../middleware/platformOps.js';
import { publish } from '../../lib/events.js';
import { paginate, paginatedResponse, uid } from '../../lib/helpers.js';
import { ensureLegalTrustPackage } from '../legal/legal.trust.service.js';
import { syncPersonFromSupplierMember, removePersonFromSupplierMember } from '../../lib/syncMembership.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { SUPPLIER_MARKETPLACE_SELECT } from './supplierPublicProjection.js';
import { parseSupplierDocumentInput } from '../supplier-workspace/supplierDocument.js';
import { parseSupplierRegistrationInput } from './supplierRegistration.js';
import { writeAuditLog } from '../compliance/audit.service.js';

// ─────────────────────────────────────────────────────────────────────────────
// Shop Governance — Suppliers (Phase 2, DENTVISION_V2_INTEGRATION_PLAN.md §5.1).
// Platform-managed supplier registry + verification pipeline. Reads are open to
// any authenticated user (marketplace); writes require `supplier.manage` AND
// the SUPERADMIN role (see requirePlatformOps — no request header is checked).
// Prefer /api/ops/suppliers for governance. Self-serve register stays open.
// ─────────────────────────────────────────────────────────────────────────────
export const suppliersRouter = Router();

suppliersRouter.use(authenticate);

const STATUS_TRANSITIONS: Record<SupplierStatus, SupplierStatus[]> = {
  pending: ['documents_review', 'suspended'],
  documents_review: ['verified', 'pending', 'suspended'],
  verified: ['official_partner', 'suspended'],
  official_partner: ['verified', 'suspended'],
  suspended: ['verified', 'pending'],
};

suppliersRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
    const { skip, take } = paginate(page, limit);
    const { kind, search } = req.query as Record<string, string | undefined>;

    const where: Record<string, unknown> = {
      isActive: true,
      status: { in: [SupplierStatus.verified, SupplierStatus.official_partner] },
    };
    if (kind) where.kind = kind;
    if (search) where.name = { contains: search, mode: 'insensitive' as const };

    const [data, total] = await Promise.all([
      prisma.supplier.findMany({
        where,
        skip,
        take,
        orderBy: { name: 'asc' },
        select: SUPPLIER_MARKETPLACE_SELECT,
      }),
      prisma.supplier.count({ where }),
    ]);

    return res.json({ ok: true, data: paginatedResponse(data, total, page, limit) } satisfies ApiResponse);
  } catch (error) {
    console.error('List suppliers error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при получении поставщиков' } satisfies ApiResponse);
  }
});

// Legal identity is scoped to the supplier organization, not globally to the user.
// This allows one account to own or operate multiple supplier companies safely.
async function ensureSupplierLegalPartner(
  supplier: { name: string; bin?: string | null; legalAddress?: string | null; contactPerson?: string | null; phone?: string | null; email?: string | null },
  userId: string,
  organizationId: string,
) {
  try {
    return await ensureLegalTrustPackage({
      userId,
      organizationId,
      type: 'SUPPLIER',
      legalName: supplier.name || '',
      bin: supplier.bin || '',
      director: supplier.contactPerson || '',
      address: supplier.legalAddress || '',
      iban: '',
      phone: supplier.phone || '',
      email: supplier.email || '',
      commission: 10,
    });
  } catch (e) {
    console.warn('[SUPPLIER] Legal partner onboarding failed (non-fatal):', safeErrorKind(e));
    return null;
  }
}

// POST /api/suppliers/register — self-serve, idempotent and transactionally provisioned.
suppliersRouter.post('/register', async (req: AuthRequest, res) => {
  const parsed = parseSupplierRegistrationInput(req.body);
  if (parsed.ok === false) {
    return res.status(400).json({
      ok: false,
      error: parsed.error,
      code: 'SUPPLIER_REGISTRATION_INVALID',
    } satisfies ApiResponse);
  }

  try {
    const userId = req.user!.id;
    const input = parsed.data;
    const normalizedName = input.name.toLocaleLowerCase('en-US');
    const registration = await prisma.$transaction(async (tx) => {
      // Serialize same-user/same-name submissions so two mobile retries cannot
      // create duplicate supplier companies before the first request completes.
      await tx.$executeRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        `supplier-register:${userId}:${normalizedName}`,
      );
      if (input.bin) {
        // Serialize BIN-level onboarding across different user accounts so two
        // people cannot create duplicate legal-company records concurrently.
        await tx.$executeRawUnsafe(
          'SELECT pg_advisory_xact_lock(hashtext($1))',
          `supplier-register-bin:${input.bin}`,
        );
      }

      const existingByBin = input.bin
        ? await tx.supplierMember.findFirst({
            where: { userId, supplier: { bin: input.bin } },
            include: { supplier: true },
          })
        : null;
      const existingMembership = existingByBin || await tx.supplierMember.findFirst({
        where: {
          userId,
          supplier: { name: { equals: input.name, mode: 'insensitive' } },
        },
        include: { supplier: true },
      });

      // A BIN already claimed by another supplier account is not an invitation.
      // Never auto-attach a new user or disclose the existing owner's identity.
      if (!existingMembership && input.bin) {
        const claimedBin = await tx.supplier.findFirst({
          where: { bin: input.bin },
          select: { id: true },
        });
        if (claimedBin) return { kind: 'bin_conflict' as const };
      }

      if (existingMembership) {
        const organization = await tx.organization.upsert({
          where: {
            originalType_originalId: {
              originalType: 'Supplier',
              originalId: existingMembership.supplierId,
            },
          },
          update: {
            name: existingMembership.supplier.name,
            phone: existingMembership.supplier.phone,
            email: existingMembership.supplier.email,
          },
          create: {
            id: uid(),
            name: existingMembership.supplier.name,
            type: 'SUPPLIER_COMPANY',
            phone: existingMembership.supplier.phone,
            email: existingMembership.supplier.email,
            originalType: 'Supplier',
            originalId: existingMembership.supplierId,
          },
        });
        return {
          kind: 'existing' as const,
          supplier: existingMembership.supplier,
          member: existingMembership,
          organization,
        };
      }

      const supplier = await tx.supplier.create({
        data: {
          name: input.name,
          kind: input.kind as SupplierKind,
          bin: input.bin || null,
          legalAddress: input.legalAddress || null,
          contactPerson: input.contactPerson
            || [req.user!.firstName, req.user!.lastName].filter(Boolean).join(' ')
            || null,
          phone: input.phone || null,
          email: input.email || req.user!.email || null,
          status: 'pending',
          commissionRate: 1000,
          members: { create: { userId, role: 'owner' } },
        },
        include: { members: true },
      });

      const organization = await tx.organization.upsert({
        where: {
          originalType_originalId: {
            originalType: 'Supplier',
            originalId: supplier.id,
          },
        },
        update: {
          name: supplier.name,
          phone: supplier.phone,
          email: supplier.email,
        },
        create: {
          id: uid(),
          name: supplier.name,
          type: 'SUPPLIER_COMPANY',
          phone: supplier.phone,
          email: supplier.email,
          originalType: 'Supplier',
          originalId: supplier.id,
        },
      });

      await writeAuditLog({
        userId,
        action: 'SUPPLIER_SELF_REGISTRATION_CREATED',
        entity: 'supplier',
        entityId: supplier.id,
        details: {
          supplierId: supplier.id,
          kind: supplier.kind,
          status: supplier.status,
        },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);

      return {
        kind: 'created' as const,
        supplier,
        member: supplier.members.find((member) => member.userId === userId) || null,
        organization,
      };
    });

    if (registration.kind === 'bin_conflict') {
      return res.status(409).json({
        ok: false,
        error: 'Компания с таким БИН уже зарегистрирована. Запросите приглашение у её владельца или обратитесь в поддержку.',
        code: 'SUPPLIER_BIN_ALREADY_REGISTERED',
      } satisfies ApiResponse);
    }

    // Legal onboarding is supplementary and non-fatal. Supplier, owner
    // membership and Organization are already committed as one unit.
    await ensureSupplierLegalPartner(registration.supplier, userId, registration.organization.id);

    if (!registration.member) {
      return res.status(503).json({
        ok: false,
        error: 'Компания создана, но участник кабинета не найден. Повторите активацию.',
        code: 'SUPPLIER_MEMBER_PROVISIONING_PENDING',
        data: {
          supplierId: registration.supplier.id,
          organizationId: registration.organization.id,
        },
      } satisfies ApiResponse);
    }

    try {
      await syncPersonFromSupplierMember(registration.member.id, registration.supplier.id, userId);
    } catch (error) {
      console.error('[SUPPLIER] workspace context sync pending:', safeErrorKind(error));
      return res.status(503).json({
        ok: false,
        error: 'Компания зарегистрирована. Не удалось активировать рабочий контекст; повторите действие для завершения.',
        code: 'SUPPLIER_CONTEXT_SYNC_PENDING',
        data: {
          supplierId: registration.supplier.id,
          organizationId: registration.organization.id,
        },
      } satisfies ApiResponse);
    }

    if (registration.kind === 'created') {
      try {
        const dvSupplier = await prisma.supplier.findFirst({ where: { name: 'DentVision' } });
        if (dvSupplier) {
          const existingCount = await prisma.product.count({ where: { supplierId: registration.supplier.id } });
          if (existingCount === 0) {
            const dvProducts = await prisma.product.findMany({
              where: { supplierId: dvSupplier.id, isActive: true },
              take: 200,
            });
            if (dvProducts.length > 0) {
              await prisma.product.createMany({
                data: dvProducts.map((product) => ({
                  id: uid(),
                  name: product.name,
                  brand: product.brand,
                  category: product.category,
                  categoryId: product.categoryId,
                  price: product.price,
                  oldPrice: product.oldPrice,
                  stock: product.stock,
                  minStock: product.minStock,
                  description: product.description,
                  imageUrl: product.imageUrl,
                  images: product.images,
                  rating: product.rating,
                  reviewCount: 0,
                  supplierId: registration.supplier.id,
                  ownBrand: false,
                  sku: product.sku,
                  unit: product.unit,
                  currency: product.currency,
                  tags: product.tags,
                  specs: product.specs,
                  manufacturer: product.manufacturer,
                  country: product.country,
                  compatibility: product.compatibility,
                  isActive: true,
                  sharedProductId: product.sharedProductId || product.id,
                })),
              });
            }
          }
        }
      } catch (error) {
        console.warn('[SUPPLIER] Starter catalog duplication failed (non-fatal):', safeErrorKind(error));
      }

      publish('supplier.status_changed', {
        supplierId: registration.supplier.id,
        status: 'pending',
        from: 'pending',
        to: 'pending',
        userId,
      });
    }

    return res.status(registration.kind === 'created' ? 201 : 200).json({
      ok: true,
      data: {
        ...registration.supplier,
        organizationId: registration.organization.id,
        alreadyExists: registration.kind === 'existing',
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier register error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось зарегистрировать поставщика' } satisfies ApiResponse);
  }
});

suppliersRouter.get('/:id', async (req: AuthRequest, res) => {
  try {
    const supplier = await prisma.supplier.findFirst({
      where: {
        id: req.params.id as string,
        isActive: true,
        status: { in: [SupplierStatus.verified, SupplierStatus.official_partner] },
      },
      select: SUPPLIER_MARKETPLACE_SELECT,
    });
    if (!supplier) return res.status(404).json({ ok: false, error: 'Поставщик не найден' } satisfies ApiResponse);
    return res.json({ ok: true, data: supplier } satisfies ApiResponse);
  } catch (error) {
    console.error('Get supplier error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при получении поставщика' } satisfies ApiResponse);
  }
});

suppliersRouter.post('/', requirePermission('supplier.manage'), requirePlatformOps, async (req: AuthRequest, res) => {
  try {
    const { name, kind, bin, legalAddress, contactPerson, phone, email } = req.body || {};
    if (!name) return res.status(400).json({ ok: false, error: 'Название обязательно' } satisfies ApiResponse);
    const supplier = await prisma.supplier.create({
      data: { name, kind: kind || 'SUPPLIER', bin: bin || null, legalAddress: legalAddress || null, contactPerson: contactPerson || null, phone: phone || null, email: email || null },
    });
    await prisma.organization.upsert({
      where: { originalType_originalId: { originalType: 'Supplier', originalId: supplier.id } },
      update: { name: supplier.name, phone: supplier.phone, email: supplier.email },
      create: { id: uid(), name: supplier.name, type: 'SUPPLIER_COMPANY', phone: supplier.phone, email: supplier.email, originalType: 'Supplier', originalId: supplier.id },
    });
    return res.status(201).json({ ok: true, data: supplier } satisfies ApiResponse);
  } catch (error) {
    console.error('Create supplier error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при создании поставщика' } satisfies ApiResponse);
  }
});

suppliersRouter.patch('/:id', requirePermission('supplier.manage'), requirePlatformOps, async (req: AuthRequest, res) => {
  try {
    const existing = await prisma.supplier.findUnique({ where: { id: req.params.id as string } });
    if (!existing) return res.status(404).json({ ok: false, error: 'Поставщик не найден' } satisfies ApiResponse);
    const b = req.body || {};
    const supplier = await prisma.supplier.update({
      where: { id: existing.id },
      data: {
        ...(b.name !== undefined && { name: b.name }), ...(b.kind !== undefined && { kind: b.kind }),
        ...(b.bin !== undefined && { bin: b.bin || null }), ...(b.legalAddress !== undefined && { legalAddress: b.legalAddress || null }),
        ...(b.contactPerson !== undefined && { contactPerson: b.contactPerson || null }), ...(b.phone !== undefined && { phone: b.phone || null }),
        ...(b.email !== undefined && { email: b.email || null }),
      },
    });
    await prisma.organization.upsert({
      where: { originalType_originalId: { originalType: 'Supplier', originalId: supplier.id } },
      update: { name: supplier.name, phone: supplier.phone, email: supplier.email },
      create: { id: uid(), name: supplier.name, type: 'SUPPLIER_COMPANY', phone: supplier.phone, email: supplier.email, originalType: 'Supplier', originalId: supplier.id },
    });
    return res.json({ ok: true, data: supplier } satisfies ApiResponse);
  } catch (error) {
    console.error('Update supplier error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при обновлении поставщика' } satisfies ApiResponse);
  }
});

suppliersRouter.post('/:id/status', requirePermission('supplier.manage'), requirePlatformOps, async (req: AuthRequest, res) => {
  try {
    const target = req.body?.status as SupplierStatus | undefined;
    if (!target || !(target in STATUS_TRANSITIONS)) return res.status(400).json({ ok: false, error: 'Некорректный статус' } satisfies ApiResponse);
    const existing = await prisma.supplier.findUnique({ where: { id: req.params.id as string } });
    if (!existing) return res.status(404).json({ ok: false, error: 'Поставщик не найден' } satisfies ApiResponse);
    if (existing.status === target) return res.json({ ok: true, data: existing } satisfies ApiResponse);
    const allowed = STATUS_TRANSITIONS[existing.status] || [];
    if (!allowed.includes(target)) return res.status(409).json({ ok: false, error: `Недопустимый переход: ${existing.status} → ${target}` } satisfies ApiResponse);
    const supplier = await prisma.supplier.update({ where: { id: existing.id }, data: { status: target } });
    publish('supplier.status_changed', { supplierId: supplier.id, status: target, from: existing.status, to: target, userId: req.user?.id });
    return res.json({ ok: true, data: supplier } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier status error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при смене статуса' } satisfies ApiResponse);
  }
});

suppliersRouter.get('/:id/members', requirePermission('supplier.manage'), requirePlatformOps, async (req: AuthRequest, res) => {
  const members = await prisma.supplierMember.findMany({ where: { supplierId: req.params.id as string }, orderBy: { createdAt: 'asc' } });
  return res.json({ ok: true, data: members } satisfies ApiResponse);
});

suppliersRouter.post('/:id/members', requirePermission('supplier.manage'), requirePlatformOps, async (req: AuthRequest, res) => {
  try {
    const { userId, email, role } = req.body || {};
    const supplier = await prisma.supplier.findUnique({ where: { id: req.params.id as string } });
    if (!supplier) return res.status(404).json({ ok: false, error: 'Поставщик не найден' } satisfies ApiResponse);
    let resolvedUserId = userId as string | undefined;
    if (!resolvedUserId && email) {
      const u = await prisma.user.findUnique({ where: { email: String(email).toLowerCase().trim() }, select: { id: true } });
      if (!u) return res.status(404).json({ ok: false, error: 'Пользователь с таким email не найден' } satisfies ApiResponse);
      resolvedUserId = u.id;
    }
    if (!resolvedUserId) return res.status(400).json({ ok: false, error: 'userId или email обязателен' } satisfies ApiResponse);
    const user = await prisma.user.findUnique({ where: { id: resolvedUserId }, select: { id: true } });
    if (!user) return res.status(404).json({ ok: false, error: 'Пользователь не найден' } satisfies ApiResponse);
    const member = await prisma.supplierMember.upsert({
      where: { userId_supplierId: { userId: resolvedUserId, supplierId: supplier.id } },
      create: { userId: resolvedUserId, supplierId: supplier.id, role: role || 'owner' },
      update: { role: role || 'owner' },
    });
    await syncPersonFromSupplierMember(member.id, supplier.id, resolvedUserId);
    return res.status(201).json({ ok: true, data: member } satisfies ApiResponse);
  } catch (error) {
    console.error('Add supplier member error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при добавлении участника' } satisfies ApiResponse);
  }
});

suppliersRouter.delete('/:id/members/:userId', requirePermission('supplier.manage'), requirePlatformOps, async (req: AuthRequest, res) => {
  try {
    const deleted = await prisma.supplierMember.delete({ where: { userId_supplierId: { userId: req.params.userId as string, supplierId: req.params.id as string } } });
    await removePersonFromSupplierMember(deleted.id);
    return res.json({ ok: true, data: { ok: true } } satisfies ApiResponse);
  } catch {
    return res.status(404).json({ ok: false, error: 'Участник не найден' } satisfies ApiResponse);
  }
});

suppliersRouter.post('/:id/documents', requirePermission('supplier.manage'), requirePlatformOps, async (req: AuthRequest, res) => {
  const parsed = parseSupplierDocumentInput(req.body);
  if ('error' in parsed) return res.status(400).json({ ok: false, error: parsed.error, code: 'SUPPLIER_DOCUMENT_INVALID' } satisfies ApiResponse);

  try {
    const supplierId = String(req.params.id || '');
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe<Array<{ id: string }>>(
        'SELECT "id" FROM "suppliers" WHERE "id" = $1 FOR UPDATE',
        supplierId,
      );
      const supplier = await tx.supplier.findUnique({ where: { id: supplierId }, select: { status: true } });
      if (!supplier) return { kind: 'supplier_not_found' as const };
      if (!['pending', 'documents_review'].includes(supplier.status)) return { kind: 'profile_locked' as const };

      const doc = await tx.supplierDocument.create({
        data: { supplierId, type: parsed.data.type, url: parsed.data.url },
        select: { id: true, type: true, url: true, verified: true, createdAt: true },
      });
      await writeAuditLog({
        userId: req.user!.id,
        action: 'supplier.document_added_by_platform',
        entity: 'supplier_document',
        entityId: doc.id,
        details: { supplierId, type: doc.type },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return { kind: 'created' as const, document: doc };
    });

    if (result.kind === 'supplier_not_found') return res.status(404).json({ ok: false, error: 'Поставщик не найден' } satisfies ApiResponse);
    if (result.kind === 'profile_locked') return res.status(409).json({ ok: false, error: 'Документы нельзя менять после подтверждения поставщика' } satisfies ApiResponse);
    return res.status(201).json({ ok: true, data: result.document } satisfies ApiResponse);
  } catch (error) {
    console.error('Supplier document error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при добавлении документа' } satisfies ApiResponse);
  }
});

export default suppliersRouter;
