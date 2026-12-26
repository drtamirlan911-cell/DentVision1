import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * The two properties that matter, both of which were false before this service
 * existed:
 *
 * **1. The same funds cannot be requested twice.** Both workspaces compared the
 * raw `wallet.balance` and wrote the row. A lecturer holding 100 000 could
 * request 100 000 as many times as they liked — each request passed on its own.
 * A payout is now checked against balance *minus* everything already requested
 * and unresolved.
 *
 * **2. Money moves as balanced double-entry, and only on payment.** The finance
 * module's one asserted invariant is that all wallet balances sum to zero
 * (`ledgerNetBalance`). A payout that decremented a wallet without a matching
 * credit would break it silently, and nothing else in the system checks.
 */

const { tx, prismaMock } = vi.hoisted(() => {
  const delegate = () => ({
    wallet: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    payout: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    payment: { findMany: vi.fn() },
    transaction: { create: vi.fn() },
    lecturer: { findUnique: vi.fn() },
    supplierMember: { findMany: vi.fn() },
    person: { findMany: vi.fn() },
    personPermissionOverride: { findMany: vi.fn() },
    laboratoryMember: { findMany: vi.fn() },
    diagnosticCenterMember: { findMany: vi.fn() },
    organization: { findFirst: vi.fn() },
    personRole: { findMany: vi.fn() },
    notification: { create: vi.fn() },
    ledgerEntry: { findMany: vi.fn() },
    $executeRaw: vi.fn(),
  });
  const tx = delegate();
  const prismaMock = {
    ...delegate(),
    $transaction: vi.fn(async (fn: (client: unknown) => unknown) => fn(tx)),
  };
  return { tx, prismaMock };
});

vi.mock('../../lib/prisma.js', () => ({ default: prismaMock }));

const {
  PAYOUT_TRANSITIONS,
  PayoutError,
  availableBalanceMinor,
  requestPayout,
  transitionPayout,
} = await import('./payout.service.js');

/** A wallet holding `balance`, with `pending` already claimed against it. */
function walletHolding(
  balance: bigint,
  pending: bigint[] = [],
  ownerType: string = 'LECTURER',
  partnerEconomicsCredits: Array<{ amount: bigint; paymentId?: string | null; vertical?: string; operationId?: string }> = [],
) {
  tx.wallet.findUnique.mockResolvedValue({
    id: 'w1',
    balance,
    currency: 'KZT',
    ownerType,
    ownerId: ownerType === 'PARTNER' ? 'lab-1' : 'lect-1',
  });
  tx.payout.findMany.mockResolvedValue(pending.map((amount) => ({ amount })));
  tx.ledgerEntry.findMany.mockResolvedValue(partnerEconomicsCredits.map(({ amount, paymentId, vertical, operationId }) => ({
    amount,
    transaction: {
      meta: paymentId ? { paymentId } : {},
      refType: vertical,
      refId: operationId,
    },
  })));
}

beforeEach(() => {
  vi.clearAllMocks();
  tx.payout.create.mockImplementation(async ({ data }: never) => ({ id: 'p1', ...(data as object) }));
  tx.payout.update.mockImplementation(async ({ data }: never) => ({ id: 'p1', ...(data as object) }));
  tx.wallet.create.mockResolvedValue({ id: 'w1', balance: 0n, currency: 'KZT' });
  tx.ledgerEntry.findMany.mockResolvedValue([]);
  tx.person.findMany.mockResolvedValue([]);
  tx.personPermissionOverride.findMany.mockResolvedValue([]);
  tx.laboratoryMember.findMany.mockResolvedValue([]);
  tx.diagnosticCenterMember.findMany.mockResolvedValue([]);
  tx.payment.findMany.mockResolvedValue([]);
  tx.organization.findFirst.mockResolvedValue({ id: 'org-1' });
  tx.personRole.findMany.mockResolvedValue([]);
  tx.transaction.create.mockResolvedValue({ id: 't1' });
  tx.wallet.update.mockResolvedValue({});
  tx.wallet.updateMany.mockResolvedValue({ count: 1 });
});

describe('available balance is the balance minus what is already claimed', () => {
  it('is the whole balance when nothing is pending', async () => {
    walletHolding(100_000n);
    expect(await availableBalanceMinor('w1', tx as never)).toBe(100_000n);
  });

  it('subtracts requests that are still open', async () => {
    walletHolding(100_000n, [30_000n, 20_000n]);
    expect(await availableBalanceMinor('w1', tx as never)).toBe(50_000n);
  });

  it('can go to zero once everything is spoken for', async () => {
    walletHolding(100_000n, [100_000n]);
    expect(await availableBalanceMinor('w1', tx as never)).toBe(0n);
  });

  it('reports zero for a wallet that does not exist rather than throwing', async () => {
    tx.wallet.findUnique.mockResolvedValue(null);
    tx.payout.findMany.mockResolvedValue([]);
    expect(await availableBalanceMinor('missing', tx as never)).toBe(0n);
  });

  it('does not treat diagnostic and medical-lab partner economics mirrors as withdrawable cash', async () => {
    walletHolding(100_000n, [], 'PARTNER', [{ amount: 100_000n }]);
    expect(await availableBalanceMinor('w1', tx as never)).toBe(0n);
    expect(tx.ledgerEntry.findMany).toHaveBeenCalledWith({
      where: { walletId: 'w1', direction: 'credit', transaction: { type: 'partner_economics' } },
      select: { amount: true, transaction: { select: { meta: true, refType: true, refId: true } } },
    });
  });

  it('subtracts mirrored partner revenue and pending payout holds from a partner wallet', async () => {
    walletHolding(150_000n, [20_000n], 'PARTNER', [{ amount: 100_000n }, { amount: 50_000n, paymentId: 'platform-payment-1' }]);
    expect(await availableBalanceMinor('w1', tx as never)).toBe(30_000n);
  });

  it('keeps proceeds paid through the DentVision gateway available for partner payout', async () => {
    walletHolding(100_000n, [], 'PARTNER', [{ amount: 100_000n, paymentId: 'platform-payment-1' }]);
    expect(await availableBalanceMinor('w1', tx as never)).toBe(100_000n);
  });

  it('keeps legacy medical-lab proceeds withdrawable when a paid platform Payment proves collection', async () => {
    walletHolding(100_000n, [], 'PARTNER', [{
      amount: 100_000n,
      vertical: 'MEDICAL_ANALYSIS',
      operationId: 'medical-order-legacy',
    }]);
    tx.payment.findMany.mockResolvedValue([{ refType: 'medical_lab_order', refId: 'medical-order-legacy' }]);

    expect(await availableBalanceMinor('w1', tx as never)).toBe(100_000n);
    expect(tx.payment.findMany).toHaveBeenCalledWith({
      where: {
        status: 'paid',
        OR: [{ refType: 'medical_lab_order', refId: 'medical-order-legacy' }],
      },
      select: { refType: true, refId: true },
    });
  });

  it('keeps legacy direct medical-lab referral collections unavailable without a paid platform Payment', async () => {
    walletHolding(100_000n, [], 'PARTNER', [{
      amount: 100_000n,
      vertical: 'MEDICAL_ANALYSIS',
      operationId: 'direct-referral-1',
    }]);
    tx.payment.findMany.mockResolvedValue([]);

    expect(await availableBalanceMinor('w1', tx as never)).toBe(0n);
  });

  it('does not apply partner-economics exclusions to lecturer wallets', async () => {
    walletHolding(100_000n, [], 'LECTURER', [{ amount: 75_000n }]);
    expect(await availableBalanceMinor('w1', tx as never)).toBe(100_000n);
    expect(tx.ledgerEntry.findMany).not.toHaveBeenCalled();
  });
});

describe('the same money cannot be requested twice', () => {
  it('accepts a request within the available balance', async () => {
    walletHolding(100_000n);
    await expect(
      requestPayout({ ownerType: 'LECTURER', ownerId: 'lect-1', amountMinor: 100_000n }),
    ).resolves.toMatchObject({ status: 'requested', amount: 100_000n });
  });

  it('uses a caller-owned transaction so the caller can commit payout and audit together', async () => {
    walletHolding(100_000n);
    await expect(
      requestPayout({ ownerType: 'LECTURER', ownerId: 'lect-1', amountMinor: 50_000n }, tx as never),
    ).resolves.toMatchObject({ status: 'requested', amount: 50_000n });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(tx.payout.create).toHaveBeenCalledTimes(1);
  });

  it('rejects payout requests funded only by partner-collected diagnostic revenue', async () => {
    walletHolding(100_000n, [], 'PARTNER', [{ amount: 100_000n }]);
    await expect(
      requestPayout({ ownerType: 'PARTNER', ownerId: 'lab-1', amountMinor: 1n }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(tx.payout.create).not.toHaveBeenCalled();
  });

  it('allows partner payout requests against proceeds confirmed by a platform payment', async () => {
    walletHolding(100_000n, [], 'PARTNER', [{ amount: 100_000n, paymentId: 'platform-payment-1' }]);
    await expect(
      requestPayout({ ownerType: 'PARTNER', ownerId: 'lab-1', amountMinor: 100_000n }),
    ).resolves.toMatchObject({ status: 'requested', amount: 100_000n });
  });

  it('refuses a second request for money already asked for', async () => {
    // This is the exact case that used to succeed: the balance still reads
    // 100 000 because nothing debits it until the payout is paid.
    walletHolding(100_000n, [100_000n]);
    await expect(
      requestPayout({ ownerType: 'LECTURER', ownerId: 'lect-1', amountMinor: 100_000n }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(tx.payout.create).not.toHaveBeenCalled();
  });

  it('refuses the part that exceeds what is left', async () => {
    walletHolding(100_000n, [70_000n]);
    await expect(
      requestPayout({ ownerType: 'LECTURER', ownerId: 'lect-1', amountMinor: 40_000n }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
  });

  it.each([[0n], [-1n]])('refuses a non-positive amount (%s)', async (amount) => {
    await expect(
      requestPayout({ ownerType: 'LECTURER', ownerId: 'lect-1', amountMinor: amount }),
    ).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });
  });
});

describe('concurrent payout protection', () => {
  it('locks the owner wallet before initialization and reserves funds before reading availability', async () => {
    walletHolding(100_000n);
    await requestPayout({ ownerType: 'LECTURER', ownerId: 'lect-1', amountMinor: 50_000n });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(String(tx.$executeRaw.mock.calls[0][1])).toContain('dentvision.partner-wallet:LECTURER:lect-1:KZT');
    expect(String(tx.$executeRaw.mock.calls[1][1])).toContain('wallet-funds:');
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.wallet.findUnique.mock.invocationCallOrder[0]);
  });

  it('uses the shared GATEWAY → owner → PLATFORM → funds lock order for payout execution', async () => {
    payoutAtForConcurrency('approved');
    await transitionPayout('p1', 'paid');
    expect(tx.$executeRaw).toHaveBeenCalledTimes(5);
    expect(String(tx.$executeRaw.mock.calls[0][1])).toContain('payout-transition:');
    expect(String(tx.$executeRaw.mock.calls[1][1])).toContain('dentvision.partner-wallet:GATEWAY:system:KZT');
    expect(String(tx.$executeRaw.mock.calls[2][1])).toContain('dentvision.partner-wallet:LECTURER:lect-1:KZT');
    expect(String(tx.$executeRaw.mock.calls[3][1])).toContain('dentvision.partner-wallet:PLATFORM:system:KZT');
    expect(String(tx.$executeRaw.mock.calls[4][1])).toContain('wallet-funds:');
  });

  it('returns an existing payout for an exact Idempotency-Key retry', async () => {
    const existing = {
      id: 'payout-existing',
      amount: 50_000n,
      wallet: { ownerType: 'PARTNER', ownerId: 'lab-1', currency: 'KZT' },
    };
    tx.payout.findUnique.mockResolvedValue(existing);
    const result = await requestPayout({
      ownerType: 'PARTNER',
      ownerId: 'lab-1',
      amountMinor: 50_000n,
      idempotencyKey: 'rb035-request-key-001',
    });
    expect(result).toBe(existing);
    expect(tx.payout.create).not.toHaveBeenCalled();
    expect(tx.wallet.findUnique).not.toHaveBeenCalled();
  });

  it('rejects an Idempotency-Key reused for a different payout amount', async () => {
    tx.payout.findUnique.mockResolvedValue({
      id: 'payout-existing',
      amount: 50_000n,
      wallet: { ownerType: 'PARTNER', ownerId: 'lab-1', currency: 'KZT' },
    });
    await expect(requestPayout({
      ownerType: 'PARTNER',
      ownerId: 'lab-1',
      amountMinor: 60_000n,
      idempotencyKey: 'rb035-request-key-001',
    })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect(tx.payout.create).not.toHaveBeenCalled();
  });

  function payoutAtForConcurrency(status: string) {
    tx.payout.findUnique.mockResolvedValue({
      id: 'p1',
      walletId: 'w1',
      amount: 50_000n,
      status,
      wallet: { id: 'w1', balance: 100_000n, currency: 'KZT', ownerType: 'LECTURER', ownerId: 'lect-1' },
    });
    tx.wallet.findUnique.mockResolvedValue({ id: 'gw', balance: 0n, currency: 'KZT' });
  }
});

describe('the state machine', () => {
  function payoutAt(status: string, balance = 100_000n) {
    tx.payout.findUnique.mockResolvedValue({
      id: 'p1',
      walletId: 'w1',
      amount: 50_000n,
      status,
      wallet: { id: 'w1', balance, currency: 'KZT' },
    });
  }

  it('allows the moves it declares', async () => {
    expect(PAYOUT_TRANSITIONS.requested).toEqual(['approved', 'rejected']);
    expect(PAYOUT_TRANSITIONS.approved).toEqual(['paid', 'rejected']);
  });

  it('treats paid and rejected as terminal, so a payout cannot pay twice', async () => {
    expect(PAYOUT_TRANSITIONS.paid).toEqual([]);
    expect(PAYOUT_TRANSITIONS.rejected).toEqual([]);

    payoutAt('paid');
    await expect(transitionPayout('p1', 'paid')).rejects.toMatchObject({ code: 'BAD_TRANSITION' });
    expect(tx.transaction.create).not.toHaveBeenCalled();
  });

  it('refuses to skip approval', async () => {
    payoutAt('requested');
    await expect(transitionPayout('p1', 'paid')).rejects.toMatchObject({ code: 'BAD_TRANSITION' });
  });

  it('reports a missing payout rather than inventing one', async () => {
    tx.payout.findUnique.mockResolvedValue(null);
    await expect(transitionPayout('nope', 'approved')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('moves money on no transition but "paid"', async () => {
    payoutAt('requested');
    await transitionPayout('p1', 'approved');
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();

    payoutAt('requested');
    await transitionPayout('p1', 'rejected');
    expect(tx.transaction.create).not.toHaveBeenCalled();
  });
});

describe('paying out keeps the ledger balanced', () => {
  beforeEach(() => {
    tx.payout.findUnique.mockResolvedValue({
      id: 'p1',
      walletId: 'w1',
      amount: 50_000n,
      status: 'approved',
      wallet: { id: 'w1', balance: 100_000n, currency: 'KZT' },
    });
    // getOrCreateWallet('GATEWAY', 'system') resolves through the same client.
    tx.wallet.findUnique.mockResolvedValue({ id: 'gw', balance: 0n, currency: 'KZT' });
  });

  it('writes one debit and one credit of the same amount', async () => {
    await transitionPayout('p1', 'paid');

    const entries = tx.transaction.create.mock.calls[0][0].data.ledgerEntries.create;
    expect(entries).toHaveLength(2);

    const debit = entries.find((e: { direction: string }) => e.direction === 'debit');
    const credit = entries.find((e: { direction: string }) => e.direction === 'credit');
    expect(debit.amount).toBe(50_000n);
    expect(credit.amount).toBe(50_000n);
    // The payer is the wallet being emptied — the mirror of a sale, where
    // GATEWAY is debited and the seller credited.
    expect(debit.walletId).toBe('w1');
    expect(credit.walletId).toBe('gw');
  });

  it('moves both balances by the same amount, so the net stays zero', async () => {
    await transitionPayout('p1', 'paid');

    const debits = tx.wallet.updateMany.mock.calls.map((c: never[]) => c[0]);
    const seller = debits.find((u: { where: { id: string } }) => u.where.id === 'w1');
    const gateway = tx.wallet.update.mock.calls.map((c: never[]) => c[0]).find((u: { where: { id: string } }) => u.where.id === 'gw');
    expect(seller.where.balance.gte).toBe(50_000n);
    expect(seller.data.balance.decrement).toBe(50_000n);
    expect(gateway.data.balance.increment).toBe(50_000n);
  });

  it('records the payout against its own id, so it can be reconciled', async () => {
    await transitionPayout('p1', 'paid');
    const data = tx.transaction.create.mock.calls[0][0].data;
    expect(data.type).toBe('payout');
    expect(data.refType).toBe('payout');
    expect(data.refId).toBe('p1');
  });

  it('re-checks the balance at payment, not just at request', async () => {
    // The wallet can be emptied between asking and being paid.
    tx.payout.findUnique.mockResolvedValue({
      id: 'p1',
      walletId: 'w1',
      amount: 50_000n,
      status: 'approved',
      wallet: { id: 'w1', balance: 10_000n, currency: 'KZT' },
    });
    tx.wallet.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(transitionPayout('p1', 'paid')).rejects.toMatchObject({
      code: 'INSUFFICIENT_FUNDS',
    });
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();
  });

  it('does all of it inside one transaction', async () => {
    await transitionPayout('p1', 'paid');
    expect(prismaMock.$transaction).toHaveBeenCalled();
    // Never through the module singleton: a half-applied payout is money lost.
    expect(prismaMock.wallet.update).not.toHaveBeenCalled();
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
  });
  it('runs the transition audit callback on the same transaction client', async () => {
    tx.payout.findUnique.mockResolvedValue({
      id: 'p1', walletId: 'w1', amount: 50_000n, status: 'approved',
      wallet: { id: 'w1', balance: 100_000n, currency: 'KZT', ownerType: 'LECTURER', ownerId: 'lect-1' },
    });
    tx.wallet.findUnique.mockResolvedValue({ id: 'gw', balance: 0n, currency: 'KZT' });
    const onTransition = vi.fn(async () => undefined);

    await transitionPayout('p1', 'paid', { actorUserId: 'platform-admin', onTransition });

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(onTransition).toHaveBeenCalledTimes(1);
    expect(onTransition).toHaveBeenCalledWith(tx);
    expect(tx.payout.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { status: 'paid' } });
  });

  it('rejects the payout transaction when the audit callback fails', async () => {
    tx.payout.findUnique.mockResolvedValue({
      id: 'p1', walletId: 'w1', amount: 50_000n, status: 'approved',
      wallet: { id: 'w1', balance: 100_000n, currency: 'KZT', ownerType: 'LECTURER', ownerId: 'lect-1' },
    });
    tx.wallet.findUnique.mockResolvedValue({ id: 'gw', balance: 0n, currency: 'KZT' });
    const onTransition = vi.fn(async () => { throw new Error('audit write failed'); });

    await expect(transitionPayout('p1', 'paid', { actorUserId: 'platform-admin', onTransition }))
      .rejects.toThrow('audit write failed');

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(onTransition).toHaveBeenCalledWith(tx);
    expect(tx.payout.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { status: 'paid' } });
    // Ledger writes are issued inside the same Prisma transaction before the
    // audit callback; its rejection rolls all of them back at the database.
    expect(tx.transaction.create).toHaveBeenCalledOnce();
    expect(tx.wallet.update).toHaveBeenCalled();
    expect(tx.notification.create).not.toHaveBeenCalled();
    // The transaction callback's rejection is propagated; Prisma rolls back
    // the status write together with any audit write from the callback.
  });

});

describe('notifies the requester on every transition', () => {
  function payoutAt(status: string, ownerType: 'LECTURER' | 'SUPPLIER' | 'PARTNER', ownerId = 'owner-1', balance = 100_000n) {
    tx.payout.findUnique.mockResolvedValue({
      id: 'p1',
      walletId: 'w1',
      amount: 50_000n,
      status,
      wallet: { id: 'w1', balance, currency: 'KZT', ownerType, ownerId },
    });
    // getOrCreateWallet('GATEWAY', 'system') for the 'paid' path.
    tx.wallet.findUnique.mockResolvedValue({ id: 'gw', balance: 0n, currency: 'KZT' });
  }

  it('notifies a lecturer\'s single linked user on approval', async () => {
    payoutAt('requested', 'LECTURER', 'lect-1');
    tx.lecturer.findUnique.mockResolvedValue({ userId: 'user-1' });

    await transitionPayout('p1', 'approved');

    expect(tx.lecturer.findUnique).toHaveBeenCalledWith({ where: { id: 'lect-1' }, select: { userId: true } });
    expect(tx.notification.create).toHaveBeenCalledTimes(1);
    expect(tx.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        type: 'payout',
        title: 'Заявка на выплату одобрена',
        message: expect.stringContaining('500'), // 50_000 minor = 500 KZT
      }),
    });
  });

  it('notifies only supplier members with effective billing.read access', async () => {
    payoutAt('requested', 'SUPPLIER', 'sup-1');
    tx.supplierMember.findMany.mockResolvedValue([
      { id: 'member-owner', userId: 'u1', role: 'owner' },
      { id: 'member-manager-denied', userId: 'u2', role: 'manager' },
      { id: 'member-seller-allowed', userId: 'u3', role: 'seller' },
      { id: 'member-seller', userId: 'u4', role: 'seller' },
    ]);
    tx.person.findMany.mockResolvedValue([
      { id: 'person-owner', originalId: 'member-owner', userId: 'u1' },
      { id: 'person-manager-denied', originalId: 'member-manager-denied', userId: 'u2' },
      { id: 'person-seller-allowed', originalId: 'member-seller-allowed', userId: 'u3' },
      { id: 'person-seller', originalId: 'member-seller', userId: 'u4' },
    ]);
    tx.personPermissionOverride.findMany.mockResolvedValue([
      { personId: 'person-manager-denied', effect: 'DENY', permission: { key: 'billing.read' } },
      { personId: 'person-seller-allowed', effect: 'ALLOW', permission: { key: 'billing.read' } },
    ]);

    await transitionPayout('p1', 'rejected');

    expect(tx.supplierMember.findMany).toHaveBeenCalledWith({
      where: { supplierId: 'sup-1' },
      select: { id: true, userId: true, role: true },
    });
    expect(tx.organization.findFirst).toHaveBeenCalledWith({
      where: {
        type: 'SUPPLIER_COMPANY',
        originalType: 'Supplier',
        originalId: 'sup-1',
        archivedAt: null,
      },
      select: { id: true },
    });
    expect(tx.personPermissionOverride.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        scopeType: 'organization',
        scopeId: 'org-1',
        scopeKey: 'organization:org-1',
      }),
    }));
    const notifiedIds = tx.notification.create.mock.calls.map((call: any) => call[0].data.userId);
    expect(notifiedIds).toEqual(expect.arrayContaining(['u1', 'u3']));
    expect(notifiedIds).not.toContain('u2');
    expect(notifiedIds).not.toContain('u4');
  });

  it('honors organization-scoped billing.read DENY for legacy partner payout recipients', async () => {
    payoutAt('requested', 'PARTNER', 'lab-1');
    tx.laboratoryMember.findMany.mockResolvedValue([{ userId: 'lab-manager' }]);
    tx.person.findMany.mockResolvedValue([{ id: 'person-manager', userId: 'lab-manager' }]);
    tx.personPermissionOverride.findMany.mockResolvedValue([
      { personId: 'person-manager', effect: 'DENY', permission: { key: 'billing.read' } },
    ]);

    await transitionPayout('p1', 'approved');

    expect(tx.person.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', userId: { in: ['lab-manager'] } },
      select: { id: true, userId: true },
    });
    expect(tx.personPermissionOverride.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        scopeType: 'organization',
        scopeId: 'org-1',
        scopeKey: 'organization:org-1',
      }),
    }));
    expect(tx.notification.create).not.toHaveBeenCalled();
  });

  it('notifies laboratory management and finance members for a PARTNER wallet', async () => {
    payoutAt('requested', 'PARTNER', 'lab-1');
    tx.laboratoryMember.findMany.mockResolvedValue([{ userId: 'lab-owner' }, { userId: 'lab-finance' }]);

    await transitionPayout('p1', 'approved');

    expect(tx.laboratoryMember.findMany).toHaveBeenCalledWith({
      where: {
        labId: 'lab-1',
        role: { in: ['owner', 'admin', 'manager', 'director', 'lab_manager', 'lab_finance', 'finance', 'accountant'] },
      },
      select: { userId: true },
    });
    expect(tx.notification.create).toHaveBeenCalledTimes(2);
    expect(tx.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'lab-owner', title: 'Заявка на выплату одобрена' }),
    });
    expect(tx.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'lab-finance', title: 'Заявка на выплату одобрена' }),
    });
  });

  it('notifies canonical medical-lab owner/finance PersonRoles and excludes bench roles', async () => {
    payoutAt('requested', 'PARTNER', 'lab-1');
    tx.laboratoryMember.findMany.mockResolvedValue([{ userId: 'legacy-owner' }]);
    tx.personRole.findMany.mockResolvedValue([
      { role: { key: 'medical_lab_owner' }, person: { userId: 'iam-owner' } },
      { role: { key: 'MEDICAL_LAB_FINANCE' }, person: { userId: 'iam-finance' } },
      { role: { key: 'medical_lab_technician' }, person: { userId: 'bench-user' } },
      { role: { key: 'medical_lab_quality' }, person: { userId: 'quality-user' } },
      { role: { key: 'medical_lab_finance' }, person: { userId: 'legacy-owner' } },
    ]);

    await transitionPayout('p1', 'approved');

    expect(tx.organization.findFirst).toHaveBeenCalledWith({
      where: { originalType: { in: ['Laboratory', 'DiagnosticCenter'] }, originalId: 'lab-1' },
      select: { id: true },
    });
    expect(tx.personRole.findMany).toHaveBeenCalledWith({
      where: {
        scopeType: 'organization',
        scopeId: 'org-1',
        person: { organizationId: 'org-1', userId: { not: null } },
      },
      select: { role: { select: { key: true } }, person: { select: { userId: true } } },
    });
    const notifiedIds = tx.notification.create.mock.calls.map((call: any) => call[0].data.userId);
    expect(notifiedIds).toEqual(expect.arrayContaining(['legacy-owner', 'iam-owner', 'iam-finance']));
    expect(new Set(notifiedIds).size).toBe(notifiedIds.length);
    expect(notifiedIds).not.toContain('bench-user');
    expect(notifiedIds).not.toContain('quality-user');
  });

  it('notifies canonical diagnostic-center owner/finance roles and excludes clinical operators', async () => {
    payoutAt('requested', 'PARTNER', 'center-1');
    tx.diagnosticCenterMember.findMany.mockResolvedValue([{ userId: 'legacy-center-manager' }]);
    tx.organization.findFirst.mockResolvedValue({ id: 'center-org-1' });
    tx.personRole.findMany.mockResolvedValue([
      { role: { key: 'DIAGNOSTIC_OWNER' }, person: { userId: 'center-owner' } },
      { role: { key: 'diagnostic_finance' }, person: { userId: 'center-finance' } },
      { role: { key: 'diagnostic_radiologist' }, person: { userId: 'radiologist' } },
      { role: { key: 'diagnostic_operator' }, person: { userId: 'operator' } },
    ]);

    await transitionPayout('p1', 'approved');

    expect(tx.diagnosticCenterMember.findMany).toHaveBeenCalledWith({
      where: {
        centerId: 'center-1',
        role: { in: ['owner', 'admin', 'manager', 'director', 'finance', 'accountant'] },
      },
      select: { userId: true },
    });
    expect(tx.organization.findFirst).toHaveBeenCalledWith({
      where: { originalType: { in: ['Laboratory', 'DiagnosticCenter'] }, originalId: 'center-1' },
      select: { id: true },
    });
    const notifiedIds = tx.notification.create.mock.calls.map((call: any) => call[0].data.userId);
    expect(notifiedIds).toEqual(expect.arrayContaining(['legacy-center-manager', 'center-owner', 'center-finance']));
    expect(notifiedIds).not.toContain('radiologist');
    expect(notifiedIds).not.toContain('operator');
  });

  it('sends the paid-out message when money actually leaves', async () => {
    payoutAt('approved', 'LECTURER', 'lect-1');
    tx.lecturer.findUnique.mockResolvedValue({ userId: 'user-1' });

    await transitionPayout('p1', 'paid');

    expect(tx.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ title: 'Выплата произведена' }),
    });
  });

  it('does not throw or notify when the lecturer has no linked user', async () => {
    payoutAt('requested', 'LECTURER', 'lect-orphan');
    tx.lecturer.findUnique.mockResolvedValue(null);

    await expect(transitionPayout('p1', 'approved')).resolves.toBeDefined();
    expect(tx.notification.create).not.toHaveBeenCalled();
  });
});
