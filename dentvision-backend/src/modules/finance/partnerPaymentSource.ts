export type PartnerPaymentSource = 'PARTNER_ORDER' | 'PARTNER_REFERRAL_CASH';

export const PARTNER_PAYMENT_SOURCES = {
  ORDER: 'PARTNER_ORDER',
  REFERRAL_CASH: 'PARTNER_REFERRAL_CASH',
} as const;

export interface PartnerPaymentSourceIdentity { domain: string; sellerType: string; refType: string; }

/** Resolve the immutable source identity for a partner credit or its refund. */
export function resolvePartnerPaymentSourceIdentity(
  vertical: 'DIAGNOSTIC_3D' | 'MEDICAL_ANALYSIS' | 'DENTAL_LAB',
  source: PartnerPaymentSource = 'PARTNER_ORDER',
): PartnerPaymentSourceIdentity | null {
  if (source === 'PARTNER_REFERRAL_CASH') {
    if (vertical === 'DENTAL_LAB') return null;
    return { domain: 'diagnostics', sellerType: 'PARTNER', refType: 'partner_referral_cash' };
  }
  if (source !== 'PARTNER_ORDER') return null;
  if (vertical === 'DIAGNOSTIC_3D') return { domain: 'diagnostics', sellerType: 'DIAGNOSTIC_CENTER', refType: 'diagnostic_booking' };
  if (vertical === 'MEDICAL_ANALYSIS') return { domain: 'medical_lab', sellerType: 'LABORATORY', refType: 'medical_lab_order' };
  return { domain: 'dental_lab', sellerType: 'LABORATORY', refType: 'dental_lab_order' };
}