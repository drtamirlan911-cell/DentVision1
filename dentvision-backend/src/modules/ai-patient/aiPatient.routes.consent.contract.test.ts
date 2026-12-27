import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/ai-patient/aiPatient.routes.ts'),
  'utf8',
);

describe('patient AI consent catalogue contracts', () => {
  it('reports the current database-published edition to the patient UI', () => {
    expect(source).toContain('getConsentCatalogItem(AI_CONSENT_TYPE)');
    expect(source).toContain("getConsentCatalogItem('ai_image_analysis')");
    expect(source).toContain('consentDocumentStatus: assistantConsentDocument?.documentStatus ?? \'DRAFT\'');
    expect(source).toContain('imageConsentDocumentStatus: imageConsentDocument?.documentStatus ?? \'DRAFT\'');
    expect(source).toContain('consentDocumentVersion: assistantConsentDocument?.version ?? null');
    expect(source).toContain('imageConsentDocumentVersion: imageConsentDocument?.version ?? null');
    expect(source).not.toContain('REQUIRED_CONSENTS.find');
  });

  it('records audit metadata from the same effective document edition used for acceptance', () => {
    expect(source).toContain('const displayedVersion = typeof req.body.version === \'string\' ? req.body.version : undefined');
    expect(source).toContain('accepted ? displayedVersion : undefined');
    expect(source).toContain('getConsentAuditEvidence(req.user.id, AI_CONSENT_TYPE, record.version, accepted)');
    expect(source).toContain('details: { ...auditEvidence, clinicId: patient?.clinicId ?? null }');
    expect(source).not.toContain('consentAuditDetails(AI_CONSENT_DOCUMENT!');
  });
});
