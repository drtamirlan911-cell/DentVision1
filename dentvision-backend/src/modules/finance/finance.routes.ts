import { safeErrorKind } from '../../lib/safeError.js';
import { Router } from 'express';
import type { Prisma, WalletOwnerType } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { loadClinicAccess, blockClinicWrites } from '../../middleware/planGate.js';
import { requirePermission } from '../../middleware/rbac.js';
import { serializeBigInt, parseTengeToMinor } from '../../lib/money.js';
import { resolveUserPermissionPolicy } from '../../lib/resolvePermissions.js';
import { PARTNER_ROLE_BY_KEY } from '../../lib/roleAccessRegistry.js';
import { permissionsSatisfy } from '../../lib/permissions.js';
import type { ExpenseCategory } from '@prisma/client';
import { getOrCreateWallet, recordSale, ledgerNetBalance } from './finance.service.js';
import { reconcilePartnerEconomics, getPartnerEconomicsTransparency, buildPartnerEconomicsDashboard, getPartnerEconomicsRule, validatePartnerEconomicsPolicyOverrides, PARTNER_VERTICALS, type PartnerVertical } from './partner-economics.service.js';
import { revenueBySource } from './revenue.service.js';
import {
  PAYOUT_STATUSES,
  PayoutError,
  listPayouts,
  transitionPayout,
  type PayoutStatus,
} from './payout.service.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { issuePartnerBranchSubscriptionInvoice, PartnerBranchBillingError } from '../billing/partnerBranchBilling.service.js';
import {
  buildPartnerFinanceBranchBreakdown,
  closePartnerFinancePeriod,
  listPartnerFinancePeriodCloses,
  PartnerFinanceError,
  reconcilePartnerFinance,
  recordPartnerRefund,
  getPartnerFinanceLedgerRows,
  type PartnerFinanceVertical,
} from './partner-finance-ledger.service.js';

// Finance Core (Phase 4, DENTVISION_V2_INTEGRATION_PLAN.md §6). Wallets, ledger,
// transactions and commission rules. Amounts are minor units (тиын) and returned
// as strings (BigInt) to stay JSON-safe.
export const financeRouter = Router();

financeRouter.use(authenticate);
financeRouter.use(loadClinicAccess);
financeRouter.use(blockClinicWrites);

const OWNER_TYPES = ['CLINIC', 'SUPPLIER', 'ACADEMY', 'LECTURER', 'PARTNER', 'PLATFORM', 'GATEWAY'];

function requirePlatformFinance(req: AuthRequest, res: any): boolean {
  if (req.user?.role !== 'SUPERADMIN') {
    res.status(403).json({ ok: false, error: 'Требуются права платформенного финансового администратора' } satisfies ApiResponse);
    return false;
  }
  return true;
}

/**
 * Wallet reads are intentionally NOT gated by `requirePermission('finance.manage')`:
 * a clinic/supplier needs to read its own balance without holding that platform
 * permission. This is the actual authorization boundary for /wallets/:ownerType/:ownerId
 * — kept as a named guard (rather than inline in the handler) so it can't be
 * silently dropped in a future refactor.
 */
function walletOwnershipGuard(req: AuthRequest, ownerType: string, ownerId: string): boolean {
  if (req.user?.role === 'SUPERADMIN') return true;
  if (ownerType === 'CLINIC') return req.user?.clinicId === ownerId;
  if (ownerType === 'SUPPLIER') return req.user?.supplierId === ownerId;
  // organizationId alone is not sufficient: it must map to the wallet owner type
  // represented by the current context. Never let an organization ID authorize
  // an arbitrary ownerType with the same UUID.
  if (ownerType === 'PARTNER') return (req.user?.organizationOriginalId || req.user?.organizationId) === ownerId;
  return false;
}

async function hasActivePartnerWalletReadAccess(user: AuthRequest['user']): Promise<boolean> {
  if (!user?.id || !user.organizationId || !user.organizationOriginalId) return false;
  const organization = await prisma.organization.findFirst({
    where: {
      id: user.organizationId,
      originalId: user.organizationOriginalId,
      archivedAt: null,
    },
    select: { type: true, originalType: true },
  });
  const isPartnerOrganization = Boolean(
    (organization?.type === 'DIAGNOSTIC_CENTER' && organization.originalType === 'DiagnosticCenter')
    || (organization?.type === 'LABORATORY' && organization.originalType === 'Laboratory'),
  );
  return isPartnerOrganization
    && hasPartnerFinanceReadPermission(user.id, user.organizationId);
}

// Wallet list for current user context
financeRouter.get('/wallets', async (req: AuthRequest, res) => {
  try {
    const partnerOwnerId = req.user?.organizationOriginalId || req.user?.organizationId;
    const canReadPartnerWallet = req.user?.role === 'SUPERADMIN'
      || await hasActivePartnerWalletReadAccess(req.user);
    // Platform finance needs the complete wallet catalogue, but that view is
    // reserved to SUPERADMIN. Every other caller remains limited to their own
    // active clinic/supplier wallets and a partner wallet with billing.read.
    const where = req.user?.role === 'SUPERADMIN'
      ? {}
      : {
          OR: [
            ...(req.user?.clinicId ? [{ ownerType: 'CLINIC' as any, ownerId: req.user.clinicId }] : []),
            ...(req.user?.supplierId ? [{ ownerType: 'SUPPLIER' as any, ownerId: req.user.supplierId }] : []),
            ...(partnerOwnerId && canReadPartnerWallet ? [{ ownerType: 'PARTNER' as any, ownerId: partnerOwnerId }] : []),
          ],
        };
    const wallets = await prisma.wallet.findMany({ where });
    res.json({ ok: true, data: serializeBigInt(wallets) } satisfies ApiResponse);
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Ошибка загрузки кошельков' } satisfies ApiResponse);
  }
});

// Wallet balance for an owner.
financeRouter.get('/wallets/:ownerType/:ownerId', async (req: AuthRequest, res) => {
  try {
    const ownerType = String(req.params.ownerType).toUpperCase();
    if (!OWNER_TYPES.includes(ownerType)) {
      return res.status(400).json({ ok: false, error: 'Некорректный тип владельца' } satisfies ApiResponse);
    }
    const ownerId = req.params.ownerId as string;
    if (!walletOwnershipGuard(req, ownerType, ownerId)) {
      return res.status(403).json({ ok: false, error: 'Forbidden' } satisfies ApiResponse);
    }
    if (ownerType === 'PARTNER' && req.user?.role !== 'SUPERADMIN'
      && !(await hasActivePartnerWalletReadAccess(req.user))) {
      return res.status(403).json({ ok: false, error: 'Просмотр кошелька партнёра требует эффективного права billing.read в активной организации' } satisfies ApiResponse);
    }
    const wallet = await getOrCreateWallet(ownerType as WalletOwnerType, ownerId);
    return res.json({ ok: true, data: serializeBigInt(wallet) } satisfies ApiResponse);
  } catch (error) {
    console.error('Get wallet error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при получении кошелька' } satisfies ApiResponse);
  }
});

// Transactions list (platform).
financeRouter.get('/transactions', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
    const isSuper = req.user?.role === 'SUPERADMIN';
    const partnerOwnerId = req.user?.organizationOriginalId || req.user?.organizationId;
    // Non-superadmins only see transactions tied to their own wallet(s).
    const ownerFilter: any = {};
    if (!isSuper) {
      const ids: string[] = [];
      if (req.user?.clinicId) ids.push(req.user.clinicId);
      if (req.user?.supplierId) ids.push(req.user.supplierId);
      if (partnerOwnerId) ids.push(partnerOwnerId);
      if (ids.length === 0) {
        return res.json({ ok: true, data: [] } satisfies ApiResponse);
      }
      // A transaction has no wallet of its own — it reaches one through its
      // ledger entries, and a transfer has two. `where: { wallet: ... }` named
      // a field `Transaction` does not have, so Prisma rejected the query and
      // this endpoint answered 500 for every caller who was not SUPERADMIN
      // (a SUPERADMIN skips this branch entirely, which is why it went
      // unnoticed). "Transactions that touched one of my wallets" is the
      // filter that was meant.
      const walletScopes: Array<{ ownerType: WalletOwnerType; ownerId: string }> = [];
      if (req.user?.clinicId) walletScopes.push({ ownerType: 'CLINIC', ownerId: req.user.clinicId });
      if (req.user?.supplierId) walletScopes.push({ ownerType: 'SUPPLIER', ownerId: req.user.supplierId });
      if (partnerOwnerId) walletScopes.push({ ownerType: 'PARTNER', ownerId: partnerOwnerId });
      ownerFilter.ledgerEntries = {
        some: {
          wallet: {
            OR: walletScopes.map(({ ownerType, ownerId }) => ({ ownerType, ownerId })),
          },
        },
      };
    }
    const transactions = await prisma.transaction.findMany({
      where: ownerFilter,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: { ledgerEntries: true },
    });
    return res.json({ ok: true, data: serializeBigInt(transactions) } satisfies ApiResponse);
  } catch (error) {
    console.error('List transactions error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при получении транзакций' } satisfies ApiResponse);
  }
});

financeRouter.get('/partner-economics/dashboard', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const parseDate = (value: unknown): Date | undefined => {
      if (typeof value !== 'string' || !value) return undefined;
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) throw new Error('Некорректная дата');
      return d;
    };
    const from = parseDate(req.query.from);
    const to = parseDate(req.query.to);
    const requestedVertical = typeof req.query.vertical === 'string' ? req.query.vertical : undefined;
    if (requestedVertical && !Object.values(PARTNER_VERTICALS).includes(requestedVertical as PartnerVertical)) {
      return res.status(400).json({ ok: false, error: 'Некорректный vertical' } satisfies ApiResponse);
    }
    const data = await getPartnerEconomicsTransparency({
      from, to,
      vertical: requestedVertical as PartnerVertical | undefined,
      partnerId: typeof req.query.partnerId === 'string' ? req.query.partnerId : undefined,
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
    });
    return res.json({ ok: true, data: serializeBigInt(buildPartnerEconomicsDashboard(data.rows, data.period)) } satisfies ApiResponse);
  } catch (error: any) {
    const badDate = error?.message === 'Некорректная дата';
    return res.status(badDate ? 400 : 500).json({ ok: false, error: badDate ? error.message : 'Не удалось собрать dashboard экономики партнёров' } satisfies ApiResponse);
  }
});

financeRouter.get('/partner-economics/reconciliation', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const from = typeof req.query.from === 'string' ? new Date(req.query.from) : undefined;
    const to = typeof req.query.to === 'string' ? new Date(req.query.to) : undefined;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from >= to)) {
      return res.status(400).json({ ok: false, error: 'Некорректный период сверки' } satisfies ApiResponse);
    }
    const verticalValue = typeof req.query.vertical === 'string' ? req.query.vertical : undefined;
    if (verticalValue && !(Object.values(PARTNER_VERTICALS) as string[]).includes(verticalValue)) {
      return res.status(400).json({ ok: false, error: 'Некорректный vertical' } satisfies ApiResponse);
    }
    const vertical = verticalValue as PartnerVertical | undefined;
    const partnerId = typeof req.query.partnerId === 'string' && req.query.partnerId.trim() ? req.query.partnerId.trim() : undefined;
    const branchId = typeof req.query.branchId === 'string' && req.query.branchId.trim() ? req.query.branchId.trim() : undefined;
    if ((partnerId && partnerId.length > 128) || (branchId && branchId.length > 128)) {
      return res.status(400).json({ ok: false, error: 'Некорректный фильтр партнёра или филиала' } satisfies ApiResponse);
    }
    const result = await reconcilePartnerEconomics({ from, to, vertical, partnerId, branchId });
    return res.json({ ok: true, data: serializeBigInt(result) } satisfies ApiResponse);
  } catch (error) {
    console.error('Partner economics reconciliation error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось выполнить сверку экономики партнёров' } satisfies ApiResponse);
  }
});

financeRouter.get('/partner-economics/transparency', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const parseDate = (value: unknown): Date | undefined => {
      if (typeof value !== 'string' || !value) return undefined;
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) throw new Error('Некорректная дата');
      return d;
    };
    const from = parseDate(req.query.from);
    const to = parseDate(req.query.to);
    const requestedVertical = typeof req.query.vertical === 'string' ? req.query.vertical : undefined;
    if (requestedVertical && !Object.values(PARTNER_VERTICALS).includes(requestedVertical as PartnerVertical)) {
      return res.status(400).json({ ok: false, error: 'Некорректный vertical' } satisfies ApiResponse);
    }
    const data = await getPartnerEconomicsTransparency({
      from,
      to,
      vertical: requestedVertical as PartnerVertical | undefined,
      partnerId: typeof req.query.partnerId === 'string' ? req.query.partnerId : undefined,
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
    });
    return res.json({ ok: true, data: serializeBigInt(data) } satisfies ApiResponse);
  } catch (error: any) {
    const message = error?.message === 'Некорректная дата' ? error.message : 'Не удалось загрузить прозрачность partner economics';
    return res.status(error?.message === 'Некорректная дата' ? 400 : 500).json({ ok: false, error: message } satisfies ApiResponse);
  }
});

// Ledger integrity check (platform): net of all wallet balances must be 0.
financeRouter.get('/ledger/health', requirePermission('finance.manage'), async (req, res) => {
  if (!requirePlatformFinance(req, res)) return;
  const net = await ledgerNetBalance();
  return res.json({ ok: true, data: { netBalance: net.toString(), balanced: net === 0n } } satisfies ApiResponse);
});


async function resolvePartnerInvoiceBranchScope(
  user: AuthRequest['user'],
  organizationId: string,
): Promise<{ branchId: string | null } | null> {
  if (!user?.id || !organizationId) return null;
  const memberships = await prisma.personRole.findMany({
    where: {
      scopeType: 'organization',
      scopeId: organizationId,
      person: { userId: user.id, organizationId },
    },
    select: { role: { select: { key: true } } },
  });
  const definitions = memberships
    .map((membership) => PARTNER_ROLE_BY_KEY[String(membership.role.key || '').trim().toUpperCase()])
    .filter((definition): definition is NonNullable<typeof definition> => Boolean(definition));
  // The caller has already validated effective billing.read, including a
  // scoped personal ALLOW. The canonical role determines only the maximum
  // data scope: organization roles see all branch invoices; branch roles see
  // only their currently active branch.
  if (definitions.some((definition) => definition.defaultScope === 'ORGANIZATION')) {
    return { branchId: null };
  }
  if (!definitions.some((definition) => definition.defaultScope === 'BRANCH')) {
    return null;
  }
  const branchId = String(user.branchId || user.assignedBranchId || '').trim();
  const activeBranchIds = new Set((user.branchIds || []).map((value) => String(value)));
  if (!branchId || !activeBranchIds.has(branchId)) return null;
  return { branchId };
}

async function hasPartnerFinanceReadPermission(userId: string, organizationId: string): Promise<boolean> {
  const policy = await resolveUserPermissionPolicy(userId, organizationId);
  const permissions = new Set(policy.permissions.map((key) => String(key || '').trim()));
  const denied = new Set(policy.denied.map((key) => String(key || '').trim()));

  // A personal DENY must suppress an inherited role grant, including a
  // billing.manage grant. Higher grants may satisfy billing.read, but a
  // specific billing.read DENY always wins. Keep finance.read as a legacy
  // compatibility key during partner-role migration.
  if (denied.has('billing.read') || denied.has('finance.read')) return false;
  return permissionsSatisfy(permissions, 'billing.read')
    || permissionsSatisfy(permissions, 'finance.read');
}

/** Partner owners/finance roles can read only invoices for their active organization. */
financeRouter.get('/partner-branch-billing/invoices', async (req: AuthRequest, res) => {
  try {
    const queryOrganizationId = typeof req.query.organizationId === 'string'
      ? req.query.organizationId.trim()
      : '';
    let organizationId = '';
    let invoiceBranchScope: string | null = null;

    if (req.user?.role === 'SUPERADMIN') {
      organizationId = queryOrganizationId;
    } else {
      const activeOrganizationId = String(req.user?.organizationId || '');
      const activeOwnerId = String(req.user?.organizationOriginalId || '');
      if (!activeOrganizationId || !activeOwnerId) {
        return res.status(403).json({ ok: false, error: 'Нет активной организации партнёра' } satisfies ApiResponse);
      }
      if (queryOrganizationId && queryOrganizationId !== activeOrganizationId) {
        return res.status(403).json({ ok: false, error: 'Нельзя просматривать счета другой организации' } satisfies ApiResponse);
      }
      const organization = await prisma.organization.findFirst({
        where: { id: activeOrganizationId, originalId: activeOwnerId, archivedAt: null },
        select: { id: true, type: true, originalType: true },
      });
      if (
        !organization
        || !(
          (organization.type === 'DIAGNOSTIC_CENTER' && organization.originalType === 'DiagnosticCenter')
          || (organization.type === 'LABORATORY' && organization.originalType === 'Laboratory')
        )
      ) {
        return res.status(403).json({ ok: false, error: 'Активный контекст не является тарифицируемой организацией партнёра' } satisfies ApiResponse);
      }
      if (!(await hasPartnerFinanceReadPermission(req.user!.id, activeOrganizationId))) {
        return res.status(403).json({ ok: false, error: 'Недостаточно прав для просмотра финансовых счетов партнёра' } satisfies ApiResponse);
      }
      const invoiceScope = await resolvePartnerInvoiceBranchScope(req.user, activeOrganizationId);
      if (!invoiceScope) {
        return res.status(403).json({ ok: false, error: 'Для просмотра счетов требуется организационная финансовая роль или активный филиал с billing.read' } satisfies ApiResponse);
      }
      invoiceBranchScope = invoiceScope.branchId;
      organizationId = activeOrganizationId;
    }

    const takeRaw = Number(req.query.take ?? 50);
    const take = Number.isSafeInteger(takeRaw) && takeRaw > 0 ? Math.min(takeRaw, 100) : 50;
    const invoices = await prisma.partnerBranchSubscriptionInvoice.findMany({
      where: organizationId
        ? { organizationId, ...(invoiceBranchScope ? { branchIds: { array_contains: [invoiceBranchScope] } } : {}) }
        : {},
      orderBy: [{ periodStart: 'desc' }, { issuedAt: 'desc' }],
      take,
    });
    return res.json({ ok: true, data: serializeBigInt(invoices) } satisfies ApiResponse);
  } catch (error) {
    console.error('[partner-branch-billing] invoice list failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить счета филиальной подписки' } satisfies ApiResponse);
  }
});

/** Invoice issuance is a platform-finance operation; partners cannot set their own periods or prices. */
financeRouter.post('/partner-branch-billing/invoices', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  const organizationId = String(req.body?.organizationId || '').trim();
  const periodStart = typeof req.body?.periodStart === 'string' ? new Date(req.body.periodStart) : new Date(Number.NaN);
  const periodEnd = typeof req.body?.periodEnd === 'string' ? new Date(req.body.periodEnd) : new Date(Number.NaN);
  if (!organizationId || Number.isNaN(periodStart.getTime()) || Number.isNaN(periodEnd.getTime()) || periodEnd <= periodStart) {
    return res.status(400).json({ ok: false, error: 'organizationId, periodStart и корректный periodEnd обязательны' } satisfies ApiResponse);
  }

  try {
    const result = await issuePartnerBranchSubscriptionInvoice({
      organizationId,
      periodStart,
      periodEnd,
      createdByUserId: req.user?.id ?? null,
    });
    await auditFromReq(req, {
      action: 'partner_branch_subscription_invoice.issued',
      entity: 'partner_branch_subscription_invoice',
      entityId: result.invoice.id,
      details: {
        organizationId,
        invoiceNumber: result.invoice.invoiceNumber,
        vertical: result.invoice.vertical,
        amountMinor: String(result.invoice.amountMinor),
        periodStart: result.invoice.periodStart.toISOString(),
        periodEnd: result.invoice.periodEnd.toISOString(),
        idempotent: result.idempotent,
      },
    });
    return res.status(result.idempotent ? 200 : 201).json({
      ok: true,
      data: serializeBigInt(result.invoice),
      idempotent: result.idempotent,
    } satisfies ApiResponse);
  } catch (error: any) {
    if (error instanceof PartnerBranchBillingError) {
      return res.status(error.status).json({ ok: false, error: error.message, code: error.code } satisfies ApiResponse);
    }
    console.error('[partner-branch-billing] invoice issuance failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось выставить счёт филиальной подписки' } satisfies ApiResponse);
  }
});

// Commission rules (platform).
financeRouter.get('/commission-rules', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const { domain, scopeId } = req.query as Record<string, string | undefined>;
    const where: Record<string, unknown> = {};
    if (domain) where.domain = domain;
    if (scopeId) where.scopeId = scopeId;
    const rules = await prisma.commissionRule.findMany({ where, orderBy: { createdAt: 'desc' } });
    return res.json({ ok: true, data: rules } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка при получении правил комиссии' } satisfies ApiResponse);
  }
});

financeRouter.post('/commission-rules', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const { domain, scopeId, percentBps, splitJson } = req.body || {};
    if (!domain || !Number.isInteger(percentBps) || percentBps < 0 || percentBps > 10_000) {
      return res.status(400).json({ ok: false, error: 'domain обязателен, percentBps должен быть целым числом от 0 до 10000' } satisfies ApiResponse);
    }

    const normalizedScopeId = scopeId || null;
    const partnerVertical = (Object.values(PARTNER_VERTICALS) as string[]).includes(String(domain))
      ? domain as PartnerVertical
      : null;
    const partnerPolicyOverrides = partnerVertical && splitJson != null
      ? validatePartnerEconomicsPolicyOverrides(splitJson)
      : null;
    if (partnerPolicyOverrides && !partnerPolicyOverrides.ok) {
      return res.status(400).json({ ok: false, error: partnerPolicyOverrides.error } satisfies ApiResponse);
    }
    const rule = await prisma.$transaction(async (tx) => {
      // Seed canonical defaults (including dental-lab volume tiers) and
      // serialize all edits for this exact domain/scope pair in one transaction.
      const canonicalRule = partnerVertical
        ? await getPartnerEconomicsRule(partnerVertical, tx)
        : null;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partner-commission-rule:${String(domain)}:${normalizedScopeId || 'ORG'}`}))`;

      const existing = await tx.commissionRule.findFirst({ where: { domain, scopeId: normalizedScopeId } });
      const canonicalPolicy = canonicalRule ? {
        economicsVersion: canonicalRule.version,
        effectiveFrom: canonicalRule.effectiveFrom,
        minFeeMinor: canonicalRule.minFeeMinor.toString(),
        maxFeeMinor: canonicalRule.maxFeeMinor?.toString() ?? null,
        subscriptionMinor: canonicalRule.subscriptionMinor.toString(),
        volumeTiers: canonicalRule.volumeTiers?.map((tier) => ({
          upToMinor: tier.upToMinor?.toString() ?? null,
          percentBps: tier.percentBps,
        })) ?? null,
      } : {};
      const previous = existing?.splitJson && typeof existing.splitJson === 'object' && !Array.isArray(existing.splitJson)
        ? existing.splitJson as Record<string, unknown>
        : { ...canonicalPolicy };
      const incoming = partnerPolicyOverrides?.ok
        ? { ...partnerPolicyOverrides.value } as Record<string, unknown>
        : splitJson && typeof splitJson === 'object' && !Array.isArray(splitJson)
          ? splitJson as Record<string, unknown>
          : {};
      const priorHistory = Array.isArray(previous.history) ? previous.history : [];
      const previousVersion = Number(previous.economicsVersion) > 0
        ? Number(previous.economicsVersion)
        : canonicalRule?.version || 1;
      const version = existing ? previousVersion + 1 : Math.max(1, previousVersion);
      const now = new Date();
      const history = existing
        ? [...priorHistory, {
            version: previousVersion,
            percentBps: existing.percentBps,
            effectiveFrom: typeof previous.effectiveFrom === 'string' ? previous.effectiveFrom : existing.createdAt.toISOString(),
            effectiveTo: now.toISOString(),
            policy: Object.fromEntries(Object.entries(previous).filter(([key]) => key !== 'history')),
          }].slice(-100)
        : priorHistory;
      const candidatePolicy = {
        ...canonicalPolicy,
        ...previous,
        ...incoming,
      };
      if (partnerVertical) {
        const mergedValidation = validatePartnerEconomicsPolicyOverrides(candidatePolicy);
        if (!mergedValidation.ok) throw new PartnerFinanceError('INVALID_REFERENCE', mergedValidation.error);
      }
      const nextSplitJson = {
        ...candidatePolicy,
        economicsVersion: version,
        effectiveFrom: now.toISOString(),
        history,
      } as Prisma.InputJsonValue;
      const saved = existing
        ? await tx.commissionRule.update({
            where: { id: existing.id },
            data: { percentBps, splitJson: nextSplitJson },
          })
        : await tx.commissionRule.create({
            data: { domain, scopeId: normalizedScopeId, percentBps, splitJson: nextSplitJson },
          });
      await auditFromReq(req, {
        action: 'commission_rule.upserted',
        entity: 'commission_rule',
        entityId: saved.id,
        details: {
          domain,
          scopeId: normalizedScopeId,
          percentBps,
          previousVersion: existing ? previousVersion : null,
          version,
          effectiveFrom: now.toISOString(),
          preservedCanonicalTiers: Boolean(canonicalRule?.volumeTiers?.length),
        },
      }, tx);
      return saved;
    });
    return res.status(201).json({ ok: true, data: rule } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof PartnerFinanceError && error.code === 'INVALID_REFERENCE') {
      return res.status(400).json({ ok: false, error: error.message, code: error.code } satisfies ApiResponse);
    }
    console.error('Commission rule error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при создании правила комиссии' } satisfies ApiResponse);
  }
});

// Record a sale (platform trigger for now; later wired into shop/school checkout).
// Body: { domain, sellerType, sellerId, amount (в тенге) | amountMinor, refId? }
financeRouter.post('/sales', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const { domain, sellerType, sellerId, amount, amountMinor, refId, refType } = req.body || {};
    if (!domain || !sellerType || !sellerId || (amount === undefined && amountMinor === undefined)) {
      return res.status(400).json({
        ok: false,
        error: 'domain, sellerType, sellerId и amount обязательны',
      } satisfies ApiResponse);
    }
    if (!OWNER_TYPES.includes(String(sellerType).toUpperCase())) {
      return res.status(400).json({ ok: false, error: 'Некорректный sellerType' } satisfies ApiResponse);
    }
    let minor: bigint;
    try {
      minor = amountMinor !== undefined ? BigInt(amountMinor) : parseTengeToMinor(amount);
    } catch {
      return res.status(400).json({ ok: false, error: 'Некорректная сумма' } satisfies ApiResponse);
    }
    if (minor <= 0n) {
      return res.status(400).json({ ok: false, error: 'Сумма должна быть положительной' } satisfies ApiResponse);
    }
    const transaction = await recordSale({
      domain,
      sellerType: String(sellerType).toUpperCase() as WalletOwnerType,
      sellerId,
      amountMinor: minor,
      refType,
      refId,
    });
    await auditFromReq(req, {
      action: 'finance.sale_recorded',
      entity: 'transaction',
      entityId: transaction.id,
      details: { workflow: 'finance', queueKey: 'receivables', domain, sellerType, sellerId, amountMinor: String(minor), refType: refType || null, refId: refId || null },
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(transaction) } satisfies ApiResponse);
  } catch (error) {
    console.error('Record sale error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при проведении продажи' } satisfies ApiResponse);
  }
});

// Manual transaction (superadmin: bonuses, fees, refunds).
financeRouter.post('/transactions/manual', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const { walletId, type, amount, description, refType, refId } = req.body || {};
    if (!walletId || !amount || !type || !description) {
      return res.status(400).json({ ok: false, error: 'walletId, type, amount и description обязательны' } satisfies ApiResponse);
    }
    if (type !== 'CREDIT' && type !== 'DEBIT') {
      return res.status(400).json({ ok: false, error: 'type должен быть CREDIT или DEBIT' } satisfies ApiResponse);
    }
    let minor: bigint;
    try {
      minor = parseTengeToMinor(amount);
    } catch {
      return res.status(400).json({ ok: false, error: 'Некорректная сумма' } satisfies ApiResponse);
    }
    if (minor <= 0n) {
      return res.status(400).json({ ok: false, error: 'Сумма должна быть положительной' } satisfies ApiResponse);
    }
    const wallet = await prisma.wallet.findUnique({ where: { id: walletId } });
    if (!wallet) {
      return res.status(404).json({ ok: false, error: 'Кошелёк не найден' } satisfies ApiResponse);
    }
    const transaction = await prisma.$transaction(async (tx) => {
      const txn = await tx.transaction.create({
        data: {
          type: 'manual',
          status: 'completed',
          amount: minor,
          currency: wallet.currency,
          refType: refType || 'manual',
          refId: refId || null,
          meta: { description, direction: type } as Prisma.InputJsonValue,
          ledgerEntries: {
            create: [
              { walletId: wallet.id, direction: type === 'CREDIT' ? 'credit' : 'debit', amount: minor },
            ],
          },
        },
        include: { ledgerEntries: true },
      });

      if (type === 'CREDIT') {
        await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: minor } } });
      } else {
        await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { decrement: minor } } });
      }

      return txn;
    });
    await auditFromReq(req, {
      action: 'finance.manual_transaction',
      entity: 'transaction',
      entityId: transaction.id,
      details: { walletId, type, amountMinor: String(minor), description },
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(transaction) } satisfies ApiResponse);
  } catch (error) {
    console.error('Manual transaction error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при создании ручной транзакции' } satisfies ApiResponse);
  }
});

export default financeRouter;

// ─── Payout queue ───
//
// The read that did not exist. `Payout` rows were created by the lecturer and
// supplier workspaces and consumed by nothing: no queue, no decision, no money
// movement. These two endpoints are the other end of that workflow.

/** The queue itself. Defaults to what is waiting on a human. */
financeRouter.get('/payouts', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  const status = String(req.query.status || 'requested');
  const payouts = await listPayouts({
    status: (PAYOUT_STATUSES as readonly string[]).includes(status)
      ? (status as PayoutStatus)
      : undefined,
    ownerType: req.query.ownerType ? (String(req.query.ownerType) as never) : undefined,
    take: req.query.take ? Number(req.query.take) : undefined,
  });
  return res.json({ ok: true, data: serializeBigInt(payouts) } satisfies ApiResponse);
});

/**
 * Move a payout along. The ledger entry is posted on `paid` and nowhere else —
 * the service owns that rule so a second caller cannot invent its own.
 */
financeRouter.post('/payouts/:id/status', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  const next = String((req.body || {}).status || '');
  if (!(PAYOUT_STATUSES as readonly string[]).includes(next)) {
    return res.status(400).json({
      ok: false,
      error: `Статус должен быть одним из: ${PAYOUT_STATUSES.join(', ')}`,
    } satisfies ApiResponse);
  }
  try {
    const payout = await transitionPayout(String(req.params.id), next as PayoutStatus, {
      actorUserId: req.user?.id ?? null,
      onTransition: (tx) => auditFromReq(req, {
        action: 'payout.status_changed',
        entity: 'payout',
        entityId: String(req.params.id),
        details: { to: next },
      }, tx),
    });
    return res.json({ ok: true, data: serializeBigInt(payout) } satisfies ApiResponse);
  } catch (e: any) {
    if (e instanceof PayoutError) {
      const code = e.code === 'NOT_FOUND' ? 404 : e.code === 'INSUFFICIENT_FUNDS' ? 409 : 400;
      return res.status(code).json({ ok: false, error: e.message } satisfies ApiResponse);
    }
    throw e;
  }
});

// ─── Partner financial ledger: refunds, branch analytics and period close ───

function parseFinanceDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parsePartnerFinanceVertical(value: unknown): PartnerFinanceVertical | null {
  const vertical = String(value || '').trim();
  return (Object.values(PARTNER_VERTICALS) as string[]).includes(vertical)
    ? vertical as PartnerFinanceVertical
    : null;
}

financeRouter.get('/partners/:vertical/:partnerId/ledger', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const vertical = parsePartnerFinanceVertical(req.params.vertical);
    const partnerId = String(req.params.partnerId || '').trim();
    if (!vertical || !partnerId) return res.status(400).json({ ok: false, error: 'Некорректный вертикальный модуль или партнёр' } satisfies ApiResponse);
    const from = req.query.from ? parseFinanceDate(req.query.from) : undefined;
    const to = req.query.to ? parseFinanceDate(req.query.to) : undefined;
    if ((req.query.from && !from) || (req.query.to && !to) || (from && to && from >= to)) {
      return res.status(400).json({ ok: false, error: 'Некорректные границы периода' } satisfies ApiResponse);
    }
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() || undefined : undefined;
    const filter = { vertical, partnerId, branchId, from: from || undefined, to: to || undefined };
    const [rows, reconciliation] = await Promise.all([
      getPartnerFinanceLedgerRows(filter),
      reconcilePartnerFinance(filter),
    ]);
    const branchBreakdown = buildPartnerFinanceBranchBreakdown(rows.map((row) => ({
      type: row.type, amount: BigInt(row.amount), meta: row.meta,
    })));
    return res.json({
      ok: true,
      data: {
        scope: { vertical, partnerId, branchId: branchId ?? null },
        period: { from: from ?? null, to: to ?? null },
        records: rows.slice(-500).map((row) => ({
          id: row.id, type: row.type, amountMinor: row.amount.toString(),
          operationId: row.refId, meta: row.meta, createdAt: row.createdAt,
        })),
        reconciliation,
        branchBreakdown,
      },
    } satisfies ApiResponse);
  } catch (error) {
    console.error('[finance] partner ledger read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить финансовый журнал партнёра' } satisfies ApiResponse);
  }
});

financeRouter.post('/partners/:vertical/:partnerId/refunds', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const vertical = parsePartnerFinanceVertical(req.params.vertical);
    const partnerId = String(req.params.partnerId || '').trim();
    const operationId = String(req.body?.operationId || '').trim();
    if (!vertical || !partnerId || !operationId) {
      return res.status(400).json({ ok: false, error: 'vertical, partnerId и operationId обязательны' } satisfies ApiResponse);
    }
    let amountMinor: bigint;
    try {
      if (req.body?.amountMinor !== undefined) {
        const raw = String(req.body.amountMinor);
        if (!/^[1-9]\d*$/.test(raw)) throw new Error('invalid amountMinor');
        amountMinor = BigInt(raw);
      } else {
        amountMinor = parseTengeToMinor(req.body?.amount);
      }
    } catch {
      return res.status(400).json({ ok: false, error: 'Укажите положительную сумму возврата в тенге или тиынах' } satisfies ApiResponse);
    }
    const transaction = await prisma.$transaction(async (tx) => {
      const refund = await recordPartnerRefund({
        vertical,
        partnerId,
        operationId,
        amountMinor,
        reason: String(req.body?.reason || ''),
        externalReference: String(req.body?.externalReference || ''),
        idempotencyKey: String(req.body?.idempotencyKey || ''),
        actorUserId: req.user!.id,
      }, tx);
      await auditFromReq(req, {
        action: 'partner_finance.refund_recorded',
        entity: 'transaction',
        entityId: refund.id,
        details: { vertical, partnerId, operationId, amountMinor: amountMinor.toString(), externalReference: String(req.body?.externalReference || '') },
      }, tx);
      return refund;
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(transaction) } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof PartnerFinanceError) {
      const status = error.code === 'SOURCE_NOT_FOUND' ? 404
        : error.code === 'REFUND_LIMIT' || error.code === 'IDEMPOTENCY_CONFLICT' || error.code === 'PERIOD_CLOSED' ? 409
          : 400;
      return res.status(status).json({ ok: false, error: error.message, code: error.code } satisfies ApiResponse);
    }
    console.error('[finance] partner refund failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось провести финансовый возврат партнёра' } satisfies ApiResponse);
  }
});

financeRouter.get('/partners/:vertical/:partnerId/period-closes', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const vertical = parsePartnerFinanceVertical(req.params.vertical);
    const partnerId = String(req.params.partnerId || '').trim();
    if (!vertical || !partnerId) return res.status(400).json({ ok: false, error: 'Некорректный вертикальный модуль или партнёр' } satisfies ApiResponse);
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() || undefined : undefined;
    const closes = await listPartnerFinancePeriodCloses({ vertical, partnerId, branchId, take: Number(req.query.take) || 24 });
    return res.json({ ok: true, data: serializeBigInt(closes) } satisfies ApiResponse);
  } catch (error) {
    console.error('[finance] partner period closes read failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить закрытые финансовые периоды' } satisfies ApiResponse);
  }
});

financeRouter.post('/partners/:vertical/:partnerId/period-closes', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const vertical = parsePartnerFinanceVertical(req.params.vertical);
    const partnerId = String(req.params.partnerId || '').trim();
    const periodStart = parseFinanceDate(req.body?.periodStart);
    const periodEnd = parseFinanceDate(req.body?.periodEnd);
    const branchId = typeof req.body?.branchId === 'string' ? req.body.branchId.trim() || null : null;
    if (!vertical || !partnerId || !periodStart || !periodEnd) {
      return res.status(400).json({ ok: false, error: 'vertical, partnerId, periodStart и periodEnd обязательны' } satisfies ApiResponse);
    }
    const close = await prisma.$transaction(async (tx) => {
      const created = await closePartnerFinancePeriod({
        vertical, partnerId, branchId, periodStart, periodEnd, actorUserId: req.user!.id,
      }, tx);
      await auditFromReq(req, {
        action: 'partner_finance.period_closed',
        entity: 'partner_finance_period_close',
        entityId: created.id,
        details: { vertical, partnerId, branchId, periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString(), snapshotHash: created.snapshotHash, discrepancyCount: created.discrepancyCount },
      }, tx);
      return created;
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(close) } satisfies ApiResponse);
  } catch (error) {
    if (error instanceof PartnerFinanceError) {
      const status = (error.code === 'PERIOD_NOT_ELAPSED' || error.code === 'CLOSE_CONFLICT') ? 409 : 400;
      return res.status(status).json({ ok: false, error: error.message, code: error.code } satisfies ApiResponse);
    }
    console.error('[finance] partner period close failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось закрыть финансовый период партнёра' } satisfies ApiResponse);
  }
});

// ─── Platform operating expenses ───
//
// getUnitEconomics() (bi.service.ts) needs real operating costs; before this
// nothing ever wrote them, so it silently fell back to a `revenue * 0.3`
// guess. These two endpoints are the write side of that gap.

const EXPENSE_CATEGORIES = ['SERVER', 'AI_API', 'MARKETING', 'SALARY', 'SUPPORT', 'PAYMENT_FEES'];

financeRouter.get('/expenses', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const { category, from, to } = req.query as Record<string, string | undefined>;
    const where: Record<string, unknown> = { tenantId: 'platform' };
    if (category) where.category = category;
    if (from || to) {
      where.date = {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(to) } : {}),
      };
    }
    const limit = Math.min(parseInt(String(req.query.limit || '100'), 10) || 100, 500);
    const expenses = await prisma.platformExpense.findMany({
      where,
      orderBy: { date: 'desc' },
      take: limit,
    });
    return res.json({ ok: true, data: serializeBigInt(expenses) } satisfies ApiResponse);
  } catch (error) {
    console.error('List platform expenses error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при получении расходов' } satisfies ApiResponse);
  }
});

financeRouter.post('/expenses', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const { category, amount, date, meta } = req.body || {};
    if (!category || !EXPENSE_CATEGORIES.includes(String(category))) {
      return res.status(400).json({
        ok: false,
        error: `category должна быть одной из: ${EXPENSE_CATEGORIES.join(', ')}`,
      } satisfies ApiResponse);
    }
    let minor: bigint;
    try {
      minor = parseTengeToMinor(amount);
    } catch {
      return res.status(400).json({ ok: false, error: 'Некорректная сумма' } satisfies ApiResponse);
    }
    if (minor <= 0n) {
      return res.status(400).json({ ok: false, error: 'Сумма должна быть положительной' } satisfies ApiResponse);
    }
    const expense = await prisma.platformExpense.create({
      data: {
        tenantId: 'platform',
        category: category as ExpenseCategory,
        amount: minor,
        date: date ? new Date(date) : undefined,
        meta: meta ?? undefined,
      },
    });
    await auditFromReq(req, {
      action: 'platform_expense.created',
      entity: 'platform_expense',
      entityId: expense.id,
      details: { category, amountMinor: String(minor) },
    });
    return res.status(201).json({ ok: true, data: serializeBigInt(expense) } satisfies ApiResponse);
  } catch (error) {
    console.error('Create platform expense error:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Ошибка при создании расхода' } satisfies ApiResponse);
  }
});

/**
 * Platform revenue split by source, over a date range (default: last 30 days).
 *
 * Reads the `Revenue` ledger that `writeRevenue` has been filling on every
 * marketplace/academy sale and every clinic subscription activation since the
 * finance core was built, and which nothing read until now.
 */
financeRouter.get('/revenue-by-source', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  if (!requirePlatformFinance(req, res)) return;
  try {
    const parseDate = (value: unknown): Date | undefined => {
      if (typeof value !== 'string' || !value) return undefined;
      const d = new Date(value);
      return Number.isNaN(d.getTime()) ? undefined : d;
    };

    const report = await revenueBySource({
      from: parseDate(req.query.from),
      to: parseDate(req.query.to),
    });

    return res.json({ ok: true, data: report } satisfies ApiResponse);
  } catch (error) {
    console.error('[finance] revenue-by-source', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось собрать выручку по источникам' } satisfies ApiResponse);
  }
});
