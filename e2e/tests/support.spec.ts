import { test, expect, APIRequestContext, request as apiRequest } from '@playwright/test';
import { acceptRequiredPlatformConsents } from '../helpers/legal-consent';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001';
const PASSWORD = ['Test', '1234!'].join('');

type AuthenticatedUser = {
  context: APIRequestContext;
  token: string;
};

function auth(token: string) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

async function login(context: APIRequestContext, email: string, password = PASSWORD): Promise<string> {
  const response = await context.post('/api/auth/login', {
    data: { email, password },
  });
  expect(response.ok(), `login failed for ${email}: ${response.status()}`).toBeTruthy();

  const body = await response.json();
  const data = body.data ?? body;
  const token = data.accessToken ?? data.tokens?.accessToken;
  expect(typeof token).toBe('string');
  expect(token.length).toBeGreaterThan(0);
  return token;
}

async function createTicket(user: AuthenticatedUser) {
  const response = await user.context.post('/api/support/tickets', {
    headers: auth(user.token),
    data: {
      subject: `Support E2E ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      description: 'Regression test for support access and lifecycle. Contains no patient data.',
      category: 'WORKFLOW',
      sourcePath: '/help',
    },
  });
  if (response.status() !== 201) {
    throw new Error(`support ticket creation failed: ${response.status()} ${await response.text()}`);
  }
  const body = await response.json();
  const ticket = body.data ?? body;
  expect(typeof ticket.id).toBe('string');
  return ticket as { id: string; status: string; priority: string };
}

test.describe('Ecosystem support API', () => {
  let ownerA!: AuthenticatedUser;
  let ownerB!: AuthenticatedUser;
  let support!: AuthenticatedUser;
  let superAdmin!: AuthenticatedUser;
  let platformOwner!: AuthenticatedUser;
  let ownerAContext: APIRequestContext | undefined;
  let ownerBContext: APIRequestContext | undefined;
  let supportContext: APIRequestContext | undefined;
  let superAdminContext: APIRequestContext | undefined;
  let platformOwnerContext: APIRequestContext | undefined;
  let anonymous: APIRequestContext | undefined;

  test.beforeAll(async () => {
    // Keep cookie/session state isolated between identities. A shared Playwright
    // request context can otherwise authenticate an ostensibly anonymous call.
    ownerAContext = await apiRequest.newContext({ baseURL: BASE_URL });
    ownerBContext = await apiRequest.newContext({ baseURL: BASE_URL });
    supportContext = await apiRequest.newContext({ baseURL: BASE_URL });
    superAdminContext = await apiRequest.newContext({ baseURL: BASE_URL });
    platformOwnerContext = await apiRequest.newContext({ baseURL: BASE_URL });
    anonymous = await apiRequest.newContext({ baseURL: BASE_URL });

    const [ownerAToken, ownerBToken, supportToken, superAdminToken, platformOwnerToken] = await Promise.all([
      login(ownerAContext, 'owner-a@test.com'),
      login(ownerBContext, 'owner-b@test.com'),
      login(supportContext, 'support@test.com'),
      login(superAdminContext, 'superadmin@test.com'),
      login(platformOwnerContext, 'platform-owner@test.com'),
    ]);

    ownerA = { context: ownerAContext, token: ownerAToken };
    ownerB = { context: ownerBContext, token: ownerBToken };
    support = { context: supportContext, token: supportToken };
    superAdmin = { context: superAdminContext, token: superAdminToken };
    platformOwner = { context: platformOwnerContext, token: platformOwnerToken };
  });

  test.afterAll(async () => {
    await Promise.all([
      ownerAContext?.dispose(),
      ownerBContext?.dispose(),
      supportContext?.dispose(),
      superAdminContext?.dispose(),
      platformOwnerContext?.dispose(),
      anonymous?.dispose(),
    ]);
  });

  test('SUPPORT-E2E-001: requester can create and read their own ticket', async () => {
    const ticket = await createTicket(ownerA);

    const mineResponse = await ownerA.context.get('/api/support/mine', {
      headers: auth(ownerA.token),
    });
    expect(mineResponse.status()).toBe(200);
    const mineBody = await mineResponse.json();
    const mine = mineBody.data ?? mineBody;
    expect(Array.isArray(mine)).toBe(true);
    expect(mine.some((item: { id: string }) => item.id === ticket.id)).toBe(true);

    const detailResponse = await ownerA.context.get(`/api/support/tickets/${ticket.id}`, {
      headers: auth(ownerA.token),
    });
    expect(detailResponse.status()).toBe(200);
    const detailBody = await detailResponse.json();
    const detail = detailBody.data ?? detailBody;
    expect(detail.id).toBe(ticket.id);
    expect(detail.status).toBe('OPEN');
    expect(detail.messages).toEqual([]);
  });

  test('SUPPORT-E2E-002: another organization cannot read or reply to the ticket', async () => {
    const ticket = await createTicket(ownerA);

    const readResponse = await ownerB.context.get(`/api/support/tickets/${ticket.id}`, {
      headers: auth(ownerB.token),
    });
    expect(readResponse.status()).toBe(403);

    const replyResponse = await ownerB.context.post(`/api/support/tickets/${ticket.id}/messages`, {
      headers: auth(ownerB.token),
      data: { body: 'Unauthorized cross-user reply attempt' },
    });
    expect(replyResponse.status()).toBe(403);
  });

  test('SUPPORT-E2E-003: non-staff cannot access the support queue or staff directory', async () => {
    const queueResponse = await ownerA.context.get('/api/support/queue', {
      headers: auth(ownerA.token),
    });
    expect(queueResponse.status()).toBe(403);

    const staffResponse = await ownerA.context.get('/api/support/staff', {
      headers: auth(ownerA.token),
    });
    expect(staffResponse.status()).toBe(403);
  });

  test('SUPPORT-E2E-004: support staff receive the paginated queue and can progress a ticket', async () => {
    const ticket = await createTicket(ownerA);

    const queueResponse = await support.context.get('/api/support/queue?status=OPEN&page=1&limit=100', {
      headers: auth(support.token),
    });
    expect(queueResponse.status()).toBe(200);
    const queueBody = await queueResponse.json();
    const queue = queueBody.data ?? queueBody;
    expect(Array.isArray(queue.tickets)).toBe(true);
    expect(queue.pagination.page).toBe(1);
    expect(queue.pagination.limit).toBe(100);
    expect(queue.tickets.some((item: { id: string }) => item.id === ticket.id)).toBe(true);

    const updateResponse = await support.context.patch(`/api/support/tickets/${ticket.id}`, {
      headers: auth(support.token),
      data: { status: 'IN_PROGRESS', priority: 'HIGH' },
    });
    expect(updateResponse.status()).toBe(200);
    const updateBody = await updateResponse.json();
    const updated = updateBody.data ?? updateBody;
    expect(updated.status).toBe('IN_PROGRESS');
    expect(updated.priority).toBe('HIGH');

    const requesterViewResponse = await ownerA.context.get(`/api/support/tickets/${ticket.id}`, {
      headers: auth(ownerA.token),
    });
    expect(requesterViewResponse.status()).toBe(200);
    const requesterViewBody = await requesterViewResponse.json();
    const requesterView = requesterViewBody.data ?? requesterViewBody;
    expect(requesterView.status).toBe('IN_PROGRESS');
    expect(requesterView.priority).toBe('HIGH');
  });

  test('SUPPORT-E2E-005: support endpoints reject unauthenticated requests', async () => {
    const mineResponse = await anonymous.get('/api/support/mine');
    expect(mineResponse.status()).toBe(401);

    const queueResponse = await anonymous.get('/api/support/queue');
    expect(queueResponse.status()).toBe(401);
  });

  test('PLATFORM-OWNER-E2E-001: only platform owner can provision and revoke Super Admin accounts', async () => {
    const ownerList = await platformOwner.context.get('/api/admin/platform-admins', {
      headers: auth(platformOwner.token),
    });
    expect(ownerList.status()).toBe(200);

    const deniedList = await superAdmin.context.get('/api/admin/platform-admins', {
      headers: auth(superAdmin.token),
    });
    expect(deniedList.status()).toBe(403);

    const email = 'platform-admin-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '@test.invalid';
    const createResponse = await platformOwner.context.post('/api/admin/platform-admins', {
      headers: auth(platformOwner.token),
      data: { name: 'Governance E2E Admin', email },
    });
    expect(createResponse.status(), await createResponse.text()).toBe(201);
    const createdBody = await createResponse.json();
    const created = createdBody.data ?? createdBody;
    expect(created.role).toBe('SUPERADMIN');
    expect(created.isActive).toBe(true);
    expect(typeof created.id).toBe('string');
    expect(typeof created.tempPassword).toBe('string');

    const deniedMint = await superAdmin.context.post('/api/admin/platform-admins', {
      headers: auth(superAdmin.token),
      data: { name: 'Unauthorized Admin', email: 'unauthorized-' + Date.now() + '@test.invalid' },
    });
    expect(deniedMint.status()).toBe(403);

    const ownerPatientAccess = await platformOwner.context.get('/api/patients', {
      headers: auth(platformOwner.token),
    });
    expect(ownerPatientAccess.status()).toBe(403);

    const ownerClinicAdminList = await platformOwner.context.get('/api/admin/clinics', {
      headers: auth(platformOwner.token),
    });
    expect(ownerClinicAdminList.status()).toBe(403);
    const ownerSupportAdminList = await platformOwner.context.get('/api/admin/support', {
      headers: auth(platformOwner.token),
    });
    expect(ownerSupportAdminList.status()).toBe(403);
    const ownerPlatformStats = await platformOwner.context.get('/api/admin/stats', {
      headers: auth(platformOwner.token),
    });
    expect(ownerPlatformStats.status()).toBe(200);

    const ownerAggregateMrr = await platformOwner.context.get('/api/bi/mrr', {
      headers: auth(platformOwner.token),
    });
    expect(ownerAggregateMrr.status()).toBe(200);
    const ownerPlatformDashboard = await platformOwner.context.get('/api/bi/dashboard', {
      headers: auth(platformOwner.token),
    });
    expect(ownerPlatformDashboard.status()).toBe(200);
    const ownerPlatformDashboardBody = await ownerPlatformDashboard.json();
    expect((ownerPlatformDashboardBody.data ?? ownerPlatformDashboardBody).mode).toBe('platform');

    const ownerClinicBi = await platformOwner.context.get('/api/bi/clinic', {
      headers: auth(platformOwner.token),
    });
    expect(ownerClinicBi.status()).toBe(403);

    const ownerClinicFinance = await platformOwner.context.get('/api/finance/transactions?limit=5', {
      headers: auth(platformOwner.token),
    });
    expect(ownerClinicFinance.status()).toBe(403);
    const ownerQualityScan = await platformOwner.context.post('/api/quality/scan', {
      headers: auth(platformOwner.token),
    });
    expect(ownerQualityScan.status()).toBe(200);

    const regularUserMint = await superAdmin.context.post('/api/admin/users', {
      headers: auth(superAdmin.token),
      data: { login: 'platform-owner-forbidden-' + Date.now(), name: 'Forbidden Owner', role: 'PLATFORM_OWNER' },
    });
    expect(regularUserMint.status()).toBe(403);

    const newAdminContext = await apiRequest.newContext({ baseURL: BASE_URL });
    try {
      const initialToken = await login(newAdminContext, email, created.tempPassword as string);
      const initialAccess = await newAdminContext.get('/api/admin/stats', { headers: auth(initialToken) });
      expect(initialAccess.status()).toBe(200);

      const disableResponse = await platformOwner.context.patch('/api/admin/platform-admins/' + created.id + '/status', {
        headers: auth(platformOwner.token),
        data: { isActive: false },
      });
      expect(disableResponse.status()).toBe(200);
      const disableBody = await disableResponse.json();
      const disabled = disableBody.data ?? disableBody;
      expect(disabled.updated.isActive).toBe(false);
      expect(disabled.sessionsRevoked).toBeGreaterThan(0);

      const oldSessionAfterDisable = await newAdminContext.get('/api/admin/stats', { headers: auth(initialToken) });
      expect(oldSessionAfterDisable.status()).toBe(401);
      const disabledLogin = await login(newAdminContext, email, created.tempPassword as string).catch(() => null);
      expect(disabledLogin).toBeNull();

      const enableResponse = await platformOwner.context.patch('/api/admin/platform-admins/' + created.id + '/status', {
        headers: auth(platformOwner.token),
        data: { isActive: true },
      });
      expect(enableResponse.status()).toBe(200);
      const oldSessionAfterEnable = await newAdminContext.get('/api/admin/stats', { headers: auth(initialToken) });
      expect(oldSessionAfterEnable.status()).toBe(401);

      const reenabledToken = await login(newAdminContext, email, created.tempPassword as string);
      const reenabledAccess = await newAdminContext.get('/api/admin/stats', { headers: auth(reenabledToken) });
      expect(reenabledAccess.status()).toBe(200);

      const resetResponse = await platformOwner.context.post('/api/admin/platform-admins/' + created.id + '/reset-password', {
        headers: auth(platformOwner.token),
        data: {},
      });
      expect(resetResponse.status()).toBe(200);
      const resetBody = await resetResponse.json();
      const reset = resetBody.data ?? resetBody;
      expect(typeof reset.tempPassword).toBe('string');
      expect(reset.sessionsRevoked).toBeGreaterThan(0);

      const oldSessionAfterReset = await newAdminContext.get('/api/admin/stats', { headers: auth(reenabledToken) });
      expect(oldSessionAfterReset.status()).toBe(401);
      const finalToken = await login(newAdminContext, email, reset.tempPassword as string);
      const finalAccess = await newAdminContext.get('/api/admin/stats', { headers: auth(finalToken) });
      expect(finalAccess.status()).toBe(200);

      const finalDisable = await platformOwner.context.patch('/api/admin/platform-admins/' + created.id + '/status', {
        headers: auth(platformOwner.token),
        data: { isActive: false },
      });
      expect(finalDisable.status()).toBe(200);
      const finalAccessAfterDisable = await newAdminContext.get('/api/admin/stats', { headers: auth(finalToken) });
      expect(finalAccessAfterDisable.status()).toBe(401);
    } finally {
      await newAdminContext.dispose();
    }
  });

  test('SUPPORT-E2E-007: ordinary Super Admin console cannot permanently delete a clinic', async () => {
    const listResponse = await superAdmin.context.get('/api/admin/clinics?page=1&limit=100', {
      headers: auth(superAdmin.token),
    });
    expect(listResponse.status()).toBe(200);
    const listBody = await listResponse.json();
    const clinics = listBody.data ?? listBody;
    expect(Array.isArray(clinics)).toBe(true);
    expect(clinics.length).toBeGreaterThan(0);
    const clinicId = clinics[0].id as string;

    const deleteResponse = await superAdmin.context.delete('/api/admin/clinics/' + clinicId, {
      headers: auth(superAdmin.token),
    });
    expect(deleteResponse.status()).toBe(409);
    const blocked = await deleteResponse.json();
    const blockedData = blocked.data ?? blocked;
    expect(blocked.code ?? blockedData.code).toBe('CLINIC_ERASURE_WORKFLOW_REQUIRED');

    const afterResponse = await superAdmin.context.get('/api/admin/clinics?page=1&limit=100', {
      headers: auth(superAdmin.token),
    });
    expect(afterResponse.status()).toBe(200);
    const afterBody = await afterResponse.json();
    const afterClinics = afterBody.data ?? afterBody;
    expect(afterClinics.some((clinic: { id: string }) => clinic.id === clinicId)).toBe(true);
  });

  test('SUPPORT-E2E-006: assigned cases are visible only to the owner and Super Admin', async () => {
    const ticket = await createTicket(ownerA);
    const adminSupportResponse = await superAdmin.context.get('/api/admin/support', {
      headers: auth(superAdmin.token),
    });
    expect(adminSupportResponse.status()).toBe(200);
    const adminSupportBody = await adminSupportResponse.json();
    const adminSupportList = adminSupportBody.data ?? adminSupportBody;
    const firstSupportIdentity = adminSupportList.find((person: { email: string }) => person.email === 'support@test.com');
    expect(firstSupportIdentity?.id).toBeTruthy();

    const firstReply = await support.context.post('/api/support/tickets/' + ticket.id + '/messages', {
      headers: auth(support.token),
      data: { body: 'The support team has received your request and is reviewing the reported workflow.' },
    });
    expect(firstReply.status()).toBe(201);
    const claimedDetailResponse = await support.context.get('/api/support/tickets/' + ticket.id, {
      headers: auth(support.token),
    });
    expect(claimedDetailResponse.status()).toBe(200);
    const claimedDetailBody = await claimedDetailResponse.json();
    const claimedTicket = claimedDetailBody.data ?? claimedDetailBody;
    expect(claimedTicket.assigneeUserId).toBe(firstSupportIdentity.id);

    const email = 'support-assignment-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '@test.invalid';
    const createResponse = await superAdmin.context.post('/api/admin/support', {
      headers: auth(superAdmin.token),
      data: { name: 'Support Assignment E2E', email },
    });
    expect(createResponse.status(), await createResponse.text()).toBe(201);
    const createBody = await createResponse.json();
    const createdUser = createBody.data ?? createBody;
    expect(typeof createdUser.id).toBe('string');
    expect(typeof createdUser.tempPassword).toBe('string');

    const genericUsers = await superAdmin.context.get('/api/admin/users', {
      headers: auth(superAdmin.token),
    });
    expect(genericUsers.status()).toBe(200);
    const genericUsersBody = await genericUsers.json();
    const genericUsersList = genericUsersBody.data ?? genericUsersBody;
    expect(genericUsersList.some((user: { id: string }) => user.id === createdUser.id)).toBe(false);

    const genericDetail = await superAdmin.context.get('/api/admin/users/' + createdUser.id, {
      headers: auth(superAdmin.token),
    });
    expect(genericDetail.status()).toBe(404);
    const genericDelete = await superAdmin.context.delete('/api/admin/users/' + createdUser.id, {
      headers: auth(superAdmin.token),
    });
    expect(genericDelete.status()).toBe(403);

    const secondSupportContext = await apiRequest.newContext({ baseURL: BASE_URL });
    try {
      const secondSupportToken = await login(secondSupportContext, email, createdUser.tempPassword as string);
      await acceptRequiredPlatformConsents(secondSupportContext, BASE_URL, secondSupportToken);
      const secondSupport: AuthenticatedUser = { context: secondSupportContext, token: secondSupportToken };

      const assignResponse = await support.context.patch('/api/support/tickets/' + ticket.id, {
        headers: auth(support.token),
        data: { assigneeUserId: createdUser.id },
      });
      expect(assignResponse.status()).toBe(200);

      const firstStaffQueueResponse = await support.context.get('/api/support/queue?page=1&limit=100', {
        headers: auth(support.token),
      });
      expect(firstStaffQueueResponse.status()).toBe(200);
      const firstStaffQueueBody = await firstStaffQueueResponse.json();
      const firstStaffQueue = firstStaffQueueBody.data ?? firstStaffQueueBody;
      expect(firstStaffQueue.tickets.some((item: { id: string }) => item.id === ticket.id)).toBe(false);

      const forbiddenDetail = await support.context.get('/api/support/tickets/' + ticket.id, {
        headers: auth(support.token),
      });
      expect(forbiddenDetail.status()).toBe(403);
      const forbiddenReply = await support.context.post('/api/support/tickets/' + ticket.id + '/messages', {
        headers: auth(support.token),
        data: { body: 'Attempt to reply to another assigned support ticket' },
      });
      expect(forbiddenReply.status()).toBe(403);
      const forbiddenUpdate = await support.context.patch('/api/support/tickets/' + ticket.id, {
        headers: auth(support.token),
        data: { priority: 'HIGH' },
      });
      expect(forbiddenUpdate.status()).toBe(403);

      const ownerQueueResponse = await secondSupport.context.get('/api/support/queue?page=1&limit=100', {
        headers: auth(secondSupport.token),
      });
      expect(ownerQueueResponse.status()).toBe(200);
      const ownerQueueBody = await ownerQueueResponse.json();
      const ownerQueue = ownerQueueBody.data ?? ownerQueueBody;
      expect(ownerQueue.tickets.some((item: { id: string }) => item.id === ticket.id)).toBe(true);

      const ownerDetail = await secondSupport.context.get('/api/support/tickets/' + ticket.id, {
        headers: auth(secondSupport.token),
      });
      expect(ownerDetail.status()).toBe(200);
      const rootDetail = await superAdmin.context.get('/api/support/tickets/' + ticket.id, {
        headers: auth(superAdmin.token),
      });
      expect(rootDetail.status()).toBe(200);

      const closeAndReturn = await superAdmin.context.patch('/api/support/tickets/' + ticket.id, {
        headers: auth(superAdmin.token),
        data: { status: 'CLOSED', assigneeUserId: firstSupportIdentity.id },
      });
      expect(closeAndReturn.status()).toBe(200);
      const secondaryAfterHandoff = await secondSupport.context.get('/api/support/tickets/' + ticket.id, {
        headers: auth(secondSupport.token),
      });
      expect(secondaryAfterHandoff.status()).toBe(403);

      const revokeSessionsResponse = await superAdmin.context.post('/api/admin/support/' + createdUser.id + '/sessions/expire-all', {
        headers: auth(superAdmin.token),
      });
      expect(revokeSessionsResponse.status()).toBe(200);
      const revokeSessionsBody = await revokeSessionsResponse.json();
      const revokeSessionsResult = revokeSessionsBody.data ?? revokeSessionsBody;
      expect(revokeSessionsResult.sessionsRevoked).toBeGreaterThan(0);
      const revokedSessionQueue = await secondSupport.context.get('/api/support/queue', {
        headers: auth(secondSupport.token),
      });
      expect(revokedSessionQueue.status()).toBe(401);

      const resetPasswordResponse = await superAdmin.context.post('/api/admin/support/' + createdUser.id + '/reset-password', {
        headers: auth(superAdmin.token),
      });
      expect(resetPasswordResponse.status()).toBe(200);
      const resetPasswordBody = await resetPasswordResponse.json();
      const resetPasswordResult = resetPasswordBody.data ?? resetPasswordBody;
      expect(typeof resetPasswordResult.tempPassword).toBe('string');
      expect(resetPasswordResult.tempPassword.length).toBeGreaterThanOrEqual(16);

      const postResetContext = await apiRequest.newContext({ baseURL: BASE_URL });
      try {
        const postResetToken = await login(postResetContext, email, resetPasswordResult.tempPassword);
        const postResetQueue = await postResetContext.get('/api/support/queue', {
          headers: auth(postResetToken),
        });
        expect(postResetQueue.status()).toBe(200);
      } finally {
        await postResetContext.dispose();
      }

      const deleteResponse = await superAdmin.context.delete('/api/admin/support/' + createdUser.id, {
        headers: auth(superAdmin.token),
      });
      expect(deleteResponse.status()).toBe(200);
    } finally {
      await secondSupportContext.dispose();
    }
  });
});
