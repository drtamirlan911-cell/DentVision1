import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hasPublicDiagnosticStudies } from './diagnosticDiscoveryVisibility.js';

describe('public diagnostic discovery visibility', () => {
  it('hides centers without selectable active studies', () => {
    expect(hasPublicDiagnosticStudies({ studies: [] })).toBe(false);
    expect(hasPublicDiagnosticStudies({ studies: null })).toBe(false);
    expect(hasPublicDiagnosticStudies({})).toBe(false);
  });

  it('keeps centers with at least one selectable active study', () => {
    expect(hasPublicDiagnosticStudies({ studies: [{ id: 'study-1', name: 'OPG' }] })).toBe(true);
  });
});


describe('public diagnostic acquisition route contracts', () => {
  const publicRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/public/public.routes.ts'), 'utf8');
  const bookingRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts'), 'utf8');
  const appSource = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/app.ts'), 'utf8');

  it('limits discovery to centers returned by the canonical visible catalog', () => {
    const start = publicRoutes.indexOf("publicRouter.get('/diagnostics/discover'");
    const end = publicRoutes.indexOf("publicRouter.get('/clinic/:clinicId'", start);
    const route = publicRoutes.slice(start, end);
    expect(route).toContain('listCenters(undefined, city || undefined)');
    expect(route).toContain('const visibleCenterIds = listedCenters.map((center) => center.id)');
    expect(route).toContain('where: { id: { in: visibleCenterIds }, active: true }');
  });

  it('applies the same public center and subscription gate before accepting direct booking', () => {
    const start = bookingRoutes.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order'");
    const end = bookingRoutes.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/order/:id'", start);
    const route = bookingRoutes.slice(start, end);
    expect(route).toContain('const center = await getCenter(centerId)');
    expect(route).toContain('center.studies.find((candidate) => candidate.id === studyId)');
    expect(route).not.toContain('prisma.diagnosticCenter.findFirst');
  });
});


describe('center-owned direct and walk-in acquisition contracts', () => {
  it('mounts the public booking and center-side inbox routers in the real app', () => {
    expect(appSource).toContain("app.use('/api/public', publicDiagnosticsBookingRouter)");
    expect(appSource).toContain("app.use('/api/public', diagnosticBookingReferralRouter)");
  });

  it('records public online bookings as an independent source channel', () => {
    const start = bookingRoutes.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order'");
    const end = bookingRoutes.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/order/:id'", start);
    const route = bookingRoutes.slice(start, end);
    expect(route).toContain("source: 'PUBLIC_ONLINE'");
    expect(route).toContain("source: 'PUBLIC_ONLINE',\n      userId: 'system'");
    expect(route).not.toContain('clinicId');
  });

  it('allows reception/operations roles to register a center-owned walk-in without a clinic or referral', () => {
    const start = bookingRoutes.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/center/:centerId/bookings/walk-in'");
    const end = bookingRoutes.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/bookings'", start);
    const route = bookingRoutes.slice(start, end);
    expect(route).toContain('canCreateCenterWalkIn(req.user, centerId)');
    expect(route).toContain("source: 'WALK_IN'");
    expect(route).toContain('createdByUserId: req.user!.id');
    expect(route).toContain('privacyNoticeAcceptedAt: new Date()');
    expect(route).toContain('body.privacyNoticeAccepted === true');
    expect(route).not.toContain('clinicId');
    expect(route).not.toContain('referralId');
  });

  it('limits walk-in creation to the active center and explicit reception/operations role keys', () => {
    const start = bookingRoutes.indexOf('async function canCreateCenterWalkIn');
    const end = bookingRoutes.indexOf('async function notifyCenterStaff', start);
    const guard = bookingRoutes.slice(start, end);
    expect(guard).toContain("organizationType !== 'DIAGNOSTIC_CENTER'");
    expect(guard).toContain("'DIAGNOSTIC_RECEPTION'");
    expect(guard).toContain("permissions.includes('diagnostics.write')");
    expect(guard).not.toContain('canAccessCenter(user, centerId)');
  });
});
