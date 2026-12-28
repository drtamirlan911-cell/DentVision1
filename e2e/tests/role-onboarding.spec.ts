import { test, expect, type Page } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_UI_URL || "http://localhost:3000";
const PASSWORD = "Test1234!";
const OWNER_EMAIL = "owner-a@test.com";

async function loginAsClinicOwner(page: Page) {
  await page.goto(BASE + "/login?role=owner");
  await page.locator('input[autocomplete="email"]').fill(OWNER_EMAIL);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Войти в DentVision" }).click();
  await expect(page).toHaveURL(/\/ai(?:$|[?#])/, { timeout: 20000 });
}

async function loginAsSupplierOwner(page: Page) {
  await page.goto(BASE + "/login?role=supplier");
  await page.locator('input[autocomplete="email"]').fill("supplier-owner@test.com");
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Войти в DentVision" }).click();
  await expect(page).toHaveURL(/\\/supplier(?:$|[?#])/, { timeout: 20000 });
}

function waitForProgressSave(page: Page) {
  return page.waitForResponse((response) =>
    response.url().includes("/api/onboarding/progress")
      && response.request().method() === "PATCH"
      && response.status() === 200,
  );
}

test.describe("Role-aware onboarding persistence", () => {
  test("ONBOARDING-002: role welcome and setup stay usable across phone, tablet and desktop", async ({ page }, testInfo) => {
    await loginAsSupplierOwner(page);

    const welcome = page.getByRole("dialog");
    await expect(page.getByRole("heading", { name: /управляйте компанией-поставщиком/i }))
      .toBeVisible({ timeout: 20000 });

    const viewports = [
      { name: "phone", width: 390, height: 844 },
      { name: "tablet", width: 768, height: 1024 },
      { name: "desktop", width: 1280, height: 720 },
    ];

    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await expect(welcome).toBeVisible();
      const bounds = await welcome.boundingBox();
      expect(bounds, viewport.name + ": welcome card is missing").not.toBeNull();
      expect(bounds!.x, viewport.name + ": welcome card clips on the left").toBeGreaterThanOrEqual(0);
      expect(bounds!.y, viewport.name + ": welcome card clips at the top").toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width, viewport.name + ": welcome card clips on the right").toBeLessThanOrEqual(viewport.width + 1);
      expect(bounds!.y + bounds!.height, viewport.name + ": welcome card clips at the bottom").toBeLessThanOrEqual(viewport.height + 1);

      const layout = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
      }));
      expect(layout.documentWidth, viewport.name + ": horizontal page overflow").toBeLessThanOrEqual(layout.viewportWidth + 2);

      const startButton = page.getByRole("button", { name: "Начать настройку" });
      const startBounds = await startButton.boundingBox();
      expect(startBounds, viewport.name + ": primary action is missing").not.toBeNull();
      expect(startBounds!.height, viewport.name + ": primary action is too small for touch").toBeGreaterThanOrEqual(48);
      await page.screenshot({ path: testInfo.outputPath("welcome-" + viewport.name + ".png") });
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Начать настройку" }).click();
    const setupDialog = page.getByRole("dialog");
    await expect(setupDialog.getByRole("heading", { name: "Рабочий контекст" })).toBeVisible();
    await expect(setupDialog.locator("div.sticky").first()).toBeVisible();
    await expect(setupDialog.getByRole("button", { name: "Далее" })).toBeVisible();

    const setupLayout = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    }));
    expect(setupLayout.documentWidth, "phone setup: horizontal page overflow").toBeLessThanOrEqual(setupLayout.viewportWidth + 2);
    await page.screenshot({ path: testInfo.outputPath("setup-phone.png") });
  });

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
