import { describe, expect, it } from 'vitest';
import { canChangeDentalLabDirectOrderStatus, canViewDentalLabDirectOrderCommercials, isDentalLabDirectOrderTransitionAllowed, projectDentalLabDirectOrderCommercialFields, projectDentalLabDirectOrderEventNote, resolveDentalLabDirectOrderReadScope } from './dentalLabDirectOrders.js';

describe('dental-lab direct B2B manufacturing lifecycle', () => {
  it('enforces the standalone order state machine', () => {
    expect(isDentalLabDirectOrderTransitionAllowed('accepted', 'in_progress')).toBe(true);
    expect(isDentalLabDirectOrderTransitionAllowed('in_progress', 'qc')).toBe(true);
    expect(isDentalLabDirectOrderTransitionAllowed('qc', 'ready')).toBe(true);
    expect(isDentalLabDirectOrderTransitionAllowed('ready', 'completed')).toBe(true);
    expect(isDentalLabDirectOrderTransitionAllowed('accepted', 'completed')).toBe(false);
    expect(isDentalLabDirectOrderTransitionAllowed('completed', 'in_progress')).toBe(false);
  });
  it('matches the real manager, QC, coordinator, logistics and technician role scopes', () => {
    expect(resolveDentalLabDirectOrderReadScope({ role: 'owner', labId: 'lab-1', userId: 'u1' })).toEqual({ labId: 'lab-1' });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'qc_specialist', labId: 'lab-1', userId: 'u1' })).toEqual({ labId: 'lab-1' });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'manager', labId: 'lab-1', userId: 'u1', branchIds: ['b1'] })).toEqual({ labId: 'lab-1', branchId: { in: ['b1'] } });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'lab_coordinator', labId: 'lab-1', userId: 'u1', branchIds: ['b1'] })).toEqual({ labId: 'lab-1', branchId: { in: ['b1'] } });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'courier', labId: 'lab-1', userId: 'u1', branchIds: ['b1'] })).toEqual({ labId: 'lab-1', branchId: { in: ['b1'] } });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'technician', labId: 'lab-1', userId: 't1' })).toEqual({ labId: 'lab-1', assignedTechnicianId: 't1' });
    expect(resolveDentalLabDirectOrderReadScope({ role: 'technician', labId: 'lab-1', userId: '' })).toBeNull();
    expect(resolveDentalLabDirectOrderReadScope({ role: 'finance', labId: 'lab-1', userId: 'f1' })).toBeNull();
  });
  it('keeps commercial and external-practice contact details within the manager boundary', () => {
    expect(canViewDentalLabDirectOrderCommercials('owner')).toBe(true);
    expect(canViewDentalLabDirectOrderCommercials('admin')).toBe(true);
    expect(canViewDentalLabDirectOrderCommercials('lab_manager')).toBe(true);
    for (const role of ['technician', 'lab_technician', 'qc_specialist', 'lab_coordinator', 'courier', 'finance']) {
      expect(canViewDentalLabDirectOrderCommercials(role)).toBe(false);
    }
  });

  it('does not expose arbitrary free-text workflow notes to non-manager roles', () => {
    expect(projectDentalLabDirectOrderEventNote('Commercial contact: +77000000000', 'lab_manager')).toBe('Commercial contact: +77000000000');
    for (const role of ['technician', 'qc_specialist', 'lab_coordinator', 'courier', 'finance', 'lab_finance']) {
      expect(projectDentalLabDirectOrderEventNote('Commercial contact: +77000000000', role)).toBeNull();
    }
  });

  it('redacts every commercial field from production and finance-only projections', () => {
    const order = {
      contactNameSnapshot: 'External contact',
      contactPhoneSnapshot: '+77000000000',
      contactEmailSnapshot: 'practice@example.test',
      doctorNameSnapshot: 'External dentist',
      acceptedAmountMinor: 125000n,
      quoteNoteSnapshot: 'Commercial terms',
      paymentStatus: 'unpaid',
    };
    expect(projectDentalLabDirectOrderCommercialFields(order, 'lab_manager')).toEqual({
      contactName: 'External contact',
      contactPhone: '+77000000000',
      contactEmail: 'practice@example.test',
      doctorName: 'External dentist',
      acceptedAmountMinor: '125000',
      quoteNote: 'Commercial terms',
      paymentStatus: 'unpaid',
      canViewCommercials: true,
      canViewFinancials: true,
    });
    for (const role of ['technician', 'qc_specialist', 'lab_coordinator', 'courier', 'finance', 'lab_finance']) {
      expect(projectDentalLabDirectOrderCommercialFields(order, role)).toEqual({
        contactName: null,
        contactPhone: null,
        contactEmail: null,
        doctorName: null,
        acceptedAmountMinor: null,
        quoteNote: null,
        paymentStatus: null,
        canViewCommercials: false,
        canViewFinancials: false,
      });
    }
  });
  it('honors personal billing.read DENY without hiding operational practice contact details', () => {
    const order = {
      contactNameSnapshot: 'External contact',
      contactPhoneSnapshot: '+77000000000',
      contactEmailSnapshot: 'practice@example.test',
      doctorNameSnapshot: 'External dentist',
      acceptedAmountMinor: 125000n,
      quoteNoteSnapshot: 'Commercial terms',
      paymentStatus: 'unpaid',
    };
    expect(projectDentalLabDirectOrderCommercialFields(order, 'lab_manager', false)).toEqual({
      contactName: 'External contact',
      contactPhone: '+77000000000',
      contactEmail: 'practice@example.test',
      doctorName: 'External dentist',
      acceptedAmountMinor: null,
      quoteNote: null,
      paymentStatus: null,
      canViewCommercials: true,
      canViewFinancials: false,
    });
    expect(projectDentalLabDirectOrderEventNote('Quoted amount and terms', 'lab_manager', false)).toBeNull();
    expect(projectDentalLabDirectOrderEventNote('Quoted amount and terms', 'lab_manager', true)).toBe('Quoted amount and terms');
  });

  it('authorizes only role-appropriate status transitions and assigned technicians', () => {
    expect(canChangeDentalLabDirectOrderStatus({ role: 'lab_manager', userId: 'm1', fromStatus: 'accepted', toStatus: 'in_progress' })).toBe(true);
    expect(canChangeDentalLabDirectOrderStatus({ role: 'technician', userId: 't1', assignedTechnicianId: 't1', fromStatus: 'in_progress', toStatus: 'qc' })).toBe(true);
    expect(canChangeDentalLabDirectOrderStatus({ role: 'technician', userId: 't2', assignedTechnicianId: 't1', fromStatus: 'in_progress', toStatus: 'qc' })).toBe(false);
    expect(canChangeDentalLabDirectOrderStatus({ role: 'qc_specialist', userId: 'q1', fromStatus: 'qc', toStatus: 'ready' })).toBe(true);
    expect(canChangeDentalLabDirectOrderStatus({ role: 'lab_coordinator', userId: 'c1', fromStatus: 'accepted', toStatus: 'in_progress' })).toBe(true);
    expect(canChangeDentalLabDirectOrderStatus({ role: 'finance', userId: 'f1', fromStatus: 'accepted', toStatus: 'in_progress' })).toBe(false);
  });
});
