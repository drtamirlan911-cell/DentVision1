import { describe, expect, it } from 'vitest';
import {
  parsePartnerLocationServices,
  partnerServiceVerticalForOrganization,
  serviceIdFieldForVertical,
  serviceVerticalAllowedForPartner,
} from './partnerLocationServices.js';

describe('partner location service mapping policy', () => {
  it('accepts existing catalog service references with explicit tiyn overrides', () => {
    const parsed = parsePartnerLocationServices([{
      vertical: 'DIAGNOSTIC_STUDY',
      serviceId: 'study-1',
      priceMinorOverride: '125050',
      turnaroundValue: 45,
      turnaroundUnit: 'MINUTES',
    }]);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.services[0]).toEqual({
        vertical: 'DIAGNOSTIC_STUDY',
        serviceId: 'study-1',
        priceMinorOverride: '125050',
        turnaroundValue: 45,
        turnaroundUnit: 'MINUTES',
      });
    }
  });

  it('allows a catalog service to inherit the default catalog price and turnaround', () => {
    const parsed = parsePartnerLocationServices([{
      vertical: 'MEDICAL_LAB_TEST',
      serviceId: 'blood-test-1',
    }]);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.services[0].priceMinorOverride).toBeNull();
      expect(parsed.services[0].turnaroundValue).toBeNull();
      expect(parsed.services[0].turnaroundUnit).toBeNull();
    }
  });

  it('normalizes service IDs and rejects duplicate service mappings', () => {
    expect(parsePartnerLocationServices([
      { vertical: 'MEDICAL_LAB_TEST', serviceId: 'test-1' },
      { vertical: 'MEDICAL_LAB_TEST', serviceId: 'test-1' },
    ]).ok).toBe(false);
  });

  it('rejects negative, fractional, malformed and over-precision prices', () => {
    for (const price of ['-1', '1.50', '1e4', '999999999999999999']) {
      expect(parsePartnerLocationServices([{
        vertical: 'DENTAL_LAB_SERVICE',
        serviceId: 'dental-1',
        priceMinorOverride: price,
      }]).ok).toBe(false);
    }
  });

  it('requires a turnaround value and a vertical-appropriate unit', () => {
    expect(parsePartnerLocationServices([{
      vertical: 'MEDICAL_LAB_TEST',
      serviceId: 'test-1',
      turnaroundValue: 2,
    }]).ok).toBe(false);
    expect(parsePartnerLocationServices([{
      vertical: 'DENTAL_LAB_SERVICE',
      serviceId: 'dental-1',
      turnaroundValue: 5,
      turnaroundUnit: 'HOURS',
    }]).ok).toBe(false);
  });

  it('rejects unknown fields and too many mappings', () => {
    expect(parsePartnerLocationServices([{ vertical: 'DIAGNOSTIC_STUDY', serviceId: 'study-1', organizationId: 'foreign' }]).ok).toBe(false);
    expect(parsePartnerLocationServices(Array.from({ length: 101 }, (_, index) => ({
      vertical: 'DIAGNOSTIC_STUDY',
      serviceId: `study-${index}`,
    }))).ok).toBe(false);
  });

  it('resolves partner vertical only from canonical organization and known legacy identity', () => {
    expect(partnerServiceVerticalForOrganization({
      type: 'DIAGNOSTIC_CENTER',
      originalType: 'DiagnosticCenter',
    })).toBe('DIAGNOSTIC_CENTER');
    expect(partnerServiceVerticalForOrganization({
      type: 'LABORATORY',
      originalType: 'Laboratory',
      settings: { laboratoryType: 'DENTAL_LAB' },
    })).toBe('DENTAL_LAB');
    expect(partnerServiceVerticalForOrganization({
      type: 'LABORATORY',
      originalType: 'Laboratory',
      settings: { selfServiceType: 'MEDICAL_LAB' },
    })).toBe('MEDICAL_LAB');
    expect(partnerServiceVerticalForOrganization({
      type: 'LABORATORY',
      originalType: 'Supplier',
      settings: { laboratoryType: 'DENTAL_LAB' },
    })).toBeNull();
  });

  it('keeps service IDs in their own catalog and vertical', () => {
    expect(serviceIdFieldForVertical('DIAGNOSTIC_STUDY')).toBe('diagnosticStudyId');
    expect(serviceIdFieldForVertical('MEDICAL_LAB_TEST')).toBe('laboratoryTestId');
    expect(serviceIdFieldForVertical('DENTAL_LAB_SERVICE')).toBe('dentalLabServiceId');
    expect(serviceVerticalAllowedForPartner('DIAGNOSTIC_CENTER', 'DIAGNOSTIC_STUDY')).toBe(true);
    expect(serviceVerticalAllowedForPartner('MEDICAL_LAB', 'DENTAL_LAB_SERVICE')).toBe(false);
  });
});
