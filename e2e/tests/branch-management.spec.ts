import { test, expect, type Page } from '@playwright/test';
import { PrismaClient } from '../../dentvision-backend/node_modules/@prisma/client/index.js';
import { dismissCookieNotice, dismissRoleOnboardingWelcome } from '../helpers/legal-consent';

const BASE = process.env.PLAYWRIGHT_UI_URL || 'http://localhost:3000';
const OWNER_EMAIL = 'owner-a@test.com';
const PASSWORD = ['Test', '1234!'].join('');
const prisma = new PrismaClient();
let ownerClinicId = '';
let ownerOrganizationId = '';
let doctorBranchAssignmentCleanup: {
  userId: string;
  personId: string;
  branchId: string;
  originalClinicBranchId: string | null;
  originalActiveBranchIds: string[];
} | null = null;

async function login(page: Page) {
  await page.goto(`${BASE}/login?role=owner`);
  await dismissCookieNotice(page);
  await page.locator('input[type="email"]').fill(OWNER_EMAIL);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Войти в DentVision' }).click();
  await page.waitForURL(/\/ai(?:$|[?#])/, { timeout: 20000 });
  await dismissRoleOnboardingWelcome(page);
}

async function bearerHeaders(page: Page): Promise<{ Authorization: string }> {
  const token = await page.evaluate(() => {
    try {
      const stored = sessionStorage.getItem('dv_tokens');
      if (stored) {
        const parsed = JSON.parse(stored) as { access?: unknown };
        if (typeof parsed.access === 'string' && parsed.access) return parsed.access;
      }
    } catch { /* invalid test storage is handled by the assertion below */ }
    return null;
  });
  expect(token, 'browser login must store a usable access token').toBeTruthy();
  return { Authorization: `Bearer ${token}` };
}

function branchRow(page: Page, name: string) {
  // The branch is one accessible button containing its name, code and status badge.
  // The known E2E fixture names use a simple alphanumeric pattern, so partial regex
  // matching safely finds the row without requiring a standalone text node.
  return page.getByRole('button', { name: new RegExp(name) });
}
async function openBranchManagement(page: Page) {
  await page.goto(`${BASE}/settings`);
  await page.getByRole('button', { name: 'Организация', exact: true }).click();
  await expect(page.getByText('Организация и филиалы', { exact: true })).toBeVisible({ timeout: 15000 });
}

async function createBranch(page: Page, name: string) {
  await page.getByRole('button', { name: 'Новый филиал', exact: true }).click();
  await page.getByLabel('Название *', { exact: true }).fill(name);
  await page.getByLabel('Код', { exact: true }).fill(`E2E${Date.now()}`);
  const createResponsePromise = page.waitForResponse(
    (response) => response.url().includes('/api/branches') && response.request().method() === 'POST',
    { timeout: 15000 },
  );
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  const createResponse = await createResponsePromise;
  const createBody = await createResponse.json().catch(() => null);
  expect(createResponse.status(), `Branch creation returned HTTP ${createResponse.status()}: ${JSON.stringify(createBody)}`).toBe(201);
  await expect(branchRow(page, name)).toBeVisible({ timeout: 15000 });

  const response = await page.request.get(`/api/branches?organizationId=${encodeURIComponent(ownerOrganizationId)}`, {
    headers: await bearerHeaders(page),
  });
  expect(response.ok(), `Branch listing returned HTTP ${response.status()}: ${await response.text()}`).toBeTruthy();
  const raw = await response.json();
  const branches = Array.isArray(raw) ? raw : raw?.data ?? [];
  const branch = branches.find((item: { name?: string }) => item.name === name);
  expect(branch?.id).toBeTruthy();
  await expect(branchRow(page, name)).toBeVisible({ timeout: 15000 });
  return branch.id as string;
}

test.describe('Canonical organization branch management', () => {
  test.beforeAll(async () => {
    const [owner, clinic] = await Promise.all([
      prisma.user.findUnique({ where: { email: OWNER_EMAIL }, select: { id: true } }),
      prisma.clinic.findFirst({ where: { name: 'E2E Clinic A' }, select: { id: true } }),
    ]);
    expect(owner?.id, 'E2E owner fixture must exist').toBeTruthy();
    expect(clinic?.id, 'E2E Clinic A fixture must exist').toBeTruthy();
    ownerClinicId = clinic!.id;
    const membership = await prisma.clinicMember.findUnique({
      where: { userId_clinicId: { userId: owner!.id, clinicId: ownerClinicId } },
      select: { role: true },
    });
    expect(membership?.role, 'E2E owner must be a member of E2E Clinic A').toBe('OWNER');
    const organization = await prisma.organization.findFirst({
      where: { originalType: 'Clinic', originalId: ownerClinicId },
      select: { id: true },
    });
    expect(organization?.id, 'E2E Clinic A must have a canonical Organization').toBeTruthy();
    ownerOrganizationId = organization!.id;
    await prisma.subscription.upsert({
      where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: ownerClinicId } },
      update: { plan: 'NETWORK', status: 'active', periodEnd: null },
      create: { ownerType: 'CLINIC', ownerId: ownerClinicId, plan: 'NETWORK', status: 'active', periodEnd: null },
    });
  });

  test.afterEach(async () => {
    const cleanup = doctorBranchAssignmentCleanup;
    doctorBranchAssignmentCleanup = null;
    if (!cleanup) return;

    // BRANCH-002 temporarily assigns the shared doctor fixture to a second
    // branch. Restore both the legacy single-branch pointer and the canonical
    // BranchMember set so later role/visual suites start from the seeded state.
    await prisma.$transaction(async (tx) => {
      await tx.branchMember.updateMany({
        where: { personId: cleanup.personId, branchId: cleanup.branchId },
        data: { active: false },
      });
      await tx.clinicMember.updateMany({
        where: {
          userId: cleanup.userId,
          clinicId: ownerClinicId,
          branchId: cleanup.branchId,
        },
        data: { branchId: cleanup.originalClinicBranchId },
      });
      // Keep the temporary fixture branch and all its records for auditability,
      // but archive it after removing the temporary doctor assignment.
      await tx.$executeRaw`UPDATE "branches"
        SET "active" = false, "updated_at" = CURRENT_TIMESTAMP
        WHERE "id" = ${cleanup.branchId} AND "clinic_id" = ${ownerClinicId}`;
    });

    const restoredMembership = await prisma.clinicMember.findUnique({
      where: { userId_clinicId: { userId: cleanup.userId, clinicId: ownerClinicId } },
      select: { branchId: true },
    });
    expect(restoredMembership?.branchId, 'BRANCH-002 must restore the doctor legacy branch pointer')
      .toBe(cleanup.originalClinicBranchId);

    const activeBranchMemberships = await prisma.branchMember.findMany({
      where: { personId: cleanup.personId, active: true },
      select: { branchId: true },
    });
    expect(
      activeBranchMemberships.map((membership) => membership.branchId).sort(),
      'BRANCH-002 must not leak its temporary BranchMember assignment into later suites',
    ).toEqual([...cleanup.originalActiveBranchIds].sort());
  });

  test.afterAll(async () => { await prisma.$disconnect(); });
  test('BRANCH-004: branch code uniqueness is a recoverable conflict for create and edit', async ({ page }) => {
    await login(page);
    await openBranchManagement(page);

    const firstName = `E2E Code A ${Date.now()}`;
    const secondName = `E2E Code B ${Date.now()}`;
    await createBranch(page, firstName);
    await createBranch(page, secondName);

    const raw = await page.request.get(`/api/branches?organizationId=${encodeURIComponent(ownerOrganizationId)}`, { headers: await bearerHeaders(page) });
    expect(raw.ok()).toBeTruthy();
    const payload = await raw.json();
    const branches = Array.isArray(payload) ? payload : payload?.data ?? [];
    const first = branches.find((item: { name?: string }) => item.name === firstName);
    const second = branches.find((item: { name?: string }) => item.name === secondName);
    expect(first?.id).toBeTruthy();
    expect(second?.id).toBeTruthy();
    expect(first?.code).toBeTruthy();
    expect(second?.code).toBeTruthy();

    const headers = await bearerHeaders(page);
    const duplicateCreate = await page.request.post('/api/branches', {
      headers,
      data: {
        organizationId: first.organizationId,
        clinicId: first.clinicId,
        code: first.code,
        name: `E2E Duplicate Code ${Date.now()}`,
      },
    });
    expect(duplicateCreate.status()).toBe(409);
    const duplicateCreateBody = await duplicateCreate.json();
    expect(duplicateCreateBody.code || duplicateCreateBody.data?.code).toBe('BRANCH_CODE_CONFLICT');

    const duplicateEdit = await page.request.patch(`/api/branches/${second.id}`, {
      headers,
      data: { code: first.code },
    });
    expect(duplicateEdit.status()).toBe(409);
    const duplicateEditBody = await duplicateEdit.json();
    expect(duplicateEditBody.code || duplicateEditBody.data?.code).toBe('BRANCH_CODE_CONFLICT');
  });


  test('BRANCH-001: owner creates a persistent branch from Settings → Organization', async ({ page }) => {
    await login(page);
    await openBranchManagement(page);

    const branchName = `E2E Branch ${Date.now()}`;
    await createBranch(page, branchName);
    await page.reload();
    // Settings intentionally returns to the default Clinic tab after reload.
    // Reopen Organization so this persistence assertion tests the actual branch list.
    await openBranchManagement(page);
    await expect(branchRow(page, branchName)).toBeVisible({ timeout: 15000 });
  });

  test('BRANCH-002: owner archives a non-default branch without deleting its record', async ({ page }) => {
    await login(page);
    await openBranchManagement(page);

    const branchName = `E2E Archive ${Date.now()}`;
    const branchId = await createBranch(page, branchName);

    // Assign through the same API used by the branch-management UI. This must
    // persist both the legacy ClinicMember and canonical BranchMember records.
    // An owner token is not sufficient for this regression: owners legitimately
    // retain organization-level access to all ACTIVE branches.
    const ownerHeaders = await bearerHeaders(page);

    // Inventory is operational data too: a clinic owner may manage active
    // branches, but archived-branch stock must leave normal API listings.
    const archivedInventoryName = `RB035 Archived Inventory ${Date.now()}`;
    const inventoryCreate = await page.request.post('/api/inventory', {
      headers: ownerHeaders,
      data: { name: archivedInventoryName, quantity: 7, minimum: 1, price: 100, branchId },
    });
    expect(inventoryCreate.status(), await inventoryCreate.text()).toBe(201);
    const inventoryCreateBody = await inventoryCreate.json();
    const archivedInventoryId = inventoryCreateBody.data?.id as string;
    expect(archivedInventoryId).toBeTruthy();

    const doctor = await prisma.user.findUnique({ where: { email: 'doctor-a@test.com' }, select: { id: true } });
    expect(doctor?.id, 'E2E doctor fixture must exist').toBeTruthy();
    const doctorPerson = await prisma.person.findFirst({
      where: { userId: doctor!.id, organizationId: ownerOrganizationId },
      select: { id: true },
    });
    expect(doctorPerson?.id, 'E2E doctor must have its canonical clinic Person').toBeTruthy();
    const doctorMembership = await prisma.clinicMember.findUnique({
      where: { userId_clinicId: { userId: doctor!.id, clinicId: ownerClinicId } },
      select: { branchId: true },
    });
    expect(doctorMembership, 'E2E doctor clinic membership must exist').toBeTruthy();
    const originalBranchMemberships = await prisma.branchMember.findMany({
      where: { personId: doctorPerson!.id, active: true },
      select: { branchId: true },
    });
    doctorBranchAssignmentCleanup = {
      userId: doctor!.id,
      personId: doctorPerson!.id,
      branchId,
      originalClinicBranchId: doctorMembership!.branchId,
      originalActiveBranchIds: originalBranchMemberships.map((membership) => membership.branchId),
    };

    const assignment = await page.request.post(`/api/branches/${branchId}/members/${doctor!.id}`, {
      headers: ownerHeaders,
    });
    expect(assignment.status(), await assignment.text()).toBe(200);

    const doctorLogin = await page.request.post('/api/auth/login', {
      data: { email: 'doctor-a@test.com', password: PASSWORD },
    });
    expect(doctorLogin.status(), await doctorLogin.text()).toBe(200);
    const doctorLoginData = (await doctorLogin.json()).data;
    const doctorAccessToken = String(doctorLoginData.accessToken || '');
    expect(doctorAccessToken).toBeTruthy();

    const doctorSwitch = await page.request.post('/api/iam/switch-context', {
      headers: { Authorization: `Bearer ${doctorAccessToken}` },
      data: { scopeType: 'CLINIC', scopeId: ownerOrganizationId, branchId },
    });
    expect(doctorSwitch.status(), await doctorSwitch.text()).toBe(200);
    const doctorBranchTokens = (await doctorSwitch.json()).data;
    const staleBranchAccessToken = String(doctorBranchTokens.accessToken || '');
    const doctorRefreshToken = String(doctorBranchTokens.refreshToken || '');
    expect(staleBranchAccessToken).toBeTruthy();
    expect(doctorRefreshToken).toBeTruthy();

    // Keep a real patient record on the branch being archived. The database row
    // must survive, while ordinary owner patient APIs must stop returning it.
    const archivedPatient = await prisma.patient.create({
      data: {
        clinicId: ownerClinicId,
        branchId,
        firstName: 'Archived Branch',
        lastName: `E2E Patient ${Date.now()}`,
        notes: 'RB-035 archive isolation fixture',
      },
      select: { id: true, branchId: true, lastName: true },
    });
    const patientBeforeArchive = await page.request.get(`/api/patients/${archivedPatient.id}`, {
      headers: ownerHeaders,
    });
    expect(patientBeforeArchive.status(), await patientBeforeArchive.text()).toBe(200);

    const invoiceIdempotencyKey = `rb035-invoice-${Date.now()}`;
    const archivedPatientInvoiceResponse = await page.request.post('/api/billing/invoices', {
      headers: { ...ownerHeaders, 'Idempotency-Key': invoiceIdempotencyKey },
      data: { patientId: archivedPatient.id, amount: 8765, items: [{ name: 'RB-035 archive fixture', price: 8765 }] },
    });
    expect(archivedPatientInvoiceResponse.status(), await archivedPatientInvoiceResponse.text()).toBe(201);
    const archivedPatientInvoice = (await archivedPatientInvoiceResponse.json()).data;
    expect(archivedPatientInvoice.branchId).toBe(branchId);

    const invoiceBeforeArchive = await page.request.get(`/api/billing/invoices/${archivedPatientInvoice.id}`, {
      headers: ownerHeaders,
    });
    expect(invoiceBeforeArchive.status(), await invoiceBeforeArchive.text()).toBe(200);

    await branchRow(page, branchName).click();
    await page.getByRole('button', { name: 'Архивировать', exact: true }).click();
    await expect(branchRow(page, branchName)).toContainText('Архив', { timeout: 15000 });

    const raw = await page.request.get(`/api/branches?organizationId=${encodeURIComponent(ownerOrganizationId)}`, { headers: await bearerHeaders(page) });
    const payload = await raw.json();
    const branches = Array.isArray(payload) ? payload : payload?.data ?? [];
    const archived = branches.find((item: { id?: string }) => item.id === branchId);
    expect(archived?.active).toBe(false);

    // Archiving is a permission change, not a data deletion: keep the record
    // but remove it from normal patient search and direct patient reads, even
    // when an owner reuses the access token issued before the archive.
    const retainedPatient = await prisma.patient.findUnique({
      where: { id: archivedPatient.id },
      select: { id: true, branchId: true, lastName: true },
    });
    expect(retainedPatient).toEqual(archivedPatient);

    const ownerPatientSearch = await page.request.get(
      `/api/patients?search=${encodeURIComponent(archivedPatient.lastName)}`,
      { headers: ownerHeaders },
    );
    expect(ownerPatientSearch.status(), await ownerPatientSearch.text()).toBe(200);
    const ownerPatientSearchBody = await ownerPatientSearch.json();
    expect(ownerPatientSearchBody.data?.data ?? []).toEqual([]);

    const ownerDirectPatientRead = await page.request.get(`/api/patients/${archivedPatient.id}`, {
      headers: ownerHeaders,
    });
    expect(ownerDirectPatientRead.status()).toBe(404);

    const retainedInvoice = await prisma.invoice.findUnique({
      where: { id: archivedPatientInvoice.id },
      select: { id: true, clinicId: true, branchId: true, patientId: true, amount: true },
    });
    expect(retainedInvoice).toMatchObject({
      id: archivedPatientInvoice.id,
      clinicId: ownerClinicId,
      branchId,
      patientId: archivedPatient.id,
      amount: 8765,
    });

    const ownerInvoiceList = await page.request.get('/api/billing/invoices?limit=100', {
      headers: ownerHeaders,
    });
    expect(ownerInvoiceList.status(), await ownerInvoiceList.text()).toBe(200);
    const ownerInvoiceListBody = await ownerInvoiceList.json();
    expect(ownerInvoiceListBody.data?.data ?? []).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: archivedPatientInvoice.id })]),
    );

    const ownerDirectInvoiceRead = await page.request.get(`/api/billing/invoices/${archivedPatientInvoice.id}`, {
      headers: ownerHeaders,
    });
    expect(ownerDirectInvoiceRead.status()).toBe(404);

    const archivedInvoiceReplay = await page.request.post('/api/billing/invoices', {
      headers: { ...ownerHeaders, 'Idempotency-Key': invoiceIdempotencyKey },
      data: { patientId: archivedPatient.id, amount: 8765, items: [{ name: 'RB-035 archive fixture', price: 8765 }] },
    });
    expect(archivedInvoiceReplay.status()).toBe(404);

    const archivedInvoicePayment = await page.request.post(`/api/billing/invoices/${archivedPatientInvoice.id}/pay`, {
      headers: ownerHeaders,
      data: { amount: 8765, paymentMethod: 'cash' },
    });
    expect(archivedInvoicePayment.status()).toBe(404);

    const archivedPatientPrepayment = await page.request.post(`/api/billing/patients/${archivedPatient.id}/prepayment`, {
      headers: ownerHeaders,
      data: { amount: 1000, paymentMethod: 'cash' },
    });
    expect(archivedPatientPrepayment.status()).toBe(404);

    const retainedInventory = await prisma.inventoryItem.findUnique({
      where: { id: archivedInventoryId },
      select: { id: true, branchId: true, name: true },
    });
    expect(retainedInventory).toEqual({
      id: archivedInventoryId,
      branchId,
      name: archivedInventoryName,
    });

    const ownerInventoryList = await page.request.get(
      `/api/inventory?q=${encodeURIComponent(archivedInventoryName)}`,
      { headers: ownerHeaders },
    );
    expect(ownerInventoryList.status(), await ownerInventoryList.text()).toBe(200);
    const ownerInventoryListBody = await ownerInventoryList.json();
    expect(ownerInventoryListBody.data ?? []).toEqual([]);

    const workspace = await page.request.post(`/api/branches/${branchId}/workspace`, { headers: ownerHeaders });
    expect(workspace.status()).toBe(409);
    expect((await workspace.json()).code).toBe('BRANCH_ARCHIVED');

    const ownerSwitchArchived = await page.request.post('/api/iam/switch-context', {
      headers: ownerHeaders,
      data: { scopeType: 'CLINIC', scopeId: ownerOrganizationId, branchId },
    });
    expect(ownerSwitchArchived.status()).toBe(409);
    expect((await ownerSwitchArchived.json()).code).toBe('BRANCH_ARCHIVED');

    const staleDoctorHeaders = { Authorization: `Bearer ${staleBranchAccessToken}` };
    const staleOperationalRead = await page.request.get('/api/patients', { headers: staleDoctorHeaders });
    expect(staleOperationalRead.status()).toBe(403);
    expect((await staleOperationalRead.json()).code).toBe('BRANCH_ARCHIVED');

    const refreshed = await page.request.post('/api/auth/refresh', { data: { refreshToken: doctorRefreshToken } });
    expect(refreshed.status(), await refreshed.text()).toBe(200);
    const refreshedTokens = (await refreshed.json()).data;
    const refreshedDoctorAccessToken = String(refreshedTokens.accessToken || '');
    expect(refreshedDoctorAccessToken).toBeTruthy();

    const recoveredContexts = await page.request.get('/api/iam/me/contexts', {
      headers: { Authorization: `Bearer ${refreshedDoctorAccessToken}` },
    });
    expect(recoveredContexts.status(), await recoveredContexts.text()).toBe(200);
    const recoveredContext = ((await recoveredContexts.json()).data?.contexts || []).find(
      (item: { organizationId?: string; scopeType?: string }) => item.organizationId === ownerOrganizationId,
    );
    expect(recoveredContext, 'doctor keeps the organization identity after the archived branch claim is dropped').toBeTruthy();
    expect(recoveredContext.branchId).not.toBe(branchId);

    const recoveredArchivedSwitch = await page.request.post('/api/iam/switch-context', {
      headers: { Authorization: `Bearer ${refreshedDoctorAccessToken}` },
      data: { scopeType: 'CLINIC', scopeId: ownerOrganizationId, branchId },
    });
    expect(recoveredArchivedSwitch.status()).toBe(409);
    expect((await recoveredArchivedSwitch.json()).code).toBe('BRANCH_ARCHIVED');

    await page.getByRole('button', { name: 'Восстановить филиал', exact: true }).click();
    await expect(branchRow(page, branchName)).not.toContainText('Архив', { timeout: 15000 });

    const afterRestore = await page.request.get(`/api/branches?organizationId=${encodeURIComponent(ownerOrganizationId)}`, { headers: ownerHeaders });
    const restorePayload = await afterRestore.json();
    const restoredBranches = Array.isArray(restorePayload) ? restorePayload : restorePayload?.data ?? [];
    expect(restoredBranches.find((item: { id?: string }) => item.id === branchId)?.active).toBe(true);

    // The pre-existing BranchMember assignment is preserved; access resumes only
    // after the owner explicitly restores the archived branch.
    const switchRestored = await page.request.post('/api/iam/switch-context', {
      headers: { Authorization: `Bearer ${refreshedDoctorAccessToken}` },
      data: { scopeType: 'CLINIC', scopeId: ownerOrganizationId, branchId },
    });
    expect(switchRestored.status(), await switchRestored.text()).toBe(200);
  });
  test('BRANCH-003: workspace switcher selects a branch and propagates branch scope', async ({ page }) => {
    await login(page);
    await openBranchManagement(page);

    const branchName = `E2E Switch ${Date.now()}`;
    const branchId = await createBranch(page, branchName);

    await page.goto(`${BASE}/ai`);
    const trigger = page.getByTestId('workspace-switcher-trigger');
    await expect(trigger).toBeVisible({ timeout: 15000 });
    await trigger.click();
    const workspaceMenu = page.getByTestId('workspace-switcher-menu');
    await expect(workspaceMenu).toBeVisible();

    const branchList = () => workspaceMenu.getByRole('group', { name: 'Филиалы организации' });
    const branchOption = () => branchList().getByRole('button', { name: new RegExp(branchName) });
    await workspaceMenu.getByRole('button', { name: /^Филиалы/ }).click();
    // Workspace contexts are listed before branches. Scroll the actual menu
    // container to the branch section instead of asking Playwright to scroll an
    // off-screen descendant through the document viewport.
    await expect(branchOption()).toBeAttached({ timeout: 15000 });
    await workspaceMenu.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await expect(branchOption()).toBeInViewport({ timeout: 5000 });
    await branchOption().click({ timeout: 15000 });
    await expect(page.getByTestId('workspace-switcher-menu')).toBeHidden();

    // The trigger displays the organization/workspace name, not the selected
    // branch name. Reopen the menu and assert the selected branch's semantic
    // state rather than asserting unrelated trigger text.
    await trigger.click();
    await expect(page.getByTestId('workspace-switcher-menu')).toBeVisible();
    await workspaceMenu.getByRole('button', { name: /^Филиалы/ }).click();
    await expect(branchOption()).toHaveAttribute('aria-current', 'true');
    await trigger.click();

    // Selecting a branch changes the active workspace context but does not itself
    // issue a scoped read. Navigate to a real data-driven screen and verify that its
    // first API request carries the selected branch scope.
    const branchRequest = page.waitForRequest(
      (request) => request.url().includes('/api/') && request.headers()['x-dentvision-branch-id'] === branchId,
      { timeout: 15000 },
    );
    await page.goto(`${BASE}/crm/schedule`);
    const scopedRequest = await branchRequest;
    expect(scopedRequest.headers()['x-dentvision-branch-id']).toBe(branchId);

    // The picker is driven by the same workspace read-model that feeds downstream
    // navigation. Reopen it and verify the selected branch remains active.
    await trigger.click();
    await expect(page.getByTestId('workspace-switcher-menu')).toBeVisible();
    await workspaceMenu.getByRole('button', { name: /^Филиалы/ }).click();
    await expect(branchOption()).toHaveAttribute('aria-current', 'true');
    await trigger.click();

    await page.reload();
    await trigger.click();
    await expect(page.getByTestId('workspace-switcher-menu')).toBeVisible();
    await workspaceMenu.getByRole('button', { name: /^Филиалы/ }).click();
    await expect(branchOption()).toHaveAttribute('aria-current', 'true');
  });

});