import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const tx = {
    dentCashLedger: {
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    wallet: {
      findUnique: vi.fn(),
    },
  };
  return {
    tx,
    ledgerFindMany: vi.fn(),
    transaction: vi.fn(),
    refundDentCashSpend: vi.fn(),
    getOrCreateWallet: vi.fn(),
    getOrCreateUserDentWallet: vi.fn(),
    balancedTransfer: vi.fn(),
  };
});

vi.mock('../../lib/prisma.js', () => ({
  default: {
    dentCashLedger: { findMany: mocks.ledgerFindMany },
    $transaction: mocks.transaction,
  },
}));
vi.mock('../finance/finance.service.js', () => ({
  getOrCreateWallet: mocks.getOrCreateWallet,
}));
vi.mock('./wallet.service.js', () => ({
  getOrCreateUserDentWallet: mocks.getOrCreateUserDentWallet,
  balancedTransfer: mocks.balancedTransfer,
}));
vi.mock('./spend.service.js', () => ({
  refundDentCashSpend: mocks.refundDentCashSpend,
}));

const { reverseCashback } = await import('./refund.service.js');

const availableEarn = {
  id: 'earn-available',
  userId: 'buyer-1',
  amountMinor: 1_000n,
  sellerType: 'SUPPLIER',
  sellerId: 'supplier-1',
  status: 'available',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.ledgerFindMany
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([availableEarn]);
  mocks.refundDentCashSpend.mockResolvedValue({ refunded: 0n });
  mocks.transaction.mockImplementation(async (callback: (client: unknown) => unknown) => callback(mocks.tx));
  mocks.tx.dentCashLedger.updateMany.mockResolvedValue({ count: 1 });
  mocks.tx.dentCashLedger.create.mockResolvedValue({ id: 'clawback-row' });
  mocks.tx.wallet.findUnique.mockResolvedValue({ balance: 400n });
  mocks.getOrCreateUserDentWallet.mockResolvedValue({ id: 'user-wallet' });
  mocks.getOrCreateWallet.mockResolvedValue({ id: 'supplier-wallet' });
  mocks.balancedTransfer.mockResolvedValue({ id: 'balanced-transfer' });
});

describe('reverseCashback atomic reversal', () => {
  it('claims an available earn, transfers available funds and records the remainder in one transaction', async () => {
    const result = await reverseCashback({ refType: 'order', refId: 'order-1', reason: 'supplier_cancelled' });

    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.tx.dentCashLedger.updateMany).toHaveBeenCalledWith({
      where: { id: 'earn-available', status: 'available' },
      data: { status: 'reversed' },
    });
    expect(mocks.getOrCreateUserDentWallet).toHaveBeenCalledWith('buyer-1', 'KZT', mocks.tx);
    expect(mocks.getOrCreateWallet).toHaveBeenCalledWith('SUPPLIER', 'supplier-1', 'KZT', mocks.tx);
    expect(mocks.balancedTransfer).toHaveBeenCalledWith(expect.objectContaining({
      type: 'dentcash_clawback',
      amountMinor: 400n,
      fromWalletId: 'user-wallet',
      toWalletId: 'supplier-wallet',
      guardFromBalance: true,
      tx: mocks.tx,
    }));
    expect(mocks.tx.dentCashLedger.create).toHaveBeenNthCalledWith(1, expect.objectContaining({
      data: expect.objectContaining({ type: 'clawback', status: 'pending', amountMinor: 600n }),
    }));
    expect(mocks.tx.dentCashLedger.create).toHaveBeenNthCalledWith(2, expect.objectContaining({
      data: expect.objectContaining({ type: 'clawback', status: 'reversed', amountMinor: 1_000n }),
    }));
    expect(result).toEqual({ reversed: 1_000n, spendRefunded: 0n });
  });

  it('does not mutate a row already claimed by another caller', async () => {
    mocks.tx.dentCashLedger.updateMany.mockResolvedValueOnce({ count: 0 });

    const result = await reverseCashback({ refType: 'order', refId: 'order-1' });

    expect(mocks.balancedTransfer).not.toHaveBeenCalled();
    expect(mocks.tx.dentCashLedger.create).not.toHaveBeenCalled();
    expect(result.reversed).toBe(0n);
  });

  it('keeps the claim and transfer in the same transaction so a transfer error is retryable', async () => {
    mocks.balancedTransfer.mockRejectedValueOnce(new Error('wallet temporarily unavailable'));

    await expect(reverseCashback({ refType: 'order', refId: 'order-1' }))
      .rejects.toThrow('wallet temporarily unavailable');

    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.tx.dentCashLedger.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.balancedTransfer.mock.calls[0][0].tx).toBe(mocks.tx);
    expect(mocks.tx.dentCashLedger.create).not.toHaveBeenCalled();
  });

  it('reverses pending earns without creating a wallet movement', async () => {
    mocks.ledgerFindMany.mockReset()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...availableEarn, id: 'earn-pending', status: 'pending' }]);

    const result = await reverseCashback({ refType: 'order', refId: 'order-1' });

    expect(mocks.tx.dentCashLedger.updateMany).toHaveBeenCalledWith({
      where: { id: 'earn-pending', status: 'pending' },
      data: { status: 'reversed' },
    });
    expect(mocks.balancedTransfer).not.toHaveBeenCalled();
    expect(mocks.tx.dentCashLedger.create).toHaveBeenCalledTimes(1);
    expect(result.reversed).toBe(1_000n);
  });

  it('records a pending clawback for spent earns in the same transaction', async () => {
    mocks.ledgerFindMany.mockReset()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...availableEarn, id: 'earn-spent', status: 'spent' }]);

    await reverseCashback({ refType: 'order', refId: 'order-1' });

    expect(mocks.balancedTransfer).not.toHaveBeenCalled();
    expect(mocks.tx.dentCashLedger.create).toHaveBeenNthCalledWith(1, expect.objectContaining({
      data: expect.objectContaining({ status: 'pending', amountMinor: 1_000n }),
    }));
    expect(mocks.tx.dentCashLedger.create).toHaveBeenNthCalledWith(2, expect.objectContaining({
      data: expect.objectContaining({ status: 'reversed', amountMinor: 1_000n }),
    }));
  });

  it('authorizes every source ledger row before refunding spends or reversing earns', async () => {
    mocks.ledgerFindMany.mockReset()
      .mockResolvedValueOnce([{ id: 'spend-1', userId: 'other-user', amountMinor: 100n }])
      .mockResolvedValueOnce([availableEarn]);

    await expect(reverseCashback({
      refType: 'order',
      refId: 'order-1',
      callerId: 'buyer-1',
    })).rejects.toThrow('Refund denied');

    expect(mocks.refundDentCashSpend).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
