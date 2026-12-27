/**
 * Canonical Markdown legal-document registry used by the create-only seed.
 * Patient consents use distinct enum values; they must never collide with the
 * general platform privacy policy or AI policy.
 *
 * Every source file is still DRAFT. Seeding does not approve or publish it.
 */
export const LEGAL_TEMPLATE_FILE_TYPES = {
  'clinic-agreement.md': 'CLINIC_AGREEMENT',
  'diagnostics-agreement.md': 'DIAGNOSTICS_AGREEMENT',
  'laboratory-agreement.md': 'LABORATORY_AGREEMENT',
  'supplier-agreement.md': 'SUPPLIER_AGREEMENT',
  'lecturer-agreement.md': 'LECTURER_AGREEMENT',
  'academy-agreement.md': 'ACADEMY_AGREEMENT',
  'nda.md': 'NDA',
  'dpa.md': 'DPA',
  'sla.md': 'SLA',
  'privacy-policy.md': 'PRIVACY_POLICY',
  'terms-of-service.md': 'TERMS_OF_SERVICE',
  'ai-policy.md': 'AI_POLICY',
  'cookie-policy.md': 'COOKIE_POLICY',
  'marketplace-offer.md': 'MARKETPLACE_AGREEMENT',
  'patient-personal-data-consent.md': 'PATIENT_DATA_CONSENT',
  'patient-ai-consent.md': 'PATIENT_AI_CONSENT',
  'patient-ai-image-consent.md': 'PATIENT_AI_IMAGE_CONSENT',
} as const;

export type LegalTemplateSourceFile = keyof typeof LEGAL_TEMPLATE_FILE_TYPES;
export type LegalTemplateType = (typeof LEGAL_TEMPLATE_FILE_TYPES)[LegalTemplateSourceFile];

export function getLegalTemplateType(fileName: string): LegalTemplateType | null {
  return Object.prototype.hasOwnProperty.call(LEGAL_TEMPLATE_FILE_TYPES, fileName)
    ? LEGAL_TEMPLATE_FILE_TYPES[fileName as LegalTemplateSourceFile]
    : null;
}
