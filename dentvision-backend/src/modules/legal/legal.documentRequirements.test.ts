import { describe, expect, it } from 'vitest';
import { requiredLegalDocumentTypes } from './legal.service.js';

describe('requiredLegalDocumentTypes', () => {
  it.each([
    ['CLINIC', ['CLINIC_AGREEMENT', 'NDA', 'DPA']],
    ['CORPORATE', ['CLINIC_AGREEMENT', 'NDA']],
    ['DIAGNOSTIC_CENTER', ['DIAGNOSTICS_AGREEMENT', 'NDA']],
    ['LABORATORY', ['LABORATORY_AGREEMENT', 'NDA']],
    ['DENTAL_LAB', ['LABORATORY_AGREEMENT', 'NDA']],
    ['SUPPLIER', ['SUPPLIER_AGREEMENT', 'NDA']],
    ['EDUCATION_CENTER', ['ACADEMY_AGREEMENT', 'NDA']],
    ['ACADEMY', ['ACADEMY_AGREEMENT', 'NDA']],
  ])('returns the complete required template list for %s', (type, expected) => {
    expect(requiredLegalDocumentTypes(type)).toEqual(expected);
  });

  it('does not silently map unsupported organization types to a clinic agreement', () => {
    expect(requiredLegalDocumentTypes('EMPLOYER')).toEqual([]);
    expect(requiredLegalDocumentTypes('PARTNER')).toEqual([]);
    expect(requiredLegalDocumentTypes('UNKNOWN')).toEqual([]);
  });
});
