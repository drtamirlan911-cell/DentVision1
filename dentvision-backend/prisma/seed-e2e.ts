/** E2E identities and deterministic fixtures. Test-only. */
import { PrismaClient, type UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { CONSENT_LEGAL_TEMPLATE_TYPES, inspectLegalConsentDocument } from '../src/modules/compliance/consentDocuments.service.js';

const prisma = new PrismaClient();
export const E2E_PASSWORD = ['Test', '1234!'].join('');
export const E2E_CLINIC_A = 'E2E Clinic A';
export const E2E_CLINIC_B = 'E2E Clinic B';

interface E2EUser {
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  clinic: 'A' | 'B' | null;
  consentPending?: boolean;
}

export const E2E_USERS: E2EUser[] = [
  { email: 'owner-a@test.com', firstName: 'Owner', lastName: 'ClinicA', role: 'OWNER', clinic: 'A' },
  // Isolated identity for first-run onboarding browser acceptance.
  { email: 'onboarding-owner@test.com', firstName: 'Onboarding', lastName: 'Owner', role: 'OWNER', clinic: 'A' },
  { email: 'admin-a@test.com', firstName: 'Admin', lastName: 'ClinicA', role: 'ADMIN', clinic: 'A' },
  { email: 'doctor-a@test.com', firstName: 'Doctor', lastName: 'ClinicA', role: 'DOCTOR', clinic: 'A' },
  { email: 'assistant-a@test.com', firstName: 'Assistant', lastName: 'ClinicA', role: 'ASSISTANT', clinic: 'A' },
  // RECEPTIONIST is a canonical organization-scoped PersonRole, not a global UserRole.
  // Keep the legacy login identity as ASSISTANT and seed the precise scoped role below.
  { email: 'receptionist-a@test.com', firstName: 'Receptionist', lastName: 'ClinicA', role: 'ASSISTANT', clinic: 'A' },
  { email: 'manager-a@test.com', firstName: 'Manager', lastName: 'ClinicA', role: 'MANAGER', clinic: 'A' },
  { email: 'owner-b@test.com', firstName: 'Owner', lastName: 'ClinicB', role: 'OWNER', clinic: 'B' },
  { email: 'doctor-b@test.com', firstName: 'Doctor', lastName: 'ClinicB', role: 'DOCTOR', clinic: 'B' },
  { email: 'regular@test.com', firstName: 'Regular', lastName: 'User', role: 'STUDENT', clinic: null },
  { email: 'legal-pending@test.com', firstName: 'Legal', lastName: 'Pending', role: 'STUDENT', clinic: null, consentPending: true },
  { email: 'patient@dentvision.kz', firstName: 'Иван', lastName: 'Петров', role: 'PATIENT', clinic: null },
  { email: 'diagnostic-owner@test.com', firstName: 'Диагностический', lastName: 'Владелец', role: 'STUDENT', clinic: null },
  { email: 'diagnostic-operator@test.com', firstName: 'Диагностический', lastName: 'Оператор', role: 'STUDENT', clinic: null },
  { email: 'medical-lab-owner@test.com', firstName: 'Медицинская', lastName: 'Лаборатория', role: 'STUDENT', clinic: null },
  { email: 'medical-lab-tech@test.com', firstName: 'Медицинский', lastName: 'Лаборант', role: 'STUDENT', clinic: null },
  { email: 'dental-lab-owner@test.com', firstName: 'Зуботехническая', lastName: 'Лаборатория', role: 'STUDENT', clinic: null },
  { email: 'dental-technician@test.com', firstName: 'Зубной', lastName: 'Техник', role: 'STUDENT', clinic: null },
  { email: 'superadmin@test.com', firstName: 'E2E', lastName: 'Superadmin', role: 'SUPERADMIN', clinic: null },
  { email: 'platform-owner@test.com', firstName: 'E2E', lastName: 'PlatformOwner', role: 'PLATFORM_OWNER', clinic: null },
  { email: 'support@test.com', firstName: 'E2E', lastName: 'Support', role: 'SUPPORT', clinic: null },
  { email: 'cashier-a@test.com', firstName: 'Cashier', lastName: 'ClinicA', role: 'CASHIER', clinic: 'A' },
  // ACCOUNTANT is an organization-scoped PersonRole, not a global UserRole.
  { email: 'accountant-a@test.com', firstName: 'Accountant', lastName: 'ClinicA', role: 'STUDENT', clinic: 'A' },
  { email: 'lab-a@test.com', firstName: 'Lab', lastName: 'ClinicA', role: 'LAB', clinic: 'A' },
];

const E2E_PRODUCTS = [
  { name: 'E2E Oral Care Starter Kit', price: 5_900, stock: 10_000, category: 'consumables', audiences: ['GENERAL'] },
  { name: 'E2E Композит Filtek Z250', price: 18_000, stock: 10_000, category: 'materials', audiences: ['PROFESSIONAL'] },
  { name: 'E2E Боры алмазные, набор', price: 6_500, stock: 10_000, category: 'instruments', audiences: ['PROFESSIONAL'] },
  { name: 'E2E Перчатки нитриловые M', price: 4_200, stock: 10_000, category: 'consumables', audiences: ['PROFESSIONAL'] },
];

async function ensureE2ESupplier() {
  const existing = await prisma.supplier.findFirst({ where: { name: 'E2E Verified Supplier' } });
  if (existing) {
    if (existing.status !== 'verified') {
      return prisma.supplier.update({ where: { id: existing.id }, data: { status: 'verified' } });
    }
    return existing;
  }

  return prisma.supplier.create({
    data: {
      id: randomUUID(),
      name: 'E2E Verified Supplier',
      kind: 'SUPPLIER',
      status: 'verified',
      commissionRate: 800,
      isActive: true,
      email: 'e2e-supplier@test.dentvision',
      city: 'Алматы',
      description: 'Verified supplier used only by deterministic E2E fixtures',
    },
  });
}

async function upsertProducts() {
  const supplier = await ensureE2ESupplier();

  for (const p of E2E_PRODUCTS) {
    const existing = await prisma.product.findFirst({ where: { name: p.name } });
    const tags = p.audiences.map((audience) => `audience:${audience}`);
    if (existing) {
      await prisma.product.update({
        where: { id: existing.id },
        data: { stock: p.stock, price: p.price, supplierId: supplier.id, isActive: true, tags },
      });
      continue;
    }
    await prisma.product.create({
      data: {
        id: randomUUID(),
        name: p.name,
        price: p.price,
        stock: p.stock,
        category: p.category,
        currency: 'KZT',
        description: 'Тестовая позиция каталога для сквозных сценариев',
        supplierId: supplier.id,
        isActive: true,
        tags,
      },
    });
  }
}

async function upsertAcademyFixtures() {
  const fixtures = [
    {
      id: 'e2e',
      title: 'E2E General Academy Course',
      audience: 'GENERAL',
      description: 'General-audience deterministic E2E Academy fixture used by the role route matrix',
    },
    {
      title: 'E2E Professional Dentistry Course',
      audience: 'PROFESSIONAL',
      description: 'Professional-only deterministic E2E Academy fixture',
    },
    {
      title: 'E2E Patient Oral Health Course',
      audience: 'PATIENT',
      description: 'Patient-safe deterministic E2E Academy fixture',
    },
  ];

  for (const fixture of fixtures) {
    const existing = await prisma.course.findFirst({ where: { title: fixture.title } });
    if (existing) {
      await prisma.course.update({
        where: { id: existing.id },
        data: {
          description: fixture.description,
          format: 'course',
          price: 0,
          meta: { audiences: [fixture.audience], tags: ['e2e'] },
        },
      });
      continue;
    }

    await prisma.course.create({
      data: {
        id: 'id' in fixture ? fixture.id : randomUUID(),
        title: fixture.title,
        description: fixture.description,
        author: 'DentVision E2E',
        price: 0,
        category: 'e2e',
        duration: '1 ч',
        format: 'course',
        meta: { audiences: [fixture.audience], tags: ['e2e'] },
      },
    });
  }
}

async function upsertClinic(name: string) {
  const existing = await prisma.clinic.findFirst({ where: { name } });
  if (existing) return existing;
  return prisma.clinic.create({ data: { id: randomUUID(), name, city: 'Алматы', plan: 'PRO', active: true } });
}

async function ensureSubscription(clinicId: string) {
  await prisma.subscription.upsert({
    where: { ownerType_ownerId: { ownerType: 'CLINIC', ownerId: clinicId } },
    create: { ownerType: 'CLINIC', ownerId: clinicId, plan: 'enterprise', status: 'active', periodEnd: null },
    update: { plan: 'enterprise', status: 'active', periodEnd: null },
  });
}

async function ensureAiEmployeeSchema() {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS ai_employee_tasks (
      id UUID PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      user_id TEXT,
      role VARCHAR(32) NOT NULL,
      employee_title VARCHAR(120) NOT NULL,
      title VARCHAR(240) NOT NULL,
      description TEXT,
      status VARCHAR(32) NOT NULL DEFAULT 'queued',
      risk VARCHAR(16) NOT NULL DEFAULT 'low',
      autonomy VARCHAR(32) NOT NULL,
      source_event_id TEXT,
      source_event_type VARCHAR(80),
      action VARCHAR(120),
      action_payload JSONB,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      result JSONB,
      error TEXT,
      due_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ
    )
  `);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS ai_employee_tasks_clinic_status_idx ON ai_employee_tasks (clinic_id, status, created_at DESC)`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS ai_employee_tasks_clinic_role_idx ON ai_employee_tasks (clinic_id, role, created_at DESC)`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS ai_employee_tasks_source_event_idx ON ai_employee_tasks (source_event_id)`);
  await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS ai_employee_tasks_event_action_role_uidx ON ai_employee_tasks (source_event_id, action, role) WHERE source_event_id IS NOT NULL AND action IS NOT NULL`);
}

async function ensureE2EPatientFixture(clinicId: string, patientUser: { id: string; email: string }) {
  const existing = await prisma.patient.findFirst({ where: { clinicId, userId: patientUser.id } });
  const patient = existing ?? await prisma.patient.create({
    data: {
      id: randomUUID(),
      clinicId,
      userId: patientUser.id,
      firstName: 'Иван',
      lastName: 'Петров',
      email: patientUser.email,
      phone: '+77001111111',
      gender: 'male',
      birthDate: new Date(1985, 5, 15),
      notes: 'Детерминированный E2E пациент DentVision',
    },
  });

  // Keep the deterministic portal patient on the same active default branch
  // used by owner-created patients and the clinic's seeded staff assignments.
  const defaultBranch = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM branches
    WHERE clinic_id = ${clinicId} AND active = true
    ORDER BY "isDefault" DESC, created_at ASC
    LIMIT 1
  `;
  if (!defaultBranch[0]?.id) {
    throw new Error(`[SEED:E2E] No active default branch exists for clinic ${clinicId}`);
  }
  await prisma.$executeRaw`
    UPDATE patients
    SET branch_id = ${defaultBranch[0].id}
    WHERE id = ${patient.id} AND "clinicId" = ${clinicId}
  `;

  const doctor = await prisma.user.findUnique({ where: { email: 'doctor-a@test.com' }, select: { id: true } });
  if (!doctor) return patient;

  const appointmentDate = new Date();
  appointmentDate.setHours(0, 0, 0, 0);
  await prisma.appointment.upsert({
    where: {
      clinicId_patientId_date_time: {
        clinicId,
        patientId: patient.id,
        date: appointmentDate,
        time: '11:30',
      },
    },
    update: {
      doctorId: doctor.id,
      branchId: defaultBranch[0].id,
      duration: 45,
      status: 'confirmed',
      type: 'Консультация',
      notes: 'E2E patient portal appointment',
    },
    create: {
      id: randomUUID(),
      clinicId,
      patientId: patient.id,
      doctorId: doctor.id,
      branchId: defaultBranch[0].id,
      date: appointmentDate,
      time: '11:30',
      duration: 45,
      status: 'confirmed',
      type: 'Консультация',
      notes: 'E2E patient portal appointment',
    },
  });

  if (!await prisma.visit.findFirst({ where: { patientId: patient.id } })) {
    await prisma.visit.create({
      data: {
        id: randomUUID(),
        patientId: patient.id,
        doctorId: doctor.id,
        date: new Date(Date.now() - 7 * 86400000),
        diagnosis: 'K02.1 Кариес дентина',
        complaints: 'E2E patient portal',
        notes: 'Детерминированный визит для patient portal',
      },
    });
  }

  return patient;
}

async function ensureE2EBranchContext(clinicId: string, code: string, name: string) {
  const existing = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM branches
    WHERE clinic_id = ${clinicId} AND code = ${code}
    LIMIT 1
  `;
  const branchId = existing[0]?.id ?? randomUUID();

  const defaultColumn = await prisma.$queryRaw<Array<{ exists: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'branches'
        AND column_name = 'isDefault'
    ) AS exists
  `;

  if (!existing[0]) {
    if (defaultColumn[0]?.exists) {
      await prisma.$executeRaw`
        INSERT INTO branches
          (id, clinic_id, code, name, active, "isDefault", created_at, updated_at)
        VALUES
          (${branchId}, ${clinicId}, ${code}, ${name}, true, true, NOW(), NOW())
      `;
    } else {
      await prisma.$executeRaw`
        INSERT INTO branches
          (id, clinic_id, code, name, active, created_at, updated_at)
        VALUES
          (${branchId}, ${clinicId}, ${code}, ${name}, true, NOW(), NOW())
      `;
    }
  } else {
    await prisma.$executeRaw`
      UPDATE branches
      SET name = ${name}, active = true, updated_at = NOW()
      WHERE id = ${branchId}
    `;
  }

  await prisma.$executeRaw`
    UPDATE clinic_members
    SET branch_id = ${branchId}
    WHERE "clinicId" = ${clinicId} AND branch_id IS NULL
  `;

  return branchId;
}

const E2E_LEGAL_FIXTURE_MARKER = 'DENTVISION E2E-ONLY LEGAL FIXTURE';

const E2E_REQUIRED_CONSENTS = [
  {
    type: 'terms_of_service',
    purposeCode: 'PLATFORM_TERMS',
    link: '/terms',
    title: 'E2E-only platform terms',
  },
  {
    type: 'privacy_policy',
    purposeCode: 'PRIVACY_DISCLOSURE',
    link: '/privacy',
    title: 'E2E-only privacy notice',
  },
  {
    type: 'data_processing',
    purposeCode: 'PATIENT_CLINICAL_DATA',
    link: '/data-processing',
    title: 'E2E-only patient data processing consent',
    patientOnly: true,
  },
] as const;

function e2eLegalFixtureContent(title: string): string {
  return [
    '---',
    'status: PUBLISHED',
    'requires_legal_review: false',
    'language: ru',
    '---',
    '',
    E2E_LEGAL_FIXTURE_MARKER,
    title,
    '',
    'This synthetic document exists only in a disposable, isolated automated-test database.',
    'It is not a real agreement, is not legal advice, does not describe production processing,',
    'and must never be copied to a production database or presented to a real customer.',
    'The fixture allows browser tests to exercise authenticated workspace journeys while',
    'the production legal templates remain unpublished until genuine legal approval.',
    'No real person, clinic, supplier, patient, payment, or medical record is covered by it.',
    'The test runner records a synthetic acceptance event for seeded E2E identities only.',
    '',
  ].join('\n');
}

/**
 * Only the isolated E2E runner can publish synthetic legal fixtures.
 * Production legal files and real-user consent state are never modified here.
 */
async function ensureE2ELegalConsentFixtures(
  users: Array<{ id: string; email: string; role: UserRole; clinicId: string | null; consentPending?: boolean }>,
) {
  if (!(process.env.DENTVISION_E2E_FIXTURES === '1' || process.env.SEED_E2E_FIXTURES === 'true') || process.env.NODE_ENV === 'production') {
    throw new Error('[SEED:E2E] Refusing synthetic legal fixtures outside explicit non-production E2E mode');
  }

  const administrator = users.find((user) => user.role === 'SUPERADMIN');
  if (!administrator) throw new Error('[SEED:E2E] A seeded SUPERADMIN is required to attribute E2E legal fixtures');

  const editions = new Map<string, { version: string; hash: string; locale: string }>();
  for (const fixture of E2E_REQUIRED_CONSENTS) {
    const templateType = CONSENT_LEGAL_TEMPLATE_TYPES[fixture.type];
    if (!templateType) throw new Error('[SEED:E2E] Missing legal template mapping for ' + fixture.type);

    let template = await prisma.legalTemplate.findFirst({
      where: { type: templateType as any },
      orderBy: { updatedAt: 'desc' },
    });
    if (!template) {
      template = await prisma.legalTemplate.create({
        data: {
          type: templateType as any,
          name: fixture.title,
          description: 'Disposable E2E-only fixture. Never publish to production.',
          blocks: [],
          variables: {},
          currentVersion: 0,
          createdBy: administrator.id,
        },
      });
    }

    let version = await prisma.legalTemplateVersion.findFirst({
      where: {
        templateId: template.id,
        status: 'PUBLISHED',
        content: { contains: E2E_LEGAL_FIXTURE_MARKER },
      },
      orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
    });

    if (!version) {
      const latest = await prisma.legalTemplateVersion.findFirst({
        where: { templateId: template.id },
        orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
        select: { version: true },
      });
      const nextVersion = (latest?.version || 0) + 1;
      version = await prisma.legalTemplateVersion.create({
        data: {
          templateId: template.id,
          version: nextVersion,
          content: e2eLegalFixtureContent(fixture.title),
          status: 'PUBLISHED',
          publishedAt: new Date(),
          approvedBy: administrator.id,
          createdBy: administrator.id,
          changelog: 'E2E fixture only; not a production legal publication',
        },
      });
      await prisma.legalTemplate.update({
        where: { id: template.id },
        data: { currentVersion: nextVersion },
      });
    }

    const readiness = inspectLegalConsentDocument(version.content);
    if (!readiness.ready || !readiness.sha256 || !readiness.locale) {
      throw new Error('[SEED:E2E] Synthetic legal fixture failed its publication checks: ' + fixture.type);
    }

    editions.set(fixture.type, {
      version: version.version + '.0',
      hash: readiness.sha256,
      locale: readiness.locale,
    });
  }

  for (const user of users) {
    if (user.consentPending) continue;
    for (const fixture of E2E_REQUIRED_CONSENTS) {
      if ('patientOnly' in fixture && fixture.patientOnly && user.role !== 'PATIENT') continue;
      const edition = editions.get(fixture.type);
      if (!edition) throw new Error('[SEED:E2E] Missing published E2E legal edition for ' + fixture.type);

      await prisma.$transaction(async (tx) => {
        await tx.consent.upsert({
          where: { userId_type: { userId: user.id, type: fixture.type } },
          create: {
            userId: user.id,
            type: fixture.type,
            version: edition.version,
            accepted: true,
          },
          update: {
            version: edition.version,
            accepted: true,
          },
        });

        const latestEvent = await tx.consentEvent.findFirst({
          where: { userId: user.id, type: fixture.type },
          orderBy: { eventSequence: 'desc' },
        });
        const eventIsCurrent = Boolean(
          latestEvent
          && latestEvent.accepted
          && latestEvent.version === edition.version
          && latestEvent.documentHash === edition.hash
          && latestEvent.documentLocale === edition.locale
          && latestEvent.documentStatus === 'PUBLISHED'
          && latestEvent.purposeCode === fixture.purposeCode,
        );
        if (!eventIsCurrent) {
          await tx.consentEvent.create({
            data: {
              userId: user.id,
              type: fixture.type,
              version: edition.version,
              accepted: true,
              documentHash: edition.hash,
              documentLocale: edition.locale,
              documentStatus: 'PUBLISHED',
              purposeCode: fixture.purposeCode,
              documentLink: fixture.link + '?version=' + encodeURIComponent(edition.version),
              audience: user.role === 'PATIENT' ? 'patient' : user.clinicId ? 'clinic' : 'all',
              role: user.role,
              organizationId: user.clinicId,
            },
          });
        }
      });
    }
  }

  console.log('[SEED:E2E] Explicit synthetic consent fixtures and append-only evidence seeded for disposable test identities');
}

export async function seedE2E() {
  if (!(process.env.DENTVISION_E2E_FIXTURES === '1' || process.env.SEED_E2E_FIXTURES === 'true') || process.env.NODE_ENV === 'production') {
    throw new Error('[SEED:E2E] Set SEED_E2E_FIXTURES=true in a disposable non-production database');
  }
  await ensureAiEmployeeSchema();
  const password = await bcrypt.hash(E2E_PASSWORD, 10);
  const clinicA = await upsertClinic(E2E_CLINIC_A);
  const clinicB = await upsertClinic(E2E_CLINIC_B);
  await ensureSubscription(clinicA.id);
  await ensureSubscription(clinicB.id);
  await upsertProducts();
  await upsertAcademyFixtures();

  const seededUsers: Array<{ id: string; email: string; role: UserRole; clinicId: string | null; consentPending?: boolean }> = [];
  for (const spec of E2E_USERS) {
    const user = await prisma.user.upsert({
      where: { email: spec.email },
      create: { id: randomUUID(), email: spec.email, password, firstName: spec.firstName, lastName: spec.lastName, role: spec.role, isActive: true },
      update: { password, role: spec.role, isActive: true },
    });
    const clinicId = spec.clinic ? (spec.clinic === 'A' ? clinicA.id : clinicB.id) : null;
    seededUsers.push({ id: user.id, email: spec.email, role: spec.role, clinicId, consentPending: spec.consentPending });
    if (!clinicId) continue;
    const member = await prisma.clinicMember.findFirst({ where: { clinicId, userId: user.id } });
    if (!member) await prisma.clinicMember.create({ data: { id: randomUUID(), clinicId, userId: user.id, role: spec.role } });
  }

  await ensureE2ELegalConsentFixtures(seededUsers);
  await ensureE2EBranchContext(clinicA.id, 'E2E-A-MAIN', `${E2E_CLINIC_A} — Main`);
  const patientUser = await prisma.user.findUniqueOrThrow({ where: { email: 'patient@dentvision.kz' }, select: { id: true, email: true } });
  await ensureE2EPatientFixture(clinicA.id, patientUser);
  await ensureE2EBranchContext(clinicB.id, 'E2E-B-MAIN', `${E2E_CLINIC_B} — Main`);

  return { clinicA, clinicB, users: E2E_USERS.length };
}

async function main() {
  const { clinicA, clinicB, users } = await seedE2E();
  console.log(`[SEED:E2E] ${users} users, password ${E2E_PASSWORD}`);
  console.log(`[SEED:E2E] ${E2E_CLINIC_A} = ${clinicA.id}`);
  console.log(`[SEED:E2E] ${E2E_CLINIC_B} = ${clinicB.id}`);
  console.log(`[SEED:E2E] branch context ensured for both clinics`);
  console.log(`[SEED:E2E] ${E2E_PRODUCTS.filter((p) => p.audiences.includes('PROFESSIONAL')).length} professional + 1 general product and 2 audience-scoped courses in the catalogue`);
}

main().catch((e) => { console.error('[SEED:E2E] Failed:', e); process.exit(1); }).finally(() => prisma.$disconnect());