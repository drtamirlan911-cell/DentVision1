import { describe, expect, it } from 'vitest';
import { dentalLabInquiryBranchScope } from './labPlatform.authorization.js';
describe('dental-lab commercial inquiry access', () => {
  it('restricts commercial intake to managers', () => {
    expect(dentalLabInquiryBranchScope({ role: 'technician', branchIds: ['branch-1'] })).toBeNull();
    expect(dentalLabInquiryBranchScope({ role: 'lab_finance', branchIds: ['branch-1'] })).toBeNull();
  });
  it('keeps owner and director access organization-wide', () => {
    expect(dentalLabInquiryBranchScope({ role: 'owner', branchIds: ['branch-1'] })).toEqual({});
    expect(dentalLabInquiryBranchScope({ role: 'director', branchIds: [] })).toEqual({});
  });
  it('restricts branch managers to assigned branches and fails closed without a branch scope', () => {
    expect(dentalLabInquiryBranchScope({ role: 'manager', branchIds: ['branch-1', 'branch-2'] })).toEqual({ branchId: { in: ['branch-1', 'branch-2'] } });
    expect(dentalLabInquiryBranchScope({ role: 'manager', branchIds: [] })).toBeNull();
  });
});