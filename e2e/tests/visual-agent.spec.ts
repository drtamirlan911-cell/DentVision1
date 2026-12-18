import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isExpectedOptionalReadNavigationCancellation } from '../helpers/expected-navigation-cancellation';

const BASE_URL = process.env.PLAYWRIGHT_UI_URL || 'http://127.0.0.1:3000';
const API_BASE_URL = process.env.VITE_API_URL || 'http://127.0.0.1:3001';
const PASSWORD = 'Test1234!';
const EVIDENCE_ROOT = path.resolve(process.env.VISUAL_EVIDENCE_DIR || 'e2e/visual-evidence', 'visual-agent');

type AgentRole = {
  id: string;
  email: string;
  entry: RegExp;
  journeys: string[];
  scopedWorkspace?: { scopeType: string; organizationType?: string; label: string };
  workspaceEntry?: RegExp;
};

const ROLES: readonly AgentRole[] = [
  { id: 'owner', email: 'owner-a@test.com', entry: /\/ai(?:$|[?#])/, journeys: ['/ai','/diagnostics','/shop'] },
  { id: 'admin', email: 'admin-a@test.com', entry: /\/ai|\/crm/, journeys: ['/crm/patients','/crm/cashier','/diagnostics'] },
  { id: 'cashier', email: 'cashier-a@test.com', entry: /\/ai|\/crm/, journeys: ['/crm/cashier','/shop'] },
  { id: 'accountant', email: 'accountant-a@test.com', entry: /\/ai|\/crm/, journeys: ['/crm/finance','/crm/finance?tab=transactions','/crm/finance?tab=reports','/bi','/audit'] },
  { id: 'receptionist', email: 'receptionist-a@test.com', entry: /\/ai|\/crm/, journeys: ['/crm/schedule','/crm/patients','/crm/reminders','/crm/pricelist','/shop'] },
  { id: 'doctor', email: 'doctor-a@test.com', entry: /\/ai|\/crm/, journeys: ['/ai','/crm/dental-chart','/diagnostics/referrals'] },
  { id: 'assistant', email: 'assistant-a@test.com', entry: /\/ai|\/crm/, journeys: ['/crm/schedule','/crm/visits','/diagnostics/referrals'] },
  { id: 'manager', email: 'manager-a@test.com', entry: /\/ai|\/crm/, journeys: ['/ai','/crm/staff','/analytics'] },
  { id: 'regular', email: 'regular@test.com', entry: /\/school(?:$|[?#])/, journeys: ['/school','/profile','/career','/career/applications','/career/invitations','/career/interviews','/career/offers','/career/resumes'] },
  { id: 'lecturer', email: 'lecturer@test.com', entry: /\/school|\/profile/, scopedWorkspace: { scopeType: 'LECTURER', organizationType: 'ACADEMY', label: 'Лектор' }, journeys: ['/school/workspace','/school/workspace?tab=courses','/school/workspace?tab=profile'] },
  { id: 'academy-owner', email: 'academy-owner@test.com', entry: /\/school|\/profile/, scopedWorkspace: { scopeType: 'ACADEMY', label: 'Владелец академии' }, journeys: ['/academy/workspace','/academy/workspace?tab=courses','/academy/workspace?tab=students','/academy/workspace?section=content','/academy/workspace?section=team'] },
  { id: 'supplier-owner', email: 'supplier-owner@test.com', entry: /\/school|\/profile/, scopedWorkspace: { scopeType: 'SUPPLIER', organizationType: 'SUPPLIER_COMPANY', label: 'Владелец' }, journeys: ['/supplier','/supplier?tab=delivery','/supplier?tab=team','/supplier?tab=finance'] },
  { id: 'supplier-manager', email: 'supplier-manager@test.com', entry: /\/school|\/profile/, scopedWorkspace: { scopeType: 'SUPPLIER', organizationType: 'SUPPLIER_COMPANY', label: 'Управляющий' }, journeys: ['/supplier','/supplier?tab=delivery','/supplier?tab=sales','/supplier?tab=finance'] },
  { id: 'supplier-seller', email: 'supplier-seller@test.com', entry: /\/school|\/profile/, scopedWorkspace: { scopeType: 'SUPPLIER', organizationType: 'SUPPLIER_COMPANY', label: 'Продавец' }, journeys: ['/supplier','/supplier?tab=sales','/supplier?tab=stock','/supplier?tab=returns'] },
  { id: 'employer-owner', email: 'employer-owner@test.com', entry: /\/school|\/profile/, scopedWorkspace: { scopeType: 'EMPLOYER', label: 'Владелец работодателя' }, journeys: ['/employer','/jobs','/profile'] },
  { id: 'employer-recruiter', email: 'employer-recruiter@test.com', entry: /\/school|\/profile/, scopedWorkspace: { scopeType: 'EMPLOYER', label: 'Рекрутер' }, journeys: ['/employer','/jobs','/profile'] },
  { id: 'employer-viewer', email: 'employer-viewer@test.com', entry: /\/school|\/profile/, scopedWorkspace: { scopeType: 'EMPLOYER', label: 'Наблюдатель работодателя' }, journeys: ['/employer','/jobs','/profile'] },
  { id: 'patient', email: 'patient@dentvision.kz', entry: /\/patient-portal/, journeys: ['/patient-portal','/shop'] },
  { id: 'diagnostic-owner', email: 'diagnostic-owner@test.com', entry: /\/diagnostics\/center/, workspaceEntry: /\/diagnostics\//, scopedWorkspace: { scopeType: 'DIAGNOSTIC_CENTER', label: 'Владелец диагностического центра' }, journeys: ['/diagnostics/center?tab=worklist','/diagnostics/results','/diagnostics/settings'] },
  { id: 'diagnostic-operator', email: 'diagnostic-operator@test.com', entry: /\/diagnostics\/center/, workspaceEntry: /\/diagnostics\//, scopedWorkspace: { scopeType: 'DIAGNOSTIC_CENTER', label: 'Оператор диагностического центра' }, journeys: ['/diagnostics/center?tab=worklist','/diagnostics/results'] },
  { id: 'medical-lab-owner', email: 'medical-lab-owner@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Владелец медицинской лаборатории' }, journeys: ['/diagnostics/lab?workspace=medical-lab','/diagnostics/workspace?tab=team','/diagnostics/results','/diagnostics/settings'] },
  { id: 'medical-lab-tech', email: 'medical-lab-tech@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Лаборант' }, journeys: ['/diagnostics/lab?workspace=medical-lab','/diagnostics/results'] },
  { id: 'dental-lab-owner', email: 'dental-lab-owner@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Владелец зуботехнической лаборатории' }, journeys: ['/diagnostics/lab?workspace=dental-lab','/diagnostics/results','/diagnostics/settings'] },
  { id: 'dental-technician', email: 'dental-technician@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Зубной техник' }, journeys: ['/diagnostics/lab?workspace=dental-lab&tab=priority','/diagnostics/results'] },

  { id: 'diagnostic-admin', email: 'diagnostic-admin@test.com', entry: /\/diagnostics\/center/, workspaceEntry: /\/diagnostics\//, scopedWorkspace: { scopeType: 'DIAGNOSTIC_CENTER', label: 'Администратор диагностического центра' }, journeys: ['/diagnostics/center?tab=worklist'] },
  { id: 'diagnostic-manager', email: 'diagnostic-manager@test.com', entry: /\/diagnostics\/center/, workspaceEntry: /\/diagnostics\//, scopedWorkspace: { scopeType: 'DIAGNOSTIC_CENTER', label: 'Управляющий диагностического центра' }, journeys: ['/diagnostics/center?tab=worklist'] },
  { id: 'radiologist', email: 'radiologist@test.com', entry: /\/diagnostics\/center/, workspaceEntry: /\/diagnostics\//, scopedWorkspace: { scopeType: 'DIAGNOSTIC_CENTER', label: 'Рентгенолог' }, journeys: ['/diagnostics/center?tab=worklist'] },
  { id: 'radiology-technician', email: 'radiology-technician@test.com', entry: /\/diagnostics\/center/, workspaceEntry: /\/diagnostics\//, scopedWorkspace: { scopeType: 'DIAGNOSTIC_CENTER', label: 'Рентген-лаборант' }, journeys: ['/diagnostics/center?tab=worklist'] },
  { id: 'diagnostic-reception', email: 'diagnostic-reception@test.com', entry: /\/diagnostics\/center/, workspaceEntry: /\/diagnostics\//, scopedWorkspace: { scopeType: 'DIAGNOSTIC_CENTER', label: 'Регистратура диагностического центра' }, journeys: ['/diagnostics/center?tab=worklist'] },
  { id: 'diagnostic-finance', email: 'diagnostic-finance@test.com', entry: /\/diagnostics\/center/, workspaceEntry: /\/diagnostics\//, scopedWorkspace: { scopeType: 'DIAGNOSTIC_CENTER', label: 'Финансы диагностического центра' }, journeys: ['/diagnostics/center?tab=finance'] },
  { id: 'diagnostic-quality', email: 'diagnostic-quality@test.com', entry: /\/diagnostics\//, workspaceEntry: /\/diagnostics\//, scopedWorkspace: { scopeType: 'DIAGNOSTIC_CENTER', label: 'Контроль качества диагностики' }, journeys: ['/diagnostics/results'] },

  { id: 'medical-lab-admin', email: 'medical-lab-admin@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Администратор медицинской лаборатории' }, journeys: ['/diagnostics/lab?workspace=medical-lab'] },
  { id: 'medical-lab-manager', email: 'medical-lab-manager@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Управляющий медицинской лаборатории' }, journeys: ['/diagnostics/lab?workspace=medical-lab'] },
  { id: 'medical-lab-reception', email: 'medical-lab-reception@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Регистратура медицинской лаборатории' }, journeys: ['/diagnostics/lab?workspace=medical-lab'] },
  { id: 'medical-lab-validator', email: 'medical-lab-validator@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Валидатор результатов' }, journeys: ['/diagnostics/lab?workspace=medical-lab'] },
  { id: 'medical-lab-doctor', email: 'medical-lab-doctor@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Врач лаборатории' }, journeys: ['/diagnostics/lab?workspace=medical-lab'] },
  { id: 'medical-lab-finance', email: 'medical-lab-finance@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Финансы медицинской лаборатории' }, journeys: ['/diagnostics/lab?workspace=medical-lab&tab=finance'] },
  { id: 'medical-lab-quality', email: 'medical-lab-quality@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Контроль качества лаборатории' }, journeys: ['/diagnostics/lab?workspace=medical-lab'] },

  { id: 'dental-lab-admin', email: 'dental-lab-admin@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Администратор зуботехнической лаборатории' }, journeys: ['/diagnostics/lab?workspace=dental-lab'] },
  { id: 'dental-lab-manager', email: 'dental-lab-manager@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Управляющий зуботехнической лаборатории' }, journeys: ['/diagnostics/lab?workspace=dental-lab'] },
  { id: 'lab-coordinator', email: 'lab-coordinator@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Координатор лаборатории' }, journeys: ['/diagnostics/lab?workspace=dental-lab&tab=priority'] },
  { id: 'cad-designer', email: 'cad-designer@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'CAD-дизайнер' }, journeys: ['/diagnostics/lab?workspace=dental-lab&tab=priority'] },
  { id: 'ceramist', email: 'ceramist@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Керамист' }, journeys: ['/diagnostics/lab?workspace=dental-lab&tab=priority'] },
  { id: 'orthodontic-technician', email: 'orthodontic-technician@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Ортодонтический техник' }, journeys: ['/diagnostics/lab?workspace=dental-lab&tab=priority'] },
  { id: 'qc-specialist', email: 'qc-specialist@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Контроль качества лаборатории' }, journeys: ['/diagnostics/lab?workspace=dental-lab&tab=quality'] },
  { id: 'lab-finance', email: 'lab-finance@test.com', entry: /\/diagnostics\/lab/, workspaceEntry: /\/diagnostics\/lab/, scopedWorkspace: { scopeType: 'LABORATORY', label: 'Финансы лаборатории' }, journeys: ['/diagnostics/lab?workspace=dental-lab&tab=finance'] },
  { id: 'superadmin', email: 'superadmin@test.com', entry: /\/admin|\/ai/, journeys: ['/admin','/security','/admin?tab=ai-governance'] },
  { id: 'support', email: 'support@test.com', entry: /\/help(?:$|[?#])/, journeys: ['/help','/profile','/settings'] },
  { id: 'clinic-lab-tech', email: 'lab-a@test.com', entry: /\/ai|\/crm|\/diagnostics/, journeys: ['/diagnostics','/diagnostics/labs','/crm/lab'] },
];

const VIEWPORTS = [
  { id: 'desktop-1440', width: 1440, height: 900 },
  { id: 'tablet-820', width: 820, height: 1180 },
  { id: 'mobile-390', width: 390, height: 844 },
] as const;

function safeName(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
}

async function ensureDir(dir: string) {
  await fs.mkdir(dir, { recursive: true });
}

async function waitForRenderedPage(page: Page, label: string) {
  try {
    await page.waitForFunction(() => {
      // A populated shell is not evidence that the requested workspace rendered.
      // Require the actual route content and reject visible loading placeholders.
      const content = document.querySelector('main,[role="main"]');
      if (!(content instanceof HTMLElement)) return false;

      const text = content.innerText.trim();
      if (text.length < 20) return false;

      const isVisible = (element: Element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return rect.width >= 24
          && rect.height >= 16
          && style.display !== 'none'
          && style.visibility !== 'hidden'
          && Number.parseFloat(style.opacity || '1') > 0;
      };

      const visibleSkeletons = Array.from(
        content.querySelectorAll('.animate-pulse,[data-loading="true"]'),
      ).filter(isVisible);
      if (visibleSkeletons.length > 0) return false;

      const blockingSpinner = Array.from(content.querySelectorAll('.animate-spin'))
        .some((spinner) => isVisible(spinner) && text.length < 80);
      return !blockingSpinner;
    }, undefined, { timeout: 15000 });
  } catch (error) {
    throw new Error(label + ': route content is blank or still loading (skeleton/spinner): ' + String(error));
  }
}

async function writeEvidence(page: Page, role: AgentRole, viewportId: string, checkpoint: string) {
  const dir = path.join(EVIDENCE_ROOT, role.id, viewportId);
  await ensureDir(dir);
  const stem = safeName(checkpoint);
  // Preserve a full-page baseline and an after-action screenshot. Scroll/restore
  // checkpoints keep compact text + geometry evidence; duplicating full-page PNG
  // and HTML at every checkpoint made CI artifacts exceed 1.7 GB.
  const detailedCheckpoint = checkpoint === '00_entry' || checkpoint.startsWith('01_') || checkpoint.includes('_after_action') || checkpoint.endsWith('_read_only') || checkpoint.endsWith('_read_only_scrolled');
  if (detailedCheckpoint) {
    // The route text can be ready while a Framer Motion page-entry animation is
    // still fading in. Wait for first-level route containers inside <main> to
    // reach their final opacity before capturing; otherwise valid screens look
    // artificially dim in the evidence even though no modal/backdrop is open.
    await page.waitForFunction(() => {
      const main = document.querySelector('main,[role="main"]');
      if (!main) return false;
      const routeRoots = Array.from(main.querySelectorAll<HTMLElement>(
        ':scope > [style*="opacity"], :scope > div > [style*="opacity"]',
      ));
      return routeRoots.every((element) => Number.parseFloat(getComputedStyle(element).opacity || '1') >= 0.99);
    }, undefined, { timeout: 5000 });

    // Full-page captures at 390px repeatedly exhausted the mobile Chromium
    // renderer in the role matrix. The mobile route still gets a viewport
    // screenshot; document geometry and scroll checkpoints preserve its evidence.
    const fullPageCapture = checkpoint.startsWith('01_') && viewportId !== 'mobile-390';
    await page.screenshot({
      path: path.join(dir, stem + '.png'),
      fullPage: fullPageCapture,
      animations: 'disabled',
    });
  }
  // Detailed checkpoints keep bounded text and a screenshot; geometry/accessibility
  // metrics remain available at every checkpoint. HTML DOM dumps are failure-only via trace.
  if (detailedCheckpoint) {
    const snapshot = (await page.locator('body').innerText().catch(() => '')).slice(0, 8000);
    await fs.writeFile(path.join(dir, stem + '.txt'), snapshot, 'utf8');
  }

  const geometry = await page.evaluate(() => {
    const visible = (el: Element) => {
      const h = el as HTMLElement;
      const r = h.getBoundingClientRect();
      const s = getComputedStyle(h);
      return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
    };
    const label = (el: Element) => {
      const h = el as HTMLElement;
      return (h.getAttribute('aria-label') || h.getAttribute('title') || h.getAttribute('placeholder') || h.textContent || '')
        .replace(/\\s+/g, ' ').trim().slice(0, 160);
    };
    const controlNodes = Array.from(document.querySelectorAll('button,a,input,select,textarea,[role="button"],[role="tab"],[role="menuitem"]'));
    const controlSampleLimit = window.innerWidth <= 430 ? 180 : 400;
    const controls = controlNodes.slice(0, controlSampleLimit)
      .filter(visible).map(el => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return { label: label(el), x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
      });
    // Document scroll width does not catch positioned header controls clipped by
    // the viewport (for example, the mobile DentCash chip). Audit the shell
    // controls directly so an off-screen button cannot pass the visual gate.
    const headerControlsOutsideViewport = Array.from(
      document.querySelectorAll('header button, header a, header [role="button"]'),
    ).filter(visible).map(el => {
      const r = (el as HTMLElement).getBoundingClientRect();
      return { label: label(el), x: Math.round(r.x), right: Math.round(r.right), width: Math.round(r.width) };
    }).filter(control => control.x < -1 || control.right > innerWidth + 1);
    return {
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      document: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      headings: Array.from(document.querySelectorAll('h1,h2,h3')).filter(visible).map(label).filter(Boolean),
      controlCount: controlNodes.length,
      controlsSampled: Math.min(controlNodes.length, controlSampleLimit),
      controlsTruncated: controlNodes.length > controlSampleLimit,
      controls,
      headerControlsOutsideViewport,
      overflow: document.documentElement.scrollWidth > innerWidth + 2,
    };
  });
  await fs.writeFile(path.join(dir, stem + '.json'), JSON.stringify(geometry, null, 2), 'utf8');
  expect(
    geometry.headerControlsOutsideViewport,
    role.id + ' ' + viewportId + ' ' + checkpoint + ': header controls outside viewport',
  ).toEqual([]);
}

async function login(page: Page, role: AgentRole) {
  await page.goto(BASE_URL + '/login', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.locator('input[type="email"]').fill(role.email);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Войти в DentVision' }).click();

  if (role.scopedWorkspace) {
    // Partner-only fixtures begin in a base identity. The real work context is
    // selected next via the persistent organization switcher; do not mistake
    // the neutral entry route for the final role cabinet.
    await expect.poll(() => new URL(page.url()).pathname, {
      timeout: 30000,
      message: role.id + ': authentication did not leave the login page',
    }).not.toBe('/login');
  } else {
    // Non-partner roles enter their role-specific workspace directly.
    await expect.poll(() => role.entry.test(page.url()), {
      timeout: 30000,
      message: role.id + ': login did not reach the expected workspace',
    }).toBeTruthy().catch(() => undefined);
    if (!role.entry.test(page.url())) {
      const authProbe = await page.evaluate(async (apiBase: string) => {
        try {
          const response = await fetch(`${apiBase}/api/auth/me`, { credentials: 'include' });
          const body = await response.json().catch(() => ({}));
          return { status: response.status, effectiveRole: body?.data?.effectiveRole || body?.effectiveRole || null, organizationType: body?.data?.user?.organizationType || body?.user?.organizationType || null, organizationId: body?.data?.user?.organizationId || body?.user?.organizationId || null };
        } catch (error) {
          return { error: String(error) };
        }
      }, API_BASE_URL);
      throw new Error(`${role.id}: unexpected post-login entry; actual=${page.url()}; auth=${JSON.stringify(authProbe)}`);
    }
  }
  await waitForRenderedPage(page, role.id + ': authenticated entry');
}

async function activateScopedWorkspace(page: Page, role: AgentRole) {
  if (!role.scopedWorkspace) return;
  const trigger = page.getByTestId('workspace-switcher-trigger');
  await expect(trigger, role.id + ': workspace selector missing').toBeVisible({ timeout: 15000 });
  await trigger.click();
  const menu = page.getByTestId('workspace-switcher-menu');
  await expect(menu, role.id + ': workspace menu did not open').toBeVisible({ timeout: 10000 });
  const option = menu.locator(`button[data-workspace-scope="${role.scopedWorkspace.scopeType}"]`).filter({ hasText: role.scopedWorkspace.label });
  await expect(option, role.id + ': expected scoped role is missing from workspace selector').toHaveCount(1);
  await option.click();
  await expect(menu).toBeHidden({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => {
    try {
      const stored = sessionStorage.getItem('dv_tokens');
      const access = stored ? JSON.parse(stored)?.access : null;
      const payload = access?.split('.')[1];
      if (!payload) return { organizationType: null };
      const normalized = payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '=');
      return { organizationType: JSON.parse(atob(normalized)).organizationType || null };
    } catch {
      return { organizationType: null };
    }
  }), {
    timeout: 15000,
    message: role.id + ': workspace switch did not persist a scoped token',
  }).toMatchObject({ organizationType: role.scopedWorkspace.organizationType || role.scopedWorkspace.scopeType });
  await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
    timeout: 15000,
    message: role.id + ': scoped workspace did not render',
  }).toContain(role.scopedWorkspace.label);
  if (role.workspaceEntry) {
    await expect.poll(() => role.workspaceEntry!.test(page.url()), {
      timeout: 15000,
      message: role.id + ': context switch did not enter its role-appropriate workspace route',
    }).toBeTruthy();
  }
  await waitForRenderedPage(page, role.id + ': scoped workspace');
}

async function inspect(page: Page, role: AgentRole, route: string, viewportId: string) {
  await page.waitForFunction(() => document.body.innerText.trim().length >= 20, undefined, { timeout: 5000 });
  const problems = await page.evaluate(() => {
    const interactive = Array.from(document.querySelectorAll('button,a,[role="button"],[role="tab"],[role="menuitem"]'));
    const visible = (el: Element) => {
      const h = el as HTMLElement;
      const r = h.getBoundingClientRect();
      const s = getComputedStyle(h);
      return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden' && Number.parseFloat(s.opacity || '1') > 0;
    };
    const describe = (el: Element) => {
      const h = el as HTMLElement;
      const r = h.getBoundingClientRect();
      return {
        tag: h.tagName.toLowerCase(),
        role: h.getAttribute('role'),
        ariaLabel: h.getAttribute('aria-label'),
        title: h.getAttribute('title'),
        text: (h.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120),
        href: h.getAttribute('href'),
        width: Math.round(r.width),
        height: Math.round(r.height),
        outerHTML: h.outerHTML.slice(0, 500),
      };
    };
    const visibleInteractive = interactive.filter(visible);
    const unnamedDetails = visibleInteractive
      .filter(el => !(el.getAttribute('aria-label') || el.getAttribute('title') || (el as HTMLElement).innerText || '').trim())
      .map(describe);
    const smallDetails = visibleInteractive
      .filter(el => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return r.width < 36 || r.height < 36;
      })
      .map(describe);
    return {
      title: document.title,
      text: document.body.innerText,
      overflow: document.documentElement.scrollWidth > innerWidth + 2,
      empty: document.body.innerText.trim().length < 20,
      unnamed: unnamedDetails.length,
      unnamedDetails,
      smallControls: smallDetails.length,
      smallDetails,
    };
  });
  expect(problems.empty, role.id + ' ' + route + ': visually empty screen').toBeFalsy();
  expect(problems.overflow, role.id + ' ' + route + ': horizontal overflow').toBeFalsy();
  expect(problems.unnamed, role.id + ' ' + route + ': unnamed interactive controls\n' + JSON.stringify(problems.unnamedDetails, null, 2)).toBe(0);
  expect(problems.smallControls, role.id + ' ' + route + ': undersized interactive controls\n' + JSON.stringify(problems.smallDetails, null, 2)).toBe(0);
  expect(/Application error|ChunkLoadError|Failed to fetch dynamically imported module|Something went wrong/i.test(problems.text), role.id + ' ' + route + ': application error').toBeFalsy();
  await writeEvidence(page, role, viewportId, '01_' + route);
}

async function assertSupplierCompactNavigationIsNotDuplicated(page: Page, role: AgentRole, viewportId: string, route: string) {
  if (viewportId === 'desktop-1440' || !role.id.startsWith('supplier-')) return;
  const content = page.locator('main,[role="main"]').first();
  const duplicateRouteTabs = content.getByRole('button', {
    name: /^(Обзор|Продажи|Остатки|Возвраты|Реклама|Спрос|Финансы и выплаты|Каталог|Команда|Профиль)$/,
  });
  await expect(
    duplicateRouteTabs,
    role.id + ' ' + route + ': mobile page repeats routes already present in the navigation drawer',
  ).toHaveCount(0);
}

async function exerciseHands(page: Page, role: AgentRole, route: string, viewportId: string) {
  // Lecturer workflows create course and cohort records; keep this visual pass
  // read-only. Role-design E2E verifies the navigation and scoped entry contract.
  const isScopedDiagnosticOrLab = role.scopedWorkspace?.scopeType === 'DIAGNOSTIC_CENTER'
    || role.scopedWorkspace?.scopeType === 'LABORATORY';
  if (role.id === 'regular' || role.id === 'lecturer' || role.id === 'academy-owner'
    || role.id.startsWith('supplier-') || role.id.startsWith('employer-') || isScopedDiagnosticOrLab) {
    await writeEvidence(page, role, viewportId, '02_' + route + '_read_only');
    await page.mouse.wheel(0, Math.min(900, Math.max(350, await page.evaluate(() => document.documentElement.scrollHeight / 2))));
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    await writeEvidence(page, role, viewportId, '04_' + route + '_read_only_scrolled');
    return;
  }
  const before = page.url();
  const beforeUrl = new URL(before);
  const candidates = page.locator('button:visible, a:visible, [role="button"]:visible').filter({ hasText: /.+/ });
  // Avoid triggering the global workspace prompt while inspecting a patient's
  // public market. Open a read-only city filter instead of an arbitrary sidebar link.
  const safeRoleAction = role.id === 'patient' && route === '/shop'
    ? page.getByRole('button', { name: /Выбрать город/i })
    : null;
  const count = safeRoleAction ? await safeRoleAction.count() : await candidates.count();
  if (count > 0) {
    const first = safeRoleAction ? safeRoleAction.first() : candidates.nth(0);
    const label = ((await first.innerText().catch(() => '')) || '').trim();
    if (label && !/^(Выйти|Logout|Удалить|Delete)$/i.test(label)) {
      // Mobile interaction evidence uses a direct tap; hover is not a meaningful
      // input mode on touch devices and was adding a redundant page evaluation.
      if (viewportId !== 'mobile-390') {
        await first.hover().catch(() => {});
        await writeEvidence(page, role, viewportId, '02_' + route + '_hover');
      }
      if (await first.isVisible().catch(() => false)) await first.click({ timeout: 3000 }).catch(() => {});
      expect(new URL(page.url()).origin, role.id + ' ' + route + ': action produced an unexpected external navigation')
        .toBe(new URL(BASE_URL).origin);
      await waitForRenderedPage(page, role.id + ' ' + route + ' after action');
      await writeEvidence(page, role, viewportId, '03_' + route + '_after_action');
      // Go back only if the action really changed the URL. A modal/tab interaction
      // must not accidentally navigate the browser away from the screen being audited.
      if (page.url() !== before) {
        await page.goBack({ waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => {});
        await expect.poll(() => new URL(page.url()).pathname, {
          timeout: 10000,
          message: role.id + ' ' + route + ': browser back did not restore the previous path',
        }).toBe(beforeUrl.pathname);
        await waitForRenderedPage(page, role.id + ' ' + route + ' after history restore');
      }
    }
  }
  await page.mouse.wheel(0, Math.min(900, Math.max(350, await page.evaluate(() => document.documentElement.scrollHeight / 2))));
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  await writeEvidence(page, role, viewportId, '04_' + route + '_scrolled');
  // On mobile, the action above has already been exercised and the route is
  // restored only when its URL actually changed. Do not reload the same route
  // a second time merely to produce duplicate evidence.
  if (viewportId === 'mobile-390') return;
  await page.goto(BASE_URL + route, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitForRenderedPage(page, role.id + ' ' + route + ' after route restore');
  await writeEvidence(page, role, viewportId, '05_' + route + '_restored');
  expect(new URL(page.url()).pathname, role.id + ' ' + route + ': route was not restored')
    .toBe(new URL(route, BASE_URL).pathname);
}

for (const viewport of VIEWPORTS) {
  test.describe('visual-agent ' + viewport.id, () => {
    test.use({
      viewport: { width: viewport.width, height: viewport.height },
      // Trace is configured at the project level; per-describe trace forces a new worker.
    });

    for (const role of ROLES) {
      test(role.id + ' visual hands/eyes', async ({ page }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const failedRequests: string[] = [];
        const navigationCancellations: string[] = [];
        const httpErrors: string[] = [];
        page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
        page.on('pageerror', error => pageErrors.push(error.message));
        page.on('requestfailed', request => {
          const errorText = request.failure()?.errorText || 'failed';
          const label = request.method() + ' ' + request.url() + ' :: ' + errorText;
          if (isExpectedOptionalReadNavigationCancellation(request.method(), request.url(), errorText, API_BASE_URL)) {
            navigationCancellations.push(label);
          } else {
            failedRequests.push(label);
          }
        });
        page.on('response', response => {
          if (response.status() === 429) consoleErrors.push(`HTTP 429 ${response.url()}`);
          if (response.status() >= 400) httpErrors.push(`${response.status()} ${response.request().method()} ${response.url()}`);
        });

        await login(page, role);
        await activateScopedWorkspace(page, role);
        // Capture the initial cabinet only after the route content and shell
        // have settled; otherwise the entry frame may record a transient layout
        // shift while the sidebar and workspace are still mounting.
        await waitForRenderedPage(page, role.id + ': authenticated entry');
        await writeEvidence(page, role, viewport.id, '00_entry');

        for (const route of role.journeys) {
          await page.goto(BASE_URL + route, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await waitForRenderedPage(page, role.id + ' ' + route);
          await assertSupplierCompactNavigationIsNotDuplicated(page, role, viewport.id, route);
          await inspect(page, role, route, viewport.id);
          await exerciseHands(page, role, route, viewport.id);
        }

        await fs.writeFile(
          path.join(EVIDENCE_ROOT, role.id, viewport.id, 'runtime.json'),
          JSON.stringify({ role: role.id, viewport, consoleErrors, pageErrors, failedRequests, navigationCancellations, httpErrors }, null, 2),
          'utf8',
        );
        expect(consoleErrors, role.id + ' ' + viewport.id + ': console errors\n' + consoleErrors.join('\n')).toEqual([]);
        expect(pageErrors, role.id + ' ' + viewport.id + ': page errors\n' + pageErrors.join('\n')).toEqual([]);
        expect(failedRequests, role.id + ' ' + viewport.id + ': failed requests\n' + failedRequests.join('\n')).toEqual([]);
        expect(httpErrors, role.id + ' ' + viewport.id + ': HTTP errors\n' + httpErrors.join('\n')).toEqual([]);
      });
    }
  });
}
