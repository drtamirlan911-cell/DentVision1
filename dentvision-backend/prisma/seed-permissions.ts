import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../src/lib/permissions.js';
import { CLINIC_ROLE_DEFINITIONS } from '../src/lib/clinicRoleAccessRegistry.js';
import { PARTNER_ROLE_DEFINITIONS } from '../src/lib/roleAccessRegistry.js';
import { shouldSeedE2EFixtures } from '../src/lib/e2eSeedPolicy.js';
import { ensureE2ELegalConsentFixtures } from './e2e-legal-consent.js';

const prisma = new PrismaClient();

const LEGACY_ROLES: { key: string; name: string; description: string; permissionKeys: string[] }[] = [
  { key: 'org_admin', name: 'Организация — администратор', description: 'Full access within one organization', permissionKeys: ROLE_PERMISSIONS['ADMIN'] },
  { key: 'nurse', name: 'Ассистент / Медсестра', description: 'Support clinical access', permissionKeys: ROLE_PERMISSIONS['ASSISTANT'] },
  { key: 'seller', name: 'Продавец (поставщик)', description: 'Supplier management access', permissionKeys: ['supplier.manage', 'shop.manage', 'shop.read', 'inventory.read'] },
  // Academy membership is not platform-wide registry governance. Reconciliation below removes any stale academy.manage grant from existing lecturer assignments.
  { key: 'lecturer', name: 'Лектор', description: 'Academy lecturer membership and read access; registry governance is reserved for SUPERADMIN', permissionKeys: ['academy.read'] },
  { key: 'academy_owner', name: 'Владелец академии', description: 'Owns one Academy workspace; management is checked against Academy.ownerId and active organization scope', permissionKeys: ['academy.read'] },
  { key: 'employer_owner', name: 'Работодатель — владелец', description: 'Owns employer workspace, vacancies and hiring pipeline', permissionKeys: [PERMISSIONS.JOBS_READ, PERMISSIONS.JOBS_WRITE, PERMISSIONS.JOBS_MANAGE] },
  { key: 'employer_recruiter', name: 'Работодатель — рекрутер', description: 'Manages assigned vacancies and candidate pipeline within the employer workspace', permissionKeys: [PERMISSIONS.JOBS_READ, PERMISSIONS.JOBS_WRITE] },
  { key: 'employer_viewer', name: 'Работодатель — наблюдатель', description: 'Read-only access to employer vacancies and hiring activity', permissionKeys: [PERMISSIONS.JOBS_READ] },
];

const CLINIC_ROLES = CLINIC_ROLE_DEFINITIONS.map((definition) => ({
  key: definition.key.toLowerCase(),
  name: definition.label,
  description: definition.description,
  permissionKeys: [...definition.permissions],
}));

const PARTNER_ROLES = PARTNER_ROLE_DEFINITIONS.map((definition) => ({
  key: definition.key.toLowerCase(),
  name: definition.label,
  description: definition.description,
  permissionKeys: [...definition.permissions],
}));

const ALL_PERMISSIONS: string[] = [
  ...new Set([
    ...Object.values(PERMISSIONS),
    ...Object.values(ROLE_PERMISSIONS).flat(),
    ...LEGACY_ROLES.flatMap((r) => r.permissionKeys),
    ...CLINIC_ROLES.flatMap((r) => r.permissionKeys),
    ...PARTNER_ROLES.flatMap((r) => r.permissionKeys),
  ]),
];
const permissionDomain = (key: string) => key.split('.')[0];

const CANONICAL_ROLES = Object.keys(ROLE_PERMISSIONS).map((role) => ({
  key: role.toLowerCase(),
  name: role,
  description: `System role: ${role}`,
  permissionKeys: ROLE_PERMISSIONS[role],
}));

const SUPERADMIN_ROLE = {
  key: 'superadmin',
  name: 'Суперадминистратор',
  description: 'Full platform access — all permissions',
  permissionKeys: ALL_PERMISSIONS,
};

const E2E_PARTNER_PASSWORD = 'Test1234!';

const E2E_PARTNER_FIXTURES = [
  { email: 'diagnostic-owner@test.com', organizationType: 'DIAGNOSTIC_CENTER', organizationName: 'E2E Diagnostic Center', role: 'diagnostic_owner' },
  { email: 'diagnostic-operator@test.com', organizationType: 'DIAGNOSTIC_CENTER', organizationName: 'E2E Diagnostic Center', role: 'diagnostic_operator' },
  { email: 'diagnostic-admin@test.com', organizationType: 'DIAGNOSTIC_CENTER', organizationName: 'E2E Diagnostic Center', role: 'diagnostic_admin', membershipRole: 'admin' },
  { email: 'diagnostic-manager@test.com', organizationType: 'DIAGNOSTIC_CENTER', organizationName: 'E2E Diagnostic Center', role: 'diagnostic_manager', membershipRole: 'manager' },
  { email: 'radiologist@test.com', organizationType: 'DIAGNOSTIC_CENTER', organizationName: 'E2E Diagnostic Center', role: 'radiologist', membershipRole: 'radiologist' },
  { email: 'radiology-technician@test.com', organizationType: 'DIAGNOSTIC_CENTER', organizationName: 'E2E Diagnostic Center', role: 'radiology_technician', membershipRole: 'operator' },
  { email: 'diagnostic-reception@test.com', organizationType: 'DIAGNOSTIC_CENTER', organizationName: 'E2E Diagnostic Center', role: 'diagnostic_reception', membershipRole: 'operator' },
  { email: 'diagnostic-finance@test.com', organizationType: 'DIAGNOSTIC_CENTER', organizationName: 'E2E Diagnostic Center', role: 'diagnostic_finance', membershipRole: 'operator' },
  { email: 'diagnostic-quality@test.com', organizationType: 'DIAGNOSTIC_CENTER', organizationName: 'E2E Diagnostic Center', role: 'diagnostic_quality', membershipRole: 'operator' },
  { email: 'medical-lab-owner@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Medical Laboratory', laboratoryType: 'MEDICAL_LAB', role: 'medical_lab_owner' },
  { email: 'medical-lab-tech@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Medical Laboratory', laboratoryType: 'MEDICAL_LAB', role: 'medical_lab_technician' },
  { email: 'medical-lab-admin@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Medical Laboratory', laboratoryType: 'MEDICAL_LAB', role: 'medical_lab_admin', membershipRole: 'medical_lab_admin' },
  { email: 'medical-lab-manager@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Medical Laboratory', laboratoryType: 'MEDICAL_LAB', role: 'medical_lab_manager', membershipRole: 'medical_lab_manager' },
  { email: 'medical-lab-reception@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Medical Laboratory', laboratoryType: 'MEDICAL_LAB', role: 'medical_lab_reception', membershipRole: 'medical_lab_reception' },
  { email: 'medical-lab-validator@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Medical Laboratory', laboratoryType: 'MEDICAL_LAB', role: 'medical_lab_validator', membershipRole: 'medical_lab_validator' },
  { email: 'medical-lab-doctor@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Medical Laboratory', laboratoryType: 'MEDICAL_LAB', role: 'medical_lab_doctor', membershipRole: 'medical_lab_doctor' },
  { email: 'medical-lab-finance@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Medical Laboratory', laboratoryType: 'MEDICAL_LAB', role: 'medical_lab_finance', membershipRole: 'medical_lab_finance' },
  { email: 'medical-lab-quality@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Medical Laboratory', laboratoryType: 'MEDICAL_LAB', role: 'medical_lab_quality', membershipRole: 'medical_lab_quality' },
  { email: 'dental-lab-owner@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Dental Laboratory', laboratoryType: 'DENTAL_LAB', role: 'dental_lab_owner' },
  { email: 'dental-technician@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Dental Laboratory', laboratoryType: 'DENTAL_LAB', role: 'dental_technician' },
  { email: 'dental-lab-admin@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Dental Laboratory', laboratoryType: 'DENTAL_LAB', role: 'dental_lab_admin', membershipRole: 'admin' },
  { email: 'dental-lab-manager@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Dental Laboratory', laboratoryType: 'DENTAL_LAB', role: 'dental_lab_manager', membershipRole: 'manager' },
  { email: 'lab-coordinator@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Dental Laboratory', laboratoryType: 'DENTAL_LAB', role: 'lab_coordinator', membershipRole: 'lab_coordinator' },
  { email: 'cad-designer@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Dental Laboratory', laboratoryType: 'DENTAL_LAB', role: 'cad_designer', membershipRole: 'cad_designer' },
  { email: 'ceramist@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Dental Laboratory', laboratoryType: 'DENTAL_LAB', role: 'ceramist', membershipRole: 'ceramist' },
  { email: 'orthodontic-technician@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Dental Laboratory', laboratoryType: 'DENTAL_LAB', role: 'orthodontic_technician', membershipRole: 'orthodontic_technician' },
  { email: 'qc-specialist@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Dental Laboratory', laboratoryType: 'DENTAL_LAB', role: 'qc_specialist', membershipRole: 'qc_specialist' },
  { email: 'lab-finance@test.com', organizationType: 'LABORATORY', organizationName: 'E2E Dental Laboratory', laboratoryType: 'DENTAL_LAB', role: 'lab_finance', membershipRole: 'lab_finance' },
  { email: 'lecturer@test.com', organizationType: 'ACADEMY', organizationName: 'E2E Academy', role: 'lecturer' },
  { email: 'academy-owner@test.com', organizationType: 'ACADEMY', organizationName: 'E2E Academy', role: 'academy_owner' },
  { email: 'supplier-owner@test.com', organizationType: 'SUPPLIER_COMPANY', organizationName: 'E2E Supplier', role: 'seller', supplierMemberRole: 'owner' },
  { email: 'supplier-manager@test.com', organizationType: 'SUPPLIER_COMPANY', organizationName: 'E2E Supplier', role: 'seller', supplierMemberRole: 'manager' },
  { email: 'supplier-seller@test.com', organizationType: 'SUPPLIER_COMPANY', organizationName: 'E2E Supplier', role: 'seller', supplierMemberRole: 'seller' },
  { email: 'employer-owner@test.com', organizationType: 'EMPLOYER', organizationName: 'E2E Employer', role: 'employer_owner' },
  { email: 'employer-recruiter@test.com', organizationType: 'EMPLOYER', organizationName: 'E2E Employer', role: 'employer_recruiter' },
  { email: 'employer-viewer@test.com', organizationType: 'EMPLOYER', organizationName: 'E2E Employer', role: 'employer_viewer' },
] as const;

async function seedE2EPartnerFixtures() {
  for (const fixture of E2E_PARTNER_FIXTURES) {
    // Keep the fixture self-healing: a missing user must never silently skip
    // the canonical Person/PersonRole graph and leave /api/iam/me/contexts empty.
    const password = await bcrypt.hash(E2E_PARTNER_PASSWORD, 10);
    const user = await prisma.user.upsert({
      where: { email: fixture.email },
      update: { password, role: 'STUDENT' },
      create: {
        id: randomUUID(),
        email: fixture.email,
        password,
        firstName: fixture.email.split('@')[0],
        lastName: 'E2E',
        role: 'STUDENT',
      },
      select: { id: true },
    });

    const laboratoryType = fixture.organizationType === 'LABORATORY'
      ? ('laboratoryType' in fixture ? fixture.laboratoryType : null)
      : null;
    if (fixture.organizationType === 'LABORATORY' && !laboratoryType) {
      throw new Error(`[E2E] Explicit laboratoryType is required for ${fixture.email}`);
    }
    const organizationSettings = laboratoryType
      ? { laboratoryType, selfServiceType: laboratoryType === 'DENTAL_LAB' ? 'dental_lab' : 'medical_lab' }
      : undefined;
    const organization = await prisma.organization.upsert({
      where: { id: (await prisma.organization.findFirst({ where: { type: fixture.organizationType, name: fixture.organizationName }, select: { id: true } }))?.id || randomUUID() },
      update: {
        type: fixture.organizationType,
        name: fixture.organizationName,
        ...(organizationSettings ? { settings: organizationSettings } : {}),
      },
      create: {
        id: randomUUID(),
        name: fixture.organizationName,
        type: fixture.organizationType,
        originalType: 'E2E',
        ...(organizationSettings ? { settings: organizationSettings } : {}),
      },
    });

    const person = await prisma.person.upsert({
      where: { userId_organizationId: { userId: user.id, organizationId: organization.id } },
      update: { fullName: fixture.email, personType: 'STAFF', email: fixture.email },
      create: {
        id: randomUUID(),
        fullName: fixture.email,
        personType: 'STAFF',
        organizationId: organization.id,
        userId: user.id,
        email: fixture.email,
      },
    });

    const role = await prisma.role.findUniqueOrThrow({ where: { key: fixture.role } });
    const scopeKey = `organization:${organization.id}`;
    await prisma.personRole.upsert({
      where: { personId_roleId_scopeKey: { personId: person.id, roleId: role.id, scopeKey } },
      update: { scopeType: 'organization', scopeId: organization.id },
      create: { id: randomUUID(), personId: person.id, roleId: role.id, scopeType: 'organization', scopeId: organization.id, scopeKey },
    });

    const verified = await prisma.personRole.findFirst({
      where: { personId: person.id, roleId: role.id, scopeType: 'organization', scopeId: organization.id, scopeKey },
      select: { id: true },
    });
    if (!verified) throw new Error(`E2E partner PersonRole was not persisted for ${fixture.email}`);

    // Keep the canonical Organization context and the legacy partner tables
    // in sync. Partner workspaces still resolve their operational scope from
    // DiagnosticCenterMember/LaboratoryMember, so the E2E identity must have
    // a real partner record instead of only a PersonRole.
    if (fixture.organizationType === 'DIAGNOSTIC_CENTER') {
      const center = await prisma.diagnosticCenter.findFirst({ where: { name: fixture.organizationName } });
      const diagnosticCenter = center ?? await prisma.diagnosticCenter.create({
        data: { id: randomUUID(), name: fixture.organizationName, city: 'Алматы', active: true },
      });
      await prisma.organization.update({ where: { id: organization.id }, data: { originalType: 'DiagnosticCenter', originalId: diagnosticCenter.id } });
      const diagnosticMembershipRole = ('membershipRole' in fixture ? fixture.membershipRole : null)
        || (fixture.role === 'diagnostic_owner' || fixture.role === 'diagnostic_admin' ? 'admin' : 'operator');
      await prisma.diagnosticCenterMember.upsert({
        where: { centerId_userId: { centerId: diagnosticCenter.id, userId: user.id } },
        update: { role: diagnosticMembershipRole },
        create: { id: randomUUID(), centerId: diagnosticCenter.id, userId: user.id, role: diagnosticMembershipRole },
      });
      if (fixture.role === 'radiologist') {
        await prisma.radiologist.upsert({
          where: { centerId_userId: { centerId: diagnosticCenter.id, userId: user.id } },
          update: { active: true },
          create: { centerId: diagnosticCenter.id, userId: user.id, specialty: 'Diagnostic imaging' },
        });
      }
    }

    if (fixture.organizationType === 'LABORATORY') {
      const lab = await prisma.laboratory.findFirst({ where: { name: fixture.organizationName } });
      const laboratory = lab ?? await prisma.laboratory.create({
        data: { id: randomUUID(), name: fixture.organizationName, city: 'Алматы', active: true },
      });
      await prisma.organization.update({ where: { id: organization.id }, data: { originalType: 'Laboratory', originalId: laboratory.id } });
      const laboratoryMembershipRole = ('membershipRole' in fixture ? fixture.membershipRole : null)
        || (fixture.role.endsWith('_owner') ? 'admin' : 'technician');
      await prisma.laboratoryMember.upsert({
        where: { labId_userId: { labId: laboratory.id, userId: user.id } },
        update: { role: laboratoryMembershipRole },
        create: { id: randomUUID(), labId: laboratory.id, userId: user.id, role: laboratoryMembershipRole },
      });
    }

    if (fixture.organizationType === 'SUPPLIER_COMPANY') {
      const existingSupplier = await prisma.supplier.findFirst({ where: { name: fixture.organizationName } });
      const supplier = existingSupplier ?? await prisma.supplier.create({
        data: { id: randomUUID(), name: fixture.organizationName, kind: 'SUPPLIER' },
      });
      await prisma.organization.update({
        where: { id: organization.id },
        data: {
          type: 'SUPPLIER_COMPANY',
          originalType: 'Supplier',
          originalId: supplier.id,
          settings: {
            lifecycle: 'PENDING_VERIFICATION',
            verification: 'PENDING',
            ecosystemVisible: false,
            legal: { status: 'PENDING' },
            selfServiceType: 'supplier',
          },
        },
      });
      const supplierMemberRole = 'supplierMemberRole' in fixture ? fixture.supplierMemberRole : 'owner';
      await prisma.supplierMember.upsert({
        where: { userId_supplierId: { userId: user.id, supplierId: supplier.id } },
        update: { role: supplierMemberRole },
        create: { id: randomUUID(), userId: user.id, supplierId: supplier.id, role: supplierMemberRole },
      });
    }

    if (fixture.organizationType === 'EMPLOYER') {
      await prisma.organization.update({
        where: { id: organization.id },
        data: {
          type: 'EMPLOYER',
          originalType: 'JobEmployer',
          originalId: organization.id,
          settings: {
            lifecycle: 'PENDING_VERIFICATION',
            verification: 'PENDING',
            ecosystemVisible: false,
            legal: { status: 'PENDING' },
            selfServiceType: 'employer',
            hiringEnabled: false,
          },
        },
      });
    }

    // Branch-scoped partner roles need a real organization BranchMember.
    // The context API intentionally does not substitute the organization default
    // branch for an operator/technician; the isolated E2E fixture must model the
    // same explicit assignment a production manager would make.
    const partnerDefinition = PARTNER_ROLE_DEFINITIONS.find(
      (definition) => definition.key.toLowerCase() === fixture.role,
    );
    if (partnerDefinition?.defaultScope === 'BRANCH') {
      const branch = await prisma.branch.upsert({
        where: {
          organizationId_code: {
            organizationId: organization.id,
            code: 'E2E-PARTNER-MAIN',
          },
        },
        update: { name: `${fixture.organizationName} — Main`, active: true, isDefault: true },
        create: {
          id: randomUUID(),
          organizationId: organization.id,
          code: 'E2E-PARTNER-MAIN',
          name: `${fixture.organizationName} — Main`,
          active: true,
          isDefault: true,
        },
      });
      await prisma.branchMember.upsert({
        where: { personId_branchId: { personId: person.id, branchId: branch.id } },
        update: { active: true },
        create: { id: randomUUID(), personId: person.id, branchId: branch.id, active: true },
      });
    }

    if (fixture.organizationType === 'ACADEMY') {
      const academy = await prisma.academy.findFirst({ where: { name: fixture.organizationName } });
      const academyRecord = academy ?? await prisma.academy.create({
        data: { id: randomUUID(), name: fixture.organizationName, city: 'Алматы' },
      });
      await prisma.organization.update({
        where: { id: organization.id },
        data: { originalType: 'Academy', originalId: academyRecord.id },
      });
      if (fixture.role === 'academy_owner') {
        await prisma.academy.update({ where: { id: academyRecord.id }, data: { ownerId: user.id } });
        await prisma.person.update({
          where: { id: person.id },
          data: { personType: 'STAFF', originalType: 'AcademyOwner', originalId: academyRecord.id + ':' + user.id },
        });
      } else {
        const lecturer = await prisma.lecturer.upsert({
          where: { userId: user.id },
          update: { academyId: academyRecord.id },
          create: { id: randomUUID(), userId: user.id, academyId: academyRecord.id, level: 'new' },
        });
        await prisma.person.update({
          where: { id: person.id },
          data: { personType: 'LECTURER', originalType: 'Lecturer', originalId: lecturer.id },
        });
      }
    }

    const persistedUser = await prisma.user.findUnique({ where: { email: fixture.email }, select: { id: true } });
    const persistedPerson = await prisma.person.findFirst({
      where: { userId: user.id, organizationId: organization.id },
      select: { id: true },
    });
    const persistedPersonRole = await prisma.personRole.findFirst({
      where: { personId: person.id, roleId: role.id, scopeType: 'organization', scopeId: organization.id, scopeKey },
      select: { id: true },
    });
    const persistedMembership = fixture.organizationType === 'DIAGNOSTIC_CENTER'
      ? await prisma.diagnosticCenterMember.findFirst({ where: { userId: user.id }, select: { id: true } })
      : fixture.organizationType === 'LABORATORY'
        ? await prisma.laboratoryMember.findFirst({ where: { userId: user.id }, select: { id: true } })
        : fixture.organizationType === 'SUPPLIER_COMPANY'
          ? await prisma.supplierMember.findFirst({ where: { userId: user.id }, select: { id: true } })
          : fixture.organizationType === 'EMPLOYER'
            ? await prisma.organization.findFirst({ where: { id: organization.id, type: 'EMPLOYER' }, select: { id: true } })
            : fixture.organizationType === 'ACADEMY' && fixture.role === 'academy_owner'
              ? await prisma.academy.findFirst({ where: { name: fixture.organizationName, ownerId: user.id }, select: { id: true } })
              : await prisma.lecturer.findFirst({ where: { userId: user.id, academyId: organization.originalId || undefined }, select: { id: true } });
    if (!persistedUser || !persistedPerson || !persistedPersonRole || !persistedMembership) {
      throw new Error(`E2E partner graph incomplete for ${fixture.email}: user=${Boolean(persistedUser)} person=${Boolean(persistedPerson)} personRole=${Boolean(persistedPersonRole)} membership=${Boolean(persistedMembership)}`);
    }
    const canonicalVerification = await prisma.personRole.findFirst({
      where: {
        personId: person.id,
        roleId: role.id,
        scopeType: 'organization',
        scopeId: organization.id,
        scopeKey,
      },
      select: { id: true },
    });
    if (!canonicalVerification) {
      throw new Error(`Canonical partner PersonRole verification failed for ${fixture.email}: organization=${organization.id} role=${fixture.role}`);
    }

    console.log(`  ✓ partner ${fixture.email} -> ${fixture.role} -> organization:${organization.id}`);


  }
}

// E2E-only compatibility: RECEPTIONIST is represented by the canonical
// organization-scoped Role/PersonRole graph, not the legacy UserRole enum.
const E2E_CLINIC_ROLE_OVERRIDES: Readonly<Record<string, string>> = {
  'receptionist-a@test.com': 'receptionist',
};

function resolveClinicRoleKey(role: string | null | undefined): string | null {
  const normalized = String(role || '').trim().toUpperCase();
  const aliases: Record<string, string> = {
    OWNER: 'owner',
    ADMIN: 'admin',
    MANAGER: 'manager',
    DOCTOR: 'doctor',
    ASSISTANT: 'assistant',
    RECEPTIONIST: 'receptionist',
    RECEPTION: 'receptionist',
    CASHIER: 'cashier',
    ACCOUNTANT: 'accountant',
    LAB: 'lab',
  };
  return aliases[normalized] ?? null;
}

async function seedE2EClinicCanonicalContexts() {
  const clinicMembers = await prisma.clinicMember.findMany({
    include: {
      user: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
      clinic: { select: { id: true, name: true, address: true, phone: true, logo: true, city: true } },
    },
  });

  for (const member of clinicMembers) {
    const organization = await prisma.organization.upsert({
      where: { originalType_originalId: { originalType: 'Clinic', originalId: member.clinicId } },
      update: {
        name: member.clinic.name,
        type: 'CLINIC',
        address: member.clinic.address || undefined,
        phone: member.clinic.phone || undefined,
        logo: member.clinic.logo || undefined,
        contacts: member.clinic.city ? { city: member.clinic.city } : undefined,
      },
      create: {
        id: randomUUID(),
        name: member.clinic.name,
        type: 'CLINIC',
        address: member.clinic.address || undefined,
        phone: member.clinic.phone || undefined,
        logo: member.clinic.logo || undefined,
        contacts: member.clinic.city ? { city: member.clinic.city } : undefined,
        originalType: 'Clinic',
        originalId: member.clinicId,
      },
    });

    const person = await prisma.person.upsert({
      where: { userId_organizationId: { userId: member.userId, organizationId: organization.id } },
      update: {
        fullName: [member.user.firstName, member.user.lastName].filter(Boolean).join(' ') || member.user.email,
        email: member.user.email,
        personType: 'DOCTOR',
      },
      create: {
        id: randomUUID(),
        fullName: [member.user.firstName, member.user.lastName].filter(Boolean).join(' ') || member.user.email,
        email: member.user.email,
        personType: 'DOCTOR',
        organizationId: organization.id,
        userId: member.userId,
        originalType: 'ClinicMember',
        originalId: member.id,
      },
    });

    const roleKey = E2E_CLINIC_ROLE_OVERRIDES[member.user.email]
      ?? resolveClinicRoleKey(member.role);
    if (!roleKey) {
      console.warn('  ⚠ canonical clinic role not recognized for ' + member.user.email + '; skipping');
      continue;
    }

    const role = await prisma.role.findUnique({ where: { key: roleKey } });
    if (!role) {
      console.warn('  ⚠ canonical clinic Role ' + roleKey + ' is missing for ' + member.user.email + '; skipping');
      continue;
    }

    const scopeKey = 'organization:' + organization.id;
    await prisma.personRole.upsert({
      where: { personId_roleId_scopeKey: { personId: person.id, roleId: role.id, scopeKey } },
      update: { scopeType: 'organization', scopeId: organization.id },
      create: {
        id: randomUUID(),
        personId: person.id,
        roleId: role.id,
        scopeType: 'organization',
        scopeId: organization.id,
        scopeKey,
      },
    });

    // E2E clinic contexts must mirror the production branch-assignment
    // invariant: every legacy ClinicMember assignment for a canonical Person
    // is represented by the same active/inactive BranchMember row. This keeps
    // clinical browser workflows on the unified IAM path instead of silently
    // depending on a partially populated legacy fixture.
    if (member.branchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: member.branchId, clinicId: member.clinicId },
        select: { id: true, organizationId: true, active: true },
      });
      if (!branch) {
        throw new Error(`E2E clinic branch assignment references a missing or foreign branch for ${member.user.email}`);
      }
      if (branch.organizationId && branch.organizationId !== organization.id) {
        throw new Error(`E2E clinic branch belongs to a different organization for ${member.user.email}`);
      }
      // E2E branches are initially created by the legacy clinic fixture. Once
      // the canonical Clinic Organization exists, attach the branch to it as
      // well as keeping clinicId for domain compatibility. BranchMember alone
      // is insufficient: resolveOrganizationBranches queries organizationId.
      if (!branch.organizationId) {
        await prisma.branch.update({
          where: { id: branch.id },
          data: { organizationId: organization.id },
        });
      }
      const canonicalBranch = await prisma.branch.findFirst({
        where: {
          id: branch.id,
          clinicId: member.clinicId,
          organizationId: organization.id,
          active: true,
        },
        select: { id: true, active: true },
      });
      if (!canonicalBranch) {
        throw new Error(`E2E clinic branch was not attached to the canonical organization for ${member.user.email}`);
      }
      await prisma.branchMember.upsert({
        where: { personId_branchId: { personId: person.id, branchId: canonicalBranch.id } },
        create: { id: randomUUID(), personId: person.id, branchId: canonicalBranch.id, active: true },
        update: { active: true },
      });
    }

    const persisted = await prisma.personRole.findFirst({
      where: {
        personId: person.id,
        roleId: role.id,
        scopeType: 'organization',
        scopeId: organization.id,
        scopeKey,
      },
      select: { id: true },
    });
    if (!persisted) {
      throw new Error('Canonical clinic PersonRole verification failed for ' + member.user.email);
    }

    console.log('  ✓ clinic ' + member.user.email + ' -> ' + roleKey + ' -> organization:' + organization.id);
  }
}

async function seedE2EClinicAccountantContext() {
  const user = await prisma.user.findUnique({
    where: { email: 'accountant-a@test.com' },
    select: { id: true, email: true, firstName: true, lastName: true },
  });
  if (!user) throw new Error('E2E accountant user is missing; run seed-e2e.ts first.');

  const member = await prisma.clinicMember.findFirst({
    where: { userId: user.id },
    include: { clinic: { select: { id: true, name: true } } },
  });
  if (!member) throw new Error('E2E accountant clinic membership is missing.');

  const organization = await prisma.organization.upsert({
    where: { originalType_originalId: { originalType: 'Clinic', originalId: member.clinicId } },
    update: { name: member.clinic.name, type: 'CLINIC' },
    create: {
      id: randomUUID(),
      name: member.clinic.name,
      type: 'CLINIC',
      originalType: 'Clinic',
      originalId: member.clinicId,
    },
  });

  const person = await prisma.person.upsert({
    where: { userId_organizationId: { userId: user.id, organizationId: organization.id } },
    update: {
      fullName: 'Accountant ClinicA',
      email: user.email,
      personType: 'STAFF',
    },
    create: {
      id: randomUUID(),
      fullName: 'Accountant ClinicA',
      email: user.email,
      personType: 'STAFF',
      organizationId: organization.id,
      userId: user.id,
      originalType: 'ClinicMember',
      originalId: member.id,
    },
  });

  const role = await prisma.role.findUnique({ where: { key: 'accountant' }, select: { id: true } });
  if (!role) throw new Error('Canonical accountant role is missing; seed clinic roles first.');

  const scopeKey = 'organization:' + organization.id;
  await prisma.personRole.upsert({
    where: { personId_roleId_scopeKey: { personId: person.id, roleId: role.id, scopeKey } },
    update: { scopeType: 'organization', scopeId: organization.id },
    create: {
      id: randomUUID(),
      personId: person.id,
      roleId: role.id,
      scopeType: 'organization',
      scopeId: organization.id,
      scopeKey,
    },
  });

  const persisted = await prisma.personRole.findFirst({
    where: {
      personId: person.id,
      roleId: role.id,
      scopeType: 'organization',
      scopeId: organization.id,
      scopeKey,
    },
    select: { id: true },
  });
  if (!persisted) throw new Error('Canonical accountant PersonRole verification failed.');

  console.log('  ✓ clinic ' + user.email + ' -> accountant -> organization:' + organization.id);
}

export async function seedPermissions() {
  console.log('[SEED] Seeding permissions...');

  for (const key of ALL_PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key },
      update: { name: key, domain: permissionDomain(key) },
      create: { key, name: key, domain: permissionDomain(key) },
    });
  }
  console.log(`  ✓ ${ALL_PERMISSIONS.length} permissions`);

  console.log('[SEED] Seeding roles...');
  for (const r of [...CANONICAL_ROLES, SUPERADMIN_ROLE, ...LEGACY_ROLES, ...CLINIC_ROLES, ...PARTNER_ROLES]) {
    const role = await prisma.role.upsert({
      where: { key: r.key },
      update: { name: r.name, description: r.description, isSystem: true },
      create: { key: r.key, name: r.name, description: r.description, isSystem: true },
    });

    const perms = await prisma.permission.findMany({
      where: { key: { in: r.permissionKeys } },
      select: { id: true },
    });

    // Reconcile by primary-key IDs rather than a relation-filtered
    // NOT IN query. Production can accumulate a large role_permissions table;
    // the composite PK (roleId, permissionId) makes these explicit ID lookups
    // predictable and avoids a long table scan during every Render rollout.
    const desiredPermissionIds = new Set(perms.map((perm) => perm.id));
    const existing = await prisma.rolePermission.findMany({
      where: { roleId: role.id },
      select: { permissionId: true },
    });
    const stalePermissionIds = existing
      .map((row) => row.permissionId)
      .filter((permissionId) => !desiredPermissionIds.has(permissionId));

    if (stalePermissionIds.length) {
      await prisma.rolePermission.deleteMany({
        where: { roleId: role.id, permissionId: { in: stalePermissionIds } },
      });
    }

    const existingPermissionIds = new Set(existing.map((row) => row.permissionId));
    const missing = perms.filter((perm) => !existingPermissionIds.has(perm.id));
    if (missing.length) {
      await prisma.rolePermission.createMany({
        data: missing.map((perm) => ({ roleId: role.id, permissionId: perm.id })),
        skipDuplicates: true,
      });
    }
    console.log(`  ✓ ${r.key} — ${perms.length} permissions`);
  }

  // E2E identities and organizations belong only to isolated test databases.
  // Production must never acquire test users or synthetic partner organizations.
  if (shouldSeedE2EFixtures(process.env.NODE_ENV, process.env.SEED_E2E_FIXTURES)) {
    await seedE2EClinicCanonicalContexts();
    await seedE2EClinicAccountantContext();
    await seedE2EPartnerFixtures();

    // Partner fixtures are created after seed-e2e.ts runs. Reconcile their
    // click-wrap evidence here so every generated diagnostic/lab/dental-lab/
    // supplier/academy identity passes the same legal gate as the core users.
    const partnerFixtureUsers = await prisma.user.findMany({
      where: { email: { in: E2E_PARTNER_FIXTURES.map((fixture) => fixture.email) } },
      select: { id: true, email: true, role: true },
    });
    const e2eSuperadmin = await prisma.user.findFirst({
      where: { email: 'superadmin@test.com', role: 'SUPERADMIN' },
      select: { id: true, email: true, role: true },
    });
    if (!e2eSuperadmin) throw new Error('[SEED] E2E superadmin is required to attribute synthetic consent fixtures.');
    const consentFixtureUsers = [e2eSuperadmin, ...partnerFixtureUsers].map((user) => ({
      ...user,
      clinicId: null,
    }));
    await ensureE2ELegalConsentFixtures(prisma, consentFixtureUsers);
  } else {
    console.log('[SEED] Skipping E2E clinic/partner fixtures outside an explicit test seed.');
  }
}

async function main() {
  await seedPermissions();
  console.log('[SEED] Permissions seeding complete.');
}

main()
  .catch((e) => {
    console.error('[SEED] Failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
