import { createHash } from 'node:crypto';
import prisma from '../../lib/prisma.js';
import { REQUIRED_CONSENTS, isConsentDocumentPublishable, type RequiredConsent } from './consent.catalog.js';

export const CONSENT_LEGAL_TEMPLATE_TYPES: Record<string, string> = {
  terms_of_service: 'TERMS_OF_SERVICE',
  privacy_policy: 'PRIVACY_POLICY',
  data_processing: 'PATIENT_DATA_CONSENT',
  ai_assistant: 'PATIENT_AI_CONSENT',
  ai_image_analysis: 'PATIENT_AI_IMAGE_CONSENT',
};

export interface LegalConsentDocumentReadiness {
  ready: boolean;
  locale: 'ru' | 'kk' | null;
  unresolvedVariables: string[];
  reason: string | null;
  sha256: string | null;
}

/**
 * Publication gate shared by all legal templates. Contract variables are
 * intentionally allowed here; they are resolved when a partner-specific
 * immutable document snapshot is generated.
 */
export function inspectLegalTemplateApproval(content: string): { ready: boolean; locale: 'ru' | 'kk' | null; reason: string | null } {
  const frontMatter = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\s*\r?\n|$)/);
  if (!frontMatter) return { ready: false, locale: null, reason: 'LEGAL_FRONT_MATTER_MISSING' };

  const metadata = frontMatter[1];
  const status = metadata.match(/^status:\s*['"]?([A-Za-z_]+)['"]?\s*$/im)?.[1]?.toUpperCase();
  const reviewRequired = metadata.match(/^requires_legal_review:\s*['"]?(true|false)['"]?\s*$/im)?.[1]?.toLowerCase();
  if (status !== 'PUBLISHED' || reviewRequired !== 'false') {
    return { ready: false, locale: null, reason: 'LEGAL_APPROVAL_METADATA_INCOMPLETE' };
  }

  const rawLocale = metadata.match(/^language:\s*['"]?([A-Za-z-]+)['"]?\s*$/im)?.[1]?.toLowerCase();
  const locale = rawLocale === 'ru' || rawLocale === 'kk' ? rawLocale : null;
  if (!locale) return { ready: false, locale: null, reason: 'LEGAL_DOCUMENT_LOCALE_MISSING' };
  if (content.trim().length < 300) return { ready: false, locale, reason: 'LEGAL_DOCUMENT_CONTENT_TOO_SHORT' };
  return { ready: true, locale, reason: null };
}

/**
 * A database status alone is not enough to enable click-wrap. Require an
 * explicit approved front-matter state, a supported locale, and no remaining
 * template placeholders in the exact text shown to the user.
 */
export function inspectLegalConsentDocument(content: string): LegalConsentDocumentReadiness {
  const frontMatter = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\s*\r?\n|$)/);
  if (!frontMatter) {
    return { ready: false, locale: null, unresolvedVariables: [], reason: 'LEGAL_FRONT_MATTER_MISSING', sha256: null };
  }

  const metadata = frontMatter[1];
  const status = metadata.match(/^status:\s*['"]?([A-Za-z_]+)['"]?\s*$/im)?.[1]?.toUpperCase();
  const reviewRequired = metadata.match(/^requires_legal_review:\s*['"]?(true|false)['"]?\s*$/im)?.[1]?.toLowerCase();

  if (status !== 'PUBLISHED' || reviewRequired !== 'false') {
    return { ready: false, locale: null, unresolvedVariables: [], reason: 'LEGAL_APPROVAL_METADATA_INCOMPLETE', sha256: null };
  }

  const rawLocale = metadata.match(/^language:\s*['"]?([A-Za-z-]+)['"]?\s*$/im)?.[1]?.toLowerCase();
  const locale = rawLocale === 'ru' || rawLocale === 'kk' ? rawLocale : null;
  if (!locale) {
    return { ready: false, locale: null, unresolvedVariables: [], reason: 'LEGAL_DOCUMENT_LOCALE_MISSING', sha256: null };
  }

  const unresolvedVariables = [...new Set(
    Array.from(content.matchAll(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g), (match) => match[1]),
  )].sort();
  if (unresolvedVariables.length) {
    return { ready: false, locale, unresolvedVariables, reason: 'LEGAL_DOCUMENT_VARIABLES_UNRESOLVED', sha256: null };
  }

  if (content.trim().length < 300) {
    return { ready: false, locale, unresolvedVariables: [], reason: 'LEGAL_DOCUMENT_CONTENT_TOO_SHORT', sha256: null };
  }

  return {
    ready: true,
    locale,
    unresolvedVariables: [],
    reason: null,
    sha256: createHash('sha256').update(content, 'utf8').digest('hex'),
  };
}

async function loadLatestPublishedConsentTemplateVersions() {
  const templateTypes = [...new Set(Object.values(CONSENT_LEGAL_TEMPLATE_TYPES))];
  const templates = await prisma.legalTemplate.findMany({
    where: { type: { in: templateTypes as any[] } },
    include: {
      versions: {
        where: { status: 'PUBLISHED' },
        orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
        take: 1,
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  const byType = new Map<string, { template: (typeof templates)[number]; version: (typeof templates)[number]['versions'][number] }>();
  for (const template of templates) {
    const published = template.versions[0];
    if (!published) continue;
    const type = String(template.type);
    if (!byType.has(type)) byType.set(type, { template, version: published });
  }
  return byType;
}

/** Runtime consent registry: static audience/purpose policy + latest approved DB text. */
export async function getEffectiveConsentCatalog(): Promise<RequiredConsent[]> {
  const byType = await loadLatestPublishedConsentTemplateVersions();
  return REQUIRED_CONSENTS.map((item) => {
    const templateType = CONSENT_LEGAL_TEMPLATE_TYPES[item.type];
    const selected = templateType ? byType.get(templateType) : undefined;
    if (!selected) return item;

    const readiness = inspectLegalConsentDocument(selected.version.content);
    if (!readiness.ready || !readiness.sha256 || !readiness.locale) {
      return {
        ...item,
        documentStatus: 'DRAFT' as const,
        documentHash: null,
      };
    }

    return {
      ...item,
      version: `${selected.version.version}.0`,
      title: selected.template.name || item.title,
      documentStatus: 'PUBLISHED' as const,
      documentHash: readiness.sha256,
      documentLocale: readiness.locale,
    };
  });
}

export async function getConsentCatalogItem(type: string): Promise<RequiredConsent | null> {
  return (await getEffectiveConsentCatalog()).find((item) => item.type === type) || null;
}

/** Exact published text whose hash is attached to a consent evidence event. */
export async function getCurrentConsentDocument(type: string, requestedVersion?: string) {
  const templateType = CONSENT_LEGAL_TEMPLATE_TYPES[type];
  if (!templateType) return null;

  let selected: { template: any; version: any } | undefined;
  if (requestedVersion !== undefined) {
    const match = /^(\\d+)\\.0$/.exec(requestedVersion);
    if (!match) return null;
    const versionNumber = Number(match[1]);
    if (!Number.isSafeInteger(versionNumber) || versionNumber < 1) return null;

    // A user may still need to inspect the exact edition they were shown,
    // even after it has been superseded and archived. Historical viewing
    // never grants acceptance: upsertConsent compares against the live edition.
    const templates = await prisma.legalTemplate.findMany({
      where: { type: templateType as any },
      include: {
        versions: {
          where: { version: versionNumber, status: { in: ['PUBLISHED', 'ARCHIVED'] } },
          orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
          take: 1,
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    const template = templates.find((item) => item.versions[0]);
    if (template?.versions[0]) selected = { template, version: template.versions[0] };
  } else {
    const consent = await getConsentCatalogItem(type);
    if (!consent || !isConsentDocumentPublishable(consent)) return null;
    selected = (await loadLatestPublishedConsentTemplateVersions()).get(templateType);
  }

  if (!selected) return null;
  const readiness = inspectLegalConsentDocument(selected.version.content);
  if (!readiness.ready || !readiness.sha256 || !readiness.locale) return null;

  const version = `${selected.version.version}.0`;
  if (requestedVersion && requestedVersion !== version) return null;

  return {
    type,
    templateType,
    title: selected.template.name,
    version,
    locale: readiness.locale,
    content: selected.version.content,
    sha256: readiness.sha256,
    publishedAt: selected.version.publishedAt,
  };
}
