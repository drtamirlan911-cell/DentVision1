import { describe, expect, it } from 'vitest';
import {
  resolveActivePartnerSettlementScope,
  resolveSettlementPaymentPublicError,
  settlementBelongsToActiveScope,
} from './settlementAccess.js';

describe('active partner settlement scope', () => {
  it('maps diagnostic-center context to its settlement owner', () => {
    expect(resolveActivePartnerSettlementScope({
      organizationType: 'DIAGNOSTIC_CENTER',
      organizationId: 'iam-org-1',
      organizationOriginalId: 'center-1',
    })).toEqual({ ownerType: 'CENTER', ownerId: 'center-1' });
  });

  it('maps laboratory context to its settlement owner', () => {
    expect(resolveActivePartnerSettlementScope({
      organizationType: 'LABORATORY',
      organizationId: 'lab-1',
    })).toEqual({ ownerType: 'LAB', ownerId: 'lab-1' });
  });

  it('rejects clinic, supplier, missing and unsupported contexts', () => {
    expect(resolveActivePartnerSettlementScope({ organizationType: 'CLINIC', organizationId: 'clinic-1' })).toBeNull();
    expect(resolveActivePartnerSettlementScope({ organizationType: 'SUPPLIER', organizationId: 'supplier-1' })).toBeNull();
    expect(resolveActivePartnerSettlementScope({ organizationType: 'LABORATORY' })).toBeNull();
    expect(resolveActivePartnerSettlementScope(null)).toBeNull();
  });

  it('maps known settlement domain failures to safe public messages', () => {
    expect(resolveSettlementPaymentPublicError({ code: 'SETTLEMENT_NOT_FOUND' })).toEqual({
      status: 404,
      message: 'Расчёт не найден.',
    });
    expect(resolveSettlementPaymentPublicError({ code: 'SETTLEMENT_VOID' })).toEqual({
      status: 409,
      message: 'Аннулированный расчёт нельзя оплатить.',
    });
    expect(resolveSettlementPaymentPublicError({ code: 'SETTLEMENT_ZERO_AMOUNT' })).toEqual({
      status: 400,
      message: 'Нулевая сумма расчёта.',
    });
    expect(resolveSettlementPaymentPublicError({ code: 'SETTLEMENT_PAYMENT_PENDING' })).toEqual({
      status: 409,
      message: 'Платёж по расчёту уже создаётся.',
    });
  });

  it('never returns raw gateway, database or unknown exception messages', () => {
    const failure = resolveSettlementPaymentPublicError({
      code: 'PROVIDER_FAILURE',
      message: 'private gateway endpoint https://internal.example/token=secret',
    } as { code: string });
    expect(failure).toEqual({
      status: 500,
      message: 'Не удалось создать ссылку оплаты расчёта.',
    });
    expect(failure.message).not.toContain('internal.example');
    expect(failure.message).not.toContain('secret');
  });

  it('matches only the exact active partner settlement owner', () => {
    const scope = { ownerType: 'CENTER' as const, ownerId: 'center-1' };
    expect(settlementBelongsToActiveScope(scope, { ownerType: 'CENTER', ownerId: 'center-1' })).toBe(true);
    expect(settlementBelongsToActiveScope(scope, { ownerType: 'CENTER', ownerId: 'center-2' })).toBe(false);
    expect(settlementBelongsToActiveScope(scope, { ownerType: 'LAB', ownerId: 'center-1' })).toBe(false);
    expect(settlementBelongsToActiveScope(null, { ownerType: 'CENTER', ownerId: 'center-1' })).toBe(false);
  });
});
