import { describe, expect, it } from 'vitest';
import {
  isDentalLabInquiryTransitionAllowed,
  isPublishedDentalLabSettings,
  normalizeDentalLabPublicPhone,
  parsePublicDentalLabInquiry,
  resolvePublicDentalLabBranch,
} from './dentalLabPublicIntake.js';
const published = {
  laboratoryType: 'DENTAL_LAB', selfServiceType: 'dental_lab',
  lifecycle: 'ACTIVE_VERIFIED', verification: 'APPROVED', ecosystemVisible: true,
  legal: { status: 'DOCUMENTS_READY', ownerSigned: true, platformSigned: true, partnerId: 'legal-partner-1' },
};
describe('public dental-lab acquisition policy', () => {
  it('publishes only verified, active and legally ready dental laboratories', () => {
    expect(isPublishedDentalLabSettings(published)).toBe(true);
    expect(isPublishedDentalLabSettings({ ...published, lifecycle: 'PENDING_VERIFICATION' })).toBe(false);
    expect(isPublishedDentalLabSettings({ ...published, lifecycle: 'ACTIVE' })).toBe(false);
    expect(isPublishedDentalLabSettings({ ...published, verification: 'VERIFIED' })).toBe(false);
    expect(isPublishedDentalLabSettings({ ...published, verification: 'OWNER_SIGNED' })).toBe(false);
    expect(isPublishedDentalLabSettings({ ...published, ecosystemVisible: false })).toBe(false);
    expect(isPublishedDentalLabSettings({ ...published, legal: { ...published.legal, ownerSigned: false } })).toBe(false);
    expect(isPublishedDentalLabSettings({ ...published, legal: { ...published.legal, platformSigned: false } })).toBe(false);
    expect(isPublishedDentalLabSettings({ laboratoryType: 'MEDICAL_LAB', selfServiceType: 'medical_lab' })).toBe(false);
  });
  it('normalizes public contact phones', () => {
    expect(normalizeDentalLabPublicPhone('+7 (701) 234-56-78')).toBe('77012345678');
    expect(normalizeDentalLabPublicPhone('123')).toBeNull();
    expect(normalizeDentalLabPublicPhone('letters only')).toBeNull();
  });
  it('resolves branch scope and fails closed for ambiguous multi-branch labs', () => {
    expect(resolvePublicDentalLabBranch([])).toEqual({ ok: true, branchId: null });
    expect(resolvePublicDentalLabBranch([{ id: 'one' }])).toEqual({ ok: true, branchId: 'one' });
    expect(resolvePublicDentalLabBranch([{ id: 'one' }, { id: 'two', isDefault: true }])).toEqual({ ok: true, branchId: 'two' });
    expect(resolvePublicDentalLabBranch([{ id: 'one' }, { id: 'two' }])).toEqual({ ok: false, reason: 'branch_required' });
    expect(resolvePublicDentalLabBranch([{ id: 'one' }, { id: 'two' }], 'missing')).toEqual({ ok: false, reason: 'branch_unavailable' });
    expect(resolvePublicDentalLabBranch([{ id: 'one', active: false }], 'one')).toEqual({ ok: false, reason: 'branch_unavailable' });
  });
  it('accepts a B2B enquiry with consent and no patient data', () => {
    expect(parsePublicDentalLabInquiry({
      practiceName: 'Smile Practice', contactName: 'A. Dentist', contactPhone: '+7 (701) 234-56-78',
      contactEmail: 'owner@example.kz', doctorName: 'Dr A', serviceId: 'service-1',
      requestedMaterial: 'Zirconia', quantity: 2, requestedDueDate: '2027-01-25',
      specification: 'Two zirconia crowns; confirm shade and occlusion with the practice.',
      privacyNoticeAccepted: true,
    })).toMatchObject({ practiceName: 'Smile Practice', contactPhone: '77012345678', quantity: 2, serviceId: 'service-1' });
  });
  it('rejects patient fields, missing consent and malformed inputs', () => {
    const base = { practiceName: 'Smile Practice', contactName: 'A. Dentist', contactPhone: '77012345678', specification: 'Need a zirconia crown.', privacyNoticeAccepted: true };
    expect(parsePublicDentalLabInquiry({ ...base, privacyNoticeAccepted: false })).toBeNull();
    expect(parsePublicDentalLabInquiry({ ...base, patientName: 'Patient Name' })).toBeNull();
    expect(parsePublicDentalLabInquiry({ ...base, contactPhone: '123' })).toBeNull();
    expect(parsePublicDentalLabInquiry({ ...base, quantity: 501 })).toBeNull();
    expect(parsePublicDentalLabInquiry({ ...base, requestedDueDate: '2027-02-30' })).toBeNull();
    expect(parsePublicDentalLabInquiry({ ...base, specification: 'x' })).toBeNull();
  });
  it('keeps quotation handling separate from order conversion', () => {
    expect(isDentalLabInquiryTransitionAllowed('new', 'contacted')).toBe(true);
    expect(isDentalLabInquiryTransitionAllowed('contacted', 'quoted')).toBe(true);
    expect(isDentalLabInquiryTransitionAllowed('new', 'quoted')).toBe(false);
    expect(isDentalLabInquiryTransitionAllowed('quoted', 'accepted')).toBe(true);
    expect(isDentalLabInquiryTransitionAllowed('accepted', 'quoted')).toBe(false);
    expect(isDentalLabInquiryTransitionAllowed('declined', 'contacted')).toBe(false);
  });
});