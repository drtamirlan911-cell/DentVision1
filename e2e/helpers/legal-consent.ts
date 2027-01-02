import { expect, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Accept only the general platform terms and privacy notice through the real
 * click-wrap API. Patient medical-data and AI-purpose consents are deliberately
 * excluded: those require their own linked-patient/age/consent journeys.
 */
export async function acceptRequiredPlatformConsents(
  request: APIRequestContext,
  baseUrl: string,
  token: string,
) {
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const endpoint = `${baseUrl.replace(/\/$/, "")}/api/compliance/consents`;
  const requiredUrl = `${endpoint}/required`;

  const readCurrent = async () => {
    const response = await request.get(requiredUrl, { headers });
    const body = await response.json().catch(() => null) as any;
    if (!response.ok() || body?.ok === false || !body?.data || !Array.isArray(body.data.items)) {
      throw new Error(`Unable to read required E2E click-wrap documents: HTTP ${response.status()} ${JSON.stringify(body)}`);
    }
    return body.data as {
      allSatisfied: boolean;
      items: Array<{
        type: string;
        mandatory: boolean;
        status: string;
        requiredVersion?: string | null;
        documentStatus?: string | null;
      }>;
    };
  };

  const current = await readCurrent();
  const allowedTypes = new Set(["terms_of_service", "privacy_policy"]);
  for (const item of current.items) {
    if (!item.mandatory || !allowedTypes.has(item.type) || item.status === "accepted") continue;
    if (item.documentStatus !== "PUBLISHED" || !item.requiredVersion) {
      throw new Error(`E2E cannot accept unpublished or unversioned legal text: ${item.type}`);
    }
    const accepted = await request.post(endpoint, {
      headers,
      data: { type: item.type, accepted: true, version: item.requiredVersion },
    });
    const acceptedBody = await accepted.json().catch(() => null) as any;
    if (!accepted.ok() || acceptedBody?.ok === false) {
      throw new Error(`Real click-wrap acceptance failed for ${item.type}: HTTP ${accepted.status()} ${JSON.stringify(acceptedBody)}`);
    }
  }

  const verified = await readCurrent();
  const pendingGeneral = verified.items.filter((item) =>
    item.mandatory && allowedTypes.has(item.type) && item.status !== "accepted",
  );
  if (pendingGeneral.length) {
    throw new Error(`E2E general legal click-wrap remains incomplete: ${pendingGeneral.map((item) => item.type).join(", ")}`);
  }
}

/** Close the first-run welcome panel before a test interacts with the cabinet behind it. */
export async function dismissRoleOnboardingWelcome(page: Page) {
  const welcomeDialog = page.locator('[role="dialog"][aria-labelledby="dv-onboarding-welcome-title"]');
  const welcomeTitle = page.locator("#dv-onboarding-welcome-title");
  const checklist = page.locator('aside[aria-label*="чек-лист" i], aside[aria-label*="checklist" i]');

  // RoleOnboarding loads its server-persisted state after the route shell.
  // Wait for either the welcome surface or the persisted closed/checklist state;
  // checking only immediately after URL navigation races the React query.
  await expect.poll(async () =>
    (await welcomeTitle.isVisible().catch(() => false))
      || (await checklist.first().isVisible().catch(() => false)),
    { timeout: 10000, message: "Role onboarding must hydrate before cabinet interactions" },
  ).toBe(true);

  if (await welcomeTitle.isVisible().catch(() => false)) {
    const closeButton = welcomeDialog.getByTestId("onboarding-welcome-close");
    await expect(closeButton, "Welcome panel must expose its accessible close control").toBeVisible();
    await closeButton.click();
    await expect(welcomeTitle).toBeHidden({ timeout: 5000 });
  }
}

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
  const readyWorkspace = page.locator(
    '[data-onboarding="workspace-main"], [data-onboarding="patient-content"], [data-testid="ai-workspace"][data-briefing-ready="true"]',
  );
  const readyAiHome = page.getByRole("heading", { name: "Ваш рабочий день под контролем" });
  const authenticatedMain = page.locator("main").first();

  await expect.poll(async () => {
    if (await heading.isVisible().catch(() => false)) return "consent-required";
    if (await readyWorkspace.first().isVisible().catch(() => false)) return "workspace-ready";
    if (await readyAiHome.isVisible().catch(() => false)) return "workspace-ready";
    const url = new URL(page.url());
    const authenticatedRoute = !/^\/(?:login|register)(?:$|[/?#])/i.test(currentUrl.pathname);
      && !/^\/(?:login|register)(?:$|[/?#])/i.test(currentUrl.pathname);
      && !/^\/(?:login|register)(?:$|[/?#])/i.test(currentUrl.pathname);
    if (authenticatedRoute && await authenticatedMain.isVisible().catch(() => false)) {
      const text = await authenticatedMain.innerText().catch(() => "");
      if (text.trim().length >= 20) return "workspace-ready";
    }
    return "loading";
  }, {
    timeout: 15000,
    message: "Authentication must resolve to either the legal-consent gate or a hydrated role workspace",
  }).not.toBe("loading");

  if (!(await heading.isVisible().catch(() => false))) return;

  // The gate is rendered over the already-authenticated role route. Record
  // it so a redirect to an arbitrary public page cannot satisfy readiness.
  const legalGatePath = new URL(page.url()).pathname.replace(/\/+$/, "") || "/";

  const accept = page.getByRole("button", { name: /Прочитал и принимаю|Принимаю новую версию/ });
  for (let i = 0; i < 8; i += 1) {
    const count = await accept.count();
    if (count === 0) break;
    await expect(accept.first(), "A required legal document must be published before E2E can accept it").toBeVisible();
    const responsePromise = page.waitForResponse((response) =>
      response.url().includes("/api/compliance/consents")
      && response.request().method() === "POST",
    );
    await accept.first().click();
    const response = await responsePromise;
    expect(response.ok(), "The explicit click-wrap acceptance endpoint must succeed").toBe(true);
    await expect(accept, "The accepted document must leave the pending list before the next click")
      .toHaveCount(count - 1, { timeout: 15000 });
  }

  await expect(heading, "All required published legal documents should be explicitly accepted").toBeHidden({ timeout: 15000 });
  await expect.poll(async () => {
    if (await readyWorkspace.first().isVisible().catch(() => false)) return true;
    if (await readyAiHome.isVisible().catch(() => false)) return true;

    // Academy, employer and standalone partner workspaces do not necessarily
    // expose clinic-specific onboarding anchors. Once the legal gate closes,
    // their authenticated main content is the readiness signal.
    const currentUrl = new URL(page.url());
    const currentPath = currentUrl.pathname.replace(/\/+$/, "") || "/";
    const authenticatedRoute = currentPath === legalGatePath
      && !/^\/(?:login|register)(?:$|[/?#])/i.test(currentUrl.pathname);
    if (!authenticatedRoute || !(await authenticatedMain.isVisible().catch(() => false))) return false;
    const mainText = await authenticatedMain.innerText().catch(() => "");
    return mainText.trim().length >= 20;
  }, {
    timeout: 15000,
    message: "An authenticated role workspace must render after explicit consent acceptance",
  }).toBe(true);
}
