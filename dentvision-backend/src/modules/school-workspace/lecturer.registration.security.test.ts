import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const seed = readFileSync(resolve(root, 'dentvision-backend/prisma/seed-permissions.ts'), 'utf8');
const lecturerRoutes = readFileSync(resolve(root, 'dentvision-backend/src/modules/school-workspace/lecturer.routes.ts'), 'utf8');
const invitations = readFileSync(resolve(root, 'dentvision-backend/src/modules/iam/invitations.service.ts'), 'utf8');
const academyRoutes = readFileSync(resolve(root, 'dentvision-backend/src/modules/academy/academy.routes.ts'), 'utf8');

describe('Academy lecturer privilege boundary', () => {
  it('keeps invited lecturer membership read-only for the Academy registry', () => {
    expect(seed).toMatch(/key: 'lecturer',[^\n]*permissionKeys: \['academy\.read'\]/);
    expect(seed).not.toMatch(/key: 'lecturer',[^\n]*academy\.manage/);
    expect(seed).toContain('const SUPERADMIN_ROLE');
    expect(seed).toContain('permissionKeys: ALL_PERMISSIONS');
  });

  it('does not let self-registration attach a caller-supplied Academy', () => {
    const start = lecturerRoutes.indexOf("lecturerRouter.post('/register'");
    const end = lecturerRoutes.indexOf('function requireLecturerContext', start);
    const route = lecturerRoutes.slice(start, end);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(route).toContain('ACADEMY_INVITATION_REQUIRED');
    expect(route.indexOf('ACADEMY_INVITATION_REQUIRED')).toBeLessThan(route.indexOf('prisma.lecturer.create'));
    expect(route).toContain('academyId: null');
    expect(route).toContain('syncPersonFromLecturer(lecturer.id, userId, null)');
    expect(route).not.toContain('academyId: req.body');
    expect(route).not.toContain('const academyId =');
  });

  it('preserves the explicit, one-time Academy invitation membership flow', () => {
    expect(invitations).toContain("export const ACADEMY_INVITE_ROLES = ['lecturer'] as const");
    expect(invitations).toContain("organization.type === 'ACADEMY') role = 'lecturer'");
    expect(invitations).toContain('syncPersonFromLecturer(lecturer.id, account.id, entityId, tx)');
    expect(invitations).toContain('await tx.organizationInvitation.updateMany');
    expect(invitations).toContain('where: { code, usedAt: null, revokedAt: null }');
  });

  it('restricts lecturer email and verification-document reads to platform registry governance', () => {
    expect(academyRoutes).toContain("lecturersRouter.get('/', requirePermission('academy.manage')");
    expect(academyRoutes).toContain("lecturersRouter.get('/:id', requirePermission('academy.manage')");
  });

  it('keeps Academy registry mutations behind the platform governance permission', () => {
    expect(academyRoutes).toContain("academiesRouter.post('/', requirePermission('academy.manage')");
    expect(academyRoutes).toContain("academiesRouter.patch('/:id', requirePermission('academy.manage')");
    expect(academyRoutes).toContain("academiesRouter.delete('/:id', requirePermission('academy.manage')");
    expect(academyRoutes).toContain("lecturersRouter.post('/:id/level', requirePermission('academy.manage')");
    expect(academyRoutes).toContain("lecturersRouter.post('/:id/verifications', requirePermission('academy.manage')");
    expect(academyRoutes).toContain("lecturersRouter.patch('/:id/verifications/:verificationId', requirePermission('academy.manage')");
  });
});
