import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findFirst } = vi.hoisted(() => ({
  findFirst: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  default: { patient: { findFirst } },
}));

import { phoneNeedle, phonesMatch, resolvePatientForUser } from './patientLink.js';

const USER = { id: 'u1', email: 'patient@example.kz', phone: '+7 707 123 45 67' };

beforeEach(() => {
  findFirst.mockReset();
  findFirst.mockResolvedValue(null);
});

describe('phone formatting helpers', () => {
  it('normalizes common Kazakh phone formats for display and non-auth matching', () => {
    for (const written of ['+7 707 123 45 67', '87071234567', '7071234567', '+7(707)123-45-67']) {
      expect(phonesMatch(written, '+77071234567'), written).toBe(true);
    }
  });

  it('does not treat partial or empty phone numbers as matches', () => {
    expect(phoneNeedle('')).toBe('');
    expect(phoneNeedle('123')).toBe('');
    expect(phonesMatch('', '')).toBe(false);
    expect(phonesMatch(null, '+77071234567')).toBe(false);
    expect(phonesMatch('+77071234567', '+77071234568')).toBe(false);
  });
});

describe('resolvePatientForUser', () => {
  it('returns only the patient card already linked to this exact account', async () => {
    const birthDate = new Date('1990-01-01T00:00:00.000Z');
    findFirst.mockResolvedValueOnce({ id: 'p1', clinicId: 'c1', birthDate });
    expect(await resolvePatientForUser(USER)).toEqual({ id: 'p1', clinicId: 'c1', birthDate, via: 'userId' });
    expect(findFirst).toHaveBeenCalledWith({
      where: { userId: 'u1', deletedAt: null },
      select: { id: true, clinicId: true, birthDate: true },
    });
  });

  it('never links an unclaimed card from IIN, email, phone or caller-supplied hints', async () => {
    expect(await resolvePatientForUser({ ...USER, iin: '123456789012' } as any)).toBeNull();
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst.mock.calls[0][0].where).toEqual({ userId: 'u1', deletedAt: null });
  });

  it('scopes already-linked records to a requested clinic without adopting another card', async () => {
    findFirst.mockResolvedValueOnce({ id: 'p2', clinicId: 'c9' });
    expect(await resolvePatientForUser(USER, { clinicId: 'c9' })).toMatchObject({ id: 'p2', clinicId: 'c9' });
    expect(findFirst.mock.calls[0][0].where).toEqual({ userId: 'u1', deletedAt: null, clinicId: 'c9' });
  });

  it('does not attempt a match for an absent authenticated identity', async () => {
    expect(await resolvePatientForUser({ id: '' })).toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });
});
