import { test, expect, type Page, request } from '@playwright/test';
import { makeIin } from '../helpers/iin';

const BASE = process.env.PLAYWRIGHT_UI_URL || 'http://localhost:3000';
const PASSWORD = 'Test1234!';
async function dismissCookieNotice(page: Page) {
  const acknowledge = page.getByTestId('cookie-notice').getByRole('button', { name: 'Понятно' });
  await acknowledge.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  if (await acknowledge.isVisible().catch(() => false)) {
    await acknowledge.click();
  }
}

const OWNER_EMAIL = 'owner-a@test.com';

async function login(page: Page, role = 'owner') {
  // Workspace creation switches the active JWT. Re-authentication must not reuse
  // that scoped session or the login screen can redirect before credentials render.
  await page.context().clearCookies();
  if (page.url() !== 'about:blank') {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  }
  await page.goto(`${BASE}/login?role=${role}`);
  await dismissCookieNotice(page);
  await page.locator('input[type="email"]').fill(OWNER_EMAIL);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Войти в DentVision' }).click();
  await page.waitForURL(/\/ai(?:$|[?#])/, { timeout: 20000 });
}

async function collectUiProblems(page: Page) {
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('requestfailed', request => failedRequests.push(`${request.method()} ${request.url()}`));
  return { consoleErrors, failedRequests };
}

test.describe('DentVision organization owner lifecycle', () => {
  test('ORG-001: partner owner onboarding creates real workspaces', async ({ page }) => {
    const types = [
      ['диагностический центр', 'center', /\/diagnostics\/center/],
      ['медицинскую лабораторию', 'laboratory', /\/diagnostics\/lab\?workspace=medical-lab/],
      ['зуботехническую лабораторию', 'dental_laboratory', /\/diagnostics\/lab(?:$|[?#])/],
    ] as const;
    await login(page);
    for (const [label, type, target] of types) {
      await page.goto(BASE + '/register-diagnostics?type=' + type);
      await expect(page.getByRole('heading', { name: new RegExp('Создать ' + label) })).toBeVisible({ timeout: 15000 });
      const unique = Date.now();
      await page.getByLabel('Название *').fill('E2E ' + type + ' ' + unique);
      await page.getByLabel('Город *').fill('Тараз');
      await page.getByRole('button', { name: 'Создать и открыть workspace' }).click();
      await expect(page).toHaveURL(target, { timeout: 20000 });
      // Creating a partner workspace switches the current auth context to that workspace.
      // Re-authenticate the original clinic owner before the next self-service creation so
      // this test verifies that one owner can create all supported partner workspaces.
      if (type !== 'dental_laboratory') await login(page);
    }
  });

  test('ORG-003: owner can reach staff administration and its primary actions', async ({ page }) => {
    await login(page);
    const problems = await collectUiProblems(page);
    await page.goto(`${BASE}/crm/staff`);
    await expect(page.getByText('Сотрудники', { exact: true }).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Добавить вручную/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Пригласить', exact: true }).first()).toBeVisible();
    expect(problems.consoleErrors).toEqual([]);
    expect(problems.failedRequests).toEqual([]);
  });

  test('ORG-004: owner employee lifecycle survives reload and exposes edit/remove controls', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/crm/staff`);
    await page.getByRole('button', { name: /Добавить вручную/ }).click();
    const unique = Date.now();
    const name = `E2E Lifecycle Doctor ${unique}`;
    await page.getByLabel('ФИО *').fill(name);
    await page.getByLabel('Роль *', { exact: true }).selectOption('doctor');
    await page.getByLabel('Телефон').fill('+77000000020');
    await page.getByLabel('Email').fill(`lifecycle-${unique}@test.com`);
    await page.getByLabel('Стаж (лет)').fill('5');
    await page.getByLabel('Логин *').fill(`lifecycle-${unique}`);
    await page.getByLabel('Пароль *').fill(PASSWORD);
    await page.getByRole('button', { name: 'Добавить сотрудника', exact: true }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible({ timeout: 15000 });
    await page.reload();
    await expect(page.getByText(name, { exact: true })).toBeVisible({ timeout: 15000 });
    await page.getByText(name, { exact: true }).click();
    const profile = page.getByRole('dialog', { name: 'Профиль сотрудника' });
    await expect(profile).toBeVisible();
    await expect(profile.getByRole('button', { name: 'Редактировать', exact: true })).toBeVisible();
    await expect(profile.getByRole('button', { name: 'Удалить', exact: true })).toBeVisible();
  });

  test('ORG-005: invitation flow creates a durable invitation code', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/crm/staff`);
    await page.getByRole('button', { name: 'Пригласить', exact: true }).first().click();
    await page.getByLabel('Email (необязательно)').fill(`lifecycle-invite-${Date.now()}@test.com`);
    await page.getByLabel('Роль *', { exact: true }).selectOption('doctor');
    await page.getByLabel('Срок действия (дней)').fill('7');
    await page.getByRole('button', { name: 'Создать приглашение' }).click();
    await expect(page.getByText('Код приглашения', { exact: true })).toBeVisible({ timeout: 10000 });
    const code = (await page.locator('p.font-mono').innerText()).trim();
    expect(code.length).toBeGreaterThan(3);
  });

  test('ORG-006: branch management is a release-gate capability, not just a text label', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/my-clinics`);
    await expect(page.getByText('Филиалы', { exact: true })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Добавить филиал', exact: true })).toBeVisible();
  });

  test('ORG-007: owner can navigate through core management surfaces without a dead-end', async ({ page }) => {
    await login(page);
    const routes = ['/crm/staff', '/crm/patients', '/crm/schedule', '/crm/inventory', '/crm/lab', '/diagnostics', '/crm/cashier', '/bi', '/my-clinics'];
    for (const route of routes) {
      await page.goto(`${BASE}${route}`);
      await expect(page).not.toHaveURL(/\/login/);
      await expect(page.locator('body')).not.toContainText('404');
      await expect(page.locator('body')).not.toContainText('Something went wrong');
    }
  });

  test('ORG-008: owner branch workspace switch survives reload', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/my-clinics`);
    const branchName = `E2E Workspace ${Date.now()}`;
    await page.getByRole('button', { name: 'Добавить филиал', exact: true }).click();
    await page.getByLabel('Название филиала *').fill(branchName);
    await page.getByLabel('Код').fill(`WS-${Date.now()}`);
    await page.getByRole('button', { name: 'Создать филиал', exact: true }).click();
    const row = page.getByText(branchName, { exact: true }).locator('../..').locator('..');
    await expect(row).toBeVisible({ timeout: 15000 });
    const open = row.getByRole('button', { name: /Открыть филиал|Открыть/ });
    if (await open.count()) {
      await open.first().click();
      await expect(page).not.toHaveURL(/\/login/);
      await page.reload();
      await expect(page).not.toHaveURL(/\/login/);
    }
  });

  test('ORG-009: clinic archive hides only the organization context and retains clinic clinical data', async () => {
    const api = await request.newContext({
      baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001',
    });
    let organizationId: string | null = null;
    let clinicId: string | null = null;
    let superadminToken: string | null = null;
    let archiveSucceeded = false;
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

    try {
      const signIn = async (email: string) => {
        const response = await api.post('/api/auth/login', { data: { email, password: PASSWORD } });
        expect(response.status(), await response.text()).toBe(200);
        const data = (await response.json()).data;
        return String(data.accessToken || data.tokens?.accessToken || '');
      };
      const ownerToken = await signIn(OWNER_EMAIL);
      superadminToken = await signIn('superadmin@test.com');
      expect(ownerToken).toBeTruthy();
      expect(superadminToken).toBeTruthy();

      const createdClinic = await api.post('/api/auth/clinics', {
        headers: auth(ownerToken),
        data: { name: `E2E Archive Retention ${Date.now()}`, city: 'Тараз' },
      });
      expect(createdClinic.status(), await createdClinic.text()).toBe(201);
      clinicId = String(((await createdClinic.json()).data || {}).id || '');
      expect(clinicId).toBeTruthy();

      const contextsResponse = await api.get('/api/iam/me/contexts', { headers: auth(ownerToken) });
      expect(contextsResponse.status(), await contextsResponse.text()).toBe(200);
      const contexts = (await contextsResponse.json()).data?.contexts || [];
      const clinicContext = contexts.find((context: any) =>
        context.scopeType === 'CLINIC' && context.scopeId === clinicId,
      );
      organizationId = String(clinicContext?.organizationId || '');
      expect(organizationId, 'new clinic must have a canonical Organization context').toBeTruthy();

      const switched = await api.post('/api/iam/switch-context', {
        headers: auth(ownerToken),
        data: { scopeType: 'CLINIC', scopeId: clinicId },
      });
      expect(switched.status(), await switched.text()).toBe(200);
      const clinicToken = String((await switched.json()).data?.accessToken || '');
      expect(clinicToken).toBeTruthy();

      const patient = await api.post('/api/patients', {
        headers: auth(clinicToken),
        data: {
          iin: makeIin(),
          firstName: 'D2 Archive',
          lastName: 'Retention',
          phone: '+77010004447',
        },
      });
      expect(patient.status(), await patient.text()).toBe(201);

      const archived = await api.delete(`/api/organizations/${organizationId}`, {
        headers: auth(clinicToken),
      });
      expect(archived.status(), await archived.text()).toBe(200);
      archiveSucceeded = true;
      const archiveData = (await archived.json()).data;
      expect(archiveData.archived).toBe(true);
      expect(archiveData.retained).toBe(true);

      const archivedContexts = await api.get('/api/iam/me/contexts', { headers: auth(clinicToken) });
      expect(archivedContexts.status(), await archivedContexts.text()).toBe(200);
      const remainingContexts = (await archivedContexts.json()).data?.contexts || [];
      expect(remainingContexts.some((context: any) => context.organizationId === organizationId)).toBe(false);

      const ownerRead = await api.get(`/api/clinics/${clinicId}`, { headers: auth(clinicToken) });
      expect(ownerRead.status()).toBe(403);

      // Platform recovery/read access proves the Clinic row and patient history
      // were retained; archive must never delete or deactivate the legacy Clinic.
      const retainedClinic = await api.get(`/api/clinics/${clinicId}`, { headers: auth(superadminToken) });
      expect(retainedClinic.status(), await retainedClinic.text()).toBe(200);
      const retainedData = (await retainedClinic.json()).data;
      expect(retainedData.id).toBe(clinicId);
      expect(retainedData._count?.patients).toBe(1);

      const restored = await api.post(`/api/organizations/${organizationId}/restore`, {
        headers: auth(superadminToken),
      });
      expect(restored.status(), await restored.text()).toBe(200);
      archiveSucceeded = false;

      const restoredContexts = await api.get('/api/iam/me/contexts', { headers: auth(ownerToken) });
      expect(restoredContexts.status(), await restoredContexts.text()).toBe(200);
      const afterRestore = (await restoredContexts.json()).data?.contexts || [];
      expect(afterRestore.some((context: any) => context.organizationId === organizationId)).toBe(true);
    } finally {
      if (archiveSucceeded && organizationId && superadminToken) {
        await api.post(`/api/organizations/${organizationId}/restore`, {
          headers: auth(superadminToken),
        }).catch(() => null);
      }
      await api.dispose();
    }
  });

});
