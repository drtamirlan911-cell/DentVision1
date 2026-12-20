import type { NextFunction, Response } from 'express';
import prisma from '../../lib/prisma.js';
import { resolveUserPermissionOverrides } from '../../lib/resolvePermissions.js';
import { safeErrorKind } from '../../lib/safeError.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { canSupplierWorkspacePermission, type SupplierWorkspacePermission } from './supplierAccessPolicy.js';

/**
 * Shared permission boundary for supplier-owned catalogue mutations.
 *
 * The supplier id comes only from the authenticated supplier context. Membership
 * is re-read on every request; a JWT is not a permanent membership grant. When
 * an Organization context is present it must be the canonical Organization for
 * that exact supplier before any personal overrides are loaded.
 */
export function requireSupplierWorkspacePermission(permission: SupplierWorkspacePermission, message?: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const userId = String(req.user?.id || '').trim();
    const supplierId = String(req.user?.supplierId || '').trim();
    if (!userId || !supplierId) {
      return res.status(403).json({
        ok: false,
        error: 'Требуется активный контекст поставщика',
        code: 'SUPPLIER_CONTEXT_REQUIRED',
      } satisfies ApiResponse);
    }

    try {
      const membership = await prisma.supplierMember.findUnique({
        where: { userId_supplierId: { userId, supplierId } },
        select: { role: true },
      });
      if (!membership) {
        return res.status(403).json({
          ok: false,
          error: 'Доступ к компании поставщика отозван',
          code: 'SUPPLIER_MEMBERSHIP_REVOKED',
        } satisfies ApiResponse);
      }

      const supplier = await prisma.supplier.findUnique({
        where: { id: supplierId },
        select: { isActive: true, status: true },
      });
      if (!supplier || supplier.isActive !== true || String(supplier.status || '').toLowerCase() === 'suspended') {
        return res.status(403).json({
          ok: false,
          error: 'Компания поставщика временно не может изменять каталог',
          code: 'SUPPLIER_NOT_ACTIVE',
        } satisfies ApiResponse);
      }

      const activeOrganizationId = String(req.user?.organizationId || '').trim();
      const organization = activeOrganizationId
        ? await prisma.organization.findUnique({
            where: { id: activeOrganizationId },
            select: { id: true, type: true, originalType: true, originalId: true, archivedAt: true },
          })
        : await prisma.organization.findFirst({
            where: { type: 'SUPPLIER_COMPANY', originalType: 'Supplier', originalId: supplierId },
            select: { id: true, type: true, originalType: true, originalId: true, archivedAt: true },
          });

      let overrides = { allowed: [] as string[], denied: [] as string[] };
      if (organization) {
        if (organization.archivedAt
          || String(organization.type || '').toUpperCase() !== 'SUPPLIER_COMPANY'
          || String(organization.originalType || '').toLowerCase() !== 'supplier'
          || organization.originalId !== supplierId) {
          return res.status(403).json({
            ok: false,
            error: 'Активный контекст не соответствует компании поставщика',
            code: 'SUPPLIER_CONTEXT_MISMATCH',
          } satisfies ApiResponse);
        }
        overrides = await resolveUserPermissionOverrides(userId, organization.id);
      } else if (activeOrganizationId) {
        return res.status(403).json({
          ok: false,
          error: 'Активный контекст не соответствует компании поставщика',
          code: 'SUPPLIER_CONTEXT_MISMATCH',
        } satisfies ApiResponse);
      }

      if (!canSupplierWorkspacePermission(membership.role, permission, overrides)) {
        return res.status(403).json({
          ok: false,
          error: message || 'Недостаточно прав для изменения каталога поставщика',
          code: 'SUPPLIER_PERMISSION_REQUIRED',
        } satisfies ApiResponse);
      }

      return next();
    } catch (error) {
      console.error('[supplier-permission] permission resolution failed:', safeErrorKind(error));
      return res.status(503).json({
        ok: false,
        error: 'Не удалось проверить права доступа поставщика',
        code: 'SUPPLIER_PERMISSION_UNAVAILABLE',
      } satisfies ApiResponse);
    }
  };
}
