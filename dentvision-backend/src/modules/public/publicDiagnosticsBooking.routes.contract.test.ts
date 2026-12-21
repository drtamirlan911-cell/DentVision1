import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts'),
  'utf8',
);

describe('independent diagnostic-center booking access contract', () => {
  it('requires effective diagnostics.write before creating a walk-in booking', () => {
    const start = source.indexOf("publicDiagnosticsBookingRouter.post('/diagnostics/center/:centerId/bookings/walk-in'");
    const end = source.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/bookings'", start);
    const route = source.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    const writeGate = route.indexOf('hasCenterBookingWriteAccess(access)');
    const branchResolution = route.indexOf('resolveCenterBookingCreateBranch(access, req.user)');
    const bookingCreate = route.indexOf('tx.diagnosticBooking.create');
    expect(writeGate).toBeGreaterThanOrEqual(0);
    expect(writeGate).toBeLessThan(branchResolution);
    expect(writeGate).toBeLessThan(bookingCreate);
  });

  it('uses effective billing.read and billing.manage rather than the assigned role name', () => {
    const start = source.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/bookings'");
    const end = source.indexOf("publicDiagnosticsBookingRouter.patch('/diagnostics/center/:centerId/bookings/:id'", start);
    const route = source.slice(start, end);
    expect(route).toContain('hasCenterBookingFinanceReadAccess(access)');
    expect(route).toContain('hasCenterBookingFinanceManageAccess(access)');
    expect(route).toContain('payment: canReadFinance ? latestPaymentByBooking.get(booking.id) || null : null');
    expect(route).toContain("access.roleKeys.some((key) => String(key).toUpperCase() === 'RADIOLOGIST')");
    expect(route).not.toContain("definition.permissions.includes('billing.manage')");
    expect(route).not.toContain("definition.permissions.includes('billing.manage')");
  });

  it('redacts booking identity on diagnostics.read DENY and all prices without billing.read', () => {
    const start = source.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/bookings'");
    const end = source.indexOf("publicDiagnosticsBookingRouter.patch('/diagnostics/center/:centerId/bookings/:id'", start);
    const route = source.slice(start, end);
    expect(route).toContain('hasCenterBookingClinicalReadAccess(access)');
    expect(route).toContain('hasCenterBookingFinanceReadAccess(access)');
    expect(route).toContain('price: canReadFinance ? booking.study.price : null');
    expect(route).toContain('!canReadFinance || booking.priceMinorSnapshot == null');
    expect(route).toContain("patientName: 'Клиент самостоятельной записи'");
  });

  it('does not return QR/provider payment material without billing.read', () => {
    const start = source.indexOf("publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/bookings'");
    const end = source.indexOf("publicDiagnosticsBookingRouter.patch('/diagnostics/center/:centerId/bookings/:id'", start);
    const route = source.slice(start, end);
    expect(route).toContain('...(canReadFinance ? {');
    expect(route).toContain('qr: typeof meta.qr');
    expect(route).toContain('providerProvisioning: meta.providerProvisioning');
    expect(route).toContain('canManageBilling && paymentRows.length > 0');
  });
});
