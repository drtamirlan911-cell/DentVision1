import { beforeEach, describe, expect, it, vi } from 'vitest';

const { patientFindUnique, visitFindMany, userFindMany, invoiceFindMany, invoiceAggregate } = vi.hoisted(() => ({
  patientFindUnique: vi.fn(),
  visitFindMany: vi.fn(),
  userFindMany: vi.fn(),
  invoiceFindMany: vi.fn(),
  invoiceAggregate: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  default: {
    patient: { findUnique: patientFindUnique },
    visit: { findMany: visitFindMany },
    user: { findMany: userFindMany },
    invoice: { findMany: invoiceFindMany, aggregate: invoiceAggregate },
  },
}));

import { getInvoices, getVisits } from './patientPortal.service.js';

describe('patient portal visit history', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    patientFindUnique.mockResolvedValue({ clinic: { id: 'clinic-1', name: 'DentVision' } });
    visitFindMany.mockResolvedValue([{
      id: 'visit-1',
      date: new Date('2026-12-01T10:00:00.000Z'),
      diagnosis: 'K02.1',
      complaints: 'Боль при жевании',
      anamnesis: 'Беспокоит три дня',
      treatment: { type: 'procedure', serviceName: 'Лечение кариеса' },
      doctorId: 'doctor-1',
      notes: 'INTERNAL_NOTE_DO_NOT_EXPOSE',
    }]);
    userFindMany.mockResolvedValue([{ id: 'doctor-1', firstName: 'Иван', lastName: 'Иванов' }]);
    invoiceFindMany.mockResolvedValue([]);
    invoiceAggregate.mockResolvedValue({ _sum: { amount: 0, paidAmount: 0 } });
  });

  it('returns the clinical visit fields used by the patient portal', async () => {
    const visits = await getVisits('patient-1');
    expect(visits[0]).toMatchObject({
      diagnosis: 'K02.1',
      complaints: 'Боль при жевании',
      anamnesis: 'Беспокоит три дня',
      treatment: { type: 'procedure', serviceName: 'Лечение кариеса' },
      doctor: { firstName: 'Иван', lastName: 'Иванов' },
      clinic: { id: 'clinic-1', name: 'DentVision' },
    });
    expect(visits[0]).not.toHaveProperty('notes');
  });

  it('does not select internal notes for patient-facing output', async () => {
    await getVisits('patient-1');
    expect(visitFindMany.mock.calls[0][0].where).toMatchObject({ patientId: 'patient-1', deletedAt: null });
    const selection = visitFindMany.mock.calls[0][0].select;
    expect(selection).not.toHaveProperty('notes');
    expect(selection).toMatchObject({
      complaints: true,
      anamnesis: true,
      treatment: true,
    });
  });

  it('returns older visits through bounded offset pagination', async () => {
    await getVisits('patient-1', { limit: 25, offset: 50 });
    expect(visitFindMany.mock.calls[0][0]).toMatchObject({
      where: { patientId: 'patient-1', deletedAt: null },
      take: 25,
      skip: 50,
    });
  });


  it('calculates balances across all invoices, including partial payments, not just the latest 50', async () => {
    invoiceFindMany.mockResolvedValueOnce([{ id: 'invoice-1', amount: 50000, status: 'partial' }]);
    invoiceAggregate
      .mockResolvedValueOnce({ _sum: { amount: 270000 } })
      .mockResolvedValueOnce({ _sum: { amount: 100000 } })
      .mockResolvedValueOnce({ _sum: { paidAmount: 20000 } });

    const result = await getInvoices('patient-1');

    expect(invoiceFindMany.mock.calls[0][0].take).toBe(50);
    expect(result.summary).toEqual({ total: 270000, paid: 120000, unpaid: 150000 });
    expect(invoiceAggregate).toHaveBeenCalledTimes(3);
    expect(invoiceAggregate.mock.calls[0][0].where).toMatchObject({
      patientId: 'patient-1',
      status: { in: ['paid', 'unpaid', 'partial', 'pending', 'overdue'] },
    });
    expect(invoiceAggregate.mock.calls[1][0].where).toEqual({ patientId: 'patient-1', status: 'paid' });
    expect(invoiceAggregate.mock.calls[2][0].where).toEqual({ patientId: 'patient-1', status: 'partial' });
  });

});
