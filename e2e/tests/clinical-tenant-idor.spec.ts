import { test, expect, APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  createTestClinic,
  createTestDoctor,
  createTestPatient,
  createTestAppointment,
  createTestDiagnosticCenter,
} from '../helpers/factories';
import { prisma } from '../helpers/db';
import { acceptRequiredPlatformConsents } from '../helpers/legal-consent';

const PASSWORD = 'Test1234!';

async function login(ctx: APIRequestContext, email: string) {
  const res = await ctx.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  const data = body.data || body;
  return data.accessToken || data.tokens?.accessToken;
}

function auth(token: string) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

async function ensureCanonicalDoctorBranchAccess(clinic: { id: string; name: string }, doctor: { id: string; email: string; firstName: string | null; lastName: string | null }) {
  const organization = await prisma.organization.upsert({
    where: { originalType_originalId: { originalType: 'Clinic', originalId: clinic.id } },
    update: { name: clinic.name, type: 'CLINIC' },
    create: {
      id: randomUUID(),
      name: clinic.name,
      type: 'CLINIC',
      originalType: 'Clinic',
      originalId: clinic.id,
    },
    select: { id: true },
  });
  const branch = await prisma.branch.findFirst({
    where: { clinicId: clinic.id, active: true },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
  expect(branch?.id, 'clinic fixture must have an active branch').toBeTruthy();

  const person = await prisma.person.upsert({
    where: { userId_organizationId: { userId: doctor.id, organizationId: organization.id } },
    update: {
      fullName: `${doctor.firstName || ''} ${doctor.lastName || ''}`.trim(),
      personType: 'DOCTOR',
      email: doctor.email,
    },
    create: {
      id: randomUUID(),
      fullName: `${doctor.firstName || ''} ${doctor.lastName || ''}`.trim(),
      personType: 'DOCTOR',
      email: doctor.email,
      organizationId: organization.id,
      userId: doctor.id,
    },
    select: { id: true },
  });
  // seed-permissions derives database role keys from CLINIC_ROLE_DEFINITIONS using lowercase keys.
  // Use the exact canonical seeded key instead of a display/registry identifier.
  const doctorRole = await prisma.role.findUniqueOrThrow({ where: { key: 'doctor' }, select: { id: true } });
  const scopeKey = 'organization:' + organization.id;
  await prisma.personRole.upsert({
    where: { personId_roleId_scopeKey: { personId: person.id, roleId: doctorRole.id, scopeKey } },
    update: { scopeType: 'organization', scopeId: organization.id },
    create: {
      id: randomUUID(),
      personId: person.id,
      roleId: doctorRole.id,
      scopeType: 'organization',
      scopeId: organization.id,
      scopeKey,
    },
  });
  await prisma.branchMember.upsert({
    where: { personId_branchId: { personId: person.id, branchId: branch!.id } },
    update: { active: true },
    create: { id: randomUUID(), personId: person.id, branchId: branch!.id, active: true },
  });
  return { organizationId: organization.id, personId: person.id, branchId: branch!.id };
}

test.describe('Clinical tenant isolation / IDOR', () => {
  test('patient, appointment and referral IDs cannot cross clinic boundary', async ({ request }) => {
    const clinicA = await createTestClinic({ name: `IDOR A ${Date.now()}` });
    const clinicB = await createTestClinic({ name: `IDOR B ${Date.now()}` });
    const doctorA = await createTestDoctor(clinicA.id, { email: `idor-a-${Date.now()}@test.dentvision` });
    const doctorB = await createTestDoctor(clinicB.id, { email: `idor-b-${Date.now()}@test.dentvision` });
    // The test must exercise the same canonical Organization → PersonRole →
    // BranchMember graph used by production authorization. A legacy
    // ClinicMember alone is not a valid access grant after canonicalization.
    const [doctorScopeA, doctorScopeB] = await Promise.all([
      ensureCanonicalDoctorBranchAccess(clinicA, doctorA),
      ensureCanonicalDoctorBranchAccess(clinicB, doctorB),
    ]);
    const patientA = await createTestPatient(clinicA.id);
    const patientB = await createTestPatient(clinicB.id);
    const appointmentA = await createTestAppointment(clinicA.id, patientA.id, doctorA.id);
    const center = await createTestDiagnosticCenter({ name: `IDOR Center ${Date.now()}` });
    const referralA = await prisma.referral.create({
      data: {
        clinicId: clinicA.id,
        patientId: patientA.id,
        patientName: `${patientA.firstName} ${patientA.lastName}`,
        doctorId: doctorA.id,
        centerId: center.id,
        category: 'OPG',
        studyType: 'OPG',
        status: 'DRAFT',
      },
    });
    const tokenA = await login(request, doctorA.email);
    const tokenB = await login(request, doctorB.email);

    // Complete the same published platform click-wrap as a real clinic user.
    // Otherwise CONSENT_REQUIRED masks the clinic authorization being tested.
    const apiBaseUrl = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001';
    await Promise.all([
      acceptRequiredPlatformConsents(request, apiBaseUrl, tokenA),
      acceptRequiredPlatformConsents(request, apiBaseUrl, tokenB),
    ]);

    const patientRead = await request.get(`/api/patients/${patientA.id}`, { headers: auth(tokenB) });
    expect([403, 404]).toContain(patientRead.status());
    const patientPatch = await request.patch(`/api/patients/${patientA.id}`, { headers: auth(tokenB), data: { firstName: 'SHOULD_NOT_CHANGE' } });
    expect([403, 404]).toContain(patientPatch.status());
    const appointmentStatus = await request.patch(`/api/appointments/${appointmentA.id}/status`, { headers: auth(tokenB), data: { status: 'completed' } });
    expect([403, 404]).toContain(appointmentStatus.status());
    const appointmentClose = await request.post(`/api/appointments/${appointmentA.id}/close`, { headers: auth(tokenB), data: {} });
    expect([403, 404]).toContain(appointmentClose.status());
    const referralRead = await request.get(`/api/diagnostics/referrals/${referralA.id}`, { headers: auth(tokenB) });
    expect([403, 404]).toContain(referralRead.status());
    const referralStatus = await request.post(`/api/diagnostics/referrals/${referralA.id}/status`, { headers: auth(tokenB), data: { status: 'ACCEPTED' } });
    expect([400, 403, 404]).toContain(referralStatus.status());

    // Status codes alone are not enough: prove every denied write left the
    // foreign tenant's persisted clinical state unchanged.
    const patientAfterDeniedPatch = await prisma.patient.findUnique({
      where: { id: patientA.id },
      select: { firstName: true },
    });
    expect(patientAfterDeniedPatch?.firstName).toBe(patientA.firstName);

    const appointmentAfterDeniedWrites = await prisma.appointment.findUnique({
      where: { id: appointmentA.id },
      select: { status: true },
    });
    expect(appointmentAfterDeniedWrites?.status).toBe(appointmentA.status);

    const referralAfterDeniedWrite = await prisma.referral.findUnique({
      where: { id: referralA.id },
      select: { status: true },
    });
    expect(referralAfterDeniedWrite?.status).toBe('DRAFT');

    const ownPatient = await request.get(`/api/patients/${patientB.id}`, { headers: auth(tokenB) });
    expect(ownPatient.status(), await ownPatient.text()).toBe(200);

    await prisma.referral.delete({ where: { id: referralA.id } }).catch(() => {});
    await prisma.appointment.delete({ where: { id: appointmentA.id } }).catch(() => {});
    await prisma.patient.deleteMany({ where: { id: { in: [patientA.id, patientB.id] } } }).catch(() => {});
    await prisma.branchMember.deleteMany({ where: { personId: { in: [doctorScopeA.personId, doctorScopeB.personId] } } }).catch(() => {});
    await prisma.personRole.deleteMany({ where: { personId: { in: [doctorScopeA.personId, doctorScopeB.personId] } } }).catch(() => {});
    await prisma.person.deleteMany({ where: { id: { in: [doctorScopeA.personId, doctorScopeB.personId] } } }).catch(() => {});
    await prisma.branch.deleteMany({ where: { id: { in: [doctorScopeA.branchId, doctorScopeB.branchId] } } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: { in: [doctorScopeA.organizationId, doctorScopeB.organizationId] } } }).catch(() => {});
    await prisma.clinicMember.deleteMany({ where: { userId: { in: [doctorA.id, doctorB.id] } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [doctorA.id, doctorB.id] } } }).catch(() => {});
    await prisma.diagnosticCenter.delete({ where: { id: center.id } }).catch(() => {});
    await prisma.clinic.deleteMany({ where: { id: { in: [clinicA.id, clinicB.id] } } }).catch(() => {});
  });

  test('appointment cannot attach a patient from one clinic to a doctor from another', async ({ request }) => {
    const clinicA = await createTestClinic({ name: `APPT A ${Date.now()}` });
    const clinicB = await createTestClinic({ name: `APPT B ${Date.now()}` });
    const doctorA = await createTestDoctor(clinicA.id, { email: `appt-a-${Date.now()}@test.dentvision` });
    const doctorB = await createTestDoctor(clinicB.id, { email: `appt-b-${Date.now()}@test.dentvision` });
    const patientA = await createTestPatient(clinicA.id);
    const tokenA = await login(request, doctorA.email);
    const res = await request.post('/api/appointments', { headers: auth(tokenA), data: { patientId: patientA.id, doctorId: doctorB.id, date: new Date().toISOString().slice(0, 10), time: '11:30', duration: 30 } });
    expect([400, 403, 404]).toContain(res.status());
  });

  test('referral clinic context cannot be spoofed by replacing clinicId', async ({ request }) => {
    const clinicA = await createTestClinic({ name: `REF A ${Date.now()}` });
    const clinicB = await createTestClinic({ name: `REF B ${Date.now()}` });
    const doctorA = await createTestDoctor(clinicA.id, { email: `ref-a-${Date.now()}@test.dentvision` });
    const center = await createTestDiagnosticCenter({ name: `REF Center ${Date.now()}` });
    const patientA = await createTestPatient(clinicA.id);
    const tokenA = await login(request, doctorA.email);
    const res = await request.post('/api/diagnostics/referrals', { headers: auth(tokenA), data: { clinicId: clinicB.id, doctorId: doctorA.id, patientId: patientA.id, patientName: `${patientA.firstName} ${patientA.lastName}`, category: 'OPG', studyType: 'OPG', centerId: center.id } });
    expect([400, 403, 404]).toContain(res.status());
  });
});
