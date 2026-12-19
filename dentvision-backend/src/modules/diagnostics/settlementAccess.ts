export type SettlementOwnerType = 'CENTER' | 'LAB';

export interface ActivePartnerSettlementScope {
  ownerType: SettlementOwnerType;
  ownerId: string;
}

export interface ActivePartnerSettlementUser {
  organizationType?: string | null;
  organizationId?: string | null;
  organizationOriginalId?: string | null;
}

/**
 * Resolve settlement ownership only from the authenticated active IAM context.
 * Do not accept ownerType/ownerId from a partner request body or query string.
 */
export function resolveActivePartnerSettlementScope(
  user: ActivePartnerSettlementUser | null | undefined,
): ActivePartnerSettlementScope | null {
  if (!user) return null;

  const organizationType = String(user.organizationType || '').trim().toUpperCase();
  const ownerId = String(user.organizationOriginalId || user.organizationId || '').trim();
  if (!ownerId) return null;

  if (organizationType === 'DIAGNOSTIC_CENTER') return { ownerType: 'CENTER', ownerId };
  if (organizationType === 'LABORATORY') return { ownerType: 'LAB', ownerId };
  return null;
}

export function settlementBelongsToActiveScope(
  scope: ActivePartnerSettlementScope | null | undefined,
  settlement: { ownerType: string; ownerId: string } | null | undefined,
): boolean {
  return Boolean(
    scope
    && settlement
    && settlement.ownerType === scope.ownerType
    && settlement.ownerId === scope.ownerId,
  );
}


export interface SettlementPaymentPublicError {
  status: number;
  message: string;
}

/** Map known domain failures to safe client responses; never echo provider/DB errors. */
export function resolveSettlementPaymentPublicError(
  error: { code?: unknown } | null | undefined,
): SettlementPaymentPublicError {
  switch (String(error?.code || '')) {
    case 'SETTLEMENT_NOT_FOUND':
      return { status: 404, message: 'Расчёт не найден.' };
    case 'SETTLEMENT_VOID':
      return { status: 409, message: 'Аннулированный расчёт нельзя оплатить.' };
    case 'SETTLEMENT_ZERO_AMOUNT':
      return { status: 400, message: 'Нулевая сумма расчёта.' };
    case 'SETTLEMENT_PAYMENT_PENDING':
      return { status: 409, message: 'Платёж по расчёту уже создаётся.' };
    default:
      return { status: 500, message: 'Не удалось создать ссылку оплаты расчёта.' };
  }
}
