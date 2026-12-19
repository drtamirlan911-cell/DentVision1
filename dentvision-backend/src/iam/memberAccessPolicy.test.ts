import { describe, expect, it } from 'vitest';
import {
  canGrantMemberPermission,
  isProtectedOrganizationOwner,
  validateMemberPermissionOverrides,
} from './memberAccessPolicy.js';

const known = new Set([
  'patients.read', 'patients.write', 'billing.manage', 'medical.manage', 'staff.manage', 'admin.read',
  'shop.write', 'orders.read', 'orders.manage',
]);

describe('member access policy', () => {
  it('allows an additional permission only when the manager already holds it', () => {
    expect(canGrantMemberPermission('patients.write', ['patients.write', 'staff.write'])).toBe(true);
    expect(canGrantMemberPermission('patients.read', ['patients.write', 'staff.write'])).toBe(true);
    expect(canGrantMemberPermission('patients.write', ['patients.read', 'staff.write'])).toBe(false);
    expect(canGrantMemberPermission('billing.manage', ['billing.manage', 'staff.write'])).toBe(false);
  });

  it('requires staff.manage to grant sensitive permissions', () => {
    expect(canGrantMemberPermission('billing.manage', ['billing.manage', 'staff.manage'])).toBe(true);
    expect(canGrantMemberPermission('medical.manage', ['medical.manage', 'staff.write'])).toBe(false);
    expect(canGrantMemberPermission('staff.write', ['staff.write'])).toBe(false);
    expect(canGrantMemberPermission('staff.write', ['staff.manage'])).toBe(true);
  });

  it('supports supplier-specific catalog and order grants without delegating order administration to managers', () => {
    expect(canGrantMemberPermission('shop.write', ['shop.manage', 'staff.manage'])).toBe(true);
    expect(canGrantMemberPermission('orders.read', ['orders.manage'])).toBe(true);
    expect(canGrantMemberPermission('orders.read', ['orders.manage', 'staff.manage'])).toBe(true);
    expect(canGrantMemberPermission('orders.manage', ['orders.manage'])).toBe(false);
    expect(canGrantMemberPermission('orders.manage', ['orders.manage', 'staff.manage'])).toBe(true);

    const result = validateMemberPermissionOverrides(
      [
        { permissionKey: 'orders.read', effect: 'ALLOW', reason: 'Просмотр заказов без изменения статусов' },
        { permissionKey: 'orders.manage', effect: 'DENY', reason: 'Запрет управления отгрузкой' },
      ],
      known,
      ['orders.manage', 'staff.manage'],
    );
    expect(result.ok).toBe(true);
  });

  it('never lets an organization manager grant platform permissions', () => {
    expect(canGrantMemberPermission('admin.read', ['*'])).toBe(false);
    expect(canGrantMemberPermission('security.manage', ['*'])).toBe(false);
  });

  it('validates and normalizes allow/deny overrides', () => {
    const result = validateMemberPermissionOverrides(
      [
        { permissionKey: 'patients.write', effect: 'ALLOW', reason: 'Ведение карточек' },
        { permissionKey: 'billing.manage', effect: 'DENY' },
      ],
      known,
      ['patients.write', 'billing.manage', 'staff.manage'],
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.overrides.map((row) => row.effect)).toEqual(['ALLOW', 'DENY']);
      expect(result.overrides[1].reason).toBeNull();
    }
  });

  it('rejects duplicate, unknown, privileged and unauthorized grants', () => {
    expect(validateMemberPermissionOverrides(
      [{ permissionKey: 'patients.read', effect: 'ALLOW' }, { permissionKey: 'patients.read', effect: 'DENY' }],
      known,
      ['patients.read', 'staff.manage'],
    ).ok).toBe(false);
    expect(validateMemberPermissionOverrides([{ permissionKey: 'unknown.read', effect: 'DENY' }], known, ['*']).ok).toBe(false);
    expect(validateMemberPermissionOverrides([{ permissionKey: 'admin.read', effect: 'DENY' }], known, ['*']).ok).toBe(false);
    expect(validateMemberPermissionOverrides([{ permissionKey: 'medical.manage', effect: 'ALLOW' }], known, ['medical.manage', 'staff.write']).ok).toBe(false);
  });

  it('rejects expired override timestamps', () => {
    const result = validateMemberPermissionOverrides(
      [{ permissionKey: 'patients.read', effect: 'DENY', expiresAt: '2020-01-01T00:00:00.000Z' }],
      known,
      [],
      new Date('2026-12-13T00:00:00.000Z'),
    );
    expect(result).toMatchObject({ ok: false });
  });

  it('identifies protected owner roles across organization types', () => {
    expect(isProtectedOrganizationOwner(['dental_lab_owner'])).toBe(true);
    expect(isProtectedOrganizationOwner(['employer_owner'])).toBe(true);
    expect(isProtectedOrganizationOwner(['director'])).toBe(true);
    expect(isProtectedOrganizationOwner(['medical_lab_technician'])).toBe(false);
  });
});
