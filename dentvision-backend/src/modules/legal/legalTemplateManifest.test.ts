import { describe, expect, it } from 'vitest';
import { getLegalTemplateType, LEGAL_TEMPLATE_FILE_TYPES } from './legalTemplateManifest.js';

describe('legal template source manifest', () => {
  it('maps every legal markdown source file exactly once', () => {
    expect(Object.keys(LEGAL_TEMPLATE_FILE_TYPES).sort()).toEqual([
      'academy-agreement.md',
      'ai-policy.md',
      'clinic-agreement.md',
      'cookie-policy.md',
      'diagnostics-agreement.md',
      'dpa.md',
      'laboratory-agreement.md',
      'lecturer-agreement.md',
      'marketplace-offer.md',
      'nda.md',
      'patient-ai-consent.md',
      'patient-ai-image-consent.md',
      'patient-personal-data-consent.md',
      'privacy-policy.md',
      'sla.md',
      'supplier-agreement.md',
      'terms-of-service.md',
    ]);
  });

  it('maps the independent academy agreement', () => {
    expect(getLegalTemplateType('academy-agreement.md')).toBe('ACADEMY_AGREEMENT');
  });

  it('keeps patient consents separate from platform policies', () => {
    expect(getLegalTemplateType('patient-personal-data-consent.md')).toBe('PATIENT_DATA_CONSENT');
    expect(getLegalTemplateType('patient-ai-consent.md')).toBe('PATIENT_AI_CONSENT');
    expect(getLegalTemplateType('patient-ai-image-consent.md')).toBe('PATIENT_AI_IMAGE_CONSENT');
    expect(getLegalTemplateType('privacy-policy.md')).toBe('PRIVACY_POLICY');
    expect(getLegalTemplateType('ai-policy.md')).toBe('AI_POLICY');
  });

  it('does not invent a type for unknown markdown files', () => {
    expect(getLegalTemplateType('unmapped.md')).toBeNull();
  });
});
