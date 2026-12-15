import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const auth = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/auth/auth.routes.ts'), 'utf8');
const authMe = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/auth/me.routes.ts'), 'utf8');
const compatibility = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/compat/compatRouter.ts'), 'utf8');
const diagnostics = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/diagnostics/diagnostics.routes.ts'), 'utf8');

describe('auth and diagnostics endpoint security contracts', () => {
  it('hydrates the active clinic membership from the authenticated clinic scope, not the first membership', () => {
    expect(authMe).toContain(`const activeMembership = user.clinicId
    ? memberships.find((membership) => membership.clinicId === user.clinicId) || null
    : null;`);
    expect(authMe).not.toContain('const activeMembership = memberships[0] || null;');
  });
  it('rotates only the current session on clinic switch and clears platform-owner context safely', () => {
    expect((auth.match(/authRouter\\.post\\('\\/switch-clinic'/g) || [])).toHaveLength(1);
    expect(auth).toContain("authRouter.post('/switch-clinic', authenticate");
    expect(auth).toContain('const rawClinicId = req.body?.clinicId');
    expect(auth).toContain("const clinicId = typeof rawClinicId === 'string' && rawClinicId.trim() ? rawClinicId.trim() : null;");
    expect(auth).toContain('const sessionId = req.user?.sessionId');
    expect(auth).toContain('if (!sessionId) return res.status(401)');
    expect(auth).toContain('const data = await buildSignInPayload(user, req, res, clinicId, sessionId)');
    expect(auth).toContain('const clearContext = requestedClinicId === null');
    expect(auth).toContain("['SUPERADMIN', 'PLATFORM_OWNER'].includes(user.role)");
    expect(auth).toContain('const contextClinicId = requestedClinicId === undefined');
    expect(auth).toContain("['SUPERADMIN', 'PLATFORM_OWNER'].includes(user.role) ? undefined : user.memberships[0]?.clinicId");
    expect(auth).toContain('const authContext = clearContext');
    expect(auth).toContain('await resolveAuthContext(user.id, { clearContext: true })');
    expect(auth).toContain('contextClinicId === undefined');
    expect(auth).toContain('await resolveAuthContext(user.id)');
    expect(auth).toContain('await resolveAuthContext(user.id, { clinicId: contextClinicId })');
    expect(auth).toContain('const session = rotateSessionId');
    expect(auth).toContain('await prisma.$transaction(async (tx) => {');
    expect(auth).toContain("await createSession(user.id, req.ip, req.headers['user-agent'], tx)");
    expect(auth).toContain('expireSession(rotateSessionId, user.id, tx)');
    expect(auth).toContain('await auditFromReq(req, {');
    expect(auth).toContain('previousClinicId: req.user?.clinicId ?? null');
    expect(auth).not.toContain('expireAllSessions(user.id)');
  });
  it('uses shared transactional clinic creation and keeps the 30-day Enterprise trial idempotent', () => {
    expect(auth).toContain("authRouter.post('/clinics', authenticate");
    expect(auth).toContain("authRouter.post('/demo-clinic', authenticate");
    expect(auth).toContain('createClinicForOwner(req.user!.id, input, {');
    expect(auth).toContain('createClinicForOwnerInTransaction(tx, req.user!.id, input, {');
    expect(auth).toContain("clinicMember.findMany({ where: { userId: req.user!.id, role: 'OWNER', clinic: { plan: { in: ['DEMO', 'ENTERPRISE'] }, active: true } }");
    expect(auth).toContain("where: { originalType: 'Clinic', originalId: candidate.clinic.id, archivedAt: { not: null } }");
    const clinicCreation = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/clinics/clinicCreation.service.ts'), 'utf8');
    expect(clinicCreation).toContain("plan: 'ENTERPRISE'");
    expect(clinicCreation).toContain("plan: 'enterprise'");
    expect(clinicCreation).toContain("status: 'trialing'");
    expect(clinicCreation).toContain('TRIAL_DAYS');
  });
  it('keeps invitation lookup and one-time acceptance on a single canonical auth route', () => {
    expect((auth.match(/authRouter\.post\('\/join-clinic'/g) || [])).toHaveLength(1);
    expect((auth.match(/authRouter\.get\('\/invitations\/lookup'/g) || [])).toHaveLength(1);
    expect(auth).toContain('usedAt: null');
    expect(auth).toContain('data: { usedAt: now, usedBy: req.user!.id }');
    expect(auth).toContain("code: 'INVITATION_EMAIL_MISMATCH'");
    expect(auth).toContain('syncPersonFromClinicMember(outcome.clinic.id, req.user!.id, outcome.role)');
    expect(auth).toContain("ownerType: 'CLINIC', ownerId: invitation.clinicId");
    expect(auth).toContain("code: 'ORGANIZATION_ARCHIVED'");
    expect(auth).toContain("code: 'SUBSCRIPTION_EXPIRED'");
    expect(authMe).not.toContain("authMeRouter.post('/join-clinic'");
    expect(authMe).not.toContain("authMeRouter.get('/invitations/lookup'");
    expect(compatibility).not.toContain("compatRouter.post('/auth/invitations'");
  });
  it('protects global diagnostics data and rules with requireSuperadmin', () => {
    expect(diagnostics).toContain("diagnosticsRouter.get('/stats', requireSuperadmin");
    expect(diagnostics).toContain("diagnosticsRouter.get('/commission-rules', requireSuperadmin");
    expect(diagnostics).toContain("diagnosticsRouter.post('/commission-rules', requireSuperadmin");
    expect(diagnostics).toContain("where: { domain: 'diagnostics' }");
    expect(diagnostics).toContain('result[String(group.status).toUpperCase()] = group._count._all');
    expect(diagnostics).toContain('percentBps < 0 || percentBps > 10_000');
    expect(diagnostics).toContain("action: 'diagnostics.commission_rule.upsert'");
    expect(diagnostics).toContain("pg_advisory_xact_lock(hashtext('commission-rules:diagnostics:global'))");
  });
  it('keeps clinic bootstrap audit inside the clinic and IAM transaction', () => {
    const clinicCreation = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/clinics/clinicCreation.service.ts'), 'utf8');
    expect(clinicCreation).toContain('await writeAuditLog({ ...audit, entityId: clinic.id }, tx)');
    expect(clinicCreation).toContain('return prisma.$transaction((tx) => createClinicForOwnerInTransaction(tx, userId, input, audit))');
  });
  it('keeps the full canonical dashboard read model on platform diagnostics stats', () => {
    expect(diagnostics).toContain("diagnosticsRouter.get('/stats', requireSuperadmin");
    expect(diagnostics).toContain('svc.getDashboardStats({})');
    expect(diagnostics).toContain('data: { ...base, byStatus }');
  });
  it('writes commission-rule mutation and its audit event in one transaction', () => {
    expect(diagnostics).toContain('const rule = await prisma.$transaction(async (tx) => {');
    expect(diagnostics).toContain("await auditFromReq(req, { action: 'diagnostics.commission_rule.upsert', entity: 'commission_rule', entityId: savedRule.id }, tx)");
    expect(diagnostics).not.toContain("audit write failed");
  });

});
