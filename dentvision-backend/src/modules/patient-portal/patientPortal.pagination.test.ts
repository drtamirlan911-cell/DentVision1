import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  appointmentFindMany,
  treatmentPlanReleaseFindMany,
  patientFindUnique,
  visitFindMany,
  userFindMany,
  invoiceFindMany,
  invoiceAggregate,
  documentFindMany,
  referralFindMany,
} = vi.hoisted(() => ({
  appointmentFindMany: vi.fn(),
  treatmentPlanReleaseFindMany: vi.fn(),
  patientFindUnique: vi.fn(),
  visitFindMany: vi.fn(),
  userFindMany: vi.fn(),
  invoiceFindMany: vi.fn(),
  invoiceAggregate: vi.fn(),
  documentFindMany: vi.fn(),
  referralFindMany: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  default: {
    appointment: { findMany: appointmentFindMany },
    treatmentPlanRelease: { findMany: treatmentPlanReleaseFindMany },
    patient: { findUnique: patientFindUnique },
    visit: { findMany: visitFindMany },
    user: { findMany: userFindMany },
    invoice: { findMany: invoiceFindMany, aggregate: invoiceAggregate },
    document: { findMany: documentFindMany },
    referral: { findMany: referralFindMany },
  },
}));

import {
  getAppointments,
  getTreatmentPlans,
  getVisits,
  getInvoices,
  getDocuments,
  getDiagnostics,
} from './patientPortal.service.js';

describe('patient portal history pagination', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appointmentFindMany.mockResolvedValue([]);
    treatmentPlanReleaseFindMany.mockResolvedValue([]);
    patientFindUnique.mockResolvedValue({ clinic: { id: 'clinic-1', name: 'Clinic' } });
    visitFindMany.mockResolvedValue([]);
    userFindMany.mockResolvedValue([]);
    invoiceFindMany.mockResolvedValue([]);
    invoiceAggregate.mockImplementation(async ({ where }: any) => {
      if (where.status === 'paid') return { _sum: { amount: 300 } };
      if (where.status === 'partial') return { _sum: { paidAmount: 40 } };
      return { _sum: { amount: 1000 } };
    });
    documentFindMany.mockResolvedValue([]);
    referralFindMany.mockResolvedValue([]);
  });

  it('caps appointment page size and clamps negative offsets', async () => {
    await getAppointments('patient-1', { limit: 500, offset: -5 });
    expect(appointmentFindMany.mock.calls[0][0]).toMatchObject({
      where: { patientId: 'patient-1' },
      take: 100,
      skip: 0,
    });
  });

  it('pages published treatment plans without exposing drafts or expired releases', async () => {
    await getTreatmentPlans('patient-1', { limit: 25, offset: 75 });
    expect(treatmentPlanReleaseFindMany.mock.calls[0][0]).toMatchObject({
      where: {
        patientId: 'patient-1',
        status: 'approved',
        publishedAt: { not: null },
      },
      take: 25,
      skip: 75,
    });
    expect(treatmentPlanReleaseFindMany.mock.calls[0][0].where.OR).toEqual([
      { expiresAt: null },
      { expiresAt: { gt: expect.any(Date) } },
    ]);
  });

  it('paginates visits while keeping the patient and soft-delete scope', async () => {
    await getVisits('patient-1', { limit: 30, offset: 60 });
    expect(visitFindMany.mock.calls[0][0]).toMatchObject({
      where: { patientId: 'patient-1', deletedAt: null },
      take: 30,
      skip: 60,
    });
  });

  it('paginates invoices but calculates totals across the complete patient ledger', async () => {
    const result = await getInvoices('patient-1', { limit: 20, offset: 40 });
    expect(invoiceFindMany.mock.calls[0][0]).toMatchObject({
      where: { patientId: 'patient-1' },
      take: 20,
      skip: 40,
    });
    expect(result.summary).toEqual({ total: 1000, paid: 340, unpaid: 660 });
  });

  it('paginates documents and diagnostic referrals by the authenticated patient id', async () => {
    await getDocuments('patient-1', { limit: 10, offset: 30 });
    await getDiagnostics('patient-1', { limit: 15, offset: 45 });
    expect(documentFindMany.mock.calls[0][0]).toMatchObject({
      where: { patientId: 'patient-1' },
      take: 10,
      skip: 30,
    });
    expect(referralFindMany.mock.calls[0][0]).toMatchObject({
      where: { patientId: 'patient-1' },
      take: 15,
      skip: 45,
    });
  });
});
