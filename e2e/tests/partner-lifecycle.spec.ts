import { test, expect, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { makeIin } from '../helpers/iin';
import { PrismaClient } from '../../dentvision-backend/node_modules/@prisma/client/default.js';
import { createTestUser } from '../helpers/factories';
import { createPartnerNetworkFixture, type PartnerNetworkFixture } from '../helpers/partner-network';
import { acceptRequiredPlatformConsents } from '../helpers/legal-consent';

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001';
const PASSWORD = 'Test1234!';

async function login(api: APIRequestContext, email: string) {
  const res = await api.post(`${BASE}/api/auth/login`, { data: { email, password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  const token = (body.data || body).accessToken as string;
  expect(token).toBeTruthy();
  await acceptRequiredPlatformConsents(api, BASE, token);
  return token;
}
function auth(token: string) { return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }; }

function dicomUid(): string {
  return `2.25.${BigInt(`0x${randomUUID().replace(/-/g, '')}`).toString(10)}`;
}
function dicomText(value: string, padding: number): Buffer {
  const raw = Buffer.from(value, 'ascii');
  return raw.length % 2 ? Buffer.concat([raw, Buffer.from([padding])]) : raw;
}
function dicomExplicitElement(group: number, element: number, vr: string, value: Buffer): Buffer {
  const longVr = ['OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'SQ', 'UC', 'UR', 'UT', 'UN'].includes(vr);
  const header = Buffer.alloc(longVr ? 12 : 8);
  header.writeUInt16LE(group, 0);
  header.writeUInt16LE(element, 2);
  header.write(vr, 4, 2, 'ascii');
  if (longVr) header.writeUInt32LE(value.length, 8);
  else header.writeUInt16LE(value.length, 6);
  return Buffer.concat([header, value]);
}
function buildDicomPart10Fixture(ids: { study: string; series: string; sop: string }) {
  const sopClass = '1.2.840.10008.5.1.4.1.1.2';
  const preamble = Buffer.alloc(132);
  preamble.write('DICM', 128, 4, 'ascii');
  const metaBody = Buffer.concat([
    dicomExplicitElement(0x0002, 0x0001, 'OB', Buffer.from([0, 1])),
    dicomExplicitElement(0x0002, 0x0002, 'UI', dicomText(sopClass, 0)),
    dicomExplicitElement(0x0002, 0x0003, 'UI', dicomText(ids.sop, 0)),
    dicomExplicitElement(0x0002, 0x0010, 'UI', dicomText('1.2.840.10008.1.2.1', 0)),
    dicomExplicitElement(0x0002, 0x0012, 'UI', dicomText('1.2.826.0.1.3680043.10.543', 0)),
  ]);
  const groupLength = Buffer.alloc(4);
  groupLength.writeUInt32LE(metaBody.length, 0);
  const meta = [
    dicomExplicitElement(0x0002, 0x0000, 'UL', groupLength),
    metaBody,
  ];
  const dataset = [
    dicomExplicitElement(0x0008, 0x0016, 'UI', dicomText(sopClass, 0)),
    dicomExplicitElement(0x0008, 0x0018, 'UI', dicomText(ids.sop, 0)),
    dicomExplicitElement(0x0008, 0x0020, 'DA', dicomText('20261122', 0x20)),
    dicomExplicitElement(0x0008, 0x0060, 'CS', dicomText('CT', 0x20)),
    dicomExplicitElement(0x0020, 0x000d, 'UI', dicomText(ids.study, 0)),
    dicomExplicitElement(0x0020, 0x000e, 'UI', dicomText(ids.series, 0)),
    dicomExplicitElement(0x0028, 0x0010, 'US', Buffer.from([0x02, 0x00])),
    dicomExplicitElement(0x0028, 0x0011, 'US', Buffer.from([0x02, 0x00])),
    dicomExplicitElement(0x0028, 0x0100, 'US', Buffer.from([0x10, 0x00])),
    dicomExplicitElement(0x7fe0, 0x0010, 'OW', Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])),
  ];
  return { buffer: Buffer.concat([preamble, ...meta, ...dataset]), sopClass };
}

test.describe('Partner operational lifecycle', () => {
  let api: APIRequestContext;
  let ownerToken = '';
  let clinicAssistantToken = '';
  let superadminToken = '';
  let doctorToken = '';
  let crossClinicDoctorToken = '';
  let patientId = '';
  let doctorId = '';
  const prisma = new PrismaClient();
  let fixtureCenterId = '';
  let fixtureLabId = '';
  let centerOwnerToken = '';
  let centerRadiologistToken = '';
  let centerRadiologistId = '';
  let labOwnerToken = '';
  let labOwnerId = '';
  let fixtureLabOrganizationId = '';
  let medicalLabTechnicianId = '';
  let medicalLabQualityId = '';
  let medicalLabValidatorId = '';
  let medicalLabDoctorId = '';
  let medicalLabTechnicianToken = '';
  let medicalLabQualityToken = '';
  let medicalLabValidatorToken = '';
  let medicalLabDoctorToken = '';
  let medicalLabFinanceToken = '';
  let medicalLabManagerToken = '';
  let medicalLabManagerId = '';
  const medicalLabUserIds: string[] = [];
  const medicalLabOrderIds: string[] = [];
  const medicalLabDirectIntakeIds: string[] = [];
  const medicalLabPublicTestIds: string[] = [];
  let medicalLabOriginalEcosystemVisible: boolean | null = null;
  let dentalLabOwnerToken = '';
  let fixtureDentalLabId = '';
  let fixtureDentalLabOrganizationId = '';
  let fixtureAlternativeDentalLabId = '';
  let alternativeDentalLabOwnerToken = '';
  let dentalTechnicianId = '';
  let dentalTechnicianToken = '';
  const rb037UserIds: string[] = [];
  const rb037ReferralIds: string[] = [];
  const rb037VisitIds: string[] = [];
  const rb037PersonRoleIds: string[] = [];
  const rb037PersonIds: string[] = [];
  const partnerNetworkFixtures: PartnerNetworkFixture[] = [];
  const partnerReferralIds: string[] = [];
  const partnerLabOrderIds: string[] = [];

  test.beforeAll(async ({ playwright }) => {
    api = await playwright.request.newContext();
    ownerToken = await login(api, 'owner-a@test.com');
    clinicAssistantToken = await login(api, 'assistant-a@test.com');
    superadminToken = await login(api, 'superadmin@test.com');
    doctorToken = await login(api, 'doctor-a@test.com');
    crossClinicDoctorToken = await login(api, 'doctor-b@test.com');

    const me = await api.get(`${BASE}/api/auth/me`, { headers: auth(doctorToken) });
    const body = await me.json();
    const user = body.data?.user || body.data || body.user || body;
    doctorId = user.id;

    const centerOwner = await createTestUser({ email: `diagnostic-owner-${Date.now()}@test.dentvision`, firstName: 'Diagnostic', lastName: 'Owner' });
    centerOwnerToken = await login(api, centerOwner.email);
    const centerOnboard = await api.post(`${BASE}/api/organizations/self-service`, {
      headers: auth(centerOwnerToken),
      data: { type: 'diagnostic_center', name: `E2E Diagnostic ${Date.now()}`, city: 'Тараз' },
    });
    expect(centerOnboard.status()).toBe(201);
    const centerPayload = await centerOnboard.json();
    const centerOwnerRefreshToken = centerPayload.data?.refreshToken || centerPayload.refreshToken ||
      (await api.storageState()).cookies.find((cookie) => cookie.name === 'refreshToken')?.value;
    expect(centerOwnerRefreshToken).toBeTruthy();
    fixtureCenterId = centerPayload.data?.entityId;
    const centerAccessToken = centerPayload.data?.accessToken || centerPayload.accessToken;
    expect(centerAccessToken).toBeTruthy();
    centerOwnerToken = centerAccessToken;
    const centerTokenPayload = JSON.parse(Buffer.from(centerAccessToken.split('.')[1], 'base64url').toString('utf8')) as {
      role?: string;
      organizationType?: string;
      organizationId?: string;
      branchId?: string;
    };
    expect(centerTokenPayload.role).toBe('DIAGNOSTIC_OWNER');
    expect(centerTokenPayload.organizationType).toBe('DIAGNOSTIC_CENTER');
    expect(centerTokenPayload.organizationId).toBeTruthy();
    expect(centerTokenPayload.branchId).toBeTruthy();

    // Operational referral/result tests start from an approved, visible partner
    // workspace. Self-service onboarding intentionally creates PENDING visibility;
    // this fixture advances only that lifecycle prerequisite without weakening the
    // production fail-closed policy.
    const centerOrgId = centerTokenPayload.organizationId!;
    const centerOrg = await prisma.organization.findUnique({ where: { id: centerOrgId }, select: { settings: true } });
    const centerSettings = centerOrg?.settings && typeof centerOrg.settings === 'object' ? centerOrg.settings as Record<string, unknown> : {};
    await prisma.organization.update({
      where: { id: centerOrgId },
      data: {
        settings: {
          ...centerSettings,
          lifecycle: 'ACTIVE_VERIFIED',
          verification: 'APPROVED',
          ecosystemVisible: true,
          legal: {
            ...((centerSettings.legal && typeof centerSettings.legal === 'object') ? centerSettings.legal as Record<string, unknown> : {}),
            status: 'READY',
          },
        },
      },
    });

    const radiologist = await createTestUser({
      email: `radiologist-${Date.now()}@test.dentvision`,
      firstName: 'E2E',
      lastName: 'Radiologist',
      role: 'STUDENT' as any,
    });
    centerRadiologistId = radiologist.id;
    const radiologistInvite = await api.post(`${BASE}/api/iam/invitations`, {
      headers: auth(centerOwnerToken),
      data: { organizationId: centerOrgId, role: 'radiologist', email: radiologist.email },
    });
    expect(radiologistInvite.status(), await radiologistInvite.text()).toBe(201);
    const radiologistInviteCode = (await radiologistInvite.json()).data.code;
    expect(radiologistInviteCode).toMatch(/^[0-9A-F]{8}$/);

    const radiologistBaseToken = await login(api, radiologist.email);
    const radiologistJoin = await api.post(`${BASE}/api/iam/join-by-invite`, {
      headers: auth(radiologistBaseToken),
      data: { code: radiologistInviteCode },
    });
    expect(radiologistJoin.status(), await radiologistJoin.text()).toBe(201);
    const radiologistContextsRes = await api.get(`${BASE}/api/iam/me/contexts`, { headers: auth(radiologistBaseToken) });
    expect(radiologistContextsRes.status()).toBe(200);
    const radiologistContexts = (await radiologistContextsRes.json()).data?.contexts || [];
    const radiologistContext = radiologistContexts.find((item: any) => item.scopeType === 'DIAGNOSTIC_CENTER' && item.organizationId === centerOrgId);
    expect(radiologistContext).toBeTruthy();
    expect(radiologistContext.roleKey).toBe('radiologist');
    const switchedRadiologist = await api.post(`${BASE}/api/iam/switch-context`, {
      headers: auth(radiologistBaseToken),
      data: { scopeType: radiologistContext.scopeType, scopeId: radiologistContext.scopeId, branchId: radiologistContext.branchId },
    });
    expect(switchedRadiologist.status()).toBe(200);
    centerRadiologistToken = (await switchedRadiologist.json()).data.accessToken;
    expect(centerRadiologistToken).toBeTruthy();
    const radiologistTokenPayload = JSON.parse(Buffer.from(centerRadiologistToken.split('.')[1], 'base64url').toString('utf8')) as { role?: string; personType?: string; organizationType?: string };
    expect(radiologistTokenPayload.role).toBe('DOCTOR');
    expect(radiologistTokenPayload.personType).toBe('RADIOLOGIST');
    expect(radiologistTokenPayload.organizationType).toBe('DIAGNOSTIC_CENTER');

    // Refresh the diagnostic-center owner's scoped token captured at onboarding.
    // The shared APIRequestContext has since logged in the radiologist and its cookie
    // jar now belongs to that second user.
    const refreshRes = await api.post(`${BASE}/api/auth/refresh`, {
      data: { refreshToken: centerOwnerRefreshToken },
    });
    expect(refreshRes.status()).toBe(200);
    const refreshedPayload = await refreshRes.json();
    const refreshedAccessToken = refreshedPayload.data?.accessToken || refreshedPayload.accessToken;
    expect(refreshedAccessToken).toBeTruthy();
    centerOwnerToken = refreshedAccessToken;
    const refreshedTokenPayload = JSON.parse(Buffer.from(refreshedAccessToken.split('.')[1], 'base64url').toString('utf8')) as {
      role?: string;
      organizationType?: string;
      organizationId?: string;
    };
    expect(refreshedTokenPayload.role).toBe('DIAGNOSTIC_OWNER');
    expect(refreshedTokenPayload.organizationType).toBe('DIAGNOSTIC_CENTER');
    expect(refreshedTokenPayload.organizationId).toBe(centerTokenPayload.organizationId);

    expect(centerOrgId).toBeTruthy();
    const branchList = await api.get(
      `${BASE}/api/organizations/branches?organizationId=${encodeURIComponent(centerOrgId)}`,
      { headers: auth(centerOwnerToken) },
    );
    expect(branchList.status()).toBe(200);
    const partnerBranches = (await branchList.json()).data || [];
    expect(partnerBranches.length).toBeGreaterThanOrEqual(1);
    const centerDefaultBranch = partnerBranches.find((item: any) => item.isDefault) || partnerBranches[0];
    const centerContextsResponse = await api.get(BASE + '/api/iam/me/contexts', { headers: auth(centerOwnerToken) });
    expect(centerContextsResponse.status()).toBe(200);
    const centerContexts = (await centerContextsResponse.json()).data?.contexts || [];
    const centerContext = centerContexts.find((item: any) => item.scopeType === 'DIAGNOSTIC_CENTER' && item.organizationId === centerOrgId);
    expect(centerContext).toBeTruthy();
    const switchCenterContext = await api.post(BASE + '/api/iam/switch-context', {
      headers: auth(centerOwnerToken),
      data: { scopeType: centerContext.scopeType, scopeId: centerContext.scopeId, branchId: centerDefaultBranch.id },
    });
    const switchedCenterBody = await switchCenterContext.json();
    expect(switchCenterContext.status(), JSON.stringify(switchedCenterBody)).toBe(200);
    centerOwnerToken = switchedCenterBody.data.accessToken;
    const centerScopedClaims = JSON.parse(Buffer.from(centerOwnerToken.split('.')[1], 'base64url').toString('utf8')) as { branchId?: string; organizationId?: string };
    expect(centerScopedClaims.organizationId).toBe(centerOrgId);
    expect(centerScopedClaims.branchId).toBe(centerDefaultBranch.id);

    const labOwner = await createTestUser({ email: `medical-lab-owner-${Date.now()}@test.dentvision`, firstName: 'Medical Lab', lastName: 'Owner', role: 'STUDENT' as any });
    labOwnerId = labOwner.id;
    medicalLabUserIds.push(labOwner.id);
    labOwnerToken = await login(api, labOwner.email);
    const labOnboard = await api.post(`${BASE}/api/organizations/self-service`, {
      headers: auth(labOwnerToken),
      data: { type: 'medical_lab', name: `E2E Medical Lab ${Date.now()}`, city: 'Тараз' },
    });
    expect(labOnboard.status()).toBe(201);
    const labPayload = await labOnboard.json();
    fixtureLabId = labPayload.data?.entityId;
    const labAccessToken = labPayload.data?.accessToken || labPayload.accessToken;
    expect(labAccessToken).toBeTruthy();
    labOwnerToken = labAccessToken;
    const labOwnerClaims = JSON.parse(Buffer.from(labOwnerToken.split('.')[1], 'base64url').toString('utf8')) as { organizationId?: string; organizationType?: string };
    fixtureLabOrganizationId = String(labOwnerClaims.organizationId || '');
    expect(labOwnerClaims.organizationType).toBe('LABORATORY');
    expect(fixtureLabOrganizationId).toBeTruthy();

    // This disposable E2E organization must satisfy the same explicit
    // verification boundary as a commercially approved medical laboratory.
    // Production approval remains owned by the platform verification workflow.
    const medicalLabOrg = await prisma.organization.findUnique({
      where: { id: fixtureLabOrganizationId },
      select: { settings: true },
    });
    const medicalLabSettings = medicalLabOrg?.settings && typeof medicalLabOrg.settings === 'object'
      ? medicalLabOrg.settings as Record<string, unknown>
      : {};
    await prisma.organization.update({
      where: { id: fixtureLabOrganizationId },
      data: {
        settings: {
          ...medicalLabSettings,
          lifecycle: 'ACTIVE_VERIFIED',
          verification: 'APPROVED',
          ecosystemVisible: true,
        },
      },
    });
    const verifiedMedicalLab = await prisma.organization.findUnique({
      where: { id: fixtureLabOrganizationId },
      select: { settings: true },
    });
    expect(verifiedMedicalLab?.settings).toMatchObject({
      lifecycle: 'ACTIVE_VERIFIED',
      verification: 'APPROVED',
      ecosystemVisible: true,
    });

    const createMedicalLabRole = async (label: string, roleKey: string) => {
      const user = await createTestUser({
        email: 'medical-lab-' + label + '-' + Date.now() + '@test.dentvision',
        firstName: 'Medical Lab',
        lastName: label,
        role: 'STUDENT' as any,
      });
      medicalLabUserIds.push(user.id);
      const person = await prisma.person.upsert({
        where: { userId_organizationId: { userId: user.id, organizationId: fixtureLabOrganizationId } },
        update: { fullName: 'Medical Lab ' + label, personType: 'STAFF', email: user.email },
        create: {
          id: randomUUID(), fullName: 'Medical Lab ' + label, personType: 'STAFF',
          organizationId: fixtureLabOrganizationId, userId: user.id, email: user.email,
        },
      });
      const role = await prisma.role.findUnique({ where: { key: roleKey }, select: { id: true } });
      expect(role?.id, 'canonical partner role ' + roleKey).toBeTruthy();
      const scopeKey = 'organization:' + fixtureLabOrganizationId;
      await prisma.personRole.upsert({
        where: { personId_roleId_scopeKey: { personId: person.id, roleId: role!.id, scopeKey } },
        update: { scopeType: 'organization', scopeId: fixtureLabOrganizationId },
        create: {
          id: randomUUID(), personId: person.id, roleId: role!.id,
          scopeType: 'organization', scopeId: fixtureLabOrganizationId, scopeKey,
        },
      });
      let assignedBranchId: string | undefined;
      if (roleKey === 'medical_lab_technician' || roleKey === 'medical_lab_manager') {
        // These roles are branch-scoped. An organization-level PersonRole is not
        // enough to enter the workspace; the member must be assigned to a real,
        // active branch in this exact organization.
        const defaultBranch = await prisma.branch.findFirst({
          where: { organizationId: fixtureLabOrganizationId, active: true },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
          select: { id: true },
        });
        expect(defaultBranch?.id, 'active default branch for medical_lab_technician').toBeTruthy();
        assignedBranchId = defaultBranch!.id;
        await prisma.branchMember.upsert({
          where: { personId_branchId: { personId: person.id, branchId: assignedBranchId } },
          update: { active: true },
          create: { id: randomUUID(), personId: person.id, branchId: assignedBranchId, active: true },
        });
      }
      await prisma.laboratoryMember.upsert({
        where: { labId_userId: { labId: fixtureLabId, userId: user.id } },
        update: { role: 'technician' },
        create: { id: randomUUID(), labId: fixtureLabId, userId: user.id, role: 'technician' },
      });
      const baseToken = await login(api, user.email);
      const contextsResponse = await api.get(BASE + '/api/iam/me/contexts', { headers: auth(baseToken) });
      expect(contextsResponse.status()).toBe(200);
      const contexts = (await contextsResponse.json()).data?.contexts || [];
      const context = contexts.find((item: any) => item.scopeType === 'LABORATORY' && item.organizationId === fixtureLabOrganizationId);
      expect(context, 'medical lab context for ' + roleKey).toBeTruthy();
      const switched = await api.post(BASE + '/api/iam/switch-context', {
        headers: auth(baseToken),
        data: { scopeType: 'LABORATORY', scopeId: fixtureLabId },
      });
      expect(switched.status(), await switched.text()).toBe(200);
      const token = (await switched.json()).data.accessToken as string;
      expect(token).toBeTruthy();
      if (roleKey === 'medical_lab_technician' || roleKey === 'medical_lab_manager') {
        const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { branchId?: string };
        expect(claims.branchId).toBe(assignedBranchId);
      }
      return { id: user.id, token };
    };

    const medicalTechnician = await createMedicalLabRole('technician', 'medical_lab_technician');
    medicalLabTechnicianId = medicalTechnician.id;
    medicalLabTechnicianToken = medicalTechnician.token;
    const medicalQuality = await createMedicalLabRole('quality', 'medical_lab_quality');
    medicalLabQualityId = medicalQuality.id;
    medicalLabQualityToken = medicalQuality.token;
    const medicalValidator = await createMedicalLabRole('validator', 'medical_lab_validator');
    medicalLabValidatorId = medicalValidator.id;
    medicalLabValidatorToken = medicalValidator.token;
    const medicalDoctor = await createMedicalLabRole('doctor', 'medical_lab_doctor');
    medicalLabDoctorId = medicalDoctor.id;
    medicalLabDoctorToken = medicalDoctor.token;
    const medicalFinance = await createMedicalLabRole('finance', 'medical_lab_finance');
    medicalLabFinanceToken = medicalFinance.token;
    const medicalManager = await createMedicalLabRole('manager', 'medical_lab_manager');
    medicalLabManagerId = medicalManager.id;
    medicalLabManagerToken = medicalManager.token;

    const medicalLabTeam = await api.get(`${BASE}/api/lab-orders/medical-laboratory/team`, { headers: auth(labOwnerToken) });
    expect(medicalLabTeam.status(), await medicalLabTeam.text()).toBe(200);
    const medicalLabTeamRows = (await medicalLabTeam.json()).data || [];
    expect(medicalLabTeamRows.some((member: any) => member.userId === labOwnerId && member.isOwner === true)).toBe(true);

    const superadminMedicalLabTeam = await api.get(
      `${BASE}/api/lab-orders/medical-laboratory/team?organizationId=${encodeURIComponent(fixtureLabOrganizationId)}`,
      { headers: auth(superadminToken) },
    );
    expect(superadminMedicalLabTeam.status(), await superadminMedicalLabTeam.text()).toBe(200);
    const superadminMedicalLabRows = (await superadminMedicalLabTeam.json()).data || [];
    expect(superadminMedicalLabRows.some((member: any) => member.userId === labOwnerId && member.isOwner === true)).toBe(true);

    const foreignMedicalLabTeam = await api.get(
      `${BASE}/api/lab-orders/medical-laboratory/team?organizationId=${encodeURIComponent(fixtureLabOrganizationId)}`,
      { headers: auth(ownerToken) },
    );
    expect(foreignMedicalLabTeam.status()).toBe(403);

    const dentalLabOwner = await createTestUser({ email: `dental-lab-owner-${Date.now()}@test.dentvision`, firstName: 'Dental Lab', lastName: 'Owner' });
    const dentalLabBaseToken = await login(api, dentalLabOwner.email);
    const dentalLabOnboard = await api.post(`${BASE}/api/organizations/self-service`, {
      headers: auth(dentalLabBaseToken),
      data: { type: 'dental_lab', name: `E2E Dental Lab ${Date.now()}`, city: 'Тараз' },
    });
    expect(dentalLabOnboard.status()).toBe(201);
    const dentalLabPayload = await dentalLabOnboard.json();
    fixtureDentalLabId = dentalLabPayload.data?.entityId;
    dentalLabOwnerToken = dentalLabPayload.data?.accessToken || dentalLabPayload.accessToken;
    expect(fixtureDentalLabId).toBeTruthy();
    expect(dentalLabOwnerToken).toBeTruthy();
    const dentalLabClaims = JSON.parse(Buffer.from(dentalLabOwnerToken.split('.')[1], 'base64url').toString('utf8')) as { role?: string; organizationType?: string; organizationId?: string };
    expect(dentalLabClaims.role).toBe('DENTAL_LAB_OWNER');
    expect(dentalLabClaims.organizationType).toBe('LABORATORY');
    expect(dentalLabClaims.organizationId).toBeTruthy();
    fixtureDentalLabOrganizationId = dentalLabClaims.organizationId!;
    // Synthetic E2E database only: mirror the canonical approved state after
    // owner and platform signatures. Production approval remains enforced by
    // the organization verification endpoint and its published legal documents.
    const approveDentalPartner = async (organizationId: string) => {
      const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { settings: true } });
      const settings = org?.settings && typeof org.settings === 'object' ? org.settings as Record<string, unknown> : {};
      const existingLegal = settings.legal && typeof settings.legal === 'object'
        ? settings.legal as Record<string, unknown>
        : {};
      await prisma.organization.update({
        where: { id: organizationId },
        data: {
          settings: {
            ...settings,
            laboratoryType: 'DENTAL_LAB',
            selfServiceType: 'dental_lab',
            lifecycle: 'ACTIVE_VERIFIED',
            verification: 'APPROVED',
            ecosystemVisible: true,
            legal: {
              ...existingLegal,
              status: 'DOCUMENTS_READY',
              ownerSigned: true,
              platformSigned: true,
              platformSignedAt: new Date().toISOString(),
            },
          },
        },
      });
    };
    await approveDentalPartner(dentalLabClaims.organizationId);

    const alternativeDentalOwner = await createTestUser({ email: `dental-lab-alt-${Date.now()}@test.dentvision`, firstName: 'Alternative', lastName: 'Dental Lab' });
    const alternativeDentalBaseToken = await login(api, alternativeDentalOwner.email);
    const alternativeDentalOnboard = await api.post(`${BASE}/api/organizations/self-service`, {
      headers: auth(alternativeDentalBaseToken),
      data: { type: 'dental_lab', name: `E2E Alternative Dental Lab ${Date.now()}`, city: 'Тараз' },
    });
    expect(alternativeDentalOnboard.status()).toBe(201);
    const alternativeDentalPayload = await alternativeDentalOnboard.json();
    fixtureAlternativeDentalLabId = alternativeDentalPayload.data?.entityId;
    alternativeDentalLabOwnerToken = alternativeDentalPayload.data?.accessToken || alternativeDentalPayload.accessToken;
    expect(fixtureAlternativeDentalLabId).toBeTruthy();
    expect(alternativeDentalLabOwnerToken).toBeTruthy();
    const alternativeDentalClaims = JSON.parse(Buffer.from(alternativeDentalLabOwnerToken.split('.')[1], 'base64url').toString('utf8')) as { organizationId?: string };
    expect(alternativeDentalClaims.organizationId).toBeTruthy();
    await approveDentalPartner(alternativeDentalClaims.organizationId);

    const dentalTechnician = await createTestUser({ email: `dental-technician-${Date.now()}@test.dentvision`, firstName: 'Dental', lastName: 'Technician', role: 'STUDENT' as any });
    dentalTechnicianId = dentalTechnician.id;
    await prisma.laboratoryMember.upsert({
      where: { labId_userId: { labId: fixtureDentalLabId, userId: dentalTechnicianId } },
      update: { role: 'technician' },
      create: { id: randomUUID(), labId: fixtureDentalLabId, userId: dentalTechnicianId, role: 'technician' },
    });
    const technicianPerson = await prisma.person.upsert({
      where: { userId_organizationId: { userId: dentalTechnicianId, organizationId: dentalLabClaims.organizationId! } },
      update: { fullName: 'Dental Technician', personType: 'STAFF', email: dentalTechnician.email },
      create: {
        id: randomUUID(), fullName: 'Dental Technician', personType: 'STAFF',
        organizationId: dentalLabClaims.organizationId!, userId: dentalTechnicianId, email: dentalTechnician.email,
      },
    });
    const technicianRole = await prisma.role.findUnique({ where: { key: 'dental_technician' }, select: { id: true } });
    expect(technicianRole?.id).toBeTruthy();
    const technicianScopeKey = `organization:${dentalLabClaims.organizationId}`;
    await prisma.personRole.upsert({
      where: { personId_roleId_scopeKey: { personId: technicianPerson.id, roleId: technicianRole!.id, scopeKey: technicianScopeKey } },
      update: { scopeType: 'organization', scopeId: dentalLabClaims.organizationId },
      create: {
        id: randomUUID(), personId: technicianPerson.id, roleId: technicianRole!.id,
        scopeType: 'organization', scopeId: dentalLabClaims.organizationId, scopeKey: technicianScopeKey,
      },
    });
    const dentalTechnicianBaseToken = await login(api, dentalTechnician.email);
    const technicianContextsRes = await api.get(`${BASE}/api/iam/me/contexts`, { headers: auth(dentalTechnicianBaseToken) });
    expect(technicianContextsRes.status()).toBe(200);
    const technicianContexts = (await technicianContextsRes.json()).data?.contexts || [];
    const technicianContext = technicianContexts.find((item: any) => item.scopeType === 'LABORATORY' && item.organizationId === dentalLabClaims.organizationId);
    expect(technicianContext).toBeTruthy();
    // Dental production roles are ASSIGNED-scoped: they must not inherit or
    // select an organization branch. Orders are authorized through the
    // immutable technicianId assignment on each laboratory work item.
    expect(technicianContext.branchId).toBeUndefined();
    const switchedTechnician = await api.post(`${BASE}/api/iam/switch-context`, {
      headers: auth(dentalTechnicianBaseToken),
      data: { scopeType: technicianContext.scopeType, scopeId: technicianContext.scopeId },
    });
    const switchedTechnicianBody = await switchedTechnician.json();
    expect(switchedTechnician.status(), JSON.stringify(switchedTechnicianBody)).toBe(200);
    dentalTechnicianToken = switchedTechnicianBody.data.accessToken;
    const dentalTechnicianClaims = JSON.parse(Buffer.from(dentalTechnicianToken.split('.')[1], 'base64url').toString('utf8')) as { role?: string; organizationType?: string; organizationId?: string; branchId?: string };
    // The canonical PersonRole remains dental_technician; the legacy JWT enum
    // compatibility claim is LAB and must never be used as the partner role key.
    expect(dentalTechnicianClaims.role).toBe('LAB');
    expect(dentalTechnicianClaims.organizationType).toBe('LABORATORY');
    expect(dentalTechnicianClaims.organizationId).toBe(dentalLabClaims.organizationId);
    expect(dentalTechnicianClaims.branchId).toBeUndefined();

    const patient = await api.post(`${BASE}/api/patients`, {
      headers: auth(ownerToken),
      data: { iin: makeIin(), firstName: 'Partner', lastName: 'Lifecycle', phone: `+7700${Date.now() % 10000000}` },
    });
    expect(patient.status()).toBe(201);
    patientId = (await patient.json()).data?.id || (await patient.json()).id;
  });

  test.afterAll(async () => {
    if (medicalLabOrderIds.length) {
      await prisma.$executeRawUnsafe(
        `DELETE FROM "medical_lab_orders" WHERE "id" = ANY($1::text[])`,
        medicalLabOrderIds,
      ).catch(() => {});
    }
    if (medicalLabDirectIntakeIds.length) {
      await prisma.$executeRawUnsafe(
        `DELETE FROM "medical_lab_direct_intakes" WHERE "id" = ANY($1::text[])`,
        medicalLabDirectIntakeIds,
      ).catch(() => {});
    }
    if (medicalLabPublicTestIds.length) {
      await prisma.laboratoryTest.deleteMany({ where: { id: { in: medicalLabPublicTestIds } } }).catch(() => {});
    }
    if (medicalLabOriginalEcosystemVisible !== null && fixtureLabOrganizationId) {
      const currentOrganization = await prisma.organization.findUnique({ where: { id: fixtureLabOrganizationId }, select: { settings: true } }).catch(() => null);
      const currentSettings = currentOrganization?.settings && typeof currentOrganization.settings === 'object'
        ? currentOrganization.settings as Record<string, unknown>
        : {};
      await prisma.organization.update({
        where: { id: fixtureLabOrganizationId },
        data: { settings: { ...currentSettings, ecosystemVisible: medicalLabOriginalEcosystemVisible } },
      }).catch(() => {});
    }
    for (const userId of medicalLabUserIds) {
      await prisma.laboratoryMember.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.personRole.deleteMany({ where: { person: { userId } } }).catch(() => {});
      await prisma.person.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    if (rb037VisitIds.length) {
      await prisma.visit.deleteMany({ where: { id: { in: rb037VisitIds } } }).catch(() => {});
    }
    if (rb037ReferralIds.length) {
      await prisma.referral.deleteMany({ where: { id: { in: rb037ReferralIds } } }).catch(() => {});
    }
    if (rb037PersonRoleIds.length) {
      await prisma.personRole.deleteMany({ where: { id: { in: rb037PersonRoleIds } } }).catch(() => {});
    }
    if (rb037PersonIds.length) {
      await prisma.person.deleteMany({ where: { id: { in: rb037PersonIds } } }).catch(() => {});
    }
    for (const userId of rb037UserIds) {
      await prisma.clinicMember.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.personRole.deleteMany({ where: { person: { userId } } }).catch(() => {});
      await prisma.person.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    if (dentalTechnicianId) {
      await prisma.personRole.deleteMany({ where: { person: { userId: dentalTechnicianId } } }).catch(() => {});
      await prisma.person.deleteMany({ where: { userId: dentalTechnicianId } }).catch(() => {});
      await prisma.laboratoryMember.deleteMany({ where: { userId: dentalTechnicianId } }).catch(() => {});
      await prisma.user.delete({ where: { id: dentalTechnicianId } }).catch(() => {});
    }
    if (centerRadiologistId) {
      await prisma.diagnosticCenterMember.deleteMany({ where: { userId: centerRadiologistId } }).catch(() => {});
      await prisma.personRole.deleteMany({ where: { person: { userId: centerRadiologistId } } }).catch(() => {});
      await prisma.person.deleteMany({ where: { userId: centerRadiologistId } }).catch(() => {});
      await prisma.user.delete({ where: { id: centerRadiologistId } }).catch(() => {});
    }
    if (partnerLabOrderIds.length) {
      await prisma.labOrder.deleteMany({ where: { id: { in: partnerLabOrderIds } } }).catch(() => {});
    }
    if (partnerReferralIds.length) {
      await prisma.referral.deleteMany({ where: { id: { in: partnerReferralIds } } }).catch(() => {});
    }
    for (const fixture of partnerNetworkFixtures) {
      await prisma.partnerAgreement.deleteMany({ where: { connectionId: fixture.connectionId } }).catch(() => {});
      await prisma.partnerConnection.deleteMany({ where: { id: fixture.connectionId } }).catch(() => {});
      await prisma.partnerWorkLocation.deleteMany({ where: { id: fixture.workLocationId } }).catch(() => {});
    }
    await api.dispose();
    await prisma.$disconnect();
  });

  test('PARTNER-000: partner subscription reads require the active organization and Finance/Billing permissions', async () => {
    expect(fixtureCenterId).toBeTruthy();
    expect(fixtureLabId).toBeTruthy();

    const medicalFinance = await api.get(`${BASE}/api/subscriptions/PARTNER/${fixtureLabId}`, {
      headers: auth(medicalLabFinanceToken),
    });
    const medicalFinanceText = await medicalFinance.text();
    expect(medicalFinance.status(), medicalFinanceText).toBe(200);
    expect(JSON.parse(medicalFinanceText).data).toMatchObject({
      ownerType: 'PARTNER',
      ownerId: fixtureLabId,
    });

    const medicalTechnician = await api.get(`${BASE}/api/subscriptions/PARTNER/${fixtureLabId}`, {
      headers: auth(medicalLabTechnicianToken),
    });
    const medicalTechnicianText = await medicalTechnician.text();
    expect(medicalTechnician.status(), medicalTechnicianText).toBe(403);

    const centerOwner = await api.get(`${BASE}/api/subscriptions/PARTNER/${fixtureCenterId}`, {
      headers: auth(centerOwnerToken),
    });
    const centerOwnerText = await centerOwner.text();
    expect(centerOwner.status(), centerOwnerText).toBe(200);
    expect(JSON.parse(centerOwnerText).data).toMatchObject({
      ownerType: 'PARTNER',
      ownerId: fixtureCenterId,
    });

    const centerRadiologist = await api.get(`${BASE}/api/subscriptions/PARTNER/${fixtureCenterId}`, {
      headers: auth(centerRadiologistToken),
    });
    const centerRadiologistText = await centerRadiologist.text();
    expect(centerRadiologist.status(), centerRadiologistText).toBe(403);

    const clinicOwner = await api.get(`${BASE}/api/subscriptions/PARTNER/${fixtureCenterId}`, {
      headers: auth(ownerToken),
    });
    const clinicOwnerText = await clinicOwner.text();
    expect(clinicOwner.status(), clinicOwnerText).toBe(403);

    const crossOrganizationFinance = await api.get(`${BASE}/api/subscriptions/PARTNER/${fixtureCenterId}`, {
      headers: auth(medicalLabFinanceToken),
    });
    const crossOrganizationFinanceText = await crossOrganizationFinance.text();
    expect(crossOrganizationFinance.status(), crossOrganizationFinanceText).toBe(403);
  });

  test('RB-035: diagnostic settlements stay isolated to the active partner organization', async () => {
    expect(fixtureCenterId).toBeTruthy();
    expect(fixtureLabId).toBeTruthy();
    expect(centerOwnerToken).toBeTruthy();

    const ownSettlementId = randomUUID();
    const foreignSettlementId = randomUUID();
    const periodStart = new Date('2026-11-01T00:00:00.000Z');
    const periodEnd = new Date('2026-12-01T00:00:00.000Z');

    await prisma.settlement.createMany({
      data: [
        {
          id: ownSettlementId,
          ownerType: 'CENTER',
          ownerId: fixtureCenterId,
          periodStart,
          periodEnd,
          referralCount: 1,
          commissionMinor: 12345n,
          status: 'open',
        },
        {
          id: foreignSettlementId,
          ownerType: 'LAB',
          ownerId: fixtureLabId,
          periodStart,
          periodEnd,
          referralCount: 1,
          commissionMinor: 67890n,
          status: 'open',
        },
      ],
    });

    try {
      const list = await api.get(`${BASE}/api/diagnostics/settlements`, {
        headers: auth(centerOwnerToken),
      });
      const listBody = await list.json();
      expect(list.status(), JSON.stringify(listBody)).toBe(200);
      const settlementIds = (listBody.data?.items || []).map((item: any) => item.id);
      expect(settlementIds).toContain(ownSettlementId);
      expect(settlementIds).not.toContain(foreignSettlementId);

      const widenedList = await api.get(
        `${BASE}/api/diagnostics/settlements?ownerType=LAB&ownerId=${encodeURIComponent(fixtureLabId)}`,
        { headers: auth(centerOwnerToken) },
      );
      expect(widenedList.status(), await widenedList.text()).toBe(400);

      const paymentCountBefore = await prisma.payment.count({
        where: { refType: 'settlement', refId: foreignSettlementId },
      });
      const reservationCountBefore = await prisma.idempotencyRecord.count({
        where: { key: `settlement-payment:${foreignSettlementId}` },
      });
      const crossOrganizationPayment = await api.post(
        `${BASE}/api/diagnostics/settlements/${foreignSettlementId}/pay`,
        { headers: auth(centerOwnerToken), data: {} },
      );
      expect(crossOrganizationPayment.status(), await crossOrganizationPayment.text()).toBe(404);
      expect(await prisma.payment.count({
        where: { refType: 'settlement', refId: foreignSettlementId },
      })).toBe(paymentCountBefore);
      expect(await prisma.idempotencyRecord.count({
        where: { key: `settlement-payment:${foreignSettlementId}` },
      })).toBe(reservationCountBefore);
    } finally {
      await prisma.idempotencyRecord.deleteMany({
        where: { key: { in: [
          `settlement-payment:${ownSettlementId}`,
          `settlement-payment:${foreignSettlementId}`,
          `audit:diagnostics.settlement.payment.requested:${ownSettlementId}`,
          `audit:diagnostics.settlement.payment.requested:${foreignSettlementId}`,
        ] } },
      });
      await prisma.settlement.deleteMany({
        where: { id: { in: [ownSettlementId, foreignSettlementId] } },
      });
    }
  });

  test('RB-035: clinic cashier marks a clinic-only diagnostic referral paid within clinic scope', async () => {
    const clinic = await prisma.clinic.findFirst({
      where: { name: 'E2E Clinic A' },
      select: { id: true },
    });
    expect(clinic?.id).toBeTruthy();
    const branches = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM branches
       WHERE clinic_id = ${clinic!.id}
         AND "isDefault" = true
       LIMIT 1
    `;
    expect(branches[0]?.id).toBeTruthy();

    const ownerContextsResponse = await api.get(`${BASE}/api/iam/me/contexts`, {
      headers: auth(ownerToken),
    });
    expect(ownerContextsResponse.status(), await ownerContextsResponse.text()).toBe(200);
    const ownerContexts = (await ownerContextsResponse.json()).data?.contexts || [];
    const clinicContext = ownerContexts.find((context: any) =>
      context.scopeType === 'CLINIC' && context.scopeId === clinic!.id,
    );
    expect(clinicContext, 'active clinic workspace for cashier regression').toBeTruthy();
    const switchedClinicContext = await api.post(`${BASE}/api/iam/switch-context`, {
      headers: auth(ownerToken),
      data: {
        scopeType: clinicContext.scopeType,
        scopeId: clinicContext.scopeId,
      },
    });
    expect(switchedClinicContext.status(), await switchedClinicContext.text()).toBe(200);
    const clinicCashierToken = (await switchedClinicContext.json()).data.accessToken as string;
    expect(clinicCashierToken).toBeTruthy();
    const clinicClaims = JSON.parse(Buffer.from(clinicCashierToken.split('.')[1], 'base64url').toString('utf8')) as {
      clinicId?: string;
      organizationType?: string;
    };
    expect(clinicClaims).toMatchObject({ clinicId: clinic!.id, organizationType: 'CLINIC' });

    const created = await api.post(`${BASE}/api/diagnostics/referrals`, {
      headers: auth(clinicCashierToken),
      data: {
        clinicId: clinic!.id,
        branchId: branches[0].id,
        patientId,
        doctorId,
        patientName: 'Clinic cashier E2E',
        category: 'CBCT',
        studyType: 'Clinic-only cashier regression',
        complaints: 'Synthetic E2E fixture',
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const referral = (await created.json()).data;
    expect(referral.centerId).toBeFalsy();
    expect(referral.labId).toBeFalsy();

    let partnerAssignedReferralId: string | undefined;
    try {
      const partnerAssigned = await prisma.referral.create({
        data: {
          id: randomUUID(),
          clinicId: clinic!.id,
          branchId: branches[0].id,
          patientId,
          doctorId,
          patientName: 'Clinic cannot collect partner-owned referral',
          category: 'CBCT',
          studyType: 'Partner-owned cashier regression',
          complaints: 'Synthetic E2E fixture',
          centerId: fixtureCenterId,
          status: 'SENT',
        },
        select: { id: true },
      });
      partnerAssignedReferralId = partnerAssigned.id;

      const clinicCannotCollectPartnerOwnedReferral = await api.post(
        `${BASE}/api/diagnostics/referrals/${partnerAssignedReferralId}/mark-paid`,
        { headers: auth(clinicCashierToken), data: { cost: '1250.50' } },
      );
      expect(clinicCannotCollectPartnerOwnedReferral.status(), await clinicCannotCollectPartnerOwnedReferral.text()).toBe(403);

      const collected = await api.post(
        `${BASE}/api/diagnostics/referrals/${referral.id}/mark-paid`,
        { headers: auth(clinicCashierToken), data: { cost: '1250.50' } },
      );
      const collectedBody = await collected.json();
      expect(collected.status(), JSON.stringify(collectedBody)).toBe(200);
      expect(collectedBody.data).toMatchObject({ id: referral.id, paid: true });
      expect(collectedBody.data.centerId).toBeFalsy();
      expect(collectedBody.data.labId).toBeFalsy();

      const persisted = await prisma.referral.findUnique({
        where: { id: referral.id },
        select: { clinicId: true, centerId: true, labId: true, paid: true, cost: true },
      });
      expect(persisted).toMatchObject({
        clinicId: clinic!.id,
        centerId: null,
        labId: null,
        paid: true,
      });
      expect(String(persisted?.cost)).toBe('1250.5');

      const auditCount = await prisma.auditLog.count({
        where: {
          action: 'diagnostics.referral.mark_paid',
          entity: 'referral',
          entityId: referral.id,
        },
      });
      expect(auditCount).toBe(1);

      const duplicate = await api.post(
        `${BASE}/api/diagnostics/referrals/${referral.id}/mark-paid`,
        { headers: auth(clinicCashierToken), data: { cost: '1250.50' } },
      );
      expect(duplicate.status(), await duplicate.text()).toBe(409);
      expect(await prisma.auditLog.count({
        where: { action: 'diagnostics.referral.mark_paid', entityId: referral.id },
      })).toBe(1);
    } finally {
      const cleanupReferralIds = [referral.id, partnerAssignedReferralId].filter((id): id is string => Boolean(id));
      await prisma.auditLog.deleteMany({
        where: { entity: 'referral', entityId: { in: cleanupReferralIds } },
      });
      await prisma.referral.deleteMany({ where: { id: { in: cleanupReferralIds } } });
    }
  });

  test('PARTNER-001: diagnostic center referral → accept → process → result → clinic visibility', async () => {
    const centerId = fixtureCenterId;
    expect(centerId).toBeTruthy();

    const clinic = await prisma.clinic.findFirst({ where: { name: 'E2E Clinic A' }, select: { id: true } });
    const clinicId = clinic?.id;
    const branchRows = clinicId ? await prisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM branches WHERE clinic_id = ${clinicId} AND "isDefault" = true LIMIT 1` : [];
    const patientBranch = await prisma.patient.findUnique({ where: { id: patientId }, select: { branchId: true } });
    const branchId = patientBranch?.branchId || branchRows[0]?.id;
    expect(clinicId).toBeTruthy();
    expect(branchId).toBeTruthy();
    const clinicOrganization = await prisma.organization.findFirst({
      where: { type: 'CLINIC', originalType: 'Clinic', originalId: clinicId, archivedAt: null },
      select: { id: true },
    });
    expect(clinicOrganization?.id).toBeTruthy();
    const centerClaims = JSON.parse(Buffer.from(centerOwnerToken.split('.')[1], 'base64url').toString('utf8')) as { organizationId?: string };
    expect(centerClaims.organizationId).toBeTruthy();
    const centerBranch = await prisma.branch.findFirst({
      where: { organizationId: centerClaims.organizationId, active: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    expect(centerBranch?.id).toBeTruthy();
    let partnerStudy = await prisma.diagnosticStudy.findFirst({
      where: { centerId, name: 'Конусно-лучевая КТ (КЛКТ)', active: true },
      select: { id: true },
    });
    if (!partnerStudy) {
      partnerStudy = await prisma.diagnosticStudy.create({
        data: { id: randomUUID(), centerId, name: 'Конусно-лучевая КТ (КЛКТ)', category: 'CBCT', price: 10000, durationMin: 30, active: true },
        select: { id: true },
      });
    }
    const diagnosticNetwork = await createPartnerNetworkFixture({
      request: api,
      baseUrl: BASE,
      clinicAccessToken: ownerToken,
      partnerAccessToken: centerOwnerToken,
      platformOpsToken: superadminToken,
      clinicOrganizationId: clinicOrganization!.id,
      clinicBranchId: branchId!,
      partnerOrganizationId: centerClaims.organizationId!,
      partnerBranchId: centerBranch!.id,
      partnerName: 'Diagnostic Center',
      serviceId: partnerStudy.id,
      serviceVertical: 'DIAGNOSTIC_STUDY',
      serviceCategory: 'CBCT',
    });
    partnerNetworkFixtures.push(diagnosticNetwork);

    const referralRes = await api.post(`${BASE}/api/diagnostics/referrals`, {
      headers: auth(ownerToken),
      data: {
        clinicId,
        branchId,
        patientId,
        doctorId,
        patientName: 'Partner Lifecycle',
        category: 'CBCT',
        studyType: 'Конусно-лучевая КТ (КЛКТ)',
        centerId,
        partnerConnectionId: diagnosticNetwork.connectionId,
        partnerWorkLocationId: diagnosticNetwork.workLocationId,
        partnerServiceMappingId: diagnosticNetwork.serviceMappingId,
        complaints: 'E2E diagnostic workflow',
        preliminaryDx: 'Confidential preliminary diagnosis',
        allergies: 'E2E allergy: latex',
        specialNotes: 'Confidential clinical note for radiologist only',
        pregnancy: true,
      },
    });
    expect(referralRes.status()).toBe(201);
    const referral = (await referralRes.json()).data;
    partnerReferralIds.push(referral.id);
    expect(referral.status).toBe('SENT');

    // Diagnostic-center equipment is owned by the center, assigned only to its
    // own active equipment, and unavailable to clinics or non-manager staff.
    const modalityCreate = await api.post(`${BASE}/api/diagnostics/centers/${centerId}/modalities`, {
      headers: auth(centerOwnerToken),
      data: {
        name: 'E2E CBCT room 1',
        kind: 'CBCT',
        manufacturer: 'E2E Manufacturer',
        model: 'CBCT-1',
        serialNumber: `CBCT-${randomUUID()}`,
        room: 'Кабинет 1',
        aeTitle: 'DVE2ECBCT',
      },
    });
    expect(modalityCreate.status(), await modalityCreate.text()).toBe(201);
    const modality = (await modalityCreate.json()).data;
    expect(modality.centerId).toBe(centerId);
    expect(modality.status).toBe('active');

    const worklist = await api.get(`${BASE}/api/diagnostics/centers/${centerId}/worklist`, {
      headers: auth(centerOwnerToken),
    });
    expect(worklist.status()).toBe(200);
    const worklistItems = (await worklist.json()).data.items;
    const worklistReferral = worklistItems.find((item: any) => item.id === referral.id);
    expect(worklistReferral).toBeTruthy();
    expect(worklistReferral.patientIin).toBeUndefined();
    expect(worklistReferral.patientPhone).toBeUndefined();
    expect(worklistReferral.patientEmail).toBeUndefined();

    const assignModality = await api.patch(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}/modality`,
      { headers: auth(centerOwnerToken), data: { modalityId: modality.id } },
    );
    expect(assignModality.status()).toBe(200);
    expect((await assignModality.json()).data.modalityId).toBe(modality.id);

    const refreshedWorklist = await api.get(`${BASE}/api/diagnostics/centers/${centerId}/worklist`, {
      headers: auth(centerOwnerToken),
    });
    const assignedItem = (await refreshedWorklist.json()).data.items.find((item: any) => item.id === referral.id);
    expect(assignedItem.modality?.id).toBe(modality.id);

    const workItemDetail = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}`,
      { headers: auth(centerOwnerToken) },
    );
    expect(workItemDetail.status()).toBe(200);
    const detailBody = (await workItemDetail.json()).data;
    expect(detailBody.referral).toMatchObject({
      id: referral.id,
      patientName: 'Partner Lifecycle',
      status: 'SENT',
    });
    expect(Array.isArray(detailBody.events)).toBe(true);

    const invalidAttachment = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/files/upload`, {
      headers: { Authorization: `Bearer ${centerOwnerToken}` },
      multipart: {
        file: {
          name: 'not-an-image.png',
          mimeType: 'image/png',
          buffer: Buffer.from('this is not a PNG file'),
        },
      },
    });
    expect(invalidAttachment.status()).toBe(400);

    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2sAAAAASUVORK5CYII=',
      'base64',
    );
    const malformedDicom = Buffer.alloc(140);
    malformedDicom.write('DICM', 128, 4, 'ascii');
    const malformedDicomUpload = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/files/upload`, {
      headers: { Authorization: `Bearer ${centerOwnerToken}` },
      multipart: { file: { name: 'malformed.dcm', mimeType: 'application/dicom', buffer: malformedDicom } },
    });
    expect(malformedDicomUpload.status()).toBe(400);
    expect((await malformedDicomUpload.json()).code).toBe('DICOM_METADATA_INVALID');

    const s3Configured = Boolean(process.env.S3_BUCKET && process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY);
    const attachmentUpload = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/files/upload`, {
      headers: { Authorization: `Bearer ${centerOwnerToken}` },
      multipart: {
        file: { name: 'diagnostic-e2e.png', mimeType: 'image/png', buffer: tinyPng },
      },
    });
    if (!s3Configured) {
      expect(attachmentUpload.status()).toBe(503);
      expect((await attachmentUpload.json()).code).toBe('DIAGNOSTIC_STORAGE_UNAVAILABLE');
      expect(await prisma.referralFile.count({ where: { referralId: referral.id } })).toBe(0);
    } else {
      expect(attachmentUpload.status(), await attachmentUpload.text()).toBe(201);
      const uploadedFile = (await attachmentUpload.json()).data;
      expect(uploadedFile).toMatchObject({
        referralId: referral.id,
        fileName: 'diagnostic-e2e.png',
        fileType: 'image/png',
      });
      expect(uploadedFile.fileUrl).toBeUndefined();
      expect(uploadedFile.downloadAvailable).toBe(true);
      const referralWithAttachment = await api.get(`${BASE}/api/diagnostics/referrals/${referral.id}`, {
        headers: auth(centerOwnerToken),
      });
      expect(referralWithAttachment.status()).toBe(200);
      const storedAttachment = (await referralWithAttachment.json()).data.files.find((file: any) => file.id === uploadedFile.id);
      expect(storedAttachment?.fileUrl).toBeNull();
      expect(storedAttachment?.downloadAvailable).toBe(true);
      const attachmentDownload = await api.get(
        `${BASE}/api/diagnostics/referrals/${referral.id}/files/${uploadedFile.id}/download-url`,
        { headers: auth(centerOwnerToken) },
      );
      expect(attachmentDownload.status(), await attachmentDownload.text()).toBe(200);
      const attachmentDownloadBody = (await attachmentDownload.json()).data;
      expect(attachmentDownloadBody.url).toMatch(/^https:\/\//);
      expect(attachmentDownloadBody.url).not.toContain('s3://');
      expect(attachmentDownloadBody.expiresInSeconds).toBe(300);
      const deleteAttachment = await api.delete(`${BASE}/api/diagnostics/referral-files/${uploadedFile.id}`, {
        headers: auth(centerOwnerToken),
      });
      expect(deleteAttachment.status()).toBe(200);
      expect(await prisma.referralFile.findUnique({ where: { id: uploadedFile.id } })).toBeNull();
    }

    const dicomIds = { study: dicomUid(), series: dicomUid(), sop: dicomUid() };
    const dicomFixture = buildDicomPart10Fixture(dicomIds);
    const dicomUpload = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/files/upload`, {
      headers: { Authorization: `Bearer ${centerOwnerToken}` },
      multipart: {
        file: { name: 'diagnostic-e2e.dcm', mimeType: 'application/dicom', buffer: dicomFixture.buffer },
      },
    });
    if (!s3Configured) {
      expect(dicomUpload.status()).toBe(503);
      expect((await dicomUpload.json()).code).toBe('DIAGNOSTIC_STORAGE_UNAVAILABLE');
      expect(await prisma.diagnosticDicomStudy.count({ where: { referralId: referral.id } })).toBe(0);
    } else {
      expect(dicomUpload.status(), await dicomUpload.text()).toBe(201);
      const uploadedDicom = (await dicomUpload.json()).data;
      expect(uploadedDicom).toMatchObject({
        fileName: 'diagnostic-e2e.dcm',
        fileType: 'application/dicom',
        downloadAvailable: true,
        dicom: { modality: 'CT', sopInstanceUid: dicomIds.sop },
      });
      const indexedStudy = await prisma.diagnosticDicomStudy.findUnique({
        where: { centerId_studyInstanceUid: { centerId, studyInstanceUid: dicomIds.study } },
        include: { series: { include: { instances: true } } },
      });
      expect(indexedStudy).toMatchObject({
        referralId: referral.id,
        centerId,
        modality: 'CT',
        studyInstanceUid: dicomIds.study,
        series: [{
          seriesInstanceUid: dicomIds.series,
          instances: [{
            referralFileId: uploadedDicom.id,
            sopInstanceUid: dicomIds.sop,
            sopClassUid: dicomFixture.sopClass,
            transferSyntaxUid: '1.2.840.10008.1.2.1',
            rows: 2,
            columns: 2,
            bitsAllocated: 16,
          }],
        }],
      });
      const referralWithDicom = await api.get(`${BASE}/api/diagnostics/referrals/${referral.id}`, {
        headers: auth(centerOwnerToken),
      });
      expect(referralWithDicom.status()).toBe(200);
      const dicomFile = (await referralWithDicom.json()).data.files.find((file: any) => file.id === uploadedDicom.id);
      expect(dicomFile.fileUrl).toBeNull();
      expect(dicomFile.dicom).toMatchObject({
        sopInstanceUid: dicomIds.sop,
        series: { seriesInstanceUid: dicomIds.series, modality: 'CT' },
        study: { studyInstanceUid: dicomIds.study, modality: 'CT' },
      });
      const duplicateSopUpload = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/files/upload`, {
        headers: { Authorization: `Bearer ${centerOwnerToken}` },
        multipart: { file: { name: 'duplicate-sop.dcm', mimeType: 'application/dicom', buffer: dicomFixture.buffer } },
      });
      expect(duplicateSopUpload.status()).toBe(409);
      expect((await duplicateSopUpload.json()).code).toBe('DICOM_INSTANCE_ALREADY_EXISTS');
      expect(await prisma.referralFile.count({ where: { referralId: referral.id, fileName: 'diagnostic-e2e.dcm' } })).toBe(1);
      expect(await prisma.diagnosticDicomInstance.count({ where: { sopInstanceUid: dicomIds.sop } })).toBe(1);

      const otherReferralResponse = await api.post(`${BASE}/api/diagnostics/referrals`, {
        headers: auth(ownerToken),
        data: {
          clinicId,
          branchId,
          patientId,
          doctorId,
          patientName: 'Different DICOM referral',
          category: 'CBCT',
          studyType: 'Конусно-лучевая КТ (КЛКТ)',
          centerId,
          partnerConnectionId: diagnosticNetwork.connectionId,
          partnerWorkLocationId: diagnosticNetwork.workLocationId,
          partnerServiceMappingId: diagnosticNetwork.serviceMappingId,
        },
      });
      expect(otherReferralResponse.status()).toBe(201);
      const otherReferral = (await otherReferralResponse.json()).data;
      partnerReferralIds.push(otherReferral.id);
      const crossReferralDownload = await api.get(
        `${BASE}/api/diagnostics/referrals/${otherReferral.id}/files/${uploadedDicom.id}/download-url`,
        { headers: auth(centerOwnerToken) },
      );
      expect(crossReferralDownload.status()).toBe(404);

      const crossStudyFixture = buildDicomPart10Fixture({
        study: dicomIds.study,
        series: dicomUid(),
        sop: dicomUid(),
      });
      const crossStudyUpload = await api.post(`${BASE}/api/diagnostics/referrals/${otherReferral.id}/files/upload`, {
        headers: { Authorization: `Bearer ${centerOwnerToken}` },
        multipart: {
          file: { name: 'cross-referral-study.dcm', mimeType: 'application/dicom', buffer: crossStudyFixture.buffer },
        },
      });
      expect(crossStudyUpload.status()).toBe(409);
      expect((await crossStudyUpload.json()).code).toBe('DICOM_STUDY_LINK_CONFLICT');
      expect(await prisma.referralFile.count({ where: { referralId: otherReferral.id } })).toBe(0);
      const deleteDicom = await api.delete(`${BASE}/api/diagnostics/referral-files/${uploadedDicom.id}`, {
        headers: auth(centerOwnerToken),
      });
      expect(deleteDicom.status()).toBe(200);
      expect(await prisma.diagnosticDicomInstance.count({ where: { sopInstanceUid: dicomIds.sop } })).toBe(0);
      expect(await prisma.diagnosticDicomSeries.count({ where: { seriesInstanceUid: dicomIds.series } })).toBe(0);
      expect(await prisma.diagnosticDicomStudy.count({ where: { studyInstanceUid: dicomIds.study } })).toBe(0);
    }

    const centerOrganization = await prisma.organization.findFirst({
      where: { originalType: 'DiagnosticCenter', originalId: centerId },
      select: { id: true },
    });
    expect(centerOrganization?.id).toBeTruthy();
    const operatorUser = await createTestUser({
      email: `diagnostic-operator-${randomUUID()}@test.dentvision`,
      firstName: 'E2E',
      lastName: 'Operator',
      role: 'STUDENT' as any,
    });
    const operatorInvite = await api.post(`${BASE}/api/iam/invitations`, {
      headers: auth(centerOwnerToken),
      data: { organizationId: centerOrganization!.id, role: 'operator', email: operatorUser.email },
    });
    expect(operatorInvite.status(), await operatorInvite.text()).toBe(201);
    const operatorInviteCode = (await operatorInvite.json()).data.code;
    expect(operatorInviteCode).toMatch(/^[0-9A-F]{8}$/);
    const operatorBaseToken = await login(api, operatorUser.email);
    const operatorJoin = await api.post(`${BASE}/api/iam/join-by-invite`, {
      headers: auth(operatorBaseToken),
      data: { code: operatorInviteCode },
    });
    expect(operatorJoin.status(), await operatorJoin.text()).toBe(201);
    const operatorContextsRes = await api.get(`${BASE}/api/iam/me/contexts`, { headers: auth(operatorBaseToken) });
    expect(operatorContextsRes.status()).toBe(200);
    const operatorContexts = (await operatorContextsRes.json()).data?.contexts || [];
    const operatorContext = operatorContexts.find((item: any) => item.scopeType === 'DIAGNOSTIC_CENTER' && item.organizationId === centerOrganization!.id);
    expect(operatorContext?.roleKey).toBe('diagnostic_operator');
    expect(operatorContext?.branchId).toBeTruthy();
    const operatorPerson = await prisma.person.findFirst({
      where: { userId: operatorUser.id, organizationId: centerOrganization!.id },
      select: { id: true },
    });
    expect(operatorPerson?.id).toBeTruthy();
    // Accepting a BRANCH-scoped invitation grants only the active default
    // branch; workspace access must not depend on an out-of-band DB mutation.
    const defaultBranchMembership = await prisma.branchMember.findUnique({
      where: { personId_branchId: { personId: operatorPerson!.id, branchId: operatorContext.branchId } },
      select: { id: true, active: true },
    });
    expect(defaultBranchMembership).toMatchObject({ active: true });
    const switchedOperator = await api.post(`${BASE}/api/iam/switch-context`, {
      headers: auth(operatorBaseToken),
      data: { scopeType: operatorContext.scopeType, scopeId: operatorContext.scopeId, branchId: operatorContext.branchId },
    });
    expect(switchedOperator.status(), await switchedOperator.text()).toBe(200);
    const operatorScopedToken = (await switchedOperator.json()).data.accessToken;
    expect(operatorScopedToken).toBeTruthy();
    const operatorTokenClaims = JSON.parse(Buffer.from(operatorScopedToken.split('.')[1], 'base64url').toString('utf8')) as { role?: string; organizationType?: string };
    expect(operatorTokenClaims.role).toBe('ASSISTANT');
    expect(operatorTokenClaims.organizationType).toBe('DIAGNOSTIC_CENTER');

    const staffList = await api.get(`${BASE}/api/diagnostics/centers/${centerId}/worklist/staff`, {
      headers: auth(centerOwnerToken),
    });
    expect(staffList.status()).toBe(200);
    const staffRows = (await staffList.json()).data;
    expect(staffRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ userId: operatorUser.id, role: 'operator' }),
      expect.objectContaining({ userId: centerRadiologistId, role: 'radiologist' }),
    ]));
    expect(staffRows.some((member: any) => member.isOwner === true)).toBe(true);

    const superadminCenterStaffList = await api.get(
      `${BASE}/api/diagnostics/centers/${fixtureCenterId}/worklist/staff`,
      { headers: auth(superadminToken) },
    );
    expect(superadminCenterStaffList.status(), await superadminCenterStaffList.text()).toBe(200);
    const superadminCenterStaffRows = (await superadminCenterStaffList.json()).data || [];
    expect(superadminCenterStaffRows.some((member: any) => member.isOwner === true)).toBe(true);

    const foreignCenterStaffList = await api.get(
      `${BASE}/api/diagnostics/centers/${fixtureCenterId}/worklist/staff`,
      { headers: auth(ownerToken) },
    );
    expect(foreignCenterStaffList.status()).toBe(403);

    const radiologistCannotReadFullStaffList = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/staff`,
      { headers: auth(centerRadiologistToken) },
    );
    expect(radiologistCannotReadFullStaffList.status()).toBe(403);

    const radiologistCannotAssignStaff = await api.patch(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}/assignees`,
      { headers: auth(centerRadiologistToken), data: { operatorUserId: operatorUser.id } },
    );
    expect(radiologistCannotAssignStaff.status()).toBe(403);

    const assignees = await api.patch(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}/assignees`,
      {
        headers: auth(centerOwnerToken),
        data: { operatorUserId: operatorUser.id, radiologistUserId: centerRadiologistId },
      },
    );
    expect(assignees.status(), await assignees.text()).toBe(200);
    expect((await assignees.json()).data).toMatchObject({
      operatorId: expect.any(String),
      radiologistId: expect.any(String),
    });

    const refreshedAssignedDetail = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}`,
      { headers: auth(centerOwnerToken) },
    );
    expect(refreshedAssignedDetail.status()).toBe(200);
    expect((await refreshedAssignedDetail.json()).data.referral).toMatchObject({
      operator: { user: { id: operatorUser.id } },
      radiologist: { user: { id: centerRadiologistId } },
    });

    // A second active branch must not inherit this referral merely because
    // it belongs to the same diagnostic center. The existing assignment to the
    // first branch's operator remains the authorized branch boundary.
    const secondaryBranch = await prisma.branch.create({
      data: {
        id: randomUUID(),
        organizationId: centerOrganization!.id,
        code: `E2E-${randomUUID().slice(0, 8)}`,
        name: 'E2E Secondary Diagnostic Branch',
        city: 'Тараз',
        active: true,
        isDefault: false,
      },
    });
    // Super Admin selects a diagnostic centre from the legacy catalogue ID,
    // while branch records are keyed by the canonical Organization ID.
    const legacyIdBranchDirectory = await api.get(
      `${BASE}/api/branches?organizationId=${encodeURIComponent(centerId)}`,
      { headers: auth(superadminToken) },
    );
    expect(legacyIdBranchDirectory.status(), await legacyIdBranchDirectory.text()).toBe(200);
    const legacyIdBranches = (await legacyIdBranchDirectory.json()).data || [];
    expect(legacyIdBranches.map((branch: any) => branch.id)).toContain(secondaryBranch.id);

    const canonicalIdBranchDirectory = await api.get(
      `${BASE}/api/branches?organizationId=${encodeURIComponent(centerOrganization!.id)}`,
      { headers: auth(superadminToken) },
    );
    expect(canonicalIdBranchDirectory.status(), await canonicalIdBranchDirectory.text()).toBe(200);
    const canonicalIdBranches = (await canonicalIdBranchDirectory.json()).data || [];
    expect(canonicalIdBranches.map((branch: any) => branch.id)).toContain(secondaryBranch.id);

    const secondaryManagerUser = await createTestUser({
      email: `diagnostic-manager-secondary-${randomUUID()}@test.dentvision`,
      firstName: 'E2E',
      lastName: 'Secondary Manager',
      role: 'STUDENT' as any,
    });
    const secondaryManagerInvite = await api.post(`${BASE}/api/iam/invitations`, {
      headers: auth(centerOwnerToken),
      data: { organizationId: centerOrganization!.id, role: 'manager', email: secondaryManagerUser.email },
    });
    expect(secondaryManagerInvite.status(), await secondaryManagerInvite.text()).toBe(201);
    const secondaryManagerCode = (await secondaryManagerInvite.json()).data.code;
    const secondaryManagerBaseToken = await login(api, secondaryManagerUser.email);
    const secondaryManagerJoin = await api.post(`${BASE}/api/iam/join-by-invite`, {
      headers: auth(secondaryManagerBaseToken),
      data: { code: secondaryManagerCode },
    });
    expect(secondaryManagerJoin.status(), await secondaryManagerJoin.text()).toBe(201);
    const secondaryManagerPerson = await prisma.person.findFirst({
      where: { userId: secondaryManagerUser.id, organizationId: centerOrganization!.id },
      select: { id: true },
    });
    expect(secondaryManagerPerson?.id).toBeTruthy();
    await prisma.branchMember.deleteMany({ where: { personId: secondaryManagerPerson!.id } });
    await prisma.branchMember.create({
      data: { id: randomUUID(), personId: secondaryManagerPerson!.id, branchId: secondaryBranch.id, active: true },
    });
    const secondaryContextsRes = await api.get(`${BASE}/api/iam/me/contexts`, {
      headers: auth(secondaryManagerBaseToken),
    });
    expect(secondaryContextsRes.status()).toBe(200);
    const secondaryContexts = (await secondaryContextsRes.json()).data?.contexts || [];
    const secondaryContext = secondaryContexts.find(
      (item: any) => item.scopeType === 'DIAGNOSTIC_CENTER' && item.organizationId === centerOrganization!.id,
    );
    expect(secondaryContext?.roleKey).toBe('diagnostic_manager');
    const secondarySwitch = await api.post(`${BASE}/api/iam/switch-context`, {
      headers: auth(secondaryManagerBaseToken),
      data: {
        scopeType: secondaryContext.scopeType,
        scopeId: secondaryContext.scopeId,
        branchId: secondaryBranch.id,
      },
    });
    expect(secondarySwitch.status(), await secondarySwitch.text()).toBe(200);
    const secondaryManagerToken = (await secondarySwitch.json()).data.accessToken as string;

    const managerMembership = await prisma.branchMember.findUnique({
      where: { personId_branchId: { personId: secondaryManagerPerson!.id, branchId: secondaryBranch.id } },
      select: { id: true, active: true },
    });
    expect(managerMembership).toMatchObject({ active: true });

    const managerBeforeRevocation = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/staff`,
      { headers: auth(secondaryManagerToken) },
    );
    expect(managerBeforeRevocation.status(), await managerBeforeRevocation.text()).toBe(200);

    const deactivatedManagerMembership = await prisma.branchMember.updateMany({
      where: { id: managerMembership!.id, active: true },
      data: { active: false },
    });
    expect(deactivatedManagerMembership.count).toBe(1);

    try {
      // Reuse the issued branch token after removing the current assignment.
      const staleManagerSession = await api.get(
        `${BASE}/api/diagnostics/centers/${centerId}/worklist/staff`,
        { headers: auth(secondaryManagerToken) },
      );
      expect(staleManagerSession.status(), await staleManagerSession.text()).toBe(403);
    } finally {
      await prisma.branchMember.updateMany({
        where: { id: managerMembership!.id },
        data: { active: true },
      });
    }

    const restoredManagerSession = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/staff`,
      { headers: auth(secondaryManagerToken) },
    );
    expect(restoredManagerSession.status(), await restoredManagerSession.text()).toBe(200);

    const operatorOperationalDetail = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}`,
      { headers: auth(operatorScopedToken) },
    );
    expect(operatorOperationalDetail.status(), await operatorOperationalDetail.text()).toBe(200);
    const operatorDetailBody = await operatorOperationalDetail.json();
    const operatorReferral = operatorDetailBody.data.referral;
    expect(operatorReferral.patientName).toBe('Partner Lifecycle');
    expect(operatorReferral.allergies).toBeUndefined();
    expect(operatorReferral.specialNotes).toBeUndefined();
    expect(operatorReferral.pregnancy).toBeUndefined();
    expect(operatorReferral.preliminaryDx).toBeUndefined();
    expect(operatorReferral.result).toBeUndefined();
    expect(operatorDetailBody.data.capabilities).toMatchObject({
      canReadClinical: false,
      canReadFiles: true,
    });

    const secondaryBranchCannotReadReferral = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}`,
      { headers: auth(secondaryManagerToken) },
    );
    expect(secondaryBranchCannotReadReferral.status()).toBe(404);
    const secondaryBranchCannotReadDirectReferral = await api.get(
      `${BASE}/api/diagnostics/referrals/${referral.id}`,
      { headers: auth(secondaryManagerToken) },
    );
    expect(secondaryBranchCannotReadDirectReferral.status()).toBe(404);

    const secondaryBranchCannotAdvanceReferral = await api.post(
      `${BASE}/api/diagnostics/referrals/${referral.id}/status`,
      { headers: auth(secondaryManagerToken), data: { status: 'CANCELLED', reason: 'Wrong branch access' } },
    );
    expect(secondaryBranchCannotAdvanceReferral.status()).toBe(404);

    const secondaryBranchCannotMarkPaid = await api.post(
      `${BASE}/api/diagnostics/referrals/${referral.id}/mark-paid`,
      { headers: auth(secondaryManagerToken), data: { cost: 1000 } },
    );
    expect(secondaryBranchCannotMarkPaid.status()).toBe(404);

    const secondaryBranchWorklist = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist`,
      { headers: auth(secondaryManagerToken) },
    );
    expect(secondaryBranchWorklist.status()).toBe(200);
    expect((await secondaryBranchWorklist.json()).data.items).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: referral.id })]),
    );
    const secondaryBranchReferralCatalog = await api.get(
      `${BASE}/api/diagnostics/referrals?centerId=${centerId}`,
      { headers: auth(secondaryManagerToken) },
    );
    expect(secondaryBranchReferralCatalog.status()).toBe(200);
    expect((await secondaryBranchReferralCatalog.json()).data.items).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: referral.id })]),
    );

    const centerOwnerDashboard = await api.get(
      `${BASE}/api/diagnostics/dashboard?centerId=${centerId}`,
      { headers: auth(centerOwnerToken) },
    );
    expect(centerOwnerDashboard.status()).toBe(200);
    const ownerStats = (await centerOwnerDashboard.json()).data;
    const secondaryBranchDashboard = await api.get(
      `${BASE}/api/diagnostics/dashboard?centerId=${centerId}`,
      { headers: auth(secondaryManagerToken) },
    );
    expect(secondaryBranchDashboard.status()).toBe(200);
    const secondaryStats = (await secondaryBranchDashboard.json()).data;
    expect(secondaryStats.recent).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: referral.id })]),
    );
    expect(ownerStats.total).toBeGreaterThan(secondaryStats.total);

    const secondaryBranchCannotReassignReferral = await api.patch(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}/assignees`,
      { headers: auth(secondaryManagerToken), data: { operatorUserId: secondaryManagerUser.id } },
    );
    expect(secondaryBranchCannotReassignReferral.status()).toBe(404);

    const secondaryManagerCannotCreateCenterModality = await api.post(
      `${BASE}/api/diagnostics/centers/${centerId}/modalities`,
      { headers: auth(secondaryManagerToken), data: { name: 'Restricted branch equipment', kind: 'CT' } },
    );
    expect(secondaryManagerCannotCreateCenterModality.status()).toBe(403);

    const secondaryBranchCannotReassignModality = await api.patch(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}/modality`,
      { headers: auth(secondaryManagerToken), data: { modalityId: modality.id } },
    );
    expect(secondaryBranchCannotReassignModality.status()).toBe(404);

    const secondaryBranchCannotCollectPayment = await api.post(
      `${BASE}/api/diagnostics/centers/${centerId}/cashier/collect`,
      { headers: auth(secondaryManagerToken), data: { referralId: referral.id, cost: 1000 } },
    );
    expect(secondaryBranchCannotCollectPayment.status()).toBe(404);

    const secondaryBranchCannotCommentOnReferral = await api.post(
      `${BASE}/api/diagnostics/referrals/${referral.id}/comments`,
      { headers: auth(secondaryManagerToken), data: { text: 'Cross-branch comment must be rejected.' } },
    );
    expect(secondaryBranchCannotCommentOnReferral.status()).toBe(404);

    const radiologistClinicalDetail = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}`,
      { headers: auth(centerRadiologistToken) },
    );
    expect(radiologistClinicalDetail.status()).toBe(200);
    expect((await radiologistClinicalDetail.json()).data.capabilities).toMatchObject({
      canReadClinical: true,
      canReadFiles: true,
    });

    const operatorCanReadFileScope = await api.get(
      `${BASE}/api/diagnostics/referrals/${referral.id}/files/${randomUUID()}/download-url`,
      { headers: auth(operatorScopedToken) },
    );
    // Authorization succeeds through the scoped files.read role; only then
    // does the API report that this particular test file ID does not exist.
    expect(operatorCanReadFileScope.status()).toBe(404);

    const radiologistCanReadFileScope = await api.get(
      `${BASE}/api/diagnostics/referrals/${referral.id}/files/${randomUUID()}/download-url`,
      { headers: auth(centerRadiologistToken) },
    );
    expect(radiologistCanReadFileScope.status()).toBe(404);

    const foreignClinicCannotRequestDiagnosticFile = await api.get(
      `${BASE}/api/diagnostics/referrals/${referral.id}/files/${randomUUID()}/download-url`,
      { headers: auth(crossClinicDoctorToken) },
    );
    expect(foreignClinicCannotRequestDiagnosticFile.status()).toBe(403);

    const unassignedRadiologist = await createTestUser({
      email: `diagnostic-unassigned-radiologist-${randomUUID()}@test.dentvision`,
      firstName: 'E2E',
      lastName: 'Unassigned Radiologist',
      role: 'STUDENT' as any,
    });
    const unassignedRadiologistInvite = await api.post(`${BASE}/api/iam/invitations`, {
      headers: auth(centerOwnerToken),
      data: { organizationId: centerOrganization!.id, role: 'radiologist', email: unassignedRadiologist.email },
    });
    expect(unassignedRadiologistInvite.status(), await unassignedRadiologistInvite.text()).toBe(201);
    const unassignedRadiologistCode = (await unassignedRadiologistInvite.json()).data.code;
    const unassignedBaseToken = await login(api, unassignedRadiologist.email);
    const unassignedJoin = await api.post(`${BASE}/api/iam/join-by-invite`, {
      headers: auth(unassignedBaseToken), data: { code: unassignedRadiologistCode },
    });
    expect(unassignedJoin.status(), await unassignedJoin.text()).toBe(201);
    const unassignedContextsRes = await api.get(`${BASE}/api/iam/me/contexts`, { headers: auth(unassignedBaseToken) });
    expect(unassignedContextsRes.status()).toBe(200);
    const unassignedContexts = (await unassignedContextsRes.json()).data?.contexts || [];
    const unassignedContext = unassignedContexts.find((item: any) => item.scopeType === 'DIAGNOSTIC_CENTER' && item.organizationId === centerOrganization!.id);
    expect(unassignedContext?.roleKey).toBe('radiologist');
    const unassignedSwitch = await api.post(`${BASE}/api/iam/switch-context`, {
      headers: auth(unassignedBaseToken),
      data: { scopeType: unassignedContext.scopeType, scopeId: unassignedContext.scopeId, branchId: unassignedContext.branchId },
    });
    expect(unassignedSwitch.status(), await unassignedSwitch.text()).toBe(200);
    const unassignedRadiologistToken = (await unassignedSwitch.json()).data.accessToken;

    const foreignAssignee = await api.patch(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}/assignees`,
      { headers: auth(centerOwnerToken), data: { operatorUserId: doctorId } },
    );
    expect(foreignAssignee.status()).toBe(400);

    const clinicCannotReadCenterDetail = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}`,
      { headers: auth(ownerToken) },
    );
    expect(clinicCannotReadCenterDetail.status()).toBe(403);

    const clinicCannotReadEquipment = await api.get(
      `${BASE}/api/diagnostics/centers/${centerId}/modalities`,
      { headers: auth(ownerToken) },
    );
    expect(clinicCannotReadEquipment.status()).toBe(403);
    const clinicCannotCreateEquipment = await api.post(
      `${BASE}/api/diagnostics/centers/${centerId}/modalities`,
      { headers: auth(ownerToken), data: { name: 'Foreign device', kind: 'CBCT' } },
    );
    expect(clinicCannotCreateEquipment.status()).toBe(403);
    const radiologistCannotAssignEquipment = await api.patch(
      `${BASE}/api/diagnostics/centers/${centerId}/worklist/${referral.id}/modality`,
      { headers: auth(centerRadiologistToken), data: { modalityId: null } },
    );
    expect(radiologistCannotAssignEquipment.status()).toBe(403);

    const existingPartnerStudy = await prisma.diagnosticStudy.findFirst({
      where: { centerId, name: 'Конусно-лучевая КТ (КЛКТ)', active: true },
      select: { id: true },
    });
    if (!existingPartnerStudy) {
      await prisma.diagnosticStudy.create({
        data: {
          id: randomUUID(),
          centerId,
          name: 'Конусно-лучевая КТ (КЛКТ)',
          category: 'CBCT',
          price: 10000,
          durationMin: 30,
        },
      });
    }

    const assignedRadiologistCannotSignBeforeAcquisition = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/results/sign`, {
      headers: auth(centerRadiologistToken),
      data: { reportText: 'Signing before acquisition must be blocked', conclusion: 'Invalid stage' },
    });
    expect(assignedRadiologistCannotSignBeforeAcquisition.status()).toBe(409);
    expect((await assignedRadiologistCannotSignBeforeAcquisition.json()).code).toBe('DIAGNOSTIC_RESULT_STAGE_INVALID');

    const clinicCannotControlCenterWorkflow = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(ownerToken),
      data: { status: 'ACCEPTED' },
    });
    expect(clinicCannotControlCenterWorkflow.status()).toBe(409);
    expect((await clinicCannotControlCenterWorkflow.json()).code).toBe('DIAGNOSTIC_CENTER_OWNS_WORKFLOW');

    const radiologistCannotAccept = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(centerRadiologistToken),
      data: { status: 'ACCEPTED', cost: 10000 },
    });
    expect(radiologistCannotAccept.status()).toBe(403);
    expect((await radiologistCannotAccept.json()).code).toBe('DIAGNOSTIC_ACCEPT_FORBIDDEN');

    const centerCannotSkipToAcquisition = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(centerOwnerToken),
      data: { status: 'IN_PROGRESS' },
    });
    expect(centerCannotSkipToAcquisition.status()).toBe(409);
    expect((await centerCannotSkipToAcquisition.json()).code).toBe('DIAGNOSTIC_STATUS_TRANSITION_INVALID');

    const accepted = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(centerOwnerToken),
      data: { status: 'ACCEPTED', cost: 1 },
    });
    expect(accepted.status()).toBe(200);
    // Client-submitted cost is ignored for a center acceptance; the canonical
    // center catalogue remains the only source of the accepted price snapshot.
    expect((await accepted.json()).data).toMatchObject({ status: 'ACCEPTED', cost: '10000' });

    const missingSchedule = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(centerOwnerToken),
      data: { status: 'SCHEDULED' },
    });
    expect(missingSchedule.status()).toBe(400);
    expect((await missingSchedule.json()).code).toBe('DIAGNOSTIC_SCHEDULE_REQUIRED');

    const scheduledDate = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const scheduled = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(centerOwnerToken),
      data: { status: 'SCHEDULED', scheduledDate, scheduledTime: '10:30' },
    });
    expect(scheduled.status()).toBe(200);
    expect((await scheduled.json()).data).toMatchObject({ status: 'SCHEDULED', scheduledTime: '10:30' });

    const arrived = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(centerOwnerToken),
      data: { status: 'PATIENT_ARRIVED' },
    });
    expect(arrived.status()).toBe(200);
    expect((await arrived.json()).data.status).toBe('PATIENT_ARRIVED');

    const acquisition = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(centerOwnerToken),
      data: { status: 'IN_PROGRESS' },
    });
    expect(acquisition.status()).toBe(200);
    expect((await acquisition.json()).data.status).toBe('IN_PROGRESS');

    const operatorCannotSign = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/results/sign`, {
      headers: auth(operatorScopedToken),
      data: { reportText: 'Operator must not sign this report', conclusion: 'Unauthorized' },
    });
    expect(operatorCannotSign.status()).toBe(403);

    const unassignedRadiologistCannotSign = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/results/sign`, {
      headers: auth(unassignedRadiologistToken),
      data: { reportText: 'Unassigned radiologist must not sign', conclusion: 'Unauthorized' },
    });
    // Branch-scoped access deliberately hides referrals outside this radiologist's assigned queue.
    expect(unassignedRadiologistCannotSign.status()).toBe(404);

    const unsignedCompletion = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(centerOwnerToken),
      data: { status: 'COMPLETED' },
    });
    expect(unsignedCompletion.status()).toBe(409);
    expect((await unsignedCompletion.json()).code).toBe('DIAGNOSTIC_RESULT_SIGN_REQUIRED');

    const visitCountBefore = await prisma.visit.count({ where: { patientId } });
    const result = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/results/sign`, {
      headers: auth(centerRadiologistToken),
      data: { reportText: 'E2E diagnostic report', conclusion: 'No acute findings' },
    });
    const resultBody = await result.json();
    expect(result.status(), JSON.stringify(resultBody)).toBe(200);
    const signed = resultBody.data;
    expect(signed.patientRecordUpdated).toBe(false);
    expect(await prisma.visit.count({ where: { patientId } })).toBe(visitCountBefore);

    const repeatedInitialSign = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/results/sign`, {
      headers: auth(centerRadiologistToken),
      data: { reportText: 'This must not overwrite a signed version', conclusion: 'Overwrite attempt' },
    });
    expect(repeatedInitialSign.status()).toBe(409);
    expect((await repeatedInitialSign.json()).code).toBe('DIAGNOSTIC_RESULT_ALREADY_SIGNED');

    const delivered = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(centerOwnerToken),
      data: { status: 'DELIVERED' },
    });
    expect(delivered.status()).toBe(200);
    expect((await delivered.json()).data.status).toBe('DELIVERED');

    const unassignedRadiologistCannotAmend = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/results/amend`, {
      headers: auth(unassignedRadiologistToken),
      data: {
        reportText: 'Unauthorized user attempts to amend the diagnostic report.',
        conclusion: 'Unauthorized correction attempt',
        changeReason: 'This user is not the assigned radiologist.',
      },
    });
    // The same non-disclosure rule applies to the amendment endpoint.
    expect(unassignedRadiologistCannotAmend.status()).toBe(404);

    const amendedResult = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/results/amend`, {
      headers: auth(centerRadiologistToken),
      data: {
        reportText: 'E2E amended diagnostic report with the clarified anatomical finding.',
        conclusion: 'No acute findings; anatomical clarification appended.',
        changeReason: 'The initial report required clarification of the anatomical region and side after image re-review.',
      },
    });
    expect(amendedResult.status(), await amendedResult.text()).toBe(200);
    expect((await amendedResult.json()).data).toMatchObject({
      version: 2,
      requiresRedelivery: true,
      referralStatus: 'COMPLETED',
    });
    const versionRows = await prisma.diagnosticResultVersion.findMany({
      where: { diagnosticResultId: signed.result.id },
      orderBy: { version: 'asc' },
    });
    expect(versionRows).toHaveLength(2);
    expect(versionRows[0]).toMatchObject({ version: 1, reportText: 'E2E diagnostic report' });
    expect(versionRows[1]).toMatchObject({
      version: 2,
      reportText: 'E2E amended diagnostic report with the clarified anatomical finding.',
      changeReason: 'The initial report required clarification of the anatomical region and side after image re-review.',
    });

    const redelivered = await api.post(`${BASE}/api/diagnostics/referrals/${referral.id}/status`, {
      headers: auth(centerOwnerToken),
      data: { status: 'DELIVERED' },
    });
    expect(redelivered.status()).toBe(200);
    expect((await redelivered.json()).data.status).toBe('DELIVERED');

    const clinicRead = await api.get(`${BASE}/api/diagnostics/referrals/${referral.id}`, {
      headers: auth(ownerToken),
    });
    expect(clinicRead.status()).toBe(200);
    const clinicReferral = (await clinicRead.json()).data;
    expect(clinicReferral.id).toBe(referral.id);
    expect(clinicReferral.result || clinicReferral.results || clinicReferral.reportText).toBeTruthy();
    expect(clinicReferral.result.reportText).toBe('E2E amended diagnostic report with the clarified anatomical finding.');
    expect(clinicReferral.result.versions).toHaveLength(2);
    expect(clinicReferral.result.versions.map((version: any) => version.version)).toEqual([1, 2]);
    expect(clinicReferral.result.versions[0].signer).toMatchObject({
      id: centerRadiologistId,
      firstName: 'E2E',
      lastName: 'Radiologist',
    });
    expect(clinicReferral.result.versions[1].signer.id).toBe(centerRadiologistId);

    const invalidFractionalCollection = await api.post(
      `${BASE}/api/diagnostics/centers/${centerId}/cashier/collect`,
      { headers: auth(centerOwnerToken), data: { referralId: referral.id, cost: 1250.001 } },
    );
    expect(invalidFractionalCollection.status(), await invalidFractionalCollection.text()).toBe(400);
    expect((await prisma.referral.findUnique({
      where: { id: referral.id },
      select: { paid: true },
    }))?.paid).toBe(false);
    expect(await prisma.auditLog.count({
      where: { action: 'diagnostics.center.cashier.collect', entityId: referral.id },
    })).toBe(0);

    const cashierCollection = await api.post(
      `${BASE}/api/diagnostics/centers/${centerId}/cashier/collect`,
      { headers: auth(centerOwnerToken), data: { referralId: referral.id, cost: 1250 } },
    );
    const cashierBody = await cashierCollection.json();
    expect(cashierCollection.status(), JSON.stringify(cashierBody)).toBe(200);
    expect(cashierBody.data.id).toBe(referral.id);
    expect(cashierBody.data.patientId).toBeUndefined();
    expect(cashierBody.data.patientName).toBeUndefined();
    expect(cashierBody.data.patientIin).toBeUndefined();
    expect(cashierBody.data.result).toBeUndefined();

    const persistedPayment = await prisma.referral.findUnique({
      where: { id: referral.id },
      select: { paid: true, cost: true },
    });
    expect(persistedPayment?.paid).toBe(true);
    expect(Number(persistedPayment?.cost)).toBe(1250);

    const paymentAuditCount = await prisma.auditLog.count({
      where: {
        action: 'diagnostics.center.cashier.collect',
        entity: 'referral',
        entityId: referral.id,
      },
    });
    expect(paymentAuditCount).toBe(1);

    const duplicateCollection = await api.post(
      `${BASE}/api/diagnostics/centers/${centerId}/cashier/collect`,
      { headers: auth(centerOwnerToken), data: { referralId: referral.id, cost: 1250 } },
    );
    expect(duplicateCollection.status(), await duplicateCollection.text()).toBe(409);
    expect(await prisma.auditLog.count({
      where: { action: 'diagnostics.center.cashier.collect', entityId: referral.id },
    })).toBe(1);
  });

  test('RB-035: independent diagnostic-center booking payment is idempotent and reconciles in the cash register', async () => {
    const claims = JSON.parse(Buffer.from(centerOwnerToken.split('.')[1], 'base64url').toString('utf8')) as {
      branchId?: string;
      organizationId?: string;
    };
    expect(claims.organizationId).toBeTruthy();
    expect(claims.branchId).toBeTruthy();

    const booking = await prisma.diagnosticBooking.create({
      data: {
        centerId: fixtureCenterId,
        branchId: claims.branchId!,
        patientName: 'RB-035 direct cashier E2E',
        patientPhone: '+77010000000',
        date: new Date(),
        time: '15:30',
        status: 'confirmed',
        source: 'WALK_IN',
        priceMinorSnapshot: 125055n,
        createdByUserId: null,
      },
      select: { id: true, priceMinorSnapshot: true },
    });

    try {
      const queue = await api.get(
        `${BASE}/api/diagnostics/centers/${fixtureCenterId}/cashier/bookings`,
        { headers: auth(centerOwnerToken) },
      );
      const queueBody = await queue.json();
      expect(queue.status(), JSON.stringify(queueBody)).toBe(200);
      expect(queueBody.data).toEqual(expect.arrayContaining([
        expect.objectContaining({
          id: booking.id,
          source: 'WALK_IN',
          priceMinorSnapshot: '125055',
        }),
      ]));

      const concurrentCollections = await Promise.all([
        api.post(
          `${BASE}/api/diagnostics/centers/${fixtureCenterId}/cashier/bookings/collect`,
          { headers: auth(centerOwnerToken), data: { bookingId: booking.id, paymentMethod: 'cash' } },
        ),
        api.post(
          `${BASE}/api/diagnostics/centers/${fixtureCenterId}/cashier/bookings/collect`,
          { headers: auth(centerOwnerToken), data: { bookingId: booking.id, paymentMethod: 'cash' } },
        ),
      ]);
      const concurrentBodies = await Promise.all(concurrentCollections.map((response) => response.json()));
      expect(
        concurrentCollections.map((response) => response.status()).sort((a, b) => a - b),
        JSON.stringify(concurrentBodies),
      ).toEqual([200, 409]);
      const successfulCollectionIndex = concurrentCollections.findIndex((response) => response.status() === 200);
      expect(successfulCollectionIndex).toBeGreaterThanOrEqual(0);
      const collectedBody = concurrentBodies[successfulCollectionIndex];
      expect(collectedBody.data).toMatchObject({
        amountMinor: '125055',
        paymentMethod: 'cash',
      });
      expect(collectedBody.data.id).toBeTruthy();

      const paymentRows = await prisma.payment.findMany({
        where: {
          domain: 'diagnostics',
          sellerType: 'DIAGNOSTIC_CENTER',
          sellerId: fixtureCenterId,
          refType: 'diagnostic_booking',
          refId: booking.id,
          status: 'paid',
        },
        select: { id: true, amount: true, currency: true, provider: true, meta: true },
      });
      expect(paymentRows).toHaveLength(1);
      expect(paymentRows[0]).toMatchObject({
        amount: 125055n,
        currency: 'KZT',
        provider: 'cash',
      });
      expect((paymentRows[0].meta as Record<string, unknown>)?.branchId).toBe(claims.branchId);

      const collectedAt = new Date(collectedBody.data.createdAt).getTime();
      expect(Number.isFinite(collectedAt)).toBe(true);
      const from = new Date(collectedAt - 1).toISOString();
      const to = new Date(collectedAt + 1).toISOString();
      const register = await api.get(
        `${BASE}/api/diagnostics/centers/${fixtureCenterId}/cashier/register?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { headers: auth(centerOwnerToken) },
      );
      const registerBody = await register.json();
      expect(register.status(), JSON.stringify(registerBody)).toBe(200);
      expect(registerBody.data.records).toEqual(expect.arrayContaining([
        expect.objectContaining({
          referralId: booking.id,
          source: 'booking',
          method: 'cash',
          amountMinor: '125055',
        }),
      ]));
      expect(registerBody.data.reconciliation).toMatchObject({
        expectedPaidMinor: '125055',
        recordedPaidMinor: '125055',
        differenceMinor: '0',
        directBookingCount: 1,
        directBookingPaymentCount: 1,
        directBookingMismatchCount: 0,
        complete: true,
      });
    } finally {
      await prisma.auditLog.deleteMany({
        where: { entity: 'diagnostic_booking', entityId: booking.id },
      });
      await prisma.payment.deleteMany({
        where: { domain: 'diagnostics', sellerType: 'DIAGNOSTIC_CENTER', sellerId: fixtureCenterId, refType: 'diagnostic_booking', refId: booking.id },
      });
      await prisma.diagnosticBooking.deleteMany({ where: { id: booking.id } });
    }
  });

  test('RB-037: clinic diagnostic confirmation and signing are doctor-only', async () => {
    const clinic = await prisma.clinic.findFirst({ where: { name: 'E2E Clinic A' }, select: { id: true } });
    expect(clinic?.id).toBeTruthy();
    const clinicId = clinic!.id;
    const branchRows = await prisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM branches WHERE clinic_id = ${clinicId} AND "isDefault" = true LIMIT 1`;
    const branchId = branchRows[0]?.id;
    expect(branchId).toBeTruthy();

    const operationalRoles = [
      { role: 'ADMIN', roleKey: 'admin' },
      { role: 'MANAGER', roleKey: 'manager' },
      { role: 'ASSISTANT', roleKey: 'assistant' },
      { role: 'CASHIER', roleKey: 'cashier' },
    ] as const;
    const operationalTokens: string[] = [];
    const organization = await prisma.organization.findFirst({
      where: { originalType: 'Clinic', originalId: clinicId },
      select: { id: true },
    });

    for (const entry of operationalRoles) {
      const email = `rb037-${entry.role.toLowerCase()}-${randomUUID()}@test.dentvision`;
      const user = await createTestUser({ email, firstName: 'RB037', lastName: entry.role, role: entry.role as any });
      rb037UserIds.push(user.id);
      await prisma.clinicMember.create({
        data: { userId: user.id, clinicId, role: entry.role as any },
      });
      await prisma.$executeRaw`UPDATE "clinic_members" SET branch_id = ${branchId} WHERE "userId" = ${user.id} AND "clinicId" = ${clinicId}`;

      if (organization) {
        const person = await prisma.person.create({
          data: {
            id: randomUUID(),
            fullName: `RB037 ${entry.role}`,
            personType: 'CLINIC_STAFF',
            organizationId: organization.id,
            userId: user.id,
          },
        });
        const role = await prisma.role.findUnique({ where: { key: entry.roleKey }, select: { id: true } });
        expect(role?.id, `missing seeded clinic role ${entry.roleKey}`).toBeTruthy();
        await prisma.personRole.create({
          data: {
            id: randomUUID(),
            personId: person.id,
            roleId: role!.id,
            scopeType: 'organization',
            scopeId: organization.id,
            scopeKey: `organization:${organization.id}`,
          },
        });
      }
      operationalTokens.push(await login(api, email));
    }

    const createReferral = async (suffix: string, assignedDoctorId = doctorId) => {
      const referral = await prisma.referral.create({
        data: {
          clinicId,
          branchId,
          patientId,
          doctorId: assignedDoctorId,
          patientName: `RB037 ${suffix}`,
          category: 'CBCT',
          studyType: 'CBCT',
          status: 'DRAFT',
        },
      });
      rb037ReferralIds.push(referral.id);
      return referral;
    };

    // AI confirmation: operational users and SUPERADMIN cannot acknowledge
    // an AI draft or move the referral into COMPLETED.
    const aiReferral = await createReferral('AI confirmation');
    await prisma.diagnosticResult.create({
      data: { referralId: aiReferral.id, reportText: 'RB037 AI draft', aiGenerated: true },
    });
    const cashierToken = operationalTokens[operationalRoles.findIndex((entry) => entry.role === 'CASHIER')];
    expect(cashierToken).toBeTruthy();
    const cashierCannotReadReferral = await api.get(`${BASE}/api/diagnostics/referrals/${aiReferral.id}`, {
      headers: auth(cashierToken),
    });
    expect(cashierCannotReadReferral.status()).toBe(403);
    const cashierCannotRequestAttachment = await api.get(
      `${BASE}/api/diagnostics/referrals/${aiReferral.id}/files/${randomUUID()}/download-url`,
      { headers: auth(cashierToken) },
    );
    expect(cashierCannotRequestAttachment.status()).toBe(403);
    for (const token of [ownerToken, ...operationalTokens, superadminToken, crossClinicDoctorToken]) {
      const denied = await api.post(`${BASE}/api/diagnostics/referrals/${aiReferral.id}/confirm-ai-result`, {
        headers: auth(token),
      });
      expect(denied.status(), `non-doctor token must be denied AI confirmation`).toBe(403);
    }
    const unsignedAi = await prisma.diagnosticResult.findUnique({ where: { referralId: aiReferral.id } });
    const unchangedAiReferral = await prisma.referral.findUnique({ where: { id: aiReferral.id } });
    expect(unsignedAi?.signedAt).toBeNull();
    expect(unchangedAiReferral?.status).toBe('DRAFT');

    const confirmed = await api.post(`${BASE}/api/diagnostics/referrals/${aiReferral.id}/confirm-ai-result`, {
      headers: auth(doctorToken),
    });
    expect(confirmed.status(), JSON.stringify(await confirmed.json())).toBe(200);
    const confirmedResult = await prisma.diagnosticResult.findUnique({ where: { referralId: aiReferral.id } });
    expect(confirmedResult?.signedBy).toBe(doctorId);
    expect(confirmedResult?.signedAt).toBeTruthy();

    // Clinical chart signing: denied actors must not create a DiagnosticResult,
    // complete the referral, or insert a Visit. The assigned clinic doctor can.
    const signReferral = await createReferral('result signing');
    const visitsBefore = await prisma.visit.count({ where: { patientId } });
    for (const token of [ownerToken, ...operationalTokens, superadminToken, crossClinicDoctorToken]) {
      const denied = await api.post(`${BASE}/api/diagnostics/referrals/${signReferral.id}/results/sign`, {
        headers: auth(token),
        data: { reportText: 'Unauthorized RB037 report', conclusion: 'Must not be stored' },
      });
      expect(denied.status(), `non-doctor token must be denied result signing`).toBe(403);
    }
    expect(await prisma.diagnosticResult.findUnique({ where: { referralId: signReferral.id } })).toBeNull();
    expect((await prisma.referral.findUnique({ where: { id: signReferral.id } }))?.status).toBe('DRAFT');
    expect(await prisma.visit.count({ where: { patientId } })).toBe(visitsBefore);

    const signedConclusion = `RB037 doctor verified ${randomUUID()}`;
    const signed = await api.post(`${BASE}/api/diagnostics/referrals/${signReferral.id}/results/sign`, {
      headers: auth(doctorToken),
      data: { reportText: 'Authorized RB037 report', conclusion: signedConclusion },
    });
    const signedBody = await signed.json();
    expect(signed.status(), JSON.stringify(signedBody)).toBe(200);
    expect(signedBody.data.patientRecordUpdated).toBe(true);
    const storedResult = await prisma.diagnosticResult.findUnique({ where: { referralId: signReferral.id } });
    expect(storedResult?.signedBy).toBe(doctorId);
    expect(storedResult?.signedAt).toBeTruthy();
    expect(await prisma.visit.count({ where: { patientId } })).toBe(visitsBefore + 1);
    const createdVisit = await prisma.visit.findFirst({
      where: { patientId, doctorId, notes: { contains: signReferral.id.slice(0, 8) } },
      select: { id: true },
    });
    expect(createdVisit?.id).toBeTruthy();
    if (createdVisit?.id) rb037VisitIds.push(createdVisit.id);

    // Master Spec 5.0 allows OWNER + DOCTOR in the same clinic context.
    // A management-primary user must retain clinical actions only when a
    // separate scoped DOCTOR PersonRole and branch assignment exist.
    expect(organization?.id).toBeTruthy();
    const ownerUser = await prisma.user.findUnique({
      where: { email: 'owner-a@test.com' },
      select: { id: true },
    });
    expect(ownerUser?.id).toBeTruthy();
    let ownerPerson = await prisma.person.findFirst({
      where: { userId: ownerUser!.id, organizationId: organization!.id },
      select: { id: true },
    });
    if (!ownerPerson) {
      ownerPerson = await prisma.person.create({
        data: {
          id: randomUUID(),
          fullName: 'RB037 Owner Doctor',
          personType: 'DOCTOR',
          organizationId: organization!.id,
          userId: ownerUser!.id,
        },
        select: { id: true },
      });
      rb037PersonIds.push(ownerPerson.id);
    }
    const doctorRole = await prisma.role.findUnique({ where: { key: 'doctor' }, select: { id: true } });
    expect(doctorRole?.id).toBeTruthy();
    const ownerDoctorRole = await prisma.personRole.findFirst({
      where: {
        personId: ownerPerson!.id,
        roleId: doctorRole!.id,
        scopeType: 'organization',
        scopeId: organization!.id,
      },
      select: { id: true },
    });
    if (!ownerDoctorRole) {
      const createdRole = await prisma.personRole.create({
        data: {
          id: randomUUID(),
          personId: ownerPerson!.id,
          roleId: doctorRole!.id,
          scopeType: 'organization',
          scopeId: organization!.id,
          scopeKey: `organization:${organization!.id}`,
        },
        select: { id: true },
      });
      rb037PersonRoleIds.push(createdRole.id);
    }

    const ownerDoctorAiReferral = await createReferral('owner plus doctor AI confirmation', ownerUser!.id);
    await prisma.diagnosticResult.create({
      data: { referralId: ownerDoctorAiReferral.id, reportText: 'RB037 owner-doctor AI draft', aiGenerated: true },
    });
    const ownerDoctorConfirmation = await api.post(`${BASE}/api/diagnostics/referrals/${ownerDoctorAiReferral.id}/confirm-ai-result`, {
      headers: auth(ownerToken),
    });
    expect(ownerDoctorConfirmation.status(), JSON.stringify(await ownerDoctorConfirmation.json())).toBe(200);
    const ownerDoctorAiResult = await prisma.diagnosticResult.findUnique({ where: { referralId: ownerDoctorAiReferral.id } });
    expect(ownerDoctorAiResult?.signedBy).toBe(ownerUser!.id);

    const ownerDoctorSignReferral = await createReferral('owner plus doctor clinical signing', ownerUser!.id);
    const ownerVisitsBefore = await prisma.visit.count({ where: { patientId } });
    const ownerDoctorSign = await api.post(`${BASE}/api/diagnostics/referrals/${ownerDoctorSignReferral.id}/results/sign`, {
      headers: auth(ownerToken),
      data: { reportText: 'Authorized owner-doctor report', conclusion: 'Owner with scoped doctor role' },
    });
    const ownerDoctorSignBody = await ownerDoctorSign.json();
    expect(ownerDoctorSign.status(), JSON.stringify(ownerDoctorSignBody)).toBe(200);
    expect(ownerDoctorSignBody.data.patientRecordUpdated).toBe(true);
    const ownerDoctorResult = await prisma.diagnosticResult.findUnique({ where: { referralId: ownerDoctorSignReferral.id } });
    expect(ownerDoctorResult?.signedBy).toBe(ownerUser!.id);
    expect(await prisma.visit.count({ where: { patientId } })).toBe(ownerVisitsBefore + 1);
    const ownerDoctorVisit = await prisma.visit.findFirst({
      where: { patientId, doctorId: ownerUser!.id, notes: { contains: ownerDoctorSignReferral.id.slice(0, 8) } },
      select: { id: true },
    });
    expect(ownerDoctorVisit?.id).toBeTruthy();
    if (ownerDoctorVisit?.id) rb037VisitIds.push(ownerDoctorVisit.id);
  });

  test('PARTNER-002: medical laboratory chain → results → independent QC → rework → validator release → doctor interpretation', async () => {
    expect(fixtureLabId).toBeTruthy();
    expect(labOwnerToken).toBeTruthy();
    expect(medicalLabTechnicianToken).toBeTruthy();
    expect(medicalLabQualityToken).toBeTruthy();
    expect(medicalLabValidatorToken).toBeTruthy();
    expect(medicalLabDoctorToken).toBeTruthy();

    const clinic = await prisma.clinic.findFirst({ where: { name: 'E2E Clinic A' }, select: { id: true } });
    const clinicId = clinic?.id;
    expect(clinicId).toBeTruthy();

    const clinicPatient = await prisma.patient.findFirst({
      where: { id: patientId, clinicId: clinicId! },
      select: { id: true },
    });
    expect(clinicPatient?.id, 'the test patient must belong to E2E Clinic A').toBe(patientId);
    const activeMedicalLab = await prisma.laboratory.findUnique({
      where: { id: fixtureLabId },
      select: { id: true, active: true },
    });
    expect(activeMedicalLab, 'self-service onboarding must return the canonical laboratory entity ID').toMatchObject({
      id: fixtureLabId,
      active: true,
    });
    const clinicPatientContext = await prisma.patient.findUnique({ where: { id: patientId }, select: { branchId: true } });
    const clinicOrganization = await prisma.organization.findFirst({
      where: { type: 'CLINIC', originalType: 'Clinic', originalId: clinicId, archivedAt: null },
      select: { id: true },
    });
    expect(clinicOrganization?.id).toBeTruthy();
    const clinicBranches = await prisma.branch.findMany({
      where: { organizationId: clinicOrganization!.id, clinicId, active: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    const clinicBranchId = clinicPatientContext?.branchId || clinicBranches[0]?.id;
    expect(clinicBranchId).toBeTruthy();
    if (clinicPatientContext?.branchId !== clinicBranchId) {
      await prisma.patient.update({ where: { id: patientId }, data: { branchId: clinicBranchId! } });
    }

    // Exercise the same scoped clinic context used by the UI. ASSISTANT has
    // lab.read but intentionally has no billing.read permission.
    const assistantClinicContext = await api.post(BASE + '/api/iam/switch-context', {
      headers: auth(clinicAssistantToken),
      data: { scopeType: 'CLINIC', scopeId: clinicId, branchId: clinicBranchId },
    });
    const assistantClinicContextBody = await assistantClinicContext.json();
    expect(assistantClinicContext.status(), JSON.stringify(assistantClinicContextBody)).toBe(200);
    const assistantScopedToken = assistantClinicContextBody.data.accessToken as string;
    expect(assistantScopedToken).toBeTruthy();

    const medicalLabBranch = await prisma.branch.findFirst({
      where: { organizationId: fixtureLabOrganizationId, active: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    expect(medicalLabBranch?.id).toBeTruthy();
    const medicalLabServiceName = 'Глюкоза E2E ' + Date.now();
    const medicalLabService = await prisma.laboratoryTest.create({
      data: {
        labId: fixtureLabId,
        name: medicalLabServiceName,
        category: 'BLOOD',
        description: 'Partner-network medical lab referral fixture',
        price: '1500.00',
        turnaroundHr: 24,
        active: true,
        directOrderingEnabled: false,
        prescriptionRequired: true,
      },
      select: { id: true },
    });
    medicalLabPublicTestIds.push(medicalLabService.id);
    const medicalLabNetwork = await createPartnerNetworkFixture({
      request: api,
      baseUrl: BASE,
      clinicAccessToken: ownerToken,
      partnerAccessToken: labOwnerToken,
      platformOpsToken: superadminToken,
      clinicOrganizationId: clinicOrganization!.id,
      clinicBranchId: clinicBranchId!,
      partnerOrganizationId: fixtureLabOrganizationId,
      partnerBranchId: medicalLabBranch!.id,
      partnerName: 'Medical laboratory',
      serviceId: medicalLabService.id,
      serviceVertical: 'MEDICAL_LAB_TEST',
      serviceCategory: 'BLOOD',
    });
    partnerNetworkFixtures.push(medicalLabNetwork);
    const medicalLabReferralResponse = await api.post(BASE + '/api/diagnostics/referrals', {
      headers: auth(ownerToken),
      data: {
        clinicId,
        branchId: clinicBranchId,
        patientId,
        doctorId,
        patientName: 'Partner Lifecycle Medical Lab',
        category: 'BLOOD',
        studyType: medicalLabServiceName,
        labId: fixtureLabId,
        partnerConnectionId: medicalLabNetwork.connectionId,
        partnerWorkLocationId: medicalLabNetwork.workLocationId,
        partnerServiceMappingId: medicalLabNetwork.serviceMappingId,
        commentForLab: 'E2E referral through an approved partner network.',
      },
    });
    const medicalLabReferralBody = await medicalLabReferralResponse.json();
    expect(medicalLabReferralResponse.status(), JSON.stringify(medicalLabReferralBody)).toBe(201);
    const medicalLabReferralId = medicalLabReferralBody.data.id as string;
    partnerReferralIds.push(medicalLabReferralId);
    const savedMedicalLabReferral = await prisma.referral.findUnique({
      where: { id: medicalLabReferralId },
      select: { labId: true, partnerConnectionId: true, partnerWorkLocationId: true, partnerServiceMappingId: true },
    });
    expect(savedMedicalLabReferral).toMatchObject({
      labId: fixtureLabId,
      partnerConnectionId: medicalLabNetwork.connectionId,
      partnerWorkLocationId: medicalLabNetwork.workLocationId,
      partnerServiceMappingId: medicalLabNetwork.serviceMappingId,
    });
    const medicalLabReferralQueue = await api.get(BASE + '/api/diagnostics/referrals', {
      headers: auth(labOwnerToken),
      params: { labId: fixtureLabId },
    });
    expect(medicalLabReferralQueue.status(), await medicalLabReferralQueue.text()).toBe(200);
    expect((await medicalLabReferralQueue.json()).data.items.some((item: any) => item.id === medicalLabReferralId)).toBe(true);

    const activeAgreement = await prisma.partnerAgreement.findUnique({
      where: { id: medicalLabNetwork.agreementId },
      select: { id: true, version: true, status: true },
    });
    expect(activeAgreement).toMatchObject({ id: medicalLabNetwork.agreementId, status: 'ACTIVE' });

    const orderResponse = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders', {
      headers: auth(ownerToken),
      data: {
        clinicId,
        patientId,
        clinicBranchId,
        labId: fixtureLabId,
        partnerConnectionId: medicalLabNetwork.connectionId,
        partnerWorkLocationId: medicalLabNetwork.workLocationId,
        partnerServiceMappingId: medicalLabNetwork.serviceMappingId,
        category: 'BLOOD',
        studyType: medicalLabServiceName,
        priority: 'routine',
        specimenType: 'blood',
      },
    });
    const orderPayload = await orderResponse.json();
    expect(orderResponse.status(), JSON.stringify(orderPayload)).toBe(201);
    const order = orderPayload.data;
    const orderId = order.id as string;
    medicalLabOrderIds.push(orderId);
    expect(order.status).toBe('ordered');
    expect(order.clinicBranchId).toBe(clinicBranchId);
    expect(order.partnerConnectionId).toBe(medicalLabNetwork.connectionId);
    expect(order.partnerWorkLocationId).toBe(medicalLabNetwork.workLocationId);
    expect(order.partnerServiceMappingId).toBe(medicalLabNetwork.serviceMappingId);

    const savedOrderAssignment = await prisma.$queryRawUnsafe<Array<{
      clinicBranchId: string;
      partnerConnectionId: string;
      partnerWorkLocationId: string;
      partnerServiceMappingId: string;
      partnerAgreementId: string | null;
      partnerAgreementVersion: number | null;
      partnerPriceMinorSnapshot: string | null;
    }>>(
      `SELECT "clinicBranchId","partnerConnectionId","partnerWorkLocationId","partnerServiceMappingId",
              "partnerAgreementId","partnerAgreementVersion",
              "partnerPriceMinorSnapshot"::text AS "partnerPriceMinorSnapshot"
         FROM "medical_lab_orders" WHERE "id"=$1`,
      orderId,
    );
    expect(savedOrderAssignment).toHaveLength(1);
    expect(savedOrderAssignment[0]).toMatchObject({
      clinicBranchId,
      partnerConnectionId: medicalLabNetwork.connectionId,
      partnerWorkLocationId: medicalLabNetwork.workLocationId,
      partnerServiceMappingId: medicalLabNetwork.serviceMappingId,
      partnerAgreementId: activeAgreement!.id,
      partnerAgreementVersion: activeAgreement!.version,
      partnerPriceMinorSnapshot: '150000',
    });

    const clinicOrderList = await api.get(BASE + '/api/lab-orders/medical-laboratory/orders', {
      headers: auth(ownerToken),
      params: { patientId },
    });
    const clinicOrderListBody = await clinicOrderList.json();
    expect(clinicOrderList.status(), JSON.stringify(clinicOrderListBody)).toBe(200);
    const clinicOrderRow = (clinicOrderListBody.data || []).find((item: any) => item.id === orderId);
    expect(clinicOrderRow).toBeTruthy();
    expect(clinicOrderRow.partnerPriceMinorSnapshot).toBe('150000');

    const clinicOrderDetail = await api.get(
      BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId,
      { headers: auth(ownerToken) },
    );
    const clinicOrderDetailBody = await clinicOrderDetail.json();
    expect(clinicOrderDetail.status(), JSON.stringify(clinicOrderDetailBody)).toBe(200);
    expect(clinicOrderDetailBody.data.order.partnerPriceMinorSnapshot).toBe('150000');
    expect(clinicOrderDetailBody.data.tests[0].priceMinor).toBe('150000');

    const assistantOrderList = await api.get(BASE + '/api/lab-orders/medical-laboratory/orders', {
      headers: auth(assistantScopedToken),
      params: { patientId },
    });
    const assistantOrderListBody = await assistantOrderList.json();
    expect(assistantOrderList.status(), JSON.stringify(assistantOrderListBody)).toBe(200);
    const assistantOrderRow = (assistantOrderListBody.data || []).find((item: any) => item.id === orderId);
    expect(assistantOrderRow).toBeTruthy();
    expect(assistantOrderRow.partnerPriceMinorSnapshot).toBeNull();

    const assistantOrderDetail = await api.get(
      BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId,
      { headers: auth(assistantScopedToken) },
    );
    const assistantOrderDetailBody = await assistantOrderDetail.json();
    expect(assistantOrderDetail.status(), JSON.stringify(assistantOrderDetailBody)).toBe(200);
    expect(assistantOrderDetailBody.data.order.partnerPriceMinorSnapshot).toBeNull();
    expect(assistantOrderDetailBody.data.tests[0].priceMinor).toBeNull();

    const crossClinicOrderDetail = await api.get(
      BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId,
      { headers: auth(crossClinicDoctorToken) },
    );
    expect([403, 404]).toContain(crossClinicOrderDetail.status());

    expect(order.accessionRequired).toBe(true);
    const moveTo = async (token: string, status: string) => api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/status', {
      headers: auth(token),
      data: { status },
    });

    const clinicCannotAccession = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/specimens', {
      headers: auth(ownerToken),
      data: { specimenType: 'blood' },
    });
    expect(clinicCannotAccession.status()).toBe(403);
    const statusOnlyCollection = await moveTo(labOwnerToken, 'sample_collected');
    expect(statusOnlyCollection.status()).toBe(409);

    const accession = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/specimens', {
      headers: auth(medicalLabTechnicianToken),
      data: { specimenType: 'blood', containerType: 'EDTA tube', volume: 5, volumeUnit: 'mL', location: 'Accession desk' },
    });
    const accessionBody = await accession.json();
    expect(accession.status(), JSON.stringify(accessionBody)).toBe(201);
    const specimen = accessionBody.data;
    expect(specimen.accessionNumber).toMatch(/^DVL-[A-Z0-9]{12,16}$/);
    expect(specimen.status).toBe('collected');

    const statusOnlyReceipt = await moveTo(labOwnerToken, 'received');
    expect(statusOnlyReceipt.status()).toBe(409);
    const unknownBarcode = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/specimens/scan', {
      headers: auth(medicalLabTechnicianToken),
      data: { barcode: 'DVL-UNKNOWN0000', action: 'received' },
    });
    expect(unknownBarcode.status()).toBe(404);

    const scannedReceipt = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/specimens/scan', {
      headers: auth(medicalLabTechnicianToken),
      data: { barcode: specimen.accessionNumber, action: 'received', location: 'Intake rack A' },
    });
    const scannedBody = await scannedReceipt.json();
    expect(scannedReceipt.status(), JSON.stringify(scannedBody)).toBe(200);
    expect(scannedBody.data.orderAdvanced).toBe(true);
    expect(scannedBody.data.order.status).toBe('received');

    const duplicateScan = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/specimens/scan', {
      headers: auth(medicalLabTechnicianToken),
      data: { barcode: specimen.accessionNumber, action: 'received' },
    });
    expect(duplicateScan.status()).toBe(409);

    const oversizedAliquot = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/specimens/' + specimen.id + '/aliquots', {
      headers: auth(medicalLabTechnicianToken),
      data: { volume: 6, volumeUnit: 'mL', containerType: 'Aliquot tube' },
    });
    expect(oversizedAliquot.status()).toBe(400);

    const aliquotResponse = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/specimens/' + specimen.id + '/aliquots', {
      headers: auth(medicalLabTechnicianToken),
      data: { volume: 1, volumeUnit: 'mL', containerType: 'Aliquot tube' },
    });
    const aliquotBody = await aliquotResponse.json();
    expect(aliquotResponse.status(), JSON.stringify(aliquotBody)).toBe(201);
    expect(aliquotBody.data.parentSpecimenId).toBe(specimen.id);
    expect(aliquotBody.data.accessionNumber).not.toBe(specimen.accessionNumber);

    const custodyDetail = await api.get(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId, {
      headers: auth(medicalLabTechnicianToken),
    });
    const custodyPayload = (await custodyDetail.json()).data;
    expect(custodyPayload.specimens).toHaveLength(2);
    expect(custodyPayload.specimenEvents.map((event: any) => event.eventType)).toEqual(expect.arrayContaining(['COLLECTED', 'RECEIVED', 'ALIQUOT_CREATED']));

    const processing = await moveTo(labOwnerToken, 'processing');
    const processingBody = await processing.json();
    expect(processing.status(), JSON.stringify(processingBody)).toBe(200);
    expect(processingBody.data.status).toBe('processing');
    const processingDetail = await api.get(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId, {
      headers: auth(medicalLabTechnicianToken),
    });
    const processingPayload = (await processingDetail.json()).data;
    expect(processingPayload.specimens.every((item: any) => item.status === 'processing')).toBe(true);
    expect(processingPayload.specimenEvents.map((event: any) => event.eventType)).toContain('PROCESSING_STARTED');

    const technicianDetail = await api.get(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId, {
      headers: auth(medicalLabTechnicianToken),
    });
    expect(technicianDetail.status()).toBe(200);
    const testId = (await technicianDetail.json()).data.tests[0]?.id as string;
    expect(testId).toBeTruthy();

    const ownerCannotEnterResults = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/results', {
      headers: auth(labOwnerToken),
      data: { results: [{ id: testId, result: '6.3' }] },
    });
    expect(ownerCannotEnterResults.status()).toBe(403);

    const missingResults = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/results', {
      headers: auth(medicalLabTechnicianToken),
      data: { results: [] },
    });
    expect(missingResults.status()).toBe(400);

    const firstResults = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/results', {
      headers: auth(medicalLabTechnicianToken),
      data: { results: [{ id: testId, result: '6.3', unit: 'mmol/L', referenceRange: '3.9–6.1', flag: 'high' }] },
    });
    expect(firstResults.status()).toBe(200);
    expect((await firstResults.json()).data.status).toBe('result_ready');

    const genericReady = await moveTo(labOwnerToken, 'result_ready');
    expect(genericReady.status()).toBe(409);
    const genericVerify = await moveTo(labOwnerToken, 'verified');
    expect(genericVerify.status()).toBe(409);

    const prematureVerify = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/verify', {
      headers: auth(medicalLabValidatorToken),
    });
    // The validator is not yet assigned. The server must deny the review
    // before QC and assignment, rather than exposing the result workflow.
    expect(prematureVerify.status()).toBe(403);

    const missingQcReason = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/quality-control', {
      headers: auth(medicalLabQualityToken),
      data: { decision: 'failed' },
    });
    expect(missingQcReason.status()).toBe(400);

    const failedQc = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/quality-control', {
      headers: auth(medicalLabQualityToken),
      data: { decision: 'failed', note: 'Контрольный диапазон требует повторной проверки.' },
    });
    expect(failedQc.status()).toBe(200);
    expect((await failedQc.json()).data.metadata.qualityControl.decision).toBe('failed');

    const duplicateQc = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/quality-control', {
      headers: auth(medicalLabQualityToken),
      data: { decision: 'passed', note: 'Attempted override without re-analysis.' },
    });
    expect(duplicateQc.status()).toBe(409);

    const rework = await moveTo(labOwnerToken, 'processing');
    expect(rework.status()).toBe(200);
    const reworkedDetail = await api.get(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId, {
      headers: auth(medicalLabTechnicianToken),
    });
    expect(reworkedDetail.status()).toBe(200);
    const reworkedTest = (await reworkedDetail.json()).data.tests[0];
    expect(reworkedTest.result).toBeNull();
    expect(reworkedTest.metadata.resultHistory).toHaveLength(1);
    expect(reworkedTest.metadata.resultHistory[0]).toMatchObject({
      result: '6.3',
      recordedByUserId: medicalLabTechnicianId,
      archivedByUserId: expect.any(String),
    });

    const secondResults = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/results', {
      headers: auth(medicalLabTechnicianToken),
      data: { results: [{ id: testId, result: '5.4', unit: 'mmol/L', referenceRange: '3.9–6.1', flag: 'normal' }] },
    });
    expect(secondResults.status()).toBe(200);

    const passedQc = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/quality-control', {
      headers: auth(medicalLabQualityToken),
      data: { decision: 'passed', note: 'Повторный результат соответствует QC.' },
    });
    expect(passedQc.status()).toBe(200);

    const validatorAssignment = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/assignments', {
      headers: auth(labOwnerToken),
      data: { role: 'validator', assigneeUserId: medicalLabValidatorId },
    });
    const validatorAssignmentBody = await validatorAssignment.json();
    expect(validatorAssignment.status(), JSON.stringify(validatorAssignmentBody)).toBe(201);
    expect(validatorAssignmentBody.data).toMatchObject({
      orderId,
      labId: fixtureLabId,
      assignmentRole: 'validator',
      assigneeUserId: medicalLabValidatorId,
      status: 'active',
    });

    const qualityCannotRelease = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/verify', {
      headers: auth(medicalLabQualityToken),
    });
    expect(qualityCannotRelease.status()).toBe(403);
    const technicianCannotRelease = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/verify', {
      headers: auth(medicalLabTechnicianToken),
    });
    expect(technicianCannotRelease.status()).toBe(403);

    const verified = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/verify', {
      headers: auth(medicalLabValidatorToken),
    });
    expect(verified.status()).toBe(200);
    expect((await verified.json()).data.status).toBe('verified');

    const doctorAssignment = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/assignments', {
      headers: auth(labOwnerToken),
      data: { role: 'doctor', assigneeUserId: medicalLabDoctorId },
    });
    const doctorAssignmentBody = await doctorAssignment.json();
    expect(doctorAssignment.status(), JSON.stringify(doctorAssignmentBody)).toBe(201);
    expect(doctorAssignmentBody.data).toMatchObject({
      orderId,
      labId: fixtureLabId,
      assignmentRole: 'doctor',
      assigneeUserId: medicalLabDoctorId,
      status: 'active',
    });

    const interpretation = await api.post(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId + '/interpretation', {
      headers: auth(medicalLabDoctorToken),
      data: { interpretation: 'Результат после повторного анализа находится в референсном диапазоне.' },
    });
    expect(interpretation.status()).toBe(200);

    const clinicRead = await api.get(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId, {
      headers: auth(ownerToken),
    });
    expect(clinicRead.status()).toBe(200);
    expect((await clinicRead.json()).data.order).toMatchObject({
      id: orderId,
      status: 'verified',
      interpretation: 'Результат после повторного анализа находится в референсном диапазоне.',
    });

    const otherPartnerRead = await api.get(BASE + '/api/lab-orders/medical-laboratory/orders/' + orderId, {
      headers: auth(dentalLabOwnerToken),
    });
    expect(otherPartnerRead.status()).toBe(403);
  });
  test('RB-035: deactivating a medical-lab branch membership revokes an already-issued token', async () => {
    expect(medicalLabTechnicianId).toBeTruthy();
    expect(medicalLabTechnicianToken).toBeTruthy();
    expect(fixtureLabOrganizationId).toBeTruthy();

    const person = await prisma.person.findUnique({
      where: { userId_organizationId: { userId: medicalLabTechnicianId, organizationId: fixtureLabOrganizationId } },
      select: {
        id: true,
        branchMemberships: {
          where: { active: true },
          select: { id: true, branchId: true },
          orderBy: { createdAt: 'asc' },
          take: 2,
        },
      },
    });
    expect(person?.branchMemberships).toHaveLength(1);
    const membership = person!.branchMemberships[0];

    const revoked = await prisma.branchMember.updateMany({
      where: { id: membership.id, active: true },
      data: { active: false },
    });
    expect(revoked.count).toBe(1);

    try {
      // Deliberately reuse the original JWT: server-side membership is the
      // authority, not the branchId claim captured when the user signed in.
      const staleSessionRead = await api.get(BASE + '/api/lab-orders/medical-laboratory/orders', {
        headers: auth(medicalLabTechnicianToken),
      });
      expect(staleSessionRead.status(), await staleSessionRead.text()).toBe(403);
    } finally {
      await prisma.branchMember.updateMany({
        where: { id: membership.id },
        data: { active: true },
      });
    }

    const restoredSessionRead = await api.get(BASE + '/api/lab-orders/medical-laboratory/orders', {
      headers: auth(medicalLabTechnicianToken),
    });
    expect(restoredSessionRead.status(), await restoredSessionRead.text()).toBe(200);
  });

  test('PARTNER-002-FINANCE: medical-lab owner and finance role can view finances; bench roles cannot', async () => {
    expect(labOwnerToken).toBeTruthy();
    expect(medicalLabFinanceToken).toBeTruthy();
    expect(medicalLabTechnicianToken).toBeTruthy();
    expect(medicalLabQualityToken).toBeTruthy();

    const ownerCapabilities = await api.get(BASE + '/api/lab-orders/medical-laboratory/capabilities', {
      headers: auth(labOwnerToken),
    });
    expect(ownerCapabilities.status()).toBe(200);
    expect((await ownerCapabilities.json()).data.capabilities).toEqual(expect.arrayContaining(['finance.read', 'finance.manage']));

    const financeContexts = await api.get(BASE + '/api/iam/me/contexts', {
      headers: auth(medicalLabFinanceToken),
    });
    expect(financeContexts.status(), await financeContexts.text()).toBe(200);
    const labFinanceContext = ((await financeContexts.json()).data?.contexts || []).find((context: any) =>
      context.scopeType === 'LABORATORY' && context.organizationId === fixtureLabOrganizationId,
    );
    expect(labFinanceContext?.scopeId).toBe(fixtureLabId);

    const referralCashRegister = await api.get(
      `${BASE}/api/diagnostics/laboratories/${encodeURIComponent(labFinanceContext.scopeId)}/cashier/register`,
      { headers: auth(medicalLabFinanceToken) },
    );
    const referralCashRegisterBody = await referralCashRegister.json();
    expect(referralCashRegister.status(), JSON.stringify(referralCashRegisterBody)).toBe(200);
    expect(referralCashRegisterBody.data.reconciliation).toMatchObject({
      expectedPaidMinor: '0',
      recordedPaidMinor: '0',
      differenceMinor: '0',
      complete: true,
    });

    const technicianCannotReadReferralCashRegister = await api.get(
      `${BASE}/api/diagnostics/laboratories/${encodeURIComponent(fixtureLabId)}/cashier/register`,
      { headers: auth(medicalLabTechnicianToken) },
    );
    expect(technicianCannotReadReferralCashRegister.status()).toBe(403);

    const branchManagerCashRegister = await api.get(
      `${BASE}/api/diagnostics/laboratories/${encodeURIComponent(fixtureLabId)}/cashier/register`,
      { headers: auth(medicalLabManagerToken) },
    );
    const branchManagerCashRegisterBody = await branchManagerCashRegister.json();
    expect(branchManagerCashRegister.status(), JSON.stringify(branchManagerCashRegisterBody)).toBe(200);
    expect(branchManagerCashRegisterBody.data.reconciliation.complete).toBe(true);

    const financeRead = await api.get(BASE + '/api/lab-orders/medical-laboratory/finance', {
      headers: auth(medicalLabFinanceToken),
    });
    expect(financeRead.status(), await financeRead.text()).toBe(200);
    const financeData = (await financeRead.json()).data;
    expect(financeData.availableBalanceMinor).toBe('0');
    expect(financeData.economics.totals.grossMinor).toBe('0');
    expect(financeData.canRequestPayout).toBe(true);

    const managerRead = await api.get(BASE + '/api/lab-orders/medical-laboratory/finance', {
      headers: auth(labOwnerToken),
    });
    expect(managerRead.status()).toBe(200);

    const technicianCapabilities = await api.get(BASE + '/api/lab-orders/medical-laboratory/capabilities', {
      headers: auth(medicalLabTechnicianToken),
    });
    expect(technicianCapabilities.status()).toBe(200);
    expect((await technicianCapabilities.json()).data.capabilities).not.toContain('finance.read');

    const technicianFinance = await api.get(BASE + '/api/lab-orders/medical-laboratory/finance', {
      headers: auth(medicalLabTechnicianToken),
    });
    expect(technicianFinance.status()).toBe(403);

    const qualityFinance = await api.get(BASE + '/api/lab-orders/medical-laboratory/finance', {
      headers: auth(medicalLabQualityToken),
    });
    expect(qualityFinance.status()).toBe(403);

    const cashierPath = `${BASE}/api/diagnostics/laboratories/${fixtureLabId}/cashier/collect`;
    const cashierRequest = () => api.post(cashierPath, {
      headers: auth(medicalLabManagerToken),
      data: { referralId: randomUUID(), cost: '100.00' },
    });

    // A manager role has billing.read, not billing.manage: title alone must
    // never authorize collecting payments in the diagnostic partner API.
    const managerCannotCollect = await cashierRequest();
    expect(managerCannotCollect.status(), await managerCannotCollect.text()).toBe(403);

    const managerPerson = await prisma.person.findUnique({
      where: { userId_organizationId: { userId: medicalLabManagerId, organizationId: fixtureLabOrganizationId } },
      select: { id: true },
    });
    const billingManagePermission = await prisma.permission.findUnique({
      where: { key: 'billing.manage' },
      select: { id: true },
    });
    expect(managerPerson?.id).toBeTruthy();
    expect(billingManagePermission?.id).toBeTruthy();

    const managerOverride = await prisma.personPermissionOverride.create({
      data: {
        id: randomUUID(),
        personId: managerPerson!.id,
        permissionId: billingManagePermission!.id,
        scopeType: 'organization',
        scopeId: fixtureLabOrganizationId,
        scopeKey: `organization:${fixtureLabOrganizationId}`,
        effect: 'ALLOW',
        reason: 'E2E verifies a scoped personal permission grant',
        createdBy: labOwnerId,
      },
    });
    try {
      const managerAllowedByOverride = await cashierRequest();
      // Explicit ALLOW passes the permission gate; the deliberately missing
      // referral is then concealed by the endpoint's normal 404 response.
      expect(managerAllowedByOverride.status(), await managerAllowedByOverride.text()).toBe(404);

      await prisma.personPermissionOverride.update({
        where: { id: managerOverride.id },
        data: { effect: 'DENY' },
      });
      const managerDeniedByOverride = await cashierRequest();
      expect(managerDeniedByOverride.status(), await managerDeniedByOverride.text()).toBe(403);
    } finally {
      await prisma.personPermissionOverride.deleteMany({ where: { id: managerOverride.id } });
    }

    const financeRoleHasBillingManagement = await api.post(cashierPath, {
      headers: auth(medicalLabFinanceToken),
      data: { referralId: randomUUID(), cost: '100.00' },
    });
    expect(financeRoleHasBillingManagement.status(), await financeRoleHasBillingManagement.text()).toBe(404);

    const cashierClinic = await prisma.clinic.findFirst({
      where: { name: 'E2E Clinic A' },
      select: { id: true },
    });
    expect(cashierClinic?.id).toBeTruthy();
    const cashierBranch = await prisma.branch.findFirst({
      where: { clinicId: cashierClinic!.id, isDefault: true },
      select: { id: true },
    });
    const labCashierBranch = await prisma.branch.findFirst({
      where: { organizationId: fixtureLabOrganizationId, active: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    expect(labCashierBranch?.id).toBeTruthy();
    const managerClaims = JSON.parse(Buffer.from(medicalLabManagerToken.split('.')[1], 'base64url').toString('utf8')) as { branchId?: string };
    expect(managerClaims.branchId).toBe(labCashierBranch!.id);

    const directCashReferral = await prisma.referral.create({
      data: {
        id: randomUUID(),
        clinicId: cashierClinic!.id,
        branchId: cashierBranch?.id ?? null,
        patientId,
        doctorId,
        patientName: 'RB-035 laboratory cashier E2E',
        category: 'HISTOLOGY',
        studyType: 'Independent laboratory direct cashier',
        complaints: 'Synthetic E2E fixture',
        labId: fixtureLabId,
        status: 'SENT',
      },
      select: { id: true },
    });
    try {
      const directCashBooking = await prisma.diagnosticBooking.create({
        data: {
          id: randomUUID(),
          referralId: directCashReferral.id,
          labId: fixtureLabId,
          branchId: labCashierBranch!.id,
          patientName: 'RB-035 laboratory cashier E2E',
          date: new Date(),
          time: '16:10',
          status: 'confirmed',
          source: 'CLINIC_REFERRAL',
        },
        select: { id: true, branchId: true },
      });
      expect(directCashBooking.id).toBeTruthy();
      expect(directCashBooking.branchId).toBe(labCashierBranch!.id);
      const concurrentLabCollections = await Promise.all([
        api.post(cashierPath, {
          headers: auth(medicalLabFinanceToken),
          data: { referralId: directCashReferral.id, cost: '1250.55', paymentMethod: 'cash' },
        }),
        api.post(cashierPath, {
          headers: auth(medicalLabFinanceToken),
          data: { referralId: directCashReferral.id, cost: '1250.55', paymentMethod: 'cash' },
        }),
      ]);
      const concurrentLabBodies = await Promise.all(concurrentLabCollections.map((response) => response.json()));
      expect(
        concurrentLabCollections.map((response) => response.status()).sort((a, b) => a - b),
        JSON.stringify(concurrentLabBodies),
      ).toEqual([200, 409]);

      const directCashPayment = await prisma.payment.findMany({
        where: {
          domain: 'diagnostics',
          sellerType: 'PARTNER',
          sellerId: fixtureLabId,
          refType: 'partner_referral_cash',
          refId: directCashReferral.id,
          status: 'paid',
        },
        select: { id: true, amount: true, provider: true, createdAt: true },
      });
      expect(directCashPayment).toHaveLength(1);
      expect(directCashPayment[0]).toMatchObject({ amount: 125055n, provider: 'cash' });

      const directCashReferralRow = await prisma.referral.findUnique({
        where: { id: directCashReferral.id },
        select: { paid: true, paidAt: true, cost: true },
      });
      expect(directCashReferralRow?.paid).toBe(true);
      expect(String(directCashReferralRow?.cost)).toBe('1250.55');
      expect(directCashReferralRow?.paidAt).toBeTruthy();

      const cashEventStart = Math.min(
        directCashPayment[0].createdAt.getTime(),
        directCashReferralRow!.paidAt!.getTime(),
      ) - 1000;
      const cashEventEnd = Math.max(
        directCashPayment[0].createdAt.getTime(),
        directCashReferralRow!.paidAt!.getTime(),
      ) + 1000;
      const directCashRegister = await api.get(
        `${BASE}/api/diagnostics/laboratories/${fixtureLabId}/cashier/register?from=${encodeURIComponent(new Date(cashEventStart).toISOString())}&to=${encodeURIComponent(new Date(cashEventEnd).toISOString())}`,
        { headers: auth(medicalLabFinanceToken) },
      );
      const directCashRegisterBody = await directCashRegister.json();
      expect(directCashRegister.status(), JSON.stringify(directCashRegisterBody)).toBe(200);
      expect(directCashRegisterBody.data.records).toEqual(expect.arrayContaining([
        expect.objectContaining({
          referralId: directCashReferral.id,
          source: 'referral',
          method: 'cash',
          amountMinor: '125055',
        }),
      ]));
      expect(directCashRegisterBody.data.reconciliation).toMatchObject({
        expectedPaidMinor: '125055',
        recordedPaidMinor: '125055',
        differenceMinor: '0',
        paymentCount: 1,
        paidOperationCount: 1,
        missingPaymentCount: 0,
        orphanPaymentCount: 0,
        duplicateReferenceCount: 0,
        amountMismatchCount: 0,
      });
      const branchScopedCashRegister = await api.get(
        `${BASE}/api/diagnostics/laboratories/${fixtureLabId}/cashier/register?from=${encodeURIComponent(new Date(cashEventStart).toISOString())}&to=${encodeURIComponent(new Date(cashEventEnd).toISOString())}`,
        { headers: auth(medicalLabManagerToken) },
      );
      const branchScopedCashRegisterBody = await branchScopedCashRegister.json();
      expect(branchScopedCashRegister.status(), JSON.stringify(branchScopedCashRegisterBody)).toBe(200);
      expect(branchScopedCashRegisterBody.data.records).toEqual(expect.arrayContaining([
        expect.objectContaining({
          referralId: directCashReferral.id,
          source: 'referral',
          method: 'cash',
          amountMinor: '125055',
        }),
      ]));
      expect(branchScopedCashRegisterBody.data.reconciliation).toMatchObject({
        expectedPaidMinor: '125055',
        recordedPaidMinor: '125055',
        differenceMinor: '0',
        paymentCount: 1,
        paidOperationCount: 1,
        missingPaymentCount: 0,
        orphanPaymentCount: 0,
        duplicateReferenceCount: 0,
        amountMismatchCount: 0,
      });
    } finally {
      await prisma.auditLog.deleteMany({
        where: { entity: 'referral', entityId: directCashReferral.id },
      });
      await prisma.diagnosticBooking.deleteMany({
        where: { referralId: directCashReferral.id, labId: fixtureLabId },
      });
      await prisma.payment.deleteMany({
        where: {
          domain: 'diagnostics',
          sellerType: 'PARTNER',
          sellerId: fixtureLabId,
          refType: 'partner_referral_cash',
          refId: directCashReferral.id,
        },
      });
      await prisma.referral.deleteMany({ where: { id: directCashReferral.id } });
    }

    const technicianPayout = await api.post(BASE + '/api/lab-orders/medical-laboratory/payouts', {
      headers: auth(medicalLabTechnicianToken),
      data: { amount: '1.00' },
    });
    expect(technicianPayout.status()).toBe(403);

    const financePayout = await api.post(BASE + '/api/lab-orders/medical-laboratory/payouts', {
      headers: auth(medicalLabFinanceToken),
      data: { amount: '1.00' },
    });
    // The finance role passes authorization, but the empty E2E wallet cannot fund a request.
    expect(financePayout.status()).toBe(409);
    expect((await financePayout.json()).code).toBe('INSUFFICIENT_FUNDS');
  });

  test('PARTNER-002-PUBLIC: independent medical-lab discovery → enquiry → customer result access', async () => {
    expect(fixtureLabId).toBeTruthy();
    expect(fixtureLabOrganizationId).toBeTruthy();
    expect(labOwnerToken).toBeTruthy();
    expect(medicalLabTechnicianToken).toBeTruthy();
    expect(medicalLabQualityToken).toBeTruthy();
    expect(medicalLabValidatorToken).toBeTruthy();

    const organization = await prisma.organization.findUnique({
      where: { id: fixtureLabOrganizationId },
      select: { settings: true },
    });
    const originalSettings = organization?.settings && typeof organization.settings === 'object'
      ? organization.settings as Record<string, unknown>
      : {};
    medicalLabOriginalEcosystemVisible = originalSettings.ecosystemVisible === true;
    await prisma.organization.update({
      where: { id: fixtureLabOrganizationId },
      data: {
        settings: {
          ...originalSettings,
          lifecycle: 'ACTIVE_VERIFIED',
          verification: 'APPROVED',
          ecosystemVisible: true,
          legal: {
            ...((originalSettings.legal && typeof originalSettings.legal === 'object')
              ? originalSettings.legal as Record<string, unknown>
              : {}),
            status: 'READY',
          },
        },
      },
    });

    const branch = await prisma.branch.findFirst({
      where: { organizationId: fixtureLabOrganizationId, active: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    expect(branch?.id).toBeTruthy();

    const testName = `Public self-order ${Date.now()}`;
    const catalogTest = await prisma.laboratoryTest.create({
      data: {
        labId: fixtureLabId,
        name: testName,
        category: 'BLOOD',
        description: 'Independent public self-order E2E fixture',
        price: '1250.55',
        turnaroundHr: 24,
        active: true,
        directOrderingEnabled: true,
        prescriptionRequired: false,
        preparationInstructions: null,
      },
    });
    medicalLabPublicTestIds.push(catalogTest.id);

    const discovery = await api.get(`${BASE}/api/public/medical-labs/discover?q=${encodeURIComponent(testName)}`);
    const discoveryBody = await discovery.json();
    expect(discovery.status(), JSON.stringify(discoveryBody)).toBe(200);
    const publishedLab = (discoveryBody.data?.labs || []).find((item: any) => item.id === fixtureLabId);
    expect(publishedLab).toBeTruthy();
    expect(publishedLab.tests).toEqual(expect.arrayContaining([expect.objectContaining({ id: catalogTest.id, name: testName })]));
    expect(publishedLab.branches.some((item: any) => item.id === branch!.id)).toBe(true);

    const publicPhone = '+7 701 234 56 78';
    const publicRequest = await api.post(`${BASE}/api/public/medical-labs/direct-intakes`, {
      data: {
        labId: fixtureLabId,
        testId: catalogTest.id,
        branchId: branch!.id,
        customerName: '  Тестовый   Клиент  ',
        customerPhone: publicPhone,
        privacyNoticeAccepted: true,
      },
    });
    const publicBody = await publicRequest.json();
    expect(publicRequest.status(), JSON.stringify(publicBody)).toBe(201);
    expect(publicRequest.headers()['cache-control']).toContain('no-store');
    const intakeId = String(publicBody.data?.id || '');
    const statusAccessToken = String(publicBody.data?.statusAccessToken || '');
    expect(intakeId).toBeTruthy();
    expect(statusAccessToken).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(publicBody.data.price).toBe(1250.55);
    medicalLabDirectIntakeIds.push(intakeId);

    const storedIntake = await prisma.$queryRawUnsafe<Array<{
      customerName: string; customerPhone: string; source: string; status: string;
      priceMinorSnapshot: bigint; statusTokenHash: string | null;
    }>>(
      `SELECT "customerName","customerPhone","source","status","priceMinorSnapshot","statusTokenHash"
         FROM "medical_lab_direct_intakes" WHERE "id"=$1`,
      intakeId,
    );
    expect(storedIntake[0]).toMatchObject({
      customerName: 'Тестовый Клиент',
      customerPhone: '77012345678',
      source: 'PUBLIC_ONLINE',
      status: 'pending',
    });
    expect(storedIntake[0].priceMinorSnapshot).toBe(125055n);
    expect(storedIntake[0].statusTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(storedIntake[0].statusTokenHash).not.toBe(statusAccessToken);

    const legacyLookup = await api.get(
      `${BASE}/api/public/medical-labs/direct-intakes/${intakeId}/status?phone=${encodeURIComponent(publicPhone)}`,
    );
    expect(legacyLookup.status()).toBe(404);
    const wrongCredential = await api.post(`${BASE}/api/public/medical-labs/direct-intakes/${intakeId}/status`, {
      data: { phone: publicPhone, accessToken: `${statusAccessToken}wrong` },
    });
    expect(wrongCredential.status()).toBe(404);

    const initialStatus = await api.post(`${BASE}/api/public/medical-labs/direct-intakes/${intakeId}/status`, {
      data: { phone: publicPhone, accessToken: statusAccessToken },
    });
    const initialStatusBody = await initialStatus.json();
    expect(initialStatus.status(), JSON.stringify(initialStatusBody)).toBe(200);
    expect(initialStatus.headers()['cache-control']).toContain('no-store');
    expect(initialStatusBody.data).toMatchObject({ id: intakeId, status: 'pending', resultsAvailable: false });
    expect(initialStatusBody.data.results).toBeUndefined();

    const contacted = await api.post(`${BASE}/api/lab-orders/medical-laboratory/direct-intakes/${intakeId}/status`, {
      headers: auth(labOwnerToken),
      data: { status: 'contacted' },
    });
    expect(contacted.status(), await contacted.text()).toBe(200);

    const converted = await api.post(`${BASE}/api/lab-orders/medical-laboratory/direct-intakes/${intakeId}/convert-to-order`, {
      headers: auth(labOwnerToken),
      data: { specimenType: 'blood', identityVerified: true, preparationConfirmed: true },
    });
    const convertedBody = await converted.json();
    expect(converted.status(), JSON.stringify(convertedBody)).toBe(201);
    const order = convertedBody.data;
    const orderId = String(order?.id || '');
    expect(orderId).toBeTruthy();
    medicalLabOrderIds.push(orderId);
    expect(order).toMatchObject({
      labId: fixtureLabId,
      laboratoryBranchId: branch!.id,
      clinicId: null,
      patientId: null,
      source: 'PUBLIC_ONLINE',
      sourceIntakeId: intakeId,
      status: 'ordered',
      accessionRequired: true,
    });

    const accession = await api.post(`${BASE}/api/lab-orders/medical-laboratory/orders/${orderId}/specimens`, {
      headers: auth(medicalLabTechnicianToken),
      data: { specimenType: 'blood', containerType: 'EDTA tube', volume: 5, volumeUnit: 'mL', location: 'Accession desk' },
    });
    const accessionBody = await accession.json();
    expect(accession.status(), JSON.stringify(accessionBody)).toBe(201);
    const specimen = accessionBody.data;
    const received = await api.post(`${BASE}/api/lab-orders/medical-laboratory/orders/${orderId}/specimens/scan`, {
      headers: auth(medicalLabTechnicianToken),
      data: { barcode: specimen.accessionNumber, action: 'received', location: 'Intake rack A' },
    });
    const receivedBody = await received.json();
    expect(received.status(), JSON.stringify(receivedBody)).toBe(200);
    expect(receivedBody.data.orderAdvanced).toBe(true);
    expect(receivedBody.data.order.status).toBe('received');

    const processing = await api.post(`${BASE}/api/lab-orders/medical-laboratory/orders/${orderId}/status`, {
      headers: auth(medicalLabTechnicianToken),
      data: { status: 'processing' },
    });
    expect(processing.status(), await processing.text()).toBe(200);

    const orderDetailResponse = await api.get(`${BASE}/api/lab-orders/medical-laboratory/orders/${orderId}`, {
      headers: auth(medicalLabTechnicianToken),
    });
    const orderDetailBody = await orderDetailResponse.json();
    expect(orderDetailResponse.status(), JSON.stringify(orderDetailBody)).toBe(200);
    const orderTestId = String(orderDetailBody.data?.tests?.[0]?.id || '');
    expect(orderTestId).toBeTruthy();
    const submittedResults = await api.post(`${BASE}/api/lab-orders/medical-laboratory/orders/${orderId}/results`, {
      headers: auth(medicalLabTechnicianToken),
      data: { results: [{ id: orderTestId, result: '5.4', unit: 'mmol/L', referenceRange: '3.9–6.1', flag: 'normal' }] },
    });
    const submittedResultsBody = await submittedResults.json();
    expect(submittedResults.status(), JSON.stringify(submittedResultsBody)).toBe(200);
    expect(submittedResultsBody.data.status).toBe('result_ready');

    const qualityControl = await api.post(`${BASE}/api/lab-orders/medical-laboratory/orders/${orderId}/quality-control`, {
      headers: auth(medicalLabQualityToken),
      data: { decision: 'passed', note: 'Независимый контроль качества пройден.' },
    });
    const qualityControlBody = await qualityControl.json();
    expect(qualityControl.status(), JSON.stringify(qualityControlBody)).toBe(200);
    expect(qualityControlBody.data.metadata.qualityControl.decision).toBe('passed');

    const validatorAssignment = await api.post(`${BASE}/api/lab-orders/medical-laboratory/orders/${orderId}/assignments`, {
      headers: auth(labOwnerToken),
      data: { role: 'validator', assigneeUserId: medicalLabValidatorId },
    });
    expect(validatorAssignment.status(), await validatorAssignment.text()).toBe(201);
    const verified = await api.post(`${BASE}/api/lab-orders/medical-laboratory/orders/${orderId}/verify`, {
      headers: auth(medicalLabValidatorToken),
    });
    const verifiedBody = await verified.json();
    expect(verified.status(), JSON.stringify(verifiedBody)).toBe(200);
    expect(verifiedBody.data.status).toBe('verified');

    const customerResult = await api.post(`${BASE}/api/public/medical-labs/direct-intakes/${intakeId}/status`, {
      data: { phone: publicPhone, accessToken: statusAccessToken },
    });
    const customerResultBody = await customerResult.json();
    expect(customerResult.status(), JSON.stringify(customerResultBody)).toBe(200);
    expect(customerResult.headers()['cache-control']).toContain('no-store');
    expect(customerResultBody.data).toMatchObject({
      id: intakeId,
      status: 'converted',
      orderStatus: 'verified',
      resultsAvailable: true,
    });
    expect(customerResultBody.data.results).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: testName, result: '5.4', unit: 'mmol/L', flag: 'normal' }),
    ]));
  });
  test('PARTNER-003: dental lab owner → clinic assignment → technician → production → delivery → tenant isolation', async () => {
    expect(fixtureDentalLabId).toBeTruthy();
    expect(dentalLabOwnerToken).toBeTruthy();

    const createOrder = await api.post(`${BASE}/api/lab-orders`, {
      headers: auth(ownerToken),
      data: {
        patientId,
        patientName: 'Dental Lab Partner Lifecycle',
        labType: 'crown',
        material: 'zirconia',
        toothNumber: '36',
        shade: 'A2',
        price: 45000,
        dueDate: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
      },
    });
    expect(createOrder.status()).toBe(201);
    const order = (await createOrder.json()).data;
    partnerLabOrderIds.push(order.id);
    expect(order.status).toBe('pending');

    const availablePartners = await api.get(`${BASE}/api/lab-orders/platform/available-laboratories`, { headers: auth(ownerToken) });
    expect(availablePartners.status()).toBe(200);
    const availablePartnerIds = ((await availablePartners.json()).data || []).map((lab: any) => lab.id);
    expect(availablePartnerIds).toContain(fixtureDentalLabId);
    expect(availablePartnerIds).toContain(fixtureAlternativeDentalLabId);
    expect(availablePartnerIds).not.toContain(fixtureLabId);

    const createService = await api.post(`${BASE}/api/lab-orders/platform/services`, {
      headers: auth(dentalLabOwnerToken),
      data: { code: 'CROWN-ZR', name: 'Коронка из диоксида циркония', category: 'crown', material: 'zirconia', description: 'Полноанатомическая циркониевая коронка', defaultPrice: 52000, turnaroundDays: 7 },
    });
    const createdServiceBody = await createService.json();
    expect(createService.status(), JSON.stringify(createdServiceBody)).toBe(201);
    const dentalService = createdServiceBody.data;
    const partnerServiceList = await api.get(`${BASE}/api/lab-orders/platform/services`, { headers: auth(dentalLabOwnerToken) });
    expect(partnerServiceList.status()).toBe(200);
    expect((await partnerServiceList.json()).data.some((item: any) => item.id === dentalService.id)).toBe(true);
    const buyerServiceList = await api.get(`${BASE}/api/lab-orders/platform/available-laboratories/${fixtureDentalLabId}/services`, { headers: auth(ownerToken) });
    expect(buyerServiceList.status()).toBe(200);
    expect((await buyerServiceList.json()).data).toEqual(expect.arrayContaining([expect.objectContaining({ id: dentalService.id, defaultPrice: 52000 })]));
    const clinicCannotReadPrivatePartnerCatalog = await api.get(`${BASE}/api/lab-orders/platform/services`, { headers: auth(ownerToken) });
    expect(clinicCannotReadPrivatePartnerCatalog.status()).toBe(403);
    const medicalLabCannotReadDentalProduction = await api.get(`${BASE}/api/lab-orders/platform/services`, {
      headers: auth(labOwnerToken),
    });
    expect(medicalLabCannotReadDentalProduction.status()).toBe(403);
    const clinicCannotCreatePartnerService = await api.post(`${BASE}/api/lab-orders/platform/services`, {
      headers: auth(ownerToken), data: { code: 'FOREIGN', name: 'Foreign service', category: 'crown', defaultPrice: 1 },
    });
    expect(clinicCannotCreatePartnerService.status()).toBe(403);

    const dentalClinic = await prisma.clinic.findFirst({ where: { name: 'E2E Clinic A' }, select: { id: true } });
    expect(dentalClinic?.id).toBeTruthy();
    const dentalOrderContext = await prisma.labOrder.findUnique({
      where: { id: order.id },
      select: { branchId: true, patient: { select: { branchId: true } } },
    });
    const dentalClinicOrganization = await prisma.organization.findFirst({
      where: { type: 'CLINIC', originalType: 'Clinic', originalId: dentalClinic!.id, archivedAt: null },
      select: { id: true },
    });
    expect(dentalClinicOrganization?.id).toBeTruthy();
    const dentalClinicBranch = await prisma.branch.findFirst({
      where: { organizationId: dentalClinicOrganization!.id, clinicId: dentalClinic!.id, active: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    const dentalClinicBranchId = dentalOrderContext?.branchId || dentalOrderContext?.patient?.branchId || dentalClinicBranch?.id;
    expect(dentalClinicBranchId).toBeTruthy();
    const dentalPartnerBranch = await prisma.branch.findFirst({
      where: { organizationId: fixtureDentalLabOrganizationId, active: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    expect(dentalPartnerBranch?.id).toBeTruthy();
    const dentalNetwork = await createPartnerNetworkFixture({
      request: api,
      baseUrl: BASE,
      clinicAccessToken: ownerToken,
      partnerAccessToken: dentalLabOwnerToken,
      platformOpsToken: superadminToken,
      clinicOrganizationId: dentalClinicOrganization!.id,
      clinicBranchId: dentalClinicBranchId!,
      partnerOrganizationId: fixtureDentalLabOrganizationId,
      partnerBranchId: dentalPartnerBranch!.id,
      partnerName: 'Dental laboratory',
      serviceId: dentalService.id,
      serviceVertical: 'DENTAL_LAB_SERVICE',
      serviceCategory: 'crown',
    });
    partnerNetworkFixtures.push(dentalNetwork);
    const dentalAssignmentData = {
      orderId: order.id,
      laboratoryId: fixtureDentalLabId,
      serviceId: dentalService.id,
      partnerConnectionId: dentalNetwork.connectionId,
      partnerWorkLocationId: dentalNetwork.workLocationId,
      partnerServiceMappingId: dentalNetwork.serviceMappingId,
    };

    const assignment = await api.post(`${BASE}/api/lab-orders/platform/assign`, {
      headers: auth(ownerToken),
      data: dentalAssignmentData,
    });
    expect(assignment.status()).toBe(200);

    const assignedLifecycle = await api.get(`${BASE}/api/lab-orders/platform/orders/${order.id}/lifecycle`, { headers: auth(dentalLabOwnerToken) });
    expect(assignedLifecycle.status()).toBe(200);
    const assignedOrder = (await assignedLifecycle.json()).data.order;
    expect(assignedOrder).toMatchObject({ serviceId: dentalService.id, serviceName: 'Коронка из диоксида циркония', servicePriceSnapshot: 52000, price: 52000 });
    const initialEventCount = (await assignedLifecycle.json()).data.events.length;
    const priceChange = await api.patch(`${BASE}/api/lab-orders/platform/services/${dentalService.id}`, { headers: auth(dentalLabOwnerToken), data: { defaultPrice: 61000 } });
    expect(priceChange.status()).toBe(200);
    const immutableSnapshot = await api.get(`${BASE}/api/lab-orders/platform/orders/${order.id}/lifecycle`, { headers: auth(dentalLabOwnerToken) });
    expect((await immutableSnapshot.json()).data.order).toMatchObject({ servicePriceSnapshot: 52000, price: 52000 });
    const repeatedAssignment = await api.post(`${BASE}/api/lab-orders/platform/assign`, {
      headers: auth(ownerToken),
      data: dentalAssignmentData,
    });
    expect(repeatedAssignment.status()).toBe(200);
    expect((await repeatedAssignment.json()).data.assignmentIdempotent).toBe(true);
    const repeatedLifecycle = await api.get(`${BASE}/api/lab-orders/platform/orders/${order.id}/lifecycle`, { headers: auth(dentalLabOwnerToken) });
    expect((await repeatedLifecycle.json()).data.events.length).toBe(initialEventCount);

    const reassignment = await api.post(`${BASE}/api/lab-orders/platform/assign`, {
      headers: auth(ownerToken),
      data: { ...dentalAssignmentData, laboratoryId: fixtureAlternativeDentalLabId },
    });
    const reassignmentBody = await reassignment.json();
    expect(reassignment.status(), JSON.stringify(reassignmentBody)).toBe(409);
    expect(reassignmentBody.code).toBe('LAB_ORDER_ALREADY_ASSIGNED');

    const clinicCannotEditPartnerOrder = await api.post(`${BASE}/api/lab-orders`, {
      headers: auth(ownerToken),
      data: { id: order.id, notes: 'clinic must not change delegated work', status: 'delivered' },
    });
    const clinicEditBody = await clinicCannotEditPartnerOrder.json();
    expect(clinicCannotEditPartnerOrder.status(), JSON.stringify(clinicEditBody)).toBe(409);
    expect(clinicEditBody.code).toBe('LAB_PARTNER_WORKFLOW_OWNED');

    const clinicCannotDeletePartnerOrder = await api.delete(`${BASE}/api/lab-orders/${order.id}`, { headers: auth(ownerToken) });
    const clinicDeleteBody = await clinicCannotDeletePartnerOrder.json();
    expect(clinicCannotDeletePartnerOrder.status(), JSON.stringify(clinicDeleteBody)).toBe(409);
    expect(clinicDeleteBody.code).toBe('LAB_PARTNER_WORKFLOW_OWNED');

    const clinicCannotDirectlyAssign = await api.post(`${BASE}/api/lab-orders`, {
      headers: auth(ownerToken),
      data: { patientId, patientName: 'Direct assignment must fail', laboratoryId: fixtureDentalLabId },
    });
    const directAssignBody = await clinicCannotDirectlyAssign.json();
    expect(clinicCannotDirectlyAssign.status(), JSON.stringify(directAssignBody)).toBe(400);
    expect(directAssignBody.code).toBe('LAB_ASSIGNMENT_REQUIRED');

    const clinicCannotAdvancePartnerOrder = await api.patch(`${BASE}/api/lab-orders/${order.id}/status`, {
      headers: auth(ownerToken), data: { status: 'sent' },
    });
    const clinicBlockedBody = await clinicCannotAdvancePartnerOrder.json();
    expect(clinicCannotAdvancePartnerOrder.status(), JSON.stringify(clinicBlockedBody)).toBe(409);
    expect(clinicBlockedBody.code).toBe('LAB_PARTNER_WORKFLOW_OWNED');

    const unrelatedOrderRes = await api.post(`${BASE}/api/lab-orders`, {
      headers: auth(ownerToken),
      data: { patientId, patientName: 'Unassigned to technician', labType: 'inlay', material: 'ceramic', toothNumber: '16', price: 25000 },
    });
    expect(unrelatedOrderRes.status()).toBe(201);
    const unrelatedOrder = (await unrelatedOrderRes.json()).data;
    partnerLabOrderIds.push(unrelatedOrder.id);
    const unrelatedAssignment = await api.post(`${BASE}/api/lab-orders/platform/assign`, {
      headers: auth(ownerToken), data: { ...dentalAssignmentData, orderId: unrelatedOrder.id },
    });
    expect(unrelatedAssignment.status()).toBe(200);

    const dashboard = await api.get(`${BASE}/api/lab-orders/platform/dashboard`, { headers: auth(dentalLabOwnerToken) });
    expect(dashboard.status()).toBe(200);
    const dashboardData = (await dashboard.json()).data;
    expect(dashboardData.lab.id).toBe(fixtureDentalLabId);
    expect(dashboardData.totals.all).toBeGreaterThanOrEqual(2);

    const team = await api.get(`${BASE}/api/lab-orders/platform/team`, { headers: auth(dentalLabOwnerToken) });
    expect(team.status()).toBe(200);
    const dentalLabTeamRows = (await team.json()).data || [];
    expect(dentalLabTeamRows.some((member: any) => member.id === dentalTechnicianId)).toBe(true);
    expect(dentalLabTeamRows.some((member: any) => member.isOwner === true)).toBe(true);

    const superadminDentalLabTeam = await api.get(
      `${BASE}/api/lab-orders/platform/team?organizationId=${encodeURIComponent(fixtureDentalLabOrganizationId)}`,
      { headers: auth(superadminToken) },
    );
    expect(superadminDentalLabTeam.status(), await superadminDentalLabTeam.text()).toBe(200);
    const superadminDentalLabRows = (await superadminDentalLabTeam.json()).data || [];
    expect(superadminDentalLabRows.some((member: any) => member.id === dentalTechnicianId)).toBe(true);
    expect(superadminDentalLabRows.some((member: any) => member.isOwner === true)).toBe(true);

    const foreignDentalLabTeam = await api.get(
      `${BASE}/api/lab-orders/platform/team?organizationId=${encodeURIComponent(fixtureDentalLabOrganizationId)}`,
      { headers: auth(ownerToken) },
    );
    expect(foreignDentalLabTeam.status()).toBe(403);

    const technician = await api.patch(`${BASE}/api/lab-orders/platform/orders/${order.id}/technician`, {
      headers: auth(dentalLabOwnerToken),
      data: { technicianId: dentalTechnicianId },
    });
    expect(technician.status()).toBe(200);
    expect((await technician.json()).data.technicianId).toBe(dentalTechnicianId);

    const technicianOrders = await api.get(`${BASE}/api/lab-orders/platform/orders`, { headers: auth(dentalTechnicianToken) });
    expect(technicianOrders.status()).toBe(200);
    const technicianOrderRows = (await technicianOrders.json()).data || [];
    expect(technicianOrderRows.map((item: any) => item.id)).toEqual([order.id]);
    const technicianDashboard = await api.get(`${BASE}/api/lab-orders/platform/dashboard`, { headers: auth(dentalTechnicianToken) });
    expect(technicianDashboard.status()).toBe(200);
    expect((await technicianDashboard.json()).data.totals.all).toBe(1);
    const technicianTeam = await api.get(`${BASE}/api/lab-orders/platform/team`, { headers: auth(dentalTechnicianToken) });
    expect(technicianTeam.status()).toBe(403);
    const technicianCannotReadOtherLifecycle = await api.get(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/lifecycle`, { headers: auth(dentalTechnicianToken) });
    expect(technicianCannotReadOtherLifecycle.status()).toBe(404);

    // PARTNER-003M: laboratory stock is tenant-owned and lot/case ledgers are
    // independent of clinic InventoryItem. Only a manager can create materials
    // and receive lots; production staff can consume only on assigned cases.
    const materialCode = `P003-ZIR-${Date.now()}`;
    const materialCreate = await api.post(`${BASE}/api/lab-orders/platform/materials`, {
      headers: auth(dentalLabOwnerToken),
      data: { code: materialCode, name: 'Zirconia production blank', category: 'zirconia', unit: 'g', minimumStock: '2.000' },
    });
    const materialCreateBody = await materialCreate.json();
    expect(materialCreate.status(), JSON.stringify(materialCreateBody)).toBe(201);
    const material = materialCreateBody.data;

    const technicianCannotCreateMaterial = await api.post(`${BASE}/api/lab-orders/platform/materials`, {
      headers: auth(dentalTechnicianToken),
      data: { code: `${materialCode}-TECH`, name: 'Technician-owned material', category: 'zirconia', unit: 'g' },
    });
    expect(technicianCannotCreateMaterial.status()).toBe(403);
    const technicianCannotReceiveLot = await api.post(`${BASE}/api/lab-orders/platform/materials/${material.id}/lots`, {
      headers: auth(dentalTechnicianToken),
      data: { lotNumber: 'TECH-LOT-001', quantity: '1.000', unitCost: '1.00' },
    });
    expect(technicianCannotReceiveLot.status()).toBe(403);
    const clinicCannotReadLabMaterials = await api.get(`${BASE}/api/lab-orders/platform/materials`, { headers: auth(ownerToken) });
    expect(clinicCannotReadLabMaterials.status()).toBe(403);
    const otherLabCannotReceiveForeignMaterial = await api.post(`${BASE}/api/lab-orders/platform/materials/${material.id}/lots`, {
      headers: auth(alternativeDentalLabOwnerToken),
      data: { lotNumber: 'FOREIGN-LOT-001', quantity: '1.000', unitCost: '1.00' },
    });
    expect(otherLabCannotReceiveForeignMaterial.status()).toBe(404);

    const receipt = await api.post(`${BASE}/api/lab-orders/platform/materials/${material.id}/lots`, {
      headers: auth(dentalLabOwnerToken),
      data: {
        lotNumber: 'P003-LOT-001',
        quantity: '10.000',
        unitCost: '2500.00',
        supplierName: 'DentVision Materials Supplier',
        supplierLotNumber: 'SUP-ZR-2026-001',
        expiresAt: '2027-12-31',
        note: 'Supplier delivery note P003-001',
      },
    });
    const receiptBody = await receipt.json();
    expect(receipt.status(), JSON.stringify(receiptBody)).toBe(201);
    const lot = receiptBody.data;
    const duplicateReceipt = await api.post(`${BASE}/api/lab-orders/platform/materials/${material.id}/lots`, {
      headers: auth(dentalLabOwnerToken),
      data: { lotNumber: 'P003-LOT-001', quantity: '10.000', unitCost: '2500.00' },
    });
    expect(duplicateReceipt.status()).toBe(409);

    const expiredReceipt = await api.post(`${BASE}/api/lab-orders/platform/materials/${material.id}/lots`, {
      headers: auth(dentalLabOwnerToken),
      data: { lotNumber: 'P003-LOT-EXPIRED', quantity: '1.000', unitCost: '100.00', expiresAt: '2027-12-30' },
    });
    expect(expiredReceipt.status()).toBe(201);
    const expiredLot = (await expiredReceipt.json()).data;
    await prisma.dentalLabMaterialLot.update({
      where: { id: expiredLot.id },
      data: { expiresAt: new Date('2026-01-01T00:00:00.000Z') },
    });

    const managerMaterialList = await api.get(`${BASE}/api/lab-orders/platform/materials`, { headers: auth(dentalLabOwnerToken) });
    expect(managerMaterialList.status()).toBe(200);
    const managerMaterial = (await managerMaterialList.json()).data.find((item: any) => item.id === material.id);
    expect(managerMaterial.availableStockMilli).toBe('10000');
    expect(managerMaterial.lots.find((item: any) => item.id === lot.id).unitCostMinor).toBe('250000');
    expect(managerMaterial.lots.find((item: any) => item.id === expiredLot.id).expired).toBe(true);
    const technicianMaterialList = await api.get(`${BASE}/api/lab-orders/platform/materials`, { headers: auth(dentalTechnicianToken) });
    expect(technicianMaterialList.status()).toBe(200);
    const technicianMaterial = (await technicianMaterialList.json()).data.find((item: any) => item.id === material.id);
    expect(technicianMaterial.lots.find((item: any) => item.id === lot.id).unitCostMinor).toBeUndefined();

    const pendingConsumption = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions`, {
      headers: auth(dentalTechnicianToken),
      data: { materialId: material.id, lotId: lot.id, quantity: '0.250', idempotencyKey: `p003-pending-${Date.now()}` },
    });
    expect(pendingConsumption.status()).toBe(409);
    expect((await pendingConsumption.json()).code).toBe('LAB_MATERIAL_ORDER_NOT_IN_PRODUCTION');

    const sent = await api.patch(`${BASE}/api/lab-orders/platform/orders/${order.id}/status`, {
      headers: auth(dentalLabOwnerToken), data: { status: 'sent', note: 'PARTNER-003 accepted by manager' },
    });
    expect(sent.status()).toBe(200);
    let firstMaterialConsumption: any = null;
    for (const status of ['in_progress', 'try_in', 'adjustment', 'qc']) {
      const res = await api.patch(`${BASE}/api/lab-orders/platform/orders/${order.id}/status`, {
        headers: auth(dentalTechnicianToken),
        data: { status, note: `PARTNER-003 technician ${status}` },
      });
      expect(res.status()).toBe(200);
      expect((await res.json()).data.status).toBe(status);
      if (status === 'in_progress') {
        const idempotencyKey = `p003-material-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const consumptionPayload = { materialId: material.id, lotId: lot.id, quantity: '0.250', idempotencyKey };
        const consumption = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions`, {
          headers: auth(dentalTechnicianToken), data: consumptionPayload,
        });
        const consumptionBody = await consumption.json();
        expect(consumption.status(), JSON.stringify(consumptionBody)).toBe(201);
        firstMaterialConsumption = consumptionBody.data;
        expect(firstMaterialConsumption).toMatchObject({ labOrderId: order.id, materialId: material.id, lotId: lot.id, quantityMilli: '250', totalCostMinorSnapshot: '62500' });

        const idempotentRetry = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions`, {
          headers: auth(dentalTechnicianToken), data: consumptionPayload,
        });
        expect(idempotentRetry.status()).toBe(200);
        expect((await idempotentRetry.json()).idempotent).toBe(true);

        const conflictingRetry = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions`, {
          headers: auth(dentalTechnicianToken), data: { ...consumptionPayload, quantity: '0.251' },
        });
        expect(conflictingRetry.status()).toBe(409);
        expect((await conflictingRetry.json()).code).toBe('LAB_MATERIAL_IDEMPOTENCY_CONFLICT');

        const expiredConsumption = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions`, {
          headers: auth(dentalTechnicianToken),
          data: { materialId: material.id, lotId: expiredLot.id, quantity: '0.001', idempotencyKey: `p003-expired-${Date.now()}` },
        });
        expect(expiredConsumption.status()).toBe(409);
        expect((await expiredConsumption.json()).code).toBe('LAB_MATERIAL_LOT_EXPIRED');

        const insufficientConsumption = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions`, {
          headers: auth(dentalTechnicianToken),
          data: { materialId: material.id, lotId: lot.id, quantity: '20.000', idempotencyKey: `p003-stock-${Date.now()}` },
        });
        expect(insufficientConsumption.status()).toBe(409);
        expect((await insufficientConsumption.json()).code).toBe('LAB_MATERIAL_INSUFFICIENT_STOCK');

        const technicianCannotReverse = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions/${firstMaterialConsumption.id}/reversal`, {
          headers: auth(dentalTechnicianToken), data: { reason: 'Technician must not reverse manager accounting' },
        });
        expect(technicianCannotReverse.status()).toBe(403);

        const ownerHistory = await api.get(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions`, { headers: auth(dentalLabOwnerToken) });
        expect(ownerHistory.status()).toBe(200);
        expect((await ownerHistory.json()).data[0]).toMatchObject({ id: firstMaterialConsumption.id, totalCostMinorSnapshot: '62500' });
        const technicianHistory = await api.get(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions`, { headers: auth(dentalTechnicianToken) });
        expect(technicianHistory.status()).toBe(200);
        expect((await technicianHistory.json()).data[0].totalCostMinorSnapshot).toBeUndefined();

        const managerReversal = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions/${firstMaterialConsumption.id}/reversal`, {
          headers: auth(dentalLabOwnerToken), data: { reason: 'Corrected material allocation on this case.' },
        });
        expect(managerReversal.status()).toBe(200);
        expect((await managerReversal.json()).data.reversalReason).toBe('Corrected material allocation on this case.');
        const repeatedReversal = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions/${firstMaterialConsumption.id}/reversal`, {
          headers: auth(dentalLabOwnerToken), data: { reason: 'Corrected material allocation on this case.' },
        });
        expect(repeatedReversal.status()).toBe(200);
        expect((await repeatedReversal.json()).idempotent).toBe(true);

        const activeConsumption = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/material-consumptions`, {
          headers: auth(dentalTechnicianToken),
          data: { materialId: material.id, lotId: lot.id, quantity: '0.500', idempotencyKey: `p003-material-second-${Date.now()}` },
        });
        expect(activeConsumption.status()).toBe(201);
        expect((await activeConsumption.json()).data.totalCostMinorSnapshot).toBe('125000');

        const finalMaterialList = await api.get(`${BASE}/api/lab-orders/platform/materials`, { headers: auth(dentalLabOwnerToken) });
        expect((await finalMaterialList.json()).data.find((item: any) => item.id === material.id).availableStockMilli).toBe('9500');
      }
    }
    const technicianCannotDeliver = await api.patch(`${BASE}/api/lab-orders/platform/orders/${order.id}/status`, {
      headers: auth(dentalTechnicianToken), data: { status: 'delivered' },
    });
    expect(technicianCannotDeliver.status()).toBe(403);
    const technicianCannotApproveQc = await api.patch(`${BASE}/api/lab-orders/platform/orders/${order.id}/qc`, {
      headers: auth(dentalTechnicianToken),
      data: { checks: { fit: true, margins: true, shade: true, occlusion: true, surface: true, documentation: true }, note: 'technician cannot approve QC' },
    });
    expect(technicianCannotApproveQc.status()).toBe(403);
    const qcBypass = await api.patch(`${BASE}/api/lab-orders/platform/orders/${order.id}/status`, {
      headers: auth(dentalLabOwnerToken), data: { status: 'ready' },
    });
    expect(qcBypass.status()).toBe(409);

    const qc = await api.patch(`${BASE}/api/lab-orders/platform/orders/${order.id}/qc`, {
      headers: auth(dentalLabOwnerToken),
      data: { checks: { fit: true, margins: true, shade: true, occlusion: true, surface: true, documentation: true }, note: 'PARTNER-003 QC approved' },
    });
    expect(qc.status()).toBe(200);
    expect((await qc.json()).data.status).toBe('ready');
    const clinicOwnerMember = await prisma.clinicMember.findFirst({
      where: { clinicId: order.clinicId, role: 'OWNER' },
      select: { userId: true },
    });
    expect(clinicOwnerMember?.userId).toBeTruthy();
    await expect.poll(
      () => prisma.notification.count({
        where: {
          userId: clinicOwnerMember!.userId,
          title: 'Лабораторный заказ готов',
          link: `/lab?order=${order.id}`,
        },
      }),
      { timeout: 10_000, interval: 250 },
    ).toBeGreaterThan(0);

    const deliveryBypass = await api.patch(`${BASE}/api/lab-orders/platform/orders/${order.id}/status`, {
      headers: auth(dentalLabOwnerToken),
      data: { status: 'delivered', note: 'PARTNER-003 must not bypass shipment' },
    });
    expect(deliveryBypass.status()).toBe(409);
    expect((await deliveryBypass.json()).code).toBe('LAB_SHIPMENT_REQUIRED');

    const acceptanceBeforeDelivery = await api.post(`${BASE}/api/lab-orders/${order.id}/acceptance`, {
      headers: auth(ownerToken),
      data: { note: 'The clinic cannot accept a case before proof of delivery.' },
    });
    expect(acceptanceBeforeDelivery.status()).toBe(409);
    expect((await acceptanceBeforeDelivery.json()).code).toBe('LAB_DELIVERY_CONFIRMATION_REQUIRED');

    const invalidShipment = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/shipment`, {
      headers: auth(dentalLabOwnerToken),
      data: { method: 'COURIER', carrier: 'Test Carrier', trackingNumber: 'TRACK-003', trackingUrl: 'http://tracking.example/003' },
    });
    expect(invalidShipment.status()).toBe(400);

    const clinicCannotDispatch = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/shipment`, {
      headers: auth(ownerToken),
      data: { method: 'PICKUP' },
    });
    expect(clinicCannotDispatch.status()).toBe(403);

    // Use a second Dental Lab owner here: the medical-lab owner is rejected
    // earlier by the vertical boundary (403), while a valid but foreign Dental
    // Lab must not be able to discover or dispatch this tenant's order (404).
    const crossTenantDispatch = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/shipment`, {
      headers: auth(alternativeDentalLabOwnerToken),
      data: { method: 'PICKUP' },
    });
    expect(crossTenantDispatch.status()).toBe(404);

    const shipment = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/shipment`, {
      headers: auth(dentalLabOwnerToken),
      data: {
        method: 'COURIER',
        carrier: 'E2E Courier',
        trackingNumber: 'DV-PARTNER-003',
        trackingUrl: 'https://tracking.example/dv-partner-003',
        note: 'PARTNER-003 handed to courier',
      },
    });
    expect(shipment.status()).toBe(201);
    const shipmentBody = (await shipment.json()).data;
    expect(shipmentBody.shipment).toMatchObject({
      method: 'COURIER',
      carrier: 'E2E Courier',
      trackingNumber: 'DV-PARTNER-003',
      status: 'dispatched',
    });
    expect(shipmentBody.order.status).toBe('ready');

    const repeatedShipment = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/shipment`, {
      headers: auth(dentalLabOwnerToken),
      data: {
        method: 'COURIER',
        carrier: 'E2E Courier',
        trackingNumber: 'DV-PARTNER-003',
        trackingUrl: 'https://tracking.example/dv-partner-003',
        note: 'PARTNER-003 handed to courier',
      },
    });
    expect(repeatedShipment.status()).toBe(200);
    expect((await repeatedShipment.json()).data.idempotent).toBe(true);

    const invalidProof = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/shipment/delivery-confirmation`, {
      headers: auth(dentalLabOwnerToken),
      data: { proofUrl: 'http://proof.example/receipt', recipientName: 'Clinic Reception' },
    });
    expect(invalidProof.status()).toBe(400);

    const delivered = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/shipment/delivery-confirmation`, {
      headers: auth(dentalLabOwnerToken),
      data: {
        proofUrl: 'https://proof.example/receipts/partner-003',
        recipientName: 'Clinic Reception',
        note: 'PARTNER-003 delivery accepted by clinic',
      },
    });
    expect(delivered.status()).toBe(200);
    const deliveryBody = (await delivered.json()).data;
    expect(deliveryBody.order.status).toBe('delivered');
    expect(deliveryBody.shipment).toMatchObject({
      status: 'delivered',
      recipientName: 'Clinic Reception',
      proofUrl: 'https://proof.example/receipts/partner-003',
    });

    const repeatedDelivery = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/shipment/delivery-confirmation`, {
      headers: auth(dentalLabOwnerToken),
      data: {
        proofUrl: 'https://proof.example/receipts/partner-003',
        recipientName: 'Clinic Reception',
        note: 'PARTNER-003 delivery accepted by clinic',
      },
    });
    expect(repeatedDelivery.status()).toBe(200);
    expect((await repeatedDelivery.json()).data.idempotent).toBe(true);

    const invoiceBeforeAcceptance = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/invoice`, {
      headers: auth(dentalLabOwnerToken),
      data: { notes: 'Must wait for clinic sign-off.' },
    });
    expect(invoiceBeforeAcceptance.status()).toBe(409);
    expect((await invoiceBeforeAcceptance.json()).code).toBe('LAB_CLINIC_ACCEPTANCE_REQUIRED');

    const paymentBeforeAcceptance = await api.post(`${BASE}/api/payments`, {
      headers: { ...auth(ownerToken), 'Idempotency-Key': `partner-003-unaccepted-${order.id}` },
      data: {
        amountMinor: '5200000',
        invoiceId: 'not-issued-before-acceptance',
        domain: 'dental_lab',
        refType: 'dental_lab_order',
        refId: order.id,
        meta: { title: 'Коронка из диоксида циркония' },
      },
    });
    expect(paymentBeforeAcceptance.status()).toBe(409);
    expect((await paymentBeforeAcceptance.json()).code).toBe('DENTAL_LAB_CLINIC_ACCEPTANCE_REQUIRED');

    const clinicAcceptance = await api.post(`${BASE}/api/lab-orders/${order.id}/acceptance`, {
      headers: auth(ownerToken),
      data: { note: 'Fit, margins, shade and occlusion accepted by the clinic.' },
    });
    expect(clinicAcceptance.status()).toBe(200);
    expect((await clinicAcceptance.json()).data.clinicAcceptance).toMatchObject({
      status: 'accepted',
      shipmentId: deliveryBody.shipment.id,
      note: 'Fit, margins, shade and occlusion accepted by the clinic.',
    });

    const issuedInvoice = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/invoice`, {
      headers: auth(dentalLabOwnerToken),
      data: { notes: 'Issued after clinic acceptance.' },
    });
    expect(issuedInvoice.status()).toBe(201);
    const issuedInvoiceData = (await issuedInvoice.json()).data;
    expect(issuedInvoiceData).toMatchObject({ status: 'issued', labOrderId: order.id, amountMinor: '5200000' });

    const issuedInvoiceRetry = await api.post(`${BASE}/api/lab-orders/platform/orders/${order.id}/invoice`, {
      headers: auth(dentalLabOwnerToken),
      data: { notes: 'Idempotent retry.' },
    });
    expect(issuedInvoiceRetry.status()).toBe(200);
    expect((await issuedInvoiceRetry.json()).data.id).toBe(issuedInvoiceData.id);
    expect((await issuedInvoiceRetry.json()).idempotent).toBe(true);

    // Delivery confirms operational completion, not a commercial settlement.
    // Allow the in-process event queue to drain, then assert there is no partner
    // economics transaction (and therefore no delivery-triggered ledger snapshot).
    await new Promise((resolve) => setTimeout(resolve, 500));
    const deliveryEconomics = await prisma.transaction.findMany({
      where: { type: 'partner_economics', refType: 'DENTAL_LAB', refId: order.id },
      include: { ledgerEntries: true },
    });
    expect(deliveryEconomics, 'delivered dental-lab orders must not create economics before settlement').toHaveLength(0);

    const labFinance = await api.get(`${BASE}/api/lab-orders/platform/finance`, { headers: auth(dentalLabOwnerToken) });
    expect(labFinance.status()).toBe(200);
    const labFinanceData = (await labFinance.json()).data;
    expect(labFinanceData.wallet).toMatchObject({ ownerType: 'PARTNER', ownerId: fixtureDentalLabId, balance: '0' });
    expect(labFinanceData.availableBalanceMinor).toBe('0');
    expect(labFinanceData.economics.totals.operations).toBe(0);

    const technicianCannotReadLabFinance = await api.get(`${BASE}/api/lab-orders/platform/finance`, { headers: auth(dentalTechnicianToken) });
    expect(technicianCannotReadLabFinance.status()).toBe(403);
    const clinicCannotReadLabFinance = await api.get(`${BASE}/api/lab-orders/platform/finance`, { headers: auth(ownerToken) });
    expect(clinicCannotReadLabFinance.status()).toBe(403);

    const insufficientPartnerPayout = await api.post(`${BASE}/api/lab-orders/platform/payouts`, {
      headers: auth(dentalLabOwnerToken),
      data: { amount: '1.00' },
    });
    expect(insufficientPartnerPayout.status()).toBe(409);
    expect((await insufficientPartnerPayout.json()).code).toBe('INSUFFICIENT_FUNDS');

    const paymentCreated = await api.post(`${BASE}/api/payments`, {
      headers: { ...auth(ownerToken), 'Idempotency-Key': `partner-003-accepted-invoice-${issuedInvoiceData.id}` },
      data: {
        amountMinor: issuedInvoiceData.amountMinor,
        invoiceId: issuedInvoiceData.id,
        domain: 'dental_lab',
        refType: 'dental_lab_order',
        refId: order.id,
        meta: { title: 'Коронка из диоксида циркония' },
      },
    });
    const paymentCreatedBody = await paymentCreated.json();
    expect(paymentCreated.status(), JSON.stringify(paymentCreatedBody)).toBe(201);
    expect(paymentCreatedBody.data.status).toBe('pending');

    const paymentConfirmation = await api.post(`${BASE}/api/payments/${paymentCreatedBody.data.id}/confirm`, {
      headers: auth(ownerToken),
    });
    const paymentConfirmationBody = await paymentConfirmation.json();
    expect(paymentConfirmation.status(), JSON.stringify(paymentConfirmationBody)).toBe(200);
    expect(paymentConfirmationBody.data.status).toBe('paid');

    const paidInvoice = await prisma.dentalLabInvoice.findUnique({ where: { id: issuedInvoiceData.id } });
    expect(paidInvoice).toMatchObject({ status: 'paid', paymentId: paymentCreatedBody.data.id });

    await expect.poll(
      () => prisma.transaction.count({ where: { type: 'partner_economics', refType: 'DENTAL_LAB', refId: order.id } }),
      { timeout: 10_000, interval: 250 },
    ).toBe(1);
    const settledEconomics = await prisma.transaction.findFirst({
      where: { type: 'partner_economics', refType: 'DENTAL_LAB', refId: order.id },
    });
    expect(settledEconomics?.amount).toBe(5_200_000n);
    const economicsMeta = (settledEconomics?.meta || {}) as Record<string, unknown>;
    const commissionMinor = BigInt(String(economicsMeta.commissionMinor || '0'));
    const partnerRevenueMinor = BigInt(String(economicsMeta.partnerRevenueMinor || '0'));
    expect(commissionMinor).toBeGreaterThan(0n);
    expect(commissionMinor + partnerRevenueMinor).toBe(5_200_000n);

    // Delivery and acceptance alone never create partner economics. The only
    // operation above is the confirmed payment settlement.
    const settledEconomicsRows = await prisma.transaction.findMany({
      where: { type: 'partner_economics', refType: 'DENTAL_LAB', refId: order.id },
      include: { ledgerEntries: true },
    });
    expect(settledEconomicsRows).toHaveLength(1);
    expect(settledEconomicsRows[0].ledgerEntries.reduce((sum: bigint, entry: any) => sum + entry.amount, 0n)).toBe(10_400_000n);

    const payoutFinance = await api.get(`${BASE}/api/lab-orders/platform/finance`, {
      headers: auth(dentalLabOwnerToken),
    });
    const payoutFinanceBody = await payoutFinance.json();
    expect(payoutFinance.status(), JSON.stringify(payoutFinanceBody)).toBe(200);
    const payoutAvailableMinor = BigInt(String(payoutFinanceBody.data.availableBalanceMinor || '0'));
    expect(payoutAvailableMinor).toBeGreaterThan(0n);
    const payoutAmountTenge = `${payoutAvailableMinor / 100n}.${(payoutAvailableMinor % 100n).toString().padStart(2, '0')}`;
    const partnerWalletBeforePayout = await prisma.wallet.findFirst({
      where: { ownerType: 'PARTNER', ownerId: fixtureDentalLabId, currency: 'KZT' },
      select: { id: true, balance: true },
    });
    expect(partnerWalletBeforePayout).toBeTruthy();
    expect(partnerWalletBeforePayout!.balance).toBeGreaterThanOrEqual(payoutAvailableMinor);

    const payoutRequestKey = `partner-003-positive-payout-${order.id}`;
    const concurrentPayoutRequests = await Promise.all([
      api.post(`${BASE}/api/lab-orders/platform/payouts`, {
        headers: { ...auth(dentalLabOwnerToken), 'Idempotency-Key': payoutRequestKey },
        data: { amount: payoutAmountTenge },
      }),
      api.post(`${BASE}/api/lab-orders/platform/payouts`, {
        headers: { ...auth(dentalLabOwnerToken), 'Idempotency-Key': payoutRequestKey },
        data: { amount: payoutAmountTenge },
      }),
    ]);
    const concurrentPayoutBodies = await Promise.all(concurrentPayoutRequests.map((response) => response.json()));
    expect(
      concurrentPayoutRequests.map((response) => response.status()).sort((a, b) => a - b),
      JSON.stringify(concurrentPayoutBodies),
    ).toEqual([201, 201]);
    const payoutIds = new Set(concurrentPayoutBodies.map((body) => body.data.id));
    expect(payoutIds.size).toBe(1);
    const payoutId = String(concurrentPayoutBodies[0].data.id);

    const conflictingPayoutRetry = await api.post(`${BASE}/api/lab-orders/platform/payouts`, {
      headers: { ...auth(dentalLabOwnerToken), 'Idempotency-Key': payoutRequestKey },
      data: { amount: `${(payoutAvailableMinor + 1n) / 100n}.${((payoutAvailableMinor + 1n) % 100n).toString().padStart(2, '0')}` },
    });
    const conflictingPayoutBody = await conflictingPayoutRetry.json();
    expect(conflictingPayoutRetry.status(), JSON.stringify(conflictingPayoutBody)).toBe(409);
    expect(conflictingPayoutBody.code).toBe('IDEMPOTENCY_CONFLICT');

    const requestedPayout = await prisma.payout.findUnique({
      where: { requestKey: payoutRequestKey },
      select: { id: true, walletId: true, amount: true, status: true, requestKey: true },
    });
    expect(requestedPayout).toMatchObject({
      id: payoutId,
      walletId: partnerWalletBeforePayout!.id,
      amount: payoutAvailableMinor,
      status: 'requested',
      requestKey: payoutRequestKey,
    });

    const payoutApproval = await api.post(`${BASE}/api/finance/payouts/${payoutId}/status`, {
      headers: auth(superadminToken),
      data: { status: 'approved' },
    });
    const payoutApprovalBody = await payoutApproval.json();
    expect(payoutApproval.status(), JSON.stringify(payoutApprovalBody)).toBe(200);
    expect(payoutApprovalBody.data.status).toBe('approved');

    const payoutPayment = await api.post(`${BASE}/api/finance/payouts/${payoutId}/status`, {
      headers: auth(superadminToken),
      data: { status: 'paid' },
    });
    const payoutPaymentBody = await payoutPayment.json();
    expect(payoutPayment.status(), JSON.stringify(payoutPaymentBody)).toBe(200);
    expect(payoutPaymentBody.data.status).toBe('paid');

    const duplicatePayoutPayment = await api.post(`${BASE}/api/finance/payouts/${payoutId}/status`, {
      headers: auth(superadminToken),
      data: { status: 'paid' },
    });
    expect(duplicatePayoutPayment.status(), await duplicatePayoutPayment.text()).toBe(400);

    const completedPayout = await prisma.payout.findUnique({
      where: { id: payoutId },
      select: { id: true, walletId: true, amount: true, status: true },
    });
    expect(completedPayout).toMatchObject({ status: 'paid', amount: payoutAvailableMinor });
    const payoutTransactions = await prisma.transaction.findMany({
      where: { type: 'payout', refType: 'payout', refId: payoutId },
      include: { ledgerEntries: true },
    });
    expect(payoutTransactions).toHaveLength(1);
    expect(payoutTransactions[0].amount).toBe(payoutAvailableMinor);
    expect(payoutTransactions[0].ledgerEntries).toHaveLength(2);
    expect(payoutTransactions[0].ledgerEntries).toEqual(expect.arrayContaining([
      expect.objectContaining({
        walletId: partnerWalletBeforePayout!.id,
        direction: 'debit',
        amount: payoutAvailableMinor,
      }),
    ]));
    expect(payoutTransactions[0].ledgerEntries.some((entry: any) =>
      entry.walletId !== partnerWalletBeforePayout!.id && entry.direction === 'credit' && entry.amount === payoutAvailableMinor,
    )).toBe(true);
    const partnerWalletAfterPayout = await prisma.wallet.findUnique({
      where: { id: partnerWalletBeforePayout!.id },
      select: { balance: true },
    });
    expect(partnerWalletAfterPayout?.balance).toBe(partnerWalletBeforePayout!.balance - payoutAvailableMinor);

    const lifecycle = await api.get(`${BASE}/api/lab-orders/platform/orders/${order.id}/lifecycle`, {
      headers: auth(dentalLabOwnerToken),
    });
    expect(lifecycle.status()).toBe(200);
    const lifecycleData = (await lifecycle.json()).data;
    expect(lifecycleData.events.length).toBeGreaterThanOrEqual(8);
    expect(lifecycleData.events[0].fromStatus).toBeNull();
    expect(lifecycleData.events[0].note).toContain('Передан в лабораторию');
    expect(lifecycleData.order.shipment).toMatchObject({ status: 'delivered', method: 'COURIER' });
    expect(lifecycleData.shipmentEvents).toHaveLength(2);
    expect(lifecycleData.shipmentEvents.map((event: any) => event.eventType)).toEqual(['DISPATCHED', 'DELIVERED']);

    const clinicRead = await api.get(`${BASE}/api/lab-orders`, { headers: auth(ownerToken) });
    expect(clinicRead.status()).toBe(200);
    const clinicOrder = ((await clinicRead.json()).data || []).find((item: any) => item.id === order.id);
    expect(clinicOrder).toBeTruthy();
    expect(clinicOrder.status).toBe('delivered');
    expect(clinicOrder.laboratoryId).toBe(fixtureDentalLabId);

    const otherDentalLabRead = await api.get(`${BASE}/api/lab-orders/platform/orders/${order.id}/lifecycle`, {
      headers: auth(alternativeDentalLabOwnerToken),
    });
    expect(otherDentalLabRead.status()).toBe(404);

    for (const status of ['sent', 'in_progress', 'qc']) {
      const step = await api.patch(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/status`, {
        headers: auth(dentalLabOwnerToken),
        data: { status, note: `PARTNER-003 pickup preparation ${status}` },
      });
      expect(step.status()).toBe(200);
    }
    const pickupQc = await api.patch(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/qc`, {
      headers: auth(dentalLabOwnerToken),
      data: { checks: { fit: true, margins: true, shade: true, occlusion: true, surface: true, documentation: true }, note: 'PARTNER-003 pickup QC approved' },
    });
    expect(pickupQc.status()).toBe(200);

    const pickup = await api.post(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/shipment`, {
      headers: auth(dentalLabOwnerToken),
      data: { method: 'PICKUP', note: 'PARTNER-003 ready for clinic pickup' },
    });
    expect(pickup.status()).toBe(201);
    expect((await pickup.json()).data.shipment).toMatchObject({ method: 'PICKUP', status: 'ready_for_pickup', carrier: null, trackingNumber: null });

    const pickupDelivery = await api.post(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/shipment/delivery-confirmation`, {
      headers: auth(dentalLabOwnerToken),
      data: { proofUrl: 'https://proof.example/receipts/partner-003-pickup', recipientName: 'Clinic Courier', note: 'PARTNER-003 pickup handed to clinic courier' },
    });
    expect(pickupDelivery.status()).toBe(200);
    const pickupDeliveryBody = (await pickupDelivery.json()).data;
    expect(pickupDeliveryBody.order.status).toBe('delivered');

    const firstClinicAcceptance = await api.post(`${BASE}/api/lab-orders/${unrelatedOrder.id}/acceptance`, {
      headers: auth(ownerToken),
      data: { note: 'Первичная примерка подтверждена; требуется уточнить оттенок.' },
    });
    expect(firstClinicAcceptance.status()).toBe(200);
    const firstAcceptanceBody = (await firstClinicAcceptance.json()).data;
    expect(firstAcceptanceBody.clinicAcceptance).toMatchObject({
      status: 'accepted',
      shipmentId: pickupDeliveryBody.shipment.id,
      note: 'Первичная примерка подтверждена; требуется уточнить оттенок.',
    });
    const firstClinicAcceptanceRetry = await api.post(`${BASE}/api/lab-orders/${unrelatedOrder.id}/acceptance`, {
      headers: auth(ownerToken),
      data: { note: 'Повторная отправка запроса не должна создать второе событие.' },
    });
    expect(firstClinicAcceptanceRetry.status()).toBe(200);
    expect((await firstClinicAcceptanceRetry.json()).data.idempotent).toBe(true);

    const pickupLifecycle = await api.get(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/lifecycle`, { headers: auth(dentalLabOwnerToken) });
    expect(pickupLifecycle.status()).toBe(200);
    expect((await pickupLifecycle.json()).data.order.clinicAcceptance).toMatchObject({
      status: 'accepted',
      shipmentId: pickupDeliveryBody.shipment.id,
      note: 'Первичная примерка подтверждена; требуется уточнить оттенок.',
    });
    expect(pickupLifecycle.status()).toBe(200);
    expect((await pickupLifecycle.json()).data.shipmentEvents.map((event: any) => event.eventType)).toEqual(['READY_FOR_PICKUP', 'DELIVERED']);

    const remakeRequest = await api.post(`${BASE}/api/lab-orders/${unrelatedOrder.id}/remake-request`, {
      headers: auth(ownerToken),
      data: { reason: 'Clinic requested correction after fitting review.' },
    });
    expect(remakeRequest.status()).toBe(201);
    const remakeRequestBody = (await remakeRequest.json()).data;
    expect(remakeRequestBody.remakeRequest.status).toBe('requested');
    expect(remakeRequestBody.clinicAcceptance).toBeNull();
    expect(remakeRequestBody.clinicAcceptanceHistory).toHaveLength(1);
    expect(remakeRequestBody.clinicAcceptanceHistory[0]).toMatchObject({
      shipmentId: pickupDeliveryBody.shipment.id,
      note: 'Первичная примерка подтверждена; требуется уточнить оттенок.',
    });

    const acceptedRemake = await api.patch(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/remake-request`, {
      headers: auth(dentalLabOwnerToken),
      data: { decision: 'accept', note: 'Remake accepted under laboratory quality review.' },
    });
    expect(acceptedRemake.status()).toBe(200);
    expect((await acceptedRemake.json()).data.status).toBe('remake');

    const remakeStarted = await api.patch(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/status`, {
      headers: auth(dentalLabOwnerToken),
      data: { status: 'in_progress', note: 'Remake production started.' },
    });
    expect(remakeStarted.status()).toBe(200);
    const remakeAtQc = await api.patch(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/status`, {
      headers: auth(dentalLabOwnerToken),
      data: { status: 'qc', note: 'Remake completed and submitted to QC.' },
    });
    expect(remakeAtQc.status()).toBe(200);
    const remakeQc = await api.patch(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/qc`, {
      headers: auth(dentalLabOwnerToken),
      data: { checks: { fit: true, margins: true, shade: true, occlusion: true, surface: true, documentation: true }, note: 'Remake passed final QC.' },
    });
    expect(remakeQc.status()).toBe(200);
    expect((await remakeQc.json()).data.status).toBe('ready');

    const remakePickup = await api.post(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/shipment`, {
      headers: auth(dentalLabOwnerToken),
      data: { method: 'PICKUP', note: 'Corrected case is ready for the second pickup.' },
    });
    expect(remakePickup.status()).toBe(201);
    expect((await remakePickup.json()).data.shipment.status).toBe('ready_for_pickup');

    const remakeDelivery = await api.post(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/shipment/delivery-confirmation`, {
      headers: auth(dentalLabOwnerToken),
      data: {
        proofUrl: 'https://proof.example/receipts/partner-003-remake',
        recipientName: 'Clinic Reception',
        note: 'Corrected case received by clinic.',
      },
    });
    expect(remakeDelivery.status()).toBe(200);
    const remakeDeliveryBody = (await remakeDelivery.json()).data;
    expect(remakeDeliveryBody.order.status).toBe('delivered');

    const finalClinicAcceptance = await api.post(`${BASE}/api/lab-orders/${unrelatedOrder.id}/acceptance`, {
      headers: auth(ownerToken),
      data: { note: 'После переделки посадка, окклюзия и оттенок приняты врачом.' },
    });
    expect(finalClinicAcceptance.status()).toBe(200);
    const finalAcceptanceBody = (await finalClinicAcceptance.json()).data;
    expect(finalAcceptanceBody.clinicAcceptance).toMatchObject({
      status: 'accepted',
      shipmentId: remakeDeliveryBody.shipment.id,
      note: 'После переделки посадка, окклюзия и оттенок приняты врачом.',
    });
    const finalAcceptanceRetry = await api.post(`${BASE}/api/lab-orders/${unrelatedOrder.id}/acceptance`, {
      headers: auth(ownerToken),
      data: { note: 'Idempotent retry after final remake acceptance.' },
    });
    expect(finalAcceptanceRetry.status()).toBe(200);
    expect((await finalAcceptanceRetry.json()).data.idempotent).toBe(true);

    const remakeLifecycle = await api.get(`${BASE}/api/lab-orders/platform/orders/${unrelatedOrder.id}/lifecycle`, { headers: auth(dentalLabOwnerToken) });
    expect(remakeLifecycle.status()).toBe(200);
    const remakeHistory = (await remakeLifecycle.json()).data;
    expect(remakeHistory.order.clinicAcceptance).toMatchObject({
      status: 'accepted',
      shipmentId: remakeDeliveryBody.shipment.id,
      note: 'После переделки посадка, окклюзия и оттенок приняты врачом.',
    });
    expect(remakeHistory.order.clinicAcceptanceHistory).toHaveLength(1);
    expect(remakeHistory.order.clinicAcceptanceHistory[0]).toMatchObject({
      shipmentId: pickupDeliveryBody.shipment.id,
      note: 'Первичная примерка подтверждена; требуется уточнить оттенок.',
    });
    expect(remakeHistory.events.some((event: any) => event.note === 'Клиника подтвердила приём доставленной работы.')).toBe(true);
    expect(remakeHistory.shipments).toHaveLength(2);
    expect(remakeHistory.shipmentEvents.map((event: any) => event.eventType)).toEqual([
      'READY_FOR_PICKUP', 'DELIVERED', 'READY_FOR_PICKUP', 'DELIVERED',
    ]);
  });

});
