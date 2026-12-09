import { describe, expect, it } from 'vitest';
import {
  canShowDiagnosticsNavigationItem,
  canAccessDiagnosticsWorkspaceShell,
  isDiagnosticsNavigationActive,
  resolveDiagnosticsWorkspaceNavigationLabel,
  type DiagnosticsNavigationItem,
} from './diagnosticsNavigation';
const items: DiagnosticsNavigationItem[] = [
  {id:'dashboard'},{id:'referrals'},{id:'cashier'},{id:'center-dashboard',orgType:'DIAGNOSTIC_CENTER'},
  {id:'lab-dashboard',orgType:'LABORATORY'},{id:'settlements',orgType:'PARTNER_FINANCE'},
  {id:'centers'},{id:'laboratories'},{id:'patients'},{id:'results'},{id:'calendar'},
  {id:'statistics'},{id:'settings'},{id:'register'},{id:'registrations',platformRole:'superadmin'},
];
const visible=(scopeType:string,permissions:string[],platformRole?:string)=>items
  .filter(item=>canShowDiagnosticsNavigationItem(item,{scopeType,permissions,platformRole}))
  .map(item=>item.id);
describe('diagnostics secondary navigation permission policy',()=>{
  it('keeps diagnostic-center finance on settlements and analytics, not clinical work queues',()=>{
    const ids=visible('DIAGNOSTIC_CENTER',['billing.read','billing.manage','analytics.read']);
    expect(ids).toContain('settlements');expect(ids).toContain('statistics');
    for(const id of ['cashier','center-dashboard','results','calendar','referrals','settings','centers','laboratories','register'])expect(ids).not.toContain(id);
  });
  it('keeps medical-laboratory finance on scoped finance and analytics only',()=>{
    const ids=visible('MEDICAL_LABORATORY',['billing.read','billing.manage','analytics.read']);
    expect(ids).toContain('settlements');expect(ids).toContain('statistics');
    for(const id of ['lab-dashboard','referrals','results','calendar','settings'])expect(ids).not.toContain(id);
  });
  it('keeps dental-laboratory finance on settlements and analytics only',()=>{
    const ids=visible('DENTAL_LABORATORY',['billing.read','billing.manage','analytics.read']);
    expect(ids).toContain('settlements');
    expect(ids).toContain('statistics');
    for(const id of ['lab-dashboard','referrals','results','calendar','settings'])expect(ids).not.toContain(id);
  });
  it('shows operational diagnostic-center work to an authorized operator',()=>{
    const ids=visible('DIAGNOSTIC_CENTER',['diagnostics.read','diagnostics.write','billing.manage']);
    for(const id of ['center-dashboard','dashboard','referrals','patients','results','calendar','cashier'])expect(ids).toContain(id);
    expect(ids).not.toContain('settlements');expect(ids).not.toContain('statistics');
  });
  it('shows medical-lab workflows only with the laboratory read capability',()=>{
    const ids=visible('MEDICAL_LABORATORY',['lab.read','lab.write']);
    for(const id of ['lab-dashboard','dashboard','referrals','patients','results','calendar'])expect(ids).toContain(id);
    expect(ids).not.toContain('settlements');expect(ids).not.toContain('statistics');
  });
  it('does not expose diagnostic work queues to a clinic finance-only role',()=>{
    const ids=visible('CLINIC',['billing.read','billing.manage','analytics.read']);
    expect(ids).not.toContain('statistics');
    for(const id of ['cashier','dashboard','referrals','results','calendar','settings'])expect(ids).not.toContain(id);
  });
  it('shows clinic diagnostic statistics only with both analytics and diagnostics read permissions',()=>{
    expect(visible('CLINIC',['analytics.read','diagnostics.read'])).toContain('statistics');
    expect(visible('CLINIC',['analytics.read'])).not.toContain('statistics');
  });
  it('does not infer diagnostic access from generic patient reads for a clinic cashier',()=>{
    const ids=visible('CLINIC',['patients.read','appointments.read','billing.read','billing.manage']);
    for(const id of ['dashboard','referrals','patients','results','calendar','settings','centers','laboratories','register'])expect(ids).not.toContain(id);
  });
  it('shows clinic diagnostic settings only to a clinic manager with settings.manage',()=>{
    expect(visible('CLINIC',['diagnostics.read','settings.manage'])).toContain('settings');
    expect(visible('CLINIC',['diagnostics.read'])).not.toContain('settings');
  });
  it('keeps the platform registration queue exclusive to superadmin',()=>{
    expect(visible('',[],'support')).not.toContain('registrations');
    expect(visible('',[],'superadmin')).toContain('registrations');
  });
  it('hides all scoped operational links when no relevant read permission exists',()=>{
    expect(visible('DIAGNOSTIC_CENTER',['billing.write'])).toEqual([]);
  });
});



describe('diagnostics primary navigation clarity', () => {
  it('marks only the exact overview route as active', () => {
    expect(isDiagnosticsNavigationActive('/diagnostics', '/diagnostics')).toBe(true);
    expect(isDiagnosticsNavigationActive('/diagnostics/referrals', '/diagnostics')).toBe(false);
    expect(isDiagnosticsNavigationActive('/diagnostics/center', '/diagnostics')).toBe(false);
  });

  it('uses the canonical workspace routes and avoids matching similarly named routes', () => {
    expect(isDiagnosticsNavigationActive('/diagnostics/center', '/diagnostics/center')).toBe(true);
    expect(isDiagnosticsNavigationActive('/diagnostics/center/results', '/diagnostics/center')).toBe(true);
    expect(isDiagnosticsNavigationActive('/diagnostics/lab', '/diagnostics/lab')).toBe(true);
    expect(isDiagnosticsNavigationActive('/diagnostics/labs', '/diagnostics/lab')).toBe(false);
  });

  it("labels the main workspace entry with the active organization's real next task", () => {
    expect(resolveDiagnosticsWorkspaceNavigationLabel('center-dashboard', 'Рабочая очередь', 'Центр'))
      .toBe('Рабочая очередь');
    expect(resolveDiagnosticsWorkspaceNavigationLabel('lab-dashboard', 'Заказы и образцы', 'Лаборатория'))
      .toBe('Заказы и образцы');
    expect(resolveDiagnosticsWorkspaceNavigationLabel('results', 'Рабочая очередь', 'Результаты'))
      .toBe('Результаты');
  });
});


describe('diagnostics workspace shell access follows the active scoped membership', () => {
  it('allows a diagnostic-centre member with diagnostics.read when the generic page list is stale or narrower', () => {
    expect(canAccessDiagnosticsWorkspaceShell({
      scopeType: 'DIAGNOSTIC_CENTER',
      hasPageAccess: false,
      permissions: ['diagnostics.read'],
    })).toBe(true);
    expect(canAccessDiagnosticsWorkspaceShell({
      scopeType: 'DIAGNOSTIC_CENTER',
      hasPageAccess: false,
      permissions: ['billing.read', 'analytics.read'],
    })).toBe(true);
  });

  it.each(['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY'])(
    'allows the %s shell only with the laboratory read/manage capability',
    (scopeType) => {
      expect(canAccessDiagnosticsWorkspaceShell({
        scopeType,
        hasPageAccess: false,
        permissions: ['lab.read'],
      })).toBe(true);
      expect(canAccessDiagnosticsWorkspaceShell({
        scopeType,
        hasPageAccess: false,
        permissions: ['lab.manage'],
      })).toBe(true);
      expect(canAccessDiagnosticsWorkspaceShell({
        scopeType,
        hasPageAccess: false,
        permissions: ['billing.read', 'analytics.read'],
      })).toBe(true);
    },
  );

  it('does not infer a diagnostics shell from clinic/global permissions or an unselected context', () => {
    expect(canAccessDiagnosticsWorkspaceShell({
      scopeType: 'CLINIC',
      hasPageAccess: false,
      permissions: ['diagnostics.read', 'lab.read'],
    })).toBe(false);
    expect(canAccessDiagnosticsWorkspaceShell({
      scopeType: null,
      hasPageAccess: false,
      permissions: ['diagnostics.read', 'lab.read'],
    })).toBe(false);
  });


  it('does not let a stale generic diagnostics page grant bypass partner-scoped permissions', () => {
    expect(canAccessDiagnosticsWorkspaceShell({
      scopeType: 'DIAGNOSTIC_CENTER',
      hasPageAccess: true,
      permissions: ['patients.read'],
    })).toBe(false);
    expect(canAccessDiagnosticsWorkspaceShell({
      scopeType: 'DENTAL_LAB',
      hasPageAccess: true,
      permissions: ['diagnostics.read'],
    })).toBe(false);
    expect(canAccessDiagnosticsWorkspaceShell({
      scopeType: 'MEDICAL_LAB',
      hasPageAccess: true,
      permissions: ['billing.write'],
    })).toBe(false);
  });

  it('keeps an explicit server diagnostics page grant authoritative', () => {
    expect(canAccessDiagnosticsWorkspaceShell({
      scopeType: 'CLINIC',
      hasPageAccess: true,
      permissions: [],
    })).toBe(true);
  });
});
