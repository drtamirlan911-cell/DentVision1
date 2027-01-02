import { test, expect, type Page } from '@playwright/test';
import { acceptRequiredLegalConsents, dismissCookieNotice } from '../helpers/legal-consent';
import { createTestUser } from '../helpers/factories';

const BASE = process.env.PLAYWRIGHT_UI_URL || 'http://localhost:3000';
const PASSWORD = 'Test1234!';
const OWNER_EMAIL = 'owner-a@test.com';

async function login(page: Page) {
  await page.goto(BASE + '/login?role=owner');
  await dismissCookieNotice(page);
  await page.locator('input[autocomplete="email"]').fill(OWNER_EMAIL);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Войти в DentVision' }).click();
  await expect(page).toHaveURL(/\/ai(?:$|[?#])/, { timeout: 20000 });
  await acceptRequiredLegalConsents(page);
}

async function expectNoNotFoundPage(page: Page) {
  const visibleText = await page.locator('body').innerText();
  // Check an actual not-found marker, not the digit sequence "404" inside
  // generated organization names or timestamps (for example 1797404750350).
  expect(visibleText).not.toMatch(/\\b404\\b|\\bnot found\\b|страница не найдена/i);
}

test.describe('Welcome real-click and self-service organization onboarding', () => {
  test('WELCOME-001: every primary Welcome action performs a real navigation', async ({ page }) => {
    const homeButtons = [
      ['DentVision', /^\/$/],
      ['Войти', /\/login/],
      ['Попробовать DentVision AI', /\/ai/],
      ['Посмотреть тарифы', /\/pricing/],
      ['Записаться к врачу', /\/book\/discover/],
      ['Найти диагностику', /\/diagnostics\/discover/],
      ['Работать с лабораторией', /\/login\?role=lab/],
      ['Купить', /\/shop/],
      ['Учиться', /\/school/],
      ['Найти работу', /\/jobs/],
    ] as const;

    for (const [label, target] of homeButtons) {
      await page.goto(BASE + '/');
      await dismissCookieNotice(page);
      await page.getByRole('button').filter({ hasText: label }).first().click();
      const currentUrl = new URL(page.url());
      const currentPath = currentUrl.pathname + currentUrl.search;
      expect(currentPath).toMatch(target);
      await expectNoNotFoundPage(page);
    }
  });

  test('WELCOME-002: every organization founder card reaches authenticated onboarding', async ({ page }) => {
    const roles = [
      ['Я врач', 'doctor', null],
      ['Я владелец клиники', 'owner', '/my-clinics?create=clinic'],
      ['Я зуботехническая лаборатория', 'dental_lab', null],
      ['Я медицинская лаборатория', 'medical_lab', null],
      ['Я диагностический центр', 'diagnostic_center', null],
      ['Я поставщик', 'supplier', null],
      ['Я академия', 'academy', null],
      ['Я лектор', 'lecturer', null],
      ['Я сотрудник клиники', 'admin', null],
      ['Я работодатель', 'employer', null],
    ] as const;

    for (const [label, expectedRole, expectedReturn] of roles) {
      await page.goto(BASE + '/');
      await dismissCookieNotice(page);
      await page.getByRole('button', { name: new RegExp(label) }).click();
      await expect(page).toHaveURL(/\/login\?/);
      const params = new URL(page.url()).searchParams;
      expect(params.get('role')).toBe(expectedRole);
      expect(params.get('returnUrl')).toBe(expectedReturn);
    }
  });

  test('WELCOME-003: authenticated owner creates a diagnostic center and lands in center workspace', async ({ page }) => {
    await login(page);
    await page.goto(BASE + '/register-diagnostics?type=center');
    const unique = Date.now();
    await page.getByLabel('Название *').fill('E2E Center ' + unique);
    await page.getByLabel('Город *').fill('Тараз');
    await page.getByRole('button', { name: 'Создать и открыть workspace' }).click();
    await expect(page).toHaveURL(/\/diagnostics\/center(?:$|[?#])/, { timeout: 20000 });
    await expectNoNotFoundPage(page);
  });

  test('WELCOME-004: authenticated owner creates a medical laboratory and lands in medical workspace', async ({ page }) => {
    await login(page);
    await page.goto(BASE + '/register-diagnostics?type=laboratory');
    const unique = Date.now();
    await page.getByLabel('Название *').fill('E2E Medical Lab ' + unique);
    await page.getByLabel('Город *').fill('Тараз');
    await page.getByRole('button', { name: 'Создать и открыть workspace' }).click();
    await expect(page).toHaveURL(/\/diagnostics\/lab\?workspace=medical-lab/, { timeout: 20000 });
    await acceptRequiredLegalConsents(page);
    await expectNoNotFoundPage(page);
  });

  test('WELCOME-005: authenticated owner creates a dental laboratory and lands in dental workspace', async ({ page }) => {
    await login(page);
    await page.goto(BASE + '/register-diagnostics?type=dental_laboratory');
    const unique = Date.now();
    await page.getByLabel('Название *').fill('E2E Dental Lab ' + unique);
    await page.getByLabel('Город *').fill('Тараз');
    await page.getByRole('button', { name: 'Создать и открыть workspace' }).click();
    await expect(page).toHaveURL(/\/diagnostics\/lab(?:$|[?#])(?!.*workspace=medical-lab)/, { timeout: 20000 });
    await expectNoNotFoundPage(page);
  });

  test('WELCOME-006: authenticated owner creates a clinic and lands in CRM workspace', async ({ page }) => {
    await login(page);
    await page.goto(BASE + '/my-clinics?create=clinic');
    const unique = Date.now();
    await page.getByLabel('Название клиники *').fill('E2E Clinic ' + unique);
    await page.getByLabel('Город').fill('Тараз');
    await page.getByRole('button', { name: 'Создать клинику', exact: true }).click();
    await expect(page).toHaveURL(/\/crm\/schedule/, { timeout: 20000 });
    await expectNoNotFoundPage(page);
  });

  test('WELCOME-007: new dental-lab owner creates only the selected partner workspace', async ({ page }) => {
    const unique = Date.now();
    await page.goto(BASE + '/login?role=dental_lab&register=1');
    await dismissCookieNotice(page);
    await page.getByLabel('Имя и фамилия').fill('E2E Dental Owner ' + unique);
    await page.getByLabel('Email для входа').fill('dental-owner-' + unique + '@example.test');
    await page.getByLabel('Телефон').fill('+7701000' + String(unique).slice(-4));
    await page.getByLabel('Название зуботехнической лаборатории').fill('E2E Dental Lab ' + unique);
    await page.getByLabel('Город').fill('Тараз');
    await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Повторите пароль').fill(PASSWORD);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Создать аккаунт и рабочее пространство' }).click();
    await expect(page).toHaveURL(/\/diagnostics\/lab\?workspace=dental-lab/, { timeout: 30000 });
    await acceptRequiredLegalConsents(page);
    await expectNoNotFoundPage(page);
  });

  test('WELCOME-008: new medical-lab owner lands directly in the medical-lab workspace', async ({ page }) => {
    const unique = Date.now();
    await page.goto(BASE + '/login?role=medical_lab&register=1');
    await dismissCookieNotice(page);
    await page.getByLabel('Имя и фамилия').fill('E2E Medical Owner ' + unique);
    await page.getByLabel('Email для входа').fill('medical-owner-' + unique + '@example.test');
    await page.getByLabel('Телефон').fill('+7702000' + String(unique).slice(-4));
    await page.getByLabel('Название медицинской лаборатории').fill('E2E Medical Lab ' + unique);
    await page.getByLabel('Город').fill('Тараз');
    await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Повторите пароль').fill(PASSWORD);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Создать аккаунт и рабочее пространство' }).click();
    await expect(page).toHaveURL(/\/diagnostics\/lab\?workspace=medical-lab/, { timeout: 30000 });
    await acceptRequiredLegalConsents(page);
    await expectNoNotFoundPage(page);
  });

  test('WELCOME-011: unpublished or missing legal acceptance blocks workspace until explicit click-wrap', async ({ page }) => {
    // Use a fresh synthetic identity on every retry so a previous successful
    // click-wrap cannot make the next attempt start with accepted evidence.
    const legalPendingUser = await createTestUser({
      firstName: 'Legal',
      lastName: 'Pending E2E',
      role: 'STUDENT' as any,
    });
    await page.goto(BASE + '/login?role=student');
    await dismissCookieNotice(page);
    await page.locator('input[autocomplete="email"]').fill(legalPendingUser.email);
    await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
    await page.getByRole('button', { name: 'Войти в DentVision' }).click();
    await expect(page).toHaveURL(/\/school(?:$|[?#])/, { timeout: 20000 });

    const legalHeading = page.getByRole('heading', { name: 'Юридические документы рабочего пространства' });
    await expect(legalHeading).toBeVisible({ timeout: 15000 });
    const acceptanceButtons = page.getByRole('button', { name: /Прочитал и принимаю|Принимаю новую версию/ });
    await expect(acceptanceButtons).toHaveCount(2);
    await acceptRequiredLegalConsents(page);
    await expect(legalHeading).toBeHidden();
    // Legal consent is shared by all authenticated workspaces. Academy and
    // employer pages do not use the clinic-specific onboarding anchor.
    const workspaceMain = page.locator('main').first();
    await expect(workspaceMain).toBeVisible({ timeout: 15000 });
    await expect.poll(
      () => workspaceMain.innerText().catch(() => ''),
      { timeout: 10000, message: 'authenticated workspace did not render after consent acceptance' },
    ).toMatch(/.{20,}/s);
  });

  test('WELCOME-009: clinic employees are sent to invitation acceptance, not organization registration', async ({ page }) => {
    await page.goto(BASE + '/login?role=admin');
    await page.getByRole('button', { name: 'Присоединиться по приглашению' }).click();
    await expect(page).toHaveURL(/\/login\?/);
    expect(new URL(page.url()).searchParams.get('returnUrl')).toBe('/onboarding?mode=join');
  });

  test('WELCOME-010: unauthenticated invitation onboarding preserves the join mode through login', async ({ page }) => {
    await page.goto(BASE + '/onboarding?mode=join');
    await expect(page).toHaveURL(/\/login\?/);
    expect(new URL(page.url()).searchParams.get('returnUrl')).toBe('/onboarding?mode=join');
  });

});
