import { describe, expect, it } from 'vitest';
import { CONSENT_LEGAL_TEMPLATE_TYPES, inspectLegalConsentDocument, inspectLegalTemplateApproval } from './consentDocuments.service.js';

const approved = `---
document_id: CONSENT-01
type: consent
version: 1.0
status: PUBLISHED
language: ru
requires_legal_review: false
---

Полный утверждённый текст согласия. ${'Сведения и цели обработки должны быть прямо раскрыты субъекту. '.repeat(8)}
`;

describe('legal template approval readiness', () => {
  const reviewedTemplate = `---
document_id: CONTRACT-01
type: clinic_agreement
version: 1.0
status: PUBLISHED
language: ru
requires_legal_review: false
---

Полная утверждённая версия договора с параметрами и условиями сторон. ${'Текст договора. '.repeat(30)} {{ClinicBIN}}
`;

  it('allows documented partner variables in a reviewed B2B template', () => {
    const result = inspectLegalTemplateApproval(reviewedTemplate);
    expect(result.ready).toBe(true);
    expect(result.locale).toBe('ru');
    expect(result.reason).toBeNull();
  });

  it('rejects B2B template if review is pending or locale is missing', () => {
    expect(inspectLegalTemplateApproval(reviewedTemplate.replace('requires_legal_review: false', 'requires_legal_review: true')).ready)
      .toBe(false);
    expect(inspectLegalTemplateApproval(reviewedTemplate.replace('language: ru', 'language: en')).reason)
      .toBe('LEGAL_DOCUMENT_LOCALE_MISSING');
  });
});
describe('published consent document readiness', () => {

  it('keeps image analysis consent separate from text AI assistant consent', () => {
    expect(CONSENT_LEGAL_TEMPLATE_TYPES.ai_assistant).toBe('PATIENT_AI_CONSENT');
    expect(CONSENT_LEGAL_TEMPLATE_TYPES.ai_image_analysis).toBe('PATIENT_AI_IMAGE_CONSENT');
    expect(CONSENT_LEGAL_TEMPLATE_TYPES.ai_assistant).not.toBe(CONSENT_LEGAL_TEMPLATE_TYPES.ai_image_analysis);
  });

  it('hashes only approved, complete text in a supported locale', () => {
    const result = inspectLegalConsentDocument(approved);
    expect(result.ready).toBe(true);
    expect(result.locale).toBe('ru');
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.reason).toBeNull();
  });

  it('rejects draft or legally unreviewed front matter', () => {
    expect(inspectLegalConsentDocument(approved.replace('status: PUBLISHED', 'status: DRAFT')).reason)
      .toBe('LEGAL_APPROVAL_METADATA_INCOMPLETE');
    expect(inspectLegalConsentDocument(approved.replace('requires_legal_review: false', 'requires_legal_review: true')).ready)
      .toBe(false);
  });

  it('rejects unresolved legal and provider placeholders', () => {
    const result = inspectLegalConsentDocument(approved.replace('Полный', '{{PLATFORM_BIN}}'));
    expect(result.ready).toBe(false);
    expect(result.reason).toBe('LEGAL_DOCUMENT_VARIABLES_UNRESOLVED');
    expect(result.unresolvedVariables).toContain('PLATFORM_BIN');
  });

  it('rejects missing front matter or unsupported locale', () => {
    expect(inspectLegalConsentDocument('Plain text '.repeat(100)).reason)
      .toBe('LEGAL_FRONT_MATTER_MISSING');
    expect(inspectLegalConsentDocument(approved.replace('language: ru', 'language: en')).reason)
      .toBe('LEGAL_DOCUMENT_LOCALE_MISSING');
  });
});
