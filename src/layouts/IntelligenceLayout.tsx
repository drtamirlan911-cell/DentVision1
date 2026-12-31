import React, { useEffect, useState, useCallback, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useOutlet, useNavigate, useLocation, Navigate } from 'react-router-dom';
import { Menu, PanelRight, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getRoleDisplayLabel, useAuth } from '@/store/auth.store';
import { useUIStore } from '@/store/ui.store';
import { useGuestStore } from '@/store/guest.store';
import { ContextPanel } from '@/components/intelligence/ContextPanel';
import { CommandPalette, useCommandPalette } from '@/components/CommandPalette';
import { useAIStore } from '@/store/ai.store';
import { trackProductEvent } from '@/utils/analytics';
import { Sidebar } from './Sidebar';
import { AlertDropdown } from './AlertDropdown';
import { BottomNav } from './BottomNav';
import RegistrationModal from '@/components/guest/RegistrationModal';
import GuestCRMModal from '@/components/guest/GuestCRMModal';
import { WorkspaceSwitcher } from '@/components/WorkspaceSwitcher';
import { DentCashHeaderChip } from '@/components/wallet/DentCashHeaderChip';
import { useCompactShell } from '@/hooks/useCompactShell';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ClinicalAIContextBridge } from '@/components/superapp/ClinicalAIContextBridge';
import EcosystemCaseFlow from '@/components/ecosystem/EcosystemCaseFlow';
import { useEcosystemUrlContext } from '@/hooks/useEcosystemUrlContext';
import { WorkspaceWorkflowBridge } from '@/components/WorkspaceWorkflowBridge';
import { RequiredLegalConsentsGate } from '@/components/auth/RequiredLegalConsentsGate';

import { shouldCompleteFirstRunOnNavigation } from '@/lib/firstRunNavigation';

const FIRST_RUN_COLLAPSE_MS = 15_000;

export const IntelligenceLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const prefersReducedMotion = useReducedMotion();
  const { user, isAuthenticated, roleInfo, effectiveRole, logout, activeClinic, activeWorkspace, clinic, loading: authLoading } = useAuth();
  const { isGuest, isGuestRoute, requiresAuth, initGuest, showRegistrationModal, setRegistrationModal } = useGuestStore();
  const isMobile = useCompactShell();
  const {
    sidebarCollapsed,
    setSidebarCollapsed,
    sidebarVisible,
    sidebarOpen,
    setSidebarOpen,
    completeFirstRun,
    firstRunPhase,
  } = useUIStore();
  const { open: cmdOpen, setOpen: setCmdOpen } = useCommandPalette();
  const [contextSheetOpen, setContextSheetOpen] = useState(false);
  const [guestCRMOpen, setGuestCRMOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const openTs = useRef(Date.now());
  const currentPathRef = useRef(location.pathname);
  currentPathRef.current = location.pathname;
  const caseContext = useEcosystemUrlContext();
  const setAiQuery = useAIStore(s => s.setQuery);
  const outlet = useOutlet({ clinic: activeClinic || clinic, user, roleInfo });

  const roleLabel = roleInfo?.label || getRoleDisplayLabel(effectiveRole || (user as any)?.platformRole || user?.role);
  const isLoginRoute = ['/login', '/register', '/forgot-password', '/booking'].some(p => location.pathname.startsWith(p));
  const platformIdentityRoles = [user?.role, (user as any)?.platformRole, effectiveRole, (activeWorkspace as any)?.roleKey]
    .map((value) => String(value || '').trim().toUpperCase());
  const requiresLegalClickWrap = isAuthenticated && !platformIdentityRoles.some((role) => role === 'SUPERADMIN' || role === 'PLATFORM_OWNER');
  const isPublicWelcome = location.pathname === '/';
  const isAIWorkspaceRoute = location.pathname === '/ai';
  const isPatient = String(user?.role || '').toLowerCase() === 'patient';
  const patientAllowedShellRoute = ['/shop', '/school', '/profile'].some(p => location.pathname === p || location.pathname.startsWith(`${p}/`));
  const isCRMRoute = location.pathname.startsWith('/crm');
  // Keep the diagnostics shell mounted while its nested workspace pages animate internally.
  const routeMotionKey = location.pathname.startsWith('/diagnostics')
    ? '/diagnostics'
    : location.pathname;
  const needsAuth = requiresAuth(location.pathname) && !isAuthenticated;

  const handleAIQuery = useCallback((query: string) => {
    setAiQuery(query);
    navigate('/ai');
  }, [navigate, setAiQuery]);

  useEffect(() => {
    if (isMobile) setSidebarOpen(false);
  }, [isMobile, setSidebarOpen]);

  useEffect(() => {
    if (firstRunPhase !== 'greeting') return;
    // Timeout is only a fallback for users who remain on the AI greeting.
    // Route changes must not restart it.
    const timer = window.setTimeout(() => {
      completeFirstRun();
      trackProductEvent('first_navigation', {
        target: currentPathRef.current,
        t_ms: Date.now() - openTs.current,
      });
    }, FIRST_RUN_COLLAPSE_MS);
    return () => window.clearTimeout(timer);
  }, [firstRunPhase, completeFirstRun]);

  useEffect(() => {
    if (firstRunPhase !== 'greeting'
      || !shouldCompleteFirstRunOnNavigation(location.pathname, isAuthenticated)) return;
    completeFirstRun();
    trackProductEvent('first_navigation', {
      target: location.pathname,
      t_ms: Date.now() - openTs.current,
    });
  }, [firstRunPhase, location.pathname, isAuthenticated, completeFirstRun]);

  useEffect(() => {
    if (firstRunPhase !== 'greeting' || !isAuthenticated || isLoginRoute) return;
    // The first-run shell must be an actual workspace, not a decorative timeout.
    // Keep the greeting/intro animation while ensuring the AI workspace is reachable immediately.
    if (location.pathname === '/') navigate('/ai', { replace: true });
  }, [firstRunPhase, isAuthenticated, isLoginRoute, location.pathname, navigate]);

  useEffect(() => {
    // restoreSession() hydrates credentials asynchronously. Starting a guest
    // session during that window creates an unnecessary cross-origin request and
    // can race with the authenticated workspace context.
    // A direct visit to a protected URL must go to login, not create a guest
    // session and turn the authorization boundary into a guest CRM modal.
    if (authLoading || isAuthenticated || isGuest || isLoginRoute || requiresAuth(location.pathname)) return;
    void initGuest();
  }, [authLoading, isAuthenticated, isGuest, isLoginRoute, location.pathname, requiresAuth, initGuest]);

  useEffect(() => {
    if (!needsAuth || !isGuest) return;
    if (isCRMRoute) {
      setGuestCRMOpen(true);
      return;
    }
    if (!showRegistrationModal) {
      const pendingPath = location.pathname;
      setRegistrationModal(true, () => navigate(pendingPath));
    }
  }, [needsAuth, isGuest, isCRMRoute, showRegistrationModal, location.pathname, setRegistrationModal, navigate]);

  if (isPatient && !patientAllowedShellRoute) return <Navigate to="/patient-portal" replace />;

  // The public Welcome page must not inherit the authenticated shell. In
  // particular, a mobile sidebar/BottomNav can sit over its primary CTAs and
  // make the public landing page impossible to operate.
  if (isPublicWelcome) return <>{outlet}</>;

  if (needsAuth) {
    // A direct visit to a protected URL without an authenticated or guest
    // session must resolve to login. Do not leave the user on a permanent
    // loading shell when guest initialization is intentionally skipped there.
    if (!isGuest) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
    if (isGuest) {
      if (isCRMRoute) {
        return (
          <div className="fixed inset-0 z-50 bg-surface-0 overflow-hidden flex items-center justify-center">
            <div className="text-center space-y-4">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><User size={22} /></div>
              <h2 className="text-xl font-semibold">DentVision CRM</h2>
              <p className="mx-auto max-w-md text-sm text-muted-foreground">Для доступа к рабочему пространству войдите или создайте аккаунт.</p>
              <button className="min-h-11 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" onClick={() => setGuestCRMOpen(true)}>Продолжить</button>
            </div>
            <GuestCRMModal open={guestCRMOpen} onClose={() => setGuestCRMOpen(false)} />
          </div>
        );
      }
      return <Navigate to="/login" replace state={{ from: location.pathname }} />;
    }
    return <div className="fixed inset-0 z-50 grid place-items-center bg-surface-0"><div className="h-8 w-8 animate-spin rounded-full border-4 border-dv-gold/30 border-t-dv-gold" aria-label="Загрузка" /></div>;
  }

  return (
    <div className="min-h-screen bg-surface-0 text-foreground">
      <a className="dv-skip-link" href="#main-content">Перейти к содержимому</a>
      <Sidebar collapsed={sidebarCollapsed} setCollapsed={setSidebarCollapsed} sidebarVisible={sidebarVisible} isMobile={isMobile} sidebarOpen={sidebarOpen} user={user} roleInfo={roleInfo} logout={logout} toggleSidebar={() => setSidebarOpen(!sidebarOpen)} isGuest={isGuest} />
      <div className={cn('min-h-screen transition-[padding] duration-200 ease-out', sidebarVisible && !isMobile && (sidebarCollapsed ? 'pl-[76px]' : 'pl-[272px]'))}>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-[var(--dv-border)] bg-[var(--dv-sidebar)]/95 px-4 backdrop-blur-xl">
          {isMobile && <button type="button" aria-label="Открыть меню" onClick={() => setSidebarOpen(true)} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl p-2 text-[var(--dv-muted)] hover:bg-[var(--dv-nav-hover)]"><Menu size={19} /></button>}
          <WorkspaceSwitcher />
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              aria-label={contextSheetOpen ? 'Закрыть контекст' : 'Открыть контекст'}
              aria-expanded={contextSheetOpen}
              onClick={() => setContextSheetOpen((open) => !open)}
              className={cn(
                'flex min-h-11 min-w-11 items-center justify-center rounded-xl p-2 transition-colors',
                contextSheetOpen
                  ? 'bg-dv-gold/10 text-dv-gold'
                  : 'text-[var(--dv-muted)] hover:bg-[var(--dv-nav-hover)] hover:text-foreground',
              )}
              title={contextSheetOpen ? 'Закрыть контекст' : 'Контекст и AI-сигналы'}
            >
              <PanelRight size={19} />
            </button>
            <LanguageSwitcher />
            <AlertDropdown alerts={[]} isOpen={alertOpen} setIsOpen={setAlertOpen} />
            {!isMobile && <DentCashHeaderChip />}
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            'relative min-h-[calc(100vh-4rem)] pb-[calc(var(--dv-bottomnav-height,3.5rem)+var(--dv-safe-bottom))] md:pb-0',
            isAIWorkspaceRoute && 'min-h-0 overflow-hidden pb-0',
            isAIWorkspaceRoute && isMobile
              ? 'h-[calc(100dvh-4rem-var(--dv-bottomnav-height,3.5rem)-var(--dv-safe-bottom))]'
              : isAIWorkspaceRoute
                ? 'h-[calc(100vh-4rem)]'
                : undefined,
          )}
        >
          <AnimatePresence initial={false} mode="wait">
            <motion.div
              key={routeMotionKey}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 7 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -3 }}
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className={cn('dv-premium-route', isAIWorkspaceRoute && 'h-full min-h-0')}
            >
              <ErrorBoundary>{requiresLegalClickWrap ? <RequiredLegalConsentsGate>{outlet}</RequiredLegalConsentsGate> : outlet}</ErrorBoundary>
            </motion.div>
          </AnimatePresence>
          <WorkspaceWorkflowBridge />
          <ClinicalAIContextBridge />
          {caseContext.patientId || caseContext.caseId ? <div className="pointer-events-none fixed bottom-4 left-1/2 z-20 w-[min(760px,calc(100%-2rem))] -translate-x-1/2"><div className="pointer-events-auto"><EcosystemCaseFlow compact patientId={caseContext.patientId} caseId={caseContext.caseId} branchId={caseContext.branchId} organizationId={caseContext.organizationId} /></div></div> : null}
        </main>
      </div>
      {!isMobile && (
        <AnimatePresence>
          {contextSheetOpen && (
            <motion.aside initial={prefersReducedMotion ? false : { x: 380, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={prefersReducedMotion ? { opacity: 0 } : { x: 380, opacity: 0 }} transition={prefersReducedMotion ? { duration: 0 } : undefined} className="fixed right-0 top-16 z-40 h-[calc(100vh-4rem)] w-[380px] border-l border-[var(--dv-border)] bg-[var(--dv-sidebar)] shadow-2xl">
              <ContextPanel onClose={() => setContextSheetOpen(false)} />
            </motion.aside>
          )}
        </AnimatePresence>
      )}
      {isMobile && (
        <AnimatePresence>
          {contextSheetOpen && (
            <motion.div initial={prefersReducedMotion ? false : { y: '100%' }} animate={{ y: 0 }} exit={prefersReducedMotion ? { opacity: 0 } : { y: '100%' }} transition={prefersReducedMotion ? { duration: 0 } : undefined} className="fixed inset-x-0 bottom-0 z-50 max-h-[80vh] rounded-t-3xl border-t border-[var(--dv-border)] bg-[var(--dv-sidebar)] p-3 shadow-2xl">
              <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-[var(--dv-border)]" />
              <ContextPanel onClose={() => setContextSheetOpen(false)} />
            </motion.div>
          )}
        </AnimatePresence>
      )}
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} onAIQuery={handleAIQuery} />
      {isMobile && !isPublicWelcome && <BottomNav />}
      <RegistrationModal />
    </div>
  );
};

export default IntelligenceLayout;
