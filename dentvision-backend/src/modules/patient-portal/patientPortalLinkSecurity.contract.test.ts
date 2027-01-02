import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const portalRoute = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts'),
  'utf8',
);
const patientRoute = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/patients/patients.routes.ts'),
  'utf8',
);
const linkResolver = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/patient-portal/patientLink.ts'),
  'utf8',
);
const schema = readFileSync(resolve(process.cwd(), 'dentvision-backend/prisma/schema.prisma'), 'utf8');
const migration = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261211190000_patient_portal_link_tokens/migration.sql'),
  'utf8',
);

describe('patient portal account-link security contract', () => {
  it('does not grant medical access from IIN, email, phone or caller-provided hints', () => {
    expect(linkResolver).toContain('where: {');
    expect(linkResolver).toContain('userId: user.id');
    expect(linkResolver).not.toContain('phoneHint');
    expect(linkResolver).not.toContain('iinHint');
    expect(linkResolver).not.toContain('where: { iinHash');
    expect(linkResolver).not.toContain('where: { email');
    expect(linkResolver).not.toContain('where: { phone');
  });

  it('accepts only a random, unexpired, unused clinic invitation for account linking', () => {
    const start = portalRoute.indexOf("patientPortalRouter.post('/claim'");
    const end = portalRoute.indexOf("patientPortalRouter.post('/link'", start);
    const claim = portalRoute.slice(start, end);
    expect(claim).toContain('createHash(\'sha256\').update(token).digest(\'hex\')');
    expect(claim).toContain('tokenHash, usedAt: null, expiresAt: { gt: now }');
    expect(claim).toContain('patientPortalLinkToken.updateMany');
    expect(claim).toContain('userId: null');
    expect(claim).not.toContain('req.body?.iin');
    expect(claim).not.toContain('hmacIin(');
  });

  it('does not let the legacy link endpoint claim cards from phone hints', () => {
    const start = portalRoute.indexOf("patientPortalRouter.post('/link'");
    const end = portalRoute.indexOf("patientPortalRouter.use(requireConsent('patient'))", start);
    const link = portalRoute.slice(start, end);
    expect(link).toContain('resolvePatientForUser');
    expect(link).not.toContain('phoneHint');
    expect(link).not.toContain('body.phone');
  });

  it('issues links only from a clinic-scoped patient write action and stores a digest', () => {
    const start = patientRoute.indexOf("patientsRouter.post('/:id/portal-invitation'");
    const end = patientRoute.indexOf("patientsRouter.post('/',", start);
    const issue = patientRoute.slice(start, end);
    expect(issue).toContain("requirePermission('patient.write')");
    expect(issue).toContain('requireClinicWritable');
    expect(issue).toContain('loadClinicPatient(req, res)');
    expect(issue).toContain('randomBytes(32)');
    expect(issue).toContain("createHash('sha256').update(token).digest('hex')");
    expect(issue).toContain('tokenHash,');
    expect(issue).toContain('expiresAt');
    expect(issue).toContain('data: { token, expiresAt, clinicId: scope.clinicId }');
    expect(issue).not.toContain('data: { token, tokenHash');
  });

  it('persists only hashed tokens with patient and creator foreign keys', () => {
    expect(schema).toContain('model PatientPortalLinkToken {');
    expect(schema).toContain('tokenHash   String    @unique @db.VarChar(64)');
    expect(schema).toContain('portalLinkTokens             PatientPortalLinkToken[]');
    expect(schema).toContain('patientPortalLinkTokensCreated');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS "patient_portal_link_tokens"');
    expect(migration).toContain('REFERENCES "patients"("id")');
    expect(migration).toContain('REFERENCES "users"("id")');
    expect(migration).not.toContain('"token" TEXT');
  });
});
