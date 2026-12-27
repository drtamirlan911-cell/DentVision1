import prisma from '../../lib/prisma.js';
import { inspectLegalTemplateApproval } from '../compliance/consentDocuments.service.js';
import { generateDocumentNumber, nextSequenceFromDb } from './legal.number.js';
import { writeAuditLog } from './legal.audit.js';
import { buildPlatformVars } from './legal.constants.js';
import { getPlatformSettings } from './legal.platform-settings.js';
import { STANDARD_SUPPLIER_TAKE_RATE_PERCENT } from '../billing/partnerEconomics.js';

export async function getDashboardStats() {
  const [documents, partners, templates, expiringSoon] = await Promise.all([
    prisma.legalDocument.findMany({ select: { status: true, id: true } }),
    prisma.legalPartner.count(),
    prisma.legalTemplate.count({ where: { versions: { some: { status: 'PUBLISHED' } } } }),
    prisma.legalDocument.count({ where: { expirationDate: { lte: new Date(Date.now() + 30 * 86400000), gte: new Date() } } }),
  ]);
  const byStatus: Record<string, number> = {};
  documents.forEach(d => { byStatus[d.status] = (byStatus[d.status] || 0) + 1; });
  return { totalDocuments: documents.length, byStatus, totalPartners: partners, totalTemplates: templates, expiringSoon };
}

const RE_ANY = /\{\{(\w+)\}\}/g;

export function substituteVariables(content: string, variables: Record<string, any>): string {
  return content.replace(RE_ANY, (_, name) => {
    const val = variables[name];
    // Keep unresolved placeholders explicit in a DRAFT instead of disguising
    // missing legal identifiers with an em dash or invented fallback value.
    return val !== null && val !== undefined && String(val).trim() !== ''
      ? String(val)
      : `{{${name}}}`;
  });
}

export async function buildDocumentContent(templateId: string, variables: Record<string, any>): Promise<string> {
  const template = await prisma.legalTemplate.findUnique({
    where: { id: templateId },
    include: { versions: { where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' }, take: 1 } },
  });
  if (!template) throw new Error('Template not found');
  const versionContent = template.versions[0]?.content;
  if (!versionContent) throw new Error('Template has no published version');
  const dbSettings = await getPlatformSettings().catch(() => ({}));
  const merged = { ...buildPlatformVars(), ...dbSettings, ...(template.variables as any), ...variables };
  return substituteVariables(versionContent, merged);
}

export async function createDocumentFromTemplate(templateId: string, partnerId: string, variables: Record<string, any>, createdBy: string, options?: { effectiveDate?: string; expirationDate?: string; linkedDocs?: string[] }) {
  const template = await prisma.legalTemplate.findUnique({ where: { id: templateId } });
  if (!template) throw new Error('Template not found');
  const docNumber = generateDocumentNumber(template.type, await nextSequenceFromDb());
  const content = await buildDocumentContent(templateId, { ...variables, ContractNumber: docNumber, DocumentNumber: docNumber, auto: docNumber });
  const doc = await prisma.legalDocument.create({
    data: {
      documentNumber: docNumber,
      templateId,
      partnerId,
      content,
      variables,
      effectiveDate: options?.effectiveDate ? new Date(options.effectiveDate) : undefined,
      expirationDate: options?.expirationDate ? new Date(options.expirationDate) : undefined,
      linkedDocs: options?.linkedDocs ?? [],
      createdBy,
    },
  });
  await prisma.legalDocumentVersion.create({
    data: { documentId: doc.id, version: 1, content, status: 'DRAFT', createdBy },
  });
  await writeAuditLog({ documentId: doc.id, action: 'CREATED', toStatus: 'DRAFT', toVersion: 1, performedBy: createdBy });
    return doc;
}

const FORWARD_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['REVIEW'],
  REVIEW: ['APPROVED', 'CANCELLED'],
  APPROVED: ['PUBLISHED'],
  PUBLISHED: ['ARCHIVED', 'EXPIRED'],
  ARCHIVED: [],
  EXPIRED: [],
  CANCELLED: [],
};

export async function changeDocumentStatus(documentId: string, newStatus: string, performedBy: string, changelog?: string) {
  const transition = await prisma.$transaction(async (tx) => {
    // Serialize state changes against edits and other simultaneous transitions.
    await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "legal_documents" WHERE "id" = ${documentId} FOR UPDATE`;
    const doc = await tx.legalDocument.findUnique({ where: { id: documentId } });
    if (!doc) throw new Error('Document not found');

    const allowed = FORWARD_TRANSITIONS[doc.status] ?? [];
    if (!allowed.includes(newStatus)) {
      throw new Error(`Cannot transition from ${doc.status} to ${newStatus}. Allowed: ${allowed.join(', ')}`);
    }

    const latestSnapshot = await tx.legalDocumentVersion.findFirst({
      where: { documentId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const previousHistoryVersion = Math.max(doc.version, latestSnapshot?.version || 0);
    const nextHistoryVersion = previousHistoryVersion + 1;

    const updated = await tx.legalDocument.update({
      where: { id: documentId },
      data: {
        status: newStatus as any,
        approvedBy: ['APPROVED', 'PUBLISHED'].includes(newStatus) ? performedBy : undefined,
      },
    });

    // A lifecycle transition creates an immutable history snapshot but does
    // not change the signed content revision held on LegalDocument.version.
    // That revision changes only when document content itself is edited.
    await tx.legalDocumentVersion.create({
      data: {
        documentId,
        version: nextHistoryVersion,
        content: doc.content,
        status: newStatus as any,
        changelog,
        createdBy: performedBy,
      },
    });

    return {
      updated,
      fromStatus: doc.status,
      toStatus: newStatus,
      fromHistoryVersion: previousHistoryVersion,
      toHistoryVersion: nextHistoryVersion,
      contentRevision: doc.version,
    };
  });

  await writeAuditLog({
    documentId,
    action: 'STATUS_CHANGED',
    fromStatus: transition.fromStatus,
    toStatus: transition.toStatus,
    fromVersion: transition.fromHistoryVersion,
    toVersion: transition.toHistoryVersion,
    diff: {
      status: { from: transition.fromStatus, to: transition.toStatus },
      contentRevision: transition.contentRevision,
    },
    performedBy,
  });
  return transition.updated;
}
export const DOCUMENTS_PER_TYPE: Record<string, string[]> = {
  CLINIC: ['CLINIC_AGREEMENT', 'NDA', 'DPA'],
  DIAGNOSTIC_CENTER: ['DIAGNOSTICS_AGREEMENT', 'NDA'],
  LABORATORY: ['LABORATORY_AGREEMENT', 'NDA'],
  DENTAL_LAB: ['LABORATORY_AGREEMENT', 'NDA'],
  SUPPLIER: ['SUPPLIER_AGREEMENT', 'NDA'],
  LECTURER: ['LECTURER_AGREEMENT', 'NDA'],
  EDUCATION_CENTER: ['ACADEMY_AGREEMENT', 'NDA'],
  RESELLER: ['SUPPLIER_AGREEMENT', 'NDA'],
  CORPORATE: ['CLINIC_AGREEMENT', 'NDA'],
};

/** Required published template types for a given legal partner package. */
export function requiredLegalDocumentTypes(partnerType: string): string[] {
  return [...(DOCUMENTS_PER_TYPE[String(partnerType || '').trim().toUpperCase()] || [])];
}

const PARTNER_LEGAL_DETAIL_KEYS = new Set([
  'ClinicDirectorTitle', 'ClinicLicense', 'ClinicBank', 'ClinicBIC', 'ClinicKBE',
  'DiagnosticCenterDirectorTitle', 'DiagnosticCenterDoc', 'DiagnosticCenterLicense', 'DiagnosticCenterBank', 'DiagnosticCenterBIC',
  'LabDirectorTitle', 'LabDirectorDoc', 'LabPermits', 'LabBank', 'LabBIC',
  'SupplierDirectorDoc', 'SupplierDirectorTitle', 'SupplierBank', 'SupplierBIC', 'SupplierKBE',
  'LecturerDoc', 'LecturerStatus', 'LecturerID', 'LecturerIIN', 'LecturerBank', 'LecturerBIC', 'LecturerInvoice',
  'AcademyAuthority', 'AcademyBankDetails',
  'ReceivingPartyBank', 'NDATerm', 'NDApenalty',
]);

export function normalizePartnerLegalDetails(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!PARTNER_LEGAL_DETAIL_KEYS.has(key) || typeof value !== 'string') continue;
    const normalized = value.trim();
    if (normalized.length > 1_000) continue;
    result[key] = normalized;
  }
  return result;
}
/**
 * Build a type-correct variable map for partner-specific legal snapshots.
 * Extra legal details may only fill partner-owned placeholders; they cannot
 * override DentVision's platform identity or banking variables.
 */
function buildPartnerTemplateVariables(partner: any): Record<string, any> {
  const type = String(partner.type || '').trim().toUpperCase();
  const prefix = ['CLINIC', 'CORPORATE'].includes(type) ? 'Clinic'
    : type === 'DIAGNOSTIC_CENTER' ? 'DiagnosticCenter'
    : ['LABORATORY', 'DENTAL_LAB'].includes(type) ? 'Lab'
    : ['SUPPLIER', 'RESELLER'].includes(type) ? 'Supplier'
    : type === 'LECTURER' ? 'Lecturer'
    : type === 'EDUCATION_CENTER' ? 'Academy'
    : 'Partner';
  const commission = partner.commission == null ? null : Number(partner.commission);
  const legalDetails = normalizePartnerLegalDetails(partner.legalDetails);

  const legalName = partner.legalName || '';
  const bin = partner.bin || '';
  const director = partner.director || '';
  const address = partner.address || '';
  const iban = partner.iban || '';
  const phone = partner.phone || '';
  const email = partner.email || '';

  const variables: Record<string, any> = {
    PartnerName: legalName,
    PartnerBIN: bin,
    PartnerDirector: director,
    PartnerAddress: address,
    PartnerIBAN: iban,
    PartnerPhone: phone,
    PartnerEmail: email,
    [`${prefix}Name`]: legalName,
    [`${prefix}BIN`]: bin,
    [`${prefix}Director`]: director,
    [`${prefix}Address`]: address,
    [`${prefix}IBAN`]: iban,
    [`${prefix}Phone`]: phone,
    [`${prefix}Email`]: email,
    ClinicIBAN: iban,
    AcademyLegalName: type === 'EDUCATION_CENTER' ? legalName : '',
    AcademyBIN: type === 'EDUCATION_CENTER' ? bin : '',
    AcademyDirector: type === 'EDUCATION_CENTER' ? director : '',
    AcademyAddress: type === 'EDUCATION_CENTER' ? address : '',
    ReceivingParty: legalName,
    ReceivingPartyAddress: address,
    ReceivingPartyBIN: bin,
    ReceivingPartyIBAN: iban,
    Commission: commission,
    CommissionPercent: commission,
    CommissionRate: commission,
    LabCommission: commission,
    MarketplaceCommission: commission,
    Subscription: partner.subscriptionId || partner.plan || '',
    Plan: partner.plan || '',
    ContractNumber: '',
    DocumentNumber: '',
  };

  for (const [key, value] of Object.entries(legalDetails)) variables[key] = value;
  const partnerBankKey = String(prefix) + 'Bank';
  variables.ReceivingPartyBank = legalDetails[partnerBankKey] || legalDetails.AcademyBankDetails || '';
  return variables;
}

/**
 * Create a new immutable draft snapshot for every required legal template.
 * Existing LegalDocument/LegalDocumentVersion rows are never overwritten.
 * This is used after a partner's legal details change or an owner explicitly
 * requests a fresh draft set.
 */
export async function createDraftDocumentsForPartner(
  partner: {
    id: string;
    type: string;
    legalName?: string | null;
    bin?: string | null;
    director?: string | null;
    address?: string | null;
    iban?: string | null;
    phone?: string | null;
    email?: string | null;
    commission?: unknown;
  },
  createdBy: string,
  options: { onlyMissing?: boolean } = {},
) {
  const requiredTypes = requiredLegalDocumentTypes(partner.type);
  if (requiredTypes.length === 0) {
    return { documents: [], missingTypes: [], unsupportedType: true as const };
  }

  const templates = await prisma.legalTemplate.findMany({
    where: {
      type: { in: requiredTypes as any[] },
      versions: { some: { status: 'PUBLISHED' } },
    },
    include: {
      versions: {
        where: { status: 'PUBLISHED' },
        orderBy: { version: 'desc' },
        take: 1,
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const latestTemplateByType = new Map<string, (typeof templates)[number]>();
  for (const template of templates) {
    const published = template.versions[0];
    if (!published || !inspectLegalTemplateApproval(published.content).ready) continue;
    const type = String(template.type).toUpperCase();
    if (!latestTemplateByType.has(type)) latestTemplateByType.set(type, template);
  }
  const missingTypes = requiredTypes.filter((type) => !latestTemplateByType.has(type));
  if (missingTypes.length) {
    return { documents: [], missingTypes, unsupportedType: false as const };
  }

  let typesToCreate = requiredTypes;
  if (options.onlyMissing) {
    const existingDocuments = await prisma.legalDocument.findMany({
      where: { partnerId: partner.id },
      select: { template: { select: { type: true } } },
    });
    const existingTypes = new Set(existingDocuments.map((document) => String(document.template.type).toUpperCase()));
    typesToCreate = requiredTypes.filter((requiredType) => !existingTypes.has(requiredType));
  }

  const variables = buildPartnerTemplateVariables(partner);

  const documents = [];
  for (const templateType of typesToCreate) {
    const template = latestTemplateByType.get(templateType)!;
    documents.push(
      await createDocumentFromTemplate(template.id, partner.id, variables, createdBy),
    );
  }

  return { documents, missingTypes: [], unsupportedType: false as const };
}

export async function onboardPartner(data: any, createdBy: string) {
  const partnerType = String(data.type || '').trim().toUpperCase();
  const requiredTypes = requiredLegalDocumentTypes(partnerType);
  if (requiredTypes.length === 0) {
    return {
      partner: null,
      documents: [],
      missingTypes: [],
      unsupportedType: true as const,
    };
  }

  // Preflight the complete legal package before creating the partner row.
  // Never return an apparently onboarded organisation with only a subset of
  // its mandatory agreements because a published template is missing.
  const templates = await prisma.legalTemplate.findMany({
    where: {
      type: { in: requiredTypes as any[] },
      versions: { some: { status: 'PUBLISHED' } },
    },
    include: {
      versions: {
        where: { status: 'PUBLISHED' },
        orderBy: { version: 'desc' },
        take: 1,
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  const latestTemplateByType = new Map<string, (typeof templates)[number]>();
  for (const template of templates) {
    const published = template.versions[0];
    if (!published || !inspectLegalTemplateApproval(published.content).ready) continue;
    const type = String(template.type).toUpperCase();
    if (!latestTemplateByType.has(type)) latestTemplateByType.set(type, template);
  }
  const missingTypes = requiredTypes.filter((type) => !latestTemplateByType.has(type));
  if (missingTypes.length) {
    return {
      partner: null,
      documents: [],
      missingTypes,
      unsupportedType: false as const,
    };
  }

  const partner = await prisma.legalPartner.create({
    data: { ...data, type: partnerType, legalDetails: normalizePartnerLegalDetails(data.legalDetails), createdBy },
  });
  const vars = buildPartnerTemplateVariables({ ...data, type: partnerType });

  const documents = [];
  for (const templateType of requiredTypes) {
    const template = latestTemplateByType.get(templateType)!;
    documents.push(await createDocumentFromTemplate(template.id, partner.id, vars, createdBy));
  }
  return {
    partner,
    documents,
    missingTypes: [],
    unsupportedType: false as const,
  };
}
