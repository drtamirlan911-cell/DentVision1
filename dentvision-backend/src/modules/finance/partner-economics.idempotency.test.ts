import { describe, expect, it, vi } from 'vitest';
import { recordPartnerEconomics } from './partner-economics.service.js';

function makeDb() {
  let stored: any = null;
  let creates = 0;

  const db: any = {
    $executeRaw: vi.fn(async () => 1),
    commissionRule: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => ({
        domain: data.domain,
        percentBps: data.percentBps,
        splitJson: data.splitJson,
      })),
    },
    wallet: {
      findUnique: vi.fn(async ({ where }: any) => ({ id: `${where.ownerType_ownerId_currency.ownerType}-${where.ownerType_ownerId_currency.ownerId}`, balance: 0n })),
      create: vi.fn(async ({ data }: any) => ({ id: `${data.ownerType}-${data.ownerId}`, ...data, balance: 0n })),
      update: vi.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
    },
    payment: { findUnique: vi.fn(async () => ({ amount: 1_000_000n, status: 'paid', sellerId: 'center-1', sellerType: 'DIAGNOSTIC_CENTER', domain: 'diagnostics', currency: 'KZT', refType: 'diagnostic_booking', refId: 'ref-atomic-1' })) },
    transaction: {
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => stored),
      create: vi.fn(async ({ data }: any) => {
        creates += 1;
        if (creates > 1) throw new Error('unique constraint race');
        stored = data;
        return data;
      }),
    },
  };

  return { db, getStored: () => stored };
}

describe('partner economics ledger idempotency', () => {
  it('returns the durable transaction on an exact retry without posting a second journal entry', async () => {
    const { db, getStored } = makeDb();
    const input = {
      vertical: 'DIAGNOSTIC_3D' as const,
      partnerId: 'center-1',
      grossMinor: 10_000n * 100n,
      operationId: 'ref-atomic-1',
      paymentId: 'payment-ref-atomic-1',
    };

    const first = await recordPartnerEconomics(input, db);
    const second = await recordPartnerEconomics(input, db);

    expect(first.id).toBe(second.id);
    expect(db.transaction.create).toHaveBeenCalledOnce();
    expect(getStored()?.refId).toBe('ref-atomic-1');
    expect(getStored()?.amount).toBe(1_000_000n);
  });
});
