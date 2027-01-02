import { test, expect } from '@playwright/test';
import { dismissCookieNotice, acceptRequiredLegalConsents } from '../helpers/legal-consent';

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001';
const UI_BASE = process.env.PLAYWRIGHT_UI_URL || 'http://localhost:3000';
const PASSWORD = 'Test1234!';

async function token(request: any, email: string) {
  const res = await request.post(`${BASE}/api/auth/login`, { data: { email, password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  return (body.data || body).accessToken;
}

test.describe('Finance Hub — partner economics', () => {
  test('FIN-001: finance manager can inspect durable partner economics and reconciliation', async ({ request }) => {
    const t = await token(request, 'superadmin@test.com');
    const headers = { Authorization: `Bearer ${t}` };

    const dashboard = await request.get(`${BASE}/api/finance/partner-economics/dashboard`, { headers });
    expect(dashboard.status(), await dashboard.text()).toBe(200);

    const body = await dashboard.json();
    expect(body.ok).toBeTruthy();
    expect(body.data).toHaveProperty('byVertical');
    expect(body.data.byVertical).toHaveLength(3);
    expect(body.data.byVertical.map((row: any) => row.vertical).sort()).toEqual([
      'DENTAL_LAB',
      'DIAGNOSTIC_3D',
      'MEDICAL_ANALYSIS',
    ]);
    expect(body.data.byVertical.every((row: any) =>
      Number.isInteger(row.operations)
      && typeof row.grossMinor === 'string'
      && typeof row.commissionMinor === 'string'
      && typeof row.partnerPayoutMinor === 'string'
      && typeof row.contributionMarginMinor === 'string',
    )).toBeTruthy();
    expect(Array.isArray(body.data.alerts)).toBeTruthy();

    const reconciliation = await request.get(`${BASE}/api/finance/partner-economics/reconciliation`, { headers });
    expect(reconciliation.status()).toBe(200);
    const reconciliationBody = await reconciliation.json();
    expect(reconciliationBody.ok).toBeTruthy();
    expect(reconciliationBody.data).toHaveProperty('rows');
    expect(Array.isArray(reconciliationBody.data.rows)).toBeTruthy();
    expect(Number.isInteger(reconciliationBody.data.discrepancies)).toBeTruthy();

    const transparency = await request.get(`${BASE}/api/finance/partner-economics/transparency`, { headers });
    expect(transparency.status()).toBe(200);
    const transparencyBody = await transparency.json();
    expect(transparencyBody.ok).toBeTruthy();
    expect(transparencyBody.data).toHaveProperty('rows');
    expect(Array.isArray(transparencyBody.data.rows)).toBeTruthy();
    expect(transparencyBody.data).toHaveProperty('period');
    expect(transparencyBody.data).toHaveProperty('totals');
    expect(transparencyBody.data.totals).toHaveProperty('operations');
    expect(transparencyBody.data.totals).toHaveProperty('grossMinor');
    expect(transparencyBody.data.totals).toHaveProperty('commissionMinor');
    expect(transparencyBody.data.totals).toHaveProperty('partnerPayoutMinor');
  });

  test('FIN-002: non-finance user cannot read partner economics', async ({ request }) => {
    const t = await token(request, 'doctor-a@test.com');
    const res = await request.get(`${BASE}/api/finance/partner-economics/dashboard`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    expect([401, 403]).toContain(res.status());
  });

  test('FIN-003: clinic owner without platform-finance scope is denied', async ({ request }) => {
    const t = await token(request, 'owner-a@test.com');
    const res = await request.get(`${BASE}/api/finance/partner-economics/transparency?from=not-a-date`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    // Authorization runs before the input parser: the owner must not gain a
    // validation oracle by submitting malformed platform-finance parameters.
    expect(res.status()).toBe(403);
  });

  test('FIN-004: invalid economics period is rejected for platform finance admin', async ({ request }) => {
    const t = await token(request, 'superadmin@test.com');
    const res = await request.get(`${BASE}/api/finance/partner-economics/transparency?from=not-a-date`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Некорректная дата');
  });

  test('FIN-005: platform finance exposes partner economics and reconciliation', async ({ page }, testInfo) => {
    await page.context().clearCookies();
    await page.addInitScript(() => {
      if (window.location.pathname === '/login') {
        localStorage.clear();
        sessionStorage.clear();
      }
    });
    await page.goto(`${UI_BASE}/login?role=superadmin`, { waitUntil: 'domcontentloaded' });
    await dismissCookieNotice(page);
    await page.locator('input[type="email"]').fill('superadmin@test.com');
    await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
    await page.getByRole('button', { name: 'Войти в DentVision' }).click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30000 }).toMatch(/^\\/(?:admin|ai|analytics)(?:$|\\/)/i);
    await acceptRequiredLegalConsents(page);

    await page.goto(`${UI_BASE}/platform-finance`, { waitUntil: 'domcontentloaded' });
    const economicsTab = page.getByRole('button', { name: 'Экономика партнёров' });
    await expect(economicsTab).toBeVisible({ timeout: 20000 });
    await economicsTab.click();
    await expect(page.getByRole('heading', { name: 'Экономика партнёрской сети' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Экономика по направлениям' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Целостность ledger' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Реестр начислений' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('platform-partner-economics.png'), fullPage: true });
  });
});
