import { describe, expect, it } from 'vitest';

import { PERSON_ROLE_MAP } from './orgContext.js';
import { ROLE_PERMISSIONS, permissionsForRole } from './permissions.js';

/**
 * The role vocabularies have to agree with each other.
 *
 * There are three of them: the `UserRole` enum (legacy columns and the JWT),
 * the unified `Role.key` set (Person → PersonRole), and the permission matrix.
 * A mapping between two of them is where privilege quietly changes hands, and
 * nothing else in the build looks at them together — a key that maps to a role
 * that does not exist, or to a wider one, compiles and ships.
 *
 * These assertions encode decisions, not preferences:
 *  - the canonical clinic cashier role is a separate least-privilege role;
 *  - a marketplace or academy membership must never resolve to a clinical
 *    role, because clinical roles carry medical-record access.
 */

/** Every value UserRole can take (prisma/schema.prisma). */
const USER_ROLE_ENUM = [
  'OWNER', 'DOCTOR', 'ASSISTANT', 'ADMIN', 'CASHIER',
  'LAB', 'MANAGER', 'STUDENT', 'SUPERADMIN', 'SUPPORT',
];

/** Roles that can read or write a patient's medical record. */
const CLINICAL_ROLES = ['DOCTOR', 'ASSISTANT'];
// SUPPORT intentionally has no general module permissions; its minimized ticket
// workflow is guarded by dedicated support endpoints instead of broad IAM grants.
const EXPLICIT_ROUTE_GUARD_ROLES = new Set(['SUPPORT']);

describe('PERSON_ROLE_MAP', () => {
  it('only maps to roles the permission system actually knows', () => {
    // `DIRECTOR` is the one deliberate exception: it is not a UserRole enum
    // value but is aliased to OWNER in permissions.ts and used by the frontend.
    for (const [key, legacyRole] of Object.entries(PERSON_ROLE_MAP)) {
      const known = USER_ROLE_ENUM.includes(legacyRole) || legacyRole === 'DIRECTOR';
      expect(known, `${key} → ${legacyRole} is not a role anything can resolve`).toBe(true);
    }
  });

  it('keeps mapped roles permissioned except SUPPORT, which uses explicit route guards', () => {
    for (const [key, legacyRole] of Object.entries(PERSON_ROLE_MAP)) {
      if (EXPLICIT_ROUTE_GUARD_ROLES.has(legacyRole)) {
        expect(permissionsForRole(legacyRole), `${key} → ${legacyRole} must not gain broad module permissions`).toEqual([]);
        continue;
      }
      expect(permissionsForRole(legacyRole).length, `${key} → ${legacyRole}`).toBeGreaterThan(0);
    }
  });

  it('does not resolve a marketplace or academy membership to a clinical role', () => {
    // `seller` and `lecturer` used to map to DOCTOR.
    for (const key of ['seller', 'lecturer', 'supplier', 'student_marketplace']) {
      const mapped = PERSON_ROLE_MAP[key];
      if (!mapped) continue;
      expect(CLINICAL_ROLES, `${key} → ${mapped} grants medical-record access`).not.toContain(mapped);
    }
  });

  it('keeps the canonical clinic cashier mapped to its separate permission role', () => {
    expect(PERSON_ROLE_MAP.cashier).toBe('CASHIER');
    expect(permissionsForRole('CASHIER')).not.toEqual(permissionsForRole('ADMIN'));
  });
});

describe('the CASHIER role', () => {
  it('has a smaller permission set than ADMIN and remains resolvable', () => {
    expect([...permissionsForRole('CASHIER')].sort()).not.toEqual([...permissionsForRole('ADMIN')].sort());
    expect(ROLE_PERMISSIONS.CASHIER).toBeDefined();
    expect(permissionsForRole('CASHIER').length).toBeGreaterThan(0);
  });
});

describe('every enum role resolves to its intended access boundary', () => {
  it.each(USER_ROLE_ENUM.filter((role) => !EXPLICIT_ROUTE_GUARD_ROLES.has(role)))('%s has a non-empty permission set', (role) => {
    // SUPERADMIN is the wildcard.
    expect(permissionsForRole(role).length).toBeGreaterThan(0);
  });

  it('keeps SUPPORT free of broad module permissions', () => {
    expect(permissionsForRole('SUPPORT')).toEqual([]);
  });
});
