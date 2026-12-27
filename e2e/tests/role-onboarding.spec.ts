import { test, expect, type Page } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_UI_URL || "http://localhost:3000";
const PASSWORD = "Test1234!";
const OWNER_EMAIL = "owner-b@test.com";

async function loginAsClinicOwner(page: Page) {
  await page.goto(BASE + "/login?role=owner");
  await page.locator('input[autocomplete="email"]').fill(OWNER_EMAIL);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Войти в DentVision" }).click();
  await expect(page).toHaveURL(/\/ai(?:$|[?#])/, { timeout: 20000 });
}

function waitForProgressSave(page: Page) {
  return page.waitForResponse((response) =>
    response.url().includes("/api/onboarding/progress")
      && response.request().method() === "PATCH"
      && response.status() === 200,
  );
}

test.describe("Role-aware onboarding persistence", () => {
  test("ONBOARDING-001: setup and checklist progress survive page reload", async ({ page }) => {
    await loginAsClinicOwner(page);

    await expect(page.getByRole("heading", { name: /управляйте клиникой как единым бизнесом/i }))
      .toBeVisible({ timeout: 20000 });

    let saved = waitForProgressSave(page);
    await page.getByRole("button", { name: "Начать настройку" }).click();
    await saved;
    await expect(page.getByRole("heading", { name: "Рабочий контекст" })).toBeVisible();

    saved = waitForProgressSave(page);
    await page.getByRole("button", { name: "Далее" }).click();
    await saved;
    await expect(page.getByRole("heading", { name: "Подготовка кабинета" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Подготовка кабинета" })).toBeVisible({ timeout: 20000 });

    saved = waitForProgressSave(page);
    await page.getByRole("button", { name: "Далее" }).click();
    await saved;
    await expect(page.getByRole("heading", { name: "Первое полезное действие" })).toBeVisible();

    saved = waitForProgressSave(page);
    await page.getByRole("button", { name: "Завершить настройку" }).click();
    await saved;
    await expect(page.getByLabel("Персональный чек-лист DentVision")).toBeVisible();

    saved = waitForProgressSave(page);
    await page.getByRole("button", { name: "Отметить выполненным: Проверьте профиль клиники" }).click();
    await saved;

    await page.reload();
    await expect(page.getByRole("button", { name: "Выполнено: Проверьте профиль клиники" }))
      .toBeVisible({ timeout: 20000 });
  });
});
