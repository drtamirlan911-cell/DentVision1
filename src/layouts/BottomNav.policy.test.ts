import { describe, expect, it } from 'vitest';
import { resolveBottomNavWorkspaceHomePath, resolveBottomNavWorkspaceLabel, shouldShowBottomNavMarketTab, shouldShowClinicWorkspaceTab, shouldShowDiagnosticWorkspaceTab } from './BottomNav';
import { getPersonalWorkspaceHomeTarget } from '@/lib/workspaceNavigation';

describe('resolveBottomNavWorkspaceLabel', () => {
  it.each([
    ['CLINIC', 'clinic.doctor', 'Стоматология'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_owner', 'Диагностика'],
    ['LABORATORY', 'medical_lab_technician', 'Мед. лаб.'],
    ['LABORATORY', 'dental_technician', 'Зуб. лаб.'],
    ['SUPPLIER', 'supplier.manager', 'Поставщик'],
    ['LECTURER', 'lecturer.owner', 'Препод.'],
    ['ACADEMY', 'academy.owner', 'Академия'],
    ['EMPLOYER', 'employer.recruiter', 'Найм'],
    ['PARTNER', 'partner.manager', 'Партнёр'],
  ])('labels %s / %s as %s', (scope, role, expected) => {
    expect(resolveBottomNavWorkspaceLabel(scope, role, 'Стоматология')).toBe(expected);
  });

  it('uses a neutral fallback only for unknown contexts', () => {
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

  it('returns diagnostic finance staff to settlements, not the cashier collection queue', () => {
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

describe('shouldShowBottomNavMarketTab', () => {
  it('keeps direct marketplace access available to guests and unauthenticated visitors', () => {
    expect(shouldShowBottomNavMarketTab(false, false)).toBe(true);
    expect(shouldShowBottomNavMarketTab(true, true)).toBe(true);
  });

  it('moves marketplace out of primary mobile navigation after sign-in', () => {
    expect(shouldShowBottomNavMarketTab(true, false)).toBe(false);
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
  ])('returns %s users to their personal workspace', (role, path) => {
    expect(getPersonalWorkspaceHomeTarget({ role })?.path).toBe(path)
  })
})
