import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isExpectedOptionalReadNavigationCancellation, isNonBlockingOptionalAiRead } from '../helpers/expected-navigation-cancellation';
import { acceptRequiredLegalConsents, dismissCookieNotice } from '../helpers/legal-consent';
import { prisma } from '../helpers/db';

const BASE_URL = process.env.PLAYWRIGHT_UI_URL || 'http://127.0.0.1:3000';
const API_BASE_URL = process.env.VITE_API_URL || 'http://127.0.0.1:3001';
const VISUAL_EVIDENCE_ROOT = process.env.VISUAL_EVIDENCE_DIR || 'e2e/visual-evidence';
const PASSWORD = 'Test1234!';

type PendingRequest = {
  epoch: number
  label: string
  resourceType: string
  startedAt: number
  responseStatus?: number
  responseContentType?: string
  responseAt?: number
  initiatorFrameUrl?: string
  referer?: string
}
type RequestLedger = {
  epoch: number
  sequence: number
  pending: Map<number, PendingRequest>
  requestIds: WeakMap<object, number>
  requestEpochs: WeakMap<object, number>
  byIdentity: Map<string, number[]>
  documentUrl: string | null
  lastActivityAt: number
  navigationPending: boolean
}

// Keep request drains scoped to the active main document. Late lifecycle events
// from a previous page must not be attributed to the route loaded after goto().
const pendingCriticalRequestsByPage = new WeakMap<Page, RequestLedger>();

// A full document navigation can reuse the same URL (for example, switching
// into a partner workspace and reopening its deep link). Requests emitted by
// the page being replaced may arrive after the new document request event and
// otherwise look as though they belong to the new document. Establish an
// explicit boundary before page.goto() and ignore requests until the new main
// frame has committed. The route UI and its post-commit requests are still
// audited normally.
async function navigateWithDocumentBoundary(
  page: Page,
  url: string,
  options?: Parameters<Page['goto']>[1],
) {
  const ledger = pendingCriticalRequestsByPage.get(page);
  if (ledger) {
    ledger.epoch += 1;
    ledger.documentUrl = new URL(url, BASE_URL).href;
    ledger.lastActivityAt = Date.now();
    ledger.pending.clear();
    ledger.byIdentity.clear();
    ledger.navigationPending = true;
  }

  try {
    return await page.goto(url, options);
  } finally {
    if (ledger) ledger.navigationPending = false;
  }
}

const PUBLIC_ROUTES = ['/', '/login', '/register', '/forgot-password', '/booking', '/demo', '/pricing', '/terms', '/privacy', '/jobs', '/help', '/community', '/shop', '/school'];

function isAnonymousPublicRoute(route: string): boolean {
  const pathname = new URL(route, BASE_URL).pathname.replace(/\/$/, '') || '/';
  // Academy course details are public discovery pages. Paid courses return a
  // sanitized preview until the user has an active enrollment entitlement.
  return PUBLIC_ROUTES.includes(pathname) || /^\/school\/course\/[^/]+$/.test(pathname);
}

// /settings is the personal profile/security/preferences surface. Organization and
// clinic-management tabs inside it are independently hidden by the active role.
// /workspaces is the authenticated user's own context directory, not an organization feature page.
// /iam/me/contexts requires authentication and returns only the current user's contexts.
const AUTH_COMMON_ROUTES = ['/', '/ai', '/workspaces', '/help', '/notifications', '/profile', '/settings'];
const AUTHENTICATED_BASE_PAGES = ['shop','school','profile','settings','diagnostics','diagnostics-centers','diagnostics-labs','diagnostics-laboratories'] as const;
const ROUTES = [
  '/ai','/workspaces','/analytics','/settings','/help','/notifications','/admin','/bi','/security','/audit','/agent-activity','/ai-approvals','/backup','/profile',
  '/supplier','/jobs','/community','/quality','/platform-finance','/ai-governance','/support','/employer',
  '/crm/schedule','/crm/patients','/crm/cashier','/crm/pricelist','/crm/lab','/crm/inventory','/crm/stock-rules','/crm/marketing','/crm/promotions','/crm/staff',
  '/crm/medical-card','/crm/icd10','/crm/visits','/crm/documents','/crm/reminders','/crm/workflow','/crm/dental-chart','/crm/treatment-plans','/crm/clinic-settings','/crm/billing','/crm/patient-inbox','/crm/integrations/messaging','/crm/finance',
  '/shop','/shop/checkout','/shop/orders','/shop/favorites','/shop/suppliers',
  '/medical-lab/results','/medical-lab/settings','/dental-lab/settings','/diagnostics','/diagnostics/referrals','/diagnostics/referrals/new','/diagnostics/centers','/diagnostics/labs','/diagnostics/laboratories','/diagnostics/patients','/diagnostics/results','/diagnostics/calendar','/diagnostics/statistics','/diagnostics/settings','/diagnostics/center','/diagnostics/lab','/diagnostics/workspace','/diagnostics/center-dashboard','/diagnostics/lab-dashboard','/diagnostics/registrations','/diagnostics/registration-requests',
  '/school','/school/workspace','/academy/workspace','/school/course/e2e','/school/courses','/career','/career/applications','/career/invitations','/career/interviews','/career/offers','/career/resumes','/patient-portal',
] as const;

type Role = {
  id: string; email: string; label: string;
  family: 'clinic' | 'patient' | 'diagnostic' | 'medical-lab' | 'dental-lab' | 'academy' | 'supplier' | 'employer' | 'platform';
  pages: string[]; mustNotContain: RegExp[]; entry: RegExp;
};

const CLINIC_OWNER_PAGES = ['community','dashboard','schedule','patients','medical-card','visits','icd10','documents','finance','cashier','pricelist','lab','reminders','promotions','inventory','staff','audit','agent-activity','ai-approvals','backup','shop','school','analytics','settings','clinic-settings','billing','treatment-plans','dental-chart','diagnostics','diagnostics-referrals','diagnostics-referral-create','diagnostics-centers','diagnostics-labs','diagnostics-results','profile','bi','patient-inbox','workflow'];
const CLINIC_ADMIN_PAGES = ['community','schedule','patients','medical-card','visits','icd10','documents','finance','cashier','pricelist','lab','reminders','promotions','inventory','staff','shop','school','analytics','settings','clinic-settings','billing','treatment-plans','dental-chart','diagnostics','diagnostics-referrals','diagnostics-referral-create','diagnostics-results','profile','patient-inbox','workflow','ai-approvals'];
const CLINIC_DOCTOR_PAGES = ['community','schedule','patients','medical-card','visits','icd10','pricelist','documents','lab','reminders','school','treatment-plans','dental-chart','diagnostics-referrals','diagnostics-referral-create','diagnostics-results','profile','ai-approvals'];
const CLINIC_ASSISTANT_PAGES = ['community','schedule','patients','visits','documents','reminders','lab','shop','school','diagnostics-referrals','diagnostics-referral-create','diagnostics-results','profile'];
const CLINIC_MANAGER_PAGES = ['dashboard','schedule','patients','analytics','inventory','staff','shop','pricelist','profile'];
const PLATFORM_SUPERADMIN_PAGES = ['admin','audit','agent-activity','ai-approvals','backup','analytics','settings','security','quality','diagnostics','diagnostics-centers','diagnostics-labs','platform-finance','ai-governance','support','profile','bi'];

const ROLES: readonly Role[] = [
  { id:'owner', email:'owner-a@test.com', label:'Владелец', family:'clinic', pages:[...AUTHENTICATED_BASE_PAGES,...CLINIC_OWNER_PAGES], mustNotContain:[/Владелец диагностического центра/i,/Владелец медицинской лаборатории/i,/Владелец зуботехнической лаборатории/i], entry:/\/ai(?:$|[?#])/ },
  { id:'admin', email:'admin-a@test.com', label:'Администратор', family:'clinic', pages:[...AUTHENTICATED_BASE_PAGES,...CLINIC_ADMIN_PAGES], mustNotContain:[], entry:/\/ai|\/crm/ },
  { id:'cashier', email:'cashier-a@test.com', label:'Кассир', family:'clinic', pages:[...AUTHENTICATED_BASE_PAGES,'cashier'], mustNotContain:[/Super Admin|Настройки клиники|Тариф и оплата DentVision/i], entry:/\/ai|\/crm/ },
  { id:'accountant', email:'accountant-a@test.com', label:'Бухгалтер', family:'clinic', pages:[...AUTHENTICATED_BASE_PAGES,'finance','pricelist','analytics','bi','audit'], mustNotContain:[/Super Admin|Касса и оплаты|Тариф и оплата DentVision|Настройки клиники|Зарплата/i], entry:/\/ai|\/crm/ },
  { id:'receptionist', email:'receptionist-a@test.com', label:'Регистратор', family:'clinic', pages:[...AUTHENTICATED_BASE_PAGES,'schedule','reminders','patients','pricelist','diagnostics-referrals'], mustNotContain:[/Super Admin|Касса и оплаты|Финансы клиники|Настройки клиники|Сотрудники|Склад и материалы|Зарплата|Журнал посещений|Новое посещение|Медицинские карты/i], entry:/\/ai|\/crm/ },
  { id:'doctor', email:'doctor-a@test.com', label:'Врач', family:'clinic', pages:[...AUTHENTICATED_BASE_PAGES,...CLINIC_DOCTOR_PAGES], mustNotContain:[/Super Admin/i], entry:/\/ai|\/crm/ },
  { id:'assistant', email:'assistant-a@test.com', label:'Ассистент', family:'clinic', pages:[...AUTHENTICATED_BASE_PAGES,...CLINIC_ASSISTANT_PAGES], mustNotContain:[/Super Admin/i], entry:/\/ai|\/crm/ },
  { id:'manager', email:'manager-a@test.com', label:'Менеджер', family:'clinic', pages:[...AUTHENTICATED_BASE_PAGES,...CLINIC_MANAGER_PAGES], mustNotContain:[/Super Admin/i], entry:/\/ai|\/crm/ },
  { id:'regular', email:'regular@test.com', label:'Студент', family:'platform', pages:['shop','school','profile'], mustNotContain:[/CRM|Клиника|Super Admin/i], entry:/\/school|\/profile/ },
  { id:'lecturer', email:'lecturer@test.com', label:'Лектор', family:'academy', pages:['school','profile'], mustNotContain:[/Кабинет студента|Super Admin/i], entry:/\/school/ },
  { id:'academy-owner', email:'academy-owner@test.com', label:'Владелец академии', family:'academy', pages:['school','profile'], mustNotContain:[/Кабинет студента|Super Admin|CRM|Клиника/i], entry:/\/academy\/workspace/ },
  { id:'supplier-owner', email:'supplier-owner@test.com', label:'Владелец', family:'supplier', pages:['supplier','shop','profile'], mustNotContain:[/Кабинет студента|CRM|Диагностический центр|Медицинская лаборатория|Зуботехническая лаборатория|Super Admin/i], entry:/\/supplier/ },
  { id:'supplier-manager', email:'supplier-manager@test.com', label:'Управляющий', family:'supplier', pages:['supplier','shop','profile'], mustNotContain:[/Команда сотрудников|Кабинет студента|CRM|Диагностический центр|Медицинская лаборатория|Зуботехническая лаборатория|Super Admin/i], entry:/\/supplier/ },
  { id:'supplier-seller', email:'supplier-seller@test.com', label:'Продавец', family:'supplier', pages:['supplier','shop','profile'], mustNotContain:[/Команда сотрудников|Финансы и выплаты|Кабинет студента|CRM|Диагностический центр|Медицинская лаборатория|Зуботехническая лаборатория|Super Admin/i], entry:/\/supplier/ },
  { id:'employer-owner', email:'employer-owner@test.com', label:'Владелец работодателя', family:'employer', pages:['employer','jobs','profile'], mustNotContain:[/Кабинет студента|CRM|Клиника|Super Admin/i], entry:/\/employer/ },
  { id:'employer-recruiter', email:'employer-recruiter@test.com', label:'Рекрутер', family:'employer', pages:['employer','jobs','profile'], mustNotContain:[/Кабинет студента|CRM|Клиника|Super Admin/i], entry:/\/employer/ },
  { id:'employer-viewer', email:'employer-viewer@test.com', label:'Наблюдатель работодателя', family:'employer', pages:['employer','jobs','profile'], mustNotContain:[/Кабинет студента|CRM|Клиника|Super Admin/i], entry:/\/employer/ },
  { id:'patient', email:'patient@dentvision.kz', label:'Пациент', family:'patient', pages:['patient-portal','profile','shop','school'], mustNotContain:[/CRM|Клиника|Super Admin|Диагностический центр|Медицинская лаборатория|зуботехническая/i], entry:/\/patient-portal/ },
  { id:'diagnostic-owner', email:'diagnostic-owner@test.com', label:'Владелец диагностического центра', family:'diagnostic', pages:[...AUTHENTICATED_BASE_PAGES,'diagnostics','diagnostics-referrals','diagnostics-centers','diagnostics-results','diagnostics-calendar','diagnostics-statistics','diagnostics-settings','profile'], mustNotContain:[/Врач|Стоматологическая клиника|Зуботехническая лаборатория/i], entry:/\/diagnostics\/center/ },
  { id:'diagnostic-operator', email:'diagnostic-operator@test.com', label:'Оператор диагностического центра', family:'diagnostic', pages:[...AUTHENTICATED_BASE_PAGES,'diagnostics','diagnostics-referrals','diagnostics-centers','diagnostics-results','diagnostics-calendar','profile'], mustNotContain:[/Настройки диагностического центра/i], entry:/\/diagnostics\/center/ },
  { id:'medical-lab-owner', email:'medical-lab-owner@test.com', label:'Владелец медицинской лаборатории', family:'medical-lab', pages:[...AUTHENTICATED_BASE_PAGES,'diagnostics','diagnostics-referrals','diagnostics-laboratories','diagnostics-results','diagnostics-calendar','diagnostics-statistics','diagnostics-settings','profile'], mustNotContain:[/Врач|Зуботехническая лаборатория/i], entry:/\/diagnostics\/lab/ },
  { id:'medical-lab-tech', email:'medical-lab-tech@test.com', label:'Лаборант', family:'medical-lab', pages:[...AUTHENTICATED_BASE_PAGES,'diagnostics','diagnostics-referrals','diagnostics-laboratories','diagnostics-results','profile'], mustNotContain:[/Настройки диагностического центра/i], entry:/\/diagnostics\/lab/ },
  { id:'dental-lab-owner', email:'dental-lab-owner@test.com', label:'Владелец зуботехнической лаборатории', family:'dental-lab', pages:[...AUTHENTICATED_BASE_PAGES,'diagnostics','diagnostics-referrals','diagnostics-laboratories','diagnostics-results','diagnostics-settings','profile'], mustNotContain:[/Медицинская лаборатория|Диагностический центр/i], entry:/\/diagnostics\/lab/ },
  { id:'dental-technician', email:'dental-technician@test.com', label:'Зубной техник', family:'dental-lab', pages:[...AUTHENTICATED_BASE_PAGES,'diagnostics','diagnostics-referrals','diagnostics-laboratories','diagnostics-results','profile'], mustNotContain:[/Настройки диагностического центра/i], entry:/\/diagnostics\/lab/ },
  { id:'superadmin', email:'superadmin@test.com', label:'Super Admin', family:'platform', pages:[...AUTHENTICATED_BASE_PAGES,...PLATFORM_SUPERADMIN_PAGES], mustNotContain:[/Пациент|Зубной техник|Управление Super Admin/i], entry:/\/admin|\/ai/ },
  { id:'platform-owner', email:'platform-owner@test.com', label:'Владелец платформы', family:'platform', pages:['admin','audit','agent-activity','security','quality','bi','profile','settings','help','notifications'], mustNotContain:[/Карточка пациента|Медицинская карта|Зубной техник|Касса клиники|Управление клиниками|Финансы платформы|AI Governance|Очередь поддержки/i], entry:/\/admin/ },
  { id:'support', email:'support@test.com', label:'Поддержка', family:'platform', pages:['help','settings','profile','notifications'], mustNotContain:[/Врач|Пациент|Super Admin|Платформенное управление|BI Аналитика|Финансы платформы/i], entry:/\/help|\/profile|\/settings/ },
  { id:'clinic-lab-tech', email:'lab-a@test.com', label:'Лаборант', family:'clinic', pages:[...AUTHENTICATED_BASE_PAGES,'lab','diagnostics-referrals','diagnostics-laboratories','diagnostics-results'], mustNotContain:[/Super Admin/i], entry:/\/ai|\/crm|\/diagnostics/ },
] as const;


const SPECIALIST_PARTNER_ROLES: readonly (Role & {
  home: string;
  primarySidebarLabel: string;
  forbiddenSidebarLabels?: string[];
  deniedTabPath?: string;
  workspaceHeading?: string;
  evidencePath?: string;
  teamPath?: string;
  teamHeading?: string;
})[] = [
  { id: 'supplier-owner', email: 'supplier-owner@test.com', label: 'Владелец', family: 'supplier', pages: [...AUTHENTICATED_BASE_PAGES, 'supplier', 'shop', 'profile'], mustNotContain: [], entry: /supplier/, home: '/supplier', evidencePath: '/supplier?tab=sales', primarySidebarLabel: 'Обзор компании', workspaceHeading: 'Кабинет поставщика', teamPath: '/supplier?tab=team', teamHeading: 'Команда компании' },
  { id: 'supplier-manager', email: 'supplier-manager@test.com', label: 'Управляющий', family: 'supplier', pages: [...AUTHENTICATED_BASE_PAGES, 'supplier', 'shop', 'profile'], mustNotContain: [], entry: /supplier/, home: '/supplier', evidencePath: '/supplier?tab=sales', primarySidebarLabel: 'Обзор компании', workspaceHeading: 'Кабинет поставщика', forbiddenSidebarLabels: ['Команда сотрудников'], deniedTabPath: '/supplier?tab=team' },
  { id: 'supplier-seller', email: 'supplier-seller@test.com', label: 'Продавец', family: 'supplier', pages: [...AUTHENTICATED_BASE_PAGES, 'supplier', 'shop', 'profile'], mustNotContain: [], entry: /supplier/, home: '/supplier', evidencePath: '/supplier?tab=sales', primarySidebarLabel: 'Обзор компании', workspaceHeading: 'Кабинет поставщика', forbiddenSidebarLabels: ['Команда сотрудников', 'Финансы и выплаты', 'Зоны доставки'], deniedTabPath: '/supplier?tab=finance' },

  { id: 'diagnostic-admin', email: 'diagnostic-admin@test.com', label: 'Администратор диагностического центра', family: 'diagnostic', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-results', 'diagnostics-calendar', 'diagnostics-statistics', 'diagnostics-settings', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/center?tab=worklist', primarySidebarLabel: 'Рабочая очередь', forbiddenSidebarLabels: ['Касса'], teamPath: '/diagnostics/workspace?tab=team', teamHeading: 'Сотрудники центра' },
  { id: 'diagnostic-manager', email: 'diagnostic-manager@test.com', label: 'Управляющий диагностического центра', family: 'diagnostic', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-results', 'diagnostics-calendar', 'diagnostics-statistics', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/center?tab=worklist', primarySidebarLabel: 'Рабочая очередь', forbiddenSidebarLabels: ['Настройки центра', 'Касса'], teamPath: '/diagnostics/workspace?tab=team', teamHeading: 'Сотрудники центра' },
  { id: 'radiologist', email: 'radiologist@test.com', label: 'Рентгенолог', family: 'diagnostic', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-results', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/center?tab=worklist', primarySidebarLabel: 'Назначенные исследования', forbiddenSidebarLabels: ['Сотрудники', 'Финансы и расчёты'], deniedTabPath: '/diagnostics/center?tab=team' },
  { id: 'radiology-technician', email: 'radiology-technician@test.com', label: 'Рентген-лаборант', family: 'diagnostic', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/center?tab=worklist', primarySidebarLabel: 'Назначенные исследования', forbiddenSidebarLabels: ['Сотрудники', 'Финансы и расчёты', 'Настройки центра'], deniedTabPath: '/diagnostics/center?tab=team' },
  { id: 'diagnostic-reception', email: 'diagnostic-reception@test.com', label: 'Регистратура диагностического центра', family: 'diagnostic', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/center?tab=worklist', primarySidebarLabel: 'Входящая очередь', forbiddenSidebarLabels: ['Касса', 'Сотрудники'], deniedTabPath: '/diagnostics/center?tab=team' },
  { id: 'diagnostic-finance', email: 'diagnostic-finance@test.com', label: 'Финансы диагностического центра', family: 'diagnostic', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-statistics', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/center?tab=finance', primarySidebarLabel: 'Расчёты и выплаты', forbiddenSidebarLabels: ['Рабочая очередь', 'Назначенные исследования', 'Результаты', 'Касса'], deniedTabPath: '/diagnostics/center?tab=team' },
  { id: 'diagnostic-quality', email: 'diagnostic-quality@test.com', label: 'Контроль качества диагностики', family: 'diagnostic', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-results', 'diagnostics-statistics', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/results', primarySidebarLabel: 'Результаты на проверку', forbiddenSidebarLabels: ['Сотрудники', 'Финансы и расчёты'], deniedTabPath: '/diagnostics/center?tab=team' },

  { id: 'medical-lab-admin', email: 'medical-lab-admin@test.com', label: 'Администратор медицинской лаборатории', family: 'medical-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'diagnostics-settings', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=medical-lab', primarySidebarLabel: 'Заказы и образцы', teamPath: '/diagnostics/workspace?tab=team' },
  { id: 'medical-lab-manager', email: 'medical-lab-manager@test.com', label: 'Управляющий медицинской лаборатории', family: 'medical-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=medical-lab', primarySidebarLabel: 'Заказы и образцы', teamPath: '/diagnostics/workspace?tab=team' },
  { id: 'medical-lab-reception', email: 'medical-lab-reception@test.com', label: 'Регистратура медицинской лаборатории', family: 'medical-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=medical-lab', primarySidebarLabel: 'Заказы и образцы' },
  { id: 'medical-lab-validator', email: 'medical-lab-validator@test.com', label: 'Валидатор результатов', family: 'medical-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=medical-lab', primarySidebarLabel: 'Заказы и образцы', forbiddenSidebarLabels: ['Финансы'], deniedTabPath: '/diagnostics/lab?workspace=medical-lab&tab=finance' },
  { id: 'medical-lab-doctor', email: 'medical-lab-doctor@test.com', label: 'Врач лаборатории', family: 'medical-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=medical-lab', primarySidebarLabel: 'Заказы и образцы', forbiddenSidebarLabels: ['Финансы'], deniedTabPath: '/diagnostics/lab?workspace=medical-lab&tab=finance' },
  { id: 'medical-lab-finance', email: 'medical-lab-finance@test.com', label: 'Финансы медицинской лаборатории', family: 'medical-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=medical-lab&tab=finance', primarySidebarLabel: 'Расчёты и выплаты', forbiddenSidebarLabels: ['Заказы и образцы'], deniedTabPath: '/diagnostics/lab?workspace=medical-lab&tab=operations' },
  { id: 'medical-lab-quality', email: 'medical-lab-quality@test.com', label: 'Контроль качества лаборатории', family: 'medical-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=medical-lab', primarySidebarLabel: 'Заказы и образцы', forbiddenSidebarLabels: ['Финансы'], deniedTabPath: '/diagnostics/lab?workspace=medical-lab&tab=finance' },

  { id: 'dental-lab-admin', email: 'dental-lab-admin@test.com', label: 'Администратор зуботехнической лаборатории', family: 'dental-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'diagnostics-settings', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=dental-lab', primarySidebarLabel: 'Производственная доска' },
  { id: 'dental-lab-manager', email: 'dental-lab-manager@test.com', label: 'Управляющий зуботехнической лаборатории', family: 'dental-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=dental-lab', primarySidebarLabel: 'Производственная доска', forbiddenSidebarLabels: ['Материалы', 'Финансы'], deniedTabPath: '/diagnostics/lab?workspace=dental-lab&tab=finance' },
  { id: 'lab-coordinator', email: 'lab-coordinator@test.com', label: 'Координатор лаборатории', family: 'dental-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=dental-lab&tab=priority', primarySidebarLabel: 'Мои приоритетные задачи', forbiddenSidebarLabels: ['Команда и назначения', 'Услуги и цены', 'Выдача и доставка', 'Отправка и выдача', 'Финансы'], deniedTabPath: '/diagnostics/lab?workspace=dental-lab&tab=finance' },
  { id: 'cad-designer', email: 'cad-designer@test.com', label: 'CAD-дизайнер', family: 'dental-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=dental-lab&tab=priority', primarySidebarLabel: 'Мои приоритетные задачи', forbiddenSidebarLabels: ['Команда и назначения', 'Услуги и цены', 'Выдача и доставка', 'Отправка и выдача', 'Финансы'], deniedTabPath: '/diagnostics/lab?workspace=dental-lab&tab=finance' },
  { id: 'ceramist', email: 'ceramist@test.com', label: 'Керамист', family: 'dental-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=dental-lab&tab=priority', primarySidebarLabel: 'Мои приоритетные задачи', forbiddenSidebarLabels: ['Команда и назначения', 'Услуги и цены', 'Выдача и доставка', 'Отправка и выдача', 'Финансы'], deniedTabPath: '/diagnostics/lab?workspace=dental-lab&tab=finance' },
  { id: 'orthodontic-technician', email: 'orthodontic-technician@test.com', label: 'Ортодонтический техник', family: 'dental-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=dental-lab&tab=priority', primarySidebarLabel: 'Мои приоритетные задачи', forbiddenSidebarLabels: ['Команда и назначения', 'Услуги и цены', 'Выдача и доставка', 'Отправка и выдача', 'Финансы'], deniedTabPath: '/diagnostics/lab?workspace=dental-lab&tab=finance' },
  { id: 'qc-specialist', email: 'qc-specialist@test.com', label: 'Контроль качества лаборатории', family: 'dental-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'diagnostics-referrals', 'diagnostics-laboratories', 'diagnostics-results', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=dental-lab&tab=quality', primarySidebarLabel: 'Очередь QC', forbiddenSidebarLabels: ['Команда и назначения', 'Услуги и цены', 'Выдача и доставка', 'Отправка и выдача', 'Финансы'], deniedTabPath: '/diagnostics/lab?workspace=dental-lab&tab=finance' },
  { id: 'lab-finance', email: 'lab-finance@test.com', label: 'Финансы лаборатории', family: 'dental-lab', pages: [...AUTHENTICATED_BASE_PAGES, 'diagnostics', 'profile'], mustNotContain: [], entry: /diagnostics/, home: '/diagnostics/lab?workspace=dental-lab&tab=finance', primarySidebarLabel: 'Счета и выплаты', forbiddenSidebarLabels: ['Мои приоритетные задачи', 'Очередь QC', 'Команда и назначения'], deniedTabPath: '/diagnostics/lab?workspace=dental-lab&tab=team' },
];



test.describe('Supplier delivery-zone management access', () => {
  test('owner and manager can open delivery settings; seller is redirected from a forbidden deep link', async ({ page }, info) => {
    test.skip(info.project.name !== 'role-1280', 'Supplier delivery authorization is verified once per CI run.');

    const privilegedIds = ['supplier-owner', 'supplier-manager'];
    for (const roleId of privilegedIds) {
      const role = ROLES.find((candidate) => candidate.id === roleId);
      expect(role, 'missing supplier role profile: ' + roleId).toBeDefined();
      await login(page, role!.email);
      await activatePartnerWorkspace(page, role!);

      const deliveryPath = '/supplier?tab=delivery';
      await navigateWithDocumentBoundary(page, BASE_URL + deliveryPath, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForRouteReady(page, role!, deliveryPath);
      await waitForRouteActivity(page, roleId, deliveryPath);
      await expect(
        page.getByRole('heading', { name: 'Зоны доставки', exact: true }),
        roleId + ': authorized supplier role must render delivery settings',
      ).toBeVisible({ timeout: 10000 });
    }

    const seller = ROLES.find((candidate) => candidate.id === 'supplier-seller');
    expect(seller, 'missing supplier seller role profile').toBeDefined();
    await login(page, seller!.email);
    await activatePartnerWorkspace(page, seller!);
    const deniedPath = '/supplier?tab=delivery';
    await navigateWithDocumentBoundary(page, BASE_URL + deniedPath, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForRouteReady(page, seller!, deniedPath);
    await waitForRouteActivity(page, 'supplier-seller', deniedPath);

    await expect.poll(
      () => new URL(page.url()).searchParams.get('tab'),
      { timeout: 10000, message: 'supplier seller must not retain the forbidden delivery tab deep link' },
    ).not.toBe('delivery');
    await expect(page.getByRole('heading', { name: 'Зоны доставки', exact: true })).toHaveCount(0);
    const sidebar = page.getByTestId('ecosystem-sidebar');
    if (await sidebar.count()) {
      await expect(sidebar).not.toContainText('Зоны доставки');
    }
  });
});

test.describe('Supplier document registry access', () => {
  test('only supplier owners and managers can view or manage company documents', async ({ page }, info) => {
    test.skip(info.project.name !== 'role-1280', 'Supplier document role boundaries are verified once per CI run.');

    for (const roleId of ['supplier-owner', 'supplier-manager']) {
      const role = ROLES.find((candidate) => candidate.id === roleId);
      expect(role, 'missing supplier role profile: ' + roleId).toBeDefined();
      await login(page, role!.email);
      await activatePartnerWorkspace(page, role!);

      const profilePath = '/supplier?tab=profile';
      await navigateWithDocumentBoundary(page, BASE_URL + profilePath, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForRouteReady(page, role!, profilePath);
      await waitForRouteActivity(page, roleId, profilePath);

      await expect(page.getByRole('heading', { name: 'Документы компании', exact: true })).toBeVisible();
      await expect(page.getByLabel('Тип документа')).toBeVisible();
      await expect(page.getByLabel('HTTPS-ссылка на документ')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Добавить документ', exact: true })).toBeVisible();
    }

    const seller = ROLES.find((candidate) => candidate.id === 'supplier-seller');
    expect(seller, 'missing supplier seller role profile').toBeDefined();
    await login(page, seller!.email);
    await activatePartnerWorkspace(page, seller!);

    const profilePath = '/supplier?tab=profile';
    await navigateWithDocumentBoundary(page, BASE_URL + profilePath, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForRouteReady(page, seller!, profilePath);
    await waitForRouteActivity(page, 'supplier-seller', profilePath);

    await expect(page.getByRole('heading', { name: 'Документы компании', exact: true })).toBeVisible();
    await expect(page.getByText('Реестр документов доступен владельцу и управляющему компании.')).toBeVisible();
    await expect(page.getByLabel('HTTPS-ссылка на документ')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Добавить документ', exact: true })).toHaveCount(0);
  });
});

test('request drain resets when the active SPA route changes', async ({ page }, info) => {
  test.skip(info.project.name !== 'role-1280', 'Request-ledger regression runs once per CI pipeline.');

  collectors(page);
  await navigateWithDocumentBoundary(page, BASE_URL + '/pricing', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitForRouteActivity(page, 'request-ledger', '/pricing');

  let releasePendingRequest: (() => void) | null = null;
  let signalPendingRequestIntercepted: (() => void) | null = null;
  let signalPendingRouteSettled: (() => void) | null = null;
  const pendingPath = '/api/__e2e_stalled_route_read';
  const pendingRequestIntercepted = new Promise<void>(resolve => {
    signalPendingRequestIntercepted = resolve;
  });
  const pendingRouteSettled = new Promise<void>(resolve => {
    signalPendingRouteSettled = resolve;
  });
  await page.route('**' + pendingPath, async route => {
    await new Promise<void>(resolve => {
      releasePendingRequest = resolve;
      signalPendingRequestIntercepted?.();
    });
    try {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    } finally {
      signalPendingRouteSettled?.();
    }
  });

  const started = page.waitForRequest(request => new URL(request.url()).pathname === pendingPath);
  await page.evaluate(path => { void fetch(path).catch(() => undefined); }, pendingPath);
  await started;
  await pendingRequestIntercepted;
  await page.evaluate(() => {
    window.history.pushState({ e2e: true }, '', '/terms');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { e2e: true } }));
  });
  await expect.poll(() => new URL(page.url()).pathname).toBe('/terms');

  try {
    await waitForRouteActivity(page, 'request-ledger', '/terms');
  } finally {
    // Resolve and await the intercepted route before removing its handler.
    // Calling unroute immediately can auto-continue the route and race fulfill.
    releasePendingRequest?.();
    await pendingRouteSettled;
    await page.unroute('**' + pendingPath);
  }
});

test('browser and visual role matrices cover every canonical clinic and partner IAM role', async () => {
  const [clinicRegistry, partnerRegistry, roleDesignSource, visualAgentSource] = await Promise.all([
    fs.readFile(new URL('../../dentvision-backend/src/lib/clinicRoleAccessRegistry.ts', import.meta.url), 'utf8'),
    fs.readFile(new URL('../../dentvision-backend/src/lib/roleAccessRegistry.ts', import.meta.url), 'utf8'),
    fs.readFile(new URL('./role-design-gate.spec.ts', import.meta.url), 'utf8'),
    fs.readFile(new URL('./visual-agent.spec.ts', import.meta.url), 'utf8'),
  ]);

  const readDeclaredIds = (source: string, declaration: string): Set<string> => {
    const start = source.indexOf(declaration);
    expect(start, 'missing role profile declaration: ' + declaration).toBeGreaterThanOrEqual(0);
    const end = source.indexOf('\n];', start);
    expect(end, 'unterminated role profile declaration: ' + declaration).toBeGreaterThan(start);
    return new Set([...source.slice(start, end).matchAll(/\bid\s*:\s*['"]([^'"]+)['"]/g)].map((match) => match[1]));
  };

  const clinicKeys = [...clinicRegistry.matchAll(/clinicRole\(\s*'([A-Z_]+)'/g)].map((match) => match[1]);
  const partnerKeys = [...partnerRegistry.matchAll(/\brole\(\s*'([A-Z_]+)'/g)].map((match) => match[1]);
  const roleDesignIds = new Set([
    ...readDeclaredIds(roleDesignSource, 'const ROLES:'),
    ...readDeclaredIds(roleDesignSource, 'const SPECIALIST_PARTNER_ROLES:'),
  ]);
  const visualIds = readDeclaredIds(visualAgentSource, 'const ROLES:');
  const profileId = (key: string) => key === 'MEDICAL_LAB_TECHNICIAN'
    ? 'medical-lab-tech'
    : key.toLowerCase().replace(/_/g, '-');
  const canonicalKeys = [...clinicKeys, ...partnerKeys];
  const missingRoleDesign = canonicalKeys.filter((key) => !roleDesignIds.has(profileId(key)));
  const missingVisual = canonicalKeys.filter((key) => !visualIds.has(profileId(key)));

  expect(clinicKeys, 'canonical clinic role inventory changed; update this gate deliberately').toHaveLength(8);
  expect(partnerKeys, 'canonical diagnostic/laboratory role inventory changed; update this gate deliberately').toHaveLength(28);
  expect(roleDesignIds.size, 'unexpected role-design profile count; reconcile the role inventory').toBe(50);
  expect(visualIds.size, 'unexpected Visual Agent profile count; reconcile the role inventory').toBe(50);
  expect(missingRoleDesign, 'canonical roles without role-design browser profiles').toEqual([]);
  expect(missingVisual, 'canonical roles without Visual Agent profiles').toEqual([]);
});
const RESPONSIVE_ROUTES_BY_ROLE: Record<string, string[]> = {
  // Full role × route authorization and screen audit remains exhaustive in role-1280.
  // Other viewports sample the highest-value workflows; the independent Mobile Design
  // and Visual Agent gates retain their own responsive journey coverage and screenshots.
  owner: ['/ai','/crm/schedule','/crm/patients'],
  admin: ['/crm/schedule','/crm/patients','/crm/cashier'],
  cashier: ['/crm/cashier'],
  accountant: ['/crm/finance','/crm/finance?tab=transactions','/crm/finance?tab=reports','/crm/finance?tab=expenses','/crm/pricelist','/analytics','/bi','/audit'],
  receptionist: ['/crm/schedule','/crm/patients','/crm/reminders','/crm/pricelist'],
  doctor: ['/crm/schedule','/crm/patients','/crm/visits'],
  assistant: ['/crm/schedule','/crm/patients','/crm/documents'],
  manager: ['/crm/schedule','/crm/patients','/analytics'],
  regular: ['/school','/profile','/career','/career/applications','/career/invitations','/career/interviews','/career/offers','/career/resumes'],
  lecturer: ['/school/workspace','/school/workspace?tab=courses','/school/workspace?tab=profile'],
  'academy-owner': ['/academy/workspace','/academy/workspace?tab=courses','/academy/workspace?tab=students','/academy/workspace?section=content','/academy/workspace?section=team'],
  'supplier-owner': ['/supplier','/supplier?tab=delivery','/supplier?tab=team','/supplier?tab=finance'],
  'supplier-manager': ['/supplier','/supplier?tab=delivery','/supplier?tab=sales','/supplier?tab=finance'],
  'supplier-seller': ['/supplier','/supplier?tab=delivery','/supplier?tab=sales','/supplier?tab=stock','/supplier?tab=returns'],
  'employer-owner': ['/employer','/employer?section=candidates','/jobs','/profile'],
  'employer-recruiter': ['/employer','/employer?section=candidates','/jobs','/profile'],
  'employer-viewer': ['/employer','/jobs','/profile'],
  patient: ['/patient-portal','/profile','/shop'],
  'diagnostic-owner': ['/diagnostics/center','/diagnostics/referrals','/diagnostics/results'],
  'diagnostic-operator': ['/diagnostics/center','/diagnostics/referrals','/diagnostics/results'],
  'medical-lab-owner': ['/diagnostics/lab?workspace=medical-lab','/diagnostics/laboratories','/diagnostics/results'],
  'medical-lab-tech': ['/diagnostics/lab?workspace=medical-lab','/diagnostics/laboratories','/diagnostics/results'],
  'dental-lab-owner': ['/diagnostics/lab','/diagnostics/laboratories','/diagnostics/results'],
  'dental-technician': ['/diagnostics/lab','/diagnostics/laboratories','/diagnostics/results'],
  superadmin: ['/admin','/quality','/platform-finance'],
  'platform-owner': ['/admin','/admin?tab=platform-admins','/quality','/bi'],
  support: ['/help','/settings','/notifications','/profile'],
  'clinic-lab-tech': ['/crm/lab','/diagnostics/referrals','/diagnostics/laboratories'],
};

function pageId(route: string, role?: Role): string | null {
  const p = new URL(route, BASE_URL).pathname.replace(/\/$/,'') || '/';
  // CareerWorkspace is a personal, authenticated profile surface. It does not grant jobs.read/write/manage.
  if (p === '/career' || p.startsWith('/career/')) return 'profile';
  // The retired medical-lab results URL is retained as a root-level tested alias
  // for the owner-accessible quality-control queue; it is not a separate page permission.
  if (p === '/medical-lab/results' && role?.id === 'medical-lab-owner') return 'diagnostics';
  if (p === '/medical-lab/settings' && role?.family === 'medical-lab') return 'diagnostics-settings';
  if (p === '/dental-lab/settings' && role?.family === 'dental-lab') return 'diagnostics-settings';
  // Partner labs use their canonical IAM page key, distinct from the clinic labs route.
  if (p === '/diagnostics/laboratories' && role?.pages.includes('diagnostics-laboratories') && !role.pages.includes('diagnostics-labs')) return 'diagnostics-laboratories';
  const map: Record<string,string> = {
    '/ai':'ai','/crm/schedule':'schedule','/crm/patients':'patients','/crm/medical-card':'medical-card','/crm/finance':'finance','/crm/cashier':'cashier',
    '/crm/clinic-settings':'clinic-settings','/crm/billing':'billing','/crm/patient-inbox':'patient-inbox','/crm/visits':'visits','/crm/dental-chart':'dental-chart','/crm/treatment-plans':'treatment-plans',
    '/crm/pricelist':'pricelist','/crm/lab':'lab','/crm/inventory':'inventory','/crm/stock-rules':'inventory','/crm/documents':'documents','/crm/staff':'staff','/crm/reminders':'reminders','/crm/promotions':'promotions','/crm/marketing':'promotions','/crm/icd10':'icd10','/crm/workflow':'workflow','/crm/integrations/messaging':'clinic-settings',
    '/analytics':'analytics','/academy/workspace':'school','/admin':'admin','/audit':'audit','/agent-activity':'agent-activity','/ai-approvals':'ai-approvals','/backup':'backup','/shop':'shop','/school':'school','/settings':'settings','/bi':'bi','/security':'security','/quality':'quality','/platform-finance':'platform-finance','/ai-governance':'ai-governance','/support':'support','/diagnostics':'diagnostics','/supplier':'supplier','/employer':'employer','/jobs':'jobs',
    '/diagnostics/referrals':'diagnostics-referrals','/diagnostics/referrals/new':'diagnostics-referral-create','/diagnostics/patients':'diagnostics-referrals','/diagnostics/centers':'diagnostics-centers','/diagnostics/labs':'diagnostics-labs','/diagnostics/laboratories':'diagnostics-labs','/diagnostics/results':'diagnostics-results','/diagnostics/calendar':'diagnostics-calendar','/diagnostics/statistics':'diagnostics-statistics','/diagnostics/settings':'diagnostics-settings',
    '/diagnostics/center':'diagnostics','/diagnostics/lab':'diagnostics','/community':'community','/patient-portal':'patient-portal','/diagnostics/workspace':'diagnostics','/diagnostics/center-dashboard':'diagnostics','/diagnostics/lab-dashboard':'diagnostics','/diagnostics/registrations':'admin','/diagnostics/registration-requests':'admin',
  };
  if (map[p]) return map[p];
  if (p.startsWith('/shop')) return 'shop';
  if (p.startsWith('/school')) return 'school';
  if (p.startsWith('/crm/')) return p.slice('/crm/'.length).split('/')[0] || null;
  if (p.startsWith('/diagnostics/results')) return 'diagnostics-results';
  if (p.startsWith('/diagnostics/referrals')) return 'diagnostics-referrals';
  if (p.startsWith('/diagnostics/centers')) return 'diagnostics-centers';
  if (p.startsWith('/diagnostics/labs') || p.startsWith('/diagnostics/laboratories')) return 'diagnostics-labs';
  if (p.startsWith('/diagnostics/calendar')) return 'diagnostics-calendar';
  if (p.startsWith('/diagnostics/statistics')) return 'diagnostics-statistics';
  if (p.startsWith('/diagnostics/settings')) return 'diagnostics-settings';
  if (p === '/profile' || p.startsWith('/profile/')) return 'profile';
  if (p.startsWith('/settings')) return 'settings';
  return null;
}

async function waitForRouteActivity(page: Page, roleId: string, route: string) {
  const ledger = pendingCriticalRequestsByPage.get(page);
  const quietPeriodMs = 700;
  const drainCurrentDocument = async () => {
    if (!ledger) return;
    const currentPending = () => [...ledger.pending.values()].filter((entry) => entry.epoch === ledger.epoch);
    const isQuiet = () => currentPending().length === 0 && Date.now() - ledger.lastActivityAt >= quietPeriodMs;
    try {
      await expect.poll(isQuiet, {
        timeout: 20000,
        intervals: [50, 100, 250, 500, 1000],
        message: roleId + ' ' + route + ': current-document API/lazy-module requests did not settle or remain idle for ' + quietPeriodMs + 'ms',
      }).toBe(true);
    } catch (error) {
      const now = Date.now();
      const active = currentPending().map((entry) => {
        const response = entry.responseStatus === undefined
          ? 'no-response'
          : 'HTTP ' + entry.responseStatus + (entry.responseContentType ? ' ' + entry.responseContentType : '');
        const responseDelay = entry.responseAt === undefined
          ? ''
          : ', responseAfter=' + (entry.responseAt - entry.startedAt) + 'ms';
        const frame = entry.initiatorFrameUrl ? ', frame=' + entry.initiatorFrameUrl : '';
        const referer = entry.referer ? ', referer=' + entry.referer : '';
        return entry.label + ' [resource=' + entry.resourceType
          + ', age=' + (now - entry.startedAt) + 'ms, ' + response + responseDelay + frame + referer + ']';
      });
      const quietForMs = Math.max(0, now - ledger.lastActivityAt);
      throw new Error(roleId + ' ' + route + ': pending current-document requests: ' + active.join('; ') + '; request quiet for ' + quietForMs + 'ms (requires ' + quietPeriodMs + 'ms). ' + String(error));
    }
  };

  // Wait for document fonts, then require a quiet window for finite app requests.
  // React Query and the workspace bridges can start their first requests just
  // after DOMContentLoaded; a zero-pending snapshot alone races that startup.
  try {
    await Promise.race([
      page.evaluate(async () => { await document.fonts.ready; }),
      page.waitForTimeout(3000),
    ]);
  } catch (error) {
    throw new Error(roleId + ' ' + route + ': document readiness failed: ' + String(error));
  }
  await drainCurrentDocument();
}

async function login(page: Page, email: string) {
  // Clear persisted identity before the React auth initializer runs. Clearing
  // after goto previously allowed stale tokens to emit /auth/me 401 responses.
  await page.context().clearCookies();
  await page.addInitScript(() => {
    if (window.location.pathname === '/login') {
      localStorage.clear();
      sessionStorage.clear();
    }
  });
  const guestSessionRequests: string[] = [];
  const captureGuestSession = (request: any) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/guest/session') guestSessionRequests.push(request.method() + ' ' + url.pathname);
  };
  page.on('request', captureGuestSession);
  await navigateWithDocumentBoundary(page, BASE_URL + '/login?role=owner', {waitUntil:'domcontentloaded',timeout:30000});
  await dismissCookieNotice(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.getByRole('button',{name:'Войти в DentVision'}).click();
  // SPA navigation can reach the correct URL without producing a fresh
  // domcontentloaded event (especially WebKit). Poll the URL instead of
  // waiting on a navigation lifecycle event that may never fire.
  await expect.poll(() => new URL(page.url()).pathname, {
    timeout: 30000,
    message: email + ': login did not reach an authenticated workspace',
  }).toMatch(/^\/(?:ai|patient-portal|diagnostics|school|admin|profile|help|analytics|settings)(?:$|\/)/i);
  await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
    timeout: 10000,
    message: email + ': authenticated workspace did not render',
  }).toMatch(/.{20,}/s);
  await acceptRequiredLegalConsents(page);
  await waitForRouteActivity(page, email, 'post-login');
  page.off('request', captureGuestSession);
  expect(guestSessionRequests, email + ': guest session must not race authenticated login').toEqual([]);
}

async function captureFreshRoleWelcome(page: Page, role: Role, viewportName: string) {
  const close = page.getByTestId('onboarding-welcome-close');
  await close.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  if (!(await close.isVisible().catch(() => false))) return false;

  await page.screenshot({
    path: `${VISUAL_EVIDENCE_ROOT}/roles/${role.id}/${viewportName}-onboarding-welcome.png`,
    fullPage: true,
  });
  await close.click();
  await expect(close).toBeHidden({ timeout: 10000 });
  return true;
}

async function resetE2EOnboardingProgress(email: string) {
  const account = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (!account?.id) throw new Error(`Missing seeded role account for clean onboarding evidence: ${email}`);
  await prisma.onboardingProgress.deleteMany({ where: { userId: account.id } });
}

async function activateSeededClinicWorkspace(page: Page) {
  const trigger = page.getByTestId('workspace-switcher-trigger')
  await expect(trigger, 'workspace switcher must hydrate before tenant assertions').toBeVisible({ timeout: 15000 })
  const activeLabel = await trigger.getAttribute('aria-label') || ''
  if (activeLabel.includes('E2E Clinic A')) return

  await trigger.click()
  const menu = page.getByTestId('workspace-switcher-menu')
  await expect(menu, 'workspace menu must open before choosing the seeded tenant').toBeVisible({ timeout: 10000 })
  const clinic = menu.locator('button[data-workspace-scope="CLINIC"]').filter({ hasText: 'E2E Clinic A' })
  await expect(clinic, 'the canonical E2E Clinic A workspace must be unique').toHaveCount(1)
  await clinic.click()
  await expect(menu).toBeHidden({ timeout: 15000 })
  await expect(trigger, 'tenant isolation must run inside E2E Clinic A').toHaveAttribute('aria-label', /E2E Clinic A/)
}

async function activatePartnerWorkspace(page: Page, role: Role) {
  // The switcher exposes the participant scope; JWT organizationType is the
  // canonical organization type. They intentionally differ for legacy-backed
  // supplier and lecturer contexts.
  const expectedScope = role.family === 'diagnostic'
    ? 'DIAGNOSTIC_CENTER'
    : role.family === 'medical-lab' || role.family === 'dental-lab'
      ? 'LABORATORY'
      : role.family === 'academy'
        ? role.id === 'academy-owner' ? 'ACADEMY' : 'LECTURER'
        : role.family === 'supplier'
          ? 'SUPPLIER'
          : role.family === 'employer'
            ? 'EMPLOYER'
            : null;
  if (!expectedScope) return;
  const expectedOrganizationType = role.family === 'supplier'
    ? 'SUPPLIER_COMPANY'
    : role.family === 'academy' && role.id === 'lecturer'
      ? 'ACADEMY'
      : expectedScope;

  // Partner-only test users have a base STUDENT account and a separate scoped
  // organization role. Merely displaying the first available workspace is not
  // authorization: activate it through the real switcher so the API issues a
  // context-bound token before auditing role access.
  const trigger = page.getByTestId('workspace-switcher-trigger');
  await expect(trigger, role.id + ': workspace switcher missing').toBeVisible({ timeout: 15000 });
  await trigger.click();
  const menu = page.getByTestId('workspace-switcher-menu');
  await expect(menu).toBeVisible({ timeout: 10000 });
  const option = menu.locator(`button[data-workspace-scope="${expectedScope}"]`).filter({ hasText: role.label });
  await expect(option, role.id + ': scoped organization role not offered in workspace menu').toHaveCount(1);
  await option.click();
  await expect(menu).toBeHidden({ timeout: 15000 });

  await expect.poll(() => page.evaluate(() => {
    try {
      const stored = sessionStorage.getItem('dv_tokens');
      const access = stored ? JSON.parse(stored)?.access : null;
      const payload = access?.split('.')[1];
      if (!payload) return { role: null, organizationType: null };
      const normalized = payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '=');
      const claims = JSON.parse(atob(normalized));
      return { role: claims.role || null, organizationType: claims.organizationType || null };
    } catch {
      return { role: null, organizationType: null };
    }
  }), {
    timeout: 15000,
    message: role.id + ': workspace switch did not persist a scoped token',
  }).toMatchObject({ organizationType: expectedOrganizationType });

  await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
    timeout: 15000,
    message: role.id + ': scoped workspace did not render',
  }).toContain(role.label);
  await waitForRouteActivity(page, role.id, 'partner-context');
}

async function acceptPatientPortalConsents(page: Page) {
  const consentHeading = page.getByRole('heading', { name: 'Прежде чем продолжить' });
  if (await consentHeading.count() === 0) return;

  // This is a synthetic E2E patient account. Exercise the real consent UI and
  // API; never bypass the legal/clinical consent gate in application code.
  const acceptButtons = page.getByRole('button', { name: 'Принимаю', exact: true });
  for (let accepted = 0; accepted < 8; accepted += 1) {
    const before = await acceptButtons.count();
    if (before === 0) break;
    await acceptButtons.first().click();
    await expect(acceptButtons, 'patient consent acceptance did not persist').toHaveCount(before - 1, { timeout: 15000 });
  }
  await expect(consentHeading, 'patient portal must leave the consent gate only after all mandatory agreements are accepted').toHaveCount(0, { timeout: 15000 });
}

function collectors(page: Page) {
  const problems = {
    console: [] as string[],
    page: [] as string[],
    requests: [] as string[],
    navigationCancellations: [] as string[],
    http: [] as string[],
    server: [] as string[],
  };
  const uiOrigin = new URL(BASE_URL).origin;
  const ledger: RequestLedger = {
    epoch: 0,
    sequence: 0,
    pending: new Map(),
    requestIds: new WeakMap(),
    requestEpochs: new WeakMap(),
    byIdentity: new Map(),
    documentUrl: null,
    lastActivityAt: Date.now(),
    navigationPending: false,
  };
  pendingCriticalRequestsByPage.set(page, ledger);
  const identity = (request: any) => request.method() + ' ' + request.url();

  const finishPending = (request: any) => {
    const key = identity(request);
    let id: number | undefined;
    let requestEpoch: number | undefined;
    try {
      id = ledger.requestIds.get(request);
      requestEpoch = ledger.requestEpochs.get(request);
    } catch { /* request wrapper unavailable */ }
    // A previous-document completion must never decrement a same-URL request
    // started by the current document.
    if (id === undefined && requestEpoch !== undefined && requestEpoch < ledger.epoch) return;
    if (id === undefined) id = ledger.byIdentity.get(key)?.find(candidate => ledger.pending.has(candidate));
    if (id === undefined) return;

    const activeEntry = ledger.pending.get(id);
    if (activeEntry?.epoch === ledger.epoch) ledger.lastActivityAt = Date.now();
    ledger.pending.delete(id);
    const queue = ledger.byIdentity.get(key);
    if (queue) {
      const index = queue.indexOf(id);
      if (index >= 0) queue.splice(index, 1);
      if (queue.length === 0) ledger.byIdentity.delete(key);
    }
  };

  const advanceDocumentEpoch = (nextUrl: string) => {
    let next: URL;
    try { next = new URL(nextUrl, BASE_URL); } catch { return; }
    let current: URL | null = null;
    try { current = ledger.documentUrl ? new URL(ledger.documentUrl) : null; } catch { /* recover below */ }

    const changed = !current
      || current.origin !== next.origin
      || current.pathname !== next.pathname
      || current.search !== next.search;
    if (!changed) {
      ledger.documentUrl = next.href;
      ledger.lastActivityAt = Date.now();
      return;
    }

    ledger.epoch += 1;
    ledger.documentUrl = next.href;
    ledger.lastActivityAt = Date.now();
    const staleIds = new Set<number>();
    for (const [id, entry] of ledger.pending) {
      if (entry.epoch < ledger.epoch) {
        ledger.pending.delete(id);
        staleIds.add(id);
      }
    }
    for (const [key, queue] of ledger.byIdentity) {
      const remaining = queue.filter(id => !staleIds.has(id));
      if (remaining.length) ledger.byIdentity.set(key, remaining);
      else ledger.byIdentity.delete(key);
    }
  };

  page.on('request', request => {
    let mainDocumentNavigation = false;
    let requestFrameUrl: string | undefined;
    let isMainFrameRequest = false;
    try {
      const requestFrame = request.frame();
      requestFrameUrl = requestFrame.url();
      // Compare frame hierarchy rather than wrapper object identity. Playwright
      // may expose different Frame wrappers for the request and Page accessors;
      // the top-level document is reliably identified by having no parent frame.
      isMainFrameRequest = requestFrame.parentFrame() === null;
      mainDocumentNavigation = request.isNavigationRequest()
        && request.resourceType() === 'document'
        && isMainFrameRequest;
    } catch { /* detached-frame and service-worker requests are not main navigation */ }

    if (mainDocumentNavigation) advanceDocumentEpoch(request.url());

    // While a full reload is in flight, late requests from the outgoing
    // document must not be attributed to the incoming document—even when both
    // documents have the same pathname and query string.
    if (ledger.navigationPending && !mainDocumentNavigation) {
      try { ledger.requestEpochs.set(request, Math.max(0, ledger.epoch - 1)); } catch { /* request wrapper unavailable */ }
      return;
    }

    // Browser lifecycle events from a document being replaced may be delivered
    // after the next document has already navigated. This applies to API fetches
    // as well as lazy chunks: API Referer headers are sometimes origin-only, but
    // Playwright still gives us the originating main-frame URL. Scope the ledger
    // to the active document so a late /ai request cannot block a subsequent
    // /help or /crm route. Child-frame requests remain tracked conservatively.
    let previousDocumentRequest = false;
    try {
      const requestUrl = new URL(request.url());
      const activeDocumentUrl = ledger.documentUrl ? new URL(ledger.documentUrl) : null;
      const sourceDocumentUrl = requestFrameUrl ? new URL(requestFrameUrl) : null;
      if (!mainDocumentNavigation && isMainFrameRequest && activeDocumentUrl && sourceDocumentUrl) {
        previousDocumentRequest = sourceDocumentUrl.origin === activeDocumentUrl.origin
          && (sourceDocumentUrl.pathname !== activeDocumentUrl.pathname
            || sourceDocumentUrl.search !== activeDocumentUrl.search);
      }

      // Fall back to the full same-origin Referer for UI scripts when a frame
      // URL is unavailable. Never infer an API's document path from an
      // origin-only cross-origin Referer.
      const isUiScript = request.resourceType() === 'script' && requestUrl.origin === uiOrigin;
      const referer = request.headers()?.referer;
      if (!previousDocumentRequest && !sourceDocumentUrl && isUiScript && !mainDocumentNavigation && referer && activeDocumentUrl) {
        const refererUrl = new URL(referer);
        previousDocumentRequest = refererUrl.origin === uiOrigin
          && activeDocumentUrl.origin === uiOrigin
          && (refererUrl.pathname !== activeDocumentUrl.pathname
            || refererUrl.search !== activeDocumentUrl.search);
      }
    } catch { /* missing or opaque frame/referer metadata retains conservative tracking */ }

    if (previousDocumentRequest) {
      try { ledger.requestEpochs.set(request, Math.max(0, ledger.epoch - 1)); } catch { /* request wrapper unavailable */ }
      return;
    }
    try { ledger.requestEpochs.set(request, ledger.epoch); } catch { /* request wrapper unavailable */ }

    try {
      const url = new URL(request.url());
      const accept = String(request.headers()?.accept || '').toLowerCase();
      if (request.resourceType() === 'eventsource'
        || accept.includes('text/event-stream')
        || url.pathname === '/api/ai/query/stream') return;

      // These two authenticated AI reads are explicitly optional UI hydration:
      // AIConversationSync bounds them with AbortController and the page remains
      // fully usable without them. Do not let them block route-idle detection.
      // Their HTTP 4xx/5xx and unexpected network failures are still collected
      // by the independent response/requestfailed listeners below.
      if (isNonBlockingOptionalAiRead(request.method(), request.url(), API_BASE_URL)) return;

      const finiteApi = url.pathname.startsWith('/api/');
      const lazyModule = request.resourceType() === 'script' && url.origin === uiOrigin;
      if (!finiteApi && !lazyModule) return;

      ledger.lastActivityAt = Date.now();
      const id = ++ledger.sequence;
      const key = identity(request);
      let initiatorFrameUrl: string | undefined;
      try { initiatorFrameUrl = request.frame().url(); } catch { /* service-worker requests have no frame */ }
      ledger.pending.set(id, {
        epoch: ledger.epoch,
        label: request.method() + ' ' + url.origin + url.pathname,
        resourceType: request.resourceType(),
        startedAt: Date.now(),
        initiatorFrameUrl,
        referer: request.headers()?.referer,
      });
      ledger.requestIds.set(request, id);
      const queue = ledger.byIdentity.get(key) || [];
      queue.push(id);
      ledger.byIdentity.set(key, queue);
    } catch { /* non-URL browser requests are outside this gate */ }
  });

  page.on('framenavigated', frame => {
    try {
      if (frame.parentFrame() === null) {
        // BrowserRouter/history.pushState navigations do not send a new document
        // request. They still end the previous route's request-drain window.
        // Cross-document navigations are already advanced by the request event;
        // the URL comparison prevents double-counting that same navigation.
        advanceDocumentEpoch(frame.url());
        ledger.navigationPending = false;
      }
    } catch { /* detached frames do not affect main-document readiness */ }
  });
  page.on('requestfinished', finishPending);
  page.on('console', m => { if (m.type() === 'error') problems.console.push(m.text()); });
  page.on('pageerror', e => problems.page.push(e.message));
  page.on('requestfailed', request => {
    finishPending(request);
    const errorText = request.failure()?.errorText || 'failed';
    let requestEpoch: number | undefined;
    try { requestEpoch = ledger.requestEpochs.get(request); } catch { /* request wrapper unavailable */ }
    const belongsToPreviousDocument = requestEpoch !== undefined && requestEpoch < ledger.epoch;
    const navigationAbort = /ERR_ABORTED|Load request cancelled/i.test(errorText);
    const failureLabel = request.method() + ' ' + request.url() + ' :: ' + errorText;

    if (isExpectedOptionalReadNavigationCancellation(request.method(), request.url(), errorText, API_BASE_URL)) {
      problems.navigationCancellations.push(failureLabel);
      return;
    }

    if (belongsToPreviousDocument) {
      if (navigationAbort) problems.navigationCancellations.push(failureLabel);
      // This request belongs to the document already replaced. Its lifecycle
      // completion must not create a false failure for the active route.
      return;
    }

    if (navigationAbort && requestEpoch !== undefined) {
      // WebKit can emit requestfailed a few milliseconds before Playwright
      // emits the replacing main-frame document request. Defer only this
      // explicit cancellation signature, then classify it by the document
      // epoch. A real cancellation without a subsequent document navigation
      // remains a hard failed-request error.
      const failedEpoch = requestEpoch;
      setTimeout(() => {
        if (ledger.epoch > failedEpoch) problems.navigationCancellations.push(failureLabel);
        else problems.requests.push(failureLabel);
      }, 75);
      return;
    }

    problems.requests.push(failureLabel);
  });
  page.on('response', response => {
    const status = response.status();
    const request = response.request();
    let responseBelongsToPreviousDocument = false;
    try {
      const requestEpoch = ledger.requestEpochs.get(request);
      responseBelongsToPreviousDocument = requestEpoch !== undefined && requestEpoch < ledger.epoch;
      const id = ledger.requestIds.get(request);
      const pending = id === undefined ? undefined : ledger.pending.get(id);
      if (!responseBelongsToPreviousDocument && pending?.epoch === ledger.epoch) {
        pending.responseStatus = status;
        pending.responseContentType = response.headers()['content-type'] || undefined;
        pending.responseAt = Date.now();
        ledger.lastActivityAt = Date.now();
      }
    } catch { /* response metadata is diagnostic only; request assertions remain separate */ }

    if (responseBelongsToPreviousDocument) return;
    if (status >= 400) {
      try {
        const url = new URL(response.url());
        if (url.pathname.startsWith('/api/')) {
          problems.http.push(status + ' ' + request.method() + ' ' + url.pathname);
        }
      } catch { /* non-URL browser responses are outside this gate */ }
    }
    if (status >= 500) problems.server.push(status + ' ' + request.method() + ' ' + response.url());

  });
  return problems;
}

async function shellAudit(page: Page, role: Role, route: string) {
  const result=await page.evaluate(()=>{
    const visible=(el:Element)=>{const h=el as HTMLElement,r=h.getBoundingClientRect(),s=getComputedStyle(h);return r.width>0&&r.height>0&&r.right>0&&r.left<innerWidth&&s.display!=='none'&&s.visibility!=='hidden'};
    const accessibleName=(el:Element)=>{
      const h=el as HTMLElement;
      const labelledBy=(h.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean).map(id=>document.getElementById(id)?.textContent||'').join(' ');
      const labels='labels' in h?Array.from((h as HTMLInputElement).labels||[]).map(label=>label.textContent||'').join(' '):'';
      return (h.getAttribute('aria-label')||labelledBy||labels||h.getAttribute('title')||h.getAttribute('placeholder')||h.innerText||'').replace(/\s+/g,' ').trim();
    };
    const controls=Array.from(document.querySelectorAll('button,a,input,select,textarea,[role="button"],[role="tab"],[role="menuitem"]')).filter(visible).map(el=>{
      const h=el as HTMLElement,r=h.getBoundingClientRect(),input=h as HTMLInputElement;
      const labelRects=input instanceof HTMLInputElement&&['checkbox','radio'].includes(input.type)?Array.from(input.labels||[]).map(label=>label.getBoundingClientRect()):[];
      const target=labelRects.find(rect=>rect.width>=36&&rect.height>=36)||r;
      return{name:accessibleName(el),w:target.width,h:target.height,disabled:(h as HTMLButtonElement).disabled};
    });
    const clipped=Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,button,a,[role="button"],[role="tab"]')).filter(visible).map(el=>{const h=el as HTMLElement;return{name:(h.innerText||'').trim(),sw:h.scrollWidth,cw:h.clientWidth}}).filter(x=>x.name&&x.sw>x.cw+2);
    const shellText=Array.from(document.querySelectorAll('header,aside,nav,[role="banner"],[role="navigation"],[role="complementary"],[data-testid="workspace-switcher-trigger"],[data-testid="workspace-switcher-menu"]')).filter(visible).map(el=>((el as HTMLElement).innerText||el.textContent||'').replace(/\\s+/g,' ').trim()).filter(Boolean).join(' ');
    return{text:document.body.innerText,shellText,scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,bodyWidth:document.body.scrollWidth,controls,clipped,headings:Array.from(document.querySelectorAll('h1,h2')).filter(visible).map(x=>(x.textContent||'').trim()).filter(Boolean)};
  });
  expect(/Application error|ChunkLoadError|Failed to fetch dynamically imported module|Something went wrong/i.test(result.text),role.id+' '+route+': application error').toBeFalsy();
  expect(result.scrollWidth,role.id+' '+route+': document overflow').toBeLessThanOrEqual(result.clientWidth+2);
  expect(result.bodyWidth,role.id+' '+route+': body overflow').toBeLessThanOrEqual(result.clientWidth+2);
  expect(result.clipped,role.id+' '+route+': clipped text').toEqual([]);
  expect(result.controls.filter(x=>x.w<36||x.h<36),role.id+' '+route+': undersized controls '+JSON.stringify(result.controls.filter(x=>x.w<36||x.h<36))).toEqual([]);
  expect(result.controls.filter(x=>!x.name),role.id+' '+route+': unnamed controls').toEqual([]);
  for(const forbidden of role.mustNotContain) expect(result.shellText,role.id+' '+route+': forbidden role/workspace context visible').not.toMatch(forbidden);
}

async function inspectVisualSemantics(page: Page, role: Role, route: string) {
  const result = await page.evaluate(() => {
    const visible = (el: Element) => {
      const h = el as HTMLElement, r = h.getBoundingClientRect(), s = getComputedStyle(h);
      return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
    };
    const text = (el: Element) => (el.textContent || '').replace(/\\s+/g, ' ').trim();
    const accessibleName = (el: Element) => {
      const h = el as HTMLElement;
      const labelledBy = (h.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent || '').join(' ');
      const labels = 'labels' in h ? Array.from((h as HTMLInputElement).labels || []).map(label => label.textContent || '').join(' ') : '';
      return (h.getAttribute('aria-label') || labelledBy || labels || h.getAttribute('title') || h.getAttribute('placeholder') || text(el)).trim();
    };
    const interactive = Array.from(document.querySelectorAll('button,a,[role="button"],[role="tab"],[role="menuitem"],input,select,textarea')).filter(visible);
    const headings = Array.from(document.querySelectorAll('h1,h2,h3')).filter(visible).map(text).filter(Boolean);
    const iconOnly = interactive.filter(el => !text(el) && !accessibleName(el));
    const suspicious = Array.from(document.querySelectorAll('[class*="truncate"],[class*="line-clamp"],[class*="ellipsis"]')).filter(visible)
      .map(el => ({text:text(el), rect:(el as HTMLElement).getBoundingClientRect().toJSON()}))
      .filter(x => x.text.length > 0);
    const duplicateLabels = Array.from(document.querySelectorAll('button,a,[role="button"],label')).filter(visible).map(text).filter(Boolean);
    const duplicates = duplicateLabels.filter((v,i,a)=>a.indexOf(v)!==i).slice(0,20);
    return {
      headings,
      iconOnly: iconOnly.length,
      suspicious,
      viewport: {w:innerWidth,h:innerHeight},
      visibleTextLength: text(document.body).length,
      fixedOverlays: Array.from(document.querySelectorAll('[class*="fixed"],[class*="sticky"]')).filter(visible).length,
      duplicates,
      semanticRegions: Array.from(document.querySelectorAll('main,nav,section,[role="main"],[role="navigation"],[role="region"],[role="heading"]')).filter(visible).length
    };
  });
  expect(result.visibleTextLength, role.id + ' ' + route + ': screen is effectively empty').toBeGreaterThan(20);
  expect(result.iconOnly, role.id + ' ' + route + ': unexplained icon-only controls').toBe(0);
  const hasSemanticHierarchy = result.headings.length > 0 || result.semanticRegions > 0;
  expect(hasSemanticHierarchy, role.id + ' ' + route + ': no visible semantic information hierarchy').toBeTruthy();
}

async function inspectDialogsAndMenus(page: Page, role: Role, route: string) {
  const dialogCount = await page.locator('[role="dialog"]:visible, [aria-modal="true"]:visible').count();
  const menuCount = await page.locator('[role="menu"]:visible, [role="listbox"]:visible').count();
  const issues = await page.evaluate(() => {
    const visible = (el: Element) => {
      const h = el as HTMLElement, r = h.getBoundingClientRect(), s = getComputedStyle(h);
      return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
    };
    const isNamed = (el: Element) => {
      const h = el as HTMLElement;
      const labelledBy = (h.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent || '').join(' ');
      const labels = 'labels' in h ? Array.from((h as HTMLInputElement).labels || []).map(label => label.textContent || '').join(' ') : '';
      return Boolean((h.getAttribute('aria-label') || labelledBy || labels || h.getAttribute('title') || h.getAttribute('placeholder') || h.innerText || '').trim());
    };
    const overlays = Array.from(document.querySelectorAll('[role="dialog"],[aria-modal="true"],[role="menu"],[role="listbox"]')).filter(visible);
    return overlays.map(el => {
      const h = el as HTMLElement, r = h.getBoundingClientRect();
      const text = (h.innerText || '').trim();
      const hasClose = Array.from(h.querySelectorAll('button')).filter(visible).some((button) => {
        const control = button as HTMLButtonElement;
        const name = [
          control.getAttribute('aria-label'),
          control.getAttribute('title'),
          control.innerText,
        ].filter(Boolean).join(' ').replace(/\\s+/g, ' ').trim();
        return /close|dismiss|cancel|later|skip|finish|закрыть|закрыва|отмена|позже|отложить|пропустить|завершить/i.test(name);
      });
      const interactive = Array.from(h.querySelectorAll('button,a,input,select,textarea,[role="button"],[role="option"],[role="menuitem"]')).filter(visible);
      const style = getComputedStyle(h);
      const horizontalOverflow = h.scrollWidth > h.clientWidth + 2 && !['auto', 'scroll'].includes(style.overflowX);
      const verticalOverflow = h.scrollHeight > h.clientHeight + 2 && !['auto', 'scroll'].includes(style.overflowY);
      return {
        role: h.getAttribute('role'),
        width: r.width, height: r.height, text,
        hasHeading: !!h.querySelector('h1,h2,h3,h4,h5,h6,[role="heading"]'),
        hasClose,
        interactive: interactive.length,
        unnamed: interactive.filter(x => !isNamed(x)).length,
        overflow: horizontalOverflow || verticalOverflow
      };
    });
  });
  for (const overlay of issues) {
    expect(overlay.text, role.id + ' ' + route + ': empty overlay').not.toBe('');
    expect(overlay.hasHeading || overlay.role === 'listbox' || overlay.role === 'menu', role.id + ' ' + route + ': modal/menu has no semantic heading').toBeTruthy();
    expect(overlay.unnamed, role.id + ' ' + route + ': unnamed overlay controls').toBe(0);
    expect(overlay.overflow, role.id + ' ' + route + ': modal/menu overflow').toBeFalsy();
    if (overlay.role === 'dialog') expect(overlay.hasClose, role.id + ' ' + route + ': dialog has no close control').toBeTruthy();
  }
  // Verify Escape closes an actually open overlay without navigating away.
  if (dialogCount || menuCount) {
    const before = page.url();
    await page.keyboard.press('Escape');
    await expect(
      page.locator('[role="dialog"]:visible,[aria-modal="true"]:visible,[role="menu"]:visible,[role="listbox"]:visible'),
      role.id + ' ' + route + ': Escape did not close overlay',
    ).toHaveCount(0, { timeout: 5000 });
    expect(page.url(), role.id + ' ' + route + ': Escape unexpectedly navigated').toBe(before);
  }
}

async function inspectForms(page: Page, role: Role, route: string) {
  const issues=await page.locator('form:visible').evaluateAll(forms=>forms.flatMap(form=>Array.from(form.querySelectorAll('input,select,textarea')).map(el=>{
    const h=el as HTMLInputElement;
    const explicitLabel=h.id?document.querySelector('label[for="'+h.id+'"]')?.textContent||'':'';
    const associatedLabels='labels' in h?Array.from(h.labels||[]).map(label=>label.textContent||'').join(' '):'';
    const label=(explicitLabel||associatedLabels).trim();
    return {type:h.type,name:h.name,aria:h.getAttribute('aria-label'),placeholder:h.getAttribute('placeholder'),required:h.required,label};
  })).filter(x=>!x.name&&!x.aria&&!x.placeholder&&!x.label&&x.type!=='hidden'));
  expect(issues,role.id+' '+route+': form controls without identification').toEqual([]);
}

async function discoverRoutes(page: Page): Promise<string[]> {
  // Read immediately on stable screens. A fixed pre-read wait on every route
  // multiplied the exhaustive role matrix even when the first read worked.
  // Delay only after an SPA transition invalidates the current execution context.
  for (const delay of [0, 100, 250, 500]) {
    if (delay > 0) await page.waitForTimeout(delay);
    try {
      const hrefs = await page.locator('a[href]').evaluateAll(as =>
        as.map(a => (a as HTMLAnchorElement).href).filter(h => h.startsWith(location.origin)),
      );
      return [...new Set(hrefs.map(h => {
        const u = new URL(h);
        return u.pathname + u.search;
      }))].filter(r => !/\/sign\/|\/plan\/|\/book\//.test(r));
    } catch (error) {
      if (!/Execution context was destroyed|Target page, context or browser has been closed/i.test(String(error))) throw error;
    }
  }
  return [];
}

async function waitForRouteReady(page: Page, role: Role, route: string) {
  try {
    // Wait for meaningful rendered content and for the full-screen auth/loading
    // skeleton to disappear. A fixed 300ms sleep per route cost several minutes
    // across the exhaustive role matrix without proving that the route was ready.
    await page.waitForFunction(() => {
      const root = document.getElementById('root');
      if (!root) return false;
      const text = (root.innerText || '').trim();
      if (text.length < 20) return false;
      const hasFullscreenSpinner = Array.from(root.children).some((child) => {
        const element = child as HTMLElement;
        const rect = element.getBoundingClientRect();
        const spinner = element.querySelector('.animate-spin');
        return Boolean(spinner)
          && rect.width >= window.innerWidth * 0.85
          && rect.height >= window.innerHeight * 0.75
          && element.innerText.trim().length < 20;
      });
      return !hasFullscreenSpinner;
    }, undefined, { timeout: 10000 });
  } catch (error) {
    throw new Error(role.id + ' ' + route + ': page did not reach stable rendered content: ' + String(error));
  }
}

function normalizedRouteLocation(value: string): string {
  const url = new URL(value, BASE_URL);
  const entries = [...url.searchParams.entries()].sort(([leftKey, leftValue], [rightKey, rightValue]) =>
    leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue),
  );
  const query = new URLSearchParams(entries).toString();
  return url.pathname + (query ? '?' + query : '');
}

/** Documented route aliases: a successful render is not proof of the intended destination. */
function expectedFinalRouteLocation(role: Role, route: string): string {
  const requested = new URL(route, BASE_URL);

  if (requested.pathname === '/medical-lab/settings' || requested.pathname === '/dental-lab/settings') {
    return '/diagnostics/settings';
  }

  if (requested.pathname === '/medical-lab/results' && role.id === 'medical-lab-owner') {
    return '/diagnostics/lab?queue=quality&workspace=medical-lab';
  }

  // Result access is scoped by the active partner menu, not by a global
  // page grant inherited from the account. Diagnostic management/radiology/
  // quality roles keep the result list; reception operators return to intake.
  // Laboratory roles return to their own operational queue because their
  // results/validation work is exposed from the lab pipeline, not this clinic
  // result-list screen.
  if (requested.pathname === '/diagnostics/results') {
    if (role.family === 'medical-lab') return '/diagnostics/lab?workspace=medical-lab';
    if (role.family === 'dental-lab') {
      return role.id === 'dental-technician'
        ? '/diagnostics/lab?tab=priority&workspace=dental-lab'
        : '/diagnostics/lab?workspace=dental-lab';
    }
    if (['diagnostic-operator', 'diagnostic-reception'].includes(role.id)) {
      return '/diagnostics/center?tab=worklist';
    }
  }

  return normalizedRouteLocation(requested.href);
}

async function assertCashierPriceGuards(page: Page, role: Role, route: string) {
  const unpricedRows = page.getByTestId('unpaid-appointment-row').filter({ hasText: 'Цена не указана' });
  for (let index = 0; index < await unpricedRows.count(); index += 1) {
    await expect(
      unpricedRows.nth(index).getByRole('button', { name: 'Оплата недоступна: цена не указана' }),
      role.id + ' ' + route + ': cashier enabled payment for an appointment without a price',
    ).toBeDisabled();
  }
}

async function assertMobileTabScrollAffordance(page: Page, role: Role, route: string) {
  const overflowingTablists = await page.locator('[role="tablist"]').evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const scroller = element.parentElement as HTMLElement | null;
      if (!scroller || scroller.scrollWidth <= scroller.clientWidth + 2) return [];
      return [{ index }];
    }),
  );
  if (overflowingTablists.length === 0) return;

  const tablist = page.getByRole('tablist').nth(overflowingTablists[0].index);
  const scrollWrapper = tablist.locator('xpath=../..');
  const rightHint = scrollWrapper.getByTestId('tabs-scroll-hint-right');
  const leftHint = scrollWrapper.getByTestId('tabs-scroll-hint-left');

  await expect(tablist, role.id + ' ' + route + ': overflowing tabs need an announced horizontal-scroll affordance')
    .toHaveAttribute('aria-label', /горизонтальную прокрутку/i);
  await expect(rightHint, role.id + ' ' + route + ': right scroll hint missing at the start').toBeVisible();

  await tablist.evaluate((element) => {
    const scroller = element.parentElement as HTMLElement;
    scroller.scrollLeft = scroller.scrollWidth;
  });
  await expect(leftHint, role.id + ' ' + route + ': left scroll hint missing after horizontal navigation').toBeVisible();
  await expect(rightHint, role.id + ' ' + route + ': right hint should disappear at the end').toBeHidden();
}

async function auditRoute(page: Page, role: Role, route: string, shouldBeAllowed: boolean) {
  const expectedPath = new URL(BASE_URL + route).pathname;
  const routeUrl = new URL(route, BASE_URL);
  const restrictedPatientDeepLink = shouldBeAllowed
    && routeUrl.pathname === '/crm/patients'
    && routeUrl.searchParams.has('patient')
    && !role.pages.includes('medical-card');
  const restrictedPatientReads: string[] = [];
  const captureRestrictedPatientRead = (request: any) => {
    const segments = new URL(request.url()).pathname.split('/').filter(Boolean);
    const patientDetail = segments[0] === 'api' && segments[1] === 'patients'
      && segments.length === 3 && segments[2] !== 'lookup';
    const patientSubresource = segments[0] === 'api' && segments[1] === 'patients'
      && segments.length === 4 && ['summary', 'history', 'images', 'treatment-plan', 'audit'].includes(segments[3]);
    const medicalSubresource = segments[0] === 'api' && segments[1] === 'medical'
      && ['cards', 'images'].includes(segments[2]) && segments.length === 4;
    if (patientDetail || patientSubresource || medicalSubresource) {
      restrictedPatientReads.push(request.method() + ' /' + segments.join('/'));
    }
  };
  if (restrictedPatientDeepLink) page.on('request', captureRestrictedPatientRead);
  await navigateWithDocumentBoundary(page, BASE_URL + route, { waitUntil: 'domcontentloaded', timeout: 30000 });
  let current = new URL(page.url());

  if (!shouldBeAllowed) {
    // Do not guess at auth-hydration timing. Wait until the protected path actually
    // changes; a route that remains open fails with a bounded, explicit diagnostic.
    await expect.poll(() => new URL(page.url()).pathname, {
      timeout: 5000,
      intervals: [50, 100, 250, 500],
      message: role.id + ' ' + route + ': forbidden route did not redirect away from protected path',
    }).not.toBe(expectedPath);
    current = new URL(page.url());
    expect(current.pathname, role.id + ' ' + route + ': forbidden route stayed open').not.toBe(expectedPath);
    // No protected page rendered. Do not drain background requests from the
    // old shell after a successful authorization redirect.
    return;
  }

  // Only inspect DOM after access policy has confirmed the route is allowed.
  await waitForRouteReady(page, role, route);
  // Finance is a lazy-loaded route alias into the Admin shell; wait for its
  // redirect/chunks to settle before the next full-document navigation.
  if (role.id === 'superadmin' && route === '/platform-finance') {
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  }
  current = new URL(page.url());

  if (current.pathname === '/login') {
    await login(page, role.email);
    await navigateWithDocumentBoundary(page, BASE_URL + route, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitForRouteReady(page, role, route);
    current = new URL(page.url());
  }
  await waitForRouteActivity(page, role.id, route);
  if (route === '/employer?section=candidates') {
    await expect(
      page.locator('#employer-candidate-market'),
      role.id + ': candidate market deep link did not render its destination',
    ).toHaveCount(1);
  }

  // DOM content, route policy and visual semantics are asserted live in-browser. Do not
  // persist full HTML/text for every passing route: this checkpoint uploads role evidence
  // even on success, and duplicate snapshots add volume without increasing test coverage.
  // Failed retries retain the browser DOM in Playwright traces, which are uploaded on failure.
  expect(current.pathname, role.id + ' ' + route + ': allowed route redirected unexpectedly').not.toBe('/login');
  if (['/diagnostics/results', '/diagnostics/settings', '/medical-lab/results', '/medical-lab/settings', '/dental-lab/settings'].includes(routeUrl.pathname)) {
    const expectedFinalLocation = expectedFinalRouteLocation(role, route);
    await expect.poll(
      () => normalizedRouteLocation(page.url()),
      {
        timeout: 7000,
        intervals: [50, 100, 250, 500, 1000],
        message: role.id + ' ' + route + ': route authorization did not settle on its declared destination',
      },
    ).toBe(expectedFinalLocation);
    current = new URL(page.url());
  }
  if (routeUrl.pathname === '/diagnostics/results' && current.pathname === '/diagnostics/results') {
    await expect(
      page.getByRole('heading', { name: 'Результаты исследований' }),
      role.id + ' ' + route + ': authorized results route did not render the results screen',
    ).toBeVisible();
  }

  if (routeUrl.pathname === '/medical-lab/results' && role.id === 'medical-lab-owner') {
    await expect(
      page.getByRole('button', { name: /Контроль качества/ }),
      role.id + ' ' + route + ': results deep link did not activate the quality-control queue',
    ).toHaveAttribute('aria-pressed', 'true');
  }

  if (
    ['/diagnostics/settings', '/medical-lab/settings', '/dental-lab/settings'].includes(routeUrl.pathname) &&
    ['diagnostic', 'medical-lab', 'dental-lab'].includes(role.family)
  ) {
    await expect(
      page.getByRole('heading', { name: 'Профиль организации' }),
      role.id + ' ' + route + ': settings route must render organization settings, not the workspace queue',
    ).toBeVisible();
    const saveProfile = page.getByRole('button', { name: 'Сохранить профиль', exact: true });
    if (role.id.endsWith('-owner')) {
      await expect(saveProfile, role.id + ': owner must be able to save the organization profile').toBeEnabled();
    } else {
      await expect(saveProfile, role.id + ': non-owner must not be able to edit the organization profile').toBeDisabled();
    }
  }
  await shellAudit(page, role, route);
  await inspectForms(page, role, route);
  await inspectDialogsAndMenus(page, role, route);
  await inspectVisualSemantics(page, role, route);
  if (restrictedPatientDeepLink) {
    page.off('request', captureRestrictedPatientRead);
    expect(restrictedPatientReads, role.id + ' must not fetch clinical/financial data from a patient-list deep link').toEqual([]);
  }
}

test('partner context switch applies the scoped application role to the session token', async ({ page }, info) => {
  test.skip(info.project.name !== 'role-1280', 'IAM token/context contract is viewport-independent; execute once per CI run');
  const cases = [
    { email: 'diagnostic-operator@test.com', roleKey: 'diagnostic_operator', expectedRole: 'ASSISTANT' },
    { email: 'medical-lab-tech@test.com', roleKey: 'medical_lab_technician', expectedRole: 'LAB' },
    { email: 'dental-technician@test.com', roleKey: 'dental_technician', expectedRole: 'LAB' },
    { email: 'academy-owner@test.com', roleKey: 'academy_owner', expectedRole: 'STUDENT' }
  ] as const;

  for (const item of cases) {
    await login(page, item.email);
    const contextsResponse = await page.evaluate(async (apiBase) => {
      const stored = sessionStorage.getItem('dv_tokens');
      const token = stored ? JSON.parse(stored)?.access : null;
      const response = await fetch(apiBase + '/api/iam/me/contexts', {
        credentials: 'include',
        headers: token ? { Authorization: 'Bearer ' + token } : {},
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    }, API_BASE_URL);
    expect(contextsResponse.status, item.email + ': contexts endpoint failed').toBe(200);

    let target: { scopeType?: string; scopeId?: string; roleKey?: string } | undefined;
    await expect.poll(async () => {
      const response = await page.evaluate(async (apiBase) => {
        const stored = sessionStorage.getItem('dv_tokens');
        const token = stored ? JSON.parse(stored)?.access : null;
        const current = await fetch(apiBase + '/api/iam/me/contexts', {
          credentials: 'include',
          headers: token ? { Authorization: 'Bearer ' + token } : {},
        });
        return { status: current.status, body: await current.json().catch(() => ({})) };
      }, API_BASE_URL);
      if (response.status !== 200) return false;
      const contexts = response.body?.data?.contexts || [];
      target = contexts.find((context: { roleKey?: string }) =>
        String(context.roleKey || '').toLowerCase().split(',').includes(item.roleKey),
      );
      return Boolean(target);
    }, {
      timeout: 5000,
      intervals: [100, 250, 500, 1000],
      message: item.email + ': scoped partner context was not exposed by /api/iam/me/contexts',
    }).toBeTruthy();

    const switchResponse = await page.evaluate(async ({ apiBase, context }) => {
      const stored = sessionStorage.getItem('dv_tokens');
      const token = stored ? JSON.parse(stored)?.access : null;
      const response = await fetch(apiBase + '/api/iam/switch-context', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify({ scopeType: context.scopeType, scopeId: context.scopeId }),
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    }, { apiBase: API_BASE_URL, context: target });

    expect(switchResponse.status, item.email + ': context switch failed').toBe(200);
    const accessToken = switchResponse.body?.data?.accessToken;
    expect(accessToken, item.email + ': switch response has no access token').toEqual(expect.any(String));

    const payload = JSON.parse(Buffer.from(String(accessToken).split('.')[1], 'base64url').toString('utf8')) as { role?: string };
    expect(payload.role, item.email + ': switched token kept the wrong global role').toBe(item.expectedRole);
  }
});

test.describe('DentVision exhaustive role/context/browser gate',()=>{
  test.describe.configure({mode:'default',timeout:180000});

  test.afterEach(async ({ page }, info) => {
    if (!info.title.includes('every declared and discovered screen plus security boundary')) return;
    const roleId = info.title.split(':')[0];
    const dir = `${VISUAL_EVIDENCE_ROOT}/roles/${roleId}`;
    const screenshotPath = `${dir}/${info.project.name}.png`;
    const runtimePath = `${dir}/${info.project.name}-runtime.json`;
    await fs.mkdir(dir, { recursive: true });
    if (info.status === 'skipped') {
      // A skipped viewport never logged in/rendered a role workspace. Do not
      // package its about:blank page as a white "visual" screenshot.
      await fs.rm(screenshotPath, { force: true });
      await fs.writeFile(runtimePath, JSON.stringify({
        testStatus: info.status,
        screenshotCaptured: false,
        evidenceNote: 'Intentionally skipped in the role gate; covered by the Visual Agent/Mobile Design viewport matrix.',
      }, null, 2), 'utf8');
      return;
    }
    if (info.status !== 'passed') {
      // Replace earlier retry evidence: never leave a stale passing/failed screenshot behind.
      await page.screenshot({ path: screenshotPath, fullPage: (page.viewportSize()?.width ?? 1280) > 430 }).catch(() => {});
      await fs.writeFile(runtimePath, JSON.stringify({ testStatus: info.status, testError: info.error?.message || null }, null, 2), 'utf8');
      return;
    }
    try { await fs.access(screenshotPath); } catch { await page.screenshot({ path: screenshotPath, fullPage: (page.viewportSize()?.width ?? 1280) > 430 }).catch(() => {}); }
    try { await fs.access(runtimePath); } catch { await fs.writeFile(runtimePath, JSON.stringify({ testStatus: info.status, testError: info.error?.message || null }, null, 2), 'utf8'); }
  });

  const ROLE_ACCEPTANCE_PROJECTS = new Set(['role-1280', 'role-tablet-820', 'role-mobile']);
  for(const role of ROLES){
    test(role.id+': every declared and discovered screen plus security boundary',async({page},info)=>{
      test.skip(
        !ROLE_ACCEPTANCE_PROJECTS.has(info.project.name),
        'Canonical role/route acceptance runs on desktop 1280, tablet 820 and mobile 390; Visual Agent and Mobile Design cover the additional desktop, mobile and WebKit viewports.',
      );
      const problems=collectors(page);
      // The seeded E2E account may have completed onboarding in a previous
      // suite. Clear only this isolated test user's progress before taking the
      // first-login screenshot; never touch another user's workspace state.
      await resetE2EOnboardingProgress(role.email);
      await login(page,role.email);
      const hasPartnerWorkspace = ['academy', 'supplier', 'employer', 'diagnostic', 'medical-lab', 'dental-lab'].includes(role.family);
      if (hasPartnerWorkspace) {
        // The base Student/legacy context can have its own welcome layer. Close
        // that layer before selecting the real organization-scoped workspace.
        await captureFreshRoleWelcome(page, role, info.project.name + '-base-context');
      }
      await activatePartnerWorkspace(page, role);
      if (role.id !== 'patient') {
        await captureFreshRoleWelcome(page, role, info.project.name);
      }
      if (role.id === 'patient') await acceptPatientPortalConsents(page);
      await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
        timeout: 10000,
        message: role.id + ': authenticated entry screen did not render',
      }).toMatch(/.{20,}/s);
      expect(new URL(page.url()).pathname, role.id + ': entry route unexpectedly returned to login').not.toBe('/login');
      expect(role.entry.test(page.url()),role.id+': incorrect post-login workspace '+page.url()).toBeTruthy();
      // Workspace context is fetched asynchronously. Wait for the visible role identity
      // rather than snapshotting the header before WorkspaceSwitcher has hydrated.
      await expect.poll(() => page.evaluate(() => {
        const switcher = document.querySelector('[data-testid="workspace-switcher-trigger"]');
        const fallback = document.querySelector('[data-testid="workspace-role-indicator"]');
        return (document.body?.innerText || '') + ' '
          + (switcher?.getAttribute('aria-label') || '')
          + ' ' + (fallback?.textContent || '');
      }), {
        timeout: 12000,
        intervals: [100, 250, 500, 1000],
        message: role.id + ': role identity was not rendered after workspace context resolution',
      }).toContain(role.label);
      const identitySurface = await page.evaluate(() => {
        const body = document.body?.innerText || '';
        const accessible = Array.from(document.querySelectorAll('[title],[aria-label]'))
          .filter(el => {
            const h = el as HTMLElement;
            const r = h.getBoundingClientRect();
            const s = getComputedStyle(h);
            return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
          })
          .map(el => el.getAttribute('title') || el.getAttribute('aria-label') || '')
          .join(' ');
        return body + ' ' + accessible;
      });
      expect(identitySurface,role.id+': role identity is missing on workspace entry').toContain(role.label);

      if (info.project.name !== 'role-1280') {
        // Authorization over every declared/discovered route runs once at role-1280.
        // Other projects retain role-specific responsive audits over critical journeys
        // and still emit the per-role/per-viewport PNG required by the release manifest.
        for (const route of RESPONSIVE_ROUTES_BY_ROLE[role.id] || []) {
          const routePageId = pageId(route, role);
          const explicitlyPublicPortal = role.id === 'patient' && new URL(route, BASE_URL).pathname === '/patient-portal';
          if (!routePageId && !explicitlyPublicPortal) continue;
          if (routePageId && !role.pages.includes(routePageId)) continue;

          await navigateWithDocumentBoundary(page, BASE_URL + route, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
            timeout: 10000,
            message: role.id + ' ' + route + ': responsive critical screen did not render',
          }).toMatch(/.{20,}/s);
          // Await the exact API and web-font requests started by this route.
          // A timeout is a hard failure with the still-pending request paths.
          await waitForRouteActivity(page, role.id, route);
          expect(new URL(page.url()).pathname, role.id + ' ' + route + ': responsive allowed screen redirected to login').not.toBe('/login');
          await shellAudit(page, role, route);
          await inspectForms(page, role, route);
          await inspectDialogsAndMenus(page, role, route);
          await inspectVisualSemantics(page, role, route);
          if (['/patient-portal', '/crm/cashier', '/diagnostics/lab'].includes(new URL(route, BASE_URL).pathname)) {
            await assertMobileTabScrollAffordance(page, role, route);
          }
          if (new URL(route, BASE_URL).pathname === '/crm/cashier') {
            await assertCashierPriceGuards(page, role, route);
          }

          if (
            role.id === 'dental-lab-owner'
            && info.project.name === 'mobile-390'
            && new URL(route, BASE_URL).pathname === '/diagnostics/lab'
          ) {
            const openMenu = page.getByRole('button', { name: 'Открыть меню' });
            await expect(openMenu, 'dental lab mobile drawer opener missing').toBeVisible();
            await openMenu.click();

            const drawer = page.getByTestId('ecosystem-sidebar');
            await expect(drawer, 'dental lab navigation drawer did not open').toHaveAttribute('data-mobile-open', 'true');
            await expect(
              drawer.getByRole('link', { name: 'DentVision AI', exact: true }),
              'mobile drawer must not duplicate the fixed AI destination',
            ).toHaveCount(0);
            for (const groupLabel of ['Контроль качества', 'Управление лабораторией', 'Выдача и доставка', 'Финансы']) {
              const group = drawer.getByRole('button', { name: groupLabel, exact: true });
              await expect(group, 'mobile drawer group missing: ' + groupLabel).toBeVisible();
              await group.click();
            }

            await expect(
              drawer.getByRole('link', { name: 'Производственная доска', exact: true }),
              'mobile drawer must expose the production-board route',
            ).toBeVisible();

            const expectedWorkflows = [
              'Мои приоритетные задачи', 'Материалы', 'Очередь QC',
              'Команда и назначения', 'Услуги и цены', 'Отправка и выдача', 'Счета и выплаты',
            ];
            for (const label of expectedWorkflows) {
              await expect(
                drawer.getByRole('link', { name: label, exact: true }),
                'mobile drawer must expose owner workflow: ' + label,
              ).toBeVisible();
            }

            await drawer.getByRole('link', { name: 'Материалы', exact: true }).click();
            await expect.poll(() => {
              const current = new URL(page.url());
              return current.pathname + current.search;
            }, {
              timeout: 10000,
              message: 'dental lab mobile drawer did not navigate to materials',
            }).toBe('/diagnostics/lab?workspace=dental-lab&tab=materials');

            await page.goBack({ waitUntil: 'domcontentloaded', timeout: 30000 });
            await expect.poll(() => {
              const current = new URL(page.url());
              return current.pathname + current.search;
            }, {
              timeout: 10000,
              message: 'browser back did not restore the dental lab home route',
            }).toBe('/diagnostics/lab?workspace=dental-lab');
          }

          // Shared route-level DOM/text snapshots are written by the exhaustive role-1280 matrix.
          // Viewport projects retain their independent screenshot and runtime evidence.
        }

        await navigateWithDocumentBoundary(page, BASE_URL + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
        await waitForRouteActivity(page, role.id, '/');
        const storage = await page.evaluate(() => ({ localStorage: Object.keys(localStorage), sessionStorage: Object.keys(sessionStorage) }));
        expect(JSON.stringify(storage)).not.toMatch(/password/i);
        const token = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => /token|auth/i.test(k)).map(([,v]) => String(v)).join(' '));
        expect(token).not.toMatch(/Test1234!/i);
        expect(problems.console, role.id + ': console errors in responsive journeys\nHTTP responses: ' + problems.http.slice(-20).join('\n')).toEqual([]);
        expect(problems.page, role.id + ': page errors in responsive journeys').toEqual([]);
        expect(problems.requests, role.id + ': failed requests in responsive journeys').toEqual([]);
        expect(problems.server, role.id + ': HTTP 5xx in responsive journeys').toEqual([]);
        await page.screenshot({ path: `${VISUAL_EVIDENCE_ROOT}/roles/${role.id}/${info.project.name}.png`, fullPage: (page.viewportSize()?.width ?? 1280) > 430 });
        await fs.writeFile(`${VISUAL_EVIDENCE_ROOT}/roles/${role.id}/${info.project.name}-runtime.json`, JSON.stringify({ console: problems.console, page: problems.page, requests: problems.requests, navigationCancellations: problems.navigationCancellations, http: problems.http, server: problems.server }, null, 2), 'utf8');
        return;
      }

      const discovered=new Set<string>();
      for(const route of ROUTES){
        const routePage = pageId(route, role);
        const allowed=PUBLIC_ROUTES.includes(route)||AUTH_COMMON_ROUTES.includes(route)||!!routePage&&role.pages.includes(routePage);
        await auditRoute(page,role,route,allowed);
        if(allowed) for(const discoveredRoute of await discoverRoutes(page)) discovered.add(discoveredRoute);
      }
      for(const route of [...discovered].filter(r=>!ROUTES.includes(r as any))){
        const routePage = pageId(route, role);
        const allowed=PUBLIC_ROUTES.includes(route)||AUTH_COMMON_ROUTES.includes(route)||!!routePage&&role.pages.includes(routePage);
        await auditRoute(page,role,route,allowed);
      }

      // Full route authorization/DOM audits remain exhaustive; history integrity is viewport-independent.
      const historyRoute = '/profile';
      await navigateWithDocumentBoundary(page, BASE_URL + historyRoute, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForRouteActivity(page, role.id, historyRoute);
      await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
        timeout: 10000, message: role.id + ': profile did not render for browser-history check',
      }).toMatch(/.{20,}/s);
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForRouteActivity(page, role.id, historyRoute + ' reload');
      await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
        timeout: 10000, message: role.id + ': profile did not render after reload',
      }).toMatch(/.{20,}/s);
      await shellAudit(page, role, historyRoute);
      await page.goBack({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await page.goForward({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      expect(new URL(page.url()).pathname, role.id + ': browser forward did not restore target route').toBe(historyRoute);
      await waitForRouteActivity(page, role.id, historyRoute + ' history-forward');
      await shellAudit(page, role, historyRoute);

      await navigateWithDocumentBoundary(page, BASE_URL+'/',{waitUntil:'domcontentloaded',timeout:30000});
      await waitForRouteActivity(page, role.id, '/');
      const storage=await page.evaluate(()=>({localStorage:Object.keys(localStorage),sessionStorage:Object.keys(sessionStorage)}));
      expect(JSON.stringify(storage)).not.toMatch(/password/i);
      const token=await page.evaluate(()=>Object.entries(localStorage).filter(([k])=>/token|auth/i.test(k)).map(([,v])=>String(v)).join(' '));
      expect(token).not.toMatch(/Test1234!/i);
      expect(problems.console,role.id+': console errors\nHTTP responses: '+problems.http.slice(-20).join('\n')).toEqual([]);
      expect(problems.page,role.id+': page errors').toEqual([]);
      expect(problems.requests,role.id+': failed requests').toEqual([]);
      expect(problems.server,role.id+': HTTP 5xx responses').toEqual([]);
      await page.screenshot({path:`${VISUAL_EVIDENCE_ROOT}/roles/${role.id}/${info.project.name}.png`,fullPage:true});
      await fs.writeFile(`${VISUAL_EVIDENCE_ROOT}/roles/${role.id}/${info.project.name}-runtime.json`, JSON.stringify({console:problems.console,page:problems.page,requests:problems.requests,navigationCancellations:problems.navigationCancellations,http:problems.http,server:problems.server}, null, 2), 'utf8');
    });
  }

  test('cross-tenant: Clinic A never exposes Clinic B identity',async({page},info)=>{
    test.skip(info.project.name !== 'role-1280', 'Tenant isolation is a data-scope contract; execute once per CI run');
    const problems=collectors(page);
    const branchInventoryRequests: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') return;
      try {
        if (new URL(request.url()).pathname === '/api/branches') branchInventoryRequests.push(request.url());
      } catch { /* ignore non-URL requests */ }
    });
    await login(page,'owner-a@test.com');
    await activateSeededClinicWorkspace(page);
    // Route changes can settle before the workspace context label is hydrated.
    // Wait for the active tenant identity before starting the isolation assertions.
    await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
      timeout: 10000,
      message: 'Clinic A workspace identity did not hydrate after login',
    }).toContain('E2E Clinic A');
    for(const route of ['/crm/patients','/crm/schedule','/crm/finance','/crm/inventory']){
      await navigateWithDocumentBoundary(page, BASE_URL+route,{waitUntil:'domcontentloaded',timeout:30000});
      await waitForRouteActivity(page, 'owner', route);
      expect(await page.locator('body').innerText()).not.toContain('E2E Clinic B');
    }
    expect(problems.console).toEqual([]);
    expect(problems.page).toEqual([]);
    expect(problems.requests).toEqual([]);
    expect(branchInventoryRequests, 'workspace switching must not fetch branch inventory until the user opens Филиалы').toEqual([]);
  });

  test('anonymous can browse a sanitized Academy course preview', async ({ page }) => {
    await page.context().clearCookies();
    const response = await page.request.get(API_BASE_URL + '/api/school/courses/e2e');
    expect([200, 404], 'course preview is public only when the catalogue item exists').toContain(response.status());
    if (response.status() === 200) {
      const payload = await response.json();
      const course = payload?.data || payload;
      expect(course).toBeTruthy();
      if (Number(course.price || 0) > 0) {
        expect(course).not.toHaveProperty('modules');
        expect(course).not.toHaveProperty('lessons');
        expect(course.fileUrl ?? null).toBeNull();
      }
    }
    await navigateWithDocumentBoundary(page, BASE_URL + '/school/course/e2e', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
      timeout: 10000, message: 'Public Academy course preview did not render',
    }).toMatch(/.{20,}/s);
    expect(new URL(page.url()).pathname).toBe('/school/course/e2e');
  });

  test('anonymous can browse public Community feed', async ({ page }, info) => {
    test.skip(info.project.name !== 'role-1280', 'Public route policy is verified once per CI run');
    await navigateWithDocumentBoundary(page, BASE_URL + '/community', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
      timeout: 10000, message: 'Public Community feed did not render for a guest',
    }).toMatch(/.{20,}/s);
    expect(new URL(page.url()).pathname, 'Public Community feed unexpectedly redirected to login').toBe('/community');
  });

  test('anonymous guest AI landing keeps clinical APIs protected', async ({ page }) => {
    await page.context().clearCookies();
    const protectedResponse = await page.request.get(API_BASE_URL + '/api/patients');
    expect([401, 403], 'guest context must not access clinical patient records').toContain(protectedResponse.status());
    await navigateWithDocumentBoundary(page, BASE_URL + '/ai', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await expect.poll(() => page.locator('body').innerText().catch(() => ''), { timeout: 10000 }).toMatch(/.{20,}/s);
    expect(new URL(page.url()).pathname, 'anonymous guest AI landing should remain available').toBe('/ai');
  });

  test('anonymous: every protected route redirects before protected content renders', async ({ page }, info) => {
    test.skip(
      info.project.name !== 'role-1280',
      'Anonymous authorization matrix is viewport-independent; execute once per CI run',
    );

    // Playwright starts each test at about:blank (an opaque origin), where
    // WebKit throws when localStorage/sessionStorage are accessed. Clear defensively
    // on every app navigation, then clear once on the real app origin before the matrix.
    await page.addInitScript(() => {
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {
        // about:blank has no storage origin; the app-origin cleanup below is authoritative.
      }
    });
    await page.context().clearCookies();
    await navigateWithDocumentBoundary(page, BASE_URL + '/login', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    for (const route of ROUTES.filter((r) => !isAnonymousPublicRoute(r) && r !== '/ai')) {
      await page.context().clearCookies();
      await navigateWithDocumentBoundary(page, BASE_URL + route, { waitUntil: 'domcontentloaded', timeout: 30000 });

      // The patient portal has a deliberate public entry: unauthenticated
      // visitors can sign in/register, but must not receive patient data.
      // Verify the real hand-off rather than misclassifying it as a protected
      // route that must redirect before the visitor can choose to authenticate.
      if (route === '/patient-portal') {
        await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
          timeout: 10000,
          message: 'anonymous patient portal authentication entry did not render',
        }).toMatch(/.{20,}/s);
        expect(new URL(page.url()).pathname, 'patient portal public entry unexpectedly redirected').toBe('/patient-portal');

        const loginAction = page.getByRole('button').first();
        await expect(loginAction, 'patient portal must expose a login action to anonymous visitors').toBeVisible({ timeout: 10000 });
        await loginAction.click();
        await expect.poll(() => new URL(page.url()).pathname, {
          timeout: 15000,
          message: 'patient portal login action did not reach login',
        }).toBe('/login');

        const loginLocation = new URL(page.url());
        expect(loginLocation.searchParams.get('portal')).toBe('patient');
        expect(loginLocation.searchParams.get('returnUrl')).toContain('/patient-portal');
        await expect(page.locator('input[type="email"]')).toBeVisible({ timeout: 10000 });
        continue;
      }

      // The auth store hydrates asynchronously after DOMContentLoaded. The guard
      // renders a skeleton during hydration; assert the eventual redirect rather
      // than treating that transient URL as protected-content exposure.
      await expect.poll(() => new URL(page.url()).pathname, {
        timeout: 15000,
        message: 'anonymous ' + route + ': protected route did not redirect after auth hydration',
      }).toBe('/login');
    }
  });
});


test.describe('Specialist partner workspace role acceptance', () => {
  test.describe.configure({ mode: 'default', timeout: 120000 });

  for (const role of SPECIALIST_PARTNER_ROLES) {
    test(role.id + ': scoped cabinet, operational menu and denied tab', async ({ page }, info) => {
      const specialistNavigationProjects = new Set(['role-1280', 'role-tablet-820', 'role-mobile']);
      test.skip(
        !specialistNavigationProjects.has(info.project.name),
        'Specialist menu acceptance runs on desktop, tablet and compact mobile; full responsive role visuals run in Visual Agent.',
      );
      const problems = collectors(page);
      await login(page, role.email);
      await activatePartnerWorkspace(page, role);
      await expect.poll(() => page.locator('body').innerText().catch(() => ''), {
        timeout: 12000,
        message: role.id + ': specialist cabinet did not render after context switch',
      }).toMatch(/.{20,}/s);
      await expect(page.getByTestId('workspace-switcher-trigger'), role.id + ': scoped role label missing')
        .toContainText(role.label);
      expect(role.entry.test(page.url()), role.id + ': wrong post-switch cabinet ' + page.url()).toBeTruthy();

      await navigateWithDocumentBoundary(page, BASE_URL + role.home, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForRouteReady(page, role, role.home);
      await waitForRouteActivity(page, role.id, role.home);
      if (role.workspaceHeading) {
        await expect(
          page.getByRole('heading', { name: role.workspaceHeading, exact: true }),
          role.id + ': real partner workspace heading missing',
        ).toBeVisible({ timeout: 10000 });
      }
      await shellAudit(page, role, role.home);
      await inspectForms(page, role, role.home);
      await inspectDialogsAndMenus(page, role, role.home);
      await inspectVisualSemantics(page, role, role.home);

      const compactMobile = info.project.name === 'role-mobile';
      if (compactMobile) {
        const openMenu = page.getByRole('button', { name: 'Открыть меню' });
        await expect(openMenu, role.id + ': mobile navigation opener missing').toBeVisible();
        await openMenu.click();
      }

      const sidebar = page.getByTestId('ecosystem-sidebar');
      await expect(sidebar, role.id + ': contextual sidebar missing').toBeVisible();
      if (compactMobile) {
        await expect(sidebar, role.id + ': mobile cabinet drawer did not open').toHaveAttribute('data-mobile-open', 'true');
        await expect(sidebar, role.id + ': mobile cabinet drawer must be announced as a dialog').toHaveAttribute('role', 'dialog');
      }
      const compactTablet = info.project.name.startsWith('role-tablet-');
      let sidebarText = '';
      if (compactTablet) {
        // The tablet rail intentionally renders icon-only links to protect workspace
        // width. Verify their accessible names, active state and discoverability
        // tooltip instead of expecting hidden text in innerText.
        const accessibleSidebarText = await sidebar.locator('a').evaluateAll((links) =>
          links.map((link) => [
            link.getAttribute('aria-label') || '',
            link.getAttribute('data-tooltip') || '',
          ].join(' ')).join('\n'),
        );
        sidebarText = accessibleSidebarText;
        const primaryLink = sidebar.getByRole('link', { name: role.primarySidebarLabel, exact: true });
        expect(accessibleSidebarText, role.id + ': role-specific primary work is missing').toContain(role.primarySidebarLabel);
        await expect(primaryLink, role.id + ': role-specific primary destination is not visible').toBeVisible();
        await expect(primaryLink, role.id + ': collapsed destination lacks an accessible tooltip label').toHaveAttribute('data-tooltip', role.primarySidebarLabel);
        await expect(primaryLink, role.id + ': primary destination is not marked active').toHaveAttribute('aria-current', 'page');
        for (const forbidden of role.forbiddenSidebarLabels || []) {
          expect(accessibleSidebarText, role.id + ': forbidden sidebar action visible: ' + forbidden).not.toContain(forbidden);
        }
      } else {
        sidebarText = await sidebar.innerText();
        expect(sidebarText, role.id + ': role-specific primary work is missing').toContain(role.primarySidebarLabel);
        for (const forbidden of role.forbiddenSidebarLabels || []) {
          expect(sidebarText, role.id + ': forbidden sidebar action visible: ' + forbidden).not.toContain(forbidden);
        }
      }

      if (compactMobile) {
        // Return from a different section through the real pinned active-workspace
        // shortcut. This is the mobile path used when the user cannot see the
        // desktop sidebar after switching between ecosystem tabs.
        await navigateWithDocumentBoundary(page, BASE_URL + '/profile', { waitUntil: 'domcontentloaded', timeout: 30000 });
        await waitForRouteActivity(page, role.id, '/profile');
        const reopenMenu = page.getByRole('button', { name: 'Открыть меню' });
        await expect(reopenMenu, role.id + ': mobile menu opener missing on profile').toBeVisible();
        await reopenMenu.click();
        const mobileDrawer = page.getByTestId('ecosystem-sidebar');
        await expect(mobileDrawer, role.id + ': profile navigation drawer did not open').toHaveAttribute('data-mobile-open', 'true');
        const returnToCabinet = mobileDrawer.getByRole('link', { name: 'Открыть рабочий кабинет' });
        await expect(returnToCabinet, role.id + ': active workspace return shortcut missing').toBeVisible();
        await returnToCabinet.click();

        const expectedHome = new URL(role.home, BASE_URL);
        await expect.poll(() => {
          const current = new URL(page.url());
          return current.pathname + current.search;
        }, {
          timeout: 10000,
          intervals: [100, 250, 500, 1000],
          message: role.id + ': active-workspace shortcut did not restore the exact cabinet home',
        }).toBe(expectedHome.pathname + expectedHome.search);
        await expect.poll(async () => {
          const drawer = page.getByTestId('ecosystem-sidebar');
          return (await drawer.count()) === 0 || (await drawer.getAttribute('data-mobile-open')) === 'false';
        }, {
          timeout: 5000,
          intervals: [100, 250, 500],
          message: role.id + ': mobile drawer remained open after returning to the active cabinet',
        }).toBe(true);
      }

      if (role.teamPath) {
        await navigateWithDocumentBoundary(page, BASE_URL + role.teamPath, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await waitForRouteReady(page, role, role.teamPath);
        await waitForRouteActivity(page, role.id, role.teamPath);
        await expect(
          page.getByRole('heading', { name: role.teamHeading || 'Сотрудники лаборатории' }),
          role.id + ': shared partner team screen missing',
        ).toBeVisible();
      }

      if (role.deniedTabPath) {
        await navigateWithDocumentBoundary(page, BASE_URL + role.deniedTabPath, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await waitForRouteReady(page, role, role.deniedTabPath);
        await waitForRouteActivity(page, role.id, role.deniedTabPath);
        const requestedTab = new URL(role.deniedTabPath, BASE_URL).searchParams.get('tab');
        await expect.poll(() => new URL(page.url()).searchParams.get('tab'), {
          timeout: 10000,
          intervals: [100, 250, 500, 1000],
          message: role.id + ': unauthorized deep-linked tab was not normalized to an allowed destination',
        }).not.toBe(requestedTab);
      }

      await navigateWithDocumentBoundary(page, BASE_URL + role.home, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForRouteReady(page, role, role.home);
      await waitForRouteActivity(page, role.id, role.home);
      const evidencePath = role.evidencePath || role.home;
      if (evidencePath !== role.home) {
        await navigateWithDocumentBoundary(page, BASE_URL + evidencePath, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await waitForRouteReady(page, role, evidencePath);
        await waitForRouteActivity(page, role.id, evidencePath);
        if (role.workspaceHeading) {
          await expect(page.getByRole('heading', { name: role.workspaceHeading, exact: true })).toBeVisible({ timeout: 10000 });
        }
      }

      const evidenceDir = path.join(VISUAL_EVIDENCE_ROOT, 'partner-specialists', role.id);
      await fs.mkdir(evidenceDir, { recursive: true });
      await page.screenshot({ path: path.join(evidenceDir, 'role-' + info.project.name + '.png'), fullPage: (page.viewportSize()?.width ?? 1280) > 430 });
      await fs.writeFile(
        path.join(evidenceDir, 'runtime-' + info.project.name + '.json'),
        JSON.stringify({ role: role.id, project: info.project.name, home: role.home, deniedTabPath: role.deniedTabPath || null, sidebarText }, null, 2),
        'utf8',
      );
      expect(problems.console, role.id + ': browser console errors; HTTP responses: ' + problems.http.join(', ')).toEqual([]);
      expect(problems.page, role.id + ': page runtime errors').toEqual([]);
      expect(problems.requests, role.id + ': failed browser requests').toEqual([]);
      expect(problems.server, role.id + ': server errors').toEqual([]);
    });
  }
});
