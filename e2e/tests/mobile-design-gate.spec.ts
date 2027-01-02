import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import { acceptRequiredLegalConsents, dismissCookieNotice } from '../helpers/legal-consent';

const BASE_URL = process.env.PLAYWRIGHT_UI_URL || 'http://localhost:3000';
const VISUAL_EVIDENCE_ROOT = process.env.VISUAL_EVIDENCE_DIR || 'e2e/visual-evidence';
const E2E_USER = 'owner-a@test.com';
const E2E_PASSWORD = 'Test1234!';

const CRITICAL_ROUTES = [
  '/ai',
  '/crm/patients',
  '/crm/schedule',
  '/crm/dental-chart',
  '/crm/treatment-plans',
  '/crm/lab',
  '/crm/inventory',
  '/crm/cashier',
  '/diagnostics',
  '/shop',
  '/school',
];

async function gotoStable(page: Page, url: string, attempts = 3) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      return;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const transientNavigation = /Navigation to .* is interrupted by another navigation|Frame load interrupted|net::ERR_ABORTED/i.test(message);
      if (!transientNavigation || attempt === attempts) throw error;
      await page.waitForTimeout(250 * attempt);
    }
  }
  throw lastError;
}

async function activateSeededClinicWorkspace(page: Page) {
  const trigger = page.getByTestId('workspace-switcher-trigger');
  await expect(trigger, 'workspace switcher must finish hydration before visual evidence').toBeVisible({ timeout: 15000 });
  const activeLabel = await trigger.getAttribute('aria-label') || '';
  if (activeLabel.includes('E2E Clinic A')) return;

  await trigger.click();
  const menu = page.getByTestId('workspace-switcher-menu');
  await expect(menu, 'workspace menu must open before selecting the seeded clinic').toBeVisible({ timeout: 10000 });
  const clinic = menu.locator('button[data-workspace-scope="CLINIC"]').filter({ hasText: 'E2E Clinic A' });
  await expect(clinic, 'the canonical E2E Clinic A workspace must be unique').toHaveCount(1);
  await clinic.click();
  await expect(menu).toBeHidden({ timeout: 15000 });
  await expect(trigger, 'the visual gate must use the seeded Clinic A context').toHaveAttribute('aria-label', /E2E Clinic A/);
}
async function login(page: Page) {
  await gotoStable(page, `${BASE_URL}/login?role=owner`);
  await dismissCookieNotice(page);
  await page.locator('input[type="email"]').fill(E2E_USER);
  await page.locator('input[autocomplete="current-password"]').fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Войти в DentVision' }).click();
  await page.waitForURL(/\/ai(?:$|[?#])/, { timeout: 30000 });
  await acceptRequiredLegalConsents(page);
  await activateSeededClinicWorkspace(page);
}

function routeReadySelector(route: string): string | null {
  const pathname = new URL(route, BASE_URL).pathname;
  if (pathname === '/crm/patients') return '[data-testid="patients-page"]';
  if (pathname === '/crm/schedule') return '[data-testid="schedule-page"]';
  if (pathname === '/crm/treatment-plans') return '[data-testid="treatment-plans-page"]';
  if (pathname === '/shop') return '[data-testid="shop-page"]';
  if (pathname === '/school') return '[data-testid="academy-page"]';
  if (pathname === '/diagnostics') return '[data-testid="diagnostics-dashboard"]';
  return null;
}

function routeAnimationSelector(route: string): string | null {
  const pathname = new URL(route, BASE_URL).pathname;
  if (pathname === '/crm/patients') return '[data-testid="patient-card"]';
  if (pathname === '/shop') return '[data-testid="shop-product-card"]';
  if (pathname === '/school') return '[data-testid="academy-content"]';
  if (pathname === '/crm/schedule') return '[data-testid="schedule-page"]';
  if (pathname === '/crm/treatment-plans') return '[data-testid="treatment-plan-card"]';
  return null;
}

async function waitForVisualReady(page: Page, route: string) {
  await page.waitForFunction(() => {
    const root = document.getElementById('root');
    if (!root) return false;
    const text = (root.innerText || '').trim();
    if (text.length < 20) return false;
    const hasBlockingSpinner = Array.from(root.querySelectorAll('.animate-spin')).some((spinner) => {
      let container = (spinner as HTMLElement).parentElement;
      while (container && container !== root) {
        const rect = container.getBoundingClientRect();
        const isViewportSized = rect.width >= window.innerWidth * 0.85
          && rect.height >= window.innerHeight * 0.75;
        const textLength = (container.innerText || '').trim().length;
        if (isViewportSized && textLength < 50) return true;
        container = container.parentElement;
      }
      return false;
    });
    return !hasBlockingSpinner;
  }, undefined, { timeout: 10000 });

  if (route === '/ai') {
    await expect(page.getByTestId('ai-workspace')).toHaveAttribute('data-briefing-ready', 'true', { timeout: 20000 });
  }
  if (new URL(route, BASE_URL).pathname === '/crm/cashier') {
    await expect(page.getByTestId('finance-pnl-strip')).toHaveAttribute('data-loading', 'false', { timeout: 25000 });
    await expect(page.getByTestId('finance-pnl-strip')).toHaveAttribute('data-error', 'false', { timeout: 5000 });
  }

  const selector = routeReadySelector(route);
  if (selector) {
    await expect(page.locator(selector)).toHaveAttribute('data-loading', 'false', { timeout: 25000 });
    if (new URL(route, BASE_URL).pathname === '/diagnostics') {
      await expect(page.locator(selector)).toHaveAttribute('data-error', 'false', { timeout: 5000 });
      await expect(page.getByRole('heading', { name: 'Диагностика', exact: true })).toBeVisible({ timeout: 5000 });
    }
  }
}

async function waitForVisualStable(page: Page, route: string) {
  if (new URL(route, BASE_URL).pathname === '/login') {
    const loginCard = page.locator('main > section').first();
    await expect(loginCard).toBeVisible({ timeout: 15000 });
    await expect(loginCard).toHaveCSS('opacity', '1', { timeout: 15000 });
    return;
  }
  const rootSelector = routeReadySelector(route);
  const animationSelector = routeAnimationSelector(route);
  if (rootSelector && animationSelector) {
    await page.waitForFunction(({ rootSelector, animationSelector }) => {
      const root = document.querySelector(rootSelector) as HTMLElement | null;
      if (!root || root.getAttribute('data-loading') === 'true') return false;
      const candidates = Array.from(root.querySelectorAll(animationSelector)) as HTMLElement[];
      const targets = candidates.length ? candidates : [root];
      return targets.every((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return true;
        return Number.parseFloat(getComputedStyle(element).opacity || '1') >= 0.99;
      });
    }, { rootSelector, animationSelector }, { timeout: 15000 });
    return;
  }

  await page.waitForFunction(() => {
    const candidates = Array.from(document.querySelectorAll('main, section, [role="main"], [role="dialog"]')) as HTMLElement[];
    if (!candidates.length) return document.body.innerText.trim().length >= 20;
    return candidates.some((el) => {
      const style = getComputedStyle(el);
      const opacity = Number.parseFloat(style.opacity || '1');
      return opacity >= 0.99;
    });
  }, undefined, { timeout: 5000 });
}

async function auditLayout(page: Page, route: string, device: string) {
  await waitForVisualStable(page, route);
  const result = await page.evaluate((route) => {
    const doc = document.documentElement;
    const visible = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const s = getComputedStyle(el as HTMLElement);
      return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && s.visibility !== 'hidden' && s.display !== 'none';
    };

    const sidebar = document.querySelector('[data-testid="ecosystem-sidebar"]') as HTMLElement | null;
    const compactShell = window.innerWidth < 768 || window.innerHeight < 520;
    const mobileDrawerOpen = sidebar?.getAttribute('data-mobile-open') === 'true';
    const mobileDrawerHidden = !compactShell
      || !sidebar
      || mobileDrawerOpen
      || sidebar.getBoundingClientRect().right <= 1;

    const interactive = Array.from(document.querySelectorAll('button, a, input, select, textarea'))
      .filter(visible)
      .map((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return {
          tag: el.tagName.toLowerCase(),
          name: (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 120),
          width: Math.ceil(r.width),
          height: Math.ceil(r.height),
        };
      });
    // Shared DS buttons opt into the 44px touch contract. Assert the rendered
    // hit box, not just the utility class, on touch emulation and mobile Safari.
    const touchTargets = Array.from(document.querySelectorAll('.dv-touch-target'))
      .filter(visible)
      .map((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return {
          name: (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 120),
          width: Math.ceil(r.width),
          height: Math.ceil(r.height),
        };
      });

    const clipped = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,button,a,[role="button"]'))
      .filter(visible)
      .map((el) => {
        const node = el as HTMLElement;
        const parentScroller = node.closest<HTMLElement>('[class*="overflow-x-auto"], [class*="overflow-x-scroll"]');
        return {
          name: (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
          intentionalHorizontalScroll: !!parentScroller,
        };
      })
      .filter((x) => x.name && x.scrollWidth > x.clientWidth + 2 && !x.intentionalHorizontalScroll)
      .slice(0, 20);

    const aiComposerLayout = route === '/ai' && compactShell ? (() => {
      const composer = document.querySelector('.dv-composer-pad') as HTMLElement | null;
      const footer = composer?.parentElement?.parentElement as HTMLElement | null;
      const bottomNavigation = document.querySelector('[data-testid="bottom-navigation"]') as HTMLElement | null;
      const composerRect = footer?.getBoundingClientRect();
      const navigationRect = bottomNavigation?.getBoundingClientRect();
      return {
        hasComposer: Boolean(composerRect),
        hasBottomNavigation: Boolean(navigationRect),
        composerBottom: composerRect ? Math.round(composerRect.bottom) : null,
        navigationTop: navigationRect ? Math.round(navigationRect.top) : null,
        overlaps: Boolean(composerRect && navigationRect && composerRect.bottom > navigationRect.top + 1),
      };
    })() : null;

    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      bodyWidth: document.body.scrollWidth,
      visibleContent: Array.from(document.querySelectorAll('body *')).some(visible),
      hasCoarsePointer: window.matchMedia('(pointer: coarse)').matches,
      mobileDrawerHidden,
      interactive,
      touchTargets,
      clipped,
      aiComposerLayout,
    };
  }, route);

  const safeRouteEvidence = route.replace(/[\\/?#:%*|"<>]/g, '_') || '_home';
  const evidenceBucket = route === '/' || route.startsWith('/login') ? 'welcome' :
    route.startsWith('/ai') ? 'ai' :
    route.startsWith('/crm/lab') ? 'lab' :
    route.startsWith('/crm/') ? 'crm' :
    route.startsWith('/diagnostics/') ? 'diagnostics' :
    route.startsWith('/shop') ? 'shop' :
    route.startsWith('/school') ? 'academy' :
    'responsive';
  const evidenceDir = VISUAL_EVIDENCE_ROOT + '/responsive/' + evidenceBucket;
  await fs.mkdir(evidenceDir, { recursive: true });
  const evidenceBase = evidenceDir + '/' + device + safeRouteEvidence;
  await page.screenshot({
    path: evidenceBase + '.png',
    fullPage: (page.viewportSize()?.width ?? 1280) > 430,
    animations: 'disabled',
  });
  await fs.writeFile(evidenceBase + '.json', JSON.stringify(result, null, 2), 'utf8');
  expect(result.visibleContent, `${device} ${route}: no visible page content`).toBeTruthy();
  expect(result.mobileDrawerHidden, `${device} ${route}: closed mobile sidebar remains visible`).toBeTruthy();
  expect(result.scrollWidth, `${device} ${route}: horizontal overflow ${result.scrollWidth}px > ${result.clientWidth}px`).toBeLessThanOrEqual(result.clientWidth + 2);
  expect(result.bodyWidth, `${device} ${route}: body overflow ${result.bodyWidth}px > ${result.clientWidth}px`).toBeLessThanOrEqual(result.clientWidth + 2);

  const undersized = result.interactive.filter((x) => x.width < 36 || x.height < 36);
  expect(undersized, `${device} ${route}: interactive target(s) below 36px: ${JSON.stringify(undersized)}`).toEqual([]);
  const undersizedTouchTargets = result.hasCoarsePointer
    ? result.touchTargets.filter((x) => x.width < 44 || x.height < 44)
    : [];
  expect(undersizedTouchTargets, `${device} ${route}: shared touch target(s) below 44px: ${JSON.stringify(undersizedTouchTargets)}`).toEqual([]);
  expect(result.clipped, `${device} ${route}: visible text/control clipping: ${JSON.stringify(result.clipped)}`).toEqual([]);
  if (route === '/ai' && result.aiComposerLayout) {
    expect(result.aiComposerLayout.hasComposer, `${device}: AI composer is missing from compact workspace`).toBeTruthy();
    expect(result.aiComposerLayout.hasBottomNavigation, `${device}: fixed bottom navigation is missing`).toBeTruthy();
    expect(
      result.aiComposerLayout.overlaps,
      `${device}: AI composer overlaps bottom navigation: ${JSON.stringify(result.aiComposerLayout)}`,
    ).toBeFalsy();
  }

  // The canonical screenshot was already written above; avoid taking the same
  // full-page PNG twice, which adds needless browser and artifact work.

}

test.describe('DentVision responsive design release gate', () => {
  test.describe.configure({ mode: 'serial' });

  test('public welcome and login are responsive', async ({ page }, testInfo) => {
    const device = testInfo.project.name;
    await gotoStable(page, BASE_URL);
    await expect(page.getByText('DentVision', { exact: true }).first()).toBeVisible({ timeout: 10000 });
    await auditLayout(page, '/', device);
    await page.getByRole('button', { name: 'Я врач' }).click();
    await expect(page).toHaveURL(/\/login\?role=doctor/);
    await auditLayout(page, '/login?role=doctor', device);
  });

  test('collapsed desktop sidebar keeps secondary destinations reachable', async ({ page }, testInfo) => {
    test.skip(!['desktop-1280', 'laptop-1440', 'desktop-1920'].includes(testInfo.project.name), 'Desktop-only sidebar interaction');

    await login(page);
    // The first-run Jarvis greeting intentionally hides the global sidebar.
    // Enter a real clinic workflow first so the shell completes its first-run
    // transition and the test exercises the ordinary collapsed navigation.
    await gotoStable(page, `${BASE_URL}/crm/schedule`);
    await expect(page.getByTestId('schedule-page')).toBeVisible({ timeout: 15000 });

    // A first-login welcome dialog intentionally blocks all underlying shell
    // clicks. Dismiss it through its real accessible close control before
    // validating the ordinary desktop sidebar interaction.
    const welcomeClose = page.getByTestId('onboarding-welcome-close');
    if (await welcomeClose.isVisible().catch(() => false)) {
      await welcomeClose.click();
      await expect(page.locator('[role="dialog"][aria-labelledby="dv-onboarding-welcome-title"]')).toBeHidden();
    }

    const moreTrigger = page.getByTestId('sidebar-more-trigger');
    await expect(moreTrigger).toBeVisible({ timeout: 10000 });

    if ((await moreTrigger.innerText()).trim() !== '···') {
      await page.getByRole('button', { name: 'Свернуть меню' }).click();
      await expect(moreTrigger).toHaveText('···');
    }

    await moreTrigger.click();
    await expect(moreTrigger).toHaveText('Ещё в DentVision');
    const profileLink = page.getByRole('link', { name: 'Профиль' });
    await expect(profileLink).toBeVisible();
    await expect(profileLink).toHaveAttribute('href', '/profile');
  });

  test('critical authenticated screens are responsive', async ({ page }, testInfo) => {
    const device = testInfo.project.name;
    await login(page);

    for (const route of CRITICAL_ROUTES) {
      await gotoStable(page, `${BASE_URL}${route}`);
      await waitForVisualReady(page, route);

      // Keep CRM evidence on the deterministic seeded tenant and prove
      // the patient and appointment are loaded before capturing screenshots.
      if (route === '/crm/patients') {
        await expect(page.getByTestId('patient-card').filter({ hasText: 'Иван Петров' }).first(),
          'Clinic A patient fixture must be visible before capturing the patient cabinet').toBeVisible({ timeout: 15000 });
      }
      if (route === '/crm/schedule') {
        await expect(page.getByText('Иван Петров', { exact: true }).first(),
          'Clinic A appointment fixture must be visible before capturing the schedule').toBeVisible({ timeout: 15000 });
      }

      if (new URL(page.url()).pathname === '/login') {
        await login(page);
        await gotoStable(page, `${BASE_URL}${route}`);
        await waitForVisualReady(page, route);
      }

      expect(new URL(page.url()).pathname, `${device} ${route}: unexpectedly redirected to login`).not.toBe('/login');
      await auditLayout(page, route, device);
    }
  });
});
