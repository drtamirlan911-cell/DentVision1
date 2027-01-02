import { test, expect, type Page } from "@playwright/test";
import { dismissCookieNotice } from "../helpers/legal-consent";
import { prisma } from "../helpers/db";

const BASE = process.env.PLAYWRIGHT_UI_URL || "http://localhost:3000";
const PASSWORD = "Test1234!";
const OWNER_EMAIL = "onboarding-owner@test.com";

async function loginAsClinicOwner(page: Page) {
  await page.goto(BASE + "/login?role=owner");
  await dismissCookieNotice(page);
  await page.locator('input[autocomplete="email"]').fill(OWNER_EMAIL);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Войти в DentVision" }).click();
  await expect(page).toHaveURL(/\/ai(?:$|[?#])/, { timeout: 20000 });
}

async function waitForProgressSave(page: Page) {
  const response = await page.waitForResponse((candidate) =>
    candidate.url().includes("/api/onboarding/progress")
      && candidate.request().method() === "PATCH",
  );
  const responseBody = await response.text().catch(() => "");
  expect(response.ok(), "onboarding progress PATCH failed: " + response.status() + " " + responseBody).toBe(true);
}

test.describe("Role-aware onboarding persistence and responsive UX", () => {
  test.beforeEach(async () => {
    // This identity exists solely for the first-run onboarding acceptance.
    // Clear progress in the disposable E2E database so retries never inherit
    // the checklist/tour state left behind by a failed prior attempt.
    const user = await prisma.user.findUnique({
      where: { email: OWNER_EMAIL },
      select: { id: true },
    });
    expect(user?.id, "dedicated onboarding E2E owner must exist").toBeTruthy();
    await prisma.onboardingProgress.deleteMany({ where: { userId: user!.id } });
  });

  test("ONBOARDING-001: role welcome, setup and checklist fit supported viewports and survive reload", async ({ page }, testInfo) => {
    await loginAsClinicOwner(page);

    const welcome = page.locator('[role="dialog"][aria-labelledby="dv-onboarding-welcome-title"]');
    await expect(page.getByRole("heading", { name: /управляйте клиникой как единым бизнесом/i }))
      .toBeVisible({ timeout: 20000 });

    const viewports = [
      { name: "phone", width: 390, height: 844 },
      { name: "tablet", width: 768, height: 1024 },
      { name: "desktop", width: 1280, height: 720 },
    ];

    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await expect(welcome).toBeVisible();
      const preview = welcome.getByTestId("onboarding-welcome-preview");
      if (viewport.width < 1024) {
        await expect(preview, viewport.name + ": decorative preview must not consume mobile/tablet viewport height").toBeHidden();
      } else {
        await expect(preview, viewport.name + ": desktop preview should remain visible").toBeVisible();
      }
      await expect(page.getByRole("button", { name: /изучить бизнес-процессы/i })).toBeVisible();
      await expect(page.getByRole("button", { name: "Начать настройку" })).toBeVisible();
      const bounds = await welcome.boundingBox();
      expect(bounds, viewport.name + ": welcome card is missing").not.toBeNull();
      expect(bounds!.x, viewport.name + ": welcome card clips on the left").toBeGreaterThanOrEqual(0);
      expect(bounds!.y, viewport.name + ": welcome card clips at the top").toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width, viewport.name + ": welcome card clips on the right").toBeLessThanOrEqual(viewport.width + 1);
      expect(bounds!.y + bounds!.height, viewport.name + ": welcome card clips at the bottom").toBeLessThanOrEqual(viewport.height + 1);

      const cardWidths = await welcome.evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }));
      expect(cardWidths.scrollWidth, viewport.name + ": onboarding card has horizontal overflow")
        .toBeLessThanOrEqual(cardWidths.clientWidth + 2);

      const startButton = page.getByRole("button", { name: "Начать настройку" });
      const startBounds = await startButton.boundingBox();
      expect(startBounds, viewport.name + ": primary action is missing").not.toBeNull();
      expect(startBounds!.height, viewport.name + ": primary action is too small for touch").toBeGreaterThanOrEqual(48);
      await page.screenshot({ path: testInfo.outputPath("welcome-" + viewport.name + ".png") });
    }

    await page.setViewportSize({ width: 390, height: 844 });
    let saved = waitForProgressSave(page);
    await page.getByRole("button", { name: /изучить бизнес-процессы/i }).click();
    await saved;
    const businessGuide = page.getByRole("dialog", { name: "Бизнес-процессы DentVision" });
    await expect(businessGuide).toHaveAttribute("aria-modal", "true");
    await expect(businessGuide.getByRole("heading", { name: "Бизнес-процессы DentVision" })).toBeVisible();
    await expect(businessGuide.getByRole("heading", { name: "От первого обращения до повторного визита" })).toBeVisible();
    await expect(businessGuide.getByText(/Созданная запись не равна состоявшемуся приёму/)).toBeVisible();
    saved = waitForProgressSave(page);
    await businessGuide.getByRole("button", { name: /отметить как изученное/i }).click();
    await saved;
    await expect(businessGuide.getByRole("heading", { name: "Мощность клиники: прайс, команда и расписание" })).toBeVisible();
    await businessGuide.getByRole("button", { name: "Вернуться в кабинет" }).click();
    await expect(page.getByRole("heading", { name: "Бизнес-процессы DentVision" })).toBeHidden();
    // The onboarding checklist is intentionally compact on first entry.
    await page.getByRole("button", { name: "Развернуть чек-лист" }).click();
    await page.getByRole("button", { name: "Продолжить настройку" }).click();
    let setupDialog = page.locator('[role="dialog"][aria-labelledby="dv-onboarding-setup-title"]');
    await expect(setupDialog).toHaveAttribute("aria-modal", "true");
    await expect(setupDialog.locator("#dv-onboarding-setup-title")).toBeVisible();
    await expect(setupDialog.locator("div.sticky").first()).toBeVisible();
    await expect(setupDialog.getByRole("button", { name: "Далее" })).toBeVisible();

    // The modal owns keyboard focus: Shift+Tab from its first control wraps to
    // the last control, and Escape dismisses it without losing setup progress.
    await page.keyboard.press("Shift+Tab");
    await expect(setupDialog.getByRole("button", { name: "Далее" })).toBeFocused();
    saved = waitForProgressSave(page);
    await page.keyboard.press("Escape");
    await saved;
    await expect(setupDialog).toBeHidden();
    await page.getByRole("button", { name: "Продолжить настройку" }).click();
    setupDialog = page.locator('[role="dialog"][aria-labelledby="dv-onboarding-setup-title"]');
    await expect(setupDialog.locator("#dv-onboarding-setup-title")).toBeVisible();
    // Let the outgoing guide animation finish before capturing the next layer.
    await page.waitForTimeout(280);
    await page.screenshot({ path: testInfo.outputPath("setup-phone.png") });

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
    await page.getByRole("button", { name: "Подтвердить выполнение: Проверьте профиль клиники" }).click();
    await saved;

    await page.reload();
    await expect(page.getByLabel("Персональный чек-лист DentVision")).toBeVisible({ timeout: 20000 });
    // Checklist progress is intentionally compact after reload. Expand it before
    // asserting a task-level state; the collapsed summary is not a lost task.
    await page.getByRole("button", { name: "Развернуть чек-лист" }).click();
    await expect(page.getByRole("button", { name: "Вы подтвердили: Проверьте профиль клиники" }))
      .toBeVisible({ timeout: 20000 });
  });
});
