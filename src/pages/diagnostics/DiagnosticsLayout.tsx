import { useEffect, useState, useMemo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Link, useOutlet, useLocation, Navigate } from 'react-router-dom';
import { MoreHorizontal, LayoutDashboard, FileText, ClipboardList, Calendar, Building2, FlaskConical, Users, BarChart3, Settings, PenLine, Shield, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/store/auth.store';
import { useIam } from '@/iam';
import EcosystemContextBridge from '@/components/ecosystem/EcosystemContextBridge';
import EcosystemCaseFlow from '@/components/ecosystem/EcosystemCaseFlow';
import { useEcosystemUrlContext } from '@/hooks/useEcosystemUrlContext';
import { resolveDiagnosticsWorkspacePresentation, isDiagnosticsLaboratoryScope } from '@/lib/diagnosticsWorkspacePresentation';
import { canAccessDiagnosticsWorkspaceShell, canShowDiagnosticsNavigationItem, isDiagnosticsNavigationActive, resolveDiagnosticsWorkspaceNavigationLabel } from '@/lib/diagnosticsNavigation';

const DIAG_SUBNAV = [
  { id: 'dashboard', label: 'Обзор', path: '/diagnostics', icon: LayoutDashboard },
  { id: 'referrals', label: 'Направления', path: '/diagnostics/referrals', icon: FileText },
  { id: 'center-dashboard', label: 'Центр', path: '/diagnostics/center', icon: Building2, orgType: 'DIAGNOSTIC_CENTER' },
  { id: 'lab-dashboard', label: 'Лаборатория', path: '/diagnostics/lab', icon: FlaskConical, orgType: 'LABORATORY' },
  { id: 'settlements', label: 'Расчёты', path: '/diagnostics/settlements', icon: Wallet, orgType: 'PARTNER_FINANCE' },
  { id: 'centers', label: 'Центры', path: '/diagnostics/centers', icon: Building2 },
  { id: 'laboratories', label: 'Лаборатории', path: '/diagnostics/labs', icon: FlaskConical },
  { id: 'patients', label: 'Пациенты', path: '/diagnostics/patients', icon: Users },
  { id: 'results', label: 'Результаты', path: '/diagnostics/results', icon: ClipboardList },
  { id: 'calendar', label: 'Календарь', path: '/diagnostics/calendar', icon: Calendar },
  { id: 'statistics', label: 'Статистика', path: '/diagnostics/statistics', icon: BarChart3 },
  { id: 'settings', label: 'Настройки', path: '/diagnostics/settings', icon: Settings },
  { id: 'register', label: 'Регистрация', path: '/register-diagnostics', icon: PenLine },
  { id: 'registrations', label: 'Заявки', path: '/diagnostics/registration-requests', icon: Shield, platformRole: 'superadmin' },
];

export default function DiagnosticsLayout() {
  const location = useLocation();
  const outlet = useOutlet();
  const prefersReducedMotion = useReducedMotion();
  const { user, role, activeWorkspace, loading: authLoading } = useAuth();
  const iam = useIam();
  const { patientId, caseId, branchId, organizationId } = useEcosystemUrlContext();
  const platformRole = user?.platformRole || role;
  const orgType = activeWorkspace?.scopeType || '';
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname, location.search]);

  const isLaboratoryOrg = isDiagnosticsLaboratoryScope(orgType);
  const presentation = resolveDiagnosticsWorkspacePresentation({
    scopeType: orgType,
    roleKey: activeWorkspace?.roleKey || activeWorkspace?.role,
    effectiveRole: user?.effectiveRole || user?.role,
  });
  const visibleItems = useMemo(() => DIAG_SUBNAV.filter(item => canShowDiagnosticsNavigationItem(item, {
    scopeType: orgType,
    platformRole,
    permissions: iam.permissions,
  })), [platformRole, orgType, iam.permissions]);

  if (authLoading) {
    return <div className="flex h-full min-h-64 items-center justify-center text-sm text-txt-muted">Загрузка рабочего контекста…</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!canAccessDiagnosticsWorkspaceShell({ scopeType: orgType, hasPageAccess: iam.canAccessPage('diagnostics'), permissions: iam.permissions })) {
    return <Navigate to={iam.pages.length > 0 ? '/' : '/login'} replace />;
  }

  const inCenter = orgType === 'DIAGNOSTIC_CENTER';
  const inLab = isLaboratoryOrg;
  const isActive = (path: string) => isDiagnosticsNavigationActive(location.pathname, path);

  const primaryIds = inCenter ? ['center-dashboard', 'results', 'calendar'] : inLab ? ['lab-dashboard', 'results', 'calendar'] : ['dashboard', 'referrals', 'results'];
  const primaryItems = primaryIds
    .map(id => visibleItems.find(item => item.id === id))
    .filter(Boolean)
    .map(item => ({
      ...item!,
      label: resolveDiagnosticsWorkspaceNavigationLabel(item!.id, presentation.primaryWorkspaceLabel, item!.label),
    })) as typeof visibleItems;
  const secondaryItems = visibleItems.filter(item => !primaryIds.includes(item.id));

  const hasClinicalContext = Boolean(patientId || caseId);

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden">
      {!inCenter && !inLab && (
      <header className="shrink-0 border-b border-bdr-subtle bg-surface-1/95 backdrop-blur-xl">
        <div className="flex flex-col gap-2 px-3 py-2 xl:min-h-14 xl:flex-row xl:items-center xl:gap-2 xl:px-5 xl:py-0">
          <div className="mr-1 min-w-0 shrink-0">
            <div className="text-sm font-semibold text-txt-primary">{presentation.title}</div>
            <div className="hidden text-[11px] text-txt-muted sm:block">{presentation.subtitle}</div>
          </div>

          {!inCenter && !inLab && (
            <nav aria-label={`Разделы: ${presentation.title}`} className="flex w-full min-w-0 flex-wrap items-center gap-1 overflow-visible rounded-xl border border-bdr-subtle bg-surface-1 p-1 shadow-elev-1 xl:ml-auto xl:w-auto">
            {primaryItems.map(item => {
              const Icon = item.icon;
              const active = isActive(item.path);
              return (
                <Link key={item.id} to={item.path} title={item.label}
                  aria-current={active ? 'page' : undefined}
                  className={cn('inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-2 py-2 text-xs transition-[background-color,color,box-shadow] duration-base sm:px-3 sm:text-sm', active ? 'bg-surface-raised text-dv-gold font-semibold shadow-sm ring-1 ring-inset ring-dv-gold/20' : 'text-txt-muted hover:bg-surface-2 hover:text-txt-primary')}>
                  <Icon size={15} aria-hidden="true" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </Link>
              );
            })}
            {secondaryItems.length > 0 && (
              <div className="relative shrink-0">
                <button type="button" aria-label="Ещё" title="Ещё" aria-expanded={moreOpen}
                  onClick={() => setMoreOpen(v => !v)}
                  className={cn('inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 py-2 text-xs text-txt-muted hover:bg-surface-2 hover:text-txt-primary sm:px-3 sm:text-sm', moreOpen && 'bg-surface-2 text-txt-primary')}>
                  <MoreHorizontal size={16} />
                  <span>Ещё</span>
                </button>
                {moreOpen && (
                  <>
                    <button type="button" aria-label="Закрыть меню" className="fixed inset-0 z-30 cursor-default" onClick={() => setMoreOpen(false)} />
                    <div className="absolute right-0 top-full z-40 mt-2 w-60 rounded-xl border border-bdr-subtle bg-surface-raised p-2 shadow-elev-2">
                      {secondaryItems.map(item => {
                        const Icon = item.icon;
                        const active = isActive(item.path);
                        return (
                          <Link key={item.id} to={item.path} aria-current={active ? 'page' : undefined}
                            onClick={() => setMoreOpen(false)}
                            className={cn('flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-[background-color,color,box-shadow] duration-base', active ? 'bg-surface-2 text-dv-gold font-semibold ring-1 ring-inset ring-dv-gold/20' : 'text-txt-muted hover:bg-surface-2 hover:text-txt-primary')}>
                            <Icon size={16} aria-hidden="true" />{item.label}
                          </Link>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
            </nav>
          )}
        </div>
      </header>
      )}

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="dv-page mx-auto w-full min-w-0 max-w-[1600px] px-3 pb-3 pt-3 sm:px-5 sm:pt-4">
          {hasClinicalContext && <EcosystemContextBridge className="mb-4" />}
          {hasClinicalContext && (
            <EcosystemCaseFlow
              className="mb-4"
              patientId={patientId}
              caseId={caseId}
              branchId={branchId}
              organizationId={organizationId}
              compact
            />
          )}
          <AnimatePresence initial={false} mode="wait">
            <motion.div
              key={location.pathname}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -2 }}
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="dv-premium-route"
            >
              {outlet}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
