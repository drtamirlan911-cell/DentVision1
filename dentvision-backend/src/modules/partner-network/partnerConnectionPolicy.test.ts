import { describe, expect, it } from 'vitest';
import {
  canTransitionPartnerConnection,
  isSupportedPartnerPair,
  normalizePartnerPair,
  parsePartnerConnectionScopes,
} from './partnerConnectionPolicy.js';

describe('partner connection policy', () => {
  it('allows only clinic to diagnostic centre/laboratory relationships', () => {
    expect(isSupportedPartnerPair('CLINIC', 'DIAGNOSTIC_CENTER')).toBe(true);
    expect(isSupportedPartnerPair('LABORATORY', 'CLINIC')).toBe(true);
    expect(isSupportedPartnerPair('CLINIC', 'SUPPLIER_COMPANY')).toBe(false);
    expect(isSupportedPartnerPair('LABORATORY', 'DIAGNOSTIC_CENTER')).toBe(false);
  });

  it('normalizes pair identity independently of invitation direction', () => {
    expect(normalizePartnerPair('lab-org', 'LABORATORY', 'clinic-org', 'CLINIC')).toEqual({
      clinicOrganizationId: 'clinic-org',
      partnerOrganizationId: 'lab-org',
    });
    expect(normalizePartnerPair('clinic-org', 'CLINIC', 'clinic-2', 'CLINIC')).toBeNull();
  });

  it('permits only active↔paused and active/paused→terminated transitions', () => {
    expect(canTransitionPartnerConnection('ACTIVE', 'PAUSED')).toBe(true);
    expect(canTransitionPartnerConnection('PAUSED', 'ACTIVE')).toBe(true);
    expect(canTransitionPartnerConnection('PAUSED', 'TERMINATED')).toBe(true);
    expect(canTransitionPartnerConnection('TERMINATED', 'ACTIVE')).toBe(false);
    expect(canTransitionPartnerConnection('REQUESTED', 'ACTIVE')).toBe(false);
  });

  it('validates scopes and normalizes duplicate service categories', () => {
    const parsed = parsePartnerConnectionScopes([{
      clinicBranchId: 'clinic-branch-1',
      partnerWorkLocationId: 'partner-location-1',
      serviceCategories: ['CBCT', ' CBCT ', 'OPG'],
    }]);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.scopes[0].serviceCategories).toEqual(['CBCT', 'OPG']);
  });

  it('rejects duplicate, malformed and unknown scope fields', () => {
    expect(parsePartnerConnectionScopes([
      { clinicBranchId: 'branch-1', serviceCategories: ['CBCT'] },
      { clinicBranchId: 'branch-1', serviceCategories: ['CBCT'] },
    ]).ok).toBe(false);
    expect(parsePartnerConnectionScopes([{ partnerWorkLocationId: 42 }]).ok).toBe(false);
    expect(parsePartnerConnectionScopes([{ unknownTenantId: 'foreign-org' }]).ok).toBe(false);
  });
});
