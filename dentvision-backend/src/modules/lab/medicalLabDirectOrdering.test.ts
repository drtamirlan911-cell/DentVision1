import { describe, expect, it } from 'vitest';
import { canConvertMedicalLabDirectIntake, isMedicalLabDirectOrderingEligible } from './medicalLabDirectOrdering.js';

const eligible = { active: true, directOrderingEnabled: true, prescriptionRequired: false, preparationInstructions: 'Натощак 8 часов' };

describe('medical laboratory direct-order eligibility', () => {
  it('fails closed unless the active test is explicitly enabled and does not require a prescription', () => {
    expect(isMedicalLabDirectOrderingEligible({ active: true, directOrderingEnabled: false, prescriptionRequired: false })).toBe(false);
    expect(isMedicalLabDirectOrderingEligible({ active: true, directOrderingEnabled: true, prescriptionRequired: true })).toBe(false);
    expect(isMedicalLabDirectOrderingEligible({ active: false, directOrderingEnabled: true, prescriptionRequired: false })).toBe(false);
    expect(isMedicalLabDirectOrderingEligible(eligible)).toBe(true);
  });
  it('requires a contacted walk-in, privacy acknowledgement, staff identity check and preparation confirmation', () => {
    const valid = { status: 'contacted', source: 'WALK_IN', privacyNoticeAcceptedAt: new Date(), identityVerified: true, preparationConfirmed: true, specimenType: 'Кровь', test: eligible };
    expect(canConvertMedicalLabDirectIntake(valid)).toEqual({ ok: true });
    expect(canConvertMedicalLabDirectIntake({ ...valid, status: 'pending' })).toEqual({ ok: false, reason: 'wrong_status' });
    expect(canConvertMedicalLabDirectIntake({ ...valid, source: 'PUBLIC_ONLINE' })).toEqual({ ok: true });
    expect(canConvertMedicalLabDirectIntake({ ...valid, privacyNoticeAcceptedAt: null })).toEqual({ ok: false, reason: 'privacy_missing' });
    expect(canConvertMedicalLabDirectIntake({ ...valid, identityVerified: false })).toEqual({ ok: false, reason: 'identity_unverified' });
    expect(canConvertMedicalLabDirectIntake({ ...valid, preparationConfirmed: false })).toEqual({ ok: false, reason: 'preparation_unconfirmed' });
    expect(canConvertMedicalLabDirectIntake({ ...valid, specimenType: ' ' })).toEqual({ ok: false, reason: 'specimen_missing' });
  });
  it('accepts a public enquiry only after staff identity and preparation checks', () => {
    const valid = {
      status: 'contacted', source: 'PUBLIC_ONLINE', privacyNoticeAcceptedAt: new Date(),
      identityVerified: true, preparationConfirmed: true, specimenType: 'Кровь', test: eligible,
    };
    expect(canConvertMedicalLabDirectIntake(valid)).toEqual({ ok: true });
    expect(canConvertMedicalLabDirectIntake({ ...valid, identityVerified: false })).toEqual({ ok: false, reason: 'identity_unverified' });
  });

  it('blocks prescription-required tests even when every intake checkbox is satisfied', () => {
    const result = canConvertMedicalLabDirectIntake({
      status: 'contacted', source: 'WALK_IN', privacyNoticeAcceptedAt: new Date(), identityVerified: true,
      preparationConfirmed: true, specimenType: 'Кровь', test: { ...eligible, prescriptionRequired: true },
    });
    expect(result).toEqual({ ok: false, reason: 'test_ineligible' });
  });
});
