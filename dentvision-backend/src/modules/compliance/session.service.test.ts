import { beforeEach, describe, expect, it, vi } from 'vitest';

const { updateMany, findFirst } = vi.hoisted(() => ({
  updateMany: vi.fn(),
  findFirst: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  default: { userSession: { updateMany, findFirst } },
}));

import { expireSession, hasActiveSession } from './session.service.js';

describe('expireSession ownership boundary', () => {
  beforeEach(() => {
    updateMany.mockReset();
    findFirst.mockReset();
    updateMany.mockResolvedValue({ count: 1 });
    findFirst.mockResolvedValue({ id: 'session-a' });
  });

  it('filters by both session id and authenticated user id', async () => {
    await expect(expireSession('session-a', 'user-a')).resolves.toBe(true);

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 'session-a',
        userId: 'user-a',
        expiredAt: { gt: expect.any(Date) },
      },
      data: { expiredAt: expect.any(Date) },
    });
  });

  it('returns false when the session does not belong to the caller or is inactive', async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(expireSession('session-a', 'user-b')).resolves.toBe(false);
    expect(updateMany).toHaveBeenCalledTimes(1);
  });
});

describe('active session validation', () => {
  beforeEach(() => {
    findFirst.mockReset();
    findFirst.mockResolvedValue({ id: 'session-a' });
  });

  it('binds a valid session to both the session ID and authenticated user', async () => {
    await expect(hasActiveSession('session-a', 'user-a')).resolves.toBe(true);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: 'session-a',
        userId: 'user-a',
        expiredAt: { gt: expect.any(Date) },
      },
      select: { id: true },
    });
  });

  it('fails closed when the session is missing, expired, revoked or belongs to another user', async () => {
    findFirst.mockResolvedValue(null);
    await expect(hasActiveSession('session-a', 'user-a')).resolves.toBe(false);
    await expect(hasActiveSession(null, 'user-a')).resolves.toBe(false);
    await expect(hasActiveSession('session-a', '')).resolves.toBe(false);
    expect(findFirst).toHaveBeenCalledTimes(1);
  });
});
