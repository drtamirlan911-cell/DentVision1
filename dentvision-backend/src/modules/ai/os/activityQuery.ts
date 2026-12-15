/**
 * Visibility for the Agent Activity Center (Agentic OS §12 observability).
 *
 * Visibility is a different question from "may this tool run" (that's
 * `access.ts` + the kernel) — it's "whose recorded activity may this caller
 * see". A DOCTOR with no `bi.read` still gets to see their own AI actions
 * inside the active tenant (accountability shouldn't require a reporting
 * permission); a personal row from another clinic must not bypass that
 * tenant boundary. `bi.read` widens visibility to the whole active clinic
 * and, when the caller's permission graph is organization-scoped, that
 * organization; only SUPERADMIN sees the platform tier. `assigned_team` (teamKey) has no producer yet — Stage 9
 * is what starts stamping it on activity rows — so that branch is omitted
 * here rather than shipped as dead code that always evaluates to nothing.
 */

import type { Prisma } from '@prisma/client';
import prisma from '../../../lib/prisma.js';
import { resolveClinicAccess, resolveOrganizationIdForClinic } from '../../../lib/orgContext.js';
import { resolveUserPermissions } from '../../../lib/resolvePermissions.js';
import { permissionsSatisfy } from '../../../lib/permissions.js';

export interface ActivityVisibility {
  where: Prisma.AgentActivityWhereInput;
  /** Whether PHI-sensitivity rows may be shown unredacted to this caller. */
  canReadPhi: boolean;
}

export interface ApprovalVisibility {
  where: Prisma.AiApprovalWhereInput;
  /** Whether PHI-bearing approval arguments/notes may be returned to this caller. */
  canReadPhi: boolean;
}

interface VisibilityTier {
  isPlatform: boolean;
  isPlatformOwner: boolean;
  resolvedClinicId: string | null;
  organizationId: string | null;
  canReadWide: boolean;
  canReadPhi: boolean;
}

/** Matches nothing — for a caller we cannot identify at all. */
const DENY_ALL = { id: { equals: '__no_such_activity__' } };

/**
 * Shared identity/permission resolution behind both `buildActivityFilter`
 * and `buildApprovalFilter` — one DB round-trip for role + clinic
 * membership + permission set, reused to build either model's WHERE clause.
 * Returns `null` for a caller that cannot be identified at all.
 */
async function resolveVisibilityTier(userId: string, clinicId: string | null): Promise<VisibilityTier | null> {
  if (!userId) return null;

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user) return null;

  if (user.role === 'SUPERADMIN') {
    return { isPlatform: true, isPlatformOwner: false, resolvedClinicId: null, organizationId: null, canReadWide: true, canReadPhi: true };
  }
  // Platform owners receive platform-wide AI activity oversight, but never
  // clinical payloads, result summaries or patient-identifying evidence.
  // When they explicitly enter a tenant workspace, resolve that workspace's
  // own membership/permissions below instead of applying the global view.
  if (user.role === 'PLATFORM_OWNER' && !clinicId) {
    return { isPlatform: true, isPlatformOwner: true, resolvedClinicId: null, organizationId: null, canReadWide: true, canReadPhi: false };
  }

  let role = String(user.role);
  let resolvedClinicId: string | null = null;
  let organizationId: string | null = null;
  if (clinicId) {
    const access = await resolveClinicAccess(userId, clinicId);
    if (access) {
      role = access.role;
      resolvedClinicId = clinicId;
      organizationId = await resolveOrganizationIdForClinic(clinicId);
    }
  }

  const permissions = new Set(await resolveUserPermissions(userId, organizationId ?? resolvedClinicId, role));
  return {
    isPlatform: false,
    isPlatformOwner: false,
    resolvedClinicId,
    organizationId,
    canReadWide: permissionsSatisfy(permissions, 'bi.read'),
    canReadPhi: permissionsSatisfy(permissions, 'medical.read'),
  };
}

export async function buildActivityFilter(userId: string, clinicId: string | null): Promise<ActivityVisibility> {
  const tier = await resolveVisibilityTier(userId, clinicId);
  if (!tier) return { where: DENY_ALL, canReadPhi: false };
  if (tier.isPlatform) return { where: {}, canReadPhi: tier.canReadPhi };

  // Personal visibility is tenant-scoped too. Otherwise a user with
  // medical.read in Clinic A could see their own PHI-bearing activity from
  // Clinic B and have it unredacted by Clinic A's permission.
  const ownScope: Prisma.AgentActivityWhereInput = tier.resolvedClinicId
    ? {
        actorUserId: userId,
        OR: [
          { clinicId: tier.resolvedClinicId },
          ...(tier.organizationId ? [{ organizationId: tier.organizationId }] : []),
        ],
      }
    : { actorUserId: userId, clinicId: null, organizationId: null };
  const or: Prisma.AgentActivityWhereInput[] = [ownScope];
  if (tier.canReadWide && tier.resolvedClinicId) or.push({ clinicId: tier.resolvedClinicId });
  if (tier.canReadWide && tier.organizationId) or.push({ organizationId: tier.organizationId });

  return { where: { OR: or }, canReadPhi: Boolean(tier.resolvedClinicId && tier.canReadPhi) };
}

/** Same visibility ladder as `buildActivityFilter`, keyed to `AiApproval`'s own field names. */
export async function buildApprovalFilter(userId: string, clinicId: string | null): Promise<ApprovalVisibility> {
  const tier = await resolveVisibilityTier(userId, clinicId);
  if (!tier) return { where: DENY_ALL, canReadPhi: false };
  if (tier.isPlatform && !tier.isPlatformOwner) return { where: {}, canReadPhi: true };
  // A platform owner may inspect the activity timeline globally, but AI
  // approval queues can contain patient/clinical context. Keep approvals
  // limited to the owner's own unscoped records and redact PHI.
  if (tier.isPlatformOwner) {
    return {
      where: { requestedByUserId: userId, clinicId: null, organizationId: null },
      canReadPhi: false,
    };
  }

  // A requester's own approval is still tenant data. Keep it inside the
  // verified active clinic/organization before applying the PHI permission.
  const ownScope: Prisma.AiApprovalWhereInput = tier.resolvedClinicId
    ? {
        requestedByUserId: userId,
        OR: [
          { clinicId: tier.resolvedClinicId },
          ...(tier.organizationId ? [{ organizationId: tier.organizationId }] : []),
        ],
      }
    : { requestedByUserId: userId, clinicId: null, organizationId: null };
  const or: Prisma.AiApprovalWhereInput[] = [ownScope];
  if (tier.canReadWide && tier.resolvedClinicId) or.push({ clinicId: tier.resolvedClinicId });
  if (tier.canReadWide && tier.organizationId) or.push({ organizationId: tier.organizationId });

  return { where: { OR: or }, canReadPhi: Boolean(tier.resolvedClinicId && tier.canReadPhi) };
}

/**
 * Nulls the payload/result of PHI-sensitivity rows for a caller who cannot read
 * PHI. Visibility (which rows) is separate from this (what those rows reveal).
 *
 * Evidence goes through the same gate. Its `sourceId` is a patient id on
 * exactly the tools whose rows are marked `phi`, so returning it while nulling
 * `argsRedacted` would hand back through one field what the other just hid.
 * The entries are kept, with the identifying half removed: the reader still
 * learns the action was based on a patient record, without learning which one.
 */
export function redactPhiRows<
  T extends {
    sensitivity: string;
    argsRedacted: unknown;
    resultSummary: string | null;
    evidence?: Array<{ sourceId: string; snapshot?: unknown }>;
  },
>(rows: T[], canReadPhi: boolean): T[] {
  if (canReadPhi) return rows;
  return rows.map((row) =>
    row.sensitivity === 'phi'
      ? {
          ...row,
          argsRedacted: null,
          resultSummary: null,
          ...(row.evidence
            ? { evidence: row.evidence.map((e) => ({ ...e, sourceId: '', snapshot: null })) }
            : {}),
        }
      : row,
  );
}
