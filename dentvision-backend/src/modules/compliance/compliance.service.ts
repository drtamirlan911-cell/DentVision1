import prisma from '../../lib/prisma.js';
import { assertCurrentConsentVersion } from './consentVersion.js';
import { CONSENT_LEGAL_TEMPLATE_TYPES, getEffectiveConsentCatalog, getConsentCatalogItem, inspectLegalConsentDocument } from './consentDocuments.service.js';
export { getConsentCatalogItem } from './consentDocuments.service.js';
import { canReadLegacyAiActionDetails } from './aiActionVisibility.js';
import {
  computeConsentStatus,
  type ConsentAudience,
} from './consent.catalog.js';

// ─── CONSENTS ───

export async function getConsents(userId: string) {
  return prisma.consent.findMany({
    where: { userId },
    select: { id: true, type: true, version: true, accepted: true, createdAt: true, updatedAt: true },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Click-wrap status for a user: which required agreements are accepted / stale /
 * missing for their audience, and whether all mandatory ones are satisfied.
 */
/** Read-only, current-user consent evidence; sensitive IP values are never returned. */
export async function getConsentHistory(userId: string) {
  return prisma.consentEvent.findMany({
    where: { userId },
    select: {
      id: true,
      type: true,
      version: true,
      accepted: true,
      documentHash: true,
      documentLocale: true,
      documentStatus: true,
      purposeCode: true,
      documentLink: true,
      createdAt: true,
    },
    orderBy: { eventSequence: 'desc' },
    take: 100,
  });
}

export async function getRequiredConsents(userId: string, audience: ConsentAudience = 'all') {
  type ConsentEvidenceRow = {
    type: string;
    version: string;
    accepted: boolean;
    eventVersion: string | null;
    eventAccepted: boolean | null;
    documentHash: string | null;
    documentLocale: string | null;
    purposeCode: string | null;
  };

  // One parameterized query reads each current consent row and its latest
  // immutable evidence event. The auth middleware needs one DB round trip.
  const rows = await prisma.$queryRaw<ConsentEvidenceRow[]>`
    SELECT
      c."type" AS "type",
      c."version" AS "version",
      c."accepted" AS "accepted",
      latest."version" AS "eventVersion",
      latest."accepted" AS "eventAccepted",
      latest."documentHash" AS "documentHash",
      latest."documentLocale" AS "documentLocale",
      latest."purposeCode" AS "purposeCode"
    FROM "consents" AS c
    LEFT JOIN LATERAL (
      SELECT
        e."version",
        e."accepted",
        e."documentHash",
        e."documentLocale",
        e."purposeCode"
      FROM "consent_events" AS e
      WHERE e."userId" = c."userId"
        AND e."type" = c."type"
      ORDER BY e."eventSequence" DESC
      LIMIT 1
    ) AS latest ON TRUE
    WHERE c."userId" = ${userId}
  `;

  const evidence = rows.map((consent) => {
    const matchesLatestEvent = Boolean(
      consent.accepted === true
      && consent.eventAccepted === true
      && consent.eventVersion === consent.version
    );
    return {
      type: consent.type,
      version: consent.version,
      accepted: consent.accepted,
      documentHash: matchesLatestEvent ? consent.documentHash : null,
      documentLocale: matchesLatestEvent ? consent.documentLocale : null,
      purposeCode: matchesLatestEvent ? consent.purposeCode : null,
    };
  });

  const catalog = await getEffectiveConsentCatalog();
  const status = computeConsentStatus(catalog, evidence, audience);
  return {
    ...status,
    items: status.items.map((item) => ({
      ...item,
      link: item.link && item.requiredVersion
        ? `${item.link}${item.link.includes('?') ? '&' : '?'}version=${encodeURIComponent(item.requiredVersion)}`
        : item.link,
    })),
  };
}

/**
 * Strict authorization primitive for protected workflows.
 * Unlike the general click-wrap gate, this never fails open: a database error
 * is an authorization failure, not permission to process protected data.
 */
export async function assertCurrentConsent(
  userId: string,
  audience: ConsentAudience,
  requiredTypes?: string[],
) {
  const status = await getRequiredConsents(userId, audience);
  const applicable = requiredTypes?.length
    ? status.items.filter((item) => requiredTypes.includes(item.type))
    : status.items.filter((item) => item.mandatory);

  const pending = applicable.filter((item) => item.status !== 'accepted');
  if (pending.length) {
    const error = new Error('Required consent is missing or stale');
    Object.assign(error, {
      code: 'CONSENT_REQUIRED',
      pending: pending.map((item) => item.type),
      items: pending,
    });
    throw error;
  }
  return status;
}

export async function upsertConsent(
  userId: string,
  type: string,
  accepted: boolean,
  ipAddress?: string,
  version?: string,
  evidence: { audience?: string; role?: string; organizationId?: string; sessionId?: string } = {},
) {
  // Audience and purpose policy are static; the accepted text version is
  // re-resolved inside the transaction while holding a shared template lock.
  const policyItem = await getConsentCatalogItem(type);
  if (!policyItem) {
    throw Object.assign(new Error('Unknown consent type'), { code: 'UNKNOWN_CONSENT' });
  }

  return prisma.$transaction(async (tx) => {
    // Serialize same-user/same-purpose state transitions, including first
    // acceptance before the Consent row exists.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext(${type}))`;

    const existing = await tx.consent.findUnique({
      where: { userId_type: { userId, type } },
      select: { version: true },
    });

    let currentEdition: {
      version: string;
      documentHash: string;
      documentLocale: string;
      documentStatus: string;
    } | null = null;

    if (accepted) {
      const templateType = CONSENT_LEGAL_TEMPLATE_TYPES[type];
      if (!templateType) {
        throw Object.assign(new Error('Consent type has no published legal template mapping'), {
          code: 'CONSENT_DOCUMENT_NOT_PUBLISHED',
        });
      }

      // The publisher takes FOR UPDATE on these same LegalTemplate rows.
      // FOR SHARE makes acceptance linearize before or after publication,
      // never against a version that changed concurrently.
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "legal_templates"
        WHERE "type" = ${templateType}::"TemplateType"
        ORDER BY "updatedAt" DESC
        FOR SHARE
      `;

      const templates = await tx.legalTemplate.findMany({
        where: { type: templateType as any },
        include: {
          versions: {
            where: { status: 'PUBLISHED' },
            orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
            take: 1,
          },
        },
        orderBy: { updatedAt: 'desc' },
      });
      const selected = templates.find((template) => template.versions[0]);
      const publishedVersion = selected?.versions[0];
      const readiness = publishedVersion
        ? inspectLegalConsentDocument(publishedVersion.content)
        : null;

      if (!publishedVersion || !readiness?.ready || !readiness.sha256 || !readiness.locale) {
        throw Object.assign(new Error('Consent document has not been legally approved, published and hash-verified'), {
          code: 'CONSENT_DOCUMENT_NOT_PUBLISHED',
        });
      }

      currentEdition = {
        version: `${publishedVersion.version}.0`,
        documentHash: readiness.sha256,
        documentLocale: readiness.locale,
        documentStatus: 'PUBLISHED',
      };
      assertCurrentConsentVersion(true, version, currentEdition.version);
    }

    // A withdrawal belongs to the edition previously accepted, not to the
    // current edition if the registry has since changed or been unpublished.
    const resolvedVersion = accepted
      ? currentEdition!.version
      : (existing?.version || policyItem.version);

    const priorAcceptance = accepted ? null : await tx.consentEvent.findFirst({
      where: { userId, type, version: resolvedVersion, accepted: true },
      orderBy: { eventSequence: 'desc' },
      select: {
        version: true,
        documentHash: true,
        documentLocale: true,
        documentStatus: true,
        purposeCode: true,
        documentLink: true,
      },
    });

    const versionedPolicyLink = policyItem.link
      ? `${policyItem.link}${policyItem.link.includes('?') ? '&' : '?'}version=${encodeURIComponent(resolvedVersion)}`
      : null;

    const consent = await tx.consent.upsert({
      where: { userId_type: { userId, type } },
      update: { accepted, version: resolvedVersion, ipAddress: ipAddress || null },
      create: { userId, type, accepted, version: resolvedVersion, ipAddress: ipAddress || null },
    });
    await tx.consentEvent.create({
      data: {
        userId,
        type,
        version: resolvedVersion,
        accepted,
        documentHash: accepted
          ? currentEdition!.documentHash
          : priorAcceptance ? priorAcceptance.documentHash : policyItem.documentHash ?? null,
        documentLocale: accepted
          ? currentEdition!.documentLocale
          : priorAcceptance ? priorAcceptance.documentLocale : policyItem.documentLocale ?? null,
        documentStatus: accepted
          ? 'PUBLISHED'
          : priorAcceptance ? priorAcceptance.documentStatus : policyItem.documentStatus ?? 'LEGACY_UNVERIFIED',
        purposeCode: priorAcceptance
          ? priorAcceptance.purposeCode
          : policyItem.purposeCode ?? null,
        documentLink: priorAcceptance
          ? priorAcceptance.documentLink
          : versionedPolicyLink,
        audience: evidence.audience || null,
        role: evidence.role || null,
        organizationId: evidence.organizationId || null,
        sessionId: evidence.sessionId || null,
        ipAddress: ipAddress || null,
      },
    });
    return consent;
  });
}/**
 * Audit metadata derived from the immutable consent event just written.
 * This avoids attributing a withdrawal to the currently published edition
 * when the person actually withdrew an older accepted edition.
 */
export async function getConsentAuditEvidence(
  userId: string,
  type: string,
  version: string,
  accepted: boolean,
): Promise<Record<string, unknown>> {
  const event = await prisma.consentEvent.findFirst({
    where: { userId, type, version, accepted },
    orderBy: { eventSequence: 'desc' },
    select: {
      version: true,
      accepted: true,
      documentHash: true,
      documentLocale: true,
      documentStatus: true,
      purposeCode: true,
      documentLink: true,
    },
  });

  const previousAcceptance = accepted ? null : await prisma.consentEvent.findFirst({
    where: { userId, type, version, accepted: true },
    orderBy: { eventSequence: 'desc' },
    select: { version: true },
  });

  return {
    consentType: type,
    accepted,
    documentVersion: event?.version || version,
    documentStatus: event?.documentStatus ?? 'LEGACY_UNVERIFIED',
    purposeCode: event?.purposeCode ?? 'UNSPECIFIED',
    documentLocale: event?.documentLocale ?? null,
    documentHash: event?.documentHash ?? null,
    documentLink: event?.documentLink ?? null,
    withdrawnPreviousEdition: !accepted && Boolean(previousAcceptance),
  };
}

// ─── MEDICAL FILE ACCESS ───

export async function logMedicalFileAccess(
  patientId: string,
  fileType: string,
  storagePath: string,
  uploadedBy: string,
  action: 'UPLOAD' | 'VIEW' | 'DOWNLOAD',
  viewerId?: string,
) {
  return prisma.medicalFileAccess.create({
    data: {
      patientId,
      fileType,
      storagePath,
      uploadedBy,
      viewedBy: action === 'VIEW' ? viewerId : null,
      downloadedBy: action === 'DOWNLOAD' ? viewerId : null,
      action,
    },
  });
}

export async function getMedicalFileAccess(patientId: string) {
  return prisma.medicalFileAccess.findMany({
    where: { patientId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

// ─── AI ACTION LOG ───

export async function logAIAction(
  userId: string,
  agent: string,
  request: unknown,
  model?: string,
  patientId?: string,
) {
  return prisma.aIActionLog.create({
    data: {
      userId,
      patientId: patientId || null,
      agent,
      model: model || null,
      request: request as any,
      doctorConfirmed: false,
    },
  });
}

/**
 * `confirmerClinicId: null` means "no clinic scoping" and must only be passed
 * for SUPERADMIN — every other caller has to pass their own clinicId so a
 * clinic-less request can never bypass the check by omission.
 */
export async function confirmAIAction(
  logId: string,
  confirmedBy: string,
  confirmerClinicId: string | null,
) {
  const log = await prisma.aIActionLog.findUnique({
    where: { id: logId },
    include: { patient: { select: { clinicId: true } } },
  });
  if (!log) {
    throw Object.assign(new Error('AI action log not found'), { code: 'NOT_FOUND' });
  }

  if (confirmerClinicId) {
    const sameClinic = log.patientId
      ? log.patient?.clinicId === confirmerClinicId
      : Boolean(
          log.userId &&
            (await prisma.clinicMember.findFirst({
              where: { userId: log.userId, clinicId: confirmerClinicId },
              select: { id: true },
            })),
        );
    if (!sameClinic) {
      throw Object.assign(new Error('AI action log belongs to a different clinic'), { code: 'CLINIC_MISMATCH' });
    }
  }

  return prisma.aIActionLog.update({
    where: { id: logId },
    data: { doctorConfirmed: true, confirmedBy, confirmedAt: new Date() },
  });
}

export async function getAIActions(
  filters: { userId?: string; clinicId?: string; patientId?: string; agent?: string; limit?: number } = {},
) {
  const where: Record<string, unknown> = {};
  if (filters.userId) where.userId = filters.userId;
  if (filters.patientId) where.patientId = filters.patientId;
  if (filters.agent) where.agent = filters.agent;
  if (filters.clinicId) {
    where.OR = [
      { patient: { clinicId: filters.clinicId } },
      { patientId: null, user: { memberships: { some: { clinicId: filters.clinicId } } } },
    ];
  }

  return prisma.aIActionLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: filters.limit || 50,
  });
}

// ─── SECURITY DASHBOARD ───

export async function getSecurityDashboard(userId: string, clinicId?: string, role?: string) {
  const canReadRecentAI = canReadLegacyAiActionDetails(role, clinicId);
  const recentAIWhere = {
    userId,
    ...(clinicId ? {
      OR: [
        { patient: { clinicId } },
        { patientId: null, user: { memberships: { some: { clinicId } } } },
      ],
    } : {}),
  };
  const recentAIPromise = canReadRecentAI
    ? prisma.aIActionLog.findMany({
        where: recentAIWhere,
        orderBy: { createdAt: 'desc' },
        take: 20,
      })
    : Promise.resolve([]);

  const [sessions, consents, recentAI, failedLogins] = await Promise.all([
    prisma.userSession.findMany({
      where: { userId, expiredAt: { gt: new Date() } },
      orderBy: { lastActivity: 'desc' },
      take: 20,
    }),
    prisma.consent.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    }),
    recentAIPromise,
    prisma.auditLog.count({
      where: {
        clinicId: clinicId || undefined,
        action: { contains: 'LOGIN_FAILED', mode: 'insensitive' },
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    }),
  ]);

  return { sessions, consents, recentAI, failedLogins24h: failedLogins };
}

// ═══════════════════════════════════════════════════════════════
// COMPLIANCE CHECKS (original — product/course/supplier rules)
// ═══════════════════════════════════════════════════════════════

export interface Finding {
  code: string;
  severity: 'block' | 'review';
  message: string;
}

const FORBIDDEN_TERMS = ['гарантия 100', '100% гарантия', 'чудо', 'излечивает навсегда', 'без побочных'];

function scanForbidden(text: string | null | undefined): Finding[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  return FORBIDDEN_TERMS.filter((t) => lower.includes(t)).map((t) => ({
    code: 'forbidden_claim', severity: 'block' as const,
    message: `Недопустимое рекламное заявление: «${t}»`,
  }));
}

function verdict(findings: Finding[]): string {
  if (findings.some((f) => f.severity === 'block')) return 'blocked';
  if (findings.length > 0) return 'needs_review';
  return 'approved';
}

export async function runComplianceCheck(entityType: string, entityId: string) {
  let findings: Finding[];
  switch (entityType) {
    case 'product': {
      const product = await prisma.product.findUnique({ where: { id: entityId }, include: { _count: { select: { favorites: true } } } });
      if (!product) findings = [{ code: 'not_found', severity: 'block', message: 'Товар не найден' }];
      else {
        const f: Finding[] = [];
        f.push(...scanForbidden(product.name), ...scanForbidden(product.description));
        if (product.price <= 0) f.push({ code: 'invalid_price', severity: 'block', message: 'Цена должна быть положительной' });
        if (!product.description) f.push({ code: 'missing_description', severity: 'review', message: 'Отсутствует описание' });
        if ((product.category || '').toLowerCase().includes('имплант') && !product.supplierId) f.push({ code: 'missing_supplier', severity: 'review', message: 'Для имплантов требуется привязка к поставщику' });
        findings = f;
      }
      break;
    }
    case 'course': {
      const course = await prisma.course.findUnique({ where: { id: entityId }, include: { _count: { select: { lessons: true } } } });
      if (!course) findings = [{ code: 'not_found', severity: 'block', message: 'Курс не найден' }];
      else {
        const f: Finding[] = [];
        f.push(...scanForbidden(course.title), ...scanForbidden(course.description));
        if (course._count.lessons === 0) f.push({ code: 'no_lessons', severity: 'review', message: 'В курсе нет уроков' });
        findings = f;
      }
      break;
    }
    case 'supplier': {
      const supplier = await prisma.supplier.findUnique({ where: { id: entityId }, include: { _count: { select: { documents: true } } } });
      if (!supplier) findings = [{ code: 'not_found', severity: 'block', message: 'Поставщик не найден' }];
      else {
        const f: Finding[] = [];
        if (!supplier.bin) f.push({ code: 'missing_bin', severity: 'review', message: 'Не указан БИН' });
        if (supplier._count.documents === 0) f.push({ code: 'no_documents', severity: 'review', message: 'Нет загруженных документов' });
        findings = f;
      }
      break;
    }
    default: throw new Error('Unsupported entityType');
  }
  const status = verdict(findings);
  return prisma.complianceCheck.create({ data: { entityType, entityId, status, findings: findings as unknown as object } });
}
