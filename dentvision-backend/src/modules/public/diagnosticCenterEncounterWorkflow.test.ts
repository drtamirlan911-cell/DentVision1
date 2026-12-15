import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const directRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/public/publicDiagnosticsBooking.routes.ts'), 'utf8');

import {
  canManageDiagnosticEncounterAssignments,
  canCancelDiagnosticCenterEncounter,
  canAmendDiagnosticCenterResult,
  validateDiagnosticResultAmendmentReason,
  diagnosticEncounterBookingStatus,
  normalizeEncounterAssignmentId,
  validateDiagnosticCenterReport,
  validateDiagnosticResultDelivery,
} from './diagnosticCenterEncounterWorkflow.js';

describe('diagnostic center direct encounter workflow', () => {
  it('allows only center leadership to change staff and modality assignments', () => {
    expect(canManageDiagnosticEncounterAssignments(['DIAGNOSTIC_OWNER'])).toBe(true);
    expect(canManageDiagnosticEncounterAssignments(['DIAGNOSTIC_ADMIN'])).toBe(true);
    expect(canManageDiagnosticEncounterAssignments(['DIAGNOSTIC_MANAGER'])).toBe(true);
    for (const role of ['DIAGNOSTIC_OPERATOR', 'DIAGNOSTIC_RECEPTION', 'RADIOLOGY_TECHNICIAN', 'RADIOLOGIST', 'DIAGNOSTIC_FINANCE', 'DIAGNOSTIC_QUALITY', 'ORG_OWNER']) {
      expect(canManageDiagnosticEncounterAssignments([role])).toBe(false);
    }
  });

  it('maps the RIS encounter lifecycle to the booking queue without inventing a clinic referral', () => {
    expect(diagnosticEncounterBookingStatus('ACCEPTED')).toBe('confirmed');
    expect(diagnosticEncounterBookingStatus('SCHEDULED')).toBe('confirmed');
    expect(diagnosticEncounterBookingStatus('PATIENT_ARRIVED')).toBe('confirmed');
    expect(diagnosticEncounterBookingStatus('IN_PROGRESS')).toBe('in_progress');
    expect(diagnosticEncounterBookingStatus('COMPLETED')).toBe('completed');
    expect(diagnosticEncounterBookingStatus('DELIVERED')).toBe('completed');
    expect(diagnosticEncounterBookingStatus('CANCELLED')).toBe('cancelled');
  });

  it('normalizes nullable assignment fields without accepting malformed identifiers', () => {
    expect(normalizeEncounterAssignmentId(undefined)).toBeUndefined();
    expect(normalizeEncounterAssignmentId(null)).toBeNull();
    expect(normalizeEncounterAssignmentId('')).toBeNull();
    expect(normalizeEncounterAssignmentId('  user-1  ')).toBe('user-1');
    expect(normalizeEncounterAssignmentId(42)).toBeUndefined();
    expect(normalizeEncounterAssignmentId('x'.repeat(129))).toBeUndefined();
  });

  it('requires valid method, named recipient and explicit confirmation before result handoff', () => {
    expect(validateDiagnosticResultDelivery('CARRIER', 'Patient', true)).toEqual({ ok: false, code: 'DELIVERY_METHOD_INVALID' });
    expect(validateDiagnosticResultDelivery('IN_PERSON', ' ', true)).toEqual({ ok: false, code: 'DELIVERY_RECIPIENT_REQUIRED' });
    expect(validateDiagnosticResultDelivery('PRINTED', 'Patient', false)).toEqual({ ok: false, code: 'DELIVERY_CONFIRMATION_REQUIRED' });
    expect(validateDiagnosticResultDelivery('IN_PERSON', '  Patient Representative  ', true)).toEqual({
      ok: true,
      method: 'IN_PERSON',
      recipient: 'Patient Representative',
    });
  });

  it('requires a meaningful report and conclusion and enforces upper limits', () => {
    expect(validateDiagnosticCenterReport('short', 'ok')).toEqual({ ok: false, code: 'REPORT_REQUIRED' });
    expect(validateDiagnosticCenterReport('A'.repeat(30), 'ok')).toEqual({ ok: false, code: 'CONCLUSION_REQUIRED' });
    expect(validateDiagnosticCenterReport('A'.repeat(20_001), 'Conclusion')).toEqual({ ok: false, code: 'REPORT_TOO_LONG' });
    expect(validateDiagnosticCenterReport('A'.repeat(30), 'C'.repeat(5_001))).toEqual({ ok: false, code: 'CONCLUSION_TOO_LONG' });
    expect(validateDiagnosticCenterReport('  ' + 'A'.repeat(30) + '  ', '  Normal findings  ')).toEqual({
      ok: true,
      reportText: 'A'.repeat(30),
      conclusion: 'Normal findings',
    });
  });
  
  it('blocks cancellation of signed or completed encounters across all booking entry points', () => {
    expect(canCancelDiagnosticCenterEncounter({ status: 'ACCEPTED', hasSignedResult: false })).toBe(true);
    expect(canCancelDiagnosticCenterEncounter({ status: 'SCHEDULED', hasSignedResult: false })).toBe(true);
    expect(canCancelDiagnosticCenterEncounter({ status: 'PATIENT_ARRIVED', hasSignedResult: false })).toBe(true);
    expect(canCancelDiagnosticCenterEncounter({ status: 'IN_PROGRESS', hasSignedResult: false })).toBe(true);
    expect(canCancelDiagnosticCenterEncounter({ status: 'IN_PROGRESS', hasSignedResult: true })).toBe(false);
    expect(canCancelDiagnosticCenterEncounter({ status: 'COMPLETED', hasSignedResult: true })).toBe(false);
    expect(canCancelDiagnosticCenterEncounter({ status: 'DELIVERED', hasSignedResult: true })).toBe(false);
    expect(canCancelDiagnosticCenterEncounter({ status: 'CANCELLED', hasSignedResult: false })).toBe(false);
  });

  it('applies the signed-result cancellation guard to the legacy direct-booking status route', () => {
    const routeStart = directRoutes.indexOf("else if (directBooking && requestedStatus === 'cancelled')");
    const routeEnd = directRoutes.indexOf("const saved = await tx.diagnosticBooking.findFirst", routeStart);
    const route = directRoutes.slice(routeStart, routeEnd);
    expect(routeStart).toBeGreaterThanOrEqual(0);
    expect(route).toContain('canCancelDiagnosticCenterEncounter');
    expect(route).toContain("include: { result: { select: { signedAt: true } } }");
    expect(route).toContain("code: 'DIAGNOSTIC_SIGNED_ENCOUNTER_CANCELLATION_BLOCKED'");
  });

  it('requires a meaningful reason and preserves signed-result correction boundaries', () => {
    expect(validateDiagnosticResultAmendmentReason('too short')).toEqual({
      ok: false, code: 'AMENDMENT_REASON_REQUIRED',
    });
    expect(validateDiagnosticResultAmendmentReason('x'.repeat(1001))).toEqual({
      ok: false, code: 'AMENDMENT_REASON_TOO_LONG',
    });
    expect(validateDiagnosticResultAmendmentReason('  Исправлена ошибка в описании исследования  ')).toEqual({
      ok: true, reason: 'Исправлена ошибка в описании исследования',
    });

    expect(canAmendDiagnosticCenterResult({
      status: 'COMPLETED', hasSignedResult: true, isAssignedRadiologist: true,
    })).toBe(true);
    expect(canAmendDiagnosticCenterResult({
      status: 'DELIVERED', hasSignedResult: true, isAssignedRadiologist: true,
    })).toBe(true);
    expect(canAmendDiagnosticCenterResult({
      status: 'IN_PROGRESS', hasSignedResult: false, isAssignedRadiologist: true,
    })).toBe(false);
    expect(canAmendDiagnosticCenterResult({
      status: 'DELIVERED', hasSignedResult: true, isAssignedRadiologist: false,
    })).toBe(false);
    expect(canAmendDiagnosticCenterResult({
      status: 'CANCELLED', hasSignedResult: true, isAssignedRadiologist: true,
    })).toBe(false);
  });

  it('exposes append-only corrections only to the assigned centre radiologist and requires redelivery', () => {
    const routeStart = directRoutes.indexOf("post('/diagnostics/center/:centerId/encounters/:id/result/amend'");
    const routeEnd = directRoutes.indexOf("Public medical-laboratory catalogue", routeStart);
    const route = directRoutes.slice(routeStart, routeEnd);
    expect(routeStart).toBeGreaterThanOrEqual(0);
    expect(route).toContain("roles.includes('radiologist')");
    expect(route).toContain("access.permissions.includes('diagnostics.write')");
    expect(route).toContain("const isAssignedRadiologist = encounter?.radiologistUserId === req.user!.id;");
    expect(route).toContain("version: previousVersion");
    expect(route).toContain("diagnosticCenterEncounterResultVersion.create");
    expect(route).toContain("changeReason: reason.reason");
    expect(route).toContain("status: 'COMPLETED'");
    expect(route).toContain("deliveredAt: null");
    expect(route).toContain("deliveryConfirmedAt: null");
    expect(route).toContain("redeliveryRequired: true");
  });

});
