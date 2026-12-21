import { Router } from 'express';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { resolveUserPermissionPolicy } from '../../lib/resolvePermissions.js';
import { permissionsSatisfy } from '../../lib/permissions.js';
import { uid } from '../../lib/helpers.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { safeErrorKind } from '../../lib/safeError.js';
import { canTransitionPartnerConnection, isSupportedPartnerPair, parsePartnerConnectionScopes } from './partnerConnectionPolicy.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';

export const partnerConnectionsRouter = Router();
partnerConnectionsRouter.use(authenticate);

const PARTNER_TYPES = ['DIAGNOSTIC_CENTER', 'LABORATORY'] as const;
const CONNECTION_ORGANIZATION_TYPES = ['CLINIC', ...PARTNER_TYPES] as const;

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
  permission: 'staff.read' | 'staff.write',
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

function publicConnection(connection: any) {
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
    scopes: (connection.scopes || []).filter((scope: any) => scope.active).map((scope: any) => ({
      id: scope.id,
      clinicBranchId: scope.clinicBranchId,
      partnerWorkLocationId: scope.partnerWorkLocationId,
      serviceCategories: scope.serviceCategories,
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
    },
  });
}

async function actorCanAccessConnection(
  userId: string,
  organizationId: string,
  connection: { clinicOrganizationId: string; partnerOrganizationId: string },
  permission: 'staff.read' | 'staff.write',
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
      },
      orderBy: [{ updatedAt: 'desc' }],
      take: 200,
    });
    return res.json({ ok: true, data: rows.map(publicConnection) } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-network] connection list', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить партнёрские связи' } satisfies ApiResponse);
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
      if (nextStatus === 'TERMINATED') {
        await tx.partnerConnectionScopeProposal.updateMany({
          where: { connectionId: current.id, status: 'PENDING' },
          data: { status: 'SUPERSEDED', decidedAt: new Date() },
        });
      }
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
partnerConnectionsRouter.post('/:id/scopes/propose', async (req: AuthRequest, res) => {
  const actorOrganizationId = String(req.body?.organizationId || '').trim();
  const parsedScopes = parsePartnerConnectionScopes(req.body?.scopes);
  if (!actorOrganizationId || !parsedScopes.ok) {
    return res.status(400).json({
      ok: false,
      error: !actorOrganizationId ? 'organizationId обязателен' : parsedScopes.error,
    } satisfies ApiResponse);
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
        'partner-connection-scope-proposal:' + current.id,
      );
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
        'partner-connection-scope-proposal:' + connection.id,
      );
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
