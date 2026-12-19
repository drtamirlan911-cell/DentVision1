import { describe, expect, it } from 'vitest';
import { pagesForCaller, PERMISSIONS, permissionsForRole, roleHasPermission } from '../lib/permissions.js';

describe('supplier workspace permission catalog', () => {
  it('registers catalogue write and separate order read/manage keys for IAM overrides', () => {
    expect(Object.values(PERMISSIONS)).toEqual(expect.arrayContaining([
      'shop.write',
      'orders.read',
      'orders.manage',
    ]));
  });
});

describe('permissionsForRole', () => {
  it('SUPERADMIN gets wildcard', () => {
    expect(permissionsForRole('SUPERADMIN')).toEqual(['*']);
  });

  it('PLATFORM_OWNER gets platform governance but no clinical or patient permissions', () => {
    const permissions = permissionsForRole('PLATFORM_OWNER');
    expect(permissions).not.toEqual(['*']);
    expect(permissions).toContain('admin.read');
    expect(permissions).toContain('admin.manage');
    expect(permissions).toContain('platform.manage');
    expect(permissions).toContain('audit.read');
    expect(permissions).not.toContain('backup.read');
    expect(permissions).not.toContain('bi.read');
    expect(roleHasPermission('PLATFORM_OWNER', 'bi.clinic')).toBe(false);
    for (const forbidden of [
      'patients.read', 'patients.write', 'medical.read', 'medical.write',
      'medical.manage', 'appointments.read', 'appointments.write',
      'billing.read', 'billing.manage', 'inventory.read', 'lab.read', 'staff.read',
    ]) {
      expect(permissions).not.toContain(forbidden);
      expect(roleHasPermission('PLATFORM_OWNER', forbidden)).toBe(false);
    }
    expect(roleHasPermission('PLATFORM_OWNER', 'admin.read')).toBe(true);
    expect(roleHasPermission('PLATFORM_OWNER', 'platform.manage')).toBe(true);
    expect(roleHasPermission('PLATFORM_OWNER', 'audit.read')).toBe(true);
    expect(roleHasPermission('PLATFORM_OWNER', 'anything' as any)).toBe(false);
    expect(permissionsForRole('SUPERADMIN')).toEqual(['*']);
  });

  it('OWNER has full clinic access', () => {
    const p = permissionsForRole('OWNER');
    expect(p).toContain('patients.read');
    expect(p).toContain('patients.write');
    expect(p).toContain('patients.delete');
    expect(p).toContain('billing.manage');
    expect(p).toContain('bi.read');
    expect(p).toContain('staff.manage');
  });

  it('OWNER/ADMIN can browse the academy marketplace but not govern the platform-wide Academy/Lecturer registry', () => {
    // `academy.manage` gates academy.routes.ts, which creates/edits/deletes
    // Academy records and runs the lecturer expert-verification pipeline with
    // no clinic scoping anywhere in that router — it's platform governance,
    // not a clinic-level admin action. Granting it to every clinic's OWNER/ADMIN
    // let any clinic touch any other academy's registry (found live in an audit).
    // The DB-seeded Person/Role graph already scopes it to a dedicated
    // `lecturer` role only (prisma/seed-permissions.ts) — this hardcoded
    // fallback matrix must agree, not re-grant it through the back door.
    for (const role of ['OWNER', 'ADMIN'] as const) {
      const p = permissionsForRole(role);
      expect(p).toContain('academy.read');
      expect(p).not.toContain('academy.manage');
    }
  });

  it('DIRECTOR is OWNER-equivalent', () => {
    expect(permissionsForRole('DIRECTOR')).toEqual(permissionsForRole('OWNER'));
  });

  it('DOCTOR has clinical read/write but no billing admin', () => {
    const p = permissionsForRole('DOCTOR');
    expect(p).toContain('patients.read');
    expect(p).toContain('patients.write');
    expect(p).toContain('medical.read');
    expect(p).toContain('appointments.write');
    expect(p).not.toContain('billing.manage');
    expect(p).not.toContain('patients.delete');
  });

  it('ASSISTANT is read-mostly clinical', () => {
    const p = permissionsForRole('ASSISTANT');
    expect(p).toContain('patients.read');
    expect(p).not.toContain('patients.write');
    expect(p).toContain('appointments.write'); // can write appointments
    expect(p).not.toContain('billing.read');
  });

  it('CASHIER is a branch-scoped financial role, not an ADMIN alias', () => {
    const p = permissionsForRole('CASHIER');
    expect(p).toContain('patients.read');
    expect(p).toContain('appointments.read');
    expect(p).toContain('billing.read');
    expect(p).toContain('billing.write');
    expect(p).toContain('billing.manage');
    expect(p).toContain('shop.read');
    expect(p).not.toContain('medical.read');
    expect(p).not.toContain('medical.write');
    expect(p).not.toContain('inventory.read');
    expect(p).not.toContain('settings.manage');
    expect([...p].sort()).not.toEqual([...permissionsForRole('ADMIN')].sort());
  });

  it('SUPPORT is restricted to the ticket center and has no platform data permissions', () => {
    const p = permissionsForRole('SUPPORT');
    expect(p).toEqual([]);
    for (const key of [
      'patients.read', 'appointments.read', 'medical.read', 'billing.read',
      'bi.read', 'analytics.read', 'shop.read', 'admin.read', 'backup.read',
    ]) expect(p).not.toContain(key);
  });

  it('MANAGER has operational permissions without clinical-chart or clinic-settings grants', () => {
    const p = permissionsForRole('MANAGER');
    expect(p).toContain('patients.read');
    expect(p).toContain('inventory.write');
    expect(p).toContain('billing.read');
    expect(p).not.toContain('medical.read');
    expect(p).not.toContain('settings.manage');
  });

  it('LAB has lab/referral permissions but no clinic-wide patient or inventory grants', () => {
    const p = permissionsForRole('LAB');
    expect(p).toContain('lab.write');
    expect(p).not.toContain('patients.read');
    expect(p).not.toContain('patients.write');
    expect(p).not.toContain('inventory.read');
  });

  it('STUDENT can use personal learning/career surfaces without clinic or employer-management grants', () => {
    const p = permissionsForRole('STUDENT');
    expect(p).toContain('academy.read');
    expect(p).not.toContain('patients.read');
    expect(p).not.toContain('patients.write');
    expect(p).not.toContain('medical.read');
    expect(p).not.toContain('appointments.read');
    // CareerWorkspace reads/writes only the authenticated user's own resume,
    // applications, invitations, interviews and offers. Employer vacancy and
    // hiring-pipeline actions stay behind explicit jobs.* permissions.
    expect(p).not.toContain('jobs.read');
    expect(p).not.toContain('jobs.write');
    expect(p).not.toContain('jobs.manage');
  });

  it('unknown/empty role yields no permissions', () => {
    expect(permissionsForRole(null)).toEqual([]);
    expect(permissionsForRole('NOPE')).toEqual([]);
  });
});

describe('clinic receptionist page boundary', () => {
  it.each(['RECEPTION', 'RECEPTIONIST'])('%s gets intake pages without clinical visit or chart workspaces', (role) => {
    const pages = pagesForCaller(
      ['patients.read', 'appointments.read', 'billing.read', 'diagnostics.read'],
      role,
    );

    expect(pages).toEqual(expect.arrayContaining([
      'schedule',
      'reminders',
      'patients',
      'pricelist',
      'diagnostics-referrals',
      'profile',
    ]));
    for (const forbidden of ['visits', 'medical-card', 'dental-chart', 'treatment-plans', 'icd10', 'documents', 'cashier', 'finance']) {
      expect(pages, role + ' must not expose ' + forbidden).not.toContain(forbidden);
    }
  });
});

describe('scoped partner page families', () => {
  it('keeps seller and lecturer out of unrelated clinic/diagnostics pages', async () => {
    const source = await import('./permissions.js');
    const seller = source.pagesForCaller(['shop.read', 'shop.manage', 'supplier.manage'], 'SELLER');
    const lecturer = source.pagesForCaller(['academy.read', 'academy.manage'], 'LECTURER');

    expect(seller).toEqual(expect.arrayContaining(['supplier', 'shop', 'inventory', 'profile']));
    expect(seller).not.toContain('patients');
    expect(seller).not.toContain('patients');
    expect(seller).not.toContain('medical-card');
    expect(seller).not.toContain('finance');

    expect(lecturer).toEqual(expect.arrayContaining(['school', 'profile']));
    expect(lecturer).not.toContain('patients');
    expect(lecturer).not.toContain('patients');
    expect(lecturer).not.toContain('finance');
  });
});

describe('roleHasPermission', () => {
  it('SUPERADMIN bypasses everything', () => {
    expect(roleHasPermission('SUPERADMIN', 'anything' as any)).toBe(true);
    expect(roleHasPermission('SUPERADMIN', 'admin.read')).toBe(true);
    expect(roleHasPermission('PLATFORM_OWNER', 'admin.read')).toBe(true);
  });

  it('admin.* keys are restricted to platform-level privileged identities', () => {
    expect(roleHasPermission('OWNER', 'admin.read')).toBe(false);
    expect(roleHasPermission('SUPERADMIN', 'admin.read')).toBe(true);
  });

  it('DIRECTOR inherits OWNER grants', () => {
    expect(roleHasPermission('DIRECTOR', 'billing.manage')).toBe(true);
    expect(roleHasPermission('DIRECTOR', 'patients.delete')).toBe(true);
  });

  it('DOCTOR cannot manage billing', () => {
    expect(roleHasPermission('DOCTOR', 'billing.manage')).toBe(false);
    expect(roleHasPermission('DOCTOR', 'appointments.write')).toBe(true);
  });

  it('SUPPORT is denied platform data permissions', () => {
    expect(roleHasPermission('SUPPORT', 'patients.read')).toBe(false);
    expect(roleHasPermission('SUPPORT', 'analytics.read')).toBe(false);
    expect(roleHasPermission('SUPPORT', 'billing.manage')).toBe(false);
  });
});
