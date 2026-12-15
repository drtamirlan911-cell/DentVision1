/**
 * Centralised audit-log helper.
 * Call from any module: await audit(req, 'PATIENT_VIEW', 'patient', patientId, { old, new });
 * The middleware-based approach (AuthRequest) keeps caller code minimal.
 */
import type { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { uid } from '../../lib/helpers.js';
import type { AuthRequest } from '../../types/index.js';
import { resolveAuditScope, type AuditScopeType } from './auditScope.js';

export interface AuditInput {
  action: string;
  entity?: string;
  entityId?: string;
  details?: Record<string, unknown>;
  userId?: string;
  clinicId?: string;
  organizationId?: string;
  role?: string | null;
  scopeType?: AuditScopeType;
  scopeId?: string | null;
  ip?: string;
}

type AuditClient = Pick<Prisma.TransactionClient, 'auditLog'>;

export async function writeAuditLog(input: AuditInput, client: AuditClient = prisma): Promise<void> {
  const resolvedScope = input.scopeType
    ? { scopeType: input.scopeType, scopeId: input.scopeId || null }
    : resolveAuditScope({
        role: input.role,
        clinicId: input.clinicId,
        organizationId: input.organizationId,
        action: input.action,
      });

  await client.auditLog.create({
    data: {
      id: uid(),
      userId: input.userId || null,
      clinicId: input.clinicId || null,
      scopeType: resolvedScope.scopeType,
      scopeId: resolvedScope.scopeId,
      action: input.action,
      entity: input.entity || null,
      entityId: input.entityId || null,
      details: (input.details || undefined) as any,
      ip: input.ip || null,
    },
  });
}

/** Convenience: extract req context + pass through */
export function auditFromReq(
  req: AuthRequest,
  input: Omit<AuditInput, 'userId' | 'clinicId' | 'organizationId' | 'role' | 'scopeType' | 'scopeId' | 'ip'>,
  client: AuditClient = prisma,
): Promise<void> {
  return writeAuditLog({
    ...input,
    userId: req.user?.id,
    clinicId: req.user?.clinicId,
    organizationId: req.user?.organizationId,
    role: req.user?.role,
    ip: req.ip || req.socket?.remoteAddress,
  }, client);
}
