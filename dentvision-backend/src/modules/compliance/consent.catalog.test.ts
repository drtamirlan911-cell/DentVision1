import { describe, expect, it } from 'vitest'
import {
  computeConsentStatus,
  audienceMatches,
  requiredVersionFor,
  audienceForRole,
  consentAuditDetails,
  isConsentDocumentPublishable,
  type RequiredConsent,
} from './consent.catalog.js'

const CATALOG: RequiredConsent[] = [
  { type: 'terms', version: '2.0', audience: ['all'], title: 'Terms', mandatory: true, documentStatus: 'PUBLISHED', documentLocale: 'ru', purposeCode: 'TEST', documentHash: 'a'.repeat(64), link: '/terms' },
  { type: 'data', version: '1.0', audience: ['patient'], title: 'Data', mandatory: true, documentStatus: 'PUBLISHED', documentLocale: 'ru', purposeCode: 'TEST', documentHash: 'a'.repeat(64), link: '/data' },
  { type: 'offer', version: '3.0', audience: ['clinic', 'supplier'], title: 'Offer', mandatory: true, documentStatus: 'PUBLISHED', documentLocale: 'ru', purposeCode: 'TEST', documentHash: 'a'.repeat(64), link: '/offer' },
  { type: 'marketing', version: '1.0', audience: ['all'], title: 'Marketing', mandatory: false, documentStatus: 'PUBLISHED', documentLocale: 'ru', purposeCode: 'TEST', documentHash: 'a'.repeat(64), link: '/marketing' },
]

describe('audienceMatches', () => {
  it('matches "all" for any audience', () => {
    expect(audienceMatches(CATALOG[0], 'patient')).toBe(true)
    expect(audienceMatches(CATALOG[0], 'clinic')).toBe(true)
  })
  it('matches only listed audiences otherwise', () => {
    expect(audienceMatches(CATALOG[1], 'patient')).toBe(true)
    expect(audienceMatches(CATALOG[1], 'clinic')).toBe(false)
  })
})

describe('computeConsentStatus', () => {
  it('marks a never-recorded mandatory consent as missing → pending', () => {
    const s = computeConsentStatus(CATALOG, [], 'clinic')
    // clinic sees: terms (all), offer (clinic), marketing (all)
    const terms = s.items.find((i) => i.type === 'terms')!
    expect(terms.status).toBe('missing')
    expect(s.pending).toContain('terms')
    expect(s.pending).toContain('offer')
    expect(s.allSatisfied).toBe(false)
  })

  it('marks an accepted current-version consent as accepted', () => {
    const s = computeConsentStatus(CATALOG, [{ type: 'terms', version: '2.0', accepted: true, documentHash: 'a'.repeat(64), documentLocale: 'ru', purposeCode: 'TEST' }], 'all')
    expect(s.items.find((i) => i.type === 'terms')!.status).toBe('accepted')
  })

  it('marks an accepted OLD-version consent as stale → re-acceptance', () => {
    const s = computeConsentStatus(CATALOG, [{ type: 'terms', version: '1.0', accepted: true }], 'all')
    const terms = s.items.find((i) => i.type === 'terms')!
    expect(terms.status).toBe('stale')
    expect(terms.acceptedVersion).toBe('1.0')
    expect(s.pending).toContain('terms')
  })

  it('treats accepted:false as missing', () => {
    const s = computeConsentStatus(CATALOG, [{ type: 'terms', version: '2.0', accepted: false, documentHash: 'a'.repeat(64), documentLocale: 'ru', purposeCode: 'TEST' }], 'all')
    expect(s.items.find((i) => i.type === 'terms')!.status).toBe('missing')
  })

  it('excludes consents that do not apply to the audience', () => {
    const s = computeConsentStatus(CATALOG, [], 'clinic')
    expect(s.items.find((i) => i.type === 'data')).toBeUndefined() // patient-only
  })

  it('non-mandatory consents never block allSatisfied', () => {
    const s = computeConsentStatus(CATALOG, [
      { type: 'terms', version: '2.0', accepted: true, documentHash: 'a'.repeat(64), documentLocale: 'ru', purposeCode: 'TEST' },
    ], 'patient')
    // patient needs terms + data; marketing is optional
    expect(s.pending).toEqual(['data'])
    const marketing = s.items.find((i) => i.type === 'marketing')!
    expect(marketing.mandatory).toBe(false)
    expect(marketing.status).toBe('missing')
  })

  it('allSatisfied once every mandatory applicable consent is current', () => {
    const s = computeConsentStatus(CATALOG, [
      { type: 'terms', version: '2.0', accepted: true, documentHash: 'a'.repeat(64), documentLocale: 'ru', purposeCode: 'TEST' },
      { type: 'offer', version: '3.0', accepted: true, documentHash: 'a'.repeat(64), documentLocale: 'ru', purposeCode: 'TEST' },
    ], 'clinic')
    expect(s.allSatisfied).toBe(true)
    expect(s.pending).toEqual([])
  })
})

describe('requiredVersionFor', () => {
  it('returns the catalog version or null', () => {
    // Against the real catalog exports
    expect(requiredVersionFor('terms_of_service')).toBe('1.0')
    expect(requiredVersionFor('nonexistent')).toBeNull()
  })
})

describe('audienceForRole', () => {
  it('maps suppliers, centers, labs, patients, clinics', () => {
    expect(audienceForRole({ organizationType: 'Supplier' })).toBe('supplier')
    expect(audienceForRole({ organizationType: 'DiagnosticCenter' })).toBe('center')
    expect(audienceForRole({ organizationType: 'Laboratory' })).toBe('lab')
    expect(audienceForRole({ role: 'patient' })).toBe('patient')
    expect(audienceForRole({ role: 'owner', organizationType: 'Clinic' })).toBe('clinic')
    expect(audienceForRole({})).toBe('all')
  })
  it('marks draft AI documents unpublished and does not let them count as accepted', () => {
    const draft: RequiredConsent = { type: 'ai_assistant', version: '1.0', audience: ['patient'], title: 'AI', documentStatus: 'DRAFT', mandatory: false, link: '/patient-ai-consent' };
    const status = computeConsentStatus([draft], [{ type: 'ai_assistant', version: '1.0', accepted: true }], 'patient');
    expect(status.items[0].status).toBe('unpublished');
    expect(status.items[0].documentStatus).toBe('DRAFT');
    expect(status.allSatisfied).toBe(true);
  });

  it('does not treat a legacy accepted row as proof of the exact published document', () => {
    const published: RequiredConsent = {
      type: 'data_processing', version: '1.0', audience: ['patient'], title: 'Clinical data',
      documentStatus: 'PUBLISHED', purposeCode: 'PATIENT_CLINICAL_DATA', documentLocale: 'ru',
      documentHash: 'b'.repeat(64), mandatory: true, link: '/data-processing',
    };
    const legacy = computeConsentStatus([published], [{ type: 'data_processing', version: '1.0', accepted: true }], 'patient');
    expect(legacy.allSatisfied).toBe(false);
    expect(legacy.items[0].status).toBe('stale');

    const matchingEvidence = computeConsentStatus([published], [{
      type: 'data_processing', version: '1.0', accepted: true,
      documentHash: 'b'.repeat(64), documentLocale: 'ru', purposeCode: 'PATIENT_CLINICAL_DATA',
    }], 'patient');
    expect(matchingEvidence.allSatisfied).toBe(true);
    expect(matchingEvidence.items[0].status).toBe('accepted');

    const changedHash = computeConsentStatus([published], [{
      type: 'data_processing', version: '1.0', accepted: true,
      documentHash: 'a'.repeat(64), documentLocale: 'ru', purposeCode: 'PATIENT_CLINICAL_DATA',
    }], 'patient');
    expect(changedHash.items[0].status).toBe('stale');

    const draft: RequiredConsent = { ...published, documentStatus: 'DRAFT', documentHash: null };
    const unpublished = computeConsentStatus([draft], [{
      type: 'data_processing', version: '1.0', accepted: true,
      documentHash: 'b'.repeat(64), documentLocale: 'ru', purposeCode: 'PATIENT_CLINICAL_DATA',
    }], 'patient');
    expect(unpublished.allSatisfied).toBe(false);
    expect(unpublished.items[0].status).toBe('unpublished');
  });

  it('builds server-derived metadata for consent accept and revoke events', () => {
    const item: RequiredConsent = {
      type: 'ai_assistant', version: '2.0', audience: ['patient'], title: 'AI',
      documentStatus: 'DRAFT', purposeCode: 'PATIENT_AI_ASSISTANT', documentLocale: 'ru',
      documentHash: null, mandatory: false, link: '/patient-ai-consent',
    };
    expect(consentAuditDetails(item, true)).toEqual({
      consentType: 'ai_assistant', accepted: true, documentVersion: '2.0',
      documentStatus: 'DRAFT', purposeCode: 'PATIENT_AI_ASSISTANT', documentLocale: 'ru',
      documentHash: null, documentLink: '/patient-ai-consent',
    });
    expect(consentAuditDetails(item, false).accepted).toBe(false);
  });


  it('allows a consent only when the document is published and has a valid SHA-256 hash', () => {
    const base: RequiredConsent = {
      type: 'terms', version: '2.0', audience: ['all'], title: 'Terms', mandatory: true,
      documentStatus: 'PUBLISHED', documentLocale: 'ru', purposeCode: 'PLATFORM_TERMS',
      link: '/terms', documentHash: 'a'.repeat(64),
    };
    expect(isConsentDocumentPublishable(base)).toBe(true);
    expect(isConsentDocumentPublishable({ ...base, documentStatus: 'DRAFT' })).toBe(false);
    expect(isConsentDocumentPublishable({ ...base, documentHash: null })).toBe(false);
    expect(isConsentDocumentPublishable({ ...base, documentHash: 'bad-hash' })).toBe(false);
    expect(isConsentDocumentPublishable({ ...base, documentLocale: undefined })).toBe(false);
  });

})