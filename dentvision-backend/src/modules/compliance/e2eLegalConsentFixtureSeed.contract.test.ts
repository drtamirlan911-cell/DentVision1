import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const seedE2E = read('dentvision-backend/prisma/seed-e2e.ts');
const seedPermissions = read('dentvision-backend/prisma/seed-permissions.ts');
const helper = read('dentvision-backend/prisma/e2e-legal-consent.ts');

describe('E2E legal consent fixture coverage', () => {
  it('keeps synthetic publications and consent events behind explicit non-production E2E mode', () => {
    expect(helper).toContain("process.env.DENTVISION_E2E_FIXTURES === '1' || process.env.SEED_E2E_FIXTURES === 'true'");
    expect(helper).toContain("process.env.NODE_ENV === 'production'");
    expect(helper).toContain('Refusing synthetic legal fixtures outside explicit non-production E2E mode');
  });

  it('seeds legal evidence for the core E2E users through the shared helper', () => {
    expect(seedE2E).toContain("import { ensureE2ELegalConsentFixtures } from './e2e-legal-consent.js'");
    expect(seedE2E).toContain('export async function seedE2E()');
    expect(seedE2E).toContain("process.env.NODE_ENV === 'production'");
    expect(seedE2E).toContain('ensureE2ELegalConsentFixtures(prisma, seededUsers)');
    expect(helper).toContain('tx.consent.upsert');
    expect(helper).toContain('tx.consentEvent.create');
  });

  it('seeds legal evidence again after partner fixtures create additional identities', () => {
    const partnerSeed = seedPermissions.indexOf('await seedE2EPartnerFixtures();');
    const consentSeed = seedPermissions.indexOf('await ensureE2ELegalConsentFixtures(prisma, [e2eSuperadmin, ...partnerFixtureUsers]);');
    expect(partnerSeed).toBeGreaterThanOrEqual(0);
    expect(consentSeed).toBeGreaterThan(partnerSeed);
    expect(seedPermissions).toContain('E2E_PARTNER_FIXTURES.map((fixture) => fixture.email)');
    expect(seedPermissions).toContain("email: 'superadmin@test.com', role: 'SUPERADMIN'");
    expect(seedPermissions).toContain('const consentFixtureUsers = [e2eSuperadmin, ...partnerFixtureUsers].map((user) => ({');
    expect(seedPermissions).toContain('clinicId: null');
    const selectedPartnerUsers = seedPermissions.slice(
      seedPermissions.indexOf('const partnerFixtureUsers = await prisma.user.findMany('),
      seedPermissions.indexOf('const consentFixtureUsers ='),
    );
    expect(selectedPartnerUsers).not.toContain('clinicId: true');
  });
});
