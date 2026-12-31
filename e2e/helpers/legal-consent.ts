import { expect, type Page } from "@playwright/test";

/** The cookie notice is an informational UI banner, not a consent manager. */
export async function dismissCookieNotice(page: Page) {
  // CookieNotice reveals itself from a React effect after initial paint.
  // Wait briefly so WebKit cannot click through before the fixed banner mounts.
  await page.waitForTimeout(250);
  const notice = page.getByTestId("cookie-notice");
  if (await notice.isVisible().catch(() => false)) {
    await notice.getByRole("button", { name: "Понятно" }).click();
    await expect(notice).toBeHidden();
  }
}

/**
 * Real registration flows must accept each published required document.
 * Seeded E2E identities already carry synthetic evidence from seed-e2e.ts.
 * If a required document is still DRAFT, this helper fails rather than
 * bypassing the production fail-closed legal gate.
 */
export async function acceptRequiredLegalConsents(page: Page) {
  const heading = page.getByRole("heading", { name: "Юридические документы рабочего пространства" });
  // /ai is the canonical first destination for authenticated sessions. The
  // AI workspace marker is set only after its initial context/briefing is ready.
  // Keep the onboarding markers for other authenticated workspace families.
  const readyWorkspace = page.locator(
    '[data-onboarding="workspace-main"], [data-onboarding="patient-content"], [data-testid="ai-workspace"][data-briefing-ready="true"]',
  );

  await expect.poll(async () => {
    if (await heading.isVisible().catch(() => false)) return "consent-required";
    if (await readyWorkspace.first().isVisible().catch(() => false)) return "workspace-ready";
    return "loading";
  }, {
    timeout: 15000,
    message: "Authentication must resolve to either the legal-consent gate or a ready workspace",
  }).not.toBe("loading");

  if (!(await heading.isVisible().catch(() => false))) return;

  const accept = page.getByRole("button", { name: /Прочитал и принимаю|Принимаю новую версию/ });
  for (let i = 0; i < 8; i += 1) {
    const count = await accept.count();
    if (count === 0) break;
    await expect(accept.first(), "A required legal document must be published before E2E can accept it").toBeVisible();
    await accept.first().click();
  }

  await expect(heading, "All required published legal documents should be explicitly accepted").toBeHidden({ timeout: 15000 });
  await expect(readyWorkspace.first(), "Workspace must render after explicit consent acceptance").toBeVisible({ timeout: 15000 });
}
