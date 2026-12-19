import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hasPublicDiagnosticStudies } from './diagnosticDiscoveryVisibility.js';

const PUBLIC_ROUTES = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/public/public.routes.ts'), 'utf8');
const BOOKING_ROUTES = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts'), 'utf8');
const REFERRAL_ROUTES = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/public/diagnosticBookingReferral.routes.ts'), 'utf8');
const APP_SOURCE = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/app.ts'), 'utf8');
const ACCESS_SOURCE = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/public/diagnosticCenterBookingAccess.ts'), 'utf8');
const ROLE_REGISTRY_SOURCE = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/lib/roleAccessRegistry.ts'), 'utf8');
const PUBLIC_UI_SOURCE = readFileSync(resolve(process.cwd(), 'src/pages/auth/PublicDiagnosticsDiscovery.tsx'), 'utf8');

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
  it('limits discovery to centers returned by the canonical visible catalog', () => {
    const start = PUBLIC_ROUTES.indexOf("publicRouter.get('/diagnostics/discover'");
    const end = PUBLIC_ROUTES.indexOf("publicRouter.get('/clinic/:clinicId'", start);
    const route = PUBLIC_ROUTES.slice(start, end);
    expect(route).toContain('listCenters(undefined, city || undefined)');
    expect(route).toContain('const visibleCenterIds = listedCenters.map((center) => center.id)');
    expect(route).toContain('where: { id: { in: visibleCenterIds }, active: true }');
  });

  it('rechecks center publication and subscription before accepting a direct booking', () => {
    const start = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order'");
    const end = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order/:id/status'", start);
    const route = BOOKING_ROUTES.slice(start, end);
    expect(route).toContain('const center = await getCenter(centerId)');
    expect(route).toContain('center.studies.find((candidate) => candidate.id === studyId)');
    expect(route).not.toContain('prisma.diagnosticCenter.findFirst');
  });

  it('publishes only active branch choices and accepts a validated branch selection', () => {
    const start = PUBLIC_ROUTES.indexOf("publicRouter.get('/diagnostics/discover'");
    const end = PUBLIC_ROUTES.indexOf("publicRouter.get('/clinic/:clinicId'", start);
    const route = PUBLIC_ROUTES.slice(start, end);
    expect(route).toContain("originalType: 'DiagnosticCenter'");
    expect(route).toContain("where: { organizationId: { in: organizations.map((organization) => organization.id) }, active: true }");
    expect(route).toContain('branches: (branchesByOrganization.get');
    const bookingStart = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order'");
    const bookingEnd = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order/:id/status'", bookingStart);
    const booking = BOOKING_ROUTES.slice(bookingStart, bookingEnd);
    expect(booking).toContain('const requestedBranchId = String(body.branchId ||');
    expect(booking).toContain('resolvePublicCenterBookingBranch(centerId, requestedBranchId)');
    expect(booking).toContain('branchId: branchResolution.branchId');
    expect(PUBLIC_UI_SOURCE).toContain('branchId: branchId || undefined');
    expect(PUBLIC_UI_SOURCE).toContain('value={branchId}');
  });

  it('serializes public and reception booking creation with a shared transactional slot lock', () => {
    const publicStart = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order'");
    const walkInStart = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/center/:centerId/bookings/walk-in'");
    const inboxStart = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/bookings'", walkInStart);
    const publicBooking = BOOKING_ROUTES.slice(publicStart, BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order/:id/status'", publicStart));
    const walkIn = BOOKING_ROUTES.slice(walkInStart, inboxStart);
    const lock = 'pg_advisory_xact_lock(hashtextextended';
    const lockResult = 'IS NULL AS locked';
    expect(publicBooking).toContain(lock);
    expect(walkIn).toContain(lock);
    expect(publicBooking).toContain(lockResult);
    expect(walkIn).toContain(lockResult);
    expect(publicBooking).toContain("diagnostics-booking:");
    expect(walkIn).toContain("diagnostics-booking:");
    expect(publicBooking).toContain('hasDiagnosticBookingTimeConflict(occupiedSlots, time, study.durationMin)');
    expect(walkIn).toContain('hasDiagnosticBookingTimeConflict(occupiedSlots, time, study.durationMin)');
    expect(publicBooking).toContain("return { kind: 'conflict' as const }");
    expect(walkIn).toContain("return { kind: 'conflict' as const }");
  });

  it('exposes branch-scoped availability without leaking raw branch settings', () => {
    const start = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/availability'");
    const end = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order'", start);
    const route = BOOKING_ROUTES.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(route).toContain('resolveDiagnosticBranchBookingSchedule');
    expect(route).toContain('buildDiagnosticBookingAvailability');
    expect(route).not.toContain('settings: branch.settings');
  });

  it('enforces configured branch hours on public diagnostic orders', () => {
    const start = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order'");
    const end = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order/:id/status'", start);
    const route = BOOKING_ROUTES.slice(start, end);
    expect(route).toContain('isDiagnosticBookingTimeAllowed');
    expect(route).toContain("code: 'BOOKING_TIME_OUTSIDE_SCHEDULE'");
    expect(route).toContain("code: 'ONLINE_BOOKING_DISABLED'");
  });

  it('exposes branch-scoped availability without leaking raw branch settings', () => {
    const start = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/availability'");
    const end = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order'", start);
    const route = BOOKING_ROUTES.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(route).toContain('resolveDiagnosticBranchBookingSchedule');
    expect(route).toContain('buildDiagnosticBookingAvailability');
    expect(route).not.toContain('settings: branch.settings');
  });

  it('enforces configured branch hours on public diagnostic orders', () => {
    const start = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order'");
    const end = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order/:id/status'", start);
    const route = BOOKING_ROUTES.slice(start, end);
    expect(route).toContain('isDiagnosticBookingTimeAllowed');
    expect(route).toContain("code: 'BOOKING_TIME_OUTSIDE_SCHEDULE'");
    expect(route).toContain("code: 'ONLINE_BOOKING_DISABLED'");
  });

  it('keeps public diagnostic status lookup data-minimized and sends the phone only in the POST body', () => {
    const start = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order/:id/status'");
    const end = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/bookings/catalog'", start);
    const route = BOOKING_ROUTES.slice(start, end);
    expect(route).toContain('normalizePhone(req.body?.phone)');
    expect(route).toContain('where: { id, patientPhone: phone }');
    expect(route).toContain('center: { select: { name: true, city: true } }');
    expect(route).toContain('study: { select: { id: true, name: true, category: true, durationMin: true } }');
    for (const privateField of ['patientName: booking.patientName', 'patientPhone: booking.patientPhone', 'notes: booking.notes', 'reportText:', 'conclusion:', 'deliveryRecipientSnapshot:']) {
      expect(route).not.toContain(privateField);
    }
    expect(BOOKING_ROUTES).not.toContain("publicDiagnosticsBookingRouter.get('/diagnostics/order/:id'");
  });

  it('mounts the public booking and center-side referral routers in the real app', () => {
    expect(APP_SOURCE).toContain("app.use('/api/public', publicDiagnosticsBookingRouter)");
    expect(APP_SOURCE).toContain("app.use('/api/public', diagnosticBookingReferralRouter)");
  });
});

describe('center-owned direct and walk-in acquisition contracts', () => {
  it('records direct public bookings with source and a resolved branch, without a clinic context', () => {
    const start = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order'");
    const end = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/order/:id/status'", start);
    const route = BOOKING_ROUTES.slice(start, end);
    expect(route).toContain("source: 'PUBLIC_ONLINE'");
    expect(route).toContain('body.privacyNoticeAccepted === true');
    expect(route).toContain('privacyNoticeAcceptedAt: new Date()');
    expect(PUBLIC_UI_SOURCE).toContain('checked={privacyNoticeAccepted}');
    expect(PUBLIC_UI_SOURCE).toContain('href="/privacy"');
    expect(route).toContain('resolvePublicCenterBookingBranch(centerId, requestedBranchId)');
    expect(route).toContain('branchId: branchResolution.branchId');
    expect(route).not.toContain('clinicId');
  });

  it('registers reception walk-ins in the partner-owned queue and captures the staff actor and privacy acknowledgement', () => {
    const start = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/center/:centerId/bookings/walk-in'");
    const end = BOOKING_ROUTES.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/bookings'", start);
    const route = BOOKING_ROUTES.slice(start, end);
    expect(route).toContain('resolveCenterBookingAccess(req.user, centerId)');
    expect(route).toContain('resolveCenterBookingCreateBranch(access, req.user)');
    expect(route).toContain("source: 'WALK_IN'");
    expect(route).toContain('branchId: branchResolution.branchId');
    expect(route).toContain('createdByUserId: req.user!.id');
    expect(route).toContain('privacyNoticeAcceptedAt: new Date()');
    expect(route).toContain('body.privacyNoticeAccepted === true');
    expect(route).toContain('Нельзя зарегистрировать визит на прошедшую дату');
    expect(route).not.toContain('clinicId');
    expect(route).not.toContain('referralId');
  });

  it('allows only scoped diagnostic booking roles and requires an active assigned branch for branch roles', () => {
    expect(ACCESS_SOURCE).toContain("organizationType || '').toUpperCase()");
    expect(ACCESS_SOURCE).toContain('user.branchIds');
    // Branch JWT claims are context only: an active BranchMember and Person
    // belonging to the same user and organization are rechecked on every call.
    expect(ACCESS_SOURCE).toContain("resolveActiveBranch(organization.id, selectedBranchId, String(user.id || ''))");
    expect(ACCESS_SOURCE).toContain('INNER JOIN "branch_members" AS member');
    expect(ACCESS_SOURCE).toContain('INNER JOIN "persons" AS person');
    expect(ACCESS_SOURCE).toContain('person."userId" = ${userId}');
    expect(ACCESS_SOURCE).toContain('member."active" = true');
    expect(ACCESS_SOURCE).toContain("import { PARTNER_ROLE_BY_KEY } from '../../lib/roleAccessRegistry.js'");
    expect(ACCESS_SOURCE).toContain("definition?.family === 'DIAGNOSTIC_CENTER'");
    expect(ACCESS_SOURCE).toContain("PARTNER_ROLE_BY_KEY[key]?.permissions.includes('diagnostics.write')");
    expect(ROLE_REGISTRY_SOURCE).toContain("'DIAGNOSTIC_OWNER'");
    expect(ROLE_REGISTRY_SOURCE).toContain("'DIAGNOSTIC_ADMIN'");
    expect(ROLE_REGISTRY_SOURCE).toContain("'DIAGNOSTIC_MANAGER'");
    expect(ROLE_REGISTRY_SOURCE).toContain("'DIAGNOSTIC_OPERATOR'");
    expect(ROLE_REGISTRY_SOURCE).toContain("'DIAGNOSTIC_RECEPTION'");
    expect(ROLE_REGISTRY_SOURCE).toContain("'RADIOLOGY_TECHNICIAN'");
    expect(BOOKING_ROUTES).not.toContain('canAccessCenter');
    expect(BOOKING_ROUTES).not.toContain('canCreateCenterWalkIn');
  });
});

describe('diagnostic booking branch isolation', () => {
  it('filters queue lists, status counts and status compare-and-set to the resolved booking scope', () => {
    expect(BOOKING_ROUTES).toContain('const bookingScope = centerBookingScopeWhere(centerId, access)');
    // The shared organization/branch scope is retained, while finance-only
    // users receive an additional source restriction to direct customer intake.
    expect(BOOKING_ROUTES).toContain('const dataScope = {');
    expect(BOOKING_ROUTES).toContain('...bookingScope,');
    expect(BOOKING_ROUTES).toContain("source: { in: ['WALK_IN', 'PUBLIC_ONLINE'] }");
    expect(BOOKING_ROUTES).toContain('where: { ...dataScope, ...(status ? { status } : {}) }');
    expect(BOOKING_ROUTES).toContain('where: { ...dataScope, status: value }');
    // Status changes remain restricted to the resolved booking scope and use
    // compare-and-set so stale or cross-branch requests cannot update a row.
    expect(BOOKING_ROUTES).toContain('where: { id, ...bookingScope, status: current.status }');
    expect(BOOKING_ROUTES).toContain("status: { in: ['pending', 'confirmed', 'in_progress'] }");
  });

  it('applies the identical branch filter to referral linking and referral-status lookup', () => {
    expect(REFERRAL_ROUTES).toContain('resolveCenterBookingAccess(req.user, centerId)');
    expect(REFERRAL_ROUTES).toContain('where: { id: bookingId, ...bookingScope }');
    expect(REFERRAL_ROUTES).not.toContain('canAccessCenter');
  });

  it('routes public booking to the sole/default branch and refuses ambiguous multi-branch centers', () => {
    expect(ACCESS_SOURCE).toContain('chooseDefaultActiveCenterBranch(branches)');
    expect(ACCESS_SOURCE).toContain("reason: 'BRANCH_REQUIRED'");
    expect(BOOKING_ROUTES).toContain('resolvePublicCenterBookingBranch(centerId, requestedBranchId)');
    expect(BOOKING_ROUTES).toContain('Выберите филиал диагностического центра для записи');
    expect(BOOKING_ROUTES).toContain('Выбранный филиал больше недоступен');
  });
});
