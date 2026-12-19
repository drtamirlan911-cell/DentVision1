import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolvePlatformOwnerBootstrapDecision } from './platform-owner-bootstrap-policy.js';

const scriptPath = resolve(process.cwd(), 'dentvision-backend/prisma/bootstrap-production-platform-owner.ts');
const bootstrapScript = readFileSync(scriptPath, 'utf8');
const superadminBootstrapScript = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/bootstrap-production-superadmin.ts'),
  'utf8',
);
const permissionSeedScript = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/seed-permissions.ts'),
  'utf8',
);

describe('platform owner bootstrap identity boundary', () => {
  it('creates a new dedicated owner when no configured account or competing owner exists', () => {
    expect(resolvePlatformOwnerBootstrapDecision({
      existingUserRole: null,
      existingUserIsActive: null,
      hasPlatformSuperadminBinding: false,
      anotherOwnerExists: false,
    })).toEqual({ action: 'create' });
  });

  it('reuses only an active dedicated PLATFORM_OWNER identity', () => {
    expect(resolvePlatformOwnerBootstrapDecision({
      existingUserRole: 'PLATFORM_OWNER',
      existingUserIsActive: true,
      hasPlatformSuperadminBinding: false,
      anotherOwnerExists: false,
    })).toEqual({ action: 'reuse' });
  });

  it('never promotes the Super Admin operator account into the platform owner', () => {
    const decision = resolvePlatformOwnerBootstrapDecision({
      existingUserRole: 'SUPERADMIN',
      existingUserIsActive: true,
      hasPlatformSuperadminBinding: true,
      anotherOwnerExists: false,
    });

    expect(decision.action).toBe('skip');
    expect(decision).toMatchObject({
      reason: expect.stringContaining('will not convert an existing identity'),
    });
  });

  it.each(['OWNER', 'ADMIN', 'MANAGER', 'DOCTOR', 'ASSISTANT'])(
    'does not convert an existing %s account into the platform owner',
    (role) => {
      expect(resolvePlatformOwnerBootstrapDecision({
        existingUserRole: role,
        existingUserIsActive: true,
        hasPlatformSuperadminBinding: false,
        anotherOwnerExists: false,
      }).action).toBe('skip');
    },
  );

  it('does not reactivate an inactive platform owner during startup', () => {
    expect(resolvePlatformOwnerBootstrapDecision({
      existingUserRole: 'PLATFORM_OWNER',
      existingUserIsActive: false,
      hasPlatformSuperadminBinding: false,
      anotherOwnerExists: false,
    }).action).toBe('skip');
  });

  it('does not silently remove a platform Super Admin assignment from the owner identity', () => {
    const decision = resolvePlatformOwnerBootstrapDecision({
      existingUserRole: 'PLATFORM_OWNER',
      existingUserIsActive: true,
      hasPlatformSuperadminBinding: true,
      anotherOwnerExists: false,
    });

    expect(decision.action).toBe('skip');
    expect(decision).toMatchObject({
      reason: expect.stringContaining('will not remove or rewrite it'),
    });
  });

  it('does not create or reuse a second platform owner implicitly', () => {
    for (const existingUserRole of [null, 'PLATFORM_OWNER']) {
      expect(resolvePlatformOwnerBootstrapDecision({
        existingUserRole,
        existingUserIsActive: existingUserRole ? true : null,
        hasPlatformSuperadminBinding: false,
        anotherOwnerExists: true,
      }).action).toBe('skip');
    }
  });

  it('keeps the owner bootstrap fail-closed and contains no Super Admin role mutation', () => {
    expect(bootstrapScript).toContain('resolvePlatformOwnerBootstrapDecision');
    expect(bootstrapScript).toContain('prisma.personRole.findFirst');
    expect(bootstrapScript).not.toContain('prisma.user.update');
    expect(bootstrapScript).not.toContain('prisma.personRole.deleteMany');
    expect(bootstrapScript).not.toMatch(/data:\s*\{\s*role:\s*'PLATFORM_OWNER'/);
  });

  it('skips owner conflicts before any owner account or role mutation', () => {
    const skipGuard = bootstrapScript.indexOf("if (decision.action === 'skip')");
    const userCreation = bootstrapScript.indexOf('await prisma.user.create');
    const ownerRoleMutation = bootstrapScript.indexOf("const ownerRole = await prisma.role.upsert");

    expect(skipGuard).toBeGreaterThanOrEqual(0);
    expect(userCreation).toBeGreaterThan(skipGuard);
    expect(ownerRoleMutation).toBeGreaterThan(skipGuard);
  });

  it('does not assign Super Admin permissions to a configured platform owner', () => {
    const ownerCollisionGuard = superadminBootstrapScript.indexOf("if (existing.role === 'PLATFORM_OWNER')");
    const roleMutation = superadminBootstrapScript.indexOf("const role = await prisma.role.upsert");

    expect(ownerCollisionGuard).toBeGreaterThanOrEqual(0);
    expect(roleMutation).toBeGreaterThan(ownerCollisionGuard);
    expect(superadminBootstrapScript).toContain('Super Admin assignment skipped');
    expect(superadminBootstrapScript).not.toContain('prisma.user.update');
  });

  it('keeps the SUPERADMIN system role and its platform permission graph in the permission seed', () => {
    expect(permissionSeedScript).toContain('const SUPERADMIN_ROLE');
    expect(permissionSeedScript).toContain("key: 'superadmin'");
    expect(permissionSeedScript).toContain('permissionKeys: ALL_PERMISSIONS');
    // Super Admin is seeded as a top-level system role alongside canonical,
    // legacy, clinic and partner roles (not spread into an unrelated array).
    expect(permissionSeedScript).toContain('for (const r of [...CANONICAL_ROLES, SUPERADMIN_ROLE, ...LEGACY_ROLES, ...CLINIC_ROLES, ...PARTNER_ROLES])');
    expect(permissionSeedScript).toContain("name: 'Суперадминистратор'");
  });
});
