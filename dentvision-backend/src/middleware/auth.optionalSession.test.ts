import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthRequest } from '../types/index.js';

const mocks = vi.hoisted(() => ({
  verifyAccessToken: vi.fn(),
  hasActiveSession: vi.fn(),
  isGuestEmail: vi.fn(),
  findUser: vi.fn(),
  setCsrfCookie: vi.fn(),
}));

vi.mock('../lib/jwt.js', () => ({ verifyAccessToken: mocks.verifyAccessToken }));
vi.mock('../lib/prisma.js', () => ({
  default: { user: { findUnique: mocks.findUser } },
}));
vi.mock('../modules/compliance/session.service.js', () => ({
  hasActiveSession: mocks.hasActiveSession,
}));
vi.mock('../lib/guestAiQuota.js', () => ({ isGuestEmail: mocks.isGuestEmail }));
vi.mock('./csrf.js', () => ({ setCsrfCookie: mocks.setCsrfCookie }));

import { optionalAuth } from './auth.js';

function request(token?: string) {
  return {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    cookies: {},
    originalUrl: '/api/ai/query',
    url: '/api/ai/query',
  } as unknown as AuthRequest;
}

function response() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.verifyAccessToken.mockReturnValue({
    sub: 'user-1',
    email: 'owner@example.com',
    role: 'OWNER',
    sessionId: 'session-1',
  });
  mocks.isGuestEmail.mockImplementation((email: string) => String(email || '').endsWith('@guest.local'));
  mocks.findUser.mockResolvedValue({
    id: 'user-1',
    email: 'owner@example.com',
    firstName: 'Owner',
    lastName: 'One',
    role: 'OWNER',
    isActive: true,
    memberships: [],
  });
  mocks.hasActiveSession.mockResolvedValue(false);
});

describe('optionalAuth session boundary', () => {
  it('routes valid non-guest tokens through authenticate and rejects a revoked session', async () => {
    const req = request('signed-token');
    const res = response();
    const next = vi.fn();

    await optionalAuth(req, res as never, next);

    expect(mocks.hasActiveSession).toHaveBeenCalledWith('session-1', 'user-1');
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
    expect(req.user).toBeUndefined();
  });

  it('continues to accept the dedicated guest identity without a user session', async () => {
    mocks.verifyAccessToken.mockReturnValue({
      sub: 'guest-1',
      email: 'guest_abc123@guest.local',
      role: 'STUDENT',
      isGuest: true,
    });
    mocks.findUser.mockResolvedValue({
      id: 'guest-1',
      email: 'guest_abc123@guest.local',
      firstName: 'Гость',
      lastName: '',
      role: 'STUDENT',
      isActive: true,
      memberships: [],
    });

    const req = request('guest-token');
    const res = response();
    const next = vi.fn();

    await optionalAuth(req, res as never, next);

    expect(mocks.hasActiveSession).not.toHaveBeenCalled();
    expect(req.user).toMatchObject({ id: 'guest-1', isGuest: true });
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('keeps routes anonymous when no optional credential is supplied', async () => {
    const req = request();
    const res = response();
    const next = vi.fn();

    await optionalAuth(req, res as never, next);

    expect(mocks.verifyAccessToken).not.toHaveBeenCalled();
    expect(mocks.findUser).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });
});
