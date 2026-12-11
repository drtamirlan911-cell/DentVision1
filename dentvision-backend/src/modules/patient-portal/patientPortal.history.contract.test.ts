import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const patientPortalRoute = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts'),
  'utf8',
);

const patientCrudRoute = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/patients/patients.routes.ts'),
  'utf8',
);

const phi = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/lib/phi.ts'), 'utf8');
const teethStore = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/patients/teethStore.ts'), 'utf8');

describe('patient portal structured medical-history persistence contract', () => {
  it('uses the canonical JSON history envelope encoder instead of coercing history to a string', () => {
    const phiImport = patientPortalRoute.match(
      /import \{([^}]+)\} from ['"]\.\.\/\.\.\/lib\/phi\.js['"]/,
    );
    expect(phiImport).not.toBeNull();
    expect(phiImport?.[1].split(',').map((name) => name.trim())).toEqual(
      expect.arrayContaining([
        'decryptPatientFields',
        'encryptMedicalHistory',
        'isClientSuppliedEncryptedMedicalHistory',
      ]),
    );
    expect(patientPortalRoute).toContain(
      'data.medicalHistory = encryptMedicalHistory(history);',
    );
    expect(patientPortalRoute).not.toContain('encryptField(String(body.medicalHistory))');
    expect(patientPortalRoute).toContain('if (isClientSuppliedEncryptedMedicalHistory(history))');
  });

  it('rejects caller-supplied encrypted history markers in canonical Patient create/update APIs', () => {
    expect((patientCrudRoute.match(/isClientSuppliedEncryptedMedicalHistory\(body\.medicalHistory\)/g) || [])).toHaveLength(2);
  });

  it('guards concurrent clinical-history writers with row-version predicates', () => {
    expect(patientCrudRoute).toContain('updatedAt:existing.updatedAt');
    expect(patientCrudRoute).toContain('tx.patient.updateMany');
    expect(patientPortalRoute).toContain('updatedAt: current.updatedAt');
    expect(patientPortalRoute).toContain('patient.updateMany');
    expect(teethStore).toContain('updatedAt: patient.updatedAt');
    expect(teethStore).toContain("throw new Error('PATIENT_HISTORY_CONFLICT')");
    expect(teethStore).toContain('await prisma.$transaction');
  });

  it('keeps object JSON round-tripping in the shared encrypted envelope codec', () => {
    expect(phi).toContain('export function encryptMedicalHistory(value: unknown): unknown');
    expect(phi).toContain('export function decryptMedicalHistory(value: unknown): unknown');
    expect(phi).toContain("return JSON.parse(decrypted as string) as unknown;");
  });

  it('exposes only the authenticated patient medical-history fields through a consent-gated route', () => {
    const routeStart = patientPortalRoute.indexOf("patientPortalRouter.get('/medical-history', ensurePatient");
    expect(routeStart).toBeGreaterThanOrEqual(0);
    const routeEnd = patientPortalRoute.indexOf("patientPortalRouter.get('/appointments'", routeStart);
    const route = patientPortalRoute.slice(routeStart, routeEnd);
    expect(route).toContain('select: { medicalHistory: true, notes: true, updatedAt: true }');
    expect(route).toContain('const decoded = decryptPatientFields(patient)');
    expect(route).toContain('const medicalHistory = decoded?.medicalHistory ?? null;');
    expect(route).toContain('medicalHistory,');
    expect(route).toContain('clinicNotes: decoded?.notes ?? null');
    expect(route).not.toContain('iin: true');
    expect(route).not.toContain('phone: true');
    expect(route).not.toContain('email: true');
  });


  it('falls back to the patient-scoped Tooth rows for legacy charts', () => {
    const routeStart = patientPortalRoute.indexOf("patientPortalRouter.get('/medical-history', ensurePatient");
    const routeEnd = patientPortalRoute.indexOf("patientPortalRouter.get('/appointments'", routeStart);
    const route = patientPortalRoute.slice(routeStart, routeEnd);
    expect(route).toContain('prisma.tooth.findMany');
    expect(route).toContain('where: { patientId }');
    expect(route).toContain('select: { number: true, condition: true, diagnosis: true, notes: true }');
    expect(route).toContain('teeth,');
    expect(route).toContain('surfaces,');
  });

});
