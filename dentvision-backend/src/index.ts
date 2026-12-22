import type { Prisma } from '@prisma/client';

import { env } from './config.js';
import prisma from './lib/prisma.js';
import { STANDARD_SUPPLIER_TAKE_RATE_BPS, STANDARD_SUPPLIER_TAKE_RATE_PERCENT } from './modules/billing/partnerEconomics.js';
import { eventBus } from './modules/events/index.js';
import { getEventOrchestrator } from './modules/ai/os/index.js';
import { startReminderCronInterval } from './jobs/reminderCron.js';
import { startSubscriptionCronInterval } from './jobs/subscriptionCron.js';
import { startSettlementCronInterval } from './jobs/settlementCron.js';
import { startBiSnapshotCronInterval } from './jobs/biSnapshotCron.js';
import { startOnCallInterval } from './jobs/patientConversationOnCall.js';
import { startAiApprovalSweeperInterval } from './jobs/aiApprovalSweeper.js';
import { startWorkflowRetryInterval } from './jobs/workflowRetry.js';
import { startRecallAgentInterval } from './jobs/recallAgent.js';
import { startPartnerEconomicsReconciliationCronInterval } from './jobs/partnerEconomicsReconciliationCron.js';
import { startPayoutReadinessCronInterval } from './jobs/payoutReadinessCron.js';
import { startPaymentReconciliationInterval } from './jobs/paymentReconciliation.js';
import { startPartnerBranchSubscriptionCronInterval } from './jobs/partnerBranchSubscriptionCron.js';
import { startMessageWorker } from './modules/ai-admin/index.js';
import { CLINICAL_CASES, LIBRARY_ITEMS } from './modules/school/academyContent.js';
import { onboardPartner } from './modules/legal/legal.service.js';
import { grantDiagnosticsAccess } from './modules/diagnostics/diagnostics.service.js';
import { uid } from './lib/helpers.js';
import { initSentry } from './lib/sentry.js';
import { PRODUCT_PRESETS } from './modules/shop/product-presets.seed.js';
import { shouldSeedE2EFixtures } from './lib/e2eSeedPolicy.js';
import { registerWebhookDispatcher } from './modules/developer/webhook.dispatcher.js';

// Sentry must be initialized before the Express app (app.ts) is loaded so that
// errors raised during route/module evaluation are attributed to the SDK.
// app.ts is therefore imported dynamically, after initSentry() has run.
initSentry();

const app = (await import('./app.js')).default;

// Activate persisted Developer API webhooks before startup workers or request handlers publish events.
registerWebhookDispatcher();

const orchestrator = getEventOrchestrator({ logLevel: 'info' });

// Legal template pack seeded at startup (idempotent by type) so agreements/NDA are
// generated on partner onboarding. Without them onboardPartner produces zero documents.
const LEGAL_SEED_TEMPLATES: Array<{ type: string; name: string; description: string; variables: string[]; content: string }> = [
  {
    type: 'SUPPLIER_AGREEMENT',
    name: 'Агентский договор с поставщиком',
    description: 'Агентский договор с поставщиками маркетплейса (стандартная комиссия 8%)',
    variables: ['SupplierName', 'SupplierBIN', 'SupplierDirector', 'SupplierDirectorDoc', 'SupplierDirectorTitle', 'SupplierAddress', 'SupplierBank', 'SupplierBIC', 'SupplierKBE', 'SupplierIBAN', 'SupplierPhone', 'SupplierEmail', 'CommissionRate', 'ContractNumber'],
    content: [
      '<h2>АГЕНТСКИЙ ДОГОВОР № {{ContractNumber}}</h2>',
      '<p>г. Алматы</p>',
      '<p><strong>DentVision</strong> (далее — «Платформа»), с одной стороны, и <strong>{{SupplierName}}</strong>, БИН {{SupplierBIN}}, в лице {{SupplierDirector}}, действующего на основании {{SupplierDirectorDoc}} ({{SupplierDirectorTitle}}), далее — «Поставщик», с другой стороны, заключили настоящий договор о нижеследующем:</p>',
      '<h3>1. Предмет договора</h3>',
      '<p>1.1. Платформа предоставляет Поставщику доступ к маркетплейсу стоматологических товаров; Поставщик размещает товары и принимает заказы через Платформу.</p>',
      '<p>1.2. Реализация товаров осуществляется от имени и по поручению Платформы в рамках агентской модели.</p>',
      '<h3>2. Комиссия Платформы</h3>',
      '<p>2.1. За услуги Платформы Поставщик уплачивает вознаграждение в размере <strong>{{CommissionRate}}%</strong> от суммы каждой продажи (далее — «Комиссия»). Комиссия является фиксированной на весь срок действия договора.</p>',
      '<p>2.2. Комиссия удерживается автоматически из выплат Поставщику по итогам каждого расчётного периода.</p>',
      '<h3>3. Обязанности сторон</h3>',
      '<p>3.1. Поставщик гарантирует актуальность остатков, сроков и цен; обрабатывает заказы в срок.</p>',
      '<p>3.2. Платформа обеспечивает работу маркетплейса, приём платежей и передачу заказов.</p>',
      '<h3>4. Реквизиты сторон</h3>',
      '<p><strong>Платформа:</strong> DentVision, г. Алматы, ул. Абая 150, офис 301.</p>',
      '<p><strong>Поставщик:</strong> {{SupplierName}}, БИН {{SupplierBIN}}, юридический адрес: {{SupplierAddress}}, телефон: {{SupplierPhone}}, e-mail: {{SupplierEmail}}, банк: {{SupplierBank}}, БИК: {{SupplierBIC}}, КБЕ: {{SupplierKBE}}, IBAN: {{SupplierIBAN}}.</p>',
      '<p>Настоящий договор вступает в силу с момента подписания и действует до момента прекращения размещения товаров на Платформе.</p>',
    ].join('\n'),
  },
  {
    type: 'NDA',
    name: 'Соглашение о конфиденциальности (NDA)',
    description: 'Двустороннее соглашение о конфиденциальности',
    variables: ['SupplierName', 'SupplierBIN', 'SupplierDirector', 'ContractNumber', 'PartnerName', 'PartnerBIN'],
    content: [
      '<h2>СОГЛАШЕНИЕ О КОНФИДЕНЦИАЛЬНОСТИ № {{ContractNumber}}</h2>',
      '<p>г. Алматы</p>',
      '<p>DentVision (далее — «Платформа») и <strong>{{SupplierName}}</strong> (БИН {{SupplierBIN}}) в лице {{SupplierDirector}} (далее — «Сторона») заключили настоящее соглашение о конфиденциальности.</p>',
      '<p><strong>1.</strong> Стороны обязуются не разглашать конфиденциальную информацию, полученную при сотрудничестве: коммерческие условия, персональные данные, сведения о клиентах, партнёрах и внутренней работе платформы.</p>',
      '<p><strong>2.</strong> Конфиденциальная информация используется исключительно в целях исполнения договора между Сторонами.</p>',
      '<p><strong>3.</strong> Обязательства сторон по настоящему соглашению действуют в течение 3 (трёх) лет после прекращения сотрудничества.</p>',
    ].join('\n'),
  },
  {
    type: 'DIAGNOSTICS_AGREEMENT',
    name: 'Договор с диагностическим центром',
    description: 'Договор услуг с диагностическими центрами + реферальная система',
    variables: ['DiagnosticsName', 'DiagnosticsBIN', 'DiagnosticsAddress', 'DiagnosticsPhone', 'DiagnosticsEmail', 'DiagnosticsIBAN', 'CommissionRate', 'ContractNumber'],
    content: [
      '<h2>ДОГОВОР ОБ ОКАЗАНИИ УСЛУГ № {{ContractNumber}}</h2>',
      '<p>г. Алматы</p>',
      '<p>DentVision (далее — «Платформа») и <strong>{{DiagnosticsName}}</strong> (БИН {{DiagnosticsBIN}}, далее — «Центр») заключили настоящий договор.</p>',
      '<h3>1. Предмет</h3>',
      '<p>1.1. Центр принимает пациентов по направлениям, сформированным в Платформе, выполняет диагностические исследования и загружает результаты.</p>',
      '<h3>2. Комиссия Платформы</h3>',
      '<p>2.1. Комиссия Платформы за реферальный поток составляет <strong>{{CommissionRate}}%</strong> от суммы оказанных услуг.</p>',
      '<p>2.2. Комиссия удерживается из выплат Центру по итогам расчётного периода.</p>',
      '<h3>3. Реквизиты Центра</h3>',
      '<p>{{DiagnosticsName}}, БИН {{DiagnosticsBIN}}, адрес: {{DiagnosticsAddress}}, телефон: {{DiagnosticsPhone}}, e-mail: {{DiagnosticsEmail}}, IBAN: {{DiagnosticsIBAN}}.</p>',
    ].join('\n'),
  },
  {
    type: 'LABORATORY_AGREEMENT',
    name: 'Договор с зуботехнической лабораторией',
    description: 'Договор об оказании услуг зуботехнической лаборатории',
    variables: ['LaboratoryName', 'LaboratoryBIN', 'LaboratoryAddress', 'LaboratoryPhone', 'LaboratoryEmail', 'LaboratoryIBAN', 'CommissionRate', 'ContractNumber'],
    content: [
      '<h2>ДОГОВОР ОБ ОКАЗАНИИ УСЛУГ № {{ContractNumber}}</h2>',
      '<p>г. Алматы</p>',
      '<p>DentVision (далее — «Платформа») и <strong>{{LaboratoryName}}</strong> (БИН {{LaboratoryBIN}}, далее — «Лаборатория») заключили настоящий договор.</p>',
      '<h3>1. Предмет</h3>',
      '<p>1.1. Лаборатория принимает заказы от клиник платформы и выполняет зуботехнические работы.</p>',
      '<h3>2. Комиссия Платформы</h3>',
      '<p>2.1. Комиссия Платформы составляет <strong>{{CommissionRate}}%</strong> от суммы выполненных заказов.</p>',
      '<h3>3. Реквизиты Лаборатории</h3>',
      '<p>{{LaboratoryName}}, БИН {{LaboratoryBIN}}, адрес: {{LaboratoryAddress}}, телефон: {{LaboratoryPhone}}, e-mail: {{LaboratoryEmail}}, IBAN: {{LaboratoryIBAN}}.</p>',
    ].join('\n'),
  },
  {
    type: 'CLINIC_AGREEMENT',
    name: 'Договор с клиникой (публичная оферта)',
    description: 'Публичная оферта для подключения клиник к платформе DentVision',
    variables: ['ClinicName', 'ClinicBIN', 'ClinicAddress', 'ClinicPhone', 'ClinicEmail', 'ClinicIBAN', 'ClinicDirectorTitle', 'ClinicLicense', 'ContractNumber'],
    content: [
      '<h2>ДОГОВОР О ПОДКЛЮЧЕНИИ К ПЛАТФОРМЕ № {{ContractNumber}}</h2>',
      '<p>г. Алматы</p>',
      '<p>DentVision (далее — «Платформа») и клиника <strong>{{ClinicName}}</strong> (БИН {{ClinicBIN}}, далее — «Клиника») заключили настоящий договор.</p>',
      '<h3>1. Предмет</h3>',
      '<p>1.1. Платформа предоставляет Клинике доступ к CRM, системе записи, финансам и маркетплейсу; лицензия на медицинскую деятельность: {{ClinicLicense}}.</p>',
      '<h3>2. Реквизиты Клиники</h3>',
      '<p>{{ClinicName}}, БИН {{ClinicBIN}}, адрес: {{ClinicAddress}}, телефон: {{ClinicPhone}}, e-mail: {{ClinicEmail}}, IBAN: {{ClinicIBAN}}, руководитель: {{ClinicDirectorTitle}}.</p>',
    ].join('\n'),
  },
  {
    type: 'LECTURER_AGREEMENT',
    name: 'Договор с лектором',
    description: 'Договор на размещение курсов и вебинаров лектором на платформе',
    variables: ['LecturerName', 'LecturerBIN', 'LecturerAddress', 'LecturerPhone', 'LecturerEmail', 'LecturerIBAN', 'CommissionRate', 'ContractNumber'],
    content: [
      '<h2>ДОГОВОР С ЛЕКТОРОМ № {{ContractNumber}}</h2>',
      '<p>г. Алматы</p>',
      '<p>DentVision (далее — «Платформа») и <strong>{{LecturerName}}</strong> (БИН {{LecturerBIN}}, далее — «Лектор») заключили настоящий договор.</p>',
      '<h3>1. Предмет</h3>',
      '<p>1.1. Лектор размещает образовательные курсы и вебинары на платформе через Academy OS; Платформа обеспечивает доступ слушателей.</p>',
      '<h3>2. Комиссия Платформы</h3>',
      '<p>2.1. Комиссия Платформы составляет <strong>{{CommissionRate}}%</strong> от стоимости проданных курсов.</p>',
      '<h3>3. Реквизиты Лектора</h3>',
      '<p>{{LecturerName}}, БИН {{LecturerBIN}}, адрес: {{LecturerAddress}}, телефон: {{LecturerPhone}}, e-mail: {{LecturerEmail}}, IBAN: {{LecturerIBAN}}.</p>',
    ].join('\n'),
  },
  {
    type: 'ACADEMY_AGREEMENT',
    name: 'Договор с учебным центром',
    description: 'Договор на размещение академии / учебного центра на платформе',
    variables: ['AcademyName', 'AcademyBIN', 'AcademyAddress', 'AcademyPhone', 'AcademyEmail', 'AcademyIBAN', 'CommissionRate', 'ContractNumber'],
    content: [
      '<h2>ДОГОВОР С УЧЕБНЫМ ЦЕНТРОМ № {{ContractNumber}}</h2>',
      '<p>г. Алматы</p>',
      '<p>DentVision (далее — «Платформа») и <strong>{{AcademyName}}</strong> (БИН {{AcademyBIN}}, далее — «Академия») заключили настоящий договор.</p>',
      '<h3>1. Предмет</h3>',
      '<p>1.1. Академия размещает программы обучения и курсы на платформе; Платформа привлекает слушателей и обеспечивает техническую инфраструктуру.</p>',
      '<h3>2. Комиссия Платформы</h3>',
      '<p>2.1. Комиссия Платформы составляет <strong>{{CommissionRate}}%</strong> от стоимости проданных курсов и программ.</p>',
      '<h3>3. Реквизиты Академии</h3>',
      '<p>{{AcademyName}}, БИН {{AcademyBIN}}, адрес: {{AcademyAddress}}, телефон: {{AcademyPhone}}, e-mail: {{AcademyEmail}}, IBAN: {{AcademyIBAN}}.</p>',
    ].join('\n'),
  },
];

const DB_RETRIES = 5;
const DB_RETRY_DELAY_MS = 5000;

async function connectDb(attempt = 1): Promise<void> {
  try {
    await prisma.$connect();
    console.log(`[DB] PostgreSQL connected (attempt ${attempt})`);
  } catch (err) {
    console.error(`[DB] Connection attempt ${attempt}/${DB_RETRIES} failed:`, err);
    if (attempt >= DB_RETRIES) {
      console.error('[DB] All connection attempts exhausted — exiting');
      process.exit(1);
    }
    console.log(`[DB] Retrying in ${DB_RETRY_DELAY_MS / 1000}s...`);
    await new Promise((r) => setTimeout(r, DB_RETRY_DELAY_MS));
    return connectDb(attempt + 1);
  }
}

// ─── One-time startup schema migrations ─────────────────────────────
// The DDL blocks below are idempotent (IF NOT EXISTS) but each one costs a
// round trip on every boot. They run exactly once and are remembered in the
// `schema_migrations` table; on later boots the gate below skips them. Data
// backfills/seeds are intentionally NOT gated — they must keep running to
// catch new rows (new centers, approved registrations, suppliers, ...).
let schemaMigrationsReady = false;
async function ensureSchemaMigrationsTable() {
  if (schemaMigrationsReady) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "schema_migrations" (
      "key" TEXT PRIMARY KEY,
      "appliedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "durationMs" INT
    )
  `);
  schemaMigrationsReady = true;
}
async function hasRunMigration(key: string): Promise<boolean> {
  await ensureSchemaMigrationsTable();
  const rows = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT COUNT(*)::int AS n FROM "schema_migrations" WHERE "key" = $1`, key,
  );
  return (rows[0]?.n ?? 0) > 0;
}
async function markMigrationDone(key: string, durationMs: number) {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "schema_migrations" ("key", "appliedAt", "durationMs") VALUES ($1, now(), $2)
     ON CONFLICT ("key") DO NOTHING`, key, durationMs,
  );
}
/**
 * Run a one-time DDL block unless it already applied on a previous boot.
 *
 * `fn` receives the transaction client and MUST issue every raw statement
 * through it (`tx.$executeRawUnsafe`, not the module-level `prisma`) — Prisma
 * raw queries run on whatever client they're called on, so a block that used
 * the global client would execute outside this transaction and defeat the
 * rollback-on-partial-failure guarantee entirely.
 */
async function runOnceMigration(key: string, label: string, fn: (tx: Prisma.TransactionClient) => Promise<void>) {
  if (await hasRunMigration(key)) {
    console.log(`[MIGRATION] ${label} — skipped (already applied)`);
    return;
  }
  const t0 = Date.now();
  try {
    // Wrap in a transaction so partial failures roll back cleanly.
    await prisma.$transaction(fn);
    await markMigrationDone(key, Date.now() - t0);
    console.log(`[MIGRATION] ${label} ready (${Date.now() - t0}ms)`);
  } catch (err) {
    console.error(`[MIGRATION] ${label} failed (will retry next boot):`, err);
    // Do NOT mark as done — the transaction rolled back, so next boot retries.
  }
}

async function main() {
  await connectDb();
  await ensureSchemaMigrationsTable();

  // Run schema migrations
  // Склад: журнал движений + правила списания по услугам и диагнозам.
  // Зеркалит prisma/migrations/20260830_inventory_rules/migration.sql.
  // Контент-планы: сохранение, правка, кэш сгенерированных картинок.
  // Зеркалит prisma/migrations/20260830_marketing_plans/migration.sql.
  await runOnceMigration('marketing_content_plans', 'Content plans & marketing assets', async (tx) => {
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "content_plans" (
      "id" TEXT NOT NULL,
      "clinicId" TEXT NOT NULL,
      "title" TEXT,
      "tone" TEXT,
      "contextSnapshot" JSONB NOT NULL,
      "deterministic" BOOLEAN NOT NULL DEFAULT false,
      "createdByUserId" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3),
      CONSTRAINT "content_plans_pkey" PRIMARY KEY ("id")
    )`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "content_plans_clinicId_createdAt_idx" ON "content_plans"("clinicId", "createdAt")`);

    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "content_ideas" (
      "id" TEXT NOT NULL,
      "planId" TEXT NOT NULL,
      "position" INTEGER NOT NULL,
      "title" TEXT NOT NULL,
      "format" TEXT NOT NULL,
      "hook" TEXT NOT NULL,
      "caption" TEXT NOT NULL,
      "hashtags" JSONB NOT NULL,
      "callToAction" TEXT NOT NULL,
      "basedOn" TEXT NOT NULL,
      "edited" BOOLEAN NOT NULL DEFAULT false,
      "coverUrl" TEXT,
      "slideUrls" JSONB,
      "imagePrompt" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3),
      CONSTRAINT "content_ideas_pkey" PRIMARY KEY ("id")
    )`);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "content_ideas_planId_position_key" ON "content_ideas"("planId", "position")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "content_ideas_planId_idx" ON "content_ideas"("planId")`);

    // Ключ содержательный: один и тот же промпт генерируется на платформе
    // один раз — картинки первыми в проекте стоят денег за штуку.
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "marketing_assets" (
      "id" TEXT NOT NULL,
      "cacheKey" TEXT NOT NULL,
      "model" TEXT NOT NULL,
      "size" TEXT NOT NULL,
      "storageUrl" TEXT NOT NULL,
      "bytes" INTEGER NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "marketing_assets_pkey" PRIMARY KEY ("id")
    )`);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "marketing_assets_cacheKey_key" ON "marketing_assets"("cacheKey")`);

    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'content_plans_clinicId_fkey') THEN
          ALTER TABLE "content_plans" ADD CONSTRAINT "content_plans_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'content_ideas_planId_fkey') THEN
          ALTER TABLE "content_ideas" ADD CONSTRAINT "content_ideas_planId_fkey" FOREIGN KEY ("planId") REFERENCES "content_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$
    `);
  });

  await runOnceMigration('inventory_deduction_rules', 'Inventory movements & deduction rules', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "sku" TEXT`);
    await tx.$executeRawUnsafe(`ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "productId" TEXT`);
    await tx.$executeRawUnsafe(`ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "expiryDate" TIMESTAMP(3)`);
    await tx.$executeRawUnsafe(`ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "autoRestock" BOOLEAN NOT NULL DEFAULT true`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "inventory_clinicId_productId_idx" ON "inventory"("clinicId", "productId")`);

    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "inventory_movements" (
      "id" TEXT NOT NULL,
      "clinicId" TEXT NOT NULL,
      "itemId" TEXT NOT NULL,
      "delta" INTEGER NOT NULL,
      "reason" TEXT NOT NULL,
      "refType" TEXT,
      "refId" TEXT,
      "note" TEXT,
      "userId" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
    )`);
    // Ключ идемпотентности: один заказ или приём не тронет позицию дважды.
    // Ручные движения держат refType/refId пустыми, а NULL-ы в Postgres не
    // равны друг другу — под ограничение они не попадают.
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "inventory_movements_refType_refId_itemId_key" ON "inventory_movements"("refType", "refId", "itemId")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "inventory_movements_clinicId_createdAt_idx" ON "inventory_movements"("clinicId", "createdAt")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "inventory_movements_itemId_createdAt_idx" ON "inventory_movements"("itemId", "createdAt")`);

    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "stock_deduction_rules" (
      "id" TEXT NOT NULL,
      "clinicId" TEXT NOT NULL,
      "scope" TEXT NOT NULL DEFAULT 'always',
      "matchKey" TEXT NOT NULL DEFAULT '',
      "label" TEXT,
      "active" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3),
      CONSTRAINT "stock_deduction_rules_pkey" PRIMARY KEY ("id")
    )`);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "stock_deduction_rules_clinicId_scope_matchKey_key" ON "stock_deduction_rules"("clinicId", "scope", "matchKey")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "stock_deduction_rules_clinicId_active_idx" ON "stock_deduction_rules"("clinicId", "active")`);

    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "stock_deduction_rule_items" (
      "id" TEXT NOT NULL,
      "ruleId" TEXT NOT NULL,
      "itemId" TEXT NOT NULL,
      "quantity" INTEGER NOT NULL DEFAULT 1,
      CONSTRAINT "stock_deduction_rule_items_pkey" PRIMARY KEY ("id")
    )`);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "stock_deduction_rule_items_ruleId_itemId_key" ON "stock_deduction_rule_items"("ruleId", "itemId")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "stock_deduction_rule_items_itemId_idx" ON "stock_deduction_rule_items"("itemId")`);

    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'inventory_movements_clinicId_fkey') THEN
          ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'inventory_movements_itemId_fkey') THEN
          ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'stock_deduction_rules_clinicId_fkey') THEN
          ALTER TABLE "stock_deduction_rules" ADD CONSTRAINT "stock_deduction_rules_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'stock_deduction_rule_items_ruleId_fkey') THEN
          ALTER TABLE "stock_deduction_rule_items" ADD CONSTRAINT "stock_deduction_rule_items_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "stock_deduction_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'stock_deduction_rule_items_itemId_fkey') THEN
          ALTER TABLE "stock_deduction_rule_items" ADD CONSTRAINT "stock_deduction_rule_items_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$
    `);
  });

  await runOnceMigration('embedding_cache_table', 'EmbeddingCache table', async (tx) => {
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "embedding_cache" (
      "id" TEXT NOT NULL,
      "hash" TEXT NOT NULL,
      "model" TEXT NOT NULL,
      "vector" DOUBLE PRECISION[] NOT NULL,
      "dimension" INTEGER NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "embedding_cache_pkey" PRIMARY KEY ("id")
    )`);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "embedding_cache_hash_key" ON "embedding_cache"("hash")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "embedding_cache_model_idx" ON "embedding_cache"("model")`);
  });

  await runOnceMigration('diagnostic_result_ai_saw_source', 'DiagnosticResult.aiSawSource column', async (tx) => {
    // Existing reports were all written without the image ever being sent, so
    // the false default is also the correct backfill.
    await tx.$executeRawUnsafe(
      `ALTER TABLE IF EXISTS "diagnostic_results" ADD COLUMN IF NOT EXISTS "aiSawSource" BOOLEAN NOT NULL DEFAULT false`,
    );
  });

  await runOnceMigration('patients_iin', 'Patient.iin column', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE IF EXISTS "patients" ADD COLUMN IF NOT EXISTS "iin" TEXT`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "patients_iin_idx" ON "patients"("iin")`);
  });

  // The IIN becomes required when a patient is created, so the platform
  // accumulates one per person by working rather than by a migration. It
  // cannot be required unconditionally — a foreign national has none, and a
  // WhatsApp booking has nobody to ask — so this records that the requirement
  // was waived on purpose. Nullable, no backfill: older rows keep it empty and
  // are flagged in the patient card instead.
  await runOnceMigration('patient_no_iin_reason', 'Patient.noIinReason column', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "noIinReason" TEXT`);
  });

  // UserRole enum may be missing SUPPORT (init_full_schema was generated before it was added)
  await runOnceMigration('userrole_support', 'UserRole SUPPORT value', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'SUPPORT'`);
  });

  // Diagnostic center subscriptions
  await runOnceMigration('center_subscriptions_table', 'Center subscription table', async (tx) => {
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "center_subscriptions" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        center_id TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'trial',
        trial_end TIMESTAMPTZ DEFAULT (now() + interval '30 days'),
        amount_monthly INT NOT NULL DEFAULT 20000,
        paid_until TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ DEFAULT now()
      )
    `);
  });

  // Перенос старой строки авто-списания в правила склада.
  // Не под флагом: функция сходится к бездействию сама — берёт только те
  // клиники, у которых строка ещё не пуста, и очищает её после переноса.
  try {
    const { migrateLegacyAutoDeduct } = await import('./modules/inventory/deductionRules.js');
    const res = await migrateLegacyAutoDeduct();
    if (res.migrated > 0) {
      console.log(`[MIGRATION] Правила списания перенесены для ${res.migrated} клиник`);
    }
    if (res.skipped.length > 0) {
      // Названия из старой строки, которым не нашлось позиции на складе.
      // Молчать нельзя: клиника считала, что они списываются.
      console.warn('[MIGRATION] Не найдены на складе:', res.skipped.join(', '));
    }
  } catch (err) {
    console.error('[MIGRATION] Перенос авто-списания не удался (не фатально):', err);
  }

  // Normalize an older bootstrap that created center_id as UUID while DiagnosticCenter.id is TEXT.
  try {
    await prisma.$executeRawUnsafe(`DO $dv$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='center_subscriptions' AND column_name='center_id'
          AND data_type='uuid'
      ) THEN
        ALTER TABLE "center_subscriptions" ALTER COLUMN "center_id" TYPE TEXT USING "center_id"::text;
      END IF;
    END $dv$;`);
  } catch (err) {
    console.error('[MIGRATION] Center subscription id type normalization failed (non-fatal):', err);
  }
  // Backfill trial subscriptions for existing centers that don't have one yet
  try {
    const res = await prisma.$executeRawUnsafe(`
      INSERT INTO "center_subscriptions" (center_id, status, trial_end)
      SELECT dc.id, 'trial', now() + interval '30 days'
      FROM "diagnostic_centers" dc
      WHERE dc.active = true
        AND NOT EXISTS (SELECT 1 FROM "center_subscriptions" cs WHERE cs.center_id = dc.id)
    `);
    console.log(`[MIGRATION] Center subscriptions backfilled for ${res} centers`);
  } catch (err) {
    console.error('[MIGRATION] Center subscription backfill failed (non-fatal):', err);
  }

  // Shared product catalog — prevent duplicate listings across suppliers
  await runOnceMigration('products_shared_id', 'Product shared_product_id column', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE IF EXISTS "products" ADD COLUMN IF NOT EXISTS "shared_product_id" TEXT`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "products_shared_idx" ON "products"("shared_product_id")`);
  });

  // Ensure marketplace tables exist (init_full_schema migration may have failed)
  if (await hasRunMigration('marketplace_iam_finance')) {
    console.log('[MIGRATION] Marketplace + IAM + Finance tables — skipped (already applied)');
  } else {
    const t0 = Date.now();
    try {
      await prisma.$transaction(async (tx) => {
      const prisma = tx;
      await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "shop_categories" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        slug TEXT UNIQUE NOT NULL,
        description TEXT,
        icon TEXT,
        image_url TEXT,
        sort_order INT DEFAULT 0,
        is_active BOOLEAN DEFAULT true,
        parent_id UUID,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "products" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        brand TEXT,
        category TEXT,
        category_id UUID,
        price INT NOT NULL DEFAULT 0,
        old_price INT,
        stock INT DEFAULT 0,
        min_stock INT DEFAULT 0,
        description TEXT,
        image_url TEXT,
        images JSONB,
        rating DOUBLE PRECISION DEFAULT 4.5,
        review_count INT DEFAULT 0,
        supplier_id UUID,
        own_brand BOOLEAN DEFAULT false,
        sku TEXT,
        unit TEXT,
        currency TEXT DEFAULT 'KZT',
        tags JSONB,
        specs JSONB,
        weight DOUBLE PRECISION,
        manufacturer TEXT,
        country TEXT,
        is_active BOOLEAN DEFAULT true,
        compatibility TEXT,
        seo_title TEXT,
        seo_description TEXT,
        video_url TEXT,
        model3d_url TEXT,
        expiry_date TIMESTAMPTZ,
        shared_product_id UUID,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "suppliers" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        kind TEXT DEFAULT 'SUPPLIER',
        status TEXT DEFAULT 'pending',
        email TEXT,
        phone TEXT,
        city TEXT,
        legal_address TEXT,
        description TEXT,
        logo TEXT,
        rating DOUBLE PRECISION DEFAULT 0,
        review_count INT DEFAULT 0,
        order_count INT DEFAULT 0,
        is_active BOOLEAN DEFAULT true,
        commission_rate INT DEFAULT 500,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "delivery_zones" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        supplier_id UUID NOT NULL,
        name TEXT NOT NULL,
        cities JSONB DEFAULT '[]',
        cost INT DEFAULT 0,
        free_from INT,
        estimated_days INT,
        created_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "orders" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        clinic_id UUID,
        user_id UUID NOT NULL,
        items JSONB DEFAULT '[]',
        status TEXT DEFAULT 'pending',
        total INT DEFAULT 0,
        meta JSONB,
        delivery_address TEXT,
        delivery_method TEXT,
        delivery_cost INT DEFAULT 0,
        payment_method TEXT,
        payment_status TEXT DEFAULT 'pending',
        recipient_name TEXT,
        recipient_phone TEXT,
        supplier_id UUID,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "favorites" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        product_id UUID NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now(),
        UNIQUE(user_id, product_id)
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "shop_reviews" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        product_id UUID NOT NULL,
        user_id UUID NOT NULL,
        rating INT NOT NULL DEFAULT 5,
        pros TEXT,
        cons TEXT,
        comment TEXT,
        images JSONB,
        is_approved BOOLEAN DEFAULT true,
        helpful_count INT DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ
      )
    `);
    // IAM / organization / person tables
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "supplier_members" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        supplier_id UUID NOT NULL,
        role TEXT DEFAULT 'owner',
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "organizations" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'CLINIC',
        "originalType" TEXT,
        "originalId" TEXT,
        "taxId" TEXT,
        logo TEXT,
        address TEXT,
        phone TEXT,
        email TEXT,
        contacts JSONB,
        settings JSONB,
        "createdAt" TIMESTAMPTZ DEFAULT now(),
        "updatedAt" TIMESTAMPTZ,
        UNIQUE("originalType", "originalId")
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "persons" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "fullName" TEXT NOT NULL,
        "personType" TEXT NOT NULL DEFAULT 'STAFF',
        organization_id UUID,
        "userId" UUID,
        phone TEXT,
        email TEXT,
        specialization TEXT,
        bio TEXT,
        avatar TEXT,
        contacts JSONB,
        "originalType" TEXT,
        "originalId" TEXT,
        "createdAt" TIMESTAMPTZ DEFAULT now(),
        "updatedAt" TIMESTAMPTZ,
        UNIQUE("originalType", "originalId")
      )
    `);
    // Normalize existing organizations/persons columns to Prisma camelCase (older DBs created snake_case)
    const columnExists = async (table: string, col: string) => {
      const rows = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
        `SELECT COUNT(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
        table, col
      );
      return (rows[0]?.n ?? 0) > 0;
    };
    const fixColumns = async (table: string, renames: Array<[string, string]>, adds: Array<[string, string]>) => {
      for (const [from, to] of renames) {
        try {
          if (await columnExists(table, from)) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "${table}" RENAME COLUMN "${from}" TO "${to}"`);
          }
        } catch (e: any) { console.warn(`[MIGRATION] rename ${table}.${from} failed:`, e?.message); }
      }
      for (const [name, ddl] of adds) {
        try {
          if (!(await columnExists(table, name))) {
            await prisma.$executeRawUnsafe(`ALTER TABLE "${table}" ADD COLUMN ${ddl}`);
          }
        } catch (e: any) { console.warn(`[MIGRATION] add ${table}.${name} failed:`, e?.message); }
      }
    };
    await fixColumns('organizations', [
      ['original_type', 'originalType'], ['original_id', 'originalId'],
      ['created_at', 'createdAt'], ['updated_at', 'updatedAt'],
    ], [
      ['taxId', '"taxId" TEXT'],
      ['settings', 'settings JSONB'],
    ]);
    await fixColumns('persons', [
      ['full_name', 'fullName'], ['person_type', 'personType'],
      ['user_id', 'userId'], ['created_at', 'createdAt'], ['updated_at', 'updatedAt'],
    ], [
      ['email', 'email TEXT'],
      ['bio', 'bio TEXT'],
      ['avatar', 'avatar TEXT'],
      ['contacts', 'contacts JSONB'],
      ['originalType', '"originalType" TEXT'],
      ['originalId', '"originalId" TEXT'],
    ]);
    console.log('[MIGRATION] organizations/persons columns normalized to Prisma camelCase');
    // Keep canonical organization UUIDs stable. Diagnostics entity IDs are represented
    // separately by organizationOriginalId in the workspace/JWT context; rewriting primary
    // keys here can violate persons.organization_id foreign keys and corrupt tenant scope.
    try {
      const rows = await prisma.$queryRawUnsafe<Array<{ count: number }>>(`
        SELECT COUNT(*)::int AS count
        FROM "organizations"
        WHERE "originalType" IN ('DiagnosticCenter','Laboratory')
          AND "originalId" IS NOT NULL
      `);
      console.log(`[MIGRATION] diagnostics organization originals verified: ${rows[0]?.count ?? 0}`);
    } catch (e: any) {
      console.warn('[MIGRATION] diagnostics organization verification failed (non-fatal):', e?.message);
    }
    // Create RBAC + legacy membership tables (init_full_schema failed in prod, so they may be missing)
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "clinic_members" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" UUID NOT NULL,
        "clinicId" UUID NOT NULL,
        role TEXT NOT NULL DEFAULT 'DOCTOR',
        "commissionPercent" INT NOT NULL DEFAULT 30,
        "baseSalary" INT NOT NULL DEFAULT 0,
        "payType" TEXT NOT NULL DEFAULT 'commission',
        "joinedAt" TIMESTAMPTZ DEFAULT now(),
        "updatedAt" TIMESTAMPTZ,
        UNIQUE("userId", "clinicId")
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "roles" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT,
        "isSystem" BOOLEAN NOT NULL DEFAULT false,
        "createdAt" TIMESTAMPTZ DEFAULT now()
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "person_roles" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "personId" UUID NOT NULL,
        "roleId" UUID NOT NULL,
        "scopeType" TEXT,
        "scopeId" TEXT,
        UNIQUE("personId", "roleId")
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "permissions" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT,
        domain TEXT NOT NULL,
        "createdAt" TIMESTAMPTZ DEFAULT now()
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "role_permissions" (
        "roleId" UUID NOT NULL,
        "permissionId" UUID NOT NULL,
        PRIMARY KEY ("roleId", "permissionId")
      )
    `);
    console.log('[MIGRATION] RBAC + clinic_members tables ready');
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "payments" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        provider TEXT DEFAULT 'kaspi_qr',
        external_id TEXT,
        amount BIGINT NOT NULL DEFAULT 0,
        currency TEXT DEFAULT 'KZT',
        status TEXT DEFAULT 'pending',
        ref_type TEXT,
        ref_id UUID,
        domain TEXT,
        seller_type TEXT,
        seller_id UUID,
        meta JSONB,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "wallets" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_type TEXT NOT NULL,
        owner_id UUID NOT NULL,
        currency TEXT NOT NULL DEFAULT 'KZT',
        balance BIGINT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ,
        UNIQUE(owner_type, owner_id, currency)
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "transactions" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        type TEXT DEFAULT 'sale',
        status TEXT DEFAULT 'pending',
        amount BIGINT NOT NULL DEFAULT 0,
        currency TEXT DEFAULT 'KZT',
        ref_type TEXT,
        ref_id UUID,
        meta JSONB,
        created_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "ledger_entries" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        transaction_id UUID,
        wallet_id UUID,
        direction TEXT NOT NULL DEFAULT 'credit',
        amount BIGINT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "commission_rules" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        domain TEXT NOT NULL,
        scope_id UUID,
        percent_bps INT NOT NULL DEFAULT 1000,
        split_json JSONB,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ,
        UNIQUE(domain, scope_id)
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "subscriptions" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_type TEXT NOT NULL,
        owner_id UUID NOT NULL,
        plan TEXT DEFAULT 'free',
        status TEXT DEFAULT 'active',
        period_end TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ,
        UNIQUE(owner_type, owner_id)
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "user_sessions" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        token_hash TEXT,
        expired_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now()
      )
    `);
      console.log('[MIGRATION] Marketplace + IAM + Finance tables ready');
    });
    await markMigrationDone('marketplace_iam_finance', Date.now() - t0);
  } catch (err) {
    console.error('[MIGRATION] Marketplace tables failed (non-fatal):', err);
  }
  }

  // Seed marketplace catalog
  try {
    // Ensure the platform catalog supplier exists independently of unrelated suppliers.
    // The previous COUNT(*) gate skipped this when any supplier row existed, leaving
    // a fresh/partially migrated database with zero DentVision products.
    const dvSupplier = await prisma.supplier.findFirst({ where: { name: 'DentVision' }, select: { id: true } });
    if (!dvSupplier) {
      await prisma.supplier.create({
        data: {
          name: 'DentVision',
          kind: 'DISTRIBUTOR',
          status: 'official_partner',
          email: 'supplier@dentvision.kz',
          phone: '+7 727 123 45 67',
          city: 'Алматы',
          legalAddress: 'ул. Абая 150, офис 301',
          description: 'Официальный поставщик стоматологических материалов и оборудования DentVision',
          rating: 4.8,
          commissionRate: 500,
          isActive: true,
        },
      });
      console.log('[SEED] DentVision supplier created');
    }

    // Categories are reference data. Reconcile each slug independently so a
    // partially populated database cannot block the missing categories.
    const categories = [
        { name: 'Композиты', slug: 'composites', description: 'Пломбировочные и реставрационные материалы', sortOrder: 1 },
        { name: 'Инструменты', slug: 'instruments', description: 'Стоматологические инструменты и наконечники', sortOrder: 2 },
        { name: 'Оборудование', slug: 'equipment', description: 'Стоматологические установки, автоклавы, скалеры', sortOrder: 3 },
        { name: 'Анестетики', slug: 'anesthetics', description: 'Местная анестезия и карпулы', sortOrder: 4 },
        { name: 'Расходные материалы', slug: 'consumables', description: 'Перчатки, маски, салфетки, шприцы', sortOrder: 5 },
        { name: 'Имплантаты', slug: 'implants', description: 'Системы имплантатов и компоненты', sortOrder: 6 },
        { name: 'Ортодонтия', slug: 'orthodontics', description: 'Брекеты, дуги, эластики, лигатуры', sortOrder: 7 },
        { name: 'Эндодонтия', slug: 'endodontics', description: 'Файлы, гуттаперча, силеры, обтураторы', sortOrder: 8 },
        { name: 'Ортопедия', slug: 'prosthetics', description: 'Коронки, мосты, съёмные протезы, слепочные массы', sortOrder: 9 },
        { name: 'Профилактика', slug: 'prevention', description: 'Пасты, щётки, ополаскиватели, герметики', sortOrder: 10 },
        { name: 'Хирургия', slug: 'surgery', description: 'Хирургические инструменты, шовный материал', sortOrder: 11 },
        { name: 'Диагностика', slug: 'diagnostics_supplies', description: 'Рентген-плёнка, датчики, визиографы', sortOrder: 12 },
      ];
      for (const c of categories) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO "shop_categories" (id, name, slug, description, "sortOrder") VALUES (gen_random_uuid(), $1,$2,$3,$4) ON CONFLICT DO NOTHING`,
          c.name, c.slug, c.description, c.sortOrder
        );
      }
      console.log('[SEED] Marketplace category catalog reconciled');
  } catch (err) {
    console.warn('[SEED] Categories seed failed (non-fatal):', err);
  }

  if (shouldSeedE2EFixtures(env.NODE_ENV, process.env.SEED_E2E_FIXTURES)) {
    // Seed sample products for DentVision supplier
    try {
      const prodCount = await prisma.$queryRawUnsafe<Array<{ cnt: number }>>(`SELECT COUNT(*)::int as cnt FROM "products"`);
      if (prodCount[0].cnt === 0) {
        const supplierRow = await prisma.supplier.findFirst({ where: { name: 'DentVision' }, select: { id: true } });
        if (supplierRow) {
          const sid = supplierRow.id;
          const compositesId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'composites' LIMIT 1`))[0]?.id;
          const instrumentsId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'instruments' LIMIT 1`))[0]?.id;
          const equipmentId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'equipment' LIMIT 1`))[0]?.id;
          const anestheticsId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'anesthetics' LIMIT 1`))[0]?.id;
          const consumablesId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'consumables' LIMIT 1`))[0]?.id;
          const implantsId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'implants' LIMIT 1`))[0]?.id;
          const orthodonticsId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'orthodontics' LIMIT 1`))[0]?.id;
          const endodonticsId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'endodontics' LIMIT 1`))[0]?.id;
          const prostheticsId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'prosthetics' LIMIT 1`))[0]?.id;
          const preventionId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'prevention' LIMIT 1`))[0]?.id;
          const surgeryId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'surgery' LIMIT 1`))[0]?.id;
          const diagId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "shop_categories" WHERE slug = 'diagnostics_supplies' LIMIT 1`))[0]?.id;
  
          // Generate inline SVG images per category — no external URLs needed
          const catColors: Record<string, string> = {
            'Композиты': '6C63FF', 'Инструменты': '00B4D8', 'Оборудование': '0077B6',
            'Анестетики': 'E63946', 'Расходные материалы': '2A9D8F', 'Имплантаты': 'F4A261',
            'Ортодонтия': 'E9C46A', 'Эндодонтия': '264653', 'Ортопедия': '9C89B8',
            'Профилактика': '43AA8B', 'Хирургия': 'BC4749',
          };
          const catIcons: Record<string, string> = {
            'Композиты': '◇', 'Инструменты': '🔧', 'Оборудование': '⚙️',
            'Анестетики': '💉', 'Расходные материалы': '🧤', 'Имплантаты': '⚡',
            'Ортодонтия': '😁', 'Эндодонтия': '🦷', 'Ортопедия': '👑',
            'Профилактика': '🪥', 'Хирургия': '🏥',
          };
          const svgImg = (label: string, cat: string) => {
            const color = catColors[cat] || 'C9A96E';
            const icon = catIcons[cat] || '📦';
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <rect width="400" height="400" fill="#0D1B2E" rx="16"/>
    <rect width="400" height="400" fill="#${color}" opacity="0.12" rx="16"/>
    <circle cx="200" cy="140" r="60" fill="#${color}" opacity="0.2"/>
    <text x="200" y="160" text-anchor="middle" font-size="48">${icon}</text>
    <text x="200" y="250" text-anchor="middle" font-size="14" fill="#7A8899" font-family="Arial">${cat}</text>
    <text x="200" y="280" text-anchor="middle" font-size="16" fill="#C9A96E" font-family="Arial" font-weight="bold">${label.length > 22 ? label.slice(0, 22) + '…' : label}</text>
    <rect x="50" y="320" width="300" height="2" fill="#${color}" opacity="0.3" rx="1"/>
    <text x="200" y="355" text-anchor="middle" font-size="12" fill="#4A5568" font-family="Arial">DentVision Marketplace</text>
  </svg>`;
            return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
          };
          const products = [
            // Композиты
            { name: 'Filtek Z350 XT', brand: '3M ESPE', cat: 'Композиты', catId: compositesId, price: 8500, desc: 'Универсальный наногибридный композит', stock: 50, unit: 'шприц', img: svgImg('Filtek Z350 XT', 'Композиты') },
            { name: 'Filtek Ultimate', brand: '3M ESPE', cat: 'Композиты', catId: compositesId, price: 12000, desc: 'Композит для фронтальной и жевательной групп', stock: 30, unit: 'шприц', img: svgImg('Filtek Ultimate', 'Композиты') },
            { name: 'Charisma Diamond', brand: 'Kulzer', cat: 'Композиты', catId: compositesId, price: 7800, desc: 'Наногибридный композит с высокой эстетикой', stock: 40, unit: 'шприц', img: svgImg('Charisma Diamond', 'Композиты') },
            { name: 'Estelite Sigma Quick', brand: 'Tokuyama', cat: 'Композиты', catId: compositesId, price: 9500, desc: 'Светоотверждаемый композит', stock: 25, unit: 'шприц', img: svgImg('Estelite Sigma Quick', 'Композиты') },
            { name: 'Estelite Asteria', brand: 'Tokuyama', cat: 'Композиты', catId: compositesId, price: 13500, desc: 'Супра-нано композит с эффектом хамелеона', stock: 20, unit: 'шприц', img: svgImg('Estelite Asteria', 'Композиты') },
            { name: 'SDR Flow+', brand: 'Dentsply', cat: 'Композиты', catId: compositesId, price: 6200, desc: 'Текучий композит для объёмного пломбирования', stock: 35, unit: 'шприц', img: svgImg('SDR Flow+', 'Композиты') },
            // Инструменты
            { name: 'Турбинный наконечник', brand: 'NSK', cat: 'Инструменты', catId: instrumentsId, price: 45000, desc: 'Скоростной турбинный наконечник Pana-Max', stock: 8, unit: 'шт', img: svgImg('Турбинный наконечник NSK', 'Инструменты') },
            { name: 'Угловой наконечник', brand: 'Kavo', cat: 'Инструменты', catId: instrumentsId, price: 38000, desc: 'Микромоторный угловой наконечник', stock: 6, unit: 'шт', img: svgImg('Угловой наконечник Kavo', 'Инструменты') },
            { name: 'Алмазные боры (набор)', brand: 'Mani', cat: 'Инструменты', catId: instrumentsId, price: 4500, desc: 'Набор алмазных боров 10 шт', stock: 60, unit: 'набор', img: svgImg('Алмазные боры', 'Инструменты') },
            { name: 'Элеватор хирургический', brand: 'Hu-Friedy', cat: 'Инструменты', catId: instrumentsId, price: 2200, desc: 'Прямой элеватор для удаления', stock: 25, unit: 'шт', img: svgImg('Элеватор хирургический', 'Инструменты') },
            { name: 'Зеркало стоматологическое', brand: 'Hu-Friedy', cat: 'Инструменты', catId: instrumentsId, price: 800, desc: 'Смотровое зеркало #5', stock: 100, unit: 'шт', img: svgImg('Зеркало стоматологическое', 'Инструменты') },
            { name: 'Пинцет стоматологический', brand: 'Hu-Friedy', cat: 'Инструменты', catId: instrumentsId, price: 650, desc: 'Анатомический пинцет', stock: 80, unit: 'шт', img: svgImg('Пинцет стоматологический', 'Инструменты') },
            // Оборудование
            { name: 'Стоматологическая установка', brand: 'Sirona', cat: 'Оборудование', catId: equipmentId, price: 2500000, desc: 'Установка Intego Pro, полная комплектация', stock: 2, unit: 'шт', img: svgImg('Установка Sirona Intego', 'Оборудование') },
            { name: 'Скалер ультразвуковой', brand: 'Woodpecker', cat: 'Оборудование', catId: equipmentId, price: 45000, desc: 'Ультразвуковой скалер UDS-L', stock: 5, unit: 'шт', img: svgImg('Скалер Woodpecker', 'Оборудование') },
            { name: 'Автоклав', brand: 'Melag', cat: 'Оборудование', catId: equipmentId, price: 180000, desc: 'Автоклав Melag 23B+', stock: 3, unit: 'шт', img: svgImg('Автоклав Melag 23B+', 'Оборудование') },
            { name: 'Фотополимерная лампа', brand: 'Woodpecker', cat: 'Оборудование', catId: equipmentId, price: 15000, desc: 'LED-лампа для фотополимеризации', stock: 15, unit: 'шт', img: svgImg('LED-лампа Woodpecker', 'Оборудование') },
            { name: 'Апекслокатор', brand: 'Woodpecker', cat: 'Оборудование', catId: equipmentId, price: 22000, desc: 'Электронный апекслокатор Woodpex V', stock: 10, unit: 'шт', img: svgImg('Апекслокатор Woodpex V', 'Оборудование') },
            { name: 'Визиограф', brand: 'Sirona', cat: 'Оборудование', catId: equipmentId, price: 320000, desc: 'Внутриротовой рентген-датчик', stock: 2, unit: 'шт', img: svgImg('Визиограф Sirona', 'Оборудование') },
            // Анестетики
            { name: 'Убестезин форте', brand: '3M ESPE', cat: 'Анестетики', catId: anestheticsId, price: 1100, desc: 'Артикаин 4% + эпинефрин 1:100000', stock: 200, unit: 'карпула', img: svgImg('Убестезин форте', 'Анестетики') },
            { name: 'Ultracain D-S', brand: 'Sanofi', cat: 'Анестетики', catId: anestheticsId, price: 950, desc: 'Артикаин 4% + эпинефрин 1:200000', stock: 180, unit: 'карпула', img: svgImg('Ultracain D-S', 'Анестетики') },
            { name: 'Мепивакаин 3% без эпинефрина', brand: 'Septodont', cat: 'Анестетики', catId: anestheticsId, price: 850, desc: 'Скандонест 3% (мепивакаин) без вазоконстриктора, карпула 1.8 мл', stock: 150, unit: 'карпула', img: svgImg('Мепивакаин 3%', 'Анестетики') },
            { name: 'Лидокаин 2%', brand: 'Биосинтез', cat: 'Анестетики', catId: anestheticsId, price: 400, desc: 'Лидокаин гидрохлорид 2%', stock: 300, unit: 'ампула', img: svgImg('Лидокаин 2%', 'Анестетики') },
            // Расходные материалы
            { name: 'Перчатки нитриловые (M)', brand: 'Unigloves', cat: 'Расходные материалы', catId: consumablesId, price: 350, desc: 'Нитриловые смотровые перчатки, размер M', stock: 500, unit: 'пара', img: svgImg('Перчатки нитриловые M', 'Расходные материалы') },
            { name: 'Перчатки нитриловые (S)', brand: 'Unigloves', cat: 'Расходные материалы', catId: consumablesId, price: 350, desc: 'Нитриловые смотровые перчатки, размер S', stock: 400, unit: 'пара', img: svgImg('Перчатки нитриловые S', 'Расходные материалы') },
            { name: 'Маска медицинская 3-слойная', brand: 'Medicom', cat: 'Расходные материалы', catId: consumablesId, price: 80, desc: 'Одноразовая медицинская маска', stock: 1000, unit: 'шт', img: svgImg('Маска медицинская', 'Расходные материалы') },
            { name: 'Слюноотсос одноразовый', brand: 'Medicom', cat: 'Расходные материалы', catId: consumablesId, price: 120, desc: 'Одноразовый слюноотсос', stock: 600, unit: 'шт', img: svgImg('Слюноотсос одноразовый', 'Расходные материалы') },
            { name: 'Шприцы инъекционные 27G', brand: 'B.Braun', cat: 'Расходные материалы', catId: consumablesId, price: 45, desc: 'Инъекционные шприцы 2 мл, игла 27G', stock: 800, unit: 'шт', img: svgImg('Шприцы 27G', 'Расходные материалы') },
            { name: 'Ватные валики', brand: 'Scotch', cat: 'Расходные материалы', catId: consumablesId, price: 180, desc: 'Ватные валики для изоляции, 100 шт', stock: 300, unit: 'упак', img: svgImg('Ватные валики', 'Расходные материалы') },
            // Имплантаты
            { name: 'NeoBiotech IS-II', brand: 'NeoBiotech', cat: 'Имплантаты', catId: implantsId, price: 65000, desc: 'Система имплантатов IS-II Active', stock: 10, unit: 'шт', img: svgImg('NeoBiotech IS-II', 'Имплантаты') },
            { name: 'Osstem TSIII', brand: 'Osstem', cat: 'Имплантаты', catId: implantsId, price: 55000, desc: 'Имплантат TSIII SA 4.0x10мм', stock: 15, unit: 'шт', img: svgImg('Osstem TSIII', 'Имплантаты') },
            { name: 'Alpha-Bio Tec', brand: 'Alpha-Bio', cat: 'Имплантаты', catId: implantsId, price: 48000, desc: 'Имплантат SPI 3.75x11.5мм', stock: 12, unit: 'шт', img: svgImg('Alpha-Bio Tec', 'Имплантаты') },
            { name: 'Nobel Biocare', brand: 'Nobel', cat: 'Имплантаты', catId: implantsId, price: 85000, desc: 'Имплантат NobelActive 4.3x10мм', stock: 8, unit: 'шт', img: svgImg('Nobel Biocare', 'Имплантаты') },
            { name: 'Формирователь десны', brand: 'Osstem', cat: 'Имплантаты', catId: implantsId, price: 3500, desc: 'Формирователь десны Ø5.0, h=3.0', stock: 40, unit: 'шт', img: svgImg('Формирователь десны', 'Имплантаты') },
            // Ортодонтия
            { name: 'Брекеты Damon Q', brand: 'ORMCO', cat: 'Ортодонтия', catId: orthodonticsId, price: 28000, desc: 'Металлические самолигирующие брекеты', stock: 15, unit: 'набор', img: svgImg('Брекеты Damon Q', 'Ортодонтия') },
            { name: 'Брекеты Damon Clear', brand: 'ORMCO', cat: 'Ортодонтия', catId: orthodonticsId, price: 38000, desc: 'Эстетические самолигирующие брекеты', stock: 10, unit: 'набор', img: svgImg('Брекеты Damon Clear', 'Ортодонтия') },
            { name: 'Дуга NiTi 0.014', brand: '3M Unitek', cat: 'Ортодонтия', catId: orthodonticsId, price: 450, desc: 'Нитиноловая дуга верхняя', stock: 100, unit: 'шт', img: svgImg('Дуга NiTi 0.014', 'Ортодонтия') },
            { name: 'Дуга SS 0.019×0.025', brand: '3M Unitek', cat: 'Ортодонтия', catId: orthodonticsId, price: 380, desc: 'Стальная дуга нижняя', stock: 80, unit: 'шт', img: svgImg('Дуга SS .019×.025', 'Ортодонтия') },
            { name: 'Эластики ортодонтические', brand: 'ORMCO', cat: 'Ортодонтия', catId: orthodonticsId, price: 650, desc: 'Межчелюстные эластики 3/16" Heavy', stock: 200, unit: 'упак', img: svgImg('Эластики ортодонтические', 'Ортодонтия') },
            // Эндодонтия
            { name: 'K-File NiTi 25мм #15-40', brand: 'Mani', cat: 'Эндодонтия', catId: endodonticsId, price: 3500, desc: 'Набор ручных эндодонтических файлов', stock: 30, unit: 'набор', img: svgImg('K-File NiTi #15-40', 'Эндодонтия') },
            { name: 'Гуттаперча ProTaper F2', brand: 'Dentsply', cat: 'Эндодонтия', catId: endodonticsId, price: 900, desc: 'Гуттаперчевые штифты ProTaper', stock: 100, unit: 'упак', img: svgImg('Гуттаперча ProTaper F2', 'Эндодонтия') },
            { name: 'AH Plus силер', brand: 'Dentsply', cat: 'Эндодонтия', catId: endodonticsId, price: 5500, desc: 'Эпоксидный силер для корневых каналов', stock: 40, unit: 'набор', img: svgImg('AH Plus силер', 'Эндодонтия') },
            { name: 'ProTaper Gold F1-F5', brand: 'Dentsply', cat: 'Эндодонтия', catId: endodonticsId, price: 8500, desc: 'Роторные файлы ProTaper Gold', stock: 20, unit: 'набор', img: svgImg('ProTaper Gold', 'Эндодонтия') },
            { name: 'ЭДТА-гель 15%', brand: 'Septodont', cat: 'Эндодонтия', catId: endodonticsId, price: 1200, desc: 'Гель для расширения каналов', stock: 60, unit: 'шприц', img: svgImg('ЭДТА-гель 15%', 'Эндодонтия') },
            // Ортопедия
            { name: 'Силиконовый оттискной материал', brand: '3M ESPE', cat: 'Ортопедия', catId: prostheticsId, price: 4500, desc: 'A-силикон для точных оттисков', stock: 25, unit: 'набор', img: svgImg('Оттискной силикон', 'Ортопедия') },
            { name: 'Цемент стеклоиономерный', brand: 'GC Fuji', cat: 'Ортопедия', catId: prostheticsId, price: 3200, desc: 'Стеклоиономерный цемент Fuji I', stock: 35, unit: 'набор', img: svgImg('GC Fuji цемент', 'Ортопедия') },
            { name: 'Коронка металлокерамическая', brand: 'Ivoclar', cat: 'Ортопедия', catId: prostheticsId, price: 18000, desc: 'Металлокерамическая коронка на CoCr', stock: 20, unit: 'шт', img: svgImg('Коронка металлокерамическая', 'Ортопедия') },
            { name: 'Диоксид циркония (блок)', brand: 'Ivoclar', cat: 'Ортопедия', catId: prostheticsId, price: 12000, desc: 'Блок диоксида циркония для CAD/CAM', stock: 15, unit: 'шт', img: svgImg('Диоксид циркония', 'Ортопедия') },
            // Профилактика
            { name: 'Паста Polishing', brand: 'Ivoclar', cat: 'Профилактика', catId: preventionId, price: 1800, desc: 'Полировочная паста Proxyt', stock: 60, unit: 'шприц', img: svgImg('Паста Proxyt', 'Профилактика') },
            { name: 'Герметик фиссурный', brand: '3M ESPE', cat: 'Профилактика', catId: preventionId, price: 2500, desc: 'Герметик Clinpro Sealant', stock: 40, unit: 'шприц', img: svgImg('Герметик Clinpro', 'Профилактика') },
            { name: 'Флосс вощёный', brand: 'Oral-B', cat: 'Профилактика', catId: preventionId, price: 350, desc: 'Зубная нить вощёная', stock: 150, unit: 'упак', img: svgImg('Флосс вощёный', 'Профилактика') },
            // Хирургия
            { name: 'Шовный материал Vicryl 4-0', brand: 'Ethicon', cat: 'Хирургия', catId: surgeryId, price: 850, desc: 'Рассасывающийся шовный материал', stock: 100, unit: 'шт', img: svgImg('Vicryl 4-0', 'Хирургия') },
            { name: 'Скальпель одноразовый #15', brand: 'Feather', cat: 'Хирургия', catId: surgeryId, price: 220, desc: 'Хирургический скальпель #15', stock: 200, unit: 'шт', img: svgImg('Скальпель #15', 'Хирургия') },
            { name: 'Кюрета хирургическая', brand: 'Hu-Friedy', cat: 'Хирургия', catId: surgeryId, price: 1800, desc: 'Хирургическая кюрета Lucas #86', stock: 15, unit: 'шт', img: svgImg('Кюрета Lucas #86', 'Хирургия') },
          ];
          for (const p of products) {
            await prisma.$executeRawUnsafe(
              `INSERT INTO "products" (id, name, brand, category, "categoryId", price, description, stock, unit, "imageUrl", "supplierId", "isActive") VALUES (gen_random_uuid(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true) ON CONFLICT DO NOTHING`,
              p.name, p.brand, p.cat, p.catId, p.price, p.desc, p.stock, p.unit, p.img, sid
            );
          }
          console.log(`[SEED] ${products.length} products created`);
        }
      }
    } catch (err) {
      console.warn('[SEED] Products seed failed (non-fatal):', err);
    }
  } else {
    console.log('[SEED] Sample marketplace products skipped outside explicit E2E fixture setup.');
  }

  // Rename only DentVision's own legacy catalogue item. Never rewrite a
  // partner product with the same old display name.
  try {
    const dentVisionSupplier = await prisma.supplier.findFirst({
      where: { name: 'DentVision' },
      select: { id: true },
    });
    if (dentVisionSupplier) {
      const renamed = await prisma.product.updateMany({
        where: { name: 'Scandonest', supplierId: dentVisionSupplier.id },
        data: { name: 'Мепивакаин 3% без эпинефрина' },
      });
      if (renamed.count) console.log(`[SEED] Renamed ${renamed.count} DentVision Scandonest product(s) -> Мепивакаин 3% без эпинефрина`);
    }
  } catch (err) {
    console.warn('[SEED] DentVision product rename failed (non-fatal):', err);
  }

  if (shouldSeedE2EFixtures(env.NODE_ENV, process.env.SEED_E2E_FIXTURES)) {
    // Backfill starter catalog for existing suppliers with no products yet.
    try {
      const dvSupplier = await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "suppliers" WHERE name = 'DentVision' LIMIT 1`);
      if (dvSupplier.length > 0) {
        const emptySuppliers = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
          `SELECT s.id FROM "suppliers" s WHERE s.name <> 'DentVision' AND NOT EXISTS (SELECT 1 FROM "products" p WHERE p."supplierId" = s.id) LIMIT 20`,
        );
        const srcProducts = await prisma.product.findMany({ where: { supplierId: dvSupplier[0].id, isActive: true }, take: 200 });
        for (const s of emptySuppliers) {
          if (srcProducts.length > 0) {
            await prisma.product.createMany({
              data: srcProducts.map((p) => ({
                id: uid(), name: p.name, brand: p.brand, category: p.category, categoryId: p.categoryId,
                price: p.price, oldPrice: p.oldPrice, stock: p.stock, minStock: p.minStock,
                description: p.description, imageUrl: p.imageUrl, images: p.images, rating: p.rating,
                reviewCount: 0, supplierId: s.id, ownBrand: false, sku: p.sku, unit: p.unit,
                currency: p.currency, tags: p.tags, specs: p.specs, manufacturer: p.manufacturer,
                country: p.country, compatibility: p.compatibility, isActive: true,
                sharedProductId: p.sharedProductId || p.id,
              })),
            });
            console.log(`[SEED] Starter catalog duplicated to supplier ${s.id} (${srcProducts.length} products)`);
          }
        }
      }
    } catch (err) {
      console.warn('[SEED] Starter catalog backfill failed (non-fatal):', err);
    }
  } else {
    console.log('[SEED] Partner starter catalog backfill skipped outside explicit E2E fixture setup.');
  }

  // School content tables
  await runOnceMigration('school_content_tables', 'School content tables', async (tx) => {
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "school_clinical_cases" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        title TEXT NOT NULL,
        description TEXT,
        category TEXT,
        difficulty TEXT DEFAULT 'intermediate',
        image_url TEXT,
        content JSONB,
        created_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "school_library_items" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        title TEXT NOT NULL,
        description TEXT,
        author TEXT,
        category TEXT,
        type TEXT DEFAULT 'article',
        url TEXT,
        created_at TIMESTAMPTZ DEFAULT now()
      )
    `);
    await tx.$executeRawUnsafe(`ALTER TABLE "school_library_items" ADD COLUMN IF NOT EXISTS content TEXT`);
    await tx.$executeRawUnsafe(`ALTER TABLE "school_library_items" ADD COLUMN IF NOT EXISTS tags JSONB`);
    await tx.$executeRawUnsafe(`ALTER TABLE "school_clinical_cases" ADD COLUMN IF NOT EXISTS author TEXT`);
  });

  try {
    // Seed curated static content into DB (idempotent by title+category) so admin can edit/delete it.
    for (const c of CLINICAL_CASES) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "school_clinical_cases" (id, title, description, category, difficulty, content, author)
         SELECT gen_random_uuid(), $1, $2, $3, $4, null, $5
         WHERE NOT EXISTS (SELECT 1 FROM "school_clinical_cases" WHERE title = $1 AND category = $3)`,
        c.title, c.description || null, c.category || null, c.difficulty || 'intermediate', c.author || null,
      );
    }
    for (const it of LIBRARY_ITEMS) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "school_library_items" (id, title, description, author, category, type, url)
         SELECT gen_random_uuid(), $1, null, $2, $3, $4, null
         WHERE NOT EXISTS (SELECT 1 FROM "school_library_items" WHERE title = $1 AND category = $3)`,
        it.title, it.author || null, it.category || null, it.type || 'article',
      );
    }
    console.log('[MIGRATION] School content tables ready');
  } catch (err) {
    console.error('[MIGRATION] School content tables failed (non-fatal):', err);
  }

  if (shouldSeedE2EFixtures(env.NODE_ENV, process.env.SEED_E2E_FIXTURES)) {
    // ── Demo diagnostic centers (idempotent) — so referrals can be created from day one ──
    try {
      const centerCount = await prisma.diagnosticCenter.count();
      if (centerCount === 0) {
        // DiagnosticCenter has no `description` column (schema.prisma) — this seed
        // silently failed on every fresh deploy (PrismaClientValidationError,
        // caught below as "non-fatal") until this was fixed, so no clinic ever
        // actually got demo centers to refer patients to.
        const demoCenters = [
          { name: 'TomoDent CBCT', city: 'Алматы', address: 'пр. Аль-Фараби 77', phone: '+77002000111' },
          { name: 'AlphaScan 3D', city: 'Алматы', address: 'ул. Толе би 211', phone: '+77002000222' },
          { name: 'LabExpress', city: 'Астана', address: 'пр. Мангилик Ел 55', phone: '+77002000333' },
          { name: 'MedLab', city: 'Астана', address: 'ул. Кунаева 32', phone: '+77002000444' },
        ];
        for (const c of demoCenters) {
          await prisma.diagnosticCenter.create({
            data: { id: uid(), active: true, ...c },
          });
        }
        // Add a sample CBCT study to the first center
        const firstCenter = await prisma.diagnosticCenter.findFirst({ orderBy: { createdAt: 'asc' } });
        if (firstCenter) {
          await prisma.diagnosticStudy.createMany({
            data: [
              { id: uid(), centerId: firstCenter.id, name: 'CBCT обе челюсти', category: 'CBCT', price: 15000, active: true },
              { id: uid(), centerId: firstCenter.id, name: 'CBCT одна челюсть', category: 'CBCT', price: 8000, active: true },
              { id: uid(), centerId: firstCenter.id, name: 'ОПТГ (панорамный)', category: 'OPG', price: 5000, active: true },
              { id: uid(), centerId: firstCenter.id, name: 'ТРГ (боковая)', category: 'TRG', price: 3000, active: true },
            ],
          });
        }
        console.log(`[SEED] Created ${demoCenters.length} demo diagnostic centers`);
      }
    } catch (err) {
      console.warn('[SEED] Diagnostic centers seed failed (non-fatal):', err);
    }
  
    // ── Demo laboratories (idempotent) ──
    try {
      const labCount = await prisma.laboratory.count();
      if (labCount === 0) {
        // Same missing-column issue as the diagnostic centers seed above.
        const demoLabs = [
          { name: 'DentaLab', city: 'Алматы', address: 'ул. Розыбакиева 247', phone: '+77003000111' },
          { name: 'CeramicPro', city: 'Астана', address: 'пр. Кабанбай батыра 40', phone: '+77003000222' },
        ];
        for (const l of demoLabs) {
          await prisma.laboratory.create({
            data: { id: uid(), active: true, ...l },
          });
        }
        console.log(`[SEED] Created ${demoLabs.length} demo laboratories`);
      }
    } catch (err) {
      console.warn('[SEED] Laboratories seed failed (non-fatal):', err);
    }
  } else {
    console.log('[SEED] Demo diagnostic centers and laboratories skipped outside explicit E2E fixture setup.');
  }

  // ─── Legal templates (idempotent seed) — supplier/clinic agreements + NDA ───
  try {
    await prisma.$executeRawUnsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'TemplateType') THEN
          EXECUTE 'CREATE TYPE "TemplateType" AS ENUM (''CLINIC_AGREEMENT'',''DIAGNOSTICS_AGREEMENT'',''LABORATORY_AGREEMENT'',''MARKETPLACE_AGREEMENT'',''SUPPLIER_AGREEMENT'',''LECTURER_AGREEMENT'',''ACADEMY_AGREEMENT'',''NDA'',''PRIVACY_POLICY'',''TERMS_OF_SERVICE'',''AI_POLICY'',''COOKIE_POLICY'',''DPA'',''SLA'',''API_AGREEMENT'',''REFERRAL_AGREEMENT'')';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DocumentStatus') THEN
          EXECUTE 'CREATE TYPE "DocumentStatus" AS ENUM (''DRAFT'',''REVIEW'',''APPROVED'',''PUBLISHED'',''ARCHIVED'',''EXPIRED'',''CANCELLED'')';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PartnerType') THEN
          EXECUTE 'CREATE TYPE "PartnerType" AS ENUM (''MANUFACTURER'',''DISTRIBUTOR'',''ACADEMY'',''LABORATORY'',''OFFICIAL_PARTNER'',''CLINIC'',''DIAGNOSTIC_CENTER'',''SUPPLIER'',''LECTURER'',''EDUCATION_CENTER'',''RESELLER'',''CORPORATE'')';
        END IF;
      END $$;
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "legal_templates" (
        id TEXT PRIMARY KEY,
        type "TemplateType" NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        blocks TEXT[] DEFAULT '{}',
        variables JSONB,
        "currentVersion" INTEGER DEFAULT 1,
        "createdAt" TIMESTAMPTZ DEFAULT now(),
        "updatedAt" TIMESTAMPTZ DEFAULT now(),
        "createdBy" TEXT NOT NULL
      )
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "legal_template_versions" (
        id TEXT PRIMARY KEY,
        "templateId" TEXT NOT NULL,
        version INTEGER NOT NULL,
        content TEXT NOT NULL,
        changelog TEXT,
        status "DocumentStatus" DEFAULT 'DRAFT',
        "publishedAt" TIMESTAMPTZ,
        "approvedBy" TEXT,
        "createdAt" TIMESTAMPTZ DEFAULT now(),
        "createdBy" TEXT NOT NULL
      )
    `);

    const legalAdmin = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM "users" WHERE role IN ('SUPERADMIN','ADMIN') LIMIT 1`,
    );
    if (legalAdmin.length > 0) {
      let seeded = 0;
      for (const tpl of LEGAL_SEED_TEMPLATES) {
        const exists = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
          `SELECT id FROM "legal_templates" WHERE type = $1::"TemplateType" LIMIT 1`, tpl.type,
        );
        if (exists.length > 0) continue;
        const inserted = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
          `INSERT INTO "legal_templates" (id, type, name, description, blocks, variables, "currentVersion", "createdBy", "createdAt", "updatedAt")
           VALUES (gen_random_uuid()::text, $1::"TemplateType", $2, $3, '{}', $4::jsonb, 1, $5, NOW(), NOW())
           RETURNING id`,
          tpl.type, tpl.name, tpl.description, JSON.stringify(tpl.variables), legalAdmin[0].id,
        );
        if (inserted[0]) {
          await prisma.$executeRawUnsafe(
            `INSERT INTO "legal_template_versions" (id, "templateId", version, content, status, "createdBy", "createdAt", changelog)
             VALUES (gen_random_uuid()::text, $1, 1, $2, 'DRAFT', $3, NOW(), $4)`,
            inserted[0].id, tpl.content, legalAdmin[0].id, 'Первоначальная версия из пакета юридических документов',
          );
          seeded++;
        }
      }
      console.log(`[LEGAL] Templates ready (${seeded} new)`);
    } else {
      console.warn('[LEGAL] No superadmin/admin found — skipping legal template seed');
    }
  } catch (err) {
    console.error('[LEGAL] Template seed failed (non-fatal):', err);
  }

  // ─── Supplier legal partners backfill (existing suppliers get agreement + canonical 8% standard rate) ───
  try {
    const legalAdmin = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM "users" WHERE role IN ('SUPERADMIN','ADMIN') LIMIT 1`,
    );
    if (legalAdmin.length > 0) {
      const members = await prisma.supplierMember.findMany({ include: { supplier: true } });
      let onboarded = 0;
      for (const m of members) {
        const s = m.supplier;
        const existing = await prisma.legalPartner.findFirst({
          where: { userId: m.userId, type: 'SUPPLIER', legalName: s.name },
          select: { id: true },
        });
        if (existing) continue;
        await onboardPartner({
          userId: m.userId,
          type: 'SUPPLIER',
          legalName: s.name,
          bin: s.bin || '',
          director: s.contactPerson || '',
          address: s.legalAddress || '',
          iban: '',
          phone: s.phone || '',
          email: s.email || '',
          commission: STANDARD_SUPPLIER_TAKE_RATE_PERCENT,
        }, legalAdmin[0].id);
        await prisma.supplier.update({ where: { id: s.id }, data: { commissionRate: STANDARD_SUPPLIER_TAKE_RATE_BPS } });
        onboarded++;
      }
      if (onboarded) console.log(`[LEGAL] Onboarded ${onboarded} existing supplier legal partners (8% standard commission)`);
    }
  } catch (err) {
    console.warn('[LEGAL] Supplier legal backfill failed (non-fatal):', err);
  }

  // ─── Diagnostics: applicant org access ───
  await runOnceMigration('registration_requests_userId', 'registration_requests.userId column', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE "registration_requests" ADD COLUMN IF NOT EXISTS "userId" TEXT`);
  });

  // Backfill access for already-approved registrations (match applicant by email) so the
  // request creator gets the center/lab org right away.
  try {
    const approved = await prisma.$queryRawUnsafe<Array<{ id: string; type: string; email: string | null }>>(
      `SELECT id, type, email FROM "registration_requests" WHERE status = 'APPROVED'`,
    );
    let linked = 0;
    for (const r of approved) {
      if (!r.email) continue;
      const user = await prisma.user.findUnique({
        where: { email: String(r.email).toLowerCase().trim() },
        select: { id: true },
      });
      if (!user) continue;
      if (r.type === 'center') {
        const center = await prisma.diagnosticCenter.findFirst({ where: { email: r.email }, orderBy: { createdAt: 'desc' } });
        if (!center) continue;
        const ok = await grantDiagnosticsAccess('DiagnosticCenter', center.id, user.id, 'owner');
        if (ok) linked++;
      } else {
        const lab = await prisma.laboratory.findFirst({ where: { email: r.email }, orderBy: { createdAt: 'desc' } });
        if (!lab) continue;
        const ok = await grantDiagnosticsAccess('Laboratory', lab.id, user.id, 'owner');
        if (ok) linked++;
      }
    }
    if (linked) console.log(`[DIAGNOSTICS] Backfilled org access for ${linked} approved registrations`);
  } catch (err) {
    console.warn('[DIAGNOSTICS] Approved-registration access backfill failed (non-fatal):', err);
  }

  // Platform-commission settlements: table + referrals.settlementId link.
  // Mirrors prisma/migrations/20260808_add_settlement (not run via migrate deploy
  // on production), idempotent so it can re-run on every boot.
  await runOnceMigration('settlements', 'Settlement tables', async (tx) => {
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "settlements" (
        "id" TEXT NOT NULL,
        "ownerType" TEXT NOT NULL,
        "ownerId" TEXT NOT NULL,
        "periodStart" TIMESTAMP(3) NOT NULL,
        "periodEnd" TIMESTAMP(3) NOT NULL,
        "referralCount" INTEGER NOT NULL DEFAULT 0,
        "commissionMinor" BIGINT NOT NULL DEFAULT 0,
        "status" TEXT NOT NULL DEFAULT 'open',
        "paymentId" TEXT,
        "dueDate" TIMESTAMP(3),
        "paidAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "settlements_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "settlements_ownerType_ownerId_idx" ON "settlements"("ownerType", "ownerId")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "settlements_status_idx" ON "settlements"("status")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "settlements_periodStart_periodEnd_idx" ON "settlements"("periodStart", "periodEnd")`);
    await tx.$executeRawUnsafe(`ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "settlementId" TEXT`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "referrals_settlementId_idx" ON "referrals"("settlementId")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'referrals_settlementId_fkey'
        ) THEN
          ALTER TABLE "referrals" ADD CONSTRAINT "referrals_settlementId_fkey"
            FOREIGN KEY ("settlementId") REFERENCES "settlements"("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
      END $$
    `);
  });

  // Document signing columns. A prisma migration for these exists
  // (20260808_add_document_sign_fields) but production reached this point
  // without the columns — every prisma.document.findMany() was failing with
  // "column documents.signToken does not exist" — so they are applied here,
  // the same way every other table in this file is kept current.
  await runOnceMigration('document_sign_fields', 'Document signing columns', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "signToken" TEXT`);
    await tx.$executeRawUnsafe(`ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "signatureData" TEXT`);
    await tx.$executeRawUnsafe(`ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "signedByName" TEXT`);
    await tx.$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "documents_signToken_key" ON "documents"("signToken")`,
    );
  });

  // One Person per (user, organization) instead of one per user. Mirrors
  // 20260808_person_multi_org; see the note above on migrations not landing.
  // The column spelling differs between tables here (persons keeps
  // organization_id while the rest were normalized to camelCase above), so
  // both are resolved at runtime.
  await runOnceMigration('person_multi_org', 'Person multi-organization index', async (tx) => {
    await tx.$executeRawUnsafe(`
      DO $$
      DECLARE
        user_col text;
        org_col  text;
        idx_name text;
      BEGIN
        SELECT column_name INTO user_col FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'persons' AND column_name IN ('userId', 'user_id') LIMIT 1;

        SELECT column_name INTO org_col FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'persons' AND column_name IN ('organizationId', 'organization_id') LIMIT 1;

        IF user_col IS NULL OR org_col IS NULL THEN
          RETURN;
        END IF;

        FOR idx_name IN
          SELECT i.relname FROM pg_index x
          JOIN pg_class i ON i.oid = x.indexrelid
          JOIN pg_class t ON t.oid = x.indrelid
          WHERE t.relname = 'persons' AND x.indisunique AND x.indnatts = 1
            AND (SELECT attname FROM pg_attribute WHERE attrelid = t.oid AND attnum = x.indkey[0]) = user_col
        LOOP
          EXECUTE format('ALTER TABLE public.persons DROP CONSTRAINT IF EXISTS %I', idx_name);
          EXECUTE format('DROP INDEX IF EXISTS public.%I', idx_name);
        END LOOP;

        EXECUTE format(
          'CREATE UNIQUE INDEX IF NOT EXISTS "persons_userId_organizationId_key" ON public.persons (%I, %I)',
          user_col, org_col
        );
        EXECUTE format('CREATE INDEX IF NOT EXISTS "persons_userId_idx" ON public.persons (%I)', user_col);
      END $$
    `);
  });

  // Payroll configuration in the unified model. Mirrors
  // 20260808_person_compensation; applied here for the same reason as the two
  // blocks above — migrations are not reaching this database yet.
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "person_compensation" (
        "id" TEXT NOT NULL,
        "personId" TEXT NOT NULL,
        "commissionPercent" INTEGER NOT NULL DEFAULT 30,
        "baseSalary" INTEGER NOT NULL DEFAULT 0,
        "payType" TEXT NOT NULL DEFAULT 'commission',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "person_compensation_pkey" PRIMARY KEY ("id")
      )
    `);
    await prisma.$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "person_compensation_personId_key" ON "person_compensation"("personId")`,
    );
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF to_regclass('public.persons') IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE table_schema = 'public' AND constraint_name = 'person_compensation_personId_fkey'
        ) THEN
          ALTER TABLE "person_compensation" ADD CONSTRAINT "person_compensation_personId_fkey"
            FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$
    `);
    console.log('[MIGRATION] Person compensation table ready');
  } catch (err) {
    console.error('[MIGRATION] Person compensation table failed (non-fatal):', err);
  }

  // Performance indexes: composite btree for list/aggregate hot paths
  // (clinic-scoped lists, monthly revenue, GMV) plus trigram GIN for
  // %term% text search (patients, marketplace catalog). Idempotent.
  await runOnceMigration('performance_indexes', 'Performance indexes', async (tx) => {
    try {
      await tx.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    } catch (err) {
      console.warn('[MIGRATION] pg_trgm unavailable — search GIN indexes skipped:', (err as Error).message);
    }

    const perfIndexes = [
      `CREATE INDEX IF NOT EXISTS "invoices_clinicId_status_createdAt_idx" ON "invoices"("clinicId", "status", "createdAt")`,
      `CREATE INDEX IF NOT EXISTS "documents_clinicId_createdAt_idx" ON "documents"("clinicId", "createdAt")`,
      `CREATE INDEX IF NOT EXISTS "lab_orders_clinicId_createdAt_idx" ON "lab_orders"("clinicId", "createdAt")`,
      `CREATE INDEX IF NOT EXISTS "audit_logs_clinicId_createdAt_idx" ON "audit_logs"("clinicId", "createdAt")`,
      `CREATE INDEX IF NOT EXISTS "transactions_type_idx" ON "transactions"("type")`,
    ];
    for (const sql of perfIndexes) {
      try {
        await tx.$executeRawUnsafe(sql);
      } catch (err) {
        console.warn('[MIGRATION] Perf index failed (non-fatal):', (err as Error).message);
      }
    }

    const ginIndexes = [
      `CREATE INDEX IF NOT EXISTS "patients_firstName_trgm_idx" ON "patients" USING gin ("firstName" gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS "patients_lastName_trgm_idx" ON "patients" USING gin ("lastName" gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS "patients_phone_trgm_idx" ON "patients" USING gin ("phone" gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS "patients_email_trgm_idx" ON "patients" USING gin ("email" gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS "patients_iin_trgm_idx" ON "patients" USING gin ("iin" gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS "products_name_trgm_idx" ON "products" USING gin ("name" gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS "products_brand_trgm_idx" ON "products" USING gin ("brand" gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS "products_description_trgm_idx" ON "products" USING gin ("description" gin_trgm_ops)`,
    ];
    for (const sql of ginIndexes) {
      try {
        await tx.$executeRawUnsafe(sql);
      } catch (err) {
        console.warn('[MIGRATION] Search GIN index failed (non-fatal):', (err as Error).message);
      }
    }
  });

  // Login attempt table for persistent brute-force protection (survives restart / multi-instance).
  await runOnceMigration('login_attempts', 'login_attempts table', async (tx) => {
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "login_attempts" (
        "id"          TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
        "email"       TEXT NOT NULL,
        "ip"          TEXT NOT NULL,
        "count"       INTEGER NOT NULL DEFAULT 1,
        "first_attempt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "locked_until"  TIMESTAMPTZ,
        "updated_at"  TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE("email", "ip")
      )
    `);
  });

  // Patient-consented cross-clinic access to medical history.
  await runOnceMigration('cross_clinic_access', 'Cross-clinic access tables', async (tx) => {
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CrossClinicAccessStatus') THEN
          CREATE TYPE "CrossClinicAccessStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'REVOKED', 'EXPIRED');
        END IF;
      END $$
    `);
    // iin itself is encrypted with a random IV (fieldEncryption.ts), so two
    // encryptions of the same value never match — iinHash is a deterministic
    // HMAC blind index, the only way "does this person have records at
    // another clinic" can ever be a queryable equality lookup.
    await tx.$executeRawUnsafe(`ALTER TABLE "patients" ADD COLUMN IF NOT EXISTS "iinHash" VARCHAR(64)`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "patients_iinHash_idx" ON "patients"("iinHash")`);
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "cross_clinic_access_grants" (
        "id" TEXT NOT NULL,
        "patientUserId" TEXT NOT NULL,
        "sourceClinicId" TEXT NOT NULL,
        "sourcePatientId" TEXT NOT NULL,
        "receivingClinicId" TEXT NOT NULL,
        "receivingPatientId" TEXT NOT NULL,
        "requestedByUserId" TEXT NOT NULL,
        "status" "CrossClinicAccessStatus" NOT NULL DEFAULT 'PENDING',
        "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "respondedAt" TIMESTAMP(3),
        "revokedAt" TIMESTAMP(3),
        "expiresAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3),
        CONSTRAINT "cross_clinic_access_grants_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "cross_clinic_access_grants_patientUserId_sourceClinicId_re_key" ON "cross_clinic_access_grants"("patientUserId", "sourceClinicId", "receivingClinicId")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "cross_clinic_access_grants_patientUserId_status_idx" ON "cross_clinic_access_grants"("patientUserId", "status")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "cross_clinic_access_grants_receivingClinicId_status_idx" ON "cross_clinic_access_grants"("receivingClinicId", "status")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "cross_clinic_access_grants_receivingPatientId_idx" ON "cross_clinic_access_grants"("receivingPatientId")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "cross_clinic_access_grants_sourceClinicId_idx" ON "cross_clinic_access_grants"("sourceClinicId")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'cross_clinic_access_grants_patientUserId_fkey') THEN
          ALTER TABLE "cross_clinic_access_grants" ADD CONSTRAINT "cross_clinic_access_grants_patientUserId_fkey" FOREIGN KEY ("patientUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'cross_clinic_access_grants_sourceClinicId_fkey') THEN
          ALTER TABLE "cross_clinic_access_grants" ADD CONSTRAINT "cross_clinic_access_grants_sourceClinicId_fkey" FOREIGN KEY ("sourceClinicId") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'cross_clinic_access_grants_sourcePatientId_fkey') THEN
          ALTER TABLE "cross_clinic_access_grants" ADD CONSTRAINT "cross_clinic_access_grants_sourcePatientId_fkey" FOREIGN KEY ("sourcePatientId") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'cross_clinic_access_grants_receivingClinicId_fkey') THEN
          ALTER TABLE "cross_clinic_access_grants" ADD CONSTRAINT "cross_clinic_access_grants_receivingClinicId_fkey" FOREIGN KEY ("receivingClinicId") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'cross_clinic_access_grants_receivingPatientId_fkey') THEN
          ALTER TABLE "cross_clinic_access_grants" ADD CONSTRAINT "cross_clinic_access_grants_receivingPatientId_fkey" FOREIGN KEY ("receivingPatientId") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'cross_clinic_access_grants_requestedByUserId_fkey') THEN
          ALTER TABLE "cross_clinic_access_grants" ADD CONSTRAINT "cross_clinic_access_grants_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
        END IF;
      END $$
    `);
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "cross_clinic_access_logs" (
        "id" TEXT NOT NULL,
        "grantId" TEXT NOT NULL,
        "accessedByUserId" TEXT NOT NULL,
        "dataCategory" TEXT NOT NULL,
        "recordCount" INTEGER,
        "ip" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "cross_clinic_access_logs_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "cross_clinic_access_logs_grantId_createdAt_idx" ON "cross_clinic_access_logs"("grantId", "createdAt")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "cross_clinic_access_logs_accessedByUserId_idx" ON "cross_clinic_access_logs"("accessedByUserId")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'cross_clinic_access_logs_grantId_fkey') THEN
          ALTER TABLE "cross_clinic_access_logs" ADD CONSTRAINT "cross_clinic_access_logs_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "cross_clinic_access_grants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'cross_clinic_access_logs_accessedByUserId_fkey') THEN
          ALTER TABLE "cross_clinic_access_logs" ADD CONSTRAINT "cross_clinic_access_logs_accessedByUserId_fkey" FOREIGN KEY ("accessedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
        END IF;
      END $$
    `);
  });

  // The live-human channel a patient's assistant conversation escalates into.
  await runOnceMigration('patient_conversations', 'Patient conversation tables', async (tx) => {
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PatientConversationStatus') THEN
          CREATE TYPE "PatientConversationStatus" AS ENUM ('WAITING', 'LIVE', 'RESOLVED');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PatientConversationAuthorType') THEN
          CREATE TYPE "PatientConversationAuthorType" AS ENUM ('PATIENT', 'STAFF', 'SYSTEM');
        END IF;
      END $$
    `);
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "patient_conversations" (
        "id" TEXT NOT NULL,
        "patientUserId" TEXT NOT NULL,
        "clinicId" TEXT NOT NULL,
        "status" "PatientConversationStatus" NOT NULL DEFAULT 'WAITING',
        "assignedToUserId" TEXT,
        "escalationReason" TEXT,
        "lastPatientMessageAt" TIMESTAMP(3),
        "lastStaffMessageAt" TIMESTAMP(3),
        "onCallNotifiedAt" TIMESTAMP(3),
        "resolvedAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3),
        CONSTRAINT "patient_conversations_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "patient_conversations_clinicId_status_lastPatientMessageAt_idx" ON "patient_conversations"("clinicId", "status", "lastPatientMessageAt")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "patient_conversations_patientUserId_clinicId_idx" ON "patient_conversations"("patientUserId", "clinicId")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'patient_conversations_patientUserId_fkey') THEN
          ALTER TABLE "patient_conversations" ADD CONSTRAINT "patient_conversations_patientUserId_fkey" FOREIGN KEY ("patientUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'patient_conversations_clinicId_fkey') THEN
          ALTER TABLE "patient_conversations" ADD CONSTRAINT "patient_conversations_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'patient_conversations_assignedToUserId_fkey') THEN
          ALTER TABLE "patient_conversations" ADD CONSTRAINT "patient_conversations_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
      END $$
    `);
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "patient_conversation_messages" (
        "id" TEXT NOT NULL,
        "conversationId" TEXT NOT NULL,
        "authorType" "PatientConversationAuthorType" NOT NULL,
        "authorUserId" TEXT,
        "body" TEXT NOT NULL,
        "readAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "patient_conversation_messages_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "patient_conversation_messages_conversationId_createdAt_idx" ON "patient_conversation_messages"("conversationId", "createdAt")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'patient_conversation_messages_conversationId_fkey') THEN
          ALTER TABLE "patient_conversation_messages" ADD CONSTRAINT "patient_conversation_messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "patient_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'patient_conversation_messages_authorUserId_fkey') THEN
          ALTER TABLE "patient_conversation_messages" ADD CONSTRAINT "patient_conversation_messages_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
      END $$
    `);
  });

  // The Doctor Approval Layer — a plan frozen as a named doctor signed it off.
  // Mirrors prisma/migrations/20260818_treatment_plan_releases/migration.sql.
  await runOnceMigration('treatment_plan_releases', 'TreatmentPlanRelease table', async (tx) => {
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PlanReleaseStatus') THEN
          CREATE TYPE "PlanReleaseStatus" AS ENUM ('approved', 'superseded', 'withdrawn');
        END IF;
      END $$
    `);
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "treatment_plan_releases" (
        "id" TEXT NOT NULL,
        "planId" TEXT NOT NULL,
        "clinicId" TEXT NOT NULL,
        "patientId" TEXT NOT NULL,
        "version" INTEGER NOT NULL,
        "status" "PlanReleaseStatus" NOT NULL DEFAULT 'approved',
        "snapshot" JSONB NOT NULL,
        "snapshotHash" TEXT NOT NULL,
        "totalAmount" INTEGER NOT NULL,
        "approvedByUserId" TEXT NOT NULL,
        "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "approvalNote" TEXT,
        "publishedAt" TIMESTAMP(3),
        "expiresAt" TIMESTAMP(3),
        "withdrawnAt" TIMESTAMP(3),
        "withdrawnByUserId" TEXT,
        "withdrawReason" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3),
        CONSTRAINT "treatment_plan_releases_pkey" PRIMARY KEY ("id")
      )
    `);
    // Makes `version = max + 1` safe under concurrency: the loser of a race
    // hits this constraint instead of writing a duplicate version.
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "treatment_plan_releases_planId_version_key" ON "treatment_plan_releases"("planId", "version")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "treatment_plan_releases_clinicId_status_approvedAt_idx" ON "treatment_plan_releases"("clinicId", "status", "approvedAt")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "treatment_plan_releases_patientId_status_idx" ON "treatment_plan_releases"("patientId", "status")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'treatment_plan_releases_planId_fkey') THEN
          ALTER TABLE "treatment_plan_releases" ADD CONSTRAINT "treatment_plan_releases_planId_fkey" FOREIGN KEY ("planId") REFERENCES "treatment_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'treatment_plan_releases_clinicId_fkey') THEN
          ALTER TABLE "treatment_plan_releases" ADD CONSTRAINT "treatment_plan_releases_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'treatment_plan_releases_patientId_fkey') THEN
          ALTER TABLE "treatment_plan_releases" ADD CONSTRAINT "treatment_plan_releases_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'treatment_plan_releases_approvedByUserId_fkey') THEN
          ALTER TABLE "treatment_plan_releases" ADD CONSTRAINT "treatment_plan_releases_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
        END IF;
      END $$
    `);
  });

  // Content-addressed cache of synthesised narration.
  // Mirrors prisma/migrations/20260819_voice_assets/migration.sql.
  await runOnceMigration('voice_assets', 'VoiceAsset table', async (tx) => {
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "voice_assets" (
        "id" TEXT NOT NULL,
        "cacheKey" TEXT NOT NULL,
        "locale" TEXT NOT NULL,
        "voice" TEXT NOT NULL,
        "model" TEXT NOT NULL,
        "storageUrl" TEXT NOT NULL,
        "durationMs" INTEGER,
        "bytes" INTEGER NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "voice_assets_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "voice_assets_cacheKey_key" ON "voice_assets"("cacheKey")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "voice_assets_lastUsedAt_idx" ON "voice_assets"("lastUsedAt")`);
  });

  // Two links the data was missing: a plan's clinic (previously reachable only
  // through its patient) and a lab order's doctor (recorded nowhere at all).
  // Mirrors prisma/migrations/20260820_plan_clinic_lab_doctor/migration.sql.
  await runOnceMigration('plan_clinic_lab_doctor', 'TreatmentPlan.clinicId / LabOrder.doctorId', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE "treatment_plans" ADD COLUMN IF NOT EXISTS "clinicId" TEXT`);
    await tx.$executeRawUnsafe(`ALTER TABLE "lab_orders" ADD COLUMN IF NOT EXISTS "doctorId" TEXT`);
    // Only the plan's clinic is backfilled — it is derivable from the patient.
    // A lab order's doctor is not derivable from anything, so old rows stay
    // NULL rather than being given an invented attribution.
    await tx.$executeRawUnsafe(`
      UPDATE "treatment_plans" AS tp
      SET "clinicId" = p."clinicId"
      FROM "patients" AS p
      WHERE tp."patientId" = p."id" AND tp."clinicId" IS NULL
    `);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "treatment_plans_clinicId_idx" ON "treatment_plans"("clinicId")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "lab_orders_doctorId_idx" ON "lab_orders"("doctorId")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'treatment_plans_clinicId_fkey') THEN
          ALTER TABLE "treatment_plans"
            ADD CONSTRAINT "treatment_plans_clinicId_fkey"
            FOREIGN KEY ("clinicId") REFERENCES "clinics"("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_orders_doctorId_fkey') THEN
          ALTER TABLE "lab_orders"
            ADD CONSTRAINT "lab_orders_doctorId_fkey"
            FOREIGN KEY ("doctorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
      END $$;
    `);
  });

  // The PATIENT_JOURNEY link that was missing at the plan level: appointments
  // and invoices carried a plan reference only inside items.stages[] JSON.
  // Mirrors prisma/migrations/20260821_plan_appointment_invoice_link/migration.sql.
  await runOnceMigration('plan_appointment_invoice_link', 'Appointment.treatmentPlanId / Invoice.treatmentPlanId', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "treatmentPlanId" TEXT`);
    await tx.$executeRawUnsafe(`ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "treatmentPlanId" TEXT`);
    // Backfilled only from stages that already named the association — nothing
    // here is invented.
    await tx.$executeRawUnsafe(`
      UPDATE "appointments" AS a
      SET "treatmentPlanId" = tp."id"
      FROM "treatment_plans" AS tp,
           LATERAL jsonb_array_elements(COALESCE(tp."items"->'stages', '[]'::jsonb)) AS stage
      WHERE a."treatmentPlanId" IS NULL AND stage->>'appointmentId' = a."id"
    `);
    await tx.$executeRawUnsafe(`
      UPDATE "invoices" AS i
      SET "treatmentPlanId" = tp."id"
      FROM "treatment_plans" AS tp,
           LATERAL jsonb_array_elements(COALESCE(tp."items"->'stages', '[]'::jsonb)) AS stage
      WHERE i."treatmentPlanId" IS NULL AND stage->>'invoiceId' = i."id"
    `);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "appointments_treatmentPlanId_idx" ON "appointments"("treatmentPlanId")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "invoices_treatmentPlanId_idx" ON "invoices"("treatmentPlanId")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'appointments_treatmentPlanId_fkey') THEN
          ALTER TABLE "appointments"
            ADD CONSTRAINT "appointments_treatmentPlanId_fkey"
            FOREIGN KEY ("treatmentPlanId") REFERENCES "treatment_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_treatmentPlanId_fkey') THEN
          ALTER TABLE "invoices"
            ADD CONSTRAINT "invoices_treatmentPlanId_fkey"
            FOREIGN KEY ("treatmentPlanId") REFERENCES "treatment_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
      END $$;
    `);
  });

  // Mirrors prisma/migrations/20260821_lab_order_status_values/migration.sql.
  await runOnceMigration('lab_order_status_values', 'LabOrderStatus: sent/try_in/adjustment/ready/remake/delayed', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TYPE "LabOrderStatus" ADD VALUE IF NOT EXISTS 'sent'`);
    await tx.$executeRawUnsafe(`ALTER TYPE "LabOrderStatus" ADD VALUE IF NOT EXISTS 'try_in'`);
    await tx.$executeRawUnsafe(`ALTER TYPE "LabOrderStatus" ADD VALUE IF NOT EXISTS 'adjustment'`);
    await tx.$executeRawUnsafe(`ALTER TYPE "LabOrderStatus" ADD VALUE IF NOT EXISTS 'ready'`);
    await tx.$executeRawUnsafe(`ALTER TYPE "LabOrderStatus" ADD VALUE IF NOT EXISTS 'remake'`);
    await tx.$executeRawUnsafe(`ALTER TYPE "LabOrderStatus" ADD VALUE IF NOT EXISTS 'delayed'`);
  });

  // The LLM-rewritten wording for a release, reviewed by a doctor before a
  // patient can see it — Phase 5 of the concierge presentation.
  // Mirrors prisma/migrations/20260821_patient_presentations/migration.sql.
  await runOnceMigration('patient_presentations', 'PatientPresentation table', async (tx) => {
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PatientPresentationStatus') THEN
          CREATE TYPE "PatientPresentationStatus" AS ENUM ('draft', 'published');
        END IF;
      END $$
    `);
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "patient_presentations" (
        "id" TEXT NOT NULL,
        "releaseId" TEXT NOT NULL,
        "clinicId" TEXT NOT NULL,
        "locale" TEXT NOT NULL DEFAULT 'ru',
        "status" "PatientPresentationStatus" NOT NULL DEFAULT 'draft',
        "script" JSONB NOT NULL,
        "generatorByBeat" JSONB NOT NULL,
        "validationReport" JSONB,
        "generatedByUserId" TEXT,
        "generatedAt" TIMESTAMP(3),
        "publishedByUserId" TEXT,
        "publishedAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3),
        CONSTRAINT "patient_presentations_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "patient_presentations_releaseId_locale_key" ON "patient_presentations"("releaseId", "locale")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "patient_presentations_clinicId_status_idx" ON "patient_presentations"("clinicId", "status")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'patient_presentations_releaseId_fkey') THEN
          ALTER TABLE "patient_presentations" ADD CONSTRAINT "patient_presentations_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "treatment_plan_releases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'patient_presentations_clinicId_fkey') THEN
          ALTER TABLE "patient_presentations" ADD CONSTRAINT "patient_presentations_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$
    `);
  });

  // Concierge Phase 6: the funnel — whether a patient opened/finished their
  // presentation, and whether the request they filed came from it.
  // Mirrors prisma/migrations/20260821_presentation_funnel/migration.sql.
  await runOnceMigration('presentation_funnel', 'Presentation funnel tracking', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE "treatment_plan_releases" ADD COLUMN IF NOT EXISTS "firstViewedAt" TIMESTAMP(3)`);
    await tx.$executeRawUnsafe(`ALTER TABLE "treatment_plan_releases" ADD COLUMN IF NOT EXISTS "finishedAt" TIMESTAMP(3)`);
    await tx.$executeRawUnsafe(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "releaseId" TEXT`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "bookings_releaseId_idx" ON "bookings"("releaseId")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'bookings_releaseId_fkey') THEN
          ALTER TABLE "bookings" ADD CONSTRAINT "bookings_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "treatment_plan_releases"("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
      END $$
    `);
  });

  await runOnceMigration('agent_activity', 'Agent Activity ledger + evidence tables', async (tx) => {
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "agent_activities" (
        "id" TEXT NOT NULL,
        "traceId" TEXT,
        "surface" TEXT NOT NULL,
        "agentId" TEXT,
        "tool" TEXT NOT NULL,
        "actorUserId" TEXT NOT NULL,
        "actorRole" TEXT NOT NULL,
        "clinicId" TEXT,
        "organizationId" TEXT,
        "patientId" TEXT,
        "teamKey" TEXT,
        "visibility" TEXT NOT NULL DEFAULT 'clinic',
        "sensitivity" TEXT NOT NULL DEFAULT 'standard',
        "status" TEXT NOT NULL,
        "denyReason" TEXT,
        "argsRedacted" JSONB,
        "resultSummary" TEXT,
        "durationMs" INTEGER,
        "approvalId" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),
        CONSTRAINT "agent_activities_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "agent_activities_clinicId_createdAt_idx" ON "agent_activities"("clinicId", "createdAt")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "agent_activities_actorUserId_createdAt_idx" ON "agent_activities"("actorUserId", "createdAt")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "agent_activities_teamKey_createdAt_idx" ON "agent_activities"("teamKey", "createdAt")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "agent_activities_organizationId_createdAt_idx" ON "agent_activities"("organizationId", "createdAt")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "agent_activities_patientId_idx" ON "agent_activities"("patientId")`);

    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "action_evidence" (
        "id" TEXT NOT NULL,
        "activityId" TEXT NOT NULL,
        "sourceType" TEXT NOT NULL,
        "sourceId" TEXT NOT NULL,
        "access" TEXT,
        "clinicId" TEXT,
        "snapshot" JSONB,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),
        CONSTRAINT "action_evidence_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "action_evidence_activityId_idx" ON "action_evidence"("activityId")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'action_evidence_activityId_fkey') THEN
          ALTER TABLE "action_evidence" ADD CONSTRAINT "action_evidence_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "agent_activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$
    `);
  });

  await runOnceMigration('ai_approval', 'AI approval queue table', async (tx) => {
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "ai_approvals" (
        "id" TEXT NOT NULL,
        "clinicId" TEXT,
        "organizationId" TEXT,
        "requestedByUserId" TEXT NOT NULL,
        "surface" TEXT NOT NULL,
        "agentId" TEXT,
        "tool" TEXT NOT NULL,
        "params" JSONB NOT NULL,
        "summary" TEXT NOT NULL,
        "requiredPermission" TEXT,
        "riskLevel" TEXT NOT NULL DEFAULT 'standard',
        "status" TEXT NOT NULL DEFAULT 'pending',
        "decidedByUserId" TEXT,
        "decidedAt" TIMESTAMP(3),
        "decisionNote" TEXT,
        "resultActivityId" TEXT,
        "expiresAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),
        CONSTRAINT "ai_approvals_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ai_approvals_clinicId_status_createdAt_idx" ON "ai_approvals"("clinicId", "status", "createdAt")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ai_approvals_status_expiresAt_idx" ON "ai_approvals"("status", "expiresAt")`);
  });

  await runOnceMigration('patient_assignment', 'PatientAssignment table + backfill from Appointment', async (tx) => {
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "patient_assignments" (
        "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
        "clinicId" TEXT NOT NULL,
        "patientId" TEXT NOT NULL,
        "userId" TEXT NOT NULL,
        "role" TEXT NOT NULL,
        "active" BOOLEAN NOT NULL DEFAULT true,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP(3),
        CONSTRAINT "patient_assignments_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "patient_assignments_patientId_userId_role_key" ON "patient_assignments"("patientId", "userId", "role")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "patient_assignments_clinicId_userId_active_idx" ON "patient_assignments"("clinicId", "userId", "active")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "patient_assignments_patientId_active_idx" ON "patient_assignments"("patientId", "active")`);
    await tx.$executeRawUnsafe(`
      INSERT INTO "patient_assignments" ("id", "clinicId", "patientId", "userId", "role", "active", "createdAt")
      SELECT gen_random_uuid()::text, a."clinicId", a."patientId", a."doctorId", 'treating_doctor', true, now()
      FROM (SELECT DISTINCT "clinicId", "patientId", "doctorId" FROM "appointments") a
      ON CONFLICT ("patientId", "userId", "role") DO NOTHING
    `);
  });

  await runOnceMigration('workflow_run_attempts', 'WorkflowRun.attempts column', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE IF EXISTS "workflow_runs" ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "workflow_runs_status_attempts_idx" ON "workflow_runs"("status", "attempts")`);
  });

  await runOnceMigration('drop_dead_ai_event_models', 'AIAction/AIAlert dropped (dead, see docs/SYSTEM_MAP.md)', async (tx) => {
    await tx.$executeRawUnsafe(`DROP TABLE IF EXISTS "ai_actions"`);
    await tx.$executeRawUnsafe(`DROP TABLE IF EXISTS "ai_alerts"`);
    await tx.$executeRawUnsafe(`DROP TYPE IF EXISTS "ActionStatus"`);
  });

  // `prisma/migrations/20260825_lecturer_speciality/` shipped without its
  // mirrored block, and migrations here are applied by these calls at boot,
  // not by `migrate deploy` — so the folder never ran anywhere. Any database
  // older than that PR is still missing the column, and `POST
  // /api/lecturer/register` answers 500 on it (found by the E2E pass: the
  // column exists in schema.prisma, so Prisma selects it and Postgres refuses).
  // Both statements are guarded, so this is a no-op where the columns exist.
  await runOnceMigration('lecturer_speciality', 'Lecturer.speciality column + userId FK', async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE "lecturers" ADD COLUMN IF NOT EXISTS "speciality" TEXT`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'lecturers_userId_fkey'
        ) THEN
          ALTER TABLE "lecturers" ADD CONSTRAINT "lecturers_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$;
    `);
  });

  // Same self-audit, re-run against a map that had gone five PRs stale.
  // SpecTemplate / FinancialTransaction / Schedule: zero Prisma-client calls,
  // reachable only through back-relations nothing selects, empty on a real
  // database. `RevenueSource` deliberately survives — `Revenue` uses it and
  // is written on every sale; it lacked a reader, not a purpose.
  await runOnceMigration('drop_unreferenced_models', 'SpecTemplate/FinancialTransaction/Schedule dropped (unreferenced, see docs/SYSTEM_MAP.md)', async (tx) => {
    await tx.$executeRawUnsafe(`DROP TABLE IF EXISTS "spec_templates"`);
    await tx.$executeRawUnsafe(`DROP TABLE IF EXISTS "financial_transactions"`);
    await tx.$executeRawUnsafe(`DROP TABLE IF EXISTS "diagnostic_schedules"`);
    await tx.$executeRawUnsafe(`DROP TYPE IF EXISTS "SpecFieldType"`);
    await tx.$executeRawUnsafe(`DROP TYPE IF EXISTS "FinancialTxType"`);
  });

  // `upcomingWebinars()`/`upcomingOfficeCourses()` (academyContent.ts) used to be
  // hardcoded JS arrays spliced into the marketplace response alongside real
  // `Course` rows — `seats`/`enrolled` were literal numbers that never moved no
  // matter how many people actually registered, because nothing about a
  // purchase was ever tied back to those ids. Real `Course` rows already do
  // this correctly (`mapCourseToEventCard` computes `enrolled` from a live
  // `_count.enrollments`), so the fix is to stop maintaining a second, fake
  // inventory system and seed this same curated content as real rows instead.
  // `lecturerId: null` keeps these platform-curated (not attributed to an
  // actual lecturer) — `commerce/register`'s existing `sellerType: 'PLATFORM'`
  // fallback already handles a course with no lecturer correctly.
  // Academy platform catalog is reference data, not schema state. Keep it repairable even
  // when an older boot has already marked the migration as applied.
  try {
    await prisma.$transaction(async (tx) => {
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();

    async function findOrCreateAcademy(name: string, city: string | null): Promise<string> {
      const existing = await tx.academy.findFirst({ where: { name } });
      if (existing) return existing.id;
      const created = await tx.academy.create({ data: { id: uid(), name, city } });
      return created.id;
    }

    const webinars: Array<{
      title: string; author: string; academy: string; category: string; startsInDays: number;
      durationMin: number; seats: number; price: number; includes: string[]; certificate: boolean;
    }> = [
      { title: 'Ревизия каналов под микроскопом — live demo', author: 'Dr. Айгерим Нурланова', academy: 'EndoLab Academy', category: 'Эндодонтия', startsInDays: 2, durationMin: 90, seats: 120, price: 25000, includes: ['Запись 30 дней', 'PDF-протокол', 'Q&A'], certificate: false },
      { title: 'Цифровой Wax-Up и коммуникация с лабораторией', author: 'Dr. Алексей Петров', academy: 'Prostho Hub', category: 'Ортопедия', startsInDays: 5, durationMin: 60, seats: 80, price: 18000, includes: ['Чек-лист лаборатории', 'Шаблоны ТЗ', 'Запись'], certificate: false },
      { title: 'Soft tissue around implants (International)', author: 'Dr. Sara Kim', academy: 'Global Implant Forum', category: 'Имплантация', startsInDays: 9, durationMin: 75, seats: 200, price: 35000, includes: ['EN + RU субтитры', 'Case pack', 'Запись 60 дней'], certificate: true },
      { title: 'Фотопротокол улыбки за 45 минут', author: 'Dr. Ольга Смирнова', academy: 'Smile Media Lab', category: 'Фотография', startsInDays: 12, durationMin: 45, seats: 150, price: 12000, includes: ['12 ракурсов', 'Пресеты', 'Запись'], certificate: false },
    ];

    const officeCourses: Array<{
      title: string; author: string; academy: string; category: string; city: string; venue: string;
      startsInDays: number; durationDays: number; seats: number; price: number; includes: string[];
    }> = [
      { title: 'Hands-on: эндодонтия под микроскопом (2 дня)', author: 'Dr. Айгерим Нурланова', academy: 'EndoLab Academy', category: 'Эндодонтия', city: 'Алматы', venue: 'Учебный центр EndoLab, пр. Достык 89', startsInDays: 14, durationDays: 2, seats: 12, price: 280000, includes: ['Материалы и расходники', 'Микроскоп 1:1', 'Сертификат', 'Обед'] },
      { title: 'Офис-курс: имплантация в эстетической зоне', author: 'Dr. Timur Bek', academy: 'Implant Pro', category: 'Имплантация', city: 'Астана', venue: 'Clinic Campus, ул. Сыганак 17', startsInDays: 21, durationDays: 2, seats: 10, price: 450000, includes: ['Модели и импланты для практики', 'Хирургический сет', 'Сертификат', 'Networking dinner'] },
      { title: 'Очный воркшоп: циркониевые реставрации', author: 'Dr. Алексей Петров', academy: 'Prostho Hub', category: 'Ортопедия', city: 'Алматы', venue: 'Digital Lab Studio, ул. Жандосова 54', startsInDays: 28, durationDays: 1, seats: 16, price: 195000, includes: ['Wax-up практика', 'Временные коронки', 'Сертификат'] },
      { title: 'Office course: soft tissue grafting around implants', author: 'Dr. Sara Kim', academy: 'Global Implant Forum', category: 'Имплантация', city: 'Алматы', venue: 'Rixos Conference Hall B', startsInDays: 40, durationDays: 2, seats: 20, price: 520000, includes: ['Pig-head hands-on', 'EN/RU', 'International certificate', 'Coffee breaks'] },
    ];

    for (const w of webinars) {
      const academyId = await findOrCreateAcademy(w.academy, null);
      const existingCourse = await tx.course.findFirst({ where: { title: w.title } });
      if (!existingCourse) await tx.course.create({ data: {
          id: uid(),
          title: w.title,
          author: w.author,
          category: w.category,
          format: 'webinar',
          startsAt: new Date(now + w.startsInDays * day),
          duration: `${w.durationMin} мин`,
          seats: w.seats,
          price: w.price,
          academyId,
          meta: { includes: w.includes, certificate: w.certificate },
        },
      });
    }

    for (const o of officeCourses) {
      const academyId = await findOrCreateAcademy(o.academy, o.city);
      const existingCourse = await tx.course.findFirst({ where: { title: o.title } });
      if (!existingCourse) await tx.course.create({ data: {
          id: uid(),
          title: o.title,
          author: o.author,
          category: o.category,
          format: 'office',
          startsAt: new Date(now + o.startsInDays * day),
          duration: `${o.durationDays} дн.`,
          seats: o.seats,
          price: o.price,
          academyId,
          meta: { includes: o.includes, certificate: true, venue: o.venue, city: o.city, durationDays: o.durationDays },
        },
      });
    }
    });
  } catch (err) {
    console.error('[SEED] Academy platform catalog repair failed:', err);
  }
  // Зеркалит prisma/migrations/20260809_add_notification_preferences/migration.sql
  // — та миграция без этого блока никогда не выполнялась на боевой БД (файл
  // существовал, но `runOnceMigration` для него не было), поэтому
  // `GET /api/notifications/preferences` падал с "Failed to load preferences":
  // таблицы `notification_preferences` просто не было.
  await runOnceMigration('notification_preferences', 'NotificationPreference table', async (tx) => {
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "notification_preferences" (
        "id" TEXT NOT NULL,
        "userId" TEXT NOT NULL,
        "type" TEXT NOT NULL,
        "enabled" BOOLEAN NOT NULL DEFAULT true,
        CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
      )
    `);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "notification_preferences_userId_type_key" ON "notification_preferences"("userId", "type")`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "notification_preferences_userId_idx" ON "notification_preferences"("userId")`);
    await tx.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE table_schema = 'public'
            AND constraint_name = 'notification_preferences_userId_fkey'
        ) THEN
          ALTER TABLE "notification_preferences"
            ADD CONSTRAINT "notification_preferences_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE;
        END IF;
      END $$
    `);
  });

  // Marketplace catalog bootstrap: ProductPreset is only a template catalog and
  // does not render in the buyer-facing /api/shop/products endpoint. Older
  // production databases can therefore have zero Product rows even though the
  // preset catalog exists. Materialize the curated presets once, directly into
  // the real Product table, so the marketplace is backed by actual DB records.
  await runOnceMigration('materialize_marketplace_product_catalog', 'Marketplace: materialize ProductPresets into buyer-facing Product rows', async (tx) => {
    const productCount = await tx.product.count();
    if (productCount > 0) return;

    const categories = await tx.shopCategory.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
    });

    const normalize = (value: string) => value.toLocaleLowerCase('ru-RU');
    let created = 0;
    for (let index = 0; index < PRODUCT_PRESETS.length; index += 1) {
      const preset = PRODUCT_PRESETS[index];
      const wanted = normalize(preset.categoryQuery);
      const category = categories.find((item) => normalize(item.name).includes(wanted) || wanted.includes(normalize(item.name)));
      await tx.product.create({
        data: {
          id: uid(),
          name: preset.name,
          brand: preset.brand,
          category: preset.categoryQuery,
          categoryId: category?.id || null,
          price: Math.max(1, Math.round(preset.avgPrice)),
          stock: 20,
          minStock: 2,
          description: preset.description,
          imageUrl: null,
          unit: preset.unit,
          manufacturer: preset.manufacturer,
          country: preset.manufacturer,
          tags: [preset.categoryQuery],
          specs: preset.specs || undefined,
          isActive: true,
          // These rows are curated by DentVision itself, not attributed to a
          // supplier. ownBrand is the canonical platform-owned marker used by
          // checkout eligibility.
          ownBrand: true,
        },
      });
      created += 1;
    }
    console.log(`[MARKETPLACE] Materialized ${created} Product rows from curated presets`);
  });

  // Partner branch billing must use the historical active-branch roster at
  // the invoice period start. Mirror the canonical SQL migration below so
  // fresh and existing deployments create these raw tables before accepting
  // branch mutations or invoice requests.
  // Partner branch billing must use the historical active-branch roster at
  // the invoice period start. Keep this bootstrap idempotent and run it before
  // accepting branch mutations or partner invoice requests.
  await runOnceMigration('branch_status_history', 'Partner branch status history and billing baseline', async (tx) => {
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "branch_status_history_baselines" (
        "organization_id" TEXT NOT NULL,
        "initialized_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "branch_status_history_baselines_pkey" PRIMARY KEY ("organization_id"),
        CONSTRAINT "branch_status_history_baselines_organization_id_fkey"
          FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
          ON DELETE CASCADE ON UPDATE CASCADE
      )
    `);
    await tx.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "branch_status_events" (
        "id" BIGSERIAL NOT NULL,
        "branch_id" TEXT NOT NULL,
        "organization_id" TEXT NOT NULL,
        "active" BOOLEAN NOT NULL,
        "effective_at" TIMESTAMP(3) NOT NULL,
        "source" TEXT NOT NULL,
        "actor_user_id" TEXT,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "branch_status_events_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "branch_status_events_branch_id_fkey"
          FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
          ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT "branch_status_events_organization_id_fkey"
          FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
          ON DELETE CASCADE ON UPDATE CASCADE
      )
    `);
    await tx.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "branch_status_events_baseline_unique_idx"
        ON "branch_status_events"("branch_id") WHERE "source" = 'baseline'
    `);
    await tx.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "branch_status_events_branch_effective_idx"
        ON "branch_status_events"("branch_id", "effective_at" DESC, "id" DESC)
    `);
    await tx.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "branch_status_events_organization_effective_idx"
        ON "branch_status_events"("organization_id", "effective_at" DESC)
    `);
    await tx.$executeRawUnsafe(`
      INSERT INTO "branch_status_history_baselines" ("organization_id", "initialized_at")
      SELECT o."id", CURRENT_TIMESTAMP
      FROM "organizations" o
      WHERE o."type" IN ('DIAGNOSTIC_CENTER', 'LABORATORY')
      ON CONFLICT ("organization_id") DO NOTHING
    `);
    await tx.$executeRawUnsafe(`
      INSERT INTO "branch_status_events"
        ("branch_id", "organization_id", "active", "effective_at", "source", "actor_user_id")
      SELECT b."id", b."organization_id", b."active", h."initialized_at", 'baseline', NULL
      FROM "branches" b
      JOIN "branch_status_history_baselines" h ON h."organization_id" = b."organization_id"
      WHERE b."organization_id" IS NOT NULL
      ON CONFLICT DO NOTHING
    `);
  });

  // Bind the HTTP listener before optional background infrastructure.
  // Render health checks must see an open port even if an event/AI subsystem
  // is slow to initialize or temporarily unavailable.
  app.listen(env.PORT, '0.0.0.0', () => {
    console.log(`[SERVER] DentVision Backend running on http://localhost:${env.PORT}`);
    console.log(`[ENV] ${env.NODE_ENV}`);
    if (env.REMINDER_CRON_MS > 0) {
      startReminderCronInterval(env.REMINDER_CRON_MS);
      startSubscriptionCronInterval(env.REMINDER_CRON_MS);
      startSettlementCronInterval(60 * 60 * 1000);
      startBiSnapshotCronInterval(24 * 60 * 60 * 1000);
      startOnCallInterval();
      startAiApprovalSweeperInterval();
      startWorkflowRetryInterval();
      startRecallAgentInterval();
      startPartnerEconomicsReconciliationCronInterval();
      startPayoutReadinessCronInterval();
      startPaymentReconciliationInterval();
      startPartnerBranchSubscriptionCronInterval();
    }
    void startMessageWorker().catch((err) => {
      console.warn('[AI_ADMIN] Worker start failed (non-fatal):', err);
    });
  });

  // Initialize optional event infrastructure after the HTTP listener is live.
  try {
    await eventBus.connect();
    console.log('[EVENT_BUS] Initialized');
  } catch (err) {
    console.error('[EVENT_BUS] Connection failed:', err);
  }

  try {
    orchestrator.start();
    console.log('[AI_ORCHESTRATOR] Event-driven layer started');
  } catch (err) {
    console.error('[AI_ORCHESTRATOR] Startup failed:', err);
  }
}

process.on('SIGTERM', async () => {
  console.log('[SERVER] Shutting down...');
  orchestrator.stop();
  await eventBus.disconnect();
  await prisma.$disconnect();
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('[SERVER] Shutting down...');
  orchestrator.stop();
  await eventBus.disconnect();
  await prisma.$disconnect();
  process.exit(0);
});

main().catch(async (err) => {
  console.error('[FATAL]', err);
  await prisma.$disconnect();
  process.exit(1);
});
