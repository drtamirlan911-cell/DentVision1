// @vitest-environment node
import express from 'express';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  role: 'OWNER' as string,
  partnerFindMany: vi.fn(),
  partnerFindUnique: vi.fn(),
  partnerTierFindMany: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  default: {
    partner: {
      findMany: mocks.partnerFindMany,
      findUnique: mocks.partnerFindUnique,
    },
    partnerTier: { findMany: mocks.partnerTierFindMany },
  },
}));

vi.mock('../../middleware/auth.js', () => ({
  authenticate: (req: any, _res: unknown, next: () => void) => {
    req.user = { id: 'user-1', role: mocks.role };
    next();
  },
}));

import { partnersRouter, partnerFinanceDomainForRefType } from './partners.routes.js';

let server: Server;
let baseUrl = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/partners', partnersRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

beforeEach(() => {
  mocks.role = 'OWNER';
  vi.clearAllMocks();
  mocks.partnerFindMany.mockResolvedValue([]);
  mocks.partnerFindUnique.mockResolvedValue(null);
  mocks.partnerTierFindMany.mockResolvedValue([]);
});

describe('platform Partner Program access boundary', () => {
  it.each(['/api/partners', '/api/partners/tiers', '/api/partners/partner-1'])(
    'hides platform partner data from a normal authenticated owner: %s',
    async (path) => {
      const response = await fetch(`${baseUrl}${path}`);
      expect(response.status).toBe(404);
      expect(mocks.partnerFindMany).not.toHaveBeenCalled();
      expect(mocks.partnerFindUnique).not.toHaveBeenCalled();
      expect(mocks.partnerTierFindMany).not.toHaveBeenCalled();
    },
  );

  it('does not allow ordinary organization owners to mutate platform partner KPIs', async () => {
    const response = await fetch(`${baseUrl}/api/partners/partner-1/kpis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: '2026-12', score: 100 }),
    });
    expect(response.status).toBe(404);
  });

  it('allows the platform superadmin to read partner tiers', async () => {
    mocks.role = 'SUPERADMIN';
    mocks.partnerTierFindMany.mockResolvedValue([{ id: 'tier-1', name: 'Gold', commissionBps: 500 }]);

    const response = await fetch(`${baseUrl}/api/partners/tiers`);
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual([{ id: 'tier-1', name: 'Gold', commissionBps: 500 }]);
    expect(mocks.partnerTierFindMany).toHaveBeenCalledOnce();
  });
});

describe('partner tier finance-domain mapping', () => {
  it('maps only explicitly supported finance domains', () => {
    expect(partnerFinanceDomainForRefType('shop')).toBe('shop');
    expect(partnerFinanceDomainForRefType('academy')).toBe('school');
    expect(partnerFinanceDomainForRefType('ACADEMY')).toBe('school');
    expect(partnerFinanceDomainForRefType('laboratory')).toBeNull();
    expect(partnerFinanceDomainForRefType('diagnostic_center')).toBeNull();
    expect(partnerFinanceDomainForRefType('unknown')).toBeNull();
  });
});
