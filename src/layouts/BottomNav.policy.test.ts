import { describe, expect, it } from 'vitest';
import { resolveBottomNavWorkspaceHomePath, resolveBottomNavWorkspaceLabel, shouldShowBottomNavDiagnosticsShortcut, shouldShowClinicWorkspaceTab, shouldShowDiagnosticWorkspaceTab } from './BottomNav';
import { getPersonalWorkspaceHomeTarget } from '@/lib/workspaceNavigation';

describe('resolveBottomNavWorkspaceLabel', () => {
  it.each([
    ['CLINIC', 'clinic.doctor'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_owner'],
    ['LABORATORY', 'medical_lab_technician'],
    ['LABORATORY', 'dental_technician'],
    ['SUPPLIER', 'supplier.manager'],
    ['LECTURER', 'lecturer.owner'],
    ['ACADEMY', 'academy.owner'],
    ['EMPLOYER', 'employer.recruiter'],
    ['PARTNER', 'partner.manager'],
  ])('uses the same clear mobile destination for %s / %s', (scope, role) => {
    expect(resolveBottomNavWorkspaceLabel(scope, role)).toBe('Кабинет');
  });

  it('keeps the mobile destination understandable for an unknown context', () => {
    expect(resolveBottomNavWorkspaceLabel('UNKNOWN')).toBe('Кабинет');
  });
});
describe('resolveBottomNavWorkspaceHomePath', () => {
  it('returns the active supplier cabinet instead of the clinic workspace', () => {
    expect(resolveBottomNavWorkspaceHomePath({
      scopeType: 'SUPPLIER', roleKey: 'supplier.manager',
    })).toBe('/supplier');
  });

  it('returns the dental-lab QC specialist to the quality queue', () => {
    expect(resolveBottomNavWorkspaceHomePath({
      scopeType: 'LABORATORY', roleKey: 'qc_specialist',
    })).toBe('/diagnostics/lab?workspace=dental-lab&tab=quality');
  });

  it('returns diagnostic finance staff to settlements, not the clinical cashier queue', () => {
    expect(resolveBottomNavWorkspaceHomePath({
      scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'diagnostic_finance',
    })).toBe('/diagnostics/center?tab=finance');
  });

  it('returns medical-lab finance staff to the finance tab', () => {
    expect(resolveBottomNavWorkspaceHomePath({
      scopeType: 'LABORATORY', roleKey: 'medical_lab_finance',
    })).toBe('/diagnostics/lab?workspace=medical-lab&tab=finance');
  });

  it('returns a clinic cashier to the cashier when the active IAM pages allow it', () => {
    expect(resolveBottomNavWorkspaceHomePath({
      scopeType: 'CLINIC', roleKey: 'clinic.cashier',
    }, ['cashier', 'billing'])).toBe('/crm/cashier');
  });

  it('returns a clinic accountant to the finance ledger instead of the cashier', () => {
    expect(resolveBottomNavWorkspaceHomePath({
      scopeType: 'CLINIC', roleKey: 'clinic.accountant',
    }, ['analytics', 'finance', 'cashier', 'pricelist'])).toBe('/crm/finance');
  });

  it('does not invent a destination when no active workspace is selected', () => {
    expect(resolveBottomNavWorkspaceHomePath(null, ['schedule'])).toBeNull();
  });
});



describe('shouldShowDiagnosticWorkspaceTab', () => {
  it('hides diagnostics until a multi-organization user selects an active workspace', () => {
    expect(shouldShowDiagnosticWorkspaceTab(true, false, true, false, true)).toBe(false);
  });

  it('does not leak a diagnostic shortcut into a selected supplier cabinet', () => {
    expect(shouldShowDiagnosticWorkspaceTab(true, false, false, true, true)).toBe(false);
  });

  it('shows diagnostics alongside the clinic cabinet only when IAM permits it', () => {
    expect(shouldShowDiagnosticWorkspaceTab(true, false, false, false, true)).toBe(true);
    expect(shouldShowDiagnosticWorkspaceTab(true, false, false, false, false)).toBe(false);
  });

  it('hides protected diagnostics from anonymous and guest navigation', () => {
    expect(shouldShowDiagnosticWorkspaceTab(false, false, false, false, true)).toBe(false);
    expect(shouldShowDiagnosticWorkspaceTab(true, true, false, false, true)).toBe(false);
  });
});

describe('shouldShowClinicWorkspaceTab', () => {
  it('keeps the clinic demo entry available to unauthenticated visitors', () => {
    expect(shouldShowClinicWorkspaceTab(false, false, false)).toBe(true);
  });

  it('keeps the demo entry available in guest mode', () => {
    expect(shouldShowClinicWorkspaceTab(true, true, false)).toBe(true);
  });

  it('shows CRM to authenticated users only after selecting a clinic workspace with schedule access', () => {
    expect(shouldShowClinicWorkspaceTab(true, false, true, true)).toBe(true)
    expect(shouldShowClinicWorkspaceTab(true, false, true, false)).toBe(false)
  });

  it('hides CRM from the patient context without schedule permission', () => {
    expect(shouldShowClinicWorkspaceTab(true, false, false)).toBe(false);
  });

  it('hides CRM from the student context without schedule permission', () => {
    expect(shouldShowClinicWorkspaceTab(true, false, false)).toBe(false);
  });

  it('hides CRM when stale global schedule permission exists but no clinic is active', () => {
    expect(shouldShowClinicWorkspaceTab(true, false, true, false)).toBe(false)
  })

  it('hides CRM from support and partner contexts without schedule permission', () => {
    expect(shouldShowClinicWorkspaceTab(true, false, false)).toBe(false);
  });
});


describe('personal mobile cabinet destinations', () => {
  it.each([
    ['patient', '/patient-portal'],
    ['student', '/school'],
    ['support', '/help?view=queue'],
    ['superadmin', '/admin'],
    ['job_seeker', '/career'],
    ['user', '/shop'],
    ['verified', '/shop'],
    ['buyer', '/shop'],
  ])('returns %s users to their personal workspace', (role, path) => {
    expect(getPersonalWorkspaceHomeTarget({ role })?.path).toBe(path)
  })
})


describe('bottom navigation destination deduplication', () => {
  it('hides the global diagnostics shortcut while diagnostics section navigation is active', () => {
    expect(shouldShowBottomNavDiagnosticsShortcut('/diagnostics')).toBe(false);
    expect(shouldShowBottomNavDiagnosticsShortcut('/diagnostics/referrals')).toBe(false);
    expect(shouldShowBottomNavDiagnosticsShortcut('/diagnostics/lab?workspace=medical-lab')).toBe(false);
  });

  it('keeps the diagnostics shortcut available from other workspaces', () => {
    expect(shouldShowBottomNavDiagnosticsShortcut('/crm/patients')).toBe(true);
    expect(shouldShowBottomNavDiagnosticsShortcut('/shop')).toBe(true);
    expect(shouldShowBottomNavDiagnosticsShortcut('/diagnostics-public')).toBe(true);
  });
});
