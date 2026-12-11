import { describe, expect, it } from 'vitest';
import {
  getSupplierVerificationStatusLabel,
  isSupplierVerificationApproved,
} from './supplierWorkspacePresentation';

describe('supplier verification status presentation', () => {
  it.each(['PENDING', 'pending', ' Pending '])('localizes pending status from %s', (status) => {
    expect(getSupplierVerificationStatusLabel(status)).toBe('На проверке');
    expect(isSupplierVerificationApproved(status)).toBe(false);
  });

  it.each([
    ['verified', 'Проверен'],
    ['OFFICIAL_PARTNER', 'Официальный партнёр'],
    ['documents_review', 'Проверка документов'],
    ['suspended', 'Приостановлен'],
  ])('maps %s to its Russian label', (status, label) => {
    expect(getSupplierVerificationStatusLabel(status)).toBe(label);
  });

  it('treats approval states case-insensitively', () => {
    expect(isSupplierVerificationApproved('verified')).toBe(true);
    expect(isSupplierVerificationApproved(' official_partner ')).toBe(true);
    expect(isSupplierVerificationApproved('pending')).toBe(false);
  });

  it('preserves unknown values and gives a fallback for missing status', () => {
    expect(getSupplierVerificationStatusLabel('custom-review')).toBe('custom-review');
    expect(getSupplierVerificationStatusLabel(null)).toBe('Статус не указан');
    expect(getSupplierVerificationStatusLabel('  ')).toBe('Статус не указан');
  });
});
