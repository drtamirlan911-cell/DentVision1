import { createHash, randomUUID } from 'node:crypto';
import prisma from '../../lib/prisma.js';
import { createDraftDocumentsForPartner, normalizePartnerLegalDetails, onboardPartner, requiredLegalDocumentTypes } from './legal.service.js';

/**
 * Resolve the legal partner for the active DentVision organization.
 *
 * Legal identity is organization-scoped. The user remains the signer/operator,
 * but the contract package belongs to the active organization so one person can
 * safely operate several clinics, labs, suppliers, academies, etc.
 *
 * Legacy accounts without an organization context are supported only when the
 * user has a single legal partner. If multiple partners exist, callers must
 * select an organization explicitly instead of silently choosing the wrong one.
 */
export async function getLegalPartnerForContext(userId: string, organizationId?: string | null) {
  if (organizationId) {
    const rows = await prisma.$queryRaw<Array<{ partner_id: string }>>`
      SELECT "partner_id"
      FROM "legal_partner_contexts"
      WHERE "organization_id" = ${organizationId}
      LIMIT 1
    `;
    if (!rows[0]) return null;
    return prisma.legalPartner.findUnique({
      where: { id: rows[0].partner_id },
      include: { documents: { select: { id: true, status: true, templateId: true, version: true } } },
    });
  }

  const partners = await prisma.legalPartner.findMany({
    where: { userId },
    include: { documents: { select: { id: true, status: true, templateId: true, version: true } } },
    orderBy: { createdAt: 'desc' },
    take: 2,
  });
  return partners.length === 1 ? partners[0] : null;
}

/**
 * Partner onboarding must be retry-safe and organization-scoped. Domain
 * onboarding endpoints call this after they have created/recovered their
 * organization. A retry for the same organization reuses its legal package;
 * another organization owned by the same user gets a separate package.
 */
export async function ensureLegalTrustPackage(input: {
  userId: string;
  organizationId: string;
  type: string;
  legalName: string;
  bin?: string | null;
  director?: string | null;
  address?: string | null;
  iban?: string | null;
  phone?: string | null;
  email?: string | null;
  commission?: number | null;
  legalDetails?: Record<string, string> | null;
}) {
  const existing = await getLegalPartnerForContext(input.userId, input.organizationId);
  if (existing) {
    const requestedDetails = normalizePartnerLegalDetails(input.legalDetails);
    const currentDetails = normalizePartnerLegalDetails(existing.legalDetails);
    const detailsChanged = JSON.stringify(requestedDetails) !== JSON.stringify(currentDetails)
      && Object.keys(requestedDetails).length > 0;
    const partnerForDocuments = detailsChanged
      ? await prisma.legalPartner.update({
          where: { id: existing.id },
          data: { legalDetails: { ...currentDetails, ...requestedDetails } },
        })
      : existing;
    const completion = await createDraftDocumentsForPartner(
      partnerForDocuments,
      input.userId,
      detailsChanged ? {} : { onlyMissing: true },
    );
    const refreshed = await prisma.legalPartner.findUnique({
      where: { id: existing.id },
      include: { documents: { select: { id: true, status: true, templateId: true, version: true } } },
    });
    return {
      created: false,
      partner: refreshed || existing,
      documents: refreshed?.documents || existing.documents,
      createdDocuments: completion.documents,
      missingTypes: completion.missingTypes,
      unsupportedType: completion.unsupportedType,
    };
  }

  const result = await onboardPartner({
    userId: input.userId,
    type: input.type,
    legalName: input.legalName,
    bin: input.bin || '',
    director: input.director || '',
    address: input.address || '',
    iban: input.iban || '',
    phone: input.phone || '',
    email: input.email || '',
    commission: input.commission,
    legalDetails: normalizePartnerLegalDetails(input.legalDetails),
  }, input.userId);

  if (result.unsupportedType || result.missingTypes.length || !result.partner) {
    return {
      created: false,
      partner: null,
      documents: [],
      createdDocuments: [],
      missingTypes: result.missingTypes,
      unsupportedType: result.unsupportedType,
    };
  }

  try {
    await prisma.$executeRaw`
      INSERT INTO "legal_partner_contexts" ("id", "organization_id", "partner_id")
      VALUES (${randomUUID()}, ${input.organizationId}, ${result.partner.id})
    `;
  } catch (error: any) {
    // Concurrent retries can race on the organization unique key. Return the
    // winner's package instead of exposing a duplicate-package error.
    const code = error?.code || error?.meta?.code;
    if (code !== 'P2002' && !String(error?.message || '').includes('duplicate key')) throw error;
    const raced = await getLegalPartnerForContext(input.userId, input.organizationId);
    if (!raced) throw error;
    return { created: false, partner: raced, documents: raced.documents, createdDocuments: [], missingTypes: [], unsupportedType: false as const };
  }

  return { created: true, partner: result.partner, documents: result.documents, createdDocuments: result.documents, missingTypes: [], unsupportedType: false as const };
}

/**
 * True only when the backend has recorded evidence from an approved Kazakhstan
 * qualified-signature provider. A DentVision click-wrap acknowledgement is
 * intentionally insufficient for EDS-based organisation verification.
 */
export interface KazakhstanEdsSigningPayloadInput {
  id: string;
  documentNumber: string;
  partnerId: string;
  templateId: string;
  version: number;
  content: string;
}

/**
 * Canonical, version-bound payload that an NCALayer/eGov adapter must ask the
 * signer to sign. The tuple prevents a valid signature from being replayed
 * against another partner, document or edited version.
 */
export function buildKazakhstanEdsSigningPayload(input: KazakhstanEdsSigningPayloadInput): string {
  return JSON.stringify([
    'DentVision-KZ-EDS-v1',
    input.id,
    input.documentNumber,
    input.partnerId,
    input.templateId,
    input.version,
    input.content,
  ]);
}

export function hashKazakhstanEdsSigningPayload(input: KazakhstanEdsSigningPayloadInput): string {
  return createHash('sha256').update(buildKazakhstanEdsSigningPayload(input), 'utf8').digest('hex');
}

export function hasVerifiedKazakhstanEds(document: {
  id?: string | null;
  documentNumber?: string | null;
  partnerId?: string | null;
  templateId?: string | null;
  version?: number | null;
  content?: string | null;
  status?: string | null;
  ecpStatus?: string | null;
  ecpProvider?: string | null;
  ecpCertSerial?: string | null;
  ecpSignature?: string | null;
  ecpSignedAt?: Date | string | null;
  ecpVerificationStatus?: string | null;
  ecpVerifiedAt?: Date | string | null;
  ecpCertificateFingerprint?: string | null;
  ecpSignedPayloadHash?: string | null;
}): boolean {
  const provider = String(document.ecpProvider || '').trim().toLowerCase();
  const approvedProvider = provider === 'ncalayer' || provider === 'egov';
  const parseableDate = (value: Date | string | null | undefined): boolean => {
    if (!value) return false;
    const date = value instanceof Date ? value : new Date(value);
    return !Number.isNaN(date.getTime());
  };
  const sha256 = (value: string | null | undefined): boolean =>
    typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);

  const payloadFieldsPresent = Boolean(
    String(document.id || '').trim()
    && String(document.documentNumber || '').trim()
    && String(document.partnerId || '').trim()
    && String(document.templateId || '').trim()
    && Number.isInteger(document.version)
    && typeof document.content === 'string',
  );
  const currentPayloadHash = payloadFieldsPresent
    ? hashKazakhstanEdsSigningPayload({
        id: document.id!,
        documentNumber: document.documentNumber!,
        partnerId: document.partnerId!,
        templateId: document.templateId!,
        version: document.version!,
        content: document.content!,
      })
    : null;

  // Metadata from a browser callback is not proof. Until the server-side
  // adapter validates the NCALayer/eGov certificate chain, signature and
  // exact signed payload, these verification-only fields stay unset. The
  // stored hash must also match the current immutable document revision.
  return String(document.status || '').trim().toUpperCase() === 'PUBLISHED'
    && String(document.ecpStatus || '').trim().toLowerCase() === 'signed'
    && approvedProvider
    && Boolean(String(document.ecpCertSerial || '').trim())
    && Boolean(String(document.ecpSignature || '').trim())
    && parseableDate(document.ecpSignedAt)
    && String(document.ecpVerificationStatus || '').trim().toUpperCase() === 'VERIFIED'
    && parseableDate(document.ecpVerifiedAt)
    && sha256(document.ecpCertificateFingerprint)
    && sha256(document.ecpSignedPayloadHash)
    && Boolean(currentPayloadHash && document.ecpSignedPayloadHash?.toLowerCase() === currentPayloadHash);
}
/**
 * Server-side capability gate. A generated document is not treated as a
 * signature. Protected partner capabilities can require every mandatory
 * document to reach an explicitly accepted/signed state before activation.
 */
export async function hasExecutedLegalPrerequisites(
  userId: string,
  organizationId?: string | null,
  requiredTypes?: string[],
) {
  const partner = await getLegalPartnerForContext(userId, organizationId);
  if (!partner) {
    return {
      ok: false,
      reason: organizationId ? 'LEGAL_PARTNER_MISSING' as const : 'LEGAL_CONTEXT_REQUIRED' as const,
    };
  }

  const fullPartner = await prisma.legalPartner.findUnique({
    where: { id: partner.id },
    include: { documents: { include: { template: true }, orderBy: { createdAt: 'desc' } } },
  });
  if (!fullPartner) return { ok: false, reason: 'LEGAL_PARTNER_MISSING' as const };

  const expectedTypes = requiredTypes?.length
    ? requiredTypes.map((type) => String(type).toUpperCase())
    : requiredLegalDocumentTypes(fullPartner.type);
  if (expectedTypes.length === 0) {
    return { ok: false, reason: 'LEGAL_DOCUMENT_TYPES_UNSUPPORTED' as const };
  }

  const documentsByType = new Map<string, (typeof fullPartner.documents)[number]>();
  // The newest legal document snapshot for each required template type is the
  // one whose own publication and EDS evidence must be valid.
  for (const document of fullPartner.documents) {
    const type = String(document.template.type).toUpperCase();
    if (!documentsByType.has(type)) documentsByType.set(type, document);
  }
  const missingTypes = expectedTypes.filter((type) => !documentsByType.has(type));
  if (missingTypes.length) {
    return {
      ok: false,
      reason: 'LEGAL_DOCUMENTS_MISSING' as const,
      missingTypes,
    };
  }

  const docs = expectedTypes
    .map((type) => documentsByType.get(type)!)
    .filter(Boolean);
  const unsigned = docs.filter((doc) => !hasVerifiedKazakhstanEds(doc));
  if (unsigned.length) {
    return {
      ok: false,
      reason: 'LEGAL_SIGNATURE_REQUIRED' as const,
      documentIds: unsigned.map((doc) => doc.id),
    };
  }

  return { ok: true as const, partnerId: fullPartner.id, documentIds: docs.map((doc) => doc.id) };
}
