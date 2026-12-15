import { test, expect, APIRequestContext, request as apiRequest } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001';
const PASSWORD = ['Test', '1234!'].join('');

type Identity = { context: APIRequestContext; token: string };

function auth(token: string) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

async function login(context: APIRequestContext, email: string, password = PASSWORD): Promise<string> {
  const response = await context.post('/api/auth/login', { data: { email, password } });
  expect(response.ok(), `login failed for ${email}: ${response.status()}`).toBeTruthy();
  const body = await response.json();
  const data = body.data ?? body;
  const token = data.accessToken ?? data.tokens?.accessToken;
  expect(typeof token).toBe('string');
  return token as string;
}

test.describe('Platform Owner governance boundary', () => {
  let owner!: Identity;
  let superAdmin!: Identity;
  let ownerContext: APIRequestContext | undefined;
  let superAdminContext: APIRequestContext | undefined;
  let operatorContext: APIRequestContext | undefined;

  test.beforeAll(async () => {
    ownerContext = await apiRequest.newContext({ baseURL: BASE_URL });
    superAdminContext = await apiRequest.newContext({ baseURL: BASE_URL });
    owner = { context: ownerContext, token: await login(ownerContext, 'platform-owner@test.com') };
    superAdmin = { context: superAdminContext, token: await login(superAdminContext, 'superadmin@test.com') };
  });

  test.afterAll(async () => {
    await Promise.all([
      ownerContext?.dispose(),
      superAdminContext?.dispose(),
      operatorContext?.dispose(),
    ]);
  });

  test('PLATFORM-OWNER-E2E-001: only the owner can manage separate Super Admin accounts', async () => {
    for (const endpoint of ['/api/admin/clinics', '/api/admin/users', '/api/admin/support']) {
      const ownerRawList = await owner.context.get(endpoint, { headers: auth(owner.token) });
      expect(ownerRawList.status(), `PLATFORM_OWNER must not receive raw operational records from ${endpoint}`).toBe(403);
      const operatorRawList = await superAdmin.context.get(endpoint, { headers: auth(superAdmin.token) });
      expect(operatorRawList.status(), `SUPERADMIN operator should retain operational access to ${endpoint}`).toBe(200);
    }

    const ownerAuthMe = await owner.context.get('/api/auth/me', { headers: auth(owner.token) });
    expect(ownerAuthMe.status()).toBe(200);
    const ownerAuthMeBody = await ownerAuthMe.json();
    const ownerAuthMeData = ownerAuthMeBody.data ?? ownerAuthMeBody;
    expect(ownerAuthMeData.memberships).toEqual([]);
    expect(ownerAuthMeData.activeMembership).toBeNull();
    expect(ownerAuthMeData.user.organizationId).toBeUndefined();

    const ownerClinics = await owner.context.get('/api/auth/my-clinics', { headers: auth(owner.token) });
    expect(ownerClinics.status()).toBe(200);
    const ownerClinicsBody = await ownerClinics.json();
    expect(ownerClinicsBody.data ?? ownerClinicsBody).toEqual([]);

    const ownerContexts = await owner.context.get('/api/iam/me/contexts', { headers: auth(owner.token) });
    expect(ownerContexts.status()).toBe(200);
    const ownerContextsBody = await ownerContexts.json();
    expect((ownerContextsBody.data ?? ownerContextsBody).contexts).toEqual([]);

    const ownerSwitch = await owner.context.post('/api/iam/switch-context', {
      headers: auth(owner.token),
      data: { scopeType: 'CLINIC', scopeId: 'legacy-clinic-assignment' },
    });
    expect(ownerSwitch.status()).toBe(403);

    const ownerClinicSwitch = await owner.context.post('/api/auth/switch-clinic', {
      headers: auth(owner.token),
      data: { clinicId: 'legacy-clinic-assignment' },
    });
    expect(ownerClinicSwitch.status()).toBe(403);

    const ownerClinicJoin = await owner.context.post('/api/auth/join-clinic', {
      headers: auth(owner.token),
      data: { code: '0123456789ABCDEF' },
    });
    expect(ownerClinicJoin.status()).toBe(403);

    const ownerClinicCreate = await owner.context.post('/api/auth/clinics', {
      headers: auth(owner.token),
      data: { name: 'Forbidden Platform Owner Clinic' },
    });
    expect(ownerClinicCreate.status()).toBe(403);

    const ownerDemoClinicCreate = await owner.context.post('/api/auth/demo-clinic', {
      headers: auth(owner.token),
      data: { name: 'Forbidden Platform Owner Demo Clinic' },
    });
    expect(ownerDemoClinicCreate.status()).toBe(403);

    const ownerLegacyInvitation = await owner.context.post('/api/auth/invitations', {
      headers: auth(owner.token),
      data: { clinicId: 'legacy-clinic-assignment', role: 'DOCTOR' },
    });
    expect(ownerLegacyInvitation.status()).toBe(403);

    const ownerPartnerInvitation = await owner.context.post('/api/iam/invitations', {
      headers: auth(owner.token),
      data: { organizationId: 'legacy-partner-assignment', role: 'medical_lab_technician' },
    });
    expect(ownerPartnerInvitation.status()).toBe(403);

    const ownerOverview = await owner.context.get('/api/admin/stats', {
      headers: auth(owner.token),
    });
    expect(ownerOverview.status()).toBe(200);
    expect(ownerOverview.headers()['cache-control']).toContain('no-store');
    const overviewBody = await ownerOverview.json();
    const overview = overviewBody.data ?? overviewBody;
    expect(typeof overview.activeOrganizations).toBe('number');
    expect(typeof overview.activeSuperAdmins).toBe('number');

    const ownerPlatformMetrics = await owner.context.get('/api/bi/mrr', {
      headers: auth(owner.token),
    });
    expect(ownerPlatformMetrics.status()).toBe(200);
    const ownerEcosystem = await owner.context.get('/api/analytics/ecosystem', {
      headers: auth(owner.token),
    });
    expect(ownerEcosystem.status()).toBe(200);

    const ownerAudit = await owner.context.get('/api/audit?limit=25', {
      headers: auth(owner.token),
    });
    expect(ownerAudit.status()).toBe(200);
    const ownerAuditBody = await ownerAudit.json();
    const ownerAuditRows = ownerAuditBody.data ?? ownerAuditBody;
    expect(Array.isArray(ownerAuditRows)).toBe(true);
    expect(ownerAuditRows.every((row: { clinicId?: string | null }) => row.clinicId == null)).toBe(true);

    const ownerAgentTimeline = await owner.context.get('/api/ai/timeline?limit=25', {
      headers: auth(owner.token),
    });
    expect(ownerAgentTimeline.status()).toBe(200);
    const ownerAgentTimelineBody = await ownerAgentTimeline.json();
    expect(Array.isArray((ownerAgentTimelineBody.data ?? ownerAgentTimelineBody).entries)).toBe(true);
    const ownerAgentTimelineStats = await owner.context.get('/api/ai/timeline/stats', {
      headers: auth(owner.token),
    });
    expect(ownerAgentTimelineStats.status()).toBe(200);

    const ownerQualityScan = await owner.context.post('/api/quality/scan', {
      headers: auth(owner.token),
    });
    expect(ownerQualityScan.status()).toBe(200);

    const ownerClinicBi = await owner.context.get('/api/bi/dashboard', {
      headers: auth(owner.token),
    });
    expect(ownerClinicBi.status()).toBe(403);
    const ownerFinance = await owner.context.get('/api/finance/payouts', {
      headers: auth(owner.token),
    });
    expect(ownerFinance.status()).toBe(403);
    const ownerDisputes = await owner.context.get('/api/disputes', {
      headers: auth(owner.token),
    });
    expect(ownerDisputes.status()).toBe(403);
    const ownerMetricRegistryWrite = await owner.context.post('/api/data/metrics', {
      headers: auth(owner.token),
      data: { key: 'owner-must-not-edit-metric-registry', title: 'Forbidden', definition: { type: 'count' } },
    });
    expect(ownerMetricRegistryWrite.status()).toBe(403);
    const ownerAiReview = await owner.context.post('/api/ai-governance/review', {
      headers: auth(owner.token),
      data: {},
    });
    expect(ownerAiReview.status()).toBe(403);

    const ownerList = await owner.context.get('/api/admin/platform-admins', {
      headers: auth(owner.token),
    });
    expect(ownerList.status()).toBe(200);
    const ownerListBody = await ownerList.json();
    const ownerAdmins = ownerListBody.data ?? ownerListBody;
    expect(Array.isArray(ownerAdmins)).toBe(true);
    expect(ownerAdmins.every((account: { role: string }) => account.role === 'SUPERADMIN')).toBe(true);

    const superAdminList = await superAdmin.context.get('/api/admin/platform-admins', {
      headers: auth(superAdmin.token),
    });
    expect(superAdminList.status()).toBe(403);

    const superAdminCreate = await superAdmin.context.post('/api/admin/platform-admins', {
      headers: auth(superAdmin.token),
      data: { name: 'Forbidden Admin', email: 'must-not-be-created@example.invalid' },
    });
    expect(superAdminCreate.status()).toBe(403);

    for (const actor of [owner, superAdmin]) {
      const promoteOwner = await actor.context.post('/api/admin/users', {
        headers: auth(actor.token),
        data: {
          login: 'platform-owner-escalation',
          name: 'Privilege Escalation Attempt',
          email: 'must-not-be-owner@example.invalid',
          role: 'PLATFORM_OWNER',
        },
      });
      expect([400, 403]).toContain(promoteOwner.status());
    }

    const suffix = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const email = 'operator-' + suffix + '@example.invalid';
    const createResponse = await owner.context.post('/api/admin/platform-admins', {
      headers: auth(owner.token),
      data: { name: 'Platform Operations ' + suffix, email },
    });
    expect(createResponse.status(), await createResponse.text()).toBe(201);
    expect(createResponse.headers()['cache-control']).toContain('no-store');
    expect(createResponse.headers()['cache-control']).toContain('private');
    const createBody = await createResponse.json();
    const created = createBody.data ?? createBody;
    expect(created.role).toBe('SUPERADMIN');
    expect(created.isActive).toBe(true);
    expect(typeof created.tempPassword).toBe('string');
    expect(created.tempPassword.length).toBeGreaterThanOrEqual(16);

    operatorContext = await apiRequest.newContext({ baseURL: BASE_URL });
    const operatorToken = await login(operatorContext, email, created.tempPassword);
    let operator: Identity = { context: operatorContext, token: operatorToken };

    const operatorCanUseOperations = await operator.context.get('/api/admin/stats', {
      headers: auth(operator.token),
    });
    expect(operatorCanUseOperations.status()).toBe(200);

    const resetResponse = await owner.context.post('/api/admin/platform-admins/' + created.id + '/reset-password', {
      headers: auth(owner.token),
    });
    expect(resetResponse.status(), await resetResponse.text()).toBe(200);
    expect(resetResponse.headers()['cache-control']).toContain('no-store');
    expect(resetResponse.headers()['cache-control']).toContain('private');
    const resetBody = await resetResponse.json();
    const resetData = resetBody.data ?? resetBody;
    expect(typeof resetData.tempPassword).toBe('string');
    expect(resetData.tempPassword.length).toBeGreaterThanOrEqual(16);
    expect(resetData.sessionsRevoked).toBeGreaterThan(0);

    const oldOperatorSession = await operator.context.get('/api/admin/stats', {
      headers: auth(operator.token),
    });
    expect(oldOperatorSession.status()).toBe(401);
    operator = { context: operatorContext, token: await login(operatorContext, email, resetData.tempPassword) };

    const operatorCannotManagePeers = await operator.context.get('/api/admin/platform-admins', {
      headers: auth(operator.token),
    });
    expect(operatorCannotManagePeers.status()).toBe(403);

    const disable = await owner.context.patch('/api/admin/platform-admins/' + created.id + '/status', {
      headers: auth(owner.token),
      data: { isActive: false },
    });
    expect(disable.status()).toBe(200);
    const disableBody = await disable.json();
    const disableData = disableBody.data ?? disableBody;
    expect(disableData.updated.isActive).toBe(false);
    expect(disableData.sessionsRevoked).toBeGreaterThan(0);

    const revokedOperator = await operator.context.get('/api/admin/stats', {
      headers: auth(operator.token),
    });
    expect(revokedOperator.status()).toBe(401);

    const ownerStillWorks = await owner.context.get('/api/admin/platform-admins', {
      headers: auth(owner.token),
    });
    expect(ownerStillWorks.status()).toBe(200);
  });
});
