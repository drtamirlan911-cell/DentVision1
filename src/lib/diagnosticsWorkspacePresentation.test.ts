import { describe, expect, it } from 'vitest';
import {
  isDiagnosticsLaboratoryScope,
  isDiagnosticsWorkspaceScope,
  resolveDiagnosticsWorkspaceKind,
  resolveDiagnosticsWorkspacePresentation,
} from './diagnosticsWorkspacePresentation';

describe('diagnostics workspace presentation', () => {
  it.each(['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY'])(
    'recognizes %s as a first-class laboratory organization',
    (scope) => expect(isDiagnosticsLaboratoryScope(scope)).toBe(true),
  );

  it.each(['CLINIC', 'DIAGNOSTIC_CENTER', 'SUPPLIER', null])(
    'does not classify %s as a laboratory',
    (scope) => expect(isDiagnosticsLaboratoryScope(scope)).toBe(false),
  );

  it('presents a diagnostic centre as its own workspace', () => {
    expect(resolveDiagnosticsWorkspacePresentation({ scopeType: 'DIAGNOSTIC_CENTER' })).toEqual({
      title: 'Диагностический центр',
      subtitle: 'Исследования, рабочая очередь и результаты',
      primaryWorkspaceLabel: 'Рабочая очередь',
    });
  });

  it('presents medical-lab work as a first-class workflow', () => {
    const presentation = resolveDiagnosticsWorkspacePresentation({
      scopeType: 'MEDICAL_LABORATORY',
      roleKey: 'medical_lab_owner',
    });
    expect(presentation.title).toBe('Медицинская лаборатория');
    expect(presentation.primaryWorkspaceLabel).toBe('Заказы и образцы');
  });

  it('presents dental-lab production as a first-class workflow', () => {
    const presentation = resolveDiagnosticsWorkspacePresentation({
      scopeType: 'DENTAL_LABORATORY',
      roleKey: 'dental_lab_owner',
    });
    expect(presentation.title).toBe('Зуботехническая лаборатория');
    expect(presentation.primaryWorkspaceLabel).toBe('Производство');
  });

  it('keeps the MEDICAL_LAB alias on the medical workflow', () => {
    const presentation = resolveDiagnosticsWorkspacePresentation({
      scopeType: 'MEDICAL_LAB',
      roleKey: 'owner',
    });
    expect(presentation.title).toBe('Медицинская лаборатория');
    expect(presentation.primaryWorkspaceLabel).toBe('Заказы и образцы');
  });

  it('keeps the DENTAL_LAB alias on the dental production workflow', () => {
    const presentation = resolveDiagnosticsWorkspacePresentation({
      scopeType: 'DENTAL_LAB',
      roleKey: 'owner',
    });
    expect(presentation.title).toBe('Зуботехническая лаборатория');
    expect(presentation.primaryWorkspaceLabel).toBe('Производство');
  });

  it('keeps the general diagnostic discovery label outside partner contexts', () => {
    const presentation = resolveDiagnosticsWorkspacePresentation({ scopeType: 'CLINIC' });
    expect(presentation.title).toBe('Диагностика');
  });
});


describe('scoped diagnostics identity wins over stale global roles', () => {
  it('keeps a medical-lab membership medical even when the global role is dental', () => {
    expect(resolveDiagnosticsWorkspacePresentation({
      scopeType: 'LABORATORY',
      roleKey: 'medical_lab_owner',
      effectiveRole: 'dental_technician',
    }).title).toBe('Медицинская лаборатория');
  });

  it('keeps a dental-lab membership dental even when the global role is medical', () => {
    expect(resolveDiagnosticsWorkspacePresentation({
      scopeType: 'LABORATORY',
      roleKey: 'dental_lab_owner',
      effectiveRole: 'medical_lab_technician',
    }).title).toBe('Зуботехническая лаборатория');
  });

  it('does not invent a medical or dental type for a generic legacy owner', () => {
    const presentation = resolveDiagnosticsWorkspacePresentation({
      scopeType: 'LABORATORY',
      roleKey: 'owner',
      effectiveRole: 'medical_lab_technician',
    });
    expect(presentation.title).toBe('Лаборатория');
    expect(presentation.primaryWorkspaceLabel).toBe('Рабочая очередь');
  });
});


describe('shared diagnostics workspace scope resolution', () => {
  it('maps every dedicated laboratory alias to the shared LAB workspace', () => {
    for (const scope of ['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY']) {
      expect(isDiagnosticsWorkspaceScope(scope), scope).toBe(true)
      expect(resolveDiagnosticsWorkspaceKind(scope), scope).toBe('LAB')
    }
  })

  it('maps diagnostic centres to CENTER and rejects unrelated workspace types', () => {
    expect(resolveDiagnosticsWorkspaceKind('DIAGNOSTIC_CENTER')).toBe('CENTER')
    for (const scope of ['CLINIC', 'SUPPLIER_COMPANY', 'EMPLOYER', null, undefined]) {
      expect(isDiagnosticsWorkspaceScope(scope), String(scope)).toBe(false)
      expect(resolveDiagnosticsWorkspaceKind(scope), String(scope)).toBeUndefined()
    }
  })
})
