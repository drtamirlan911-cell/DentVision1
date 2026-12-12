import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const routes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts'), 'utf8');

describe('public medical-laboratory discovery and enquiry contract', () => {
  it('only publishes active, publicly visible labs, active branches and approved self-ordering tests', () => {
    expect(routes).toContain("publicDiagnosticsBookingRouter.get('/medical-labs/discover'");
    expect(routes).toContain("directOrderingEnabled: true");
    expect(routes).toContain("prescriptionRequired: false");
    expect(routes).toContain("settings.ecosystemVisible !== true");
    expect(routes).toContain("where: { active: true }");
  });

  it('creates a PUBLIC_ONLINE enquiry and never directly creates a patient or medical order', () => {
    const start = routes.indexOf("publicDiagnosticsBookingRouter.post('/medical-labs/direct-intakes'");
    const end = routes.indexOf("publicDiagnosticsBookingRouter.get('/medical-labs/direct-intakes/:id/status'", start);
    const createRoute = routes.slice(start, end);
    expect(createRoute).toContain("'PUBLIC_ONLINE','pending'");
    expect(createRoute).toContain('priceMinorSnapshot');
    expect(createRoute).not.toContain('INSERT INTO "medical_lab_orders"');
    expect(createRoute).not.toContain('INSERT INTO "patients"');
    expect(createRoute).toContain('privacyNoticeAccepted');
  });

  it('requires the same normalized phone and enquiry id to read status', () => {
    expect(routes).toContain("publicDiagnosticsBookingRouter.get('/medical-labs/direct-intakes/:id/status'");
    expect(routes).toContain('intake."customerPhone"=$2');
    expect(routes).toContain("intake.\"source\"='PUBLIC_ONLINE'");
  });
});
