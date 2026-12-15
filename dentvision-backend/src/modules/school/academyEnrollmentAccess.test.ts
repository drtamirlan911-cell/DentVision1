import { describe, expect, it } from 'vitest';

import { transitionAcademyEnrollmentAccess } from './academyEnrollmentAccess.js';

const now = new Date('2026-12-13T12:00:00.000Z');

describe('transitionAcademyEnrollmentAccess', () => {
  it('suspends an active entitlement without changing its payment or learning history', () => {
    expect(transitionAcademyEnrollmentAccess({
      accessStatus: 'active',
      accessExpiresAt: new Date('2027-01-13T12:00:00.000Z'),
    }, 'suspend', now)).toEqual({ ok: true, accessStatus: 'suspended' });
  });

  it('restores a suspended entitlement while its paid term is still valid', () => {
    expect(transitionAcademyEnrollmentAccess({
      accessStatus: 'suspended',
      accessExpiresAt: new Date('2027-01-13T12:00:00.000Z'),
    }, 'restore', now)).toEqual({ ok: true, accessStatus: 'active' });
  });

  it('allows a non-expiring entitlement to be restored', () => {
    expect(transitionAcademyEnrollmentAccess({
      accessStatus: 'suspended',
      accessExpiresAt: null,
    }, 'restore', now)).toEqual({ ok: true, accessStatus: 'active' });
  });

  it('does not restore a suspended entitlement after its expiry', () => {
    const result = transitionAcademyEnrollmentAccess({
      accessStatus: 'suspended',
      accessExpiresAt: new Date('2026-12-12T12:00:00.000Z'),
    }, 'restore', now);
    expect(result).toMatchObject({ ok: false, statusCode: 409, code: 'ACADEMY_ENROLLMENT_ACCESS_EXPIRED' });
  });

  it('does not suspend already expired access even when its stored status is still active', () => {
    const result = transitionAcademyEnrollmentAccess({
      accessStatus: 'active',
      accessExpiresAt: new Date('2026-12-12T12:00:00.000Z'),
    }, 'suspend', now);
    expect(result).toMatchObject({ ok: false, statusCode: 409, code: 'ACADEMY_ENROLLMENT_ACCESS_EXPIRED' });
  });

  it.each(['refunded', 'expired'])('never reopens a %s entitlement', (accessStatus) => {
    const result = transitionAcademyEnrollmentAccess({
      accessStatus,
      accessExpiresAt: null,
    }, 'restore', now);
    expect(result).toMatchObject({ ok: false, statusCode: 409, code: 'ACADEMY_ENROLLMENT_ACCESS_FINAL' });
  });

  it('does not allow repeated transitions in the wrong direction', () => {
    expect(transitionAcademyEnrollmentAccess({ accessStatus: 'suspended', accessExpiresAt: null }, 'suspend', now))
      .toMatchObject({ ok: false, statusCode: 409, code: 'ACADEMY_ENROLLMENT_ACCESS_NOT_ACTIVE' });
    expect(transitionAcademyEnrollmentAccess({ accessStatus: 'active', accessExpiresAt: null }, 'restore', now))
      .toMatchObject({ ok: false, statusCode: 409, code: 'ACADEMY_ENROLLMENT_ACCESS_NOT_SUSPENDED' });
  });
});
