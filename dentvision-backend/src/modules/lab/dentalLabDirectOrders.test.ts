import { describe, expect, it } from 'vitest';
import { canChangeDentalLabDirectOrderStatus, isDentalLabDirectOrderTransitionAllowed, resolveDentalLabDirectOrderReadScope } from './dentalLabDirectOrders.js';

describe('dental-lab direct B2B manufacturing lifecycle', () => {
  it('enforces the standalone order state machine', () => {
    expect(isDentalLabDirectOrderTransitionAllowed('accepted', 'in_progress')).toBe(true);
    expect(isDentalLabDirectOrderTransitionAllowed('in_progress', 'qc')).toBe(true);
    expect(isDentalLabDirectOrderTransitionAllowed('qc', 'ready')).toBe(true);
    expect(isDentalLabDirectOrderTransitionAllowed('ready', 'completed')).toBe(true);
    expect(isDentalLabDirectOrderTransitionAllowed('accepted', 'completed')).toBe(false);
    expect(isDentalLabDirectOrderTransitionAllowed('completed', 'in_progress')).toBe(false);
  });
  it('scopes managers, quality, branch coordinators, logistics and assigned technicians', () => {
    expect(resolveDentalLabDirectOrderReadScope({ role: 'lab_manager', labId: 'lab-1', userId: 'u1' })).toEqual({ labId: 'lab-1' });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'qc_specialist', labId: 'lab-1', userId: 'u1' })).toEqual({ labId: 'lab-1' });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'branch_manager', labId: 'lab-1', userId: 'u1', branchIds: ['b1'] })).toEqual({ labId: 'lab-1', branchId: { in: ['b1'] } });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'courier', labId: 'lab-1', userId: 'u1', branchIds: ['b1'] })).toEqual({ labId: 'lab-1', branchId: { in: ['b1'] } });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'technician', labId: 'lab-1', userId: 't1' })).toEqual({ labId: 'lab-1', assignedTechnicianId: 't1' });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'technician', labId: 'lab-1', userId: '' })).toBeNull();
    expect(resolveDentalLabDirectOrderReadScope({ role: 'finance', labId: 'lab-1', userId: 'f1' })).toBeNull();
  });
  it('authorizes only role-appropriate transitions', () => {
    expect(canChangeDentalLabDirectOrderStatus({ role: 'lab_manager', userId: 'm1', fromStatus: 'accepted', toStatus: 'in_progress' })).toBe(true);
    expect(canChangeDentalLabDirectOrderStatus({ role: 'technician', userId: 't1', assignedTechnicianId: 't1', fromStatus: 'in_progress', toStatus: 'qc' })).toBe(true);
    expect(canChangeDentalLabDirectOrderStatus({ role: 'technician', userId: 't2', assignedTechnicianId: 't1', fromStatus: 'in_progress', toStatus: 'qc' })).toBe(false);
    expect(canChangeDentalLabDirectOrderStatus({ role: 'qc_specialist', userId: 'q1', fromStatus: 'qc', toStatus: 'ready' })).toBe(true);
    expect(canChangeDentalLabDirectOrderStatus({ role: 'coordinator', userId: 'c1', fromStatus: 'accepted', toStatus: 'in_progress' })).toBe(true);
    expect(canChangeDentalLabDirectOrderStatus({ role: 'finance', userId: 'f1', fromStatus: 'accepted', toStatus: 'in_progress' })).toBe(false);
  });
});
