import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const patientRoutes = read('dentvision-backend/src/modules/patient-portal/patientPortal.routes.ts');
const gatePolicy = read('dentvision-backend/src/middleware/consentGatePolicy.ts');
const patientGate = read('src/pages/patient-portal/PatientRecordGate.tsx');
const consentGate = read('src/pages/patient-portal/ConsentGate.tsx');
const patientPortal = read('src/pages/patient-portal/PatientPortal.tsx');

describe('patient consent onboarding boundary', () => {
  it('keeps clinic-invitation claim and non-clinical consent status available before clinical consent', () => {
    const claim = patientRoutes.indexOf("patientPortalRouter.post('/claim'");
    const link = patientRoutes.indexOf("patientPortalRouter.post('/link'");
    const status = patientRoutes.indexOf("patientPortalRouter.get('/consents/required'");
    const me = patientRoutes.indexOf("patientPortalRouter.get('/me'");
    const clinics = patientRoutes.indexOf("patientPortalRouter.get('/clinics'");
    const gate = patientRoutes.indexOf("patientPortalRouter.use(requireConsent('patient'))");

    expect(claim).toBeGreaterThan(-1);
    expect(link).toBeGreaterThan(claim);
    expect(status).toBeGreaterThan(link);
    expect(me).toBeGreaterThan(status);
    expect(clinics).toBeGreaterThan(me);
    expect(gate).toBeGreaterThan(clinics);
  });

  it('returns only a no-record marker before linking and checks patient consent before selecting PHI', () => {
    const me = patientRoutes.slice(
      patientRoutes.indexOf("patientPortalRouter.get('/me'"),
      patientRoutes.indexOf("patientPortalRouter.use(requireConsent('patient'))"),
    );
    expect(me).toContain("if (!match) return res.json({ ok: true, data: { noPatientRecord: true } })");
    expect(me).toContain("getRequiredConsents(req.user!.id, 'patient')");
    expect(me).toContain("code: 'CONSENT_REQUIRED'");
    expect(me.indexOf('getRequiredConsents')).toBeLessThan(me.indexOf('getPatientRecord'));
    expect(me).not.toContain('iin: true');
    expect(me).not.toContain('medicalHistory: true');
  });

  it('forces patient-specific consent for every subsequent patient-portal route', () => {
    expect(patientRoutes).toContain("patientPortalRouter.use(requireConsent('patient'))");
    expect(patientRoutes).toContain("patientPortalRouter.get('/medical-history'");
    expect(patientRoutes.indexOf("patientPortalRouter.get('/medical-history'"))
      .toBeGreaterThan(patientRoutes.indexOf("patientPortalRouter.use(requireConsent('patient'))"));
  });

  it('allows only GET status and safe no-card marker through the global consent middleware', () => {
    expect(gatePolicy).toContain("'/api/patient-portal/consents/required': ['GET']");
    expect(gatePolicy).toContain("'/api/patient-portal/me': ['GET']");
    expect(gatePolicy).not.toContain("'/api/patient-portal':");
  });

  it('renders the card-link screen before the consent screen, then routes expected 403 to consent UI', () => {
    expect(patientPortal.indexOf('<PatientRecordGate>')).toBeLessThan(patientPortal.indexOf('<ConsentGate>'));
    expect(patientPortal).toContain('</ConsentGate>');
    expect(patientPortal).toContain('</PatientRecordGate>');
    expect(patientGate).toContain("(error as any)?.code === 'CONSENT_REQUIRED'");
    expect(patientGate).toContain('return <>{children}</>');
    expect(consentGate).toContain('api.getPatientRequiredConsents()');
    expect(consentGate).toContain('api.updateConsent(type, true, version)');
  });
});
