import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  ledgerFindMany: vi.fn(),
  ledgerUpdateMany: vi.fn(),
}));

const walletMocks = vi.hoisted(() => ({
  getOrCreateWallet: vi.fn(),
  getOrCreateUserDentWallet: vi.fn(),
  balancedTransfer: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => {
  const client = {
    dentCashLedger: {
      findMany: db.ledgerFindMany,
      updateMany: db.ledgerUpdateMany,
    },
    $transaction: (callback: (tx: any) => unknown) => callback(client),
  };
  return { default: client };
});

vi.mock('../finance/finance.service.js', () => ({
  getOrCreateWallet: walletMocks.getOrCreateWallet,
}));

vi.mock('./wallet.service.js', () => ({
  balancedTransfer: walletMocks.balancedTransfer,
  getOrCreateUserDentWallet: walletMocks.getOrCreateUserDentWallet,
}));

import { releaseOrderCashback } from './cashback.engine.js';

const pendingLedger = {
  id: 'ledger-1',
  userId: 'user-1',
  amountMinor: 100n,
  sellerType: 'PLATFORM',
  sellerId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  db.ledgerFindMany.mockResolvedValue([pendingLedger]);
  db.ledgerUpdateMany.mockResolvedValue({ count: 1 });
  walletMocks.getOrCreateUserDentWallet.mockResolvedValue({ id: 'user-wallet' });
  walletMocks.getOrCreateWallet.mockResolvedValue({ id: 'platform-wallet', balance: 1_000n });
  walletMocks.balancedTransfer.mockResolvedValue({ id: 'transfer-1' });
});

describe('releaseOrderCashback concurrency boundary', () => {
  it('claims a pending ledger row before creating the balanced transfer', async () => {
    const result = await releaseOrderCashback('order-1');

    expect(db.ledgerUpdateMany).toHaveBeenCalledWith({
      where: { id: 'ledger-1', status: 'pending' },
      data: { status: 'available', availableAt: expect.any(Date) },
    });
    expect(db.ledgerUpdateMany.mock.invocationCallOrder[0])
      .toBeLessThan(walletMocks.balancedTransfer.mock.invocationCallOrder[0]);
    expect(walletMocks.balancedTransfer).toHaveBeenCalledWith(expect.objectContaining({
      type: 'dentcash_release',
      amountMinor: 100n,
      fromWalletId: 'platform-wallet',
      toWalletId: 'user-wallet',
      refType: 'order',
      refId: 'order-1',
      meta: { ledgerId: 'ledger-1' },
    }));
    expect(result.released).toBe(100n);
  });

  it('does not create a second transfer when another callback already claimed the row', async () => {
    db.ledgerUpdateMany.mockResolvedValue({ count: 0 });

    const result = await releaseOrderCashback('order-1');

    expect(walletMocks.balancedTransfer).not.toHaveBeenCalled();
    expect(result.released).toBe(0n);
  });

  it('keeps the transfer inside the transaction so a transfer error rolls back the claim', async () => {
    walletMocks.balancedTransfer.mockRejectedValue(new Error('wallet temporarily unavailable'));

    await expect(releaseOrderCashback('order-1')).rejects.toThrow('wallet temporarily unavailable');

    expect(db.ledgerUpdateMany).toHaveBeenCalledTimes(1);
    expect(walletMocks.balancedTransfer).toHaveBeenCalledTimes(1);
  });
});
