import { describe, expect, it } from 'vitest';
import { permissionsForRole, roleHasPermission } from '../lib/permissions.js';

describe('permissionsForRole', () => {
  it('SUPERADMIN gets wildcard', () => {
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

  it('CASHIER is an alias of ADMIN, not a narrower role', () => {
    // This case used to assert a till-only set (`billing.write` without
    // `patients.write`). That set is gone: the product has no separate cashier
    // — the staff UI offers four roles and `normalizeStaffRole` folds a
    // requested cashier into ADMIN — so the matrix row was a fiction that only
    // the superadmin console could mint, and it disagreed with the unified path
    // where `cashier` maps to ADMIN. Same permissions either way now.
    const p = permissionsForRole('CASHIER');
    expect([...p].sort()).toEqual([...permissionsForRole('ADMIN')].sort());
    expect(p).toContain('billing.write');
    // Still resolvable: dropping the key outright would leave any existing
    // CASHIER account with an empty set, which is a lock-out, not a denial.
    expect(p.length).toBeGreaterThan(0);
  });

  it('SUPPORT is read-mostly', () => {
    const p = permissionsForRole('SUPPORT');
    expect(p).toContain('patients.read');
    expect(p).toContain('bi.read');
    expect(p).not.toContain('patients.write');
    expect(p).not.toContain('billing.manage');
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
  });

  it('admin.* keys are SUPERADMIN-only', () => {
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

  it('SUPPORT has read access', () => {
    expect(roleHasPermission('SUPPORT', 'patients.read')).toBe(true);
    expect(roleHasPermission('SUPPORT', 'billing.manage')).toBe(false);
  });
});
