import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { calculatePartnerBranchSubscriptionQuote, PARTNER_ECONOMICS_POLICY_VERSION } from '../billing/partnerEconomics.js';
import { assertPartnerFinancePeriodOpen } from './partner-finance-ledger.service.js';
import { PARTNER_PAYMENT_SOURCES, resolvePartnerPaymentSourceIdentity, type PartnerPaymentSource } from './partnerPaymentSource.js';

export const PARTNER_VERTICALS = {
  DIAGNOSTIC_3D: 'DIAGNOSTIC_3D',
  MEDICAL_ANALYSIS: 'MEDICAL_ANALYSIS',
  DENTAL_LAB: 'DENTAL_LAB',
} as const;

export type PartnerVertical = (typeof PARTNER_VERTICALS)[keyof typeof PARTNER_VERTICALS];
type VolumeTier = { upToMinor: bigint | null; percentBps: number };

function branchSubscriptionUnitMinor(vertical: PartnerVertical): bigint {
  const quote = calculatePartnerBranchSubscriptionQuote({
    vertical,
    organizationActivated: true,
    activeBillableBranchCount: 1,
  });
  // Finance persistence uses tiyn; the canonical policy quote uses whole KZT.
  return BigInt(quote.unitPriceKzt) * 100n;
}

export interface PartnerEconomicsRule {
  vertical: PartnerVertical; version: number; effectiveFrom: string; percentBps: number; scopeId?: string | null;
  minFeeMinor: bigint; maxFeeMinor: bigint | null; subscriptionMinor: bigint; volumeTiers?: VolumeTier[];
}
export type PartnerEconomicsPolicyOverrides = {
  minFeeMinor?: string;
  maxFeeMinor?: string | null;
  subscriptionMinor?: string;
  volumeTiers?: Array<{ upToMinor: string | null; percentBps: number }>;
};

export type PartnerEconomicsPolicyValidation =
  | { ok: true; value: PartnerEconomicsPolicyOverrides }
  | { ok: false; error: string };

export function validatePartnerEconomicsPolicyOverrides(value: unknown): PartnerEconomicsPolicyValidation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'splitJson должен быть объектом комиссионной политики' };
  }
  const input = value as Record<string, unknown>;
  const output: PartnerEconomicsPolicyOverrides = {};
  const parseMinor = (raw: unknown, field: string, nullable = false): string | null => {
    if (nullable && raw === null) return null;
    if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'bigint') {
      throw new Error(`${field}: ожидается целая сумма в тиынах`);
    }
    const text = String(raw);
    if (!/^(0|[1-9]\d*)$/.test(text)) throw new Error(`${field}: ожидается неотрицательная целая сумма в тиынах`);
    return text;
  };
  try {
    if (Object.prototype.hasOwnProperty.call(input, 'minFeeMinor')) {
      output.minFeeMinor = parseMinor(input.minFeeMinor, 'minFeeMinor')!;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'maxFeeMinor')) {
      output.maxFeeMinor = parseMinor(input.maxFeeMinor, 'maxFeeMinor', true);
    }
    if (Object.prototype.hasOwnProperty.call(input, 'subscriptionMinor')) {
      output.subscriptionMinor = parseMinor(input.subscriptionMinor, 'subscriptionMinor')!;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'volumeTiers')) {
      if (input.volumeTiers === null) {
        output.volumeTiers = [];
      } else if (!Array.isArray(input.volumeTiers) || input.volumeTiers.length > 20) {
        return { ok: false, error: 'volumeTiers должен быть массивом не более чем из 20 ступеней или null' };
      } else {
      const tiers: Array<{ upToMinor: string | null; percentBps: number }> = [];
      let previousThreshold = -1n;
      for (let index = 0; index < input.volumeTiers.length; index += 1) {
        const raw = input.volumeTiers[index];
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          return { ok: false, error: `volumeTiers[${index}] должен быть объектом` };
        }
        const tier = raw as Record<string, unknown>;
        if (!Number.isInteger(tier.percentBps) || Number(tier.percentBps) < 0 || Number(tier.percentBps) > 10_000) {
          return { ok: false, error: `volumeTiers[${index}].percentBps должен быть целым числом от 0 до 10000` };
        }
        const upToMinor = parseMinor(tier.upToMinor, `volumeTiers[${index}].upToMinor`, true);
        if (upToMinor === null) {
          if (index !== input.volumeTiers.length - 1) {
            return { ok: false, error: 'Бесконечный порог объёма может быть только последней ступенью' };
          }
        } else {
          const threshold = BigInt(upToMinor);
          if (threshold <= previousThreshold) {
            return { ok: false, error: 'Пороги объёма должны строго возрастать без повторов' };
          }
          previousThreshold = threshold;
        }
        tiers.push({ upToMinor, percentBps: Number(tier.percentBps) });
      }
      output.volumeTiers = tiers;
      }
    }
    if (output.minFeeMinor !== undefined && output.maxFeeMinor !== undefined && output.maxFeeMinor !== null
      && BigInt(output.maxFeeMinor) < BigInt(output.minFeeMinor)) {
      return { ok: false, error: 'maxFeeMinor не может быть меньше minFeeMinor' };
    }
    return { ok: true, value: output };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Некорректная комиссионная политика' };
  }
}

export interface PartnerEconomicsInput {
  vertical: PartnerVertical; partnerId: string; grossMinor: bigint; monthlyGmvMinor?: bigint;
  paymentCostMinor?: bigint; aiCostMinor?: bigint; storageCostMinor?: bigint;
  supportCostMinor?: bigint; refundReserveMinor?: bigint; taxMinor?: bigint; branchId?: string | null;
  paymentId?: string | null;
  paymentSource?: PartnerPaymentSource;
  partnerAgreementId?: string | null;
  partnerAgreementVersion?: number | null;
  agreementCommissionBps?: number | null;
}
export type EconomicsStatus = 'HEALTHY' | 'LOSS' | 'LOW_MARGIN';
export interface PartnerEconomicsBreakdown {
  vertical: PartnerVertical; partnerId: string; grossMinor: bigint; commissionMinor: bigint;
  partnerRevenueMinor: bigint; paymentCostMinor: bigint; aiCostMinor: bigint; storageCostMinor: bigint;
  supportCostMinor: bigint; refundReserveMinor: bigint; taxMinor: bigint; contributionMarginMinor: bigint;
  contributionMarginBps: number; status: EconomicsStatus; rule: PartnerEconomicsRule;
}

const CANONICAL_RULES: Record<PartnerVertical, PartnerEconomicsRule> = {
  DIAGNOSTIC_3D: { vertical: 'DIAGNOSTIC_3D', version: 1, effectiveFrom: '2026-09-11T00:00:00.000Z', percentBps: 700, minFeeMinor: 50_000n, maxFeeMinor: 300_000n, subscriptionMinor: branchSubscriptionUnitMinor('DIAGNOSTIC_3D') },
  MEDICAL_ANALYSIS: { vertical: 'MEDICAL_ANALYSIS', version: 1, effectiveFrom: '2026-09-11T00:00:00.000Z', percentBps: 600, minFeeMinor: 15_000n, maxFeeMinor: 250_000n, subscriptionMinor: branchSubscriptionUnitMinor('MEDICAL_ANALYSIS') },
  DENTAL_LAB: {
    vertical: 'DENTAL_LAB', version: 1, effectiveFrom: '2026-09-11T00:00:00.000Z', percentBps: 800,
    minFeeMinor: 50_000n, maxFeeMinor: 1_500_000n, subscriptionMinor: branchSubscriptionUnitMinor('DENTAL_LAB'),
    volumeTiers: [
      { upToMinor: 100_000_000n, percentBps: 1000 }, { upToMinor: 500_000_000n, percentBps: 800 },
      { upToMinor: 1_500_000_000n, percentBps: 700 }, { upToMinor: 3_000_000_000n, percentBps: 600 },
      { upToMinor: null, percentBps: 500 },
    ],
  },
};

const asJson = (rule: PartnerEconomicsRule, history: Prisma.InputJsonValue[] = []): Prisma.InputJsonValue => ({
  economicsVersion: rule.version, effectiveFrom: rule.effectiveFrom,
  minFeeMinor: rule.minFeeMinor.toString(), maxFeeMinor: rule.maxFeeMinor?.toString() ?? null,
  subscriptionMinor: rule.subscriptionMinor.toString(),
  volumeTiers: rule.volumeTiers?.map((tier) => ({ upToMinor: tier.upToMinor?.toString() ?? null, percentBps: tier.percentBps })) ?? null,
  history,
});

function fromStoredRule(row: { domain: string; percentBps: number; splitJson: unknown; scopeId?: string | null }): PartnerEconomicsRule | null {
  if (!(row.domain in PARTNER_VERTICALS)) return null;
  const vertical = row.domain as PartnerVertical;
  const raw = (row.splitJson || {}) as Record<string, unknown>;
  const toBigInt = (value: unknown, fallback: bigint) => { try { return value == null ? fallback : BigInt(String(value)); } catch { return fallback; } };
  const tiers = Array.isArray(raw.volumeTiers) ? raw.volumeTiers.map((tier) => {
    const t = tier as Record<string, unknown>;
    return { upToMinor: t.upToMinor == null ? null : toBigInt(t.upToMinor, 0n), percentBps: Number(t.percentBps) || 0 };
  }) : CANONICAL_RULES[vertical].volumeTiers;
  return {
    vertical, version: Number(raw.economicsVersion) || 1,
    effectiveFrom: typeof raw.effectiveFrom === 'string' ? raw.effectiveFrom : CANONICAL_RULES[vertical].effectiveFrom,
    percentBps: row.percentBps,
    scopeId: row.scopeId ?? null,
    minFeeMinor: toBigInt(raw.minFeeMinor, CANONICAL_RULES[vertical].minFeeMinor),
    maxFeeMinor: Object.prototype.hasOwnProperty.call(raw, 'maxFeeMinor')
      ? raw.maxFeeMinor === null ? null : toBigInt(raw.maxFeeMinor, CANONICAL_RULES[vertical].maxFeeMinor ?? 0n)
      : CANONICAL_RULES[vertical].maxFeeMinor,
    subscriptionMinor: toBigInt(raw.subscriptionMinor, CANONICAL_RULES[vertical].subscriptionMinor), volumeTiers: tiers,
  };
}

export async function getPartnerEconomicsRule(
  vertical: PartnerVertical,
  db: Prisma.TransactionClient | typeof prisma = prisma,
  scopeId?: string | null,
): Promise<PartnerEconomicsRule> {
  const canonical = CANONICAL_RULES[vertical];
  // Match the admin writer's lock order to avoid a first-override deadlock:
  // both reads and edits acquire ORG before BRANCH.
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partner-commission-rule:${vertical}:ORG`}))`;
  if (scopeId) {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partner-commission-rule:${vertical}:${scopeId}`}))`;
    const scoped = await db.commissionRule.findFirst({ where: { domain: vertical, scopeId } });
    if (scoped) return fromStoredRule(scoped) || { ...canonical, scopeId };
  }
  const existing = await db.commissionRule.findFirst({ where: { domain: vertical, scopeId: null } });
  if (existing) return fromStoredRule(existing) || canonical;
  const created = await db.commissionRule.create({ data: { domain: vertical, scopeId: null, percentBps: canonical.percentBps, splitJson: asJson(canonical) } });
  return fromStoredRule(created) || canonical;
}
function selectBps(rule: PartnerEconomicsRule, monthlyGmvMinor: bigint): number {
  if (!rule.volumeTiers?.length) return rule.percentBps;
  for (const tier of rule.volumeTiers) if (tier.upToMinor == null || monthlyGmvMinor <= tier.upToMinor) return tier.percentBps;
  return rule.percentBps;
}
export function calculatePartnerEconomics(input: PartnerEconomicsInput, rule: PartnerEconomicsRule): PartnerEconomicsBreakdown {
  if (input.grossMinor < 0n) throw new Error('grossMinor must be non-negative');
  const monthlyGmvMinor = input.monthlyGmvMinor ?? input.grossMinor;
  const hasAgreementCommission = input.agreementCommissionBps !== undefined && input.agreementCommissionBps !== null;
  const bps = hasAgreementCommission ? Number(input.agreementCommissionBps) : selectBps(rule, monthlyGmvMinor);
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new Error('commission BPS must be an integer between 0 and 10000');
  }
  const percentageFee = (input.grossMinor * BigInt(bps)) / 10_000n;
  // A signed bilateral BPS value is exact for this referral. Global floors,
  // caps and volume tiers apply only when no agreement snapshot was recorded.
  const calculatedCommissionMinor = hasAgreementCommission
    ? percentageFee
    : rule.maxFeeMinor == null
      ? (percentageFee < rule.minFeeMinor ? rule.minFeeMinor : percentageFee)
      : percentageFee < rule.minFeeMinor ? rule.minFeeMinor : percentageFee > rule.maxFeeMinor ? rule.maxFeeMinor : percentageFee;
  const commissionMinor = calculatedCommissionMinor > input.grossMinor ? input.grossMinor : calculatedCommissionMinor;
  const partnerRevenueMinor = input.grossMinor - commissionMinor;
  const paymentCostMinor = input.paymentCostMinor ?? 0n, aiCostMinor = input.aiCostMinor ?? 0n, storageCostMinor = input.storageCostMinor ?? 0n;
  const supportCostMinor = input.supportCostMinor ?? 0n, refundReserveMinor = input.refundReserveMinor ?? 0n, taxMinor = input.taxMinor ?? 0n;
  const contributionMarginMinor = commissionMinor - paymentCostMinor - aiCostMinor - storageCostMinor - supportCostMinor - refundReserveMinor - taxMinor;
  const contributionMarginBps = input.grossMinor === 0n ? 0 : Number((contributionMarginMinor * 10_000n) / input.grossMinor);
  const status: EconomicsStatus = contributionMarginMinor < 0n ? 'LOSS' : contributionMarginMinor === 0n ? 'LOW_MARGIN' : 'HEALTHY';
  return { vertical: input.vertical, partnerId: input.partnerId, grossMinor: input.grossMinor, commissionMinor, partnerRevenueMinor, paymentCostMinor, aiCostMinor, storageCostMinor, supportCostMinor, refundReserveMinor, taxMinor, contributionMarginMinor, contributionMarginBps, status, rule: { ...rule, percentBps: bps } };
}

export class PartnerEconomicsOperationError extends Error {
  constructor(
    public readonly code: 'INVALID_OPERATION' | 'IDEMPOTENCY_CONFLICT',
    message: string,
  ) {
    super(message);
    this.name = 'PartnerEconomicsOperationError';
  }
}

export async function recordPartnerEconomics(
  input: PartnerEconomicsInput & { operationId: string },
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  if (!input.operationId.trim() || input.operationId.length > 160 || input.grossMinor <= 0n) {
    throw new PartnerEconomicsOperationError('INVALID_OPERATION', 'Операция партнёра должна иметь идентификатор и положительную сумму');
  }
  const paymentSource = input.paymentSource ?? PARTNER_PAYMENT_SOURCES.ORDER;
  const expectedPaymentSource = resolvePartnerPaymentSourceIdentity(input.vertical, paymentSource);
  const hasAgreementSnapshot = input.partnerAgreementId != null || input.partnerAgreementVersion != null || input.agreementCommissionBps != null;
  if (!expectedPaymentSource) {
    throw new PartnerEconomicsOperationError('INVALID_OPERATION', 'Источник оплаты не поддерживается для этой финансовой вертикали');
  }
  if (hasAgreementSnapshot && (
    !input.partnerAgreementId
    || typeof input.partnerAgreementVersion !== 'number' || !Number.isInteger(input.partnerAgreementVersion) || input.partnerAgreementVersion <= 0
    || typeof input.agreementCommissionBps !== 'number' || !Number.isInteger(input.agreementCommissionBps) || input.agreementCommissionBps < 0 || input.agreementCommissionBps > 10_000
  )) {
    throw new PartnerEconomicsOperationError('INVALID_OPERATION', 'Снимок партнёрского соглашения неполон или содержит недопустимую комиссию');
  }

  const record = async (tx: Prisma.TransactionClient) => {
    // This transaction-scoped lock makes the existence check and write one
    // serialized operation. A retry waits for the first writer, then reads its
    // committed result instead of racing into a unique-key error and leaving
    // the PostgreSQL transaction in an aborted state.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partner-economics:${input.vertical}:${input.operationId}`}))`;
    const existing = await tx.transaction.findFirst({
      where: { type: 'partner_economics', refType: input.vertical, refId: input.operationId },
    });
    if (existing) {
      const meta = existing.meta && typeof existing.meta === 'object' && !Array.isArray(existing.meta)
        ? existing.meta as Record<string, unknown>
        : {};
      const sameOperation = existing.amount === input.grossMinor
        && meta.partnerId === input.partnerId
        && meta.vertical === input.vertical
        && (meta.branchId ?? null) === (input.branchId ?? null)
        && (meta.paymentId ?? null) === (input.paymentId ?? null)
        && (meta.paymentSource ?? PARTNER_PAYMENT_SOURCES.ORDER) === paymentSource
        && (meta.partnerAgreementId ?? null) === (input.partnerAgreementId ?? null)
        && (meta.partnerAgreementVersion ?? null) === (input.partnerAgreementVersion ?? null)
        && (meta.agreementCommissionBps ?? null) === (input.agreementCommissionBps ?? null);
      if (!sameOperation) {
        throw new PartnerEconomicsOperationError(
          'IDEMPOTENCY_CONFLICT',
          'Идентификатор финансовой операции уже использован с другими параметрами',
        );
      }
      return existing;
    }

    if (!input.paymentId) {
      throw new PartnerEconomicsOperationError(
        'INVALID_OPERATION',
        'Начисление партнёру требует идентификатор подтверждённого исходного платежа',
      );
    }
    {
      const payment = await tx.payment.findUnique({
        where: { id: input.paymentId },
        select: {
          amount: true,
          status: true,
          sellerId: true,
          sellerType: true,
          domain: true,
          currency: true,
          refType: true,
          refId: true,
        },
      });
      if (!payment
        || payment.status !== 'paid'
        || payment.currency !== 'KZT'
        || payment.amount !== input.grossMinor
        || payment.sellerId !== input.partnerId
        || payment.domain !== expectedPaymentSource.domain
        || payment.sellerType !== expectedPaymentSource.sellerType
        || payment.refType !== expectedPaymentSource.refType
        || payment.refId !== input.operationId) {
        throw new PartnerEconomicsOperationError(
          'INVALID_OPERATION',
          'Начисление отклонено: связанный платёж не подтверждён или не совпадает по сумме, владельцу и типу операции',
        );
      }
    }

    await assertPartnerFinancePeriodOpen({ vertical: input.vertical, partnerId: input.partnerId, branchId: input.branchId }, tx);
    // The current settled case contributes to the month in which its rate is resolved.
    // Resolve the tier from prior settlements plus this case, not the prior total alone.
    const rule = await getPartnerEconomicsRule(input.vertical, tx, input.branchId);
    const ruleBranchId = rule.scopeId ? input.branchId : undefined;
    const monthlyGmvMinor = input.monthlyGmvMinor
      ?? (await monthlyPartnerGmv(input.vertical, input.partnerId, new Date(), tx, ruleBranchId)) + input.grossMinor;
    const breakdown = calculatePartnerEconomics({ ...input, monthlyGmvMinor }, rule);
    const id = createHash('sha256').update(`partner-economics:${input.vertical}:${input.operationId}`).digest('hex').slice(0, 32);
    const meta = {
      kind: 'partner_economics', operationId: input.operationId, vertical: input.vertical, partnerId: input.partnerId,
      economicsVersion: breakdown.rule.version,
      policyVersion: PARTNER_ECONOMICS_POLICY_VERSION,
      rule: { scopeId: breakdown.rule.scopeId ?? null, percentBps: breakdown.rule.percentBps, minFeeMinor: breakdown.rule.minFeeMinor.toString(), maxFeeMinor: breakdown.rule.maxFeeMinor?.toString() ?? null, subscriptionMinor: breakdown.rule.subscriptionMinor.toString(), effectiveFrom: breakdown.rule.effectiveFrom, volumeTiers: breakdown.rule.volumeTiers?.map((tier) => ({ upToMinor: tier.upToMinor?.toString() ?? null, percentBps: tier.percentBps })) ?? null },
      commissionMinor: breakdown.commissionMinor.toString(), partnerRevenueMinor: breakdown.partnerRevenueMinor.toString(), contributionMarginMinor: breakdown.contributionMarginMinor.toString(), contributionMarginBps: breakdown.contributionMarginBps, status: breakdown.status,
      costs: { payment: breakdown.paymentCostMinor.toString(), ai: breakdown.aiCostMinor.toString(), storage: breakdown.storageCostMinor.toString(), support: breakdown.supportCostMinor.toString(), refundReserve: breakdown.refundReserveMinor.toString(), tax: breakdown.taxMinor.toString() },
      branchId: input.branchId ?? null,
      paymentId: input.paymentId ?? null,
      paymentSource,
      partnerAgreementId: input.partnerAgreementId ?? null,
      partnerAgreementVersion: input.partnerAgreementVersion ?? null,
      agreementCommissionBps: input.agreementCommissionBps ?? null,
    } satisfies Prisma.InputJsonValue;

    // Global wallet lock ordering shared with refunds and payout execution.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'dentvision.partner-wallet:GATEWAY:system:KZT'}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dentvision.partner-wallet:PARTNER:${input.partnerId}:KZT`}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'dentvision.partner-wallet:PLATFORM:system:KZT'}))`;
    const gateway = await tx.wallet.findUnique({ where: { ownerType_ownerId_currency: { ownerType: 'GATEWAY', ownerId: 'system', currency: 'KZT' } } })
      ?? await tx.wallet.create({ data: { ownerType: 'GATEWAY', ownerId: 'system', currency: 'KZT' } });
    const partner = await tx.wallet.findUnique({ where: { ownerType_ownerId_currency: { ownerType: 'PARTNER', ownerId: input.partnerId, currency: 'KZT' } } })
      ?? await tx.wallet.create({ data: { ownerType: 'PARTNER', ownerId: input.partnerId, currency: 'KZT' } });
    const platform = await tx.wallet.findUnique({ where: { ownerType_ownerId_currency: { ownerType: 'PLATFORM', ownerId: 'system', currency: 'KZT' } } })
      ?? await tx.wallet.create({ data: { ownerType: 'PLATFORM', ownerId: 'system', currency: 'KZT' } });
    const transaction = await tx.transaction.create({
      data: {
        id, type: 'partner_economics', status: 'completed', amount: breakdown.grossMinor, currency: 'KZT',
        refType: input.vertical, refId: input.operationId, meta,
        ledgerEntries: {
          create: [
            { walletId: gateway.id, direction: 'debit', amount: breakdown.grossMinor },
            { walletId: partner.id, direction: 'credit', amount: breakdown.partnerRevenueMinor },
            { walletId: platform.id, direction: 'credit', amount: breakdown.commissionMinor },
          ],
        },
      },
      include: { ledgerEntries: true },
    });
    await tx.wallet.update({ where: { id: gateway.id }, data: { balance: { decrement: breakdown.grossMinor } } });
    await tx.wallet.update({ where: { id: partner.id }, data: { balance: { increment: breakdown.partnerRevenueMinor } } });
    await tx.wallet.update({ where: { id: platform.id }, data: { balance: { increment: breakdown.commissionMinor } } });
    return transaction;
  };

  // Advisory locks must live until the ledger and wallet balances commit.
  return db === prisma ? prisma.$transaction(record) : record(db as Prisma.TransactionClient);
}
export async function monthlyPartnerGmv(
  vertical: PartnerVertical,
  partnerId: string,
  at = new Date(),
  db: Prisma.TransactionClient | typeof prisma = prisma,
  branchId?: string | null,
): Promise<bigint> {
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const rows = await db.transaction.findMany({
    where: {
      type: { in: ['partner_economics', 'partner_refund'] },
      refType: vertical,
      createdAt: { gte: start },
      meta: {
        path: ['partnerId'],
        equals: partnerId,
      },
      ...(branchId ? { AND: [{ meta: { path: ['branchId'], equals: branchId } }] } : {}),
    },
    select: { type: true, amount: true, meta: true },
  });
  const net = rows.reduce((sum, row) => {
    const meta = (row.meta || {}) as Record<string, unknown>;
    if (meta.partnerId !== partnerId) return sum;
    return row.type === 'partner_refund' ? sum - row.amount : sum + row.amount;
  }, 0n);
  return net > 0n ? net : 0n;
}
export interface PartnerEconomicsReconciliationRow {
  transactionId: string;
  vertical: PartnerVertical;
  operationId: string;
  partnerId: string;
  grossMinor: bigint;
  commissionMinor: bigint;
  partnerRevenueMinor: bigint;
  ledgerDebitMinor: bigint;
  ledgerCreditMinor: bigint;
  balanced: boolean;
  amountsMatchSnapshot: boolean;
  ledgerRoutingIntact: boolean;
  transactionMetadataIntact: boolean;
  ruleSnapshotIntact: boolean;
}

export function commissionRuleScopeMatchesOperation(ruleScopeId: unknown, operationBranchId: unknown): boolean {
  // Global rules can be inherited by any branch; a branch override must match
  // the branch that produced the original transaction.
  if (ruleScopeId === null || ruleScopeId === undefined) return true;
  return typeof ruleScopeId === 'string'
    && typeof operationBranchId === 'string'
    && ruleScopeId === operationBranchId;
}

export async function reconcilePartnerEconomics(
  opts: { from?: Date; to?: Date; partnerId?: string; vertical?: PartnerVertical; branchId?: string } = {},
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<{ rows: PartnerEconomicsReconciliationRow[]; discrepancies: number }> {
  const where: Prisma.TransactionWhereInput = { type: 'partner_economics' };
  if (opts.from || opts.to) where.createdAt = { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lt: opts.to } : {}) };
  if (opts.vertical) where.refType = opts.vertical;
  const metaFilters: Prisma.TransactionWhereInput[] = [];
  if (opts.partnerId) metaFilters.push({ meta: { path: ['partnerId'], equals: opts.partnerId } });
  if (opts.branchId) metaFilters.push({ meta: { path: ['branchId'], equals: opts.branchId } });
  if (metaFilters.length) where.AND = metaFilters;
  const transactions = await db.transaction.findMany({
    where,
    include: { ledgerEntries: { include: { wallet: { select: { ownerType: true, ownerId: true } } } } },
    orderBy: { createdAt: 'asc' },
  });
  const scopedTransactions = transactions.filter((transaction) => {
    const meta = (transaction.meta || {}) as Record<string, unknown>;
    return (!opts.partnerId || meta.partnerId === opts.partnerId)
      && (!opts.branchId || meta.branchId === opts.branchId);
  });
  const rows = scopedTransactions.map((transaction): PartnerEconomicsReconciliationRow => {
    const meta = (transaction.meta || {}) as Record<string, unknown>;
    const grossMinor = BigInt(transaction.amount);
    const entries = transaction.ledgerEntries || [];
    const debits = entries.filter((entry) => entry.direction === 'debit');
    const credits = entries.filter((entry) => entry.direction === 'credit');
    const ledgerDebitMinor = debits.reduce((sum, entry) => sum + BigInt(entry.amount), 0n);
    const ledgerCreditMinor = credits.reduce((sum, entry) => sum + BigInt(entry.amount), 0n);
    const balanced = ledgerDebitMinor === ledgerCreditMinor && ledgerDebitMinor === grossMinor;

    const parseSnapshotMinor = (value: unknown): bigint | null => {
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') return null;
      const text = String(value).trim();
      if (!/^(0|[1-9]\d*)$/.test(text)) return null;
      try { return BigInt(text); } catch { return null; }
    };
    const storedVolumeTiersIntact = (value: unknown): boolean => {
      if (value == null) return true;
      if (!Array.isArray(value) || value.length > 20) return false;
      let previousThreshold = -1n;
      for (let index = 0; index < value.length; index += 1) {
        const item = value[index];
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const tier = item as Record<string, unknown>;
        if (!Number.isInteger(tier.percentBps) || Number(tier.percentBps) < 0 || Number(tier.percentBps) > 10_000) return false;
        if (tier.upToMinor === null) {
          if (index !== value.length - 1) return false;
          continue;
        }
        const threshold = parseSnapshotMinor(tier.upToMinor);
        if (threshold === null || threshold <= previousThreshold) return false;
        previousThreshold = threshold;
      }
      return true;
    };
    const commissionSnapshot = parseSnapshotMinor(meta.commissionMinor);
    const partnerRevenueSnapshot = parseSnapshotMinor(meta.partnerRevenueMinor);
    const commissionMinor = commissionSnapshot ?? 0n;
    const partnerRevenueMinor = partnerRevenueSnapshot ?? 0n;
    const partnerId = String(meta.partnerId || '');

    // Total equality alone cannot detect a wrong wallet receiving the money.
    // Verify the exact debit/credit ownership and each amount independently.
    const partnerCredits = credits.filter((entry) =>
      entry.wallet?.ownerType === 'PARTNER' && entry.wallet?.ownerId === partnerId);
    const platformCredits = credits.filter((entry) =>
      entry.wallet?.ownerType === 'PLATFORM' && entry.wallet?.ownerId === 'system');
    const ledgerRoutingIntact = Boolean(partnerId)
      && entries.length === 3
      && debits.length === 1
      && credits.length === 2
      && debits[0]?.wallet?.ownerType === 'GATEWAY'
      && debits[0]?.wallet?.ownerId === 'system'
      && BigInt(debits[0]?.amount ?? 0) === grossMinor
      && partnerCredits.length === 1
      && platformCredits.length === 1
      && BigInt(partnerCredits[0]?.amount ?? 0) === partnerRevenueMinor
      && BigInt(platformCredits[0]?.amount ?? 0) === commissionMinor;

    const amountsMatchSnapshot = commissionSnapshot !== null
      && partnerRevenueSnapshot !== null
      && commissionMinor >= 0n
      && partnerRevenueMinor >= 0n
      && partnerRevenueMinor + commissionMinor === grossMinor
      && ledgerCreditMinor === partnerRevenueMinor + commissionMinor;

    const transactionMetadataIntact = transaction.type === 'partner_economics'
      && transaction.status === 'completed'
      && transaction.currency === 'KZT'
      && transaction.refType === meta.vertical
      && Boolean(transaction.refId)
      && transaction.refId === meta.operationId
      && Boolean(partnerId);

    const storedRule = (meta.rule || {}) as Record<string, unknown>;
    const costs = (meta.costs || {}) as Record<string, unknown>;
    const minFeeMinor = parseSnapshotMinor(storedRule.minFeeMinor);
    const maxFeeMinor = storedRule.maxFeeMinor === null ? null : parseSnapshotMinor(storedRule.maxFeeMinor);
    const subscriptionMinor = parseSnapshotMinor(storedRule.subscriptionMinor);
    const costKeys = ['payment', 'ai', 'storage', 'support', 'refundReserve', 'tax'] as const;
    const costsIntact = costKeys.every((key) => parseSnapshotMinor(costs[key]) !== null);
    const ruleSnapshotIntact =
      Number.isInteger(Number(meta.economicsVersion))
      && Number(meta.economicsVersion) > 0
      && typeof meta.policyVersion === 'string'
      && meta.policyVersion.trim().length > 0
      && Number.isInteger(Number(storedRule.percentBps))
      && Number(storedRule.percentBps) >= 0
      && Number(storedRule.percentBps) <= 10_000
      && typeof storedRule.effectiveFrom === 'string'
      && Number.isFinite(Date.parse(storedRule.effectiveFrom))
      && commissionRuleScopeMatchesOperation(storedRule.scopeId, meta.branchId)
      && minFeeMinor !== null
      && (storedRule.maxFeeMinor === null || maxFeeMinor !== null)
      && (maxFeeMinor === null || minFeeMinor <= maxFeeMinor)
      && subscriptionMinor !== null
      && storedVolumeTiersIntact(storedRule.volumeTiers)
      && costsIntact;

    return {
      transactionId: transaction.id,
      vertical: transaction.refType as PartnerVertical,
      operationId: transaction.refId || '',
      partnerId,
      grossMinor,
      commissionMinor,
      partnerRevenueMinor,
      ledgerDebitMinor,
      ledgerCreditMinor,
      balanced,
      amountsMatchSnapshot,
      ledgerRoutingIntact,
      transactionMetadataIntact,
      ruleSnapshotIntact,
    };
  });
  return {
    rows,
    discrepancies: rows.filter((row) =>
      !row.balanced
      || !row.amountsMatchSnapshot
      || !row.ledgerRoutingIntact
      || !row.transactionMetadataIntact
      || !row.ruleSnapshotIntact,
    ).length,
  };
}

export function canonicalPartnerEconomicsRules(): PartnerEconomicsRule[] {
  return Object.values(CANONICAL_RULES).map((rule) => ({ ...rule, volumeTiers: rule.volumeTiers?.map((tier) => ({ ...tier })) }));
}

export interface PartnerEconomicsDashboard {
  period: { from: Date | null; to: Date | null };
  byVertical: Array<{
    vertical: PartnerVertical;
    operations: number;
    grossMinor: bigint;
    commissionMinor: bigint;
    partnerPayoutMinor: bigint;
    costMinor: bigint;
    contributionMarginMinor: bigint;
    contributionMarginBps: number;
    discrepancyCount: number;
    lowMarginCount: number;
    lossCount: number;
  }>;
  alerts: Array<{ type: 'DISCREPANCY' | 'LOW_MARGIN' | 'LOSS'; vertical: PartnerVertical; transactionId: string; operationId: string }>;
}

export function buildPartnerEconomicsDashboard(
  rows: PartnerEconomicsTransparencyRow[],
  period: { from: Date | null; to: Date | null },
): PartnerEconomicsDashboard {
  const byVertical = (Object.values(PARTNER_VERTICALS) as PartnerVertical[]).map((vertical) => {
    const scoped = rows.filter((row) => row.vertical === vertical);
    const grossMinor = scoped.reduce((s, r) => s + r.grossMinor, 0n);
    const commissionMinor = scoped.reduce((s, r) => s + r.commissionMinor, 0n);
    const partnerPayoutMinor = scoped.reduce((s, r) => s + r.partnerPayoutMinor, 0n);
    const costMinor = scoped.reduce((s, r) => s + r.costMinor, 0n);
    const contributionMarginMinor = scoped.reduce((s, r) => s + r.contributionMarginMinor, 0n);
    return {
      vertical, operations: scoped.length, grossMinor, commissionMinor, partnerPayoutMinor, costMinor,
      contributionMarginMinor,
      contributionMarginBps: grossMinor === 0n ? 0 : Number((contributionMarginMinor * 10_000n) / grossMinor),
      discrepancyCount: scoped.filter((r) => r.grossMinor !== r.commissionMinor + r.partnerPayoutMinor || r.contributionMarginMinor !== r.commissionMinor - r.costMinor).length,
      lowMarginCount: scoped.filter((r) => r.status === 'LOW_MARGIN').length,
      lossCount: scoped.filter((r) => r.status === 'LOSS').length,
    };
  });
  const alerts = rows.flatMap((row) => {
    const out: PartnerEconomicsDashboard['alerts'] = [];
    if (row.grossMinor !== row.commissionMinor + row.partnerPayoutMinor || row.contributionMarginMinor !== row.commissionMinor - row.costMinor) out.push({ type: 'DISCREPANCY', vertical: row.vertical, transactionId: row.transactionId, operationId: row.operationId });
    if (row.status === 'LOW_MARGIN') out.push({ type: 'LOW_MARGIN', vertical: row.vertical, transactionId: row.transactionId, operationId: row.operationId });
    if (row.status === 'LOSS') out.push({ type: 'LOSS', vertical: row.vertical, transactionId: row.transactionId, operationId: row.operationId });
    return out;
  });
  return { period, byVertical, alerts };
}


export interface PartnerEconomicsTransparencyRow {
  transactionId: string;
  vertical: PartnerVertical;
  partnerId: string;
  branchId: string | null;
  operationId: string;
  grossMinor: bigint;
  commissionMinor: bigint;
  partnerPayoutMinor: bigint;
  costMinor: bigint;
  contributionMarginMinor: bigint;
  contributionMarginBps: number;
  status: EconomicsStatus;
  economicsVersion: number;
  payoutId: string | null;
  payoutStatus: string | null;
  payoutAmountMinor: bigint | null;
}

export async function getPartnerEconomicsTransparency(
  opts: { from?: Date; to?: Date; vertical?: PartnerVertical; partnerId?: string; branchId?: string } = {},
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<{
  period: { from: Date | null; to: Date | null };
  totals: Omit<PartnerEconomicsTransparencyRow, 'transactionId' | 'vertical' | 'partnerId' | 'branchId' | 'operationId' | 'status' | 'economicsVersion'> & { operations: number; costMinor: bigint };
  rows: PartnerEconomicsTransparencyRow[];
  discrepancies: number;
}> {
  const where: Prisma.TransactionWhereInput = { type: 'partner_economics' };
  if (opts.from || opts.to) {
    where.createdAt = {
      ...(opts.from ? { gte: opts.from } : {}),
      ...(opts.to ? { lt: opts.to } : {}),
    };
  }
  if (opts.vertical) where.refType = opts.vertical;
  const metaFilters: Prisma.TransactionWhereInput[] = [];
  if (opts.partnerId) metaFilters.push({ meta: { path: ['partnerId'], equals: opts.partnerId } });
  if (opts.branchId) metaFilters.push({ meta: { path: ['branchId'], equals: opts.branchId } });
  if (metaFilters.length) where.AND = metaFilters;
  const transactions = await db.transaction.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    select: { id: true, amount: true, refType: true, refId: true, meta: true, ledgerEntries: { select: { direction: true, amount: true } } },
  });

  // Keep a second, application-level branch boundary so alternate DB adapters,
  // test doubles, or future query refactors cannot accidentally return another
  // branch's financial rows after the database predicate is assembled.
  const scopedTransactions = transactions.filter((transaction) => {
    const meta = (transaction.meta || {}) as Record<string, unknown>;
    return (!opts.partnerId || meta.partnerId === opts.partnerId)
      && (!opts.branchId || meta.branchId === opts.branchId);
  });

  const partnerIds = [...new Set(scopedTransactions.map((transaction) => {
    const meta = (transaction.meta || {}) as Record<string, unknown>;
    return typeof meta.partnerId === 'string' ? meta.partnerId : '';
  }).filter(Boolean))];
  // Payout wallets belong to the partner organization, not to individual
  // branches. Suppress this organization-level amount in a branch-filtered
  // report rather than presenting it as if it were a branch payout.
  const payoutRows = !opts.branchId && partnerIds.length
    ? await db.payout.findMany({
        where: { wallet: { ownerType: 'PARTNER', ownerId: { in: partnerIds } } },
        select: { id: true, amount: true, status: true, wallet: { select: { ownerId: true } }, createdAt: true },
        orderBy: { createdAt: 'desc' },
      })
    : [];
  const latestPayoutByPartner = new Map<string, { id: string; amount: bigint; status: string }>();
  for (const payout of payoutRows) {
    if (!latestPayoutByPartner.has(payout.wallet.ownerId)) {
      latestPayoutByPartner.set(payout.wallet.ownerId, {
        id: payout.id,
        amount: payout.amount,
        status: payout.status,
      });
    }
  }

  const rows = scopedTransactions.map((transaction): PartnerEconomicsTransparencyRow => {
    const meta = (transaction.meta || {}) as Record<string, unknown>;
    const cost = (meta.costs || {}) as Record<string, unknown>;
    const costMinor = ['payment', 'ai', 'storage', 'support', 'refundReserve', 'tax'].reduce((sum, key) => {
      try { return sum + BigInt(String(cost[key] ?? '0')); } catch { return sum; }
    }, 0n);
    const grossMinor = BigInt(transaction.amount);
    const commissionMinor = BigInt(String(meta.commissionMinor ?? '0'));
    const partnerPayoutMinor = BigInt(String(meta.partnerRevenueMinor ?? '0'));
    const contributionMarginMinor = BigInt(String(meta.contributionMarginMinor ?? (commissionMinor - costMinor)));
    const contributionMarginBps = grossMinor === 0n ? 0 : Number((contributionMarginMinor * 10_000n) / grossMinor);
    const branchId = typeof meta.branchId === 'string' ? meta.branchId : null;
    const status = meta.status === 'LOSS' || meta.status === 'LOW_MARGIN' ? meta.status : 'HEALTHY';
    const economicsVersion = Number(meta.economicsVersion) || 1;
    const payout = latestPayoutByPartner.get(String(meta.partnerId || ''));
    return {
      transactionId: transaction.id,
      vertical: transaction.refType as PartnerVertical,
      partnerId: String(meta.partnerId || ''),
      branchId,
      operationId: transaction.refId || String(meta.operationId || ''),
      grossMinor,
      commissionMinor,
      partnerPayoutMinor,
      costMinor,
      contributionMarginMinor,
      contributionMarginBps,
      status,
      economicsVersion,
      payoutId: payout?.id ?? null,
      payoutStatus: payout?.status ?? null,
      payoutAmountMinor: payout?.amount ?? null,
    };
  }).filter((row) => !opts.branchId || row.branchId === opts.branchId);

  const totals = rows.reduce((acc, row) => ({
    operations: acc.operations + 1,
    grossMinor: acc.grossMinor + row.grossMinor,
    commissionMinor: acc.commissionMinor + row.commissionMinor,
    partnerPayoutMinor: acc.partnerPayoutMinor + row.partnerPayoutMinor,
    costMinor: acc.costMinor + row.costMinor,
    contributionMarginMinor: acc.contributionMarginMinor + row.contributionMarginMinor,
    contributionMarginBps: 0,
    payoutId: null,
    payoutStatus: null,
    payoutAmountMinor: null,
  }), { operations: 0, grossMinor: 0n, commissionMinor: 0n, partnerPayoutMinor: 0n, costMinor: 0n, contributionMarginMinor: 0n, contributionMarginBps: 0, payoutId: null, payoutStatus: null, payoutAmountMinor: null });
  totals.contributionMarginBps = totals.grossMinor === 0n ? 0 : Number((totals.contributionMarginMinor * 10_000n) / totals.grossMinor);

  const discrepancies = rows.filter((row) => row.grossMinor !== row.commissionMinor + row.partnerPayoutMinor || row.contributionMarginMinor !== row.commissionMinor - row.costMinor).length;
  return {
    period: { from: opts.from ?? null, to: opts.to ?? null },
    totals,
    rows,
    discrepancies,
  };
}
