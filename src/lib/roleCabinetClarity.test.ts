import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('role-first cabinet clarity contract', () => {
  it('keeps one visible mobile cabinet destination while the header owns workspace identity', () => {
    const bottomNav = source('src/layouts/BottomNav.tsx');
    const switcher = source('src/components/WorkspaceSwitcher.tsx');
    const contextCard = source('src/components/ecosystem/EcosystemContextCard.tsx');

    expect(bottomNav).toContain("return 'Кабинет'");
    expect(switcher).toContain('getWorkspaceTypeLabel(workspace.scopeType');
    expect(switcher).toContain('Филиал:');
    expect(contextCard).toContain('getWorkspaceTypeLabel(activeWorkspace.scopeType');
    expect(contextCard).toContain('[activeWorkspaceType, label].filter(Boolean).join');
  });

  it('does not send a generic open action to AI when there is no patient or case context', () => {
    const bridge = source('src/components/ecosystem/EcosystemContextBridge.tsx');
    expect(bridge).toContain('(caseId || patientId) &&');
    expect(bridge).toContain("caseId ? 'case' : 'patient'");
    expect(bridge).not.toContain("patientId ? 'patient' : 'ai'");
  });

  it.each([
    'src/pages/crm/Schedule.tsx',
    'src/pages/diagnostics/workspace/DiagnosticWorkspace.tsx',
    'src/pages/diagnostics/MedicalLabWorkspace.tsx',
    'src/pages/diagnostics/DentalLabPlatform.tsx',
    'src/pages/supplier/SupplierWorkspace.tsx',
    'src/pages/JobsEmployerWorkspace.tsx',
    'src/pages/school/SchoolWorkspace.tsx',
    'src/pages/school/AcademyOwnerWorkspace.tsx',
  ])('provides an explicit role start guide in %s', (path) => {
    expect(source(path)).toContain('<WorkspaceRoleStart');
  });

  it('uses role-specific, permission-accurate supplier guidance', () => {
    const supplier = source('src/pages/supplier/SupplierWorkspace.tsx');
    const supplierGuide = source('src/lib/supplierWorkspaceRoleGuide.ts');
    expect(supplier).toContain('title="Кабинет поставщика"');
    expect(supplier).toContain('resolveSupplierWorkspaceRoleGuide(me?.myRole)');
    expect(supplier).toContain('roleLabel={supplierRoleGuide.roleLabel}');
    expect(supplierGuide).toContain('Продавец поставщика');
    expect(supplierGuide).toContain('позволяет просматривать');
    expect(supplierGuide).toContain('Управляющий поставщика');
    expect(supplier).not.toContain('title="Кабинет продавца"');
  });

  it('keeps laboratory verticals and quality workflow wording explicit in Russian', () => {
    const dentalLab = source('src/pages/diagnostics/DentalLabPlatform.tsx');
    const medicalLab = source('src/pages/diagnostics/MedicalLabWorkspace.tsx');
    const lecturer = source('src/pages/school/SchoolWorkspace.tsx');

    expect(dentalLab).toContain('Зуботехническая лаборатория · заказы');
    expect(dentalLab).toContain('Откройте очередь контроля качества');
    expect(medicalLab).toContain('Комментарий по контролю качества');
    expect(medicalLab).toContain('Проверка качества пройдена');
    expect(lecturer).toContain('Кабинет преподавателя · DentVision Academy');
    expect(lecturer).not.toContain('Кабинет лектора · Academy OS');
  });

  it('keeps an active partner shell scoped even when that role has no permitted cabinet home route', () => {
    const sidebar = source('src/layouts/EcosystemSidebar.tsx');
    expect(sidebar).toContain('Boolean(activeWorkspace && isPartnerWorkspaceType(activeWorkspace.scopeType))');
    expect(sidebar).toContain("activeWorkspace?.scopeType === 'CLINIC'");
  });

  it('uses one global workspace selector instead of duplicating it inside the academy page', () => {
    const shell = source('src/layouts/IntelligenceLayout.tsx');
    const academy = source('src/pages/school/AcademyOwnerWorkspace.tsx');
    expect(shell).toContain('<WorkspaceSwitcher />');
    expect(academy).not.toContain('<WorkspaceSwitcher');
    expect(academy).toContain('в верхней панели DentVision');
  });

  it('provides an owner start guide for the academy, not only the lecturer workspace', () => {
    const academy = source('src/pages/school/AcademyOwnerWorkspace.tsx');
    expect(academy).toContain('Управляйте курсами и набором учащихся');
    expect(academy).toContain('Создайте курс, заполните описание и добавьте первый урок');
    expect(academy).toContain('Проверьте материалы и опубликуйте курс для новых учащихся');
  });
});


describe('ambiguous laboratory entry guidance', () => {
  it('shows a profile-clarification screen rather than a medical-lab workspace for legacy roles', () => {
    const labDashboard = source('src/pages/diagnostics/LabDashboard.tsx');
    const guidance = source('src/pages/diagnostics/LaboratoryProfileRequired.tsx');
    expect(labDashboard).toContain('if (workspaceKind === \'medical\') return <MedicalLabWorkspace />');
    expect(labDashboard).toContain('return <LaboratoryProfileRequired />');
    expect(guidance).toContain('Уточните профиль лаборатории');
    expect(guidance).toContain('не будет открывать медицинские или зуботехнические операции наугад');
  });
});


describe('employer hiring actions follow active IAM access', () => {
  it('separates member write permission from employer organization verification', () => {
    const employer = source('src/pages/JobsEmployerWorkspace.tsx');
    const access = source('src/lib/employerWorkspaceAccess.ts');

    expect(employer).toContain("iam.hasPermission('jobs.read')");
    expect(employer).toContain("iam.hasPermission('jobs.write')");
    expect(employer).toContain('resolveEmployerWorkspaceAccess(');
    expect(employer).toContain('{canManageHiring && (');
    expect(employer).toContain('if (!canSearchCandidates)');
    expect(employer).toContain("{(canSearchCandidates || requestedSection === 'candidates') && (");
    expect(employer).toContain('{canSearchCandidates ? (');
    expect(employer).toContain('{canInviteCandidates && (');
    expect(employer).toContain('{showForm && canPublishVacancies && (');
    expect(employer).toContain('workspaceContextKey');
    expect(employer).toContain('activeWorkspace?.roleKey || activeWorkspace?.role');
    expect(access).toContain('canPublishVacancies: hasJobsWrite && organizationCanPublish');
    expect(access).toContain('canSearchCandidates: hasJobsRead && organizationCanPublish');
    expect(access).toContain('canInviteCandidates: hasJobsWrite && organizationCanPublish');
    expect(employer).toContain('Режим просмотра');
  });
});


describe('partner navigation hierarchy', () => {
  it('uses the shared role-aware drawer instead of duplicate page-local section tabs', () => {
    const sidebar = source('src/layouts/EcosystemSidebar.tsx');
    const supplier = source('src/pages/supplier/SupplierWorkspace.tsx');
    const lecturer = source('src/pages/school/SchoolWorkspace.tsx');
    const academy = source('src/pages/school/AcademyOwnerWorkspace.tsx');
    const dentalLab = source('src/pages/diagnostics/DentalLabPlatform.tsx');
    const medicalLab = source('src/pages/diagnostics/MedicalLabWorkspace.tsx');
    const diagnosticWorkspace = source('src/pages/diagnostics/workspace/DiagnosticWorkspace.tsx');
    const diagnosticsLayout = source('src/pages/diagnostics/DiagnosticsLayout.tsx');

    expect(sidebar).toContain('label: homeTarget.label');
    expect(sidebar).not.toContain("label: 'Мой раздел'");
    expect(sidebar).toContain("item.id === 'active-workspace' ? (active ? item.label : 'Открыть рабочий кабинет') : item.label");
    expect(sidebar).toContain('!contextualPaths.has(item.path)');
    expect(supplier).toContain('useReducedMotion');
    expect(supplier).toContain('const prefersReducedMotion = useReducedMotion()');
    expect(supplier).toContain('transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2 }}');

    for (const page of [supplier, lecturer, academy, dentalLab, medicalLab, diagnosticWorkspace]) {
      expect(page).not.toContain('useCompactShell');
      expect(page).not.toContain('compactShell ?');
    }
    expect(diagnosticsLayout).toContain('!inCenter && !inLab && (');
    expect(diagnosticWorkspace).toContain('const sidebarItemIds = new Set(');
    expect(diagnosticWorkspace).toContain('!sidebarItemId || !sidebarItemIds.has(sidebarItemId)');
    expect(diagnosticsLayout).toContain('{hasClinicalContext && <EcosystemContextBridge className="mb-4" />}');
  });



  it('does not duplicate the AI destination in the mobile drawer', () => {
    const sidebar = source('src/layouts/EcosystemSidebar.tsx');
    const bottomNav = source('src/layouts/BottomNav.tsx');
    expect(bottomNav).toContain("{ id: 'ai'");
    expect(sidebar).toContain("if (isMobile && item.id === 'ai') return false;");
  });

  it('does not duplicate the mobile bottom-nav Market destination in the partner drawer', () => {
    const sidebar = source('src/layouts/EcosystemSidebar.tsx');
    const bottomNav = source('src/layouts/BottomNav.tsx');
    expect(bottomNav).toContain("label: t('nav.market', 'Маркет')");
    expect(bottomNav).toContain('return !isAuthenticated || isGuest;');
    expect(sidebar).toContain('!contextualPaths.has(item.path)');
  });

  it('does not add the public Jobs market shortcut to an employer viewer cabinet', () => {
    const sidebar = source('src/layouts/EcosystemSidebar.tsx');
    expect(sidebar).toContain("activeWorkspace?.scopeType === 'EMPLOYER'");
    expect(sidebar).toContain('employerViewer && item.id === \'jobs\'');
  });

  it('does not render a second partner identity card inside the sidebar', () => {
    const sidebar = source('src/layouts/EcosystemSidebar.tsx');
    const shell = source('src/layouts/IntelligenceLayout.tsx');
    expect(sidebar).toContain('!(partnerWorkspace && activeWorkspace)');
    expect(shell).toContain('<WorkspaceSwitcher />');
  });
});
