export interface MedicalLabDirectOrderingPolicy {
  active: boolean;
  directOrderingEnabled: boolean;
  prescriptionRequired: boolean;
  preparationInstructions?: string | null;
}

export function isMedicalLabDirectOrderingEligible(test: MedicalLabDirectOrderingPolicy): boolean {
  return test.active === true && test.directOrderingEnabled === true && test.prescriptionRequired === false;
}

export function requiresMedicalLabPreparationConfirmation(test: Pick<MedicalLabDirectOrderingPolicy, 'preparationInstructions'>): boolean {
  return Boolean(String(test.preparationInstructions || '').trim());
}

export function canConvertMedicalLabDirectIntake(input: {
  status: string;
  source: string;
  privacyNoticeAcceptedAt: Date | string | null;
  identityVerified: boolean;
  preparationConfirmed: boolean;
  specimenType: string;
  test: MedicalLabDirectOrderingPolicy;
}): { ok: true } | { ok: false; reason: 'wrong_status' | 'wrong_source' | 'privacy_missing' | 'identity_unverified' | 'test_ineligible' | 'preparation_unconfirmed' | 'specimen_missing' } {
  if (input.source !== 'WALK_IN' && input.source !== 'PUBLIC_ONLINE') return { ok: false, reason: 'wrong_source' };
  if (input.status !== 'contacted') return { ok: false, reason: 'wrong_status' };
  if (!input.privacyNoticeAcceptedAt) return { ok: false, reason: 'privacy_missing' };
  if (!input.identityVerified) return { ok: false, reason: 'identity_unverified' };
  if (!isMedicalLabDirectOrderingEligible(input.test)) return { ok: false, reason: 'test_ineligible' };
  if (requiresMedicalLabPreparationConfirmation(input.test) && !input.preparationConfirmed) return { ok: false, reason: 'preparation_unconfirmed' };
  if (String(input.specimenType || '').trim().length < 2) return { ok: false, reason: 'specimen_missing' };
  return { ok: true };
}
