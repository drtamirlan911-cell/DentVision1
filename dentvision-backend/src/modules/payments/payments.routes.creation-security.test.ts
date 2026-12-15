// @vitest-environment node
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const PAYMENT_ROUTE_SOURCE = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/payments/payments.routes.ts'), 'utf8');

const m = vi.hoisted(() => ({
  user: { id: 'authenticated-user', role: 'DOCTOR', clinicId: 'clinic-owned' } as any,
  paymentCreate: vi.fn(),
  paymentFindUnique: vi.fn(),
  paymentUpdateMany: vi.fn(),
  paymentFindUniqueOrThrow: vi.fn(),
  appointmentFindFirst: vi.fn(),
  invoiceFindFirst: vi.fn(),
  organizationFindFirst: vi.fn(),
  personRoleFindMany: vi.fn(),
  personFindFirst: vi.fn(),
  partnerBranchInvoiceFindFirst: vi.fn(),
  partnerBranchInvoiceFindUnique: vi.fn(),
  partnerBranchInvoiceUpdate: vi.fn(),
  paymentFindFirst: vi.fn(),
  transactionFindMany: vi.fn(),
  transaction: vi.fn(),
  queryRawUnsafe: vi.fn(),
  orderFindUnique: vi.fn(),
  labOrderFindUnique: vi.fn(),
  labOrderUpdate: vi.fn(),
  courseFindUnique: vi.fn(),
  providerCreate: vi.fn(),
  providerStatus: vi.fn(),
  getClinicGatewayStatus: vi.fn(),
  createClinicKaspiPayment: vi.fn(),
  loadClinicPaymentsConfig: vi.fn(),
  assertClinicBillingAccess: vi.fn(),
  assertOrgAccess: vi.fn(),
  resolveClinicMemberAccess: vi.fn(),
  assertClinicOrgAccess: vi.fn(),
  resolveClinicSubscriptionAccess: vi.fn(),
  resolveOrganizationIdForClinic: vi.fn(),
  resolveClinicBranchAccess: vi.fn(),
  reserveIdempotencyKey: vi.fn(),
  completeIdempotencyKey: vi.fn(),
  deleteIdempotencyKey: vi.fn(),
  auditFromReq: vi.fn(),
  writeAuditLog: vi.fn(),
  resolveUserPermissionPolicy: vi.fn(async () => ({ permissions: [], denied: [] })),
}));

vi.mock('../../lib/prisma.js', () => ({
  default: {
    payment: { create: m.paymentCreate, findUnique: m.paymentFindUnique, updateMany: m.paymentUpdateMany },
    transaction: { findMany: m.transactionFindMany },
    order: { findUnique: m.orderFindUnique },
    labOrder: { findUnique: m.labOrderFindUnique, update: m.labOrderUpdate },
    course: { findUnique: m.courseFindUnique },
    appointment: { findFirst: m.appointmentFindFirst },
    invoice: { findFirst: m.invoiceFindFirst },
    organization: { findFirst: m.organizationFindFirst },
    personRole: { findMany: m.personRoleFindMany },
    person: { findFirst: m.personFindFirst },
    partnerBranchSubscriptionInvoice: {
      findFirst: m.partnerBranchInvoiceFindFirst,
      findUnique: m.partnerBranchInvoiceFindUnique,
      update: m.partnerBranchInvoiceUpdate,
    },
    $transaction: m.transaction,
    $queryRawUnsafe: m.queryRawUnsafe,
  },
}));
vi.mock('../../middleware/auth.js', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.user = m.user; next(); },
}));
vi.mock('../../lib/helpers.js', () => ({ uid: () => 'test-id' }));
vi.mock('../../lib/money.js', () => ({
  serializeBigInt: (value: any) => JSON.parse(JSON.stringify(value, (_key, val) => typeof val === 'bigint' ? val.toString() : val)),
  tengeToMinor: (tenge: number) => BigInt(Math.round(tenge * 100)),
  parseTengeToMinor: (tenge: number | string) => BigInt(Math.round(Number(tenge) * 100)),
}));
vi.mock('../finance/finance.service.js', () => ({ recordSaleTx: vi.fn() }));
vi.mock('../finance/revenue.service.js', () => ({ writeRevenue: vi.fn() }));
vi.mock('../../config.js', () => ({
  env: { NODE_ENV: 'test', KASPI_CALLBACK_SECRET: 'test-secret-with-at-least-32-characters' },
}));
vi.mock('./kaspi.provider.js', () => ({
  providers: {
    kaspi_qr: { name: 'kaspi_qr', createPayment: m.providerCreate, getPaymentStatus: m.providerStatus },
  },
  markMockPaymentStatus: vi.fn(),
  verifyKaspiCallbackAuth: vi.fn(() => ({ ok: true })),
  withPaymentQr: (payment: any, qr?: string | null) => ({ ...payment, qr: qr || null, qrUrl: qr || null }),
}));
vi.mock('./clinicPayments.js', () => ({
  ClinicPaymentsError: class ClinicPaymentsError extends Error { status = 400; code = 'CLINIC_PAYMENTS'; },
  createClinicKaspiPayment: m.createClinicKaspiPayment,
  getClinicGatewayStatus: m.getClinicGatewayStatus,
  loadClinicPaymentsConfig: m.loadClinicPaymentsConfig,
}));
vi.mock('../../lib/clinicBranchAccess.js', () => ({
  resolveClinicBranchAccess: m.resolveClinicBranchAccess,
}));
vi.mock('../../lib/orgContext.js', () => ({
  assertOrgAccess: m.assertOrgAccess,
  assertClinicOrgAccess: m.assertClinicOrgAccess,
  resolveClinicAccess: m.resolveClinicMemberAccess,
  resolveOrganizationIdForClinic: m.resolveOrganizationIdForClinic,
}));
vi.mock('../../lib/resolvePermissions.js', () => ({
  resolveUserPermissions: vi.fn(async () => ['billing.manage']),
  resolveUserPermissionPolicy: m.resolveUserPermissionPolicy,
}));
vi.mock('../billing/planEntitlements.js', () => ({
  resolveClinicAccess: m.resolveClinicSubscriptionAccess,
}));
vi.mock('../billing/clinicSubscription.service.js', () => ({
  assertClinicBillingAccess: m.assertClinicBillingAccess,
  getClinicSubscriptionAmountMinor: (plan: string, months: unknown) => {
    const monthly: Record<string, bigint> = {
      starter: 1_990_000n,
      professional: 3_990_000n,
      enterprise: 7_990_000n,
    };
    if (typeof months !== 'number' || !Number.isInteger(months) || months < 1 || months > 24 || !monthly[plan]) return null;
    return monthly[plan] * BigInt(months);
  },
  isSaasPlanId: (plan: string) => ['starter', 'professional', 'enterprise'].includes(plan),
}));
vi.mock('../../lib/orderStatus.js', () => ({ canTransitionOrder: () => true }));
vi.mock('../compliance/audit.service.js', () => ({
  auditFromReq: m.auditFromReq,
  writeAuditLog: m.writeAuditLog,
}));
vi.mock('../../lib/idempotency.js', () => ({
  reserveIdempotencyKey: m.reserveIdempotencyKey,
  completeIdempotencyKey: m.completeIdempotencyKey,
  deleteIdempotencyKey: m.deleteIdempotencyKey,
}));

import { paymentsRouter } from './payments.routes.js';

let server: Server;
let baseUrl = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/payments', paymentsRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
});

beforeEach(() => {
  vi.clearAllMocks();
  m.user = { id: 'authenticated-user', role: 'DOCTOR', clinicId: 'clinic-owned', branchId: 'branch-1', assignedBranchId: 'branch-1', branchIds: ['branch-1'] };
  m.reserveIdempotencyKey.mockResolvedValue({ status: 'reserved' });
  m.completeIdempotencyKey.mockResolvedValue(undefined);
  m.deleteIdempotencyKey.mockResolvedValue(undefined);
  m.assertClinicBillingAccess.mockResolvedValue({ role: 'OWNER' });
  m.resolveClinicSubscriptionAccess.mockResolvedValue({ writeBlocked: false });
  m.assertOrgAccess.mockResolvedValue(true);
  m.assertClinicOrgAccess.mockResolvedValue(true);
  m.resolveOrganizationIdForClinic.mockImplementation((clinicId: string) => clinicId);
  m.resolveClinicBranchAccess.mockResolvedValue({ roleScope: 'ASSIGNED', branchId: 'branch-1', allowedBranchIds: ['branch-1'] });
  m.queryRawUnsafe.mockResolvedValue([]);
  m.resolveClinicMemberAccess.mockResolvedValue({ role: 'OWNER' });
  m.appointmentFindFirst.mockResolvedValue({ id: 'appointment-1', clinicId: 'clinic-owned', branchId: 'branch-1' });
  m.invoiceFindFirst.mockResolvedValue({
    id: 'invoice-1', clinicId: 'clinic-owned', amount: 1000, paidAmount: 0, status: 'unpaid',
    patient: { branchId: 'branch-1' },
  });
  m.organizationFindFirst.mockResolvedValue({
    id: 'org-center-1', type: 'DIAGNOSTIC_CENTER', originalType: 'DiagnosticCenter',
  });
  m.personRoleFindMany.mockResolvedValue([]);
  m.resolveUserPermissionPolicy.mockResolvedValue({ permissions: [], denied: [] });
  m.personFindFirst.mockResolvedValue({ personRoles: [] });
  m.partnerBranchInvoiceFindFirst.mockResolvedValue(null);
  m.partnerBranchInvoiceFindUnique.mockResolvedValue(null);
  m.partnerBranchInvoiceUpdate.mockResolvedValue({});
  m.paymentFindFirst.mockResolvedValue(null);
  m.orderFindUnique.mockResolvedValue(null);
  m.labOrderFindUnique.mockResolvedValue({
    id: 'lab-order-1',
    clinicId: 'clinic-owned',
    status: 'delivered',
    serviceId: 'service-1',
    servicePriceSnapshot: 15000,
    files: { meta: {
      laboratoryId: 'lab-1',
      clinicAcceptance: { status: 'accepted', shipmentId: 'shipment-1' },
    } },
    dentalLabShipments: [{
      id: 'shipment-1',
      laboratoryId: 'lab-1',
      status: 'delivered',
      deliveredAt: new Date('2026-11-24T10:00:00.000Z'),
      proofUrl: 'https://proof.example/receipt',
      recipientName: 'Clinic Reception',
    }],
    patient: { branchId: 'branch-1' },
    dentalLabInvoice: { id: 'invoice-1', amountMinor: 1_500_000n, status: 'issued', paymentId: null },
  });
  m.labOrderUpdate.mockResolvedValue({ id: 'lab-order-1' });
  m.courseFindUnique.mockResolvedValue({ id: 'course-1', price: 39900, lecturerId: 'lecturer-1', academyId: 'academy-1' });
  m.providerCreate.mockResolvedValue({ externalId: 'gateway-payment-1', qr: 'https://pay.example/qr' });
  m.providerStatus.mockResolvedValue('pending');
  m.getClinicGatewayStatus.mockResolvedValue('pending');
  m.createClinicKaspiPayment.mockResolvedValue({ externalId: 'clinic-payment-1', qr: 'https://clinic.example/qr', provider: 'clinic_kaspi', mode: 'static' });
  m.loadClinicPaymentsConfig.mockResolvedValue({
    clinic: { id: 'clinic-owned', name: 'Test Clinic' },
    cfg: { mode: 'static' },
  });
  m.paymentUpdateMany.mockResolvedValue({ count: 1 });
  m.paymentFindUniqueOrThrow.mockResolvedValue({
    id: 'payment-clinic-confirm',
    status: 'paid',
    meta: { qr: 'https://clinic.example/qr' },
  });
  m.transaction.mockImplementation(async (callback: any) => callback({
    payment: {
      updateMany: m.paymentUpdateMany,
      findUniqueOrThrow: m.paymentFindUniqueOrThrow,
      findFirst: m.paymentFindFirst,
      create: m.paymentCreate,
    },
    partnerBranchSubscriptionInvoice: {
      findUnique: m.partnerBranchInvoiceFindUnique,
      update: m.partnerBranchInvoiceUpdate,
    },
    labOrder: {
      findUnique: m.labOrderFindUnique,
      update: m.labOrderUpdate,
    },
    organization: { findFirst: m.organizationFindFirst },
    person: { findFirst: m.personFindFirst },
    personRole: { findMany: m.personRoleFindMany },
    $queryRawUnsafe: m.queryRawUnsafe,
    $queryRaw: vi.fn(async () => []),
  }));
  m.paymentCreate.mockImplementation(async ({ data }: any) => ({
    id: 'payment-created-1',
    ...data,
    createdAt: new Date('2026-10-17T08:00:00Z'),
  }));
  m.auditFromReq.mockResolvedValue(undefined);
});

async function postPayment(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const response = await fetch(`${baseUrl}/api/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { response, body: await response.json() as any };
}

async function postConfirm(paymentId: string) {
  const response = await fetch(`${baseUrl}/api/payments/${paymentId}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  return { response, body: await response.json() as any };
}

async function postRefund(paymentId: string) {
  const response = await fetch(`${baseUrl}/api/payments/${paymentId}/refund`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'refund-read-only-test' },
    body: JSON.stringify({ amountMinor: '10000', reason: 'test' }),
  });
  return { response, body: await response.json() as any };
}

async function postClinicCallback(clinicId: string, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const response = await fetch(`${baseUrl}/api/payments/callbacks/kaspi/clinic/${clinicId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { response, body: await response.json() as any };
}

async function postPlatformCallback(body: Record<string, unknown>) {
  const response = await fetch(`${baseUrl}/api/payments/callbacks/kaspi`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { response, body: await response.json() as any };
}

describe('payment creation server-side pricing and metadata protection', () => {
  it('rejects a subscription amount below the current server price with 409 before reserving idempotency', async () => {
    const { response, body } = await postPayment({
      amountMinor: '1',
      refType: 'subscription',
      refId: 'clinic-owned',
      meta: { saasPlan: 'professional', months: 1 },
    });
    expect(response.status).toBe(409);
    expect(body.ok).toBe(false);
    expect(m.reserveIdempotencyKey).not.toHaveBeenCalled();
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('rejects unknown plan ids and out-of-range months instead of trusting client entitlements', async () => {
    const badPlan = await postPayment({
      amountMinor: '3990000', refType: 'subscription', refId: 'clinic-owned',
      meta: { saasPlan: 'network', months: 1 },
    });
    expect(badPlan.response.status).toBe(400);
    const badMonths = await postPayment({
      amountMinor: '99750000', refType: 'subscription', refId: 'clinic-owned',
      meta: { saasPlan: 'professional', months: 25 },
    });
    expect(badMonths.response.status).toBe(400);
    expect(m.providerCreate).not.toHaveBeenCalled();
  });

  it('denies billing a different clinic before creating a provider payment', async () => {
    m.assertClinicBillingAccess.mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403 }));
    const { response } = await postPayment({
      amountMinor: '3990000', refType: 'subscription', refId: 'other-clinic',
      meta: { saasPlan: 'professional', months: 1, clinicId: 'clinic-owned', userId: 'attacker' },
    });
    expect(response.status).toBe(403);
    expect(m.assertClinicBillingAccess).toHaveBeenCalledWith('authenticated-user', 'other-clinic');
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('forces payer, clinic, merchant scope and QR from server data after client metadata', async () => {
    const { response, body } = await postPayment({
      amountMinor: '3990000',
      domain: 'crm',
      refType: 'subscription',
      refId: 'clinic-owned',
      meta: {
        saasPlan: 'professional',
        months: 1,
        userId: 'attacker-user',
        clinicId: 'other-clinic',
        merchantScope: 'clinic',
        clinicPayMode: 'static',
        qr: 'https://attacker.example/fake-qr',
      },
    });
    expect(response.status).toBe(201);
    const saved = m.paymentCreate.mock.calls[0][0].data;
    expect(saved.provider).toBe('kaspi_qr');
    expect(saved.meta.userId).toBe('authenticated-user');
    expect(saved.meta.clinicId).toBe('clinic-owned');
    expect(saved.meta.merchantScope).toBe('platform');
    expect(saved.meta.clinicPayMode).toBeUndefined();
    expect(saved.meta.qr).toBe('https://pay.example/qr');
    expect(m.providerCreate).toHaveBeenCalledWith({ amountMinor: 3_990_000n, refId: 'clinic-owned' });
    expect(body.ok).toBe(true);
  });

  it('creates a dental-lab payment only for a delivered order at its immutable service price', async () => {
    const { response, body } = await postPayment({
      amountMinor: '1500000',
      refType: 'dental_lab_order',
      refId: 'lab-order-1',
      invoiceId: 'invoice-1',
      domain: 'crm', // Client cannot reroute a platform invoice to the clinic cashier.
      sellerType: 'PLATFORM',
      sellerId: 'attacker-seller',
      meta: { laboratoryId: 'attacker-lab', labOrderId: 'attacker-order', clinicId: 'attacker-clinic', branchId: 'attacker-branch' },
    });
    expect(response.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(m.reserveIdempotencyKey).toHaveBeenCalledWith('dental-lab-invoice:invoice-1');
    expect(m.providerCreate).toHaveBeenCalledWith({ amountMinor: 1_500_000n, refId: 'lab-order-1' });
    const saved = m.paymentCreate.mock.calls[0][0].data;
    expect(saved.refType).toBe('dental_lab_order');
    expect(saved.domain).toBe('dental_lab');
    expect(saved.sellerType).toBe('LABORATORY');
    expect(saved.sellerId).toBe('lab-1');
    expect(saved.meta).toMatchObject({
      userId: 'authenticated-user',
      clinicId: 'clinic-owned',
      laboratoryId: 'lab-1',
      labOrderId: 'lab-order-1',
      invoiceId: 'invoice-1',
      branchId: 'branch-1',
      merchantScope: 'platform',
    });
  });

  it('rejects a dental-lab payment with a client-submitted amount that differs from the service snapshot', async () => {
    const { response } = await postPayment({
      amountMinor: '1499999',
      refType: 'dental_lab_order',
      refId: 'lab-order-1',
      invoiceId: 'invoice-1',
      meta: {},
    });
    expect(response.status).toBe(409);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
    expect(m.reserveIdempotencyKey).not.toHaveBeenCalled();
  });

  it('rejects dental-lab payment before partner delivery', async () => {
    m.labOrderFindUnique.mockResolvedValueOnce({
      id: 'lab-order-1', clinicId: 'clinic-owned', status: 'ready', serviceId: 'service-1',
      servicePriceSnapshot: 15000, files: { meta: { laboratoryId: 'lab-1' } }, patient: { branchId: 'branch-1' },
    });
    const { response } = await postPayment({
      amountMinor: '1500000', refType: 'dental_lab_order', refId: 'lab-order-1', meta: {},
    });
    expect(response.status).toBe(409);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('rejects dental-lab payment from a user without access to the order branch', async () => {
    m.user = { id: 'authenticated-user', role: 'DOCTOR', clinicId: 'clinic-owned', branchId: 'another-branch', branchIds: ['another-branch'] };
    m.resolveClinicBranchAccess.mockResolvedValue({ roleScope: 'ASSIGNED', branchId: 'another-branch', allowedBranchIds: ['another-branch'] });
    const { response } = await postPayment({
      amountMinor: '1500000', refType: 'dental_lab_order', refId: 'lab-order-1', meta: {},
    });
    expect(response.status).toBe(403);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('does not let OWNER read or settle a dental-lab invoice from an archived/unassigned branch', async () => {
    m.user = { id: 'authenticated-user', role: 'OWNER', clinicId: 'clinic-owned', branchId: null, branchIds: [] };
    m.resolveClinicBranchAccess.mockResolvedValue(null);
    const { response } = await postPayment({
      amountMinor: '1500000', refType: 'dental_lab_order', refId: 'lab-order-1', meta: {},
    });
    expect(response.status).toBe(403);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
    expect(m.reserveIdempotencyKey).not.toHaveBeenCalled();
  });

  it('narrows an OWNER dental-lab payment to the selected active branch', async () => {
    m.user = { id: 'authenticated-user', role: 'OWNER', clinicId: 'clinic-owned', branchId: 'branch-1' };
    m.resolveClinicBranchAccess.mockResolvedValue({
      roleScope: 'ORGANIZATION',
      branchId: 'branch-1',
      allowedBranchIds: ['branch-1', 'branch-2'],
    });
    m.labOrderFindUnique.mockResolvedValue({
      id: 'lab-order-1',
      clinicId: 'clinic-owned',
      status: 'delivered',
      serviceId: 'service-1',
      servicePriceSnapshot: 15000,
      files: { meta: { laboratoryId: 'lab-1' } },
      patient: { branchId: 'branch-2' },
      dentalLabInvoice: { id: 'invoice-1', amountMinor: 1_500_000n, status: 'issued', paymentId: null },
    });
    const { response } = await postPayment({
      amountMinor: '1500000', refType: 'dental_lab_order', refId: 'lab-order-1',
      meta: { invoiceId: 'invoice-1' },
    });
    expect(response.status).toBe(403);
    expect(m.resolveClinicBranchAccess).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'authenticated-user',
      clinicId: 'clinic-owned',
      requestedBranchId: 'branch-1',
    }));
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('allows a clinicless medical-lab order to be paid from its own active laboratory workspace', async () => {
    m.user = {
      id: 'lab-finance-user',
      role: 'STUDENT',
      organizationId: 'org-lab-1',
      organizationOriginalId: 'lab-1',
      organizationType: 'LABORATORY',
      branchId: 'lab-branch-1',
      assignedBranchId: 'lab-branch-1',
    } as any;
    m.organizationFindFirst.mockResolvedValue({
      id: 'org-lab-1',
      type: 'LABORATORY',
      originalId: 'lab-1',
    });
    m.personFindFirst.mockResolvedValue({
      personRoles: [{ role: { key: 'medical_lab_finance' } }],
    });
    const directOrder = {
      clinicId: null,
      labId: 'lab-1',
      branchId: 'lab-branch-1',
      source: 'PUBLIC_ONLINE',
      status: 'ordered',
    };
    m.queryRawUnsafe
      .mockResolvedValueOnce([directOrder])
      .mockResolvedValueOnce([{ id: 'lab-branch-1' }])
      .mockResolvedValueOnce([{ priceMinor: 10000n, price: 99999 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([directOrder])
      .mockResolvedValueOnce([{ id: 'lab-branch-1' }])
      .mockResolvedValueOnce([{ priceMinor: 10000n, price: null }]);

    const { response, body } = await postPayment({
      amountMinor: '10000',
      refType: 'medical_lab_order',
      refId: 'medical-order-direct',
      meta: { clinicId: 'attacker-clinic', laboratoryId: 'attacker-lab', branchId: 'attacker-branch' },
    });

    expect(response.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(m.providerCreate).toHaveBeenCalledWith({ amountMinor: 10000n, refId: 'medical-order-direct' });
    const created = m.paymentCreate.mock.calls[0][0].data;
    expect(created.sellerType).toBe('LABORATORY');
    expect(created.sellerId).toBe('lab-1');
    expect(created.domain).toBe('medical_lab');
    expect(created.meta.laboratoryId).toBe('lab-1');
    expect(created.meta.branchId).toBe('lab-branch-1');
    expect(created.meta.clinicId).toBeUndefined();
    expect(created.meta.merchantScope).toBe('platform');
  });

  it('denies direct medical-lab payment outside the owning laboratory finance role', async () => {
    m.queryRawUnsafe.mockResolvedValueOnce([{
      clinicId: null,
      labId: 'lab-1',
      branchId: 'lab-branch-1',
      source: 'WALK_IN',
      status: 'ordered',
    }]);

    const { response, body } = await postPayment({
      amountMinor: '10000',
      refType: 'medical_lab_order',
      refId: 'medical-order-direct',
      meta: {},
    });

    expect(response.status).toBe(403);
    expect(body.ok).toBe(false);
    expect(m.queryRawUnsafe).toHaveBeenCalledTimes(1);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('rejects creating a medical-lab payment for an archived patient branch', async () => {
    m.queryRawUnsafe.mockResolvedValueOnce([{
      clinicId: 'clinic-owned',
      labId: 'lab-1',
      branchId: 'branch-archived',
      status: 'ordered',
    }]);

    const { response, body } = await postPayment({
      amountMinor: '10000',
      refType: 'medical_lab_order',
      refId: 'medical-order-archived',
      meta: {},
    });

    expect(response.status).toBe(403);
    expect(body.ok).toBe(false);
    expect(m.queryRawUnsafe).toHaveBeenCalledTimes(1);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('allows a direct diagnostic booking payment only for the center finance role and captured booking price', async () => {
    m.user = {
      id: 'center-finance-user',
      role: 'STUDENT',
      organizationId: 'org-center-1',
      organizationOriginalId: 'center-1',
      organizationType: 'DIAGNOSTIC_CENTER',
      branchId: 'branch-1',
      assignedBranchId: 'branch-1',
    } as any;
    m.organizationFindFirst.mockResolvedValue({
      id: 'org-center-1',
      type: 'DIAGNOSTIC_CENTER',
      originalType: 'DiagnosticCenter',
      originalId: 'center-1',
    });
    m.personRoleFindMany.mockResolvedValue([{ role: { key: 'DIAGNOSTIC_FINANCE' } }]);
    const booking = {
      centerId: 'center-1',
      branchId: 'branch-1',
      source: 'WALK_IN',
      status: 'confirmed',
      priceMinor: 125000n,
    };
    m.queryRawUnsafe
      .mockResolvedValueOnce([booking]) // preflight snapshot
      .mockResolvedValueOnce([{ id: 'branch-1' }]) // active branch
      .mockResolvedValueOnce([]) // booking row lock
      .mockResolvedValueOnce([booking]) // locked booking re-read
      .mockResolvedValueOnce([{ id: 'branch-1' }]); // locked branch re-check

    const { response, body } = await postPayment({
      amountMinor: '125000',
      refType: 'diagnostic_booking',
      refId: 'booking-direct-1',
      meta: { centerId: 'attacker-center', branchId: 'attacker-branch', clinicId: 'attacker-clinic' },
    });

    expect(response.status).toBe(201);
    expect(body.ok).toBe(true);
    const created = m.paymentCreate.mock.calls[0][0].data;
    expect(created.sellerType).toBe('DIAGNOSTIC_CENTER');
    expect(created.sellerId).toBe('center-1');
    expect(created.domain).toBe('diagnostics');
    expect(created.refType).toBe('diagnostic_booking');
    expect(created.refId).toBe('booking-direct-1');
    expect(created.meta.centerId).toBe('center-1');
    expect(created.meta.branchId).toBe('branch-1');
    expect(created.meta.merchantScope).toBe('platform');
    expect(created.meta.clinicId).toBeUndefined();
  });

  it('keeps a direct diagnostic payment reserved for reconciliation after a provider timeout', async () => {
    m.user = {
      id: 'center-finance-user',
      role: 'STUDENT',
      organizationId: 'org-center-1',
      organizationOriginalId: 'center-1',
      organizationType: 'DIAGNOSTIC_CENTER',
      branchId: 'branch-1',
      assignedBranchId: 'branch-1',
    } as any;
    m.organizationFindFirst.mockResolvedValue({
      id: 'org-center-1',
      type: 'DIAGNOSTIC_CENTER',
      originalType: 'DiagnosticCenter',
      originalId: 'center-1',
    });
    m.personRoleFindMany.mockResolvedValue([{ role: { key: 'DIAGNOSTIC_FINANCE' } }]);
    const booking = {
      centerId: 'center-1',
      branchId: 'branch-1',
      source: 'WALK_IN',
      status: 'confirmed',
      priceMinor: 125000n,
    };
    m.queryRawUnsafe
      .mockResolvedValueOnce([booking]) // preflight snapshot
      .mockResolvedValueOnce([{ id: 'branch-1' }]) // active branch
      .mockResolvedValueOnce([]) // booking row lock
      .mockResolvedValueOnce([booking]) // locked booking re-read
      .mockResolvedValueOnce([{ id: 'branch-1' }]); // locked branch re-check
    m.providerCreate.mockRejectedValueOnce(new Error('simulated provider timeout'));

    const { response, body } = await postPayment({
      amountMinor: '125000',
      refType: 'diagnostic_booking',
      refId: 'booking-provider-timeout',
      meta: {},
    });

    expect(response.status).toBe(502);
    expect(body).toMatchObject({
      ok: false,
      code: 'PAYMENT_PROVIDER_PROVISIONING_UNKNOWN',
      paymentId: 'payment-created-1',
      reconciliationRequired: true,
    });
    expect(m.providerCreate).toHaveBeenCalledTimes(1);
    expect(m.paymentCreate).toHaveBeenCalledTimes(1);
    expect(m.paymentUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'payment-created-1', status: 'pending', externalId: null },
      data: {
        meta: expect.objectContaining({
          providerProvisioning: expect.objectContaining({
            state: 'UNKNOWN',
            reconciledAt: null,
          }),
        }),
      },
    }));
    expect(m.completeIdempotencyKey).toHaveBeenCalled();
    expect(m.deleteIdempotencyKey).not.toHaveBeenCalled();
  });

  it('denies a direct diagnostic booking payment to roles without billing.manage', async () => {
    m.user = {
      id: 'center-admin-user',
      role: 'STUDENT',
      organizationId: 'org-center-1',
      organizationOriginalId: 'center-1',
      organizationType: 'DIAGNOSTIC_CENTER',
      branchId: 'branch-1',
    } as any;
    m.organizationFindFirst.mockResolvedValue({
      id: 'org-center-1',
      type: 'DIAGNOSTIC_CENTER',
      originalType: 'DiagnosticCenter',
      originalId: 'center-1',
    });
    m.personRoleFindMany.mockResolvedValue([{ role: { key: 'DIAGNOSTIC_ADMIN' } }]);
    m.queryRawUnsafe.mockResolvedValueOnce([{
      centerId: 'center-1',
      branchId: 'branch-1',
      source: 'PUBLIC_ONLINE',
      status: 'confirmed',
      priceMinor: 125000n,
    }]);

    const { response, body } = await postPayment({
      amountMinor: '125000',
      refType: 'diagnostic_booking',
      refId: 'booking-direct-2',
      meta: {},
    });

    expect(response.status).toBe(403);
    expect(body.ok).toBe(false);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('honors a scoped ALLOW override for direct diagnostic billing without widening its branch', async () => {
    m.user = {
      id: 'center-admin-user', role: 'STUDENT', organizationId: 'org-center-1',
      organizationOriginalId: 'center-1', organizationType: 'DIAGNOSTIC_CENTER', branchId: 'branch-1',
    } as any;
    m.organizationFindFirst.mockResolvedValue({
      id: 'org-center-1', type: 'DIAGNOSTIC_CENTER', originalType: 'DiagnosticCenter', originalId: 'center-1',
    });
    m.personRoleFindMany.mockResolvedValue([{ role: { key: 'DIAGNOSTIC_ADMIN' } }]);
    m.resolveUserPermissionPolicy.mockResolvedValue({ permissions: ['billing.manage'], denied: [] });
    m.queryRawUnsafe
      .mockResolvedValueOnce([{ centerId: 'center-1', branchId: 'branch-1', source: 'PUBLIC_ONLINE', status: 'confirmed', priceMinor: 125000n }])
      .mockResolvedValueOnce([{ id: 'branch-1' }])
      .mockResolvedValueOnce([{ id: 'booking-override-allow' }])
      .mockResolvedValueOnce([{ centerId: 'center-1', branchId: 'branch-1', source: 'PUBLIC_ONLINE', status: 'confirmed', priceMinor: 125000n }])
      .mockResolvedValueOnce([{ id: 'branch-1' }]);

    const { response, body } = await postPayment({
      amountMinor: '125000', refType: 'diagnostic_booking', refId: 'booking-override-allow', meta: {},
    });

    expect(response.status, JSON.stringify({ body, queryCalls: m.queryRawUnsafe.mock.calls })).toBe(201);
    expect(m.resolveUserPermissionPolicy).toHaveBeenCalledWith('center-admin-user', 'org-center-1');
    expect(m.providerCreate).toHaveBeenCalled();
  });

  it('lets an explicit DENY override stop inherited diagnostic-finance role permissions', async () => {
    m.user = {
      id: 'center-finance-user', role: 'STUDENT', organizationId: 'org-center-1',
      organizationOriginalId: 'center-1', organizationType: 'DIAGNOSTIC_CENTER', branchId: 'branch-1',
    } as any;
    m.organizationFindFirst.mockResolvedValue({
      id: 'org-center-1', type: 'DIAGNOSTIC_CENTER', originalType: 'DiagnosticCenter', originalId: 'center-1',
    });
    m.personRoleFindMany.mockResolvedValue([{ role: { key: 'DIAGNOSTIC_FINANCE' } }]);
    m.resolveUserPermissionPolicy.mockResolvedValue({ permissions: [], denied: ['billing.manage'] });
    m.queryRawUnsafe.mockResolvedValueOnce([{
      centerId: 'center-1', branchId: 'branch-1', source: 'PUBLIC_ONLINE', status: 'confirmed', priceMinor: 125000n,
    }]);

    const { response, body } = await postPayment({
      amountMinor: '125000', refType: 'diagnostic_booking', refId: 'booking-override-deny', meta: {},
    });

    expect(response.status, JSON.stringify({ body, queryCalls: m.queryRawUnsafe.mock.calls })).toBe(403);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('rejects a direct diagnostic booking amount that differs from its immutable price snapshot', async () => {
    m.user = {
      id: 'center-finance-user',
      role: 'STUDENT',
      organizationId: 'org-center-1',
      organizationOriginalId: 'center-1',
      organizationType: 'DIAGNOSTIC_CENTER',
      branchId: 'branch-1',
    } as any;
    m.organizationFindFirst.mockResolvedValue({ id: 'org-center-1', type: 'DIAGNOSTIC_CENTER', originalType: 'DiagnosticCenter', originalId: 'center-1' });
    m.personRoleFindMany.mockResolvedValue([{ role: { key: 'DIAGNOSTIC_FINANCE' } }]);
    m.queryRawUnsafe
      .mockResolvedValueOnce([{
        centerId: 'center-1',
        branchId: 'branch-1',
        source: 'PUBLIC_ONLINE',
        status: 'confirmed',
        priceMinor: 125000n,
      }])
      .mockResolvedValueOnce([{ id: 'branch-1' }]);

    const { response, body } = await postPayment({
      amountMinor: '124999',
      refType: 'diagnostic_booking',
      refId: 'booking-direct-3',
      meta: {},
    });

    expect(response.status, JSON.stringify({ body, queryCalls: m.queryRawUnsafe.mock.calls })).toBe(409);
    expect(body.ok).toBe(false);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('creates a direct medical-lab QR from the saved price snapshot for the owning finance team', async () => {
    m.user = {
      id: 'lab-finance-user', role: 'STUDENT', organizationId: 'org-lab-1',
      organizationOriginalId: 'lab-1', organizationType: 'LABORATORY',
      branchId: 'lab-branch-1', assignedBranchId: 'lab-branch-1',
    } as any;
    m.organizationFindFirst.mockResolvedValue({
      id: 'org-lab-1', type: 'LABORATORY', originalId: 'lab-1',
    });
    m.personFindFirst.mockResolvedValue({
      personRoles: [{ role: { key: 'medical_lab_finance' } }],
    });
    const directOrder = {
      clinicId: null, labId: 'lab-1', branchId: 'lab-branch-1',
      source: 'PUBLIC_ONLINE', status: 'ordered',
    };
    const savedPrice = [{ priceMinor: 10000n, price: 99999 }];
    m.queryRawUnsafe
      .mockResolvedValueOnce([directOrder])
      .mockResolvedValueOnce([{ id: 'lab-branch-1' }])
      .mockResolvedValueOnce(savedPrice)
      .mockResolvedValueOnce([{ id: 'medical-order-direct' }])
      .mockResolvedValueOnce([directOrder])
      .mockResolvedValueOnce([{ id: 'lab-branch-1' }])
      .mockResolvedValueOnce(savedPrice);

    const { response, body } = await postPayment({
      amountMinor: '10000', refType: 'medical_lab_order',
      refId: 'medical-order-direct', meta: { branchId: 'attacker-branch' },
    });

    expect(response.status, JSON.stringify({ body, queryCalls: m.queryRawUnsafe.mock.calls })).toBe(201);
    expect(body.ok).toBe(true);
    expect(m.providerCreate).toHaveBeenCalledWith({ amountMinor: 10000n, refId: 'medical-order-direct' });
    expect(m.paymentCreate).toHaveBeenCalled();
    expect(m.paymentCreate.mock.calls[0][0].data.meta.branchId).toBe('lab-branch-1');
  });

  it('blocks direct medical-lab QR creation after the order is cancelled', async () => {
    m.user = {
      id: 'lab-finance-user', role: 'STUDENT', organizationId: 'org-lab-1',
      organizationOriginalId: 'lab-1', organizationType: 'LABORATORY',
      branchId: 'lab-branch-1', assignedBranchId: 'lab-branch-1',
    } as any;
    m.organizationFindFirst.mockResolvedValue({
      id: 'org-lab-1', type: 'LABORATORY', originalId: 'lab-1',
    });
    m.personFindFirst.mockResolvedValue({
      personRoles: [{ role: { key: 'medical_lab_finance' } }],
    });
    const activeOrder = {
      clinicId: null, labId: 'lab-1', branchId: 'lab-branch-1',
      source: 'PUBLIC_ONLINE', status: 'ordered',
    };
    const cancelledOrder = { ...activeOrder, status: 'cancelled' };
    m.queryRawUnsafe
      .mockResolvedValueOnce([activeOrder])
      .mockResolvedValueOnce([{ id: 'lab-branch-1' }])
      .mockResolvedValueOnce([{ priceMinor: 10000n, price: null }])
      .mockResolvedValueOnce([{ id: 'medical-order-cancelled' }])
      .mockResolvedValueOnce([cancelledOrder]);

    const { response, body } = await postPayment({
      amountMinor: '10000', refType: 'medical_lab_order',
      refId: 'medical-order-cancelled', meta: {},
    });

    expect(response.status, JSON.stringify({ body, queryCalls: m.queryRawUnsafe.mock.calls })).toBe(409);
    expect(body.ok).toBe(false);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('allows a medical-lab payment only for the active branch and immutable server price', async () => {
    const clinicOrder = {
      clinicId: 'clinic-owned',
      labId: 'lab-1',
      branchId: 'branch-1',
      source: 'CLINIC_REFERRAL',
      status: 'ordered',
    };
    m.queryRawUnsafe
      .mockResolvedValueOnce([clinicOrder])
      .mockResolvedValueOnce([{ priceMinor: 10000n, price: null }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([clinicOrder])
      .mockResolvedValueOnce([{ priceMinor: 10000n, price: null }]);

    const { response, body } = await postPayment({
      amountMinor: '10000',
      refType: 'medical_lab_order',
      refId: 'medical-order-active',
      meta: { userId: 'attacker', branchId: 'branch-attacker' },
    });

    expect(response.status, JSON.stringify({ body, queryCalls: m.queryRawUnsafe.mock.calls })).toBe(201);
    expect(body.ok).toBe(true);
    expect(m.providerCreate).toHaveBeenCalledWith({ amountMinor: 10000n, refId: 'medical-order-active' });
    expect(m.paymentCreate.mock.calls[0][0].data.meta.userId).toBe('authenticated-user');
    expect(m.paymentCreate.mock.calls[0][0].data.meta.branchId).not.toBe('branch-attacker');
  });

  it('denies confirmation of an existing medical-lab payment after its patient branch is archived', async () => {
    m.paymentFindUnique.mockResolvedValue({
      id: 'payment-medical-archived',
      provider: 'kaspi_qr',
      externalId: 'payment-medical-archived-external',
      amount: 10000n,
      status: 'pending',
      refType: 'medical_lab_order',
      refId: 'medical-order-archived',
      meta: { userId: 'authenticated-user', merchantScope: 'platform' },
    });
    m.queryRawUnsafe.mockResolvedValueOnce([{
      clinicId: 'clinic-owned',
      labId: 'lab-1',
      branchId: 'branch-archived',
    }]);

    const { response, body } = await postConfirm('payment-medical-archived');

    expect(response.status).toBe(403);
    expect(body.ok).toBe(false);
    expect(m.queryRawUnsafe).toHaveBeenCalledTimes(1);
    expect(m.providerStatus).not.toHaveBeenCalled();
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it('denies confirmation of a clinic invoice whose patient is no longer in active branch scope', async () => {
    m.paymentFindUnique.mockResolvedValue({
      id: 'payment-archived-invoice',
      provider: 'clinic_kaspi',
      externalId: 'clinic-archived-invoice',
      amount: 10000n,
      status: 'pending',
      refType: 'crm_invoice',
      refId: 'archived-invoice',
      meta: { clinicId: 'clinic-owned', merchantScope: 'clinic', branchId: 'branch-1' },
    });
    m.invoiceFindFirst.mockResolvedValueOnce(null);

    const { response, body } = await postConfirm('payment-archived-invoice');

    expect(response.status).toBe(403);
    expect(body.ok).toBe(false);
    expect(m.invoiceFindFirst).toHaveBeenCalledWith({
      where: {
        id: 'archived-invoice',
        clinicId: 'clinic-owned',
        deletedAt: null,
      },
      select: { patient: { select: { branchId: true } } },
    });
    expect(m.providerStatus).not.toHaveBeenCalled();
    expect(m.loadClinicPaymentsConfig).not.toHaveBeenCalled();
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it('rejects a client-selected clinic that differs from the authenticated clinic context', async () => {
    const { response } = await postPayment({
      amountMinor: '10000',
      domain: 'crm',
      clinicId: 'clinic-owned',
      meta: { clinicId: 'another-clinic' },
    });
    expect(response.status).toBe(403);
    expect(m.createClinicKaspiPayment).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('persists the authenticated active branch rather than a client-supplied payment branch', async () => {
    const { response } = await postPayment({
      amountMinor: '10000',
      domain: 'crm',
      clinicId: 'clinic-owned',
      meta: { branchId: 'branch-attacker' },
    });
    expect(response.status).toBe(201);
    expect(m.paymentCreate.mock.calls[0][0].data.meta.branchId).toBe('branch-1');
    expect(m.paymentCreate.mock.calls[0][0].data.meta.clinicId).toBe('clinic-owned');
  });

  it('rejects enrollment underpayment against the persisted course price', async () => {
    const { response } = await postPayment({
      amountMinor: '1',
      refType: 'enrollment',
      refId: 'course-1',
      meta: { userId: 'attacker-user', courseId: 'another-course' },
    });
    expect(response.status).toBe(409);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('rejects academy-event underpayment against the persisted course price', async () => {
    const { response } = await postPayment({
      amountMinor: '1',
      refType: 'academy_event',
      refId: 'course-1',
      meta: { userId: 'attacker-user', productId: 'another-course' },
    });
    expect(response.status).toBe(409);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('allows exact canonical pricing for a subscription and server-priced course payment', async () => {
    const subscription = await postPayment({
      amountMinor: '3990000', refType: 'subscription', refId: 'clinic-owned',
      meta: { saasPlan: 'professional', months: 1 },
    });
    expect(subscription.response.status).toBe(201);
    expect(m.paymentCreate.mock.calls[0][0].data.amount).toBe(3_990_000n);
    vi.clearAllMocks();
    m.reserveIdempotencyKey.mockResolvedValue({ status: 'reserved' });
    m.completeIdempotencyKey.mockResolvedValue(undefined);
    m.courseFindUnique.mockResolvedValue({ id: 'course-1', price: 39900, lecturerId: 'lecturer-1', academyId: 'academy-1' });
    m.providerCreate.mockResolvedValue({ externalId: 'gateway-payment-2', qr: 'https://pay.example/qr2' });
    m.paymentCreate.mockImplementation(async ({ data }: any) => ({ id: 'payment-course', ...data, createdAt: new Date() }));
    const enrollment = await postPayment({ amountMinor: '3990000', refType: 'enrollment', refId: 'course-1', meta: {} });
    expect(enrollment.response.status).toBe(201);
    expect(m.paymentCreate.mock.calls[0][0].data.meta.userId).toBe('authenticated-user');
    expect(enrollment.body.ok).toBe(true);
  });
});

describe('clinic cashier reference boundaries', () => {
  it('rejects an appointment that does not belong to the selected clinic before contacting the provider', async () => {
    m.appointmentFindFirst.mockResolvedValueOnce(null);

    const { response, body } = await postPayment({
      amountMinor: '10000',
      domain: 'crm',
      refType: 'appointment',
      refId: 'foreign-appointment',
      clinicId: 'clinic-owned',
    });

    expect(response.status).toBe(404);
    expect(body.ok).toBe(false);
    expect(m.appointmentFindFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-appointment', clinicId: 'clinic-owned' },
      select: { id: true, clinicId: true, branchId: true },
    });
    expect(m.reserveIdempotencyKey).not.toHaveBeenCalled();
    expect(m.createClinicKaspiPayment).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('rejects an invoice from another clinic before contacting the provider', async () => {
    m.invoiceFindFirst.mockResolvedValueOnce(null);

    const { response, body } = await postPayment({
      amountMinor: '10000',
      domain: 'crm',
      refType: 'crm_invoice',
      refId: 'foreign-invoice',
      clinicId: 'clinic-owned',
    });

    expect(response.status).toBe(404);
    expect(body.ok).toBe(false);
    expect(m.invoiceFindFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-invoice', clinicId: 'clinic-owned', deletedAt: null },
      select: {
        id: true, clinicId: true, amount: true, paidAmount: true, status: true,
        patient: { select: { branchId: true } },
      },
    });
    expect(m.reserveIdempotencyKey).not.toHaveBeenCalled();
    expect(m.createClinicKaspiPayment).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('rejects an invoice payment above the outstanding balance', async () => {
    m.invoiceFindFirst.mockResolvedValueOnce({
      id: 'invoice-1',
      clinicId: 'clinic-owned',
      amount: 1000,
      paidAmount: 800,
      status: 'partial',
      patient: { branchId: 'branch-1' },
    });

    const { response, body } = await postPayment({
      amountMinor: '30000',
      domain: 'crm',
      refType: 'crm_invoice',
      refId: 'invoice-1',
      clinicId: 'clinic-owned',
    });

    expect(response.status).toBe(409);
    expect(body.ok).toBe(false);
    expect(m.reserveIdempotencyKey).not.toHaveBeenCalled();
    expect(m.createClinicKaspiPayment).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('allows a partial invoice payment that stays within the outstanding balance', async () => {
    m.invoiceFindFirst.mockResolvedValueOnce({
      id: 'invoice-1',
      clinicId: 'clinic-owned',
      amount: 1000,
      paidAmount: 200,
      status: 'partial',
      patient: { branchId: 'branch-1' },
    });

    const { response, body } = await postPayment({
      amountMinor: '40000',
      domain: 'crm',
      refType: 'crm_invoice',
      refId: 'invoice-1',
      clinicId: 'clinic-owned',
    });

    expect(response.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(m.createClinicKaspiPayment).toHaveBeenCalledWith(expect.objectContaining({
      clinicId: 'clinic-owned',
      amountMinor: 40000n,
      refId: 'invoice-1',
    }));
  });
});



describe('payment callback terminal-state race protection', () => {
  it('does not downgrade a platform payment when a failed callback races with settlement', async () => {
    const pending = {
      id: 'payment-platform-race',
      externalId: 'platform-external-race',
      provider: 'kaspi_qr',
      amount: 10_000n,
      status: 'pending',
      refType: 'crm_invoice',
      refId: 'invoice-race',
      meta: {},
    };
    m.paymentFindUnique.mockResolvedValueOnce(pending).mockResolvedValueOnce({ ...pending, status: 'paid' });
    m.paymentUpdateMany.mockResolvedValueOnce({ count: 0 });

    const { response, body } = await postPlatformCallback({
      externalId: 'platform-external-race',
      status: 'failed',
    });

    expect(response.status).toBe(200);
    expect(m.paymentUpdateMany).toHaveBeenCalledWith({
      where: { id: 'payment-platform-race', status: 'pending' },
      data: { status: 'failed' },
    });
    expect(body.data.status).toBe('paid');
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it('does not downgrade a clinic payment when a failed callback races with settlement', async () => {
    const secret = 'clinic-webhook-secret-at-least-32-characters';
    const externalId = 'clinic-external-race';
    const signature = createHmac('sha256', secret).update(`${externalId}:failed`).digest('hex');
    const pending = {
      id: 'payment-clinic-race',
      externalId,
      provider: 'clinic_kaspi',
      amount: 10_000n,
      status: 'pending',
      refType: 'crm_invoice',
      refId: 'invoice-race',
      meta: { clinicId: 'clinic-owned' },
    };
    m.loadClinicPaymentsConfig.mockResolvedValue({
      clinic: { id: 'clinic-owned', name: 'Test Clinic' },
      cfg: { mode: 'api', webhookSecret: secret },
    });
    m.paymentFindUnique.mockResolvedValueOnce(pending).mockResolvedValueOnce({ ...pending, status: 'paid' });
    m.paymentUpdateMany.mockResolvedValueOnce({ count: 0 });

    const { response, body } = await postClinicCallback('clinic-owned', {
      externalId,
      status: 'failed',
    }, { 'X-Kaspi-Signature': signature });

    expect(response.status).toBe(200);
    expect(m.paymentUpdateMany).toHaveBeenCalledWith({
      where: { id: 'payment-clinic-race', status: 'pending' },
      data: { status: 'failed' },
    });
    expect(body.data.status).toBe('paid');
    expect(m.transaction).not.toHaveBeenCalled();
  });
});

describe('clinic callback amount validation', () => {
  it('rejects a clinic callback amount that differs from the persisted payment amount', async () => {
    const secret = 'clinic-webhook-secret-at-least-32-characters';
    const externalId = 'clinic-external-amount-mismatch';
    const signature = createHmac('sha256', secret).update(`${externalId}:paid`).digest('hex');
    m.loadClinicPaymentsConfig.mockResolvedValue({
      clinic: { id: 'clinic-owned', name: 'Test Clinic' },
      cfg: { mode: 'api', webhookSecret: secret },
    });
    m.paymentFindUnique.mockResolvedValueOnce({
      id: 'payment-clinic-amount',
      externalId,
      provider: 'clinic_kaspi',
      amount: 10_000n,
      status: 'pending',
      refType: 'crm_invoice',
      refId: 'invoice-amount',
      meta: { clinicId: 'clinic-owned' },
    });

    const { response, body } = await postClinicCallback('clinic-owned', {
      externalId,
      status: 'paid',
      amountMinor: '1',
    }, { 'X-Kaspi-Signature': signature });

    expect(response.status).toBe(409);
    expect(body.ok).toBe(false);
    expect(m.paymentUpdateMany).not.toHaveBeenCalled();
    expect(m.transaction).not.toHaveBeenCalled();
  });
});

describe('clinic gateway callback mode boundary', () => {
  it('rejects gateway callbacks when the clinic is configured for static/manual confirmation', async () => {
    m.loadClinicPaymentsConfig.mockResolvedValue({
      clinic: { id: 'clinic-owned', name: 'Test Clinic' },
      cfg: { mode: 'static', webhookSecret: 'test-secret-with-at-least-32-characters' },
    });

    const { response, body } = await postClinicCallback('clinic-owned', {
      externalId: 'clinic-external-static',
      status: 'paid',
      signature: 'not-a-valid-signature',
    });

    expect(response.status).toBe(403);
    expect(body.ok).toBe(false);
    expect(m.paymentFindUnique).not.toHaveBeenCalled();
    expect(m.transaction).not.toHaveBeenCalled();
  });
});

describe('clinic static payment confirmation policy', () => {
  it('does not trust historical client-controlled clinicPayMode when current clinic mode is API', async () => {
    m.paymentFindUnique.mockResolvedValue({
      id: 'payment-api-clinic',
      provider: 'clinic_kaspi',
      externalId: 'clinic-external-1',
      amount: 10_000n,
      status: 'pending',
      refType: 'crm_invoice',
      refId: 'invoice-1',
      meta: {
        clinicId: 'clinic-owned',
        userId: 'authenticated-user',
        merchantScope: 'clinic',
        clinicPayMode: 'static',
      },
    });
    m.loadClinicPaymentsConfig.mockResolvedValue({
      clinic: { id: 'clinic-owned', name: 'Test Clinic' },
      cfg: { mode: 'api', apiBaseUrl: 'https://gateway.example', apiKey: 'redacted' },
    });
    const { response, body } = await postConfirm('payment-api-clinic');
    expect(response.status).toBe(402);
    expect(body.ok).toBe(false);
    expect(m.getClinicGatewayStatus).toHaveBeenCalledWith('clinic-owned', 'clinic-external-1');
    expect(m.transaction).not.toHaveBeenCalled();
    expect(m.auditFromReq).not.toHaveBeenCalled();
  });

  it('allows an authorized staff member to confirm current static clinic mode and audits it', async () => {
    m.paymentFindUnique.mockResolvedValue({
      id: 'payment-static-clinic',
      provider: 'clinic_kaspi',
      externalId: 'clinic-external-2',
      amount: 10_000n,
      status: 'pending',
      refType: 'crm_invoice',
      refId: 'invoice-2',
      meta: {
        clinicId: 'clinic-owned',
        userId: 'another-user',
        merchantScope: 'platform',
        clinicPayMode: 'api',
      },
    });
    m.loadClinicPaymentsConfig.mockResolvedValue({
      clinic: { id: 'clinic-owned', name: 'Test Clinic' },
      cfg: { mode: 'static' },
    });
    const { response, body } = await postConfirm('payment-static-clinic');
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.clinicStaffConfirm).toBe(true);
    expect(m.getClinicGatewayStatus).not.toHaveBeenCalled();
    expect(m.transaction).toHaveBeenCalledTimes(1);
    expect(m.auditFromReq).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'payment.confirmed',
        entityId: 'payment-static-clinic',
        details: expect.objectContaining({
          clinicStaffConfirm: true,
          provider: 'clinic_kaspi',
        }),
      }),
    );
  });

  it('rejects static confirmation when the caller has no authorized financial role in the clinic', async () => {
    m.paymentFindUnique.mockResolvedValue({
      id: 'payment-no-clinic-access',
      provider: 'clinic_kaspi',
      externalId: 'clinic-external-3',
      amount: 10_000n,
      status: 'pending',
      refType: 'crm_invoice',
      refId: 'invoice-3',
      meta: { clinicId: 'clinic-owned', clinicPayMode: 'static' },
    });
    m.resolveClinicMemberAccess.mockResolvedValue(null);
    const { response } = await postConfirm('payment-no-clinic-access');
    expect(response.status).toBe(403);
    expect(m.transaction).not.toHaveBeenCalled();
    expect(m.loadClinicPaymentsConfig).not.toHaveBeenCalled();
  });
});


describe('trial-expired clinic payment boundary', () => {
  it('blocks new clinic cashier payment requests while preserving SaaS renewal checkout', async () => {
    m.resolveClinicSubscriptionAccess.mockResolvedValue({ writeBlocked: true });

    const clinicPayment = await postPayment({
      amountMinor: '10000', domain: 'crm', refType: 'crm_invoice',
      refId: 'invoice-1', clinicId: 'clinic-owned',
    });
    expect(clinicPayment.response.status).toBe(402);
    expect(clinicPayment.body.code).toBe('SUBSCRIPTION_EXPIRED');
    expect(m.reserveIdempotencyKey).not.toHaveBeenCalled();
    expect(m.createClinicKaspiPayment).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();

    const renewal = await postPayment({
      amountMinor: '3990000', refType: 'subscription', refId: 'clinic-owned',
      meta: { saasPlan: 'professional', months: 1 },
    });
    expect(renewal.response.status).toBe(201);
    expect(renewal.body.ok).toBe(true);
    expect(m.providerCreate).toHaveBeenCalled();
  });

  it('blocks staff-entered static confirmation for an expired clinic', async () => {
    m.resolveClinicSubscriptionAccess.mockResolvedValue({ writeBlocked: true });
    m.paymentFindUnique.mockResolvedValue({
      id: 'payment-static-expired', provider: 'clinic_kaspi',
      externalId: 'clinic-external-expired', amount: 10000n, status: 'pending',
      refType: 'crm_invoice', refId: 'invoice-expired',
      meta: { clinicId: 'clinic-owned', merchantScope: 'clinic' },
    });
    m.loadClinicPaymentsConfig.mockResolvedValue({
      clinic: { id: 'clinic-owned', name: 'Test Clinic' }, cfg: { mode: 'static' },
    });

    const { response, body } = await postConfirm('payment-static-expired');
    expect(response.status).toBe(402);
    expect(body.code).toBe('SUBSCRIPTION_EXPIRED');
    expect(m.transaction).not.toHaveBeenCalled();
    expect(m.auditFromReq).not.toHaveBeenCalled();
  });

  it('blocks clinic payment refunds after expiry', async () => {
    m.resolveClinicSubscriptionAccess.mockResolvedValue({ writeBlocked: true });
    m.paymentFindUnique.mockResolvedValue({
      id: 'payment-clinic-refund-expired', provider: 'clinic_kaspi',
      externalId: 'clinic-refund-expired', amount: 10000n, status: 'paid',
      refType: 'crm_invoice', refId: 'invoice-expired',
      meta: { clinicId: 'clinic-owned', merchantScope: 'clinic' },
    });

    const { response, body } = await postRefund('payment-clinic-refund-expired');
    expect(response.status).toBe(402);
    expect(body.code).toBe('SUBSCRIPTION_EXPIRED');
  });
});

describe('legacy clinic payment ownership without scope metadata', () => {
  it('fails closed when a clinic payment has no clinicId even if legacy userId matches', async () => {
    m.paymentFindUnique.mockResolvedValue({
      id: 'legacy-clinic-payment-missing-scope',
      provider: 'clinic_kaspi',
      externalId: 'legacy-clinic-external',
      amount: 10000n,
      status: 'pending',
      refType: 'crm_invoice',
      refId: 'legacy-invoice',
      meta: { userId: 'authenticated-user', merchantScope: 'clinic' },
    });

    const { response, body } = await postConfirm('legacy-clinic-payment-missing-scope');
    expect(response.status).toBe(403);
    expect(body.ok).toBe(false);
    expect(m.providerStatus).not.toHaveBeenCalled();
    expect(m.loadClinicPaymentsConfig).not.toHaveBeenCalled();
    expect(m.transaction).not.toHaveBeenCalled();
  });
});

describe('legacy platform payment ownership', () => {
  it('blocks buyer-triggered Marketplace refunds until platform line-item adjudication exists', async () => {
    m.paymentFindUnique.mockResolvedValueOnce({
      id: 'shop-payment-1',
      provider: 'kaspi_qr',
      externalId: 'shop-payment-external',
      amount: 10_000n,
      status: 'paid',
      domain: 'shop',
      refType: 'order',
      refId: 'shop-order-1',
      meta: { userId: 'untrusted-legacy-user' },
    });
    m.orderFindUnique.mockResolvedValueOnce({ userId: 'authenticated-user' });
    m.transactionFindMany.mockResolvedValueOnce([]);

    const { response, body } = await postRefund('shop-payment-1');

    expect(response.status).toBe(409);
    expect(body).toMatchObject({
      ok: false,
      code: 'SHOP_REFUND_REQUIRES_RETURN_ADJUDICATION',
    });
    expect(m.orderFindUnique).toHaveBeenCalledWith({
      where: { id: 'shop-order-1' },
      select: { userId: true },
    });
    expect(m.transactionFindMany).toHaveBeenCalledWith({
      where: { type: 'refund', refType: 'payment', refId: 'shop-payment-1' },
      select: { meta: true },
    });
    expect(m.transaction).not.toHaveBeenCalled();
    expect(m.paymentUpdateMany).not.toHaveBeenCalled();
  });

  it('uses the canonical order owner instead of a client-writable legacy userId when confirming an order payment', async () => {
    m.paymentFindUnique.mockResolvedValueOnce({
      id: 'legacy-order-payment',
      provider: 'kaspi_qr',
      externalId: 'legacy-order-external',
      amount: 10_000n,
      status: 'pending',
      refType: 'order',
      refId: 'victim-order',
      meta: { userId: 'authenticated-user' },
    });
    m.orderFindUnique.mockResolvedValueOnce({ userId: 'another-user' });

    const { response, body } = await postConfirm('legacy-order-payment');

    expect(response.status).toBe(403);
    expect(body.ok).toBe(false);
    expect(m.providerStatus).not.toHaveBeenCalled();
    expect(m.transaction).not.toHaveBeenCalled();
  });
});


describe('server-owned payment references', () => {
  it('rejects generic sale payments with caller-chosen seller identity', async () => {
    const { response, body } = await postPayment({
      amountMinor: '100',
      refType: 'sale',
      domain: 'shop',
      sellerType: 'SUPPLIER',
      sellerId: 'attacker-controlled-supplier',
      refId: 'unverified-sale',
    });

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(m.reserveIdempotencyKey).not.toHaveBeenCalled();
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.createClinicKaspiPayment).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('rejects generic settlement payments so the caller cannot bypass canonical settlement amount and ownership', async () => {
    const { response, body } = await postPayment({
      amountMinor: '1',
      refType: 'settlement',
      refId: 'diagnostic-settlement-1',
      domain: 'crm',
      meta: { clinicId: 'clinic-owned' },
    });

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(m.reserveIdempotencyKey).not.toHaveBeenCalled();
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.createClinicKaspiPayment).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });
});


describe('partner branch subscription invoice payment', () => {
  const invoice = {
    id: 'partner-invoice-1',
    organizationId: 'org-center-1',
    ownerId: 'center-1',
    vertical: 'DIAGNOSTIC_3D',
    policyVersion: '1.2',
    amountMinor: 4_990_000n,
    currency: 'KZT',
    status: 'issued',
    paymentId: null,
    periodStart: new Date('2026-12-01T00:00:00.000Z'),
    periodEnd: new Date('2027-01-01T00:00:00.000Z'),
  };

  beforeEach(() => {
    m.user = {
      id: 'authenticated-user',
      role: 'DOCTOR',
      organizationId: 'org-center-1',
      organizationOriginalId: 'center-1',
      organizationType: 'DIAGNOSTIC_CENTER',
    };
    m.organizationFindFirst.mockResolvedValue({
      id: 'org-center-1',
      type: 'DIAGNOSTIC_CENTER',
      originalType: 'DiagnosticCenter',
    });
    m.personRoleFindMany.mockResolvedValue([{
      role: { permissions: [{ permission: { key: 'billing.manage' } }] },
    }]);
    m.partnerBranchInvoiceFindFirst.mockResolvedValue(invoice);
    m.partnerBranchInvoiceFindUnique.mockResolvedValue(invoice);
  });

  it('creates a platform QR from the immutable invoice and marks the invoice payment-pending atomically', async () => {
    const { response, body } = await postPayment({
      amountMinor: '4990000',
      refType: 'partner_branch_subscription_invoice',
      refId: invoice.id,
      domain: 'attacker-domain',
      sellerType: 'PLATFORM',
      sellerId: 'attacker-seller',
      meta: {
        organizationId: 'foreign-org',
        organizationOriginalId: 'foreign-owner',
        partnerBranchSubscriptionInvoiceId: 'foreign-invoice',
        userId: 'attacker',
      },
    });

    expect(response.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(m.reserveIdempotencyKey).toHaveBeenCalledWith('partner-branch-invoice:partner-invoice-1');
    expect(m.providerCreate).toHaveBeenCalledWith({
      amountMinor: 4_990_000n,
      refId: 'partner-invoice-1',
    });
    expect(m.createClinicKaspiPayment).not.toHaveBeenCalled();
    const paymentData = m.paymentCreate.mock.calls[0][0].data;
    expect(paymentData).toMatchObject({
      amount: 4_990_000n,
      refType: 'partner_branch_subscription_invoice',
      refId: 'partner-invoice-1',
      domain: 'partner_branch_subscription',
      sellerType: null,
      sellerId: null,
      meta: {
        userId: 'authenticated-user',
        organizationId: 'org-center-1',
        organizationOriginalId: 'center-1',
        partnerBranchSubscriptionInvoiceId: 'partner-invoice-1',
        vertical: 'DIAGNOSTIC_3D',
        policyVersion: '1.2',
        merchantScope: 'platform',
      },
    });
    expect(m.partnerBranchInvoiceUpdate).toHaveBeenCalledWith({
      where: { id: 'partner-invoice-1' },
      data: { status: 'payment_pending', paymentId: 'payment-created-1' },
    });
  });

  it('rejects a client amount that differs from the immutable invoice amount before provider access', async () => {
    const { response } = await postPayment({
      amountMinor: '4989999',
      refType: 'partner_branch_subscription_invoice',
      refId: invoice.id,
      meta: {},
    });
    expect(response.status).toBe(409);
    expect(m.reserveIdempotencyKey).not.toHaveBeenCalled();
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('conceals an invoice belonging to another active partner organization', async () => {
    m.partnerBranchInvoiceFindFirst.mockResolvedValueOnce(null);
    const { response } = await postPayment({
      amountMinor: '4990000',
      refType: 'partner_branch_subscription_invoice',
      refId: 'foreign-invoice',
      meta: {},
    });
    expect(response.status).toBe(404);
    expect(m.personRoleFindMany).not.toHaveBeenCalled();
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });

  it('requires billing.manage in the exact active organization', async () => {
    m.personRoleFindMany.mockResolvedValueOnce([{
      role: { permissions: [{ permission: { key: 'billing.read' } }] },
    }]);
    const { response } = await postPayment({
      amountMinor: '4990000',
      refType: 'partner_branch_subscription_invoice',
      refId: invoice.id,
      meta: {},
    });
    expect(response.status).toBe(403);
    expect(m.providerCreate).not.toHaveBeenCalled();
    expect(m.paymentCreate).not.toHaveBeenCalled();
  });
  it('does not expire or sandbox-confirm provider provisioning placeholders', () => {
    const getRouteStart = PAYMENT_ROUTE_SOURCE.indexOf("paymentsRouter.get('/:id'");
    const confirmRouteStart = PAYMENT_ROUTE_SOURCE.indexOf("paymentsRouter.post('/:id/confirm'");
    const callbacksRouteStart = PAYMENT_ROUTE_SOURCE.indexOf("paymentsRouter.post('/callbacks/kaspi'");
    const getRoute = PAYMENT_ROUTE_SOURCE.slice(getRouteStart, confirmRouteStart);
    const confirmRoute = PAYMENT_ROUTE_SOURCE.slice(confirmRouteStart, callbacksRouteStart);

    expect(getRouteStart).toBeGreaterThanOrEqual(0);
    expect(confirmRouteStart).toBeGreaterThan(getRouteStart);
    expect(getRoute).toContain("['CREATING', 'UNKNOWN'].includes(provisioningState)");
    expect(getRoute).toContain("!hasUnresolvedProviderProvisioning");
    expect(confirmRoute).toContain("['CREATING', 'UNKNOWN'].includes(provisioningState)");
    expect(confirmRoute).toContain("'PAYMENT_PROVIDER_PROVISIONING_UNRESOLVED'");
    expect(confirmRoute.indexOf('PAYMENT_PROVIDER_PROVISIONING_UNRESOLVED'))
      .toBeLessThan(confirmRoute.indexOf("const sandbox = env.PAYMENTS_SANDBOX"));
  });


});
