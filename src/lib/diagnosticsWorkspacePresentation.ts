import { resolveLaboratoryWorkspaceKind } from './laboratoryWorkspace';

export interface DiagnosticsWorkspacePresentation {
  title: string;
  subtitle: string;
  primaryWorkspaceLabel: string;
}

export function isDiagnosticsLaboratoryScope(scopeType?: string | null): boolean {
  return ['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY'].includes(
    String(scopeType || '').trim().toUpperCase(),
  );
}

/** The shared diagnostics workspace serves centres and both laboratory verticals. */
export function isDiagnosticsWorkspaceScope(scopeType?: string | null): boolean {
  return String(scopeType || '').trim().toUpperCase() === 'DIAGNOSTIC_CENTER'
    || isDiagnosticsLaboratoryScope(scopeType);
}

/** Resolve a selected partner scope to the shared workspace's centre/lab data model. */
export function resolveDiagnosticsWorkspaceKind(scopeType?: string | null): 'CENTER' | 'LAB' | undefined {
  const normalized = String(scopeType || '').trim().toUpperCase();
  if (normalized === 'DIAGNOSTIC_CENTER') return 'CENTER';
  if (isDiagnosticsLaboratoryScope(normalized)) return 'LAB';
  return undefined;
}

/**
 * Diagnostics routes are shared by several first-class organizations.
 * The active scoped membership changes the visible product language so a
 * laboratory does not look like a clinic-only Diagnostics add-on.
 */
export function resolveDiagnosticsWorkspacePresentation(source: {
  scopeType?: string | null;
  roleKey?: string | null;
  effectiveRole?: string | null;
}): DiagnosticsWorkspacePresentation {
  const scopeType = String(source.scopeType || '').trim().toUpperCase();

  if (scopeType === 'DIAGNOSTIC_CENTER') {
    return {
      title: 'Диагностический центр',
      subtitle: 'Исследования, рабочая очередь и результаты',
      primaryWorkspaceLabel: 'Рабочая очередь',
    };
  }

  if (isDiagnosticsLaboratoryScope(scopeType)) {
    const kind = resolveLaboratoryWorkspaceKind({
      roleKey: source.roleKey,
      effectiveRole: source.effectiveRole,
      organizationType: scopeType,
    });
    if (kind === 'medical') {
      return {
        title: 'Медицинская лаборатория',
        subtitle: 'Заказы, образцы, исследования, верификация и выпуск результатов',
        primaryWorkspaceLabel: 'Заказы и образцы',
      };
    }
    if (kind === 'dental') {
      return {
        title: 'Зуботехническая лаборатория',
        subtitle: 'Производство, контроль качества, переделки и выдача',
        primaryWorkspaceLabel: 'Производство',
      };
    }
    return {
      title: 'Лаборатория',
      subtitle: 'Заказы, рабочая очередь и результаты',
      primaryWorkspaceLabel: 'Рабочая очередь',
    };
  }

  return {
    title: 'Диагностика',
    subtitle: 'Направления, результаты и диагностические центры',
    primaryWorkspaceLabel: 'Обзор',
  };
}
