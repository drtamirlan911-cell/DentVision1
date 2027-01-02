/**
 * Explicit synthetic legal-consent fixtures for disposable E2E databases only.
 * Never use this helper from application startup or production seed routines.
 */
import { PrismaClient, type UserRole } from '@prisma/client';
import { CONSENT_LEGAL_TEMPLATE_TYPES, inspectLegalConsentDocument } from '../src/modules/compliance/consentDocuments.service.js';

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
export async function ensureE2ELegalConsentFixtures(
  prisma: PrismaClient,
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
