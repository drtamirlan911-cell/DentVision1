import { describe, expect, it } from 'vitest';
import { getChangedSupplierIdentityFields } from './supplierProfilePolicy.js';

const current = {
  name: 'Dental Supply LLP',
  bin: '123456789012',
  legalAddress: 'Almaty, Abay 1',
  contactPerson: 'Ivan Ivanov',
};

describe('supplier legal identity edit policy', () => {
  it('does not treat an unchanged profile submit as a legal identity change', () => {
    expect(getChangedSupplierIdentityFields(current, {
      name: ' Dental Supply LLP ',
      bin: '123 456 789 012',
      legalAddress: 'Almaty, Abay 1',
      contactPerson: 'Ivan Ivanov',
    })).toEqual([]);
  });

  it('returns only identity fields that are actually changed', () => {
    expect(getChangedSupplierIdentityFields(current, {
      phone: '+77000000000',
      name: 'New Supplier LLP',
      legalAddress: 'Astana, New Street 2',
    })).toEqual(['name', 'legalAddress']);
  });

  it('treats an explicit null/empty optional legal field as a change when it clears existing data', () => {
    expect(getChangedSupplierIdentityFields(current, { bin: null })).toEqual(['bin']);
    expect(getChangedSupplierIdentityFields(current, { contactPerson: '' })).toEqual(['contactPerson']);
  });
});
