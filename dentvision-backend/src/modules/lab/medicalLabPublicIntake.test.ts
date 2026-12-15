import { describe, expect, it } from 'vitest';
import {
  isPublicMedicalLabOrderableTest,
  normalizeMedicalLabPublicCustomerName,
  normalizeMedicalLabPublicPhone,
  resolvePublicMedicalLabBranch,
} from './medicalLabPublicIntake.js';

describe('public medical-lab intake eligibility', () => {
  it('exposes only active tests explicitly approved for non-prescription self-ordering', () => {
    expect(isPublicMedicalLabOrderableTest({ active: true, directOrderingEnabled: true, prescriptionRequired: false })).toBe(true);
    expect(isPublicMedicalLabOrderableTest({ active: true, directOrderingEnabled: false, prescriptionRequired: false })).toBe(false);
    expect(isPublicMedicalLabOrderableTest({ active: true, directOrderingEnabled: true, prescriptionRequired: true })).toBe(false);
    expect(isPublicMedicalLabOrderableTest({ active: false, directOrderingEnabled: true, prescriptionRequired: false })).toBe(false);
  });
  it('normalizes customer names and caps the stored value', () => {
    expect(normalizeMedicalLabPublicCustomerName('  Иванов  \t\n Иван  ')).toBe('Иванов Иван');
    expect(normalizeMedicalLabPublicCustomerName('x'.repeat(180))).toHaveLength(160);
  });
  it('normalizes and validates contact phones', () => {
    expect(normalizeMedicalLabPublicPhone('+7 (701) 234-56-78')).toBe('77012345678');
    expect(normalizeMedicalLabPublicPhone('123')).toBeNull();
    expect(normalizeMedicalLabPublicPhone('letters only')).toBeNull();
  });
  it('requires a valid branch selection when there is no unique default', () => {
    expect(resolvePublicMedicalLabBranch([{ id: 'one', active: true }])).toEqual({ ok: true, branchId: 'one' });
    expect(resolvePublicMedicalLabBranch([{ id: 'one' }, { id: 'two', isDefault: true }])).toEqual({ ok: true, branchId: 'two' });
    expect(resolvePublicMedicalLabBranch([{ id: 'one' }, { id: 'two' }])).toEqual({ ok: false, reason: 'branch_required' });
    expect(resolvePublicMedicalLabBranch([{ id: 'one' }, { id: 'two' }], 'missing')).toEqual({ ok: false, reason: 'branch_unavailable' });
  });
});
