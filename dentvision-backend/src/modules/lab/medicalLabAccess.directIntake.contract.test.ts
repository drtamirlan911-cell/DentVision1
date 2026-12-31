import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROUTES = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/lab/medicalLab.routes.ts'), 'utf8');
const PAYMENT_ROUTES = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/payments/payments.routes.ts'), 'utf8');
const MIGRATION = readFileSync(resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261212210000_medical_lab_direct_intake/migration.sql'), 'utf8');
const START = ROUTES.indexOf("medicalLabLifecycleRouter.get('/direct-intakes/catalog'");
const CONVERSION_START = ROUTES.indexOf("medicalLabLifecycleRouter.post('/direct-intakes/:id/convert-to-order'", START);
const CONVERSION_END = ROUTES.indexOf("medicalLabLifecycleRouter.post('/direct-intakes/:id/status'", CONVERSION_START);
const STATUS_START = CONVERSION_END;
const STATUS_END_INDEX = ROUTES.indexOf("\nmedicalLabLifecycleRouter.", STATUS_START + 1);
const STATUS_ROUTE = ROUTES.slice(STATUS_START, STATUS_END_INDEX === -1 ? ROUTES.length : STATUS_END_INDEX);
const INTAKE_ROUTES = ROUTES.slice(START, CONVERSION_START) + "\n" + STATUS_ROUTE;
const DIRECT_ORDER_ROUTE = ROUTES.slice(CONVERSION_START, CONVERSION_END);
const ORDER_STATUS_START = ROUTES.indexOf("medicalLabLifecycleRouter.post('/orders/:id/status'");
const ORDER_STATUS_END = ROUTES.indexOf('\nmedicalLabLifecycleRouter.', ORDER_STATUS_START + 1);
const ORDER_STATUS_ROUTE = ROUTES.slice(ORDER_STATUS_START, ORDER_STATUS_END === -1 ? ROUTES.length : ORDER_STATUS_END);

describe('medical laboratory direct-intake route contract', () => {
  it('requires the scoped intake capability and active laboratory organization', () => {
    expect(INTAKE_ROUTES).toContain("requireMedicalLabCapability(req.user, 'intake.read')");
    expect(INTAKE_ROUTES).toContain("requireMedicalLabCapability(req.user, 'intake.manage')");
    expect(INTAKE_ROUTES).toContain('resolveActiveMedicalLabOrganizationId');
    expect(INTAKE_ROUTES).toContain('resolveMedicalLabDirectIntakeScope');
  });

  it('takes walk-in tests and prices from the active laboratory catalogue', () => {
    expect(INTAKE_ROUTES).toContain('where: { id: testId, labId, active: true }');
    expect(INTAKE_ROUTES).toContain('tengeToMinor(Number(test.price ?? 0))');
    expect(INTAKE_ROUTES).toContain("source: 'WALK_IN'");
    expect(INTAKE_ROUTES).toContain('req.body?.privacyNoticeAccepted !== true');
  });

  it('uses the authenticated branch for branch roles and refuses ambiguous owner branch selection', () => {
    expect(INTAKE_ROUTES).toContain('resolveActiveMedicalLabBranchId(req.user, labId)');
    expect(INTAKE_ROUTES).toContain('branchRows.find((branch) => branch.id === requestedBranchId)');
    expect(INTAKE_ROUTES).toContain("code: 'BRANCH_REQUIRED'");
    expect(INTAKE_ROUTES).toContain('current.branchId !== scope.branchId');
  });

  it('keeps audit/event payloads free of direct customer contact fields', () => {
    expect(INTAKE_ROUTES).toContain('MEDICAL_LAB_DIRECT_INTAKE_CREATED');
    expect(INTAKE_ROUTES).toContain('MEDICAL_LAB_DIRECT_INTAKE_STATUS_CHANGED');
    const publicationStart = INTAKE_ROUTES.indexOf("publish('medicalLabDirectIntake.created'");
    const publicationEnd = INTAKE_ROUTES.indexOf('return res.status(201)', publicationStart);
    const publication = INTAKE_ROUTES.slice(publicationStart, publicationEnd);
    expect(publication).not.toContain('customerName');
    expect(publication).not.toContain('customerPhone');
    expect(INTAKE_ROUTES).toContain('FOR UPDATE');
  });

  it('exposes saved-price QR payment only to effective finance readers of direct laboratory orders', () => {
    const detailStart = ROUTES.indexOf("medicalLabLifecycleRouter.get('/orders/:id'");
    const detailEnd = ROUTES.indexOf('\nmedicalLabLifecycleRouter.', detailStart + 1);
    const detailRoute = ROUTES.slice(detailStart, detailEnd === -1 ? ROUTES.length : detailEnd);
    expect(ROUTES).toContain('medicalLabEffectiveCapabilities(roles, policy)');
    expect(detailRoute).toContain("order.source !== 'CLINIC_REFERRAL'");
    expect(detailRoute).toContain("String(req.user?.organizationType || '').toUpperCase() === 'LABORATORY'");
    expect(detailRoute).toContain("capabilities.includes('finance.read')");
    expect(detailRoute).toContain("refType: 'medical_lab_order'");
    expect(detailRoute).toContain("status: { in: ['pending', 'paid', 'refunded'] }");
    expect(detailRoute).toContain('amountMinor: currentPayment.amount.toString()');
    expect(detailRoute).toContain("typeof paymentMeta.qr === 'string'");
    expect(detailRoute).toContain('tests: serializeBigInt(visibleTests)');
    expect(PAYMENT_ROUTES).toContain('if (order.isDirect && (!rows.length || rows.some((row) => row.priceMinor === null))) return null;');
    expect(PAYMENT_ROUTES).toContain('!medicalLabOrderAcceptsPayment(order.status)');
    expect(PAYMENT_ROUTES).toContain('!medicalLabOrderAcceptsPayment(currentOrder.status)');
  });

  it('separates production order visibility from direct-customer identity and test pricing', () => {
    const detailStart = ROUTES.indexOf("medicalLabLifecycleRouter.get('/orders/:id'");
    const detailEnd = ROUTES.indexOf('\nmedicalLabLifecycleRouter.', detailStart + 1);
    const detailRoute = ROUTES.slice(detailStart, detailEnd === -1 ? ROUTES.length : detailEnd);
    expect(detailRoute).toContain("capabilities.includes('intake.read')");
    expect(detailRoute).toContain("capabilities.includes('finance.read')");
    expect(detailRoute).toContain('directCustomerName: canReadDirectCustomerIdentity ? order.directCustomerName : null');
    expect(detailRoute).toContain('directCustomerPhone: canReadDirectCustomerIdentity ? order.directCustomerPhone : null');
    expect(detailRoute).toContain('priceMinor: null');
    expect(detailRoute).toContain('order: visibleOrder');
    expect(detailRoute).toContain('tests: serializeBigInt(visibleTests)');
    expect(detailRoute).toContain('const canReadFinancialDetails = isLaboratoryWorkspace');
    expect(detailRoute).toContain("? capabilities.includes('finance.read')");
    expect(detailRoute).toContain("!permissionPolicy.denied.includes('billing.read')");
    expect(detailRoute).toContain("permissionsSatisfy(new Set(permissionPolicy.permissions), 'billing.read')");
    expect(detailRoute).toContain('partnerPriceMinorSnapshot: canReadFinancialDetails ? order.partnerPriceMinorSnapshot?.toString() ?? null : null');
    expect(detailRoute).toContain("const canReadDirectCustomerIdentity = !isLaboratoryWorkspace || capabilities.includes('intake.read')");
  });

  it('serializes QR creation with cancellation and blocks cancellation while payment is pending', () => {
    expect(PAYMENT_ROUTES).toContain('FROM "medical_lab_orders" WHERE "id" = $1 FOR UPDATE');
    expect(ORDER_STATUS_ROUTE).toContain('FROM "medical_lab_orders" WHERE "id"=$1 FOR UPDATE');
    expect(ORDER_STATUS_ROUTE).toContain("if (next === 'cancelled')");
    expect(ORDER_STATUS_ROUTE).toContain('tx.payment.findFirst');
    expect(ORDER_STATUS_ROUTE).toContain("status: 'pending'");
    expect(ORDER_STATUS_ROUTE).toContain('MEDICAL_LAB_PAYMENT_PENDING_CANCELLATION_BLOCKED');
  });

  it('preserves the actual direct-intake origin in order metadata and audit', () => {
    expect(DIRECT_ORDER_ROUTE).toContain('source: intake.source');
    expect(DIRECT_ORDER_ROUTE).toContain('source: intake.source,');
    expect(DIRECT_ORDER_ROUTE).not.toContain("testId: test.id, source: 'WALK_IN'");
  });

  it('keeps enquiry capture separate from a direct order and never creates a fake clinic or patient', () => {
    expect(INTAKE_ROUTES).not.toContain('INSERT INTO "medical_lab_orders"');
    expect(INTAKE_ROUTES).not.toContain('clinicId');
    expect(MIGRATION).not.toContain('"clinicId"');
    expect(MIGRATION).not.toContain('REFERENCES "clinics"');

    expect(DIRECT_ORDER_ROUTE).toContain('INSERT INTO "medical_lab_orders"');
    expect(DIRECT_ORDER_ROUTE).toContain('VALUES ($1,NULL,NULL,NULL,$2');
    expect(DIRECT_ORDER_ROUTE).toContain('"sourceIntakeId"');
    expect(DIRECT_ORDER_ROUTE).not.toContain('INSERT INTO "clinics"');
    expect(DIRECT_ORDER_ROUTE).not.toContain('INSERT INTO "patients"');
  });
});
