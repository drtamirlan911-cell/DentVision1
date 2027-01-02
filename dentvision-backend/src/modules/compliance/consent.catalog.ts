/**
 * Click-wrap consent catalog — the single source of truth for which agreements
 * each kind of party must accept, and the CURRENT version of each. Acceptance
 * is recorded per (user, type) in the `Consent` model; bumping a version here
 * makes previously-accepted consents "stale" so the party is re-prompted
 * (re-acceptance) without any data migration.
 */

export type ConsentAudience =
  | 'all'
  | 'patient'
  | 'clinic'
  | 'supplier'
  | 'center'
  | 'lab'
  | 'lecturer';

export interface RequiredConsent {
  type: string;
  version: string;
  audience: ConsentAudience[];
  title: string;
  /** Blocks "all satisfied" until accepted; non-mandatory are informational. */
  mandatory: boolean;
  /** Draft documents cannot be accepted by users or used to authorize processing. */
  documentStatus?: 'DRAFT' | 'PUBLISHED';
  /** Stable processing purpose code; must match the approved disclosure. */
  purposeCode?: string;
  /** Locale of the exact document shown to the subject. */
  documentLocale?: 'ru' | 'kk';
  /** SHA-256 of the approved rendered legal text; null until published and verified. */
  documentHash?: string | null;
  /** Where the full text lives (for the UI to link/render). */
  link?: string;
}

/** Bump a `version` to force re-acceptance of that agreement across all parties. */
export const REQUIRED_CONSENTS: RequiredConsent[] = [
  { type: 'terms_of_service', version: '1.0', audience: ['all'], title: 'Пользовательское соглашение', documentStatus: 'DRAFT', purposeCode: 'PLATFORM_TERMS', documentLocale: 'ru', documentHash: null, mandatory: true, link: '/terms' },
  { type: 'privacy_policy', version: '1.0', audience: ['all'], title: 'Политика конфиденциальности', documentStatus: 'DRAFT', purposeCode: 'PRIVACY_DISCLOSURE', documentLocale: 'ru', documentHash: null, mandatory: true, link: '/privacy' },
  { type: 'data_processing', version: '1.0', audience: ['patient'], title: 'Согласие на обработку персональных и медицинских данных', documentStatus: 'DRAFT', purposeCode: 'PATIENT_CLINICAL_DATA', documentLocale: 'ru', documentHash: null, mandatory: true, link: '/data-processing' },
  // B2B terms are accepted by the legally authorised organisation signatory
  // through the organisation legal-document + EDS workflow, not by every staff account.
  { type: 'platform_offer', version: '1.0', audience: ['clinic', 'supplier', 'center', 'lab', 'lecturer'], title: 'Публичная оферта платформы DentVision', documentStatus: 'DRAFT', purposeCode: 'PLATFORM_OFFER', documentLocale: 'ru', documentHash: null, mandatory: false, link: '/offer' },
  // Non-mandatory for portal access, but no AI processing until the separate
  // purpose-specific text has been legally approved and published.
  { type: 'ai_assistant', version: '1.0', audience: ['patient'], title: 'Согласие на обработку медицинских данных ИИ-ассистентом', documentStatus: 'DRAFT', purposeCode: 'PATIENT_AI_ASSISTANT', documentLocale: 'ru', documentHash: null, mandatory: false, link: '/patient-ai-consent' },
  // Radiograph analysis is a separate purpose and requires separate consent.
  { type: 'ai_image_analysis', version: '1.0', audience: ['patient'], title: 'Согласие на анализ снимков ИИ', documentStatus: 'DRAFT', purposeCode: 'PATIENT_AI_IMAGE_ANALYSIS', documentLocale: 'ru', documentHash: null, mandatory: false, link: '/ai-image-consent' },
];

export type ConsentState = 'accepted' | 'stale' | 'missing' | 'unpublished';

export interface ConsentStatusItem {
  type: string;
  title: string;
  requiredVersion: string;
  acceptedVersion: string | null;
  status: ConsentState;
  mandatory: boolean;
  documentStatus?: 'DRAFT' | 'PUBLISHED';
  link?: string;
}

export interface ConsentStatus {
  items: ConsentStatusItem[];
  /** Mandatory consents still missing or stale (empty ⇒ click-wrap satisfied). */
  pending: string[];
  allSatisfied: boolean;
}

export function audienceMatches(consent: RequiredConsent, audience: ConsentAudience): boolean {
  return consent.audience.includes('all') || consent.audience.includes(audience);
}

/** Current required version for a type (used when recording an acceptance). */
export function requiredVersionFor(type: string): string | null {
  return REQUIRED_CONSENTS.find((c) => c.type === type)?.version ?? null;
}

/**
 * Pure: given the catalog, a user's recorded consents, and the party's audience,
 * classify each applicable agreement as accepted / stale (version changed) /
 * missing, and report which mandatory ones are still pending.
 */
export function computeConsentStatus(
  required: RequiredConsent[],
  existing: Array<{
    type: string;
    version: string;
    accepted: boolean;
    documentHash?: string | null;
    documentLocale?: string | null;
    purposeCode?: string | null;
  }>,
  audience: ConsentAudience,
): ConsentStatus {
  const byType = new Map(existing.map((c) => [c.type, c]));
  const items: ConsentStatusItem[] = [];

  for (const r of required) {
    if (!audienceMatches(r, audience)) continue;
    const cur = byType.get(r.type);
    let status: ConsentState;
    // A current Consent row is only a mutable status pointer. It is not
    // evidence of which legal wording was displayed. Require a matching
    // append-only acceptance event for the exact published text.
    if (!isConsentDocumentPublishable(r)) status = 'unpublished';
    else if (!cur || !cur.accepted) status = 'missing';
    else if (
      cur.version !== r.version
      || cur.documentHash !== r.documentHash
      || cur.documentLocale !== r.documentLocale
      || cur.purposeCode !== r.purposeCode
    ) status = 'stale';
    else status = 'accepted';
    items.push({
      type: r.type,
      title: r.title,
      requiredVersion: r.version,
      acceptedVersion: cur?.accepted ? cur.version : null,
      status,
      mandatory: r.mandatory,
      documentStatus: r.documentStatus,
      link: r.link,
    });
  }

  const pending = items.filter((i) => i.mandatory && i.status !== 'accepted').map((i) => i.type);
  return { items, pending, allSatisfied: pending.length === 0 };
}


/** A document is eligible for click-wrap only after legal approval and a verified immutable content hash. */
export function isConsentDocumentPublishable(consent: RequiredConsent): boolean {
  return consent.documentStatus === 'PUBLISHED'
    && typeof consent.documentHash === 'string'
    && /^[a-f0-9]{64}$/i.test(consent.documentHash)
    && Boolean(consent.documentLocale && consent.purposeCode && consent.link);
}

/** Server-derived evidence attached to every consent acceptance/revocation event. */
export function consentAuditDetails(consent: RequiredConsent, accepted: boolean): Record<string, unknown> {
  return {
    consentType: consent.type,
    accepted,
    documentVersion: consent.version,
    documentStatus: consent.documentStatus ?? 'LEGACY_UNVERIFIED',
    purposeCode: consent.purposeCode ?? 'UNSPECIFIED',
    documentLocale: consent.documentLocale ?? null,
    documentHash: consent.documentHash ?? null,
    documentLink: consent.link ?? null,
  };
}

/** Map a user role / org type to the consent audience it must satisfy. */
export function audienceForRole(input: {
  role?: string | null;
  organizationType?: string | null;
  personType?: string | null;
}): ConsentAudience {
  const org = String(input.organizationType || '').toLowerCase();
  const person = String(input.personType || '').toLowerCase();
  const role = String(input.role || '').toLowerCase();
  if (org.includes('supplier') || role.includes('supplier')) return 'supplier';
  if (org.includes('diagnostic') || org.includes('center')) return 'center';
  if (org.includes('lab')) return 'lab';
  if (person.includes('lecturer') || role.includes('lecturer')) return 'lecturer';
  if (role === 'patient' || person.includes('patient')) return 'patient';
  if (org.includes('clinic') || role === 'owner' || role === 'admin' || role === 'doctor') return 'clinic';
  return 'all';
}
