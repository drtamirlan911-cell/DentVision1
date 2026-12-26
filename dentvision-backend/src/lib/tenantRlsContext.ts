import type { Prisma, PrismaClient } from '@prisma/client';
import type { AuthUser } from '../types/index.js';

const MAX_IDENTIFIER_LENGTH = 256;
const MAX_BRANCHES = 512;
const SUPPLIER_ORGANIZATION_TYPES = new Set(['SUPPLIER', 'SUPPLIER_COMPANY']);
const trustedTenantContexts = new WeakSet<object>();

export type TenantRlsContext = Readonly<{
  actorUserId: string;
  organizationId: string;
  organizationOriginalId?: string;
  organizationType?: string;
  clinicId?: string;
  supplierId?: string;
  branchId?: string;
  branchIds: readonly string[];
}>;

type TenantContextTransaction = Pick<Prisma.TransactionClient, '$queryRaw'>;

function requiredIdentifier(value: unknown, field: string): string {
  const normalized = optionalIdentifier(value, field);
  if (!normalized) throw new Error(`Tenant RLS context requires ${field}.`);
  return normalized;
}

function containsControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function optionalIdentifier(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Error(`Tenant RLS context ${field} must be a string.`);
  if (value.length === 0 || value.trim() !== value || value.length > MAX_IDENTIFIER_LENGTH || containsControlCharacters(value)) {
    throw new Error(`Tenant RLS context ${field} is malformed.`);
  }
  return value;
}

function optionalOrganizationType(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(value)) {
    throw new Error('Tenant RLS context organizationType is malformed.');
  }
  return value.toUpperCase();
}

function normalizedBranchIds(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error('Tenant RLS context branchIds must be an array.');
  if (value.length > MAX_BRANCHES) throw new Error('Tenant RLS context has too many branchIds.');

  const unique = new Set<string>();
  for (const branchId of value) unique.add(requiredIdentifier(branchId, 'branchIds[]'));
  return [...unique].sort();
}

/**
 * Build a database context only from the server-hydrated AuthUser produced by
 * authenticate(). Never pass raw JWT claims or client-supplied tenant headers.
 *
 * PLATFORM_OWNER and guests are global/anonymous execution modes, not tenant
 * contexts. Legacy supplierId-only and lecturerId-only claims are deliberately
 * not accepted: they must first be resolved to a current organization PersonRole.
 */
export function tenantRlsContextFromAuthUser(user: AuthUser): TenantRlsContext {
  if (!user || typeof user !== 'object') throw new Error('Tenant RLS context requires an authenticated user.');
  if (user.isGuest) throw new Error('Guest requests cannot open a tenant-scoped transaction.');
  if (String(user.role).toUpperCase() === 'PLATFORM_OWNER') {
    throw new Error('Platform-owner operations must use the separate global execution path.');
  }

  const actorUserId = requiredIdentifier(user.id, 'userId');
  const organizationId = requiredIdentifier(user.organizationId, 'organizationId');
  const organizationOriginalId = optionalIdentifier(user.organizationOriginalId, 'organizationOriginalId');
  const organizationType = optionalOrganizationType(user.organizationType);
  const clinicClaim = optionalIdentifier(user.clinicId, 'clinicId');

  if (organizationOriginalId && !organizationType) {
    throw new Error('organizationOriginalId requires a verified organizationType.');
  }
  if (clinicClaim && organizationType && organizationType !== 'CLINIC') {
    throw new Error('clinicId cannot be mixed with a non-clinic organization context.');
  }

  let clinicId = clinicClaim;
  if (organizationType === 'CLINIC' && organizationOriginalId) {
    if (clinicId && clinicId !== organizationOriginalId) {
      throw new Error('clinicId does not match the verified organizationOriginalId.');
    }
    clinicId = organizationOriginalId;
  }

  // The source supplier ID is derived from the verified Organization record,
  // never from the legacy supplierId JWT claim. A supplier without a canonical
  // organization context is intentionally rejected until its auth path is
  // revalidated on every request.
  let supplierId: string | undefined;
  if (organizationType && SUPPLIER_ORGANIZATION_TYPES.has(organizationType)) {
    if (!organizationOriginalId) {
      throw new Error('Supplier tenant context requires a verified organizationOriginalId.');
    }
    supplierId = organizationOriginalId;
  }

  const branchIds = normalizedBranchIds(user.branchIds);
  const selectedBranchId = optionalIdentifier(user.branchId, 'branchId');
  const assignedBranchId = optionalIdentifier(user.assignedBranchId, 'assignedBranchId');
  if (selectedBranchId && assignedBranchId && selectedBranchId !== assignedBranchId) {
    throw new Error('Selected branchId conflicts with the server-resolved assignedBranchId.');
  }
  const branchId = selectedBranchId || assignedBranchId;
  if (branchId && !branchIds.includes(branchId)) {
    throw new Error('Selected branchId must be included in the authorized branchIds list.');
  }

  const context: TenantRlsContext = Object.freeze({
    actorUserId,
    organizationId,
    organizationOriginalId,
    organizationType,
    clinicId,
    supplierId,
    branchId,
    branchIds: Object.freeze(branchIds),
  });
  trustedTenantContexts.add(context);
  return context;
}

/**
 * Install trusted tenant identifiers on the current transaction connection.
 * The third set_config argument is true, giving SET LOCAL transaction semantics.
 * Never call this outside a transaction and never replace it with session SET.
 */
export async function setLocalTenantRlsContext(
  transaction: TenantContextTransaction,
  context: TenantRlsContext,
): Promise<void> {
  if (!context || typeof context !== 'object' || !trustedTenantContexts.has(context)) {
    throw new Error('Tenant RLS context must be created by tenantRlsContextFromAuthUser().');
  }
  await transaction.$queryRaw`
    SELECT
      set_config('app.actor_user_id', ${context.actorUserId}, true),
      set_config('app.organization_id', ${context.organizationId}, true),
      set_config('app.organization_original_id', ${context.organizationOriginalId || ''}, true),
      set_config('app.organization_type', ${context.organizationType || ''}, true),
      set_config('app.clinic_id', ${context.clinicId || ''}, true),
      set_config('app.supplier_id', ${context.supplierId || ''}, true),
      set_config('app.branch_id', ${context.branchId || ''}, true),
      set_config('app.branch_ids', ${JSON.stringify(context.branchIds)}, true)
  `;
}

/**
 * Run a short, explicit unit of work with transaction-local tenant GUCs.
 * This is not an Express request wrapper and does not instrument singleton
 * Prisma calls. Pass the transaction client to every database operation in
 * the callback. Existing interactive transactions should call
 * setLocalTenantRlsContext() once on that transaction before tenant queries.
 */
export async function runTenantScopedTransaction<T>(
  client: PrismaClient,
  user: AuthUser,
  work: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const context = tenantRlsContextFromAuthUser(user);
  return client.$transaction(async (transaction) => {
    await setLocalTenantRlsContext(transaction, context);
    return work(transaction);
  });
}
