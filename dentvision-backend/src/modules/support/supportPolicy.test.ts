import { describe, expect, it } from 'vitest';
import { canReadSupportTicket, isSupportStaffRole } from './supportPolicy.js';

describe('ecosystem support ticket visibility', () => {
  it('allows a requester to read only their own ticket', () => {
    expect(canReadSupportTicket({ id: 'user-a', role: 'DOCTOR' }, 'user-a', null)).toBe(true);
    expect(canReadSupportTicket({ id: 'user-a', role: 'DOCTOR' }, 'user-b', null)).toBe(false);
    expect(canReadSupportTicket({ id: 'user-a', role: 'DOCTOR' }, null, null)).toBe(false);
  });

  it('allows support staff to read unassigned tickets and their own assigned tickets only', () => {
    expect(isSupportStaffRole('SUPPORT')).toBe(true);
    expect(canReadSupportTicket({ id: 'staff-a', role: 'SUPPORT' }, 'user-a', null)).toBe(true);
    expect(canReadSupportTicket({ id: 'staff-a', role: 'SUPPORT' }, 'user-a', 'staff-a')).toBe(true);
    expect(canReadSupportTicket({ id: 'staff-a', role: 'SUPPORT' }, 'user-a', 'staff-b')).toBe(false);
  });

  it('allows Super Admin to read every ticket regardless of assignment', () => {
    expect(isSupportStaffRole('SUPERADMIN')).toBe(true);
    expect(canReadSupportTicket({ id: 'root', role: 'SUPERADMIN' }, 'user-a', 'staff-b')).toBe(true);
  });

  it('fails closed for missing identities and spoofed/unknown roles', () => {
    expect(canReadSupportTicket(null, 'user-a', null)).toBe(false);
    expect(canReadSupportTicket({ id: '', role: 'DOCTOR' }, '', null)).toBe(false);
    expect(canReadSupportTicket({ id: 'staff', role: 'support' }, 'user-a', null)).toBe(false);
    expect(canReadSupportTicket({ id: 'staff', role: 'ADMIN' }, 'user-a', null)).toBe(false);
    expect(isSupportStaffRole(undefined)).toBe(false);
  });
});
