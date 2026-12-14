import { test, expect, APIRequestContext, request as apiRequest } from '@playwright/test';
import { prisma } from '../helpers/db';
import { payload as apiPayload } from '../helpers/api';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001';
const SUPERADMIN = { email: 'superadmin@test.com', password: 'Test1234!' };

let api: APIRequestContext;
let superadminToken = '';
let centerId = '';
let centerOrganizationId = '';
let studyId = '';
let bookingId = '';
const PATIENT_PHONE = `+77${'0'.repeat(6)}123`;

async function login() {
  const response = await api.post(`${BASE_URL}/api/auth/login`, {
    data: { email: SUPERADMIN.email, password: SUPERADMIN.password },
  });
  expect(response.status()).toBe(200);
  const body = await apiPayload(response);
  return body.accessToken;
}

function auth() {
  return { Authorization: `Bearer ${superadminToken}`, 'Content-Type': 'application/json' };
}

test.describe('Independent diagnostic-centre encounters', () => {
  test.beforeAll(async () => {
    api = await apiRequest.newContext();
    superadminToken = await login();

    const createdCenter = await api.post(`${BASE_URL}/api/diagnostics/centers`, {
      headers: auth(),
      data: {
        name: `E2E Direct Diagnostic Center ${Date.now()}`,
        city: 'Taraz',
        address: 'E2E test fixture',
        email: 'diagnostic-direct-e2e@example.test',
      },
    });
    const centerBody = await apiPayload(createdCenter);
    centerId = centerBody.entity?.id || centerBody.id;
    expect(centerId).toBeTruthy();

    const centerOrganization = await prisma.organization.findFirst({
      where: { type: 'DIAGNOSTIC_CENTER', originalType: 'DiagnosticCenter', originalId: centerId },
      select: { id: true, settings: true },
    });
    expect(centerOrganization).toBeTruthy();
    centerOrganizationId = centerOrganization!.id;
    const existingSettings = centerOrganization!.settings && typeof centerOrganization!.settings === 'object'
      && !Array.isArray(centerOrganization!.settings)
      ? centerOrganization!.settings as Record<string, unknown>
      : {};
    await prisma.organization.update({
      where: { id: centerOrganizationId },
      data: { settings: { ...existingSettings, ecosystemVisible: true } },
    });

    const study = await prisma.diagnosticStudy.create({
      data: {
        centerId,
        name: 'E2E independent CBCT study',
        category: 'CBCT',
        price: 12_500,
        durationMin: 30,
      },
    });
    studyId = study.id;
  });

  test.afterAll(async () => {
    if (centerId) {
      await prisma.$executeRawUnsafe('DELETE FROM "center_subscriptions" WHERE center_id::text = $1', centerId).catch(() => {});
      await prisma.diagnosticCenter.delete({ where: { id: centerId } }).catch(() => {});
    }
    if (centerOrganizationId) {
      await prisma.organization.delete({ where: { id: centerOrganizationId } }).catch(() => {});
    }
    await api.dispose();
  });

  test('DIRECT-DIAG-001: public booking confirmation creates an independent centre encounter', async () => {
    const date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const created = await api.post(`${BASE_URL}/api/public/diagnostics/order`, {
      data: {
        centerId,
        studyId,
        patientName: 'E2E Direct Patient',
        patientPhone: PATIENT_PHONE,
        date,
        time: '11:30',
        privacyNoticeAccepted: true,
      },
    });
    const createdText = await created.text();
    expect(created.status(), createdText).toBe(201);
    const booking = JSON.parse(createdText).data;
    bookingId = booking.id;
    expect(booking).toMatchObject({ centerId, studyId, status: 'pending', source: 'PUBLIC_ONLINE' });

    const accepted = await api.patch(
      `${BASE_URL}/api/public/diagnostics/center/${centerId}/bookings/${bookingId}`,
      { headers: auth(), data: { status: 'confirmed' } },
    );
    const acceptedText = await accepted.text();
    expect(accepted.status(), acceptedText).toBe(200);
    const acceptedBody = JSON.parse(acceptedText).data;
    expect(acceptedBody.encounter).toMatchObject({ status: 'ACCEPTED' });
    // BigInt money snapshots must be serialized as decimal strings in JSON responses.
    expect(acceptedBody.priceMinorSnapshot).toMatch(/^\d+$/);

    const encounter = await prisma.diagnosticCenterEncounter.findUniqueOrThrow({
      where: { bookingId },
      select: {
        id: true,
        centerId: true,
        branchId: true,
        studyId: true,
        source: true,
        status: true,
        patientNameSnapshot: true,
        patientPhoneSnapshot: true,
        operatorUserId: true,
        radiologistUserId: true,
      },
    });
    expect(encounter).toMatchObject({
      centerId,
      studyId,
      source: 'PUBLIC_ONLINE',
      status: 'ACCEPTED',
      patientNameSnapshot: 'E2E Direct Patient',
      patientPhoneSnapshot: PATIENT_PHONE.replace(/\D/g, ''),
      operatorUserId: null,
      radiologistUserId: null,
    });
    // This dedicated model has no clinic/patient/doctor relation: it is a
    // centre-owned customer case, not a fabricated clinic referral.
    expect(await prisma.diagnosticBooking.findUnique({
      where: { id: bookingId },
      select: { source: true, centerId: true, studyId: true },
    })).toMatchObject({ source: 'PUBLIC_ONLINE', centerId, studyId });

    const bypass = await api.patch(
      `${BASE_URL}/api/public/diagnostics/center/${centerId}/bookings/${bookingId}`,
      { headers: auth(), data: { status: 'completed' } },
    );
    expect(bypass.status()).toBe(409);
    expect((await bypass.json()).code).toBe('DIAGNOSTIC_ENCOUNTER_WORKFLOW_REQUIRED');

    const unchanged = await prisma.diagnosticCenterEncounter.findUniqueOrThrow({
      where: { bookingId },
      select: { status: true },
    });
    expect(unchanged.status).toBe('ACCEPTED');
  });

  test('DIRECT-DIAG-002: public status keeps phone out of URLs and returns no patient or clinical data', async () => {
    test.skip(!bookingId, 'DIRECT-DIAG-001 must create the booking first');
    const response = await api.post(
      `${BASE_URL}/api/public/diagnostics/order/${bookingId}/status`,
      { data: { phone: PATIENT_PHONE } },
    );
    const responseText = await response.text();
    expect(response.status(), responseText).toBe(200);
    const body = JSON.parse(responseText);
    expect(body.data).toMatchObject({
      id: bookingId,
      center: { name: expect.any(String) },
      study: { name: 'E2E independent CBCT study' },
    });
    const serialized = JSON.stringify(body.data);
    for (const field of ['patientName', 'patientPhone', 'notes', 'reportText', 'conclusion', 'operatorUserId', 'radiologistUserId', 'deliveryRecipientSnapshot']) {
      expect(serialized, field + ' must not be exposed by public status lookup').not.toContain(field);
    }

    const denied = await api.post(
      `${BASE_URL}/api/public/diagnostics/order/${bookingId}/status`,
      { data: { phone: '+77000000000' } },
    );
    expect(denied.status()).toBe(404);
  });
});
