import { Router } from 'express';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { resolveUserPermissionPolicy } from '../../lib/resolvePermissions.js';
import { permissionsSatisfy } from '../../lib/permissions.js';
import { uid } from '../../lib/helpers.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { safeErrorKind } from '../../lib/safeError.js';
import { PARTNER_PROVIDER_ORGANIZATION_TYPES, canTransitionPartnerConnection, isSupportedPartnerPair, parsePartnerConnectionScopes } from './partnerConnectionPolicy.js';
import { parsePartnerAgreementTerms } from './partnerAgreementPolicy.js';
import { parseTengeToMinor } from '../../lib/money.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';

export const partnerConnectionsRouter = Router();
partnerConnectionsRouter.use(authenticate);

const CONNECTION_ORGANIZATION_TYPES = ['CLINIC', ...PARTNER_PROVIDER_ORGANIZATION_TYPES] as const;

type OrganizationSummary = {
  id: string;
  type: string;
  name: string;
  logo: string | null;
  originalType: string | null;
  originalId: string | null;
};

async function organizationAccess(
  userId: string,
  organizationId: string,
  permission: 'staff.read' | 'staff.write' | 'billing.read' | 'billing.manage',
): Promise<{ organization: OrganizationSummary | null; allowed: boolean }> {
  const organization = await prisma.organization.findFirst({
    where: { id: organizationId, type: { in: [...CONNECTION_ORGANIZATION_TYPES] }, archivedAt: null },
    select: { id: true, type: true, name: true, logo: true, originalType: true, originalId: true },
  });
  if (!organization) return { organization: null, allowed: false };

  const person = await prisma.person.findFirst({
    where: {
      userId,
      organizationId,
      personRoles: { some: { scopeType: 'organization', scopeId: organizationId } },
    },
    select: { id: true },
  });
  if (!person) return { organization, allowed: false };

  // The resolver applies scoped personal DENY after role grants.
  const policy = await resolveUserPermissionPolicy(userId, organizationId);
  return {
    organization,
    allowed: permissionsSatisfy(new Set(policy.permissions), permission),
  };
}

function validRelationshipPair(first: string, second: string): boolean {
  return isSupportedPartnerPair(first, second);
}

function normalizeMessage(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return null;
  const message = value.trim().replace(/\s+/g, ' ');
  if (message.length > 1500) return null;
  return message || null;
}

function publicConnection(connection: any, permissions: { canReadAgreementTerms?: boolean; canManageAgreements?: boolean } = {}) {
  return {
    id: connection.id,
    status: connection.status,
    message: connection.message,
    requestedAt: connection.requestedAt,
    respondedAt: connection.respondedAt,
    activatedAt: connection.activatedAt,
    pausedAt: connection.pausedAt,
    terminatedAt: connection.terminatedAt,
    expiresAt: connection.expiresAt,
    clinic: connection.clinicOrganization ? {
      id: connection.clinicOrganization.id,
      name: connection.clinicOrganization.name,
      logo: connection.clinicOrganization.logo,
    } : null,
    partner: connection.partnerOrganization ? {
      id: connection.partnerOrganization.id,
      name: connection.partnerOrganization.name,
      type: connection.partnerOrganization.type,
      logo: connection.partnerOrganization.logo,
    } : null,
    requestedByOrganizationId: connection.requestedByOrganizationId,
    requestedToOrganizationId: connection.requestedToOrganizationId,
    permissions: {
      canReadAgreementTerms: permissions.canReadAgreementTerms === true,
      canManageAgreements: permissions.canManageAgreements === true,
    },
    scopes: (connection.scopes || []).filter((scope: any) => scope.active).map((scope: any) => ({
      id: scope.id,
      clinicBranchId: scope.clinicBranchId,
      partnerWorkLocationId: scope.partnerWorkLocationId,
      serviceCategories: scope.serviceCategories,
    })),
    agreements: (connection.agreements || []).map((agreement: any) => ({
      id: agreement.id,
      version: agreement.version,
      status: agreement.status,
      terms: permissions.canReadAgreementTerms ? agreement.terms : null,
      createdByOrganizationId: agreement.createdByOrganizationId,
      createdAt: agreement.createdAt,
      effectiveAt: agreement.effectiveAt,
      expiresAt: agreement.expiresAt,
      acceptedByOrganizationId: agreement.acceptedByOrganizationId,
    })),
    scopeProposals: (connection.scopeProposals || []).map((proposal: any) => ({
      id: proposal.id,
      proposedByOrganizationId: proposal.proposedByOrganizationId,
      status: proposal.status,
      scopeSnapshot: proposal.scopeSnapshot,
      requestedAt: proposal.requestedAt,
      decidedAt: proposal.decidedAt,
      decidedByOrganizationId: proposal.decidedByOrganizationId,
    })),
    events: (connection.events || []).map((event: any) => ({
      id: event.id,
      actorOrganizationId: event.actorOrganizationId,
      action: event.action,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      note: event.note,
      createdAt: event.createdAt,
    })),
  };
}

async function loadConnection(id: string) {
  return prisma.partnerConnection.findUnique({
    where: { id },
    include: {
      clinicOrganization: { select: { id: true, name: true, logo: true } },
      partnerOrganization: { select: { id: true, name: true, type: true, logo: true } },
      scopes: { where: { active: true }, orderBy: { createdAt: 'asc' } },
      events: { orderBy: { createdAt: 'desc' }, take: 30 },
      scopeProposals: { orderBy: { requestedAt: 'desc' }, take: 15 },
      agreements: { orderBy: { version: 'desc' }, take: 20 },
    },
  });
}

async function actorCanAccessConnection(
  userId: string,
  organizationId: string,
  connection: { clinicOrganizationId: string; partnerOrganizationId: string },
  permission: 'staff.read' | 'staff.write' | 'billing.read' | 'billing.manage',
): Promise<boolean> {
  if (organizationId !== connection.clinicOrganizationId && organizationId !== connection.partnerOrganizationId) return false;
  const access = await organizationAccess(userId, organizationId, permission);
  return Boolean(access.organization && access.allowed);
}

// Both sides can read only a connection in which their organization participates.
partnerConnectionsRouter.get('/', async (req: AuthRequest, res) => {
  const organizationId = String(req.query.organizationId || '').trim();
  if (!organizationId) return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
  try {
    const access = await organizationAccess(req.user!.id, organizationId, 'staff.read');
    if (!access.organization) return res.status(404).json({ ok: false, error: 'Организация не найдена' } satisfies ApiResponse);
    if (!access.allowed) return res.status(403).json({ ok: false, error: 'Нет права staff.read в этой организации' } satisfies ApiResponse);
    const policy = await resolveUserPermissionPolicy(req.user!.id, organizationId);
    const effective = new Set(policy.permissions);
    const connectionPermissions = {
      canReadAgreementTerms: permissionsSatisfy(effective, 'billing.read') || permissionsSatisfy(effective, 'billing.manage'),
      canManageAgreements: permissionsSatisfy(effective, 'billing.manage'),
    };
    const rows = await prisma.partnerConnection.findMany({
      where: {
        OR: [
          { clinicOrganizationId: organizationId },
          { partnerOrganizationId: organizationId },
        ],
      },
      include: {
        clinicOrganization: { select: { id: true, name: true, logo: true } },
        partnerOrganization: { select: { id: true, name: true, type: true, logo: true } },
        scopes: { where: { active: true }, orderBy: { createdAt: 'asc' } },
        events: { orderBy: { createdAt: 'desc' }, take: 15 },
        scopeProposals: { orderBy: { requestedAt: 'desc' }, take: 10 },
        agreements: { orderBy: { version: 'desc' }, take: 20 },
      },
      orderBy: [{ updatedAt: 'desc' }],
      take: 200,
    });
    return res.json({ ok: true, data: rows.map((row) => publicConnection(row, connectionPermissions)) } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] connection list', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить партнёрские связи' } satisfies ApiResponse);
  }
});

// Clinic referral form options: only active relationships and currently agreed branch/location/service scopes.
partnerConnectionsRouter.get('/assignment-options', async (req: AuthRequest, res) => {
  const organizationId = String(req.query.organizationId || '').trim();
  const clinicBranchId = String(req.query.clinicBranchId || '').trim();
  if (!organizationId || !clinicBranchId) {
    return res.status(400).json({ ok: false, error: 'organizationId и clinicBranchId обязательны' } satisfies ApiResponse);
  }
  try {
    const access = await organizationAccess(req.user!.id, organizationId, 'staff.read');
    if (!access.organization || access.organization.type !== 'CLINIC') {
      return res.status(404).json({ ok: false, error: 'Клиника не найдена' } satisfies ApiResponse);
    }
    if (!access.allowed) {
      return res.status(403).json({ ok: false, error: 'Нет права staff.read в этой клинике' } satisfies ApiResponse);
    }

    const clinicBranch = await prisma.branch.findFirst({
      where: { id: clinicBranchId, organizationId, active: true },
      select: { id: true },
    });
    if (!clinicBranch) {
      return res.status(404).json({ ok: false, error: 'Филиал неактивен или не принадлежит выбранной клинике' } satisfies ApiResponse);
    }

    const rows = await prisma.partnerConnection.findMany({
      where: {
        clinicOrganizationId: organizationId,
        status: 'ACTIVE',
        scopes: {
          some: {
            active: true,
            OR: [{ clinicBranchId: null }, { clinicBranchId }],
          },
        },
      },
      include: {
        partnerOrganization: { select: { id: true, name: true, type: true, logo: true, originalType: true, originalId: true, settings: true } },
        agreements: {
          where: { status: 'ACTIVE' },
          orderBy: { version: 'desc' },
          take: 1,
          select: { id: true, version: true, terms: true },
        },
        scopes: {
          where: {
            active: true,
            OR: [{ clinicBranchId: null }, { clinicBranchId }],
          },
          include: {
            partnerWorkLocation: {
              include: {
                branch: { select: { id: true, active: true, organizationId: true } },
                hostOrganization: { select: { id: true, archivedAt: true } },
                hostBranch: { select: { id: true, active: true, organizationId: true } },
                services: {
                  where: { isActive: true },
                  include: {
                    diagnosticStudy: { select: { id: true, name: true, category: true, description: true, price: true, durationMin: true, active: true, centerId: true } },
                    laboratoryTest: { select: { id: true, name: true, category: true, description: true, price: true, turnaroundHr: true, active: true, labId: true } },
                    dentalLabService: { select: { id: true, name: true, category: true, description: true, defaultPrice: true, turnaroundDays: true, material: true, active: true, labId: true } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 300,
    });

    const result = rows.map((connection) => {
      const partner = connection.partnerOrganization;
      const isDiagnosticCenter = partner.type === 'DIAGNOSTIC_CENTER'
        && partner.originalType === 'DiagnosticCenter'
        && Boolean(partner.originalId);
      const isMedicalLab = partner.type === 'LABORATORY'
        && partner.originalType === 'Laboratory'
        && Boolean(partner.originalId)
        && (() => {
          const settings = partner.settings && typeof partner.settings === 'object' && !Array.isArray(partner.settings)
            ? partner.settings as Record<string, unknown>
            : {};
          const vertical = String(settings.laboratoryType || settings.selfServiceType || '').toUpperCase();
          return vertical.includes('MEDICAL') || vertical.includes('CLINICAL');
        })();
      const isDentalLab = partner.type === 'LABORATORY'
        && partner.originalType === 'Laboratory'
        && Boolean(partner.originalId)
        && (() => {
          const settings = partner.settings && typeof partner.settings === 'object' && !Array.isArray(partner.settings)
            ? partner.settings as Record<string, unknown>
            : {};
          const vertical = String(settings.laboratoryType || settings.selfServiceType || '').toUpperCase();
          return vertical.includes('DENTAL');
        })();
      if (!isDiagnosticCenter && !isMedicalLab && !isDentalLab) return null;

      const locations = connection.scopes.flatMap((scope) => {
        const location = scope.partnerWorkLocation;
        if (!location || location.organizationId !== partner.id || location.archivedAt
          || location.publicationStatus !== 'VERIFIED') return [];
        if (location.locationType === 'OWN_BRANCH'
          && (!location.branch?.active || location.branch.organizationId !== partner.id)) return [];
        if (location.locationType === 'HOSTED_AT_CLINIC'
          && (!location.hostOrganization || location.hostOrganization.archivedAt
            || location.hostApprovalStatus !== 'APPROVED'
            || (location.hostBranchId && (!location.hostBranch?.active || location.hostBranch.organizationId !== location.hostOrganizationId)))) return [];

        const services = location.services.flatMap((mapping) => {
          const service = isDiagnosticCenter ? mapping.diagnosticStudy : isMedicalLab ? mapping.laboratoryTest : mapping.dentalLabService;
          if (!service || !service.active) return [];
          if (isDiagnosticCenter && (mapping.vertical !== 'DIAGNOSTIC_STUDY' || mapping.diagnosticStudy?.centerId !== partner.originalId)) return [];
          if (isMedicalLab && (mapping.vertical !== 'MEDICAL_LAB_TEST' || mapping.laboratoryTest?.labId !== partner.originalId)) return [];
          if (isDentalLab && (mapping.vertical !== 'DENTAL_LAB_SERVICE' || mapping.dentalLabService?.labId !== partner.originalId)) return [];
          if (scope.serviceCategories.length > 0) {
            const allowed = new Set(scope.serviceCategories.map((value) => value.toLowerCase()));
            const category = String(service.category || '').toLowerCase();
            const vertical = String(mapping.vertical || '').toLowerCase();
            if (!allowed.has('*') && !allowed.has(category) && !allowed.has(vertical)) return [];
          }
          const activeAgreement = connection.agreements?.[0] || null;
          const terms = activeAgreement?.terms && typeof activeAgreement.terms === 'object' && !Array.isArray(activeAgreement.terms)
            ? activeAgreement.terms as Record<string, unknown>
            : {};
          const priceOverrides = terms.servicePriceOverrides && typeof terms.servicePriceOverrides === 'object' && !Array.isArray(terms.servicePriceOverrides)
            ? terms.servicePriceOverrides as Record<string, unknown>
            : {};
          const agreementPrice = priceOverrides[String(service.id)];
          let priceMinor: string | null = null;
          if (typeof agreementPrice === 'string' && /^[0-9]{1,15}$/.test(agreementPrice)) {
            priceMinor = BigInt(agreementPrice).toString();
          } else if (mapping.priceMinorOverride != null) {
            priceMinor = String(mapping.priceMinorOverride);
          } else if (service.price != null || service.defaultPrice != null) {
            try { priceMinor = parseTengeToMinor(String(service.price ?? service.defaultPrice)).toString(); } catch { priceMinor = null; }
          }
          return [{
            mappingId: mapping.id,
            serviceId: service.id,
            vertical: mapping.vertical,
            name: service.name,
            category: service.category,
            description: service.description || null,
            priceMinorOverride: mapping.priceMinorOverride == null ? null : String(mapping.priceMinorOverride),
            priceMinor,
            agreementId: activeAgreement?.id || null,
            agreementVersion: activeAgreement?.version || null,
            turnaroundValue: mapping.turnaroundValue,
            turnaroundUnit: mapping.turnaroundUnit,
            defaultTurnaround: isDiagnosticCenter ? mapping.diagnosticStudy?.durationMin ?? null : isMedicalLab ? mapping.laboratoryTest?.turnaroundHr ?? null : mapping.dentalLabService?.turnaroundDays ?? null,
          }];
        });
        if (services.length === 0) return [];
        return [{
          connectionId: connection.id,
          locationId: location.id,
          locationName: location.name,
          locationType: location.locationType,
          city: location.city,
          services,
        }];
      });
      return locations.length ? {
        connectionId: connection.id,
        partner: { id: partner.id, legacyId: partner.originalId, name: partner.name, type: isDiagnosticCenter ? 'DIAGNOSTIC_CENTER' : isMedicalLab ? 'MEDICAL_LAB' : 'DENTAL_LAB', logo: partner.logo },
        locations,
      } : null;
    }).filter(Boolean);

    return res.json({
      ok: true,
      data: result,
      meta: { clinicBranchId, partners: result.length, workLocations: result.reduce((sum, item: any) => sum + item.locations.length, 0) },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] referral assignment options', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить доступные варианты направления партнёрам' } satisfies ApiResponse);
  }
});

// Initiator can be a clinic or a partner. The stored pair is always normalized
// as one clinic + one provider organization, regardless of invitation direction.
partnerConnectionsRouter.post('/', async (req: AuthRequest, res) => {
  const fromOrganizationId = String(req.body?.fromOrganizationId || '').trim();
  const toOrganizationId = String(req.body?.toOrganizationId || '').trim();
  const message = normalizeMessage(req.body?.message);
  if (!fromOrganizationId || !toOrganizationId || fromOrganizationId === toOrganizationId) {
    return res.status(400).json({ ok: false, error: 'Укажите две разные организации' } satisfies ApiResponse);
  }
  if (req.body?.message != null && req.body.message !== '' && message === null) {
    return res.status(400).json({ ok: false, error: 'Текст приглашения должен быть строкой до 1500 символов' } satisfies ApiResponse);
  }
  try {
    const [fromAccess, toOrganization] = await Promise.all([
      organizationAccess(req.user!.id, fromOrganizationId, 'staff.write'),
      prisma.organization.findFirst({
        where: { id: toOrganizationId, archivedAt: null },
        select: { id: true, type: true, name: true },
      }),
    ]);
    if (!fromAccess.organization) return res.status(404).json({ ok: false, error: 'Организация-инициатор не найдена' } satisfies ApiResponse);
    if (!fromAccess.allowed) return res.status(403).json({ ok: false, error: 'Нет права staff.write у организации-инициатора' } satisfies ApiResponse);
    if (!toOrganization) return res.status(404).json({ ok: false, error: 'Приглашаемая организация не найдена' } satisfies ApiResponse);
    if (!validRelationshipPair(fromAccess.organization.type, toOrganization.type)) {
      return res.status(400).json({ ok: false, error: 'Связь допускается только между клиникой и диагностическим центром или лабораторией' } satisfies ApiResponse);
    }

    const clinicOrganizationId = fromAccess.organization.type === 'CLINIC' ? fromOrganizationId : toOrganizationId;
    const partnerOrganizationId = fromAccess.organization.type === 'CLINIC' ? toOrganizationId : fromOrganizationId;
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        `partner-connection:${clinicOrganizationId}:${partnerOrganizationId}`,
      );
      const existing = await tx.partnerConnection.findUnique({
        where: { clinicOrganizationId_partnerOrganizationId: { clinicOrganizationId, partnerOrganizationId } },
      });

      if (existing && !['REJECTED', 'TERMINATED', 'EXPIRED'].includes(existing.status)) {
        return { conflict: true as const, connectionId: existing.id, status: existing.status };
      }

      const requestedAt = new Date();
      const requested = existing
        ? await tx.partnerConnection.update({
            where: { id: existing.id },
            data: {
              requestedByOrganizationId: fromOrganizationId,
              requestedToOrganizationId: toOrganizationId,
              status: 'REQUESTED',
              message,
              requestedByUserId: req.user!.id,
              respondedByUserId: null,
              requestedAt,
              respondedAt: null,
              activatedAt: null,
              pausedAt: null,
              terminatedAt: null,
              expiresAt: null,
            },
          })
        : await tx.partnerConnection.create({
            data: {
              clinicOrganizationId,
              partnerOrganizationId,
              requestedByOrganizationId: fromOrganizationId,
              requestedToOrganizationId: toOrganizationId,
              status: 'REQUESTED',
              message,
              requestedByUserId: req.user!.id,
              requestedAt,
            },
          });

      if (existing) {
        await tx.partnerConnectionScope.updateMany({
          where: { connectionId: requested.id, active: true },
          data: { active: false },
        });
      }
      await tx.partnerConnectionEvent.create({
        data: {
          id: uid(),
          connectionId: requested.id,
          actorOrganizationId: fromOrganizationId,
          actorUserId: req.user!.id,
          action: 'REQUESTED',
          fromStatus: existing?.status || null,
          toStatus: 'REQUESTED',
          note: message,
        },
      });
      return { conflict: false as const, connectionId: requested.id, status: requested.status };
    });

    if (result.conflict) {
      return res.status(409).json({ ok: false, error: 'Партнёрская связь уже существует или ожидает решения', code: 'PARTNER_CONNECTION_EXISTS', data: result } satisfies ApiResponse);
    }
    await auditFromReq(req, {
      action: 'partner_connection.requested',
      entity: 'partner_connection',
      entityId: result.connectionId,
      details: { fromOrganizationId, toOrganizationId },
    });
    const connection = await loadConnection(result.connectionId);
    return res.status(201).json({ ok: true, data: connection ? publicConnection(connection) : result } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] connection request', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось отправить приглашение партнёру' } satisfies ApiResponse);
  }
});

// Only the invited organization may accept/reject the request.
partnerConnectionsRouter.post('/:id/decision', async (req: AuthRequest, res) => {
  const actorOrganizationId = String(req.body?.organizationId || '').trim();
  const decision = String(req.body?.decision || '').trim().toUpperCase();
  if (!actorOrganizationId || !['ACCEPT', 'REJECT'].includes(decision)) {
    return res.status(400).json({ ok: false, error: 'Укажите organizationId и decision ACCEPT или REJECT' } satisfies ApiResponse);
  }
  try {
    const current = await prisma.partnerConnection.findUnique({ where: { id: String(req.params.id) } });
    if (!current) return res.status(404).json({ ok: false, error: 'Приглашение не найдено' } satisfies ApiResponse);
    if (actorOrganizationId !== current.requestedToOrganizationId) {
      return res.status(403).json({ ok: false, error: 'Решение может принять только приглашаемая организация' } satisfies ApiResponse);
    }
    const access = await organizationAccess(req.user!.id, actorOrganizationId, 'staff.write');
    if (!access.organization || !access.allowed) {
      return res.status(403).json({ ok: false, error: 'Нет права принимать приглашения в этой организации' } satisfies ApiResponse);
    }

    const nextStatus = decision === 'ACCEPT' ? 'ACTIVE' : 'REJECTED';
    const changed = await prisma.$transaction(async (tx) => {
      const update = await tx.partnerConnection.updateMany({
        where: { id: current.id, status: 'REQUESTED', requestedToOrganizationId: actorOrganizationId },
        data: {
          status: nextStatus,
          respondedAt: new Date(),
          respondedByUserId: req.user!.id,
          activatedAt: decision === 'ACCEPT' ? new Date() : null,
        },
      });
      if (update.count !== 1) return false;
      await tx.partnerConnectionEvent.create({
        data: {
          id: uid(),
          connectionId: current.id,
          actorOrganizationId,
          actorUserId: req.user!.id,
          action: decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED',
          fromStatus: 'REQUESTED',
          toStatus: nextStatus,
        },
      });
      return true;
    });
    if (!changed) return res.status(409).json({ ok: false, error: 'Приглашение уже обработано другим пользователем' } satisfies ApiResponse);

    await auditFromReq(req, {
      action: decision === 'ACCEPT' ? 'partner_connection.accepted' : 'partner_connection.rejected',
      entity: 'partner_connection',
      entityId: current.id,
      details: { organizationId: actorOrganizationId },
    });
    const connection = await loadConnection(current.id);
    return res.json({ ok: true, data: connection ? publicConnection(connection) : null } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] connection decision', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось обработать приглашение' } satisfies ApiResponse);
  }
});

// Either party can pause or terminate an active relation. A paused relation can
// be resumed by either party; a terminated relation is final and history stays.
partnerConnectionsRouter.post('/:id/status', async (req: AuthRequest, res) => {
  const actorOrganizationId = String(req.body?.organizationId || '').trim();
  const nextStatus = String(req.body?.status || '').trim().toUpperCase();
  if (!actorOrganizationId || !['ACTIVE', 'PAUSED', 'TERMINATED'].includes(nextStatus)) {
    return res.status(400).json({ ok: false, error: 'Укажите organizationId и статус ACTIVE, PAUSED или TERMINATED' } satisfies ApiResponse);
  }
  try {
    const current = await prisma.partnerConnection.findUnique({ where: { id: String(req.params.id) } });
    if (!current) return res.status(404).json({ ok: false, error: 'Связь не найдена' } satisfies ApiResponse);
    if (!(await actorCanAccessConnection(req.user!.id, actorOrganizationId, current, 'staff.write'))) {
      return res.status(403).json({ ok: false, error: 'Нет права управлять этой партнёрской связью' } satisfies ApiResponse);
    }
    const allowedTransition = canTransitionPartnerConnection(current.status, nextStatus);
    if (!allowedTransition) return res.status(409).json({ ok: false, error: 'Недопустимый переход статуса партнёрской связи' } satisfies ApiResponse);

    const changed = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-connection-lifecycle:' + current.id,
      );
      const update = await tx.partnerConnection.updateMany({
        where: { id: current.id, status: current.status },
        data: {
          status: nextStatus,
          pausedAt: nextStatus === 'PAUSED' ? new Date() : nextStatus === 'ACTIVE' ? null : current.pausedAt,
          terminatedAt: nextStatus === 'TERMINATED' ? new Date() : null,
          activatedAt: nextStatus === 'ACTIVE' ? new Date() : current.activatedAt,
        },
      });
      if (update.count !== 1) return false;
      await tx.partnerConnectionEvent.create({
        data: {
          id: uid(),
          connectionId: current.id,
          actorOrganizationId,
          actorUserId: req.user!.id,
          action: nextStatus,
          fromStatus: current.status,
          toStatus: nextStatus,
        },
      });
      return true;
    });
    if (!changed) return res.status(409).json({ ok: false, error: 'Статус изменён параллельной операцией; обновите страницу' } satisfies ApiResponse);
    await auditFromReq(req, {
      action: `partner_connection.${nextStatus.toLowerCase()}`,
      entity: 'partner_connection',
      entityId: current.id,
      details: { organizationId: actorOrganizationId },
    });
    const connection = await loadConnection(current.id);
    return res.json({ ok: true, data: connection ? publicConnection(connection) : null } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] connection status', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось изменить статус партнёрской связи' } satisfies ApiResponse);
  }
});

// The two sides agree the exact branches, service points and service categories.
// No PHI or transaction data is exposed by this configuration endpoint.
// Create a new version of the commercial terms. A draft does not affect current work.
partnerConnectionsRouter.post('/:id/agreements', async (req: AuthRequest, res) => {
  const actorOrganizationId = String(req.body?.organizationId || '').trim();
  const parsedTerms = parsePartnerAgreementTerms(req.body?.terms);
  if (!actorOrganizationId) {
    return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
  }
  if (parsedTerms.ok === false) {
    return res.status(400).json({ ok: false, error: parsedTerms.error } satisfies ApiResponse);
  }
  try {
    const connection = await prisma.partnerConnection.findUnique({ where: { id: String(req.params.id) } });
    if (!connection) return res.status(404).json({ ok: false, error: 'Партнёрская связь не найдена' } satisfies ApiResponse);
    if (connection.status !== 'ACTIVE') {
      return res.status(409).json({ ok: false, error: 'Новое соглашение создаётся только для активного сотрудничества' } satisfies ApiResponse);
    }
    if (!(await actorCanAccessConnection(req.user!.id, actorOrganizationId, connection, 'billing.manage'))) {
      return res.status(403).json({ ok: false, error: 'Нет права создавать соглашение в этой партнёрской связи' } satisfies ApiResponse);
    }

    const overrideServiceIds = Object.keys(parsedTerms.terms.servicePriceOverrides);
    if (overrideServiceIds.length) {
      const scopes = await prisma.partnerConnectionScope.findMany({
        where: { connectionId: connection.id, active: true },
        select: { partnerWorkLocationId: true },
      });
      const scopedLocationIds = scopes
        .map((scope) => scope.partnerWorkLocationId)
        .filter((id): id is string => Boolean(id));
      const hasOrganizationWideScope = scopes.length === 0 || scopes.some((scope) => !scope.partnerWorkLocationId);
      const visibleLocations = await prisma.partnerWorkLocation.findMany({
        where: {
          organizationId: connection.partnerOrganizationId,
          archivedAt: null,
          publicationStatus: 'VERIFIED',
          hostApprovalStatus: { in: ['NOT_REQUIRED', 'APPROVED'] },
          ...(!hasOrganizationWideScope ? { id: { in: scopedLocationIds } } : {}),
        },
        select: { id: true },
      });
      const locationIds = visibleLocations.map((location) => location.id);
      const serviceMappings = locationIds.length
        ? await prisma.partnerWorkLocationService.findMany({
            where: {
              locationId: { in: locationIds },
              isActive: true,
              OR: [
                { diagnosticStudyId: { in: overrideServiceIds }, diagnosticStudy: { active: true } },
                { laboratoryTestId: { in: overrideServiceIds }, laboratoryTest: { active: true } },
                { dentalLabServiceId: { in: overrideServiceIds }, dentalLabService: { active: true } },
              ],
            },
            select: { diagnosticStudyId: true, laboratoryTestId: true, dentalLabServiceId: true },
          })
        : [];
      const validIds = new Set(serviceMappings.flatMap((mapping) => [
        mapping.diagnosticStudyId,
        mapping.laboratoryTestId,
        mapping.dentalLabServiceId,
      ].filter((id): id is string => Boolean(id))));
      if (overrideServiceIds.some((id) => !validIds.has(id))) {
        return res.status(400).json({ ok: false, error: 'Индивидуальная цена может быть задана только для опубликованной услуги в согласованной рабочей точке' } satisfies ApiResponse);
      }
    }

    const agreement = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-connection-lifecycle:' + connection.id,
      );
      const liveConnection = await tx.partnerConnection.findFirst({
        where: { id: connection.id, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!liveConnection) return null;
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-agreement-version:' + connection.id,
      );
      const openAgreement = await tx.partnerAgreement.findFirst({
        where: { connectionId: connection.id, status: { in: ['DRAFT', 'PENDING_COUNTERPART'] } },
        select: { id: true },
      });
      if (openAgreement) return null;

      const latest = await tx.partnerAgreement.findFirst({
        where: { connectionId: connection.id },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const created = await tx.partnerAgreement.create({
        data: {
          id: uid(),
          connectionId: connection.id,
          version: (latest?.version || 0) + 1,
          status: 'DRAFT',
          terms: parsedTerms.terms as any,
          createdByOrganizationId: actorOrganizationId,
          createdByUserId: req.user!.id,
        },
      });
      await tx.partnerConnectionEvent.create({
        data: {
          id: uid(),
          connectionId: connection.id,
          actorOrganizationId,
          actorUserId: req.user!.id,
          action: 'AGREEMENT_DRAFT_CREATED',
          fromStatus: connection.status,
          toStatus: connection.status,
          note: 'Создан проект соглашения v' + created.version,
        },
      });
      return created;
    });
    if (!agreement) return res.status(409).json({ ok: false, error: 'У этой связи уже есть проект соглашения на согласовании' } satisfies ApiResponse);
    await auditFromReq(req, {
      action: 'partner_connection.agreement_draft_created',
      entity: 'partner_agreement',
      entityId: agreement.id,
      details: { connectionId: connection.id, organizationId: actorOrganizationId, version: agreement.version },
    });
    return res.status(201).json({ ok: true, data: agreement } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] agreement create', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось создать проект партнёрского соглашения' } satisfies ApiResponse);
  }
});

partnerConnectionsRouter.post('/:id/agreements/:agreementId/submit', async (req: AuthRequest, res) => {
  const actorOrganizationId = String(req.body?.organizationId || '').trim();
  if (!actorOrganizationId) return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
  try {
    const connection = await prisma.partnerConnection.findUnique({ where: { id: String(req.params.id) } });
    if (!connection) return res.status(404).json({ ok: false, error: 'Партнёрская связь не найдена' } satisfies ApiResponse);
    if (connection.status !== 'ACTIVE') return res.status(409).json({ ok: false, error: 'Соглашение нельзя отправить при неактивной связи' } satisfies ApiResponse);
    if (!(await actorCanAccessConnection(req.user!.id, actorOrganizationId, connection, 'billing.manage'))) {
      return res.status(403).json({ ok: false, error: 'Нет права отправлять соглашение в этой партнёрской связи' } satisfies ApiResponse);
    }
    const changed = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-connection-lifecycle:' + connection.id,
      );
      const liveConnection = await tx.partnerConnection.findFirst({
        where: { id: connection.id, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!liveConnection) return false;
      const update = await tx.partnerAgreement.updateMany({
        where: {
          id: String(req.params.agreementId),
          connectionId: connection.id,
          createdByOrganizationId: actorOrganizationId,
          status: 'DRAFT',
        },
        data: { status: 'PENDING_COUNTERPART' },
      });
      if (update.count !== 1) return false;
      await tx.partnerConnectionEvent.create({
        data: {
          id: uid(),
          connectionId: connection.id,
          actorOrganizationId,
          actorUserId: req.user!.id,
          action: 'AGREEMENT_SUBMITTED',
          fromStatus: connection.status,
          toStatus: connection.status,
          note: 'Проект соглашения отправлен второй стороне',
        },
      });
      return true;
    });
    if (!changed) return res.status(409).json({ ok: false, error: 'Проект соглашения уже отправлен или недоступен' } satisfies ApiResponse);
    await auditFromReq(req, {
      action: 'partner_connection.agreement_submitted',
      entity: 'partner_agreement',
      entityId: String(req.params.agreementId),
      details: { connectionId: connection.id, organizationId: actorOrganizationId },
    });
    const updated = await prisma.partnerAgreement.findFirst({
      where: { id: String(req.params.agreementId), connectionId: connection.id },
    });
    return res.json({ ok: true, data: updated } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] agreement submit', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось отправить соглашение на согласование' } satisfies ApiResponse);
  }
});

partnerConnectionsRouter.post('/:id/agreements/:agreementId/decision', async (req: AuthRequest, res) => {
  const actorOrganizationId = String(req.body?.organizationId || '').trim();
  const decision = String(req.body?.decision || '').trim().toUpperCase();
  if (!actorOrganizationId || !['ACCEPT', 'REJECT'].includes(decision)) {
    return res.status(400).json({ ok: false, error: 'Укажите organizationId и decision ACCEPT или REJECT' } satisfies ApiResponse);
  }
  try {
    const agreement = await prisma.partnerAgreement.findFirst({
      where: { id: String(req.params.agreementId), connectionId: String(req.params.id) },
      include: { connection: true },
    });
    if (!agreement) return res.status(404).json({ ok: false, error: 'Проект соглашения не найден' } satisfies ApiResponse);
    const connection = agreement.connection;
    const expectedCounterparty = agreement.createdByOrganizationId === connection.clinicOrganizationId
      ? connection.partnerOrganizationId
      : agreement.createdByOrganizationId === connection.partnerOrganizationId
        ? connection.clinicOrganizationId
        : '';
    if (!expectedCounterparty || actorOrganizationId !== expectedCounterparty) {
      return res.status(403).json({ ok: false, error: 'Согласовать соглашение может только вторая организация' } satisfies ApiResponse);
    }
    if (connection.status !== 'ACTIVE' || agreement.status !== 'PENDING_COUNTERPART') {
      return res.status(409).json({ ok: false, error: 'Соглашение уже обработано или связь неактивна' } satisfies ApiResponse);
    }
    if (!(await actorCanAccessConnection(req.user!.id, actorOrganizationId, connection, 'billing.manage'))) {
      return res.status(403).json({ ok: false, error: 'Нет права согласовывать соглашение в этой партнёрской связи' } satisfies ApiResponse);
    }

    const changed = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-connection-lifecycle:' + connection.id,
      );
      const liveConnection = await tx.partnerConnection.findFirst({
        where: { id: connection.id, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!liveConnection) return false;
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-agreement-version:' + connection.id,
      );
      const update = await tx.partnerAgreement.updateMany({
        where: { id: agreement.id, connectionId: connection.id, status: 'PENDING_COUNTERPART' },
        data: decision === 'ACCEPT'
          ? {
              status: 'ACTIVE',
              acceptedByOrganizationId: actorOrganizationId,
              acceptedByUserId: req.user!.id,
              effectiveAt: new Date(),
            }
          : {
              status: 'REJECTED',
            },
      });
      if (update.count !== 1) return false;
      if (decision === 'ACCEPT') {
        await tx.partnerAgreement.updateMany({
          where: { connectionId: connection.id, status: 'ACTIVE', id: { not: agreement.id } },
          data: { status: 'SUPERSEDED' },
        });
      }
      await tx.partnerConnectionEvent.create({
        data: {
          id: uid(),
          connectionId: connection.id,
          actorOrganizationId,
          actorUserId: req.user!.id,
          action: decision === 'ACCEPT' ? 'AGREEMENT_ACCEPTED' : 'AGREEMENT_REJECTED',
          fromStatus: connection.status,
          toStatus: connection.status,
          note: decision === 'ACCEPT' ? 'Соглашение принято' : 'Соглашение отклонено',
        },
      });
      return true;
    });
    if (!changed) return res.status(409).json({ ok: false, error: 'Соглашение уже обработано другой операцией' } satisfies ApiResponse);
    await auditFromReq(req, {
      action: decision === 'ACCEPT' ? 'partner_connection.agreement_accepted' : 'partner_connection.agreement_rejected',
      entity: 'partner_agreement',
      entityId: agreement.id,
      details: { connectionId: connection.id, organizationId: actorOrganizationId },
    });
    const result = await loadConnection(connection.id);
    return res.json({ ok: true, data: result ? publicConnection(result, { canReadAgreementTerms: true, canManageAgreements: true }) : null } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] agreement decision', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось обработать согласование коммерческих условий' } satisfies ApiResponse);
  }
});

partnerConnectionsRouter.post('/:id/agreements/:agreementId/cancel', async (req: AuthRequest, res) => {
  const actorOrganizationId = String(req.body?.organizationId || '').trim();
  if (!actorOrganizationId) return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
  try {
    const agreement = await prisma.partnerAgreement.findFirst({
      where: { id: String(req.params.agreementId), connectionId: String(req.params.id) },
    });
    if (!agreement) return res.status(404).json({ ok: false, error: 'Проект соглашения не найден' } satisfies ApiResponse);
    if (agreement.createdByOrganizationId !== actorOrganizationId
      || !['DRAFT', 'PENDING_COUNTERPART'].includes(agreement.status)) {
      return res.status(409).json({ ok: false, error: 'Отменить можно только собственный проект, который ещё не принят' } satisfies ApiResponse);
    }
    const connection = await prisma.partnerConnection.findUnique({
      where: { id: agreement.connectionId },
      select: { clinicOrganizationId: true, partnerOrganizationId: true, status: true },
    });
    if (!connection || !(await actorCanAccessConnection(req.user!.id, actorOrganizationId, connection, 'billing.manage'))) {
      return res.status(403).json({ ok: false, error: 'Нет права отменять соглашение в этой организации' } satisfies ApiResponse);
    }

    const changed = await prisma.$transaction(async (tx) => {
      const update = await tx.partnerAgreement.updateMany({
        where: { id: agreement.id, status: agreement.status, createdByOrganizationId: actorOrganizationId },
        data: { status: 'CANCELLED' },
      });
      if (update.count !== 1) return false;
      await tx.partnerConnectionEvent.create({
        data: {
          id: uid(),
          connectionId: agreement.connectionId,
          actorOrganizationId,
          actorUserId: req.user!.id,
          action: 'AGREEMENT_CANCELLED',
          fromStatus: connection.status,
          toStatus: connection.status,
          note: 'Проект соглашения отменён инициатором',
        },
      });
      return true;
    });
    if (!changed) return res.status(409).json({ ok: false, error: 'Соглашение уже изменено другой операцией' } satisfies ApiResponse);
    await auditFromReq(req, {
      action: 'partner_connection.agreement_cancelled',
      entity: 'partner_agreement',
      entityId: agreement.id,
      details: { organizationId: actorOrganizationId },
    });
    const result = await loadConnection(agreement.connectionId);
    return res.json({ ok: true, data: result ? publicConnection(result) : null } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] agreement cancel', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось отменить проект соглашения' } satisfies ApiResponse);
  }
});

// Available branch/work-location options are shared only within an existing relationship.
partnerConnectionsRouter.get('/:id/scope-options', async (req: AuthRequest, res) => {
  const organizationId = String(req.query.organizationId || '').trim();
  if (!organizationId) return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
  try {
    const connection = await prisma.partnerConnection.findUnique({ where: { id: String(req.params.id) } });
    if (!connection) return res.status(404).json({ ok: false, error: 'Партнёрская связь не найдена' } satisfies ApiResponse);
    if (!(await actorCanAccessConnection(req.user!.id, organizationId, connection, 'staff.read'))) {
      return res.status(403).json({ ok: false, error: 'Нет права просматривать области этой связи' } satisfies ApiResponse);
    }
    const [clinicBranches, partnerLocations] = await Promise.all([
      prisma.branch.findMany({
        where: { organizationId: connection.clinicOrganizationId, active: true },
        select: { id: true, name: true, city: true },
        orderBy: [{ city: 'asc' }, { name: 'asc' }],
        take: 200,
      }),
      prisma.partnerWorkLocation.findMany({
        where: {
          organizationId: connection.partnerOrganizationId,
          archivedAt: null,
          publicationStatus: 'VERIFIED',
          hostApprovalStatus: { in: ['NOT_REQUIRED', 'APPROVED'] },
          OR: [
            { locationType: { not: 'OWN_BRANCH' } },
            { locationType: 'OWN_BRANCH', branch: { active: true, organizationId: connection.partnerOrganizationId } },
          ],
        },
        include: {
          services: {
            where: { isActive: true },
            include: {
              diagnosticStudy: { select: { id: true, name: true, category: true, active: true } },
              laboratoryTest: { select: { id: true, name: true, category: true, active: true } },
              dentalLabService: { select: { id: true, name: true, category: true, active: true } },
            },
          },
        },
        orderBy: [{ city: 'asc' }, { name: 'asc' }],
        take: 300,
      }),
    ]);
    return res.json({
      ok: true,
      data: {
        clinicBranches,
        partnerLocations: partnerLocations.map((location) => ({
          id: location.id,
          name: location.name,
          locationType: location.locationType,
          city: location.city,
          services: location.services.map((service) => {
            const source = service.diagnosticStudy || service.laboratoryTest || service.dentalLabService;
            return source?.active ? {
              id: service.id,
              vertical: service.vertical,
              name: source.name,
              category: source.category,
            } : null;
          }).filter(Boolean),
        })),
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] connection scope options', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить филиалы и рабочие точки связи' } satisfies ApiResponse);
  }
});

partnerConnectionsRouter.post('/:id/scopes/propose', async (req: AuthRequest, res) => {
  const actorOrganizationId = String(req.body?.organizationId || '').trim();
  const parsedScopes = parsePartnerConnectionScopes(req.body?.scopes);
  if (!actorOrganizationId) {
    return res.status(400).json({ ok: false, error: 'organizationId обязателен' } satisfies ApiResponse);
  }
  if (parsedScopes.ok === false) {
    return res.status(400).json({ ok: false, error: parsedScopes.error } satisfies ApiResponse);
  }
  const normalized = parsedScopes.scopes;
  try {
    const current = await prisma.partnerConnection.findUnique({ where: { id: String(req.params.id) } });
    if (!current) return res.status(404).json({ ok: false, error: 'Связь не найдена' } satisfies ApiResponse);
    if (current.status !== 'ACTIVE' && current.status !== 'PAUSED') {
      return res.status(409).json({ ok: false, error: 'Области сотрудничества настраиваются после подтверждения приглашения' } satisfies ApiResponse);
    }
    if (!(await actorCanAccessConnection(req.user!.id, actorOrganizationId, current, 'staff.write'))) {
      return res.status(403).json({ ok: false, error: 'Нет права изменять области этой партнёрской связи' } satisfies ApiResponse);
    }

    const [clinicBranches, partnerLocations, pendingProposal] = await Promise.all([
      normalized.some((scope) => scope.clinicBranchId)
        ? prisma.branch.findMany({
            where: { id: { in: normalized.map((scope) => scope.clinicBranchId).filter((id): id is string => Boolean(id)) }, organizationId: current.clinicOrganizationId, active: true },
            select: { id: true },
          })
        : Promise.resolve([]),
      normalized.some((scope) => scope.partnerWorkLocationId)
        ? prisma.partnerWorkLocation.findMany({
            where: {
              id: { in: normalized.map((scope) => scope.partnerWorkLocationId).filter((id): id is string => Boolean(id)) },
              organizationId: current.partnerOrganizationId,
              archivedAt: null,
              publicationStatus: 'VERIFIED',
              OR: [
                { locationType: { not: 'HOSTED_AT_CLINIC' } },
                { locationType: 'HOSTED_AT_CLINIC', hostApprovalStatus: 'APPROVED' },
              ],
            },
            select: { id: true },
          })
        : Promise.resolve([]),
      prisma.partnerConnectionScopeProposal.findFirst({
        where: { connectionId: current.id, status: 'PENDING' },
        select: { id: true },
      }),
    ]);
    const branchIds = new Set(clinicBranches.map((branch) => branch.id));
    const locationIds = new Set(partnerLocations.map((location) => location.id));
    if (normalized.some((scope) => scope.clinicBranchId && !branchIds.has(scope.clinicBranchId))) {
      return res.status(400).json({ ok: false, error: 'Один из филиалов не принадлежит клинике или неактивен' } satisfies ApiResponse);
    }
    if (normalized.some((scope) => scope.partnerWorkLocationId && !locationIds.has(scope.partnerWorkLocationId))) {
      return res.status(400).json({ ok: false, error: 'Одна из рабочих точек не принадлежит партнёру или не опубликована' } satisfies ApiResponse);
    }
    if (pendingProposal) return res.status(409).json({ ok: false, error: 'У этой связи уже есть ожидающее согласования изменение областей' } satisfies ApiResponse);

    const proposal = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-connection-lifecycle:' + current.id,
      );
      const liveConnection = await tx.partnerConnection.findFirst({
        where: { id: current.id, status: { in: ['ACTIVE', 'PAUSED'] } },
        select: { id: true },
      });
      if (!liveConnection) return null;
      const stillPending = await tx.partnerConnectionScopeProposal.findFirst({
        where: { connectionId: current.id, status: 'PENDING' },
        select: { id: true },
      });
      if (stillPending) return null;
      const created = await tx.partnerConnectionScopeProposal.create({
        data: {
          id: uid(),
          connectionId: current.id,
          proposedByOrganizationId: actorOrganizationId,
          proposedByUserId: req.user!.id,
          status: 'PENDING',
          scopeSnapshot: normalized as any,
        },
      });
      await tx.partnerConnectionEvent.create({
        data: {
          id: uid(),
          connectionId: current.id,
          actorOrganizationId,
          actorUserId: req.user!.id,
          action: 'SCOPES_PROPOSED',
          fromStatus: current.status,
          toStatus: current.status,
          note: 'Предложено областей: ' + normalized.length,
        },
      });
      return created;
    });
    if (!proposal) return res.status(409).json({ ok: false, error: 'Изменение областей уже отправлено другой операцией' } satisfies ApiResponse);
    await auditFromReq(req, {
      action: 'partner_connection.scopes_proposed',
      entity: 'partner_connection',
      entityId: current.id,
      details: { organizationId: actorOrganizationId, proposalId: proposal.id, scopeCount: normalized.length },
    });
    return res.status(201).json({ ok: true, data: proposal } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] scope proposal', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось отправить изменение областей на согласование' } satisfies ApiResponse);
  }
});

partnerConnectionsRouter.post('/:id/scopes/:proposalId/decision', async (req: AuthRequest, res) => {
  const actorOrganizationId = String(req.body?.organizationId || '').trim();
  const decision = String(req.body?.decision || '').trim().toUpperCase();
  if (!actorOrganizationId || !['APPROVE', 'REJECT'].includes(decision)) {
    return res.status(400).json({ ok: false, error: 'Укажите organizationId и decision APPROVE или REJECT' } satisfies ApiResponse);
  }
  try {
    const proposal = await prisma.partnerConnectionScopeProposal.findFirst({
      where: { id: String(req.params.proposalId), connectionId: String(req.params.id) },
      include: { connection: true },
    });
    if (!proposal) return res.status(404).json({ ok: false, error: 'Предложение областей не найдено' } satisfies ApiResponse);
    const connection = proposal.connection;
    if (proposal.status !== 'PENDING' || (connection.status !== 'ACTIVE' && connection.status !== 'PAUSED')) {
      return res.status(409).json({ ok: false, error: 'Предложение уже обработано или связь неактивна' } satisfies ApiResponse);
    }
    const expectedCounterparty = proposal.proposedByOrganizationId === connection.clinicOrganizationId
      ? connection.partnerOrganizationId
      : proposal.proposedByOrganizationId === connection.partnerOrganizationId
        ? connection.clinicOrganizationId
        : '';
    if (!expectedCounterparty || actorOrganizationId !== expectedCounterparty) {
      return res.status(403).json({ ok: false, error: 'Решение может принять только вторая сторона партнёрской связи' } satisfies ApiResponse);
    }
    if (!(await actorCanAccessConnection(req.user!.id, actorOrganizationId, connection, 'staff.write'))) {
      return res.status(403).json({ ok: false, error: 'Нет права согласовывать области этой партнёрской связи' } satisfies ApiResponse);
    }

    const parsed = parsePartnerConnectionScopes(proposal.scopeSnapshot);
    if (!parsed.ok) return res.status(409).json({ ok: false, error: 'Сохранённое предложение содержит некорректную область' } satisfies ApiResponse);
    const normalized = parsed.scopes;

    if (decision === 'APPROVE') {
      const [clinicBranches, partnerLocations] = await Promise.all([
        normalized.some((scope) => scope.clinicBranchId)
          ? prisma.branch.findMany({
              where: { id: { in: normalized.map((scope) => scope.clinicBranchId).filter((id): id is string => Boolean(id)) }, organizationId: connection.clinicOrganizationId, active: true },
              select: { id: true },
            })
          : Promise.resolve([]),
        normalized.some((scope) => scope.partnerWorkLocationId)
          ? prisma.partnerWorkLocation.findMany({
              where: {
                id: { in: normalized.map((scope) => scope.partnerWorkLocationId).filter((id): id is string => Boolean(id)) },
                organizationId: connection.partnerOrganizationId,
                archivedAt: null,
                publicationStatus: 'VERIFIED',
                OR: [
                  { locationType: { not: 'HOSTED_AT_CLINIC' } },
                  { locationType: 'HOSTED_AT_CLINIC', hostApprovalStatus: 'APPROVED' },
                ],
              },
              select: { id: true },
            })
          : Promise.resolve([]),
      ]);
      const branchIds = new Set(clinicBranches.map((branch) => branch.id));
      const locationIds = new Set(partnerLocations.map((location) => location.id));
      if (normalized.some((scope) => scope.clinicBranchId && !branchIds.has(scope.clinicBranchId))) {
        return res.status(409).json({ ok: false, error: 'Один из филиалов с момента предложения стал недоступен' } satisfies ApiResponse);
      }
      if (normalized.some((scope) => scope.partnerWorkLocationId && !locationIds.has(scope.partnerWorkLocationId))) {
        return res.status(409).json({ ok: false, error: 'Одна из рабочих точек с момента предложения стала недоступна' } satisfies ApiResponse);
      }
    }

    const changed = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'partner-connection-lifecycle:' + connection.id,
      );
      const liveConnection = await tx.partnerConnection.findFirst({
        where: { id: connection.id, status: { in: ['ACTIVE', 'PAUSED'] } },
        select: { id: true },
      });
      if (!liveConnection) return false;
      const updateProposal = await tx.partnerConnectionScopeProposal.updateMany({
        where: { id: proposal.id, status: 'PENDING' },
        data: {
          status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          decidedByOrganizationId: actorOrganizationId,
          decidedByUserId: req.user!.id,
          decidedAt: new Date(),
        },
      });
      if (updateProposal.count !== 1) return false;

      if (decision === 'APPROVE') {
        await tx.partnerConnectionScope.updateMany({
          where: { connectionId: connection.id, active: true },
          data: { active: false },
        });
        if (normalized.length) {
          await tx.partnerConnectionScope.createMany({
            data: normalized.map((scope) => ({
              id: uid(),
              connectionId: connection.id,
              clinicBranchId: scope.clinicBranchId,
              partnerWorkLocationId: scope.partnerWorkLocationId,
              serviceCategories: scope.serviceCategories,
              active: true,
            })),
          });
        }
      }

      await tx.partnerConnectionEvent.create({
        data: {
          id: uid(),
          connectionId: connection.id,
          actorOrganizationId,
          actorUserId: req.user!.id,
          action: decision === 'APPROVE' ? 'SCOPES_APPROVED' : 'SCOPES_REJECTED',
          fromStatus: connection.status,
          toStatus: connection.status,
          note: 'Предложение ' + (decision === 'APPROVE' ? 'согласовано' : 'отклонено'),
        },
      });
      return true;
    });
    if (!changed) return res.status(409).json({ ok: false, error: 'Предложение уже обработано другой операцией' } satisfies ApiResponse);
    await auditFromReq(req, {
      action: decision === 'APPROVE' ? 'partner_connection.scopes_approved' : 'partner_connection.scopes_rejected',
      entity: 'partner_connection',
      entityId: connection.id,
      details: { organizationId: actorOrganizationId, proposalId: proposal.id },
    });
    const result = await loadConnection(connection.id);
    return res.json({ ok: true, data: result ? publicConnection(result) : null } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] scope decision', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось обработать согласование областей' } satisfies ApiResponse);
  }
});

export default partnerConnectionsRouter;
