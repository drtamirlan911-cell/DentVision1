import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Activity, BarChart3, BookOpen, BriefcaseBusiness, CalendarDays, ChevronRight, CircleHelp, Command, Database, FileCheck2, FileText, GraduationCap, LayoutDashboard, LogOut, MessageCircle, Package, Settings, ShieldCheck, ShoppingBag, Sparkles, Stethoscope, UserRound, Users, WalletCards, X, ClipboardList, Bot, Building2, FlaskConical, HeartPulse } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/brand';
import { Avatar } from '@/components/ui/ds/Avatar';
import { EcosystemContextCard } from '@/components/ecosystem/EcosystemContextCard';
import { Tooltip } from '@/components/ui/ds/Tooltip';
import type { User as UserType } from '@/types';
import { useCommandPalette } from '@/components/CommandPalette';
import { useTranslation } from 'react-i18next';
import { useIam } from '@/iam';
import { getRoleDisplayLabel, useAuth } from '@/store/auth.store';
import { firstAllowedCrmPath, pageIdFromPath } from '@/lib/roleAccess';
import { getWorkspaceHomeTarget, getWorkspaceNavigationGroups, shouldShowPartnerWorkspaceHomeShortcut, isCandidatePersonalRole, isClinicFinanceOnlyRole, isPartnerWorkspaceType, isWorkspaceNavigationActive, resolveWorkspaceRoleLabel } from '@/lib/workspaceNavigation';

export interface EcosystemSidebarProps { collapsed: boolean; setCollapsed: (value: boolean) => void; sidebarVisible: boolean; isMobile: boolean; sidebarOpen: boolean; user: UserType | null; logout: () => void; toggleSidebar: () => void; isGuest?: boolean; pendingApprovals?: number; isAdmin?: boolean; }
type Item = { id: string; label: string; path: string; icon: React.ReactNode; page?: string; guest?: boolean };
type Group = { id: string; label: string; items: Item[] };
const groups: Group[] = [
  { id: 'core', label: 'Рабочее пространство', items: [{ id: 'ai', label: 'DentVision AI', path: '/ai', icon: <Sparkles />, guest: true }, { id: 'home', label: 'Главная', path: '/', icon: <LayoutDashboard />, guest: true }] },
  { id: 'care', label: 'Практика', items: [{ id: 'patients', label: 'Пациенты', path: '/crm/patients', icon: <Users /> }, { id: 'schedule', label: 'Расписание', path: '/crm/schedule', icon: <CalendarDays /> }, { id: 'dental-chart', label: 'Зубная карта', path: '/crm/dental-chart', icon: <Stethoscope /> }, { id: 'treatment-plans', label: 'Планы лечения', path: '/crm/treatment-plans', icon: <ClipboardList /> }, { id: 'medical-card', label: 'Медкарта', path: '/crm/medical-card', icon: <FileCheck2 /> }, { id: 'visits', label: 'Визиты', path: '/crm/visits', icon: <LayoutDashboard /> }, { id: 'patient-inbox', label: 'Диалоги с пациентами', path: '/crm/patient-inbox', icon: <MessageCircle /> }, { id: 'lab', label: 'Лабораторные заказы', path: '/crm/lab', icon: <Activity /> }] },
  { id: 'partners', label: 'Партнёры', items: [{ id: 'diagnostics', label: 'Диагностика', path: '/diagnostics', icon: <FlaskConical />, guest: true }, { id: 'diagnostic-centers', label: 'Диагностические центры', path: '/diagnostics/centers', icon: <Building2 /> }, { id: 'medical-labs', label: 'Медицинские лаборатории', path: '/diagnostics/lab', icon: <HeartPulse /> }, { id: 'supplier', label: 'Поставщики', path: '/supplier', icon: <ShoppingBag />, guest: true }] },
  { id: 'market', label: 'Рынок и развитие', items: [{ id: 'shop', label: 'DentVision Market', path: '/shop', icon: <ShoppingBag />, guest: true }, { id: 'academy', label: 'Academy', path: '/school', icon: <GraduationCap />, guest: true }, { id: 'jobs', label: 'Jobs', path: '/jobs', icon: <BriefcaseBusiness />, guest: true }, { id: 'community', label: 'Network / Community', path: '/community', icon: <Users />, guest: true }] },
  { id: 'business', label: 'Бизнес', items: [{ id: 'finance', label: 'Финансы', path: '/crm/cashier', icon: <WalletCards /> }, { id: 'inventory', label: 'Склад', path: '/crm/inventory', icon: <Package /> }, { id: 'pricelist', label: 'Прайс', path: '/crm/pricelist', icon: <FileText /> }, { id: 'staff', label: 'Команда', path: '/crm/staff', icon: <Users /> }, { id: 'marketing', label: 'Маркетинг', path: '/crm/marketing', icon: <BarChart3 /> }, { id: 'documents', label: 'Документы', path: '/crm/documents', icon: <FileText /> }, { id: 'analytics', label: 'Аналитика', path: '/analytics', icon: <BarChart3 /> }] },
];
const moreItems: Item[] = [
  { id: 'profile', label: 'Профиль', path: '/profile', icon: <UserRound /> },
  { id: 'career', label: 'Карьерный кабинет', path: '/career', icon: <BriefcaseBusiness />, page: 'profile' },
  { id: 'settings', label: 'Настройки', path: '/settings', icon: <Settings /> },
  { id: 'help', label: 'Помощь', path: '/help', icon: <CircleHelp />, guest: true },
  { id: 'clinic-settings', label: 'Настройки клиники', path: '/crm/clinic-settings', icon: <Settings /> },
  { id: 'billing', label: 'Тариф и оплата', path: '/crm/billing', icon: <WalletCards /> },
  { id: 'integrations', label: 'Интеграции', path: '/crm/integrations/messaging', icon: <MessageCircle /> },
  { id: 'icd10', label: 'МКБ-10', path: '/crm/icd10', icon: <FileCheck2 /> },
];
const adminItems: Item[] = [{ id: 'admin', label: 'Администрирование', path: '/admin', icon: <ShieldCheck /> }, { id: 'approvals', label: 'Подтверждения AI', path: '/ai-approvals', icon: <Bot /> }, { id: 'agents', label: 'Активность AI', path: '/agent-activity', icon: <Sparkles /> }, { id: 'audit', label: 'Аудит и безопасность', path: '/audit', icon: <Database /> }, { id: 'security', label: 'Защита аккаунта', path: '/security', icon: <ShieldCheck /> }, { id: 'bi', label: 'Business Intelligence', path: '/bi', icon: <BarChart3 /> }, { id: 'backup', label: 'Резервные копии', path: '/backup', icon: <Database /> }];
function activePath(pathname: string, search: string, path: string, matchAllTabs = false) {
  return isWorkspaceNavigationActive(pathname, search, path, { matchAllTabs });
}
function contextualIcon(id: string): React.ReactNode {
  const icons: Record<string, React.ReactNode> = {
    today: <LayoutDashboard />, queue: <ClipboardList />, referrals: <FileText />, results: <FileCheck2 />,
    calendar: <CalendarDays />, analytics: <BarChart3 />, settings: <Settings />, orders: <ClipboardList />,
    finance: <WalletCards />, production: <Package />, sales: <Package />, stock: <Package />,
    catalog: <ShoppingBag />, returns: <Activity />, ads: <BarChart3 />, profile: <Building2 />,
    courses: <GraduationCap />, content: <BookOpen />, assessments: <ClipboardList />, students: <Users />,
    certificates: <FileCheck2 />, schedule: <CalendarDays />, team: <Users />,
    vacancies: <BriefcaseBusiness />, 'jobs-market': <BriefcaseBusiness />, shop: <ShoppingBag />,
    patients: <Users />, visits: <CalendarDays />, 'medical-card': <FileText />, 'dental-chart': <Activity />,
    'treatment-plans': <FileCheck2 />, documents: <FileText />, icd10: <FileCheck2 />, lab: <FlaskConical />,
    inventory: <Package />, pricelist: <WalletCards />, cashier: <WalletCards />, billing: <WalletCards />,
    staff: <Users />, 'clinic-settings': <Settings />,
  };
  return icons[id] || <LayoutDashboard />;
}
function EcosystemSidebar({ collapsed, setCollapsed, sidebarVisible, isMobile, sidebarOpen, user, logout, toggleSidebar, isGuest = false, pendingApprovals = 0, isAdmin = false }: EcosystemSidebarProps) {
  const location = useLocation(); const { t } = useTranslation(); const iam = useIam(); const { setOpen } = useCommandPalette();
  const { activeWorkspace } = useAuth();
  // Never manufacture a cabinet link from a stale user-level organization
  // claim when IAM has several contexts but no active selection.
  const workspaceHome = activeWorkspace
    ? getWorkspaceHomeTarget({
        scopeType: activeWorkspace.scopeType,
        roleKey: activeWorkspace.roleKey || activeWorkspace.role,
        hasClinic: activeWorkspace.scopeType === 'CLINIC',
      })
    : null;
  const activeWorkspaceRole = String(activeWorkspace?.roleKey || activeWorkspace?.role || '');
  const clinicFinanceHome = workspaceHome?.scopeType === 'CLINIC'
    && isClinicFinanceOnlyRole(activeWorkspaceRole)
    && (iam.pages.includes('cashier') || iam.pages.includes('finance'));
  const firstClinicPath = iam.pages.length ? firstAllowedCrmPath(iam.pages) : workspaceHome?.path;
  const homeTarget = workspaceHome?.scopeType === 'CLINIC'
    ? { ...workspaceHome, path: clinicFinanceHome ? workspaceHome.path : firstClinicPath || workspaceHome.path }
    : workspaceHome;
  const partnerWorkspace = Boolean(activeWorkspace && isPartnerWorkspaceType(activeWorkspace.scopeType));
   const requiresWorkspaceSelection = Boolean(user) && !isGuest && !activeWorkspace;
  const prefersReducedMotion = useReducedMotion();
  const [openGroups, setOpenGroups] = React.useState<Record<string, boolean>>({ core: true, care: true, partners: false, market: false, business: false });
  const text = (key: string, fallback: string) => { const v = t(key); return v && v !== key ? v : fallback; };
  const isPatient = String(iam.role || '').toLowerCase() === 'patient';
  const isCandidate = isCandidatePersonalRole(String((user as any)?.platformRole || user?.role || ''));
  const canSee = (item: Item) => {
    // The fixed mobile bottom bar already owns AI; do not duplicate it in the drawer.
    if (isMobile && item.id === 'ai') return false;
    if (item.id === 'active-workspace') return true;
    if (isGuest) return Boolean(item.guest);
    if (item.id === 'career') return isCandidate && iam.canAccessPage('profile');
    if (item.id === 'jobs' && isCandidate) return true;
    // Partner navigation is built from the active organization-scoped role.
    // Do not filter those items through a legacy/global clinic page list: it
    // can hide a valid lab/supplier/academy route after an organization switch.
    // The route and backend API still enforce the actual workspace permissions.
    if (partnerWorkspace && contextualGroups.some((group) =>
      group.items.some((entry) => entry.id === item.id && entry.path === item.path),
    )) return true;
    if (isPatient) return ['shop', 'academy', 'profile'].includes(item.id);
    if (item.id === 'home' || item.id === 'ai' || item.id === 'help') return true;
    return iam.canAccessPage(item.page || pageIdFromPath(item.path));
  };
  const contextualGroups = getWorkspaceNavigationGroups(
    activeWorkspace?.scopeType,
    activeWorkspaceRole,
  ).map((group) => ({
    ...group,
    items: group.items.map((item) => ({ ...item, icon: contextualIcon(item.id) })),
  }));
  // The selected cabinet is pinned separately below. The menu now exposes the
  // actual workflows of the active partner instead of replacing them with the
  // generic public marketplace links.
  const hasActiveContextualRoute = contextualGroups.some((group) =>
    group.items.some((item) => activePath(location.pathname, location.search, item.path)),
  );
  const clinicWorkspace = activeWorkspace?.scopeType === 'CLINIC';
  const contextualWorkspace = partnerWorkspace || clinicWorkspace;
  const partnerHomeItem: Item | null = partnerWorkspace && homeTarget
    && shouldShowPartnerWorkspaceHomeShortcut(contextualGroups, homeTarget.path, hasActiveContextualRoute)
    ? { id: 'active-workspace', label: homeTarget.label, path: homeTarget.path, icon: <LayoutDashboard /> }
    : null;
  const contextualCoreItems = [
    groups[0].items[0],
    ...(partnerHomeItem ? [partnerHomeItem] : []),
  ];
  const navigationGroups = requiresWorkspaceSelection
    ? [
        { id: 'core', label: 'DentVision', items: [groups[0].items[0]] },
        ...groups.filter((group) => group.id === 'market'),
      ]
    : contextualWorkspace
      ? [
          { id: 'core', label: 'DentVision', items: contextualCoreItems },
          ...contextualGroups,
        ]
      : groups;
  const visibleGroups = navigationGroups.map(g => ({ ...g, items: g.items.filter(canSee) })).filter(g => g.items.length);
  const clinicFinanceOnly = clinicWorkspace && isClinicFinanceOnlyRole(activeWorkspaceRole);
  // Cross-ecosystem destinations have one canonical declaration in the groups
  // array. Reuse them in the secondary menu for active workspaces instead of
  // declaring duplicate /shop, /school, /jobs and /community routes.
  const employerViewer = activeWorkspace?.scopeType === 'EMPLOYER'
    && String(activeWorkspaceRole).toLowerCase().split(/[\s,]+/).some((role) => role.includes('viewer'));
  const contextualMoreItems = contextualWorkspace
    ? (groups.find((group) => group.id === 'market')?.items || [])
        .filter((item) => !(employerViewer && item.id === 'jobs'))
    : [];
  const contextualPaths = new Set(contextualGroups.flatMap((group) => group.items.map((item) => item.path)));
  const visibleMore = (requiresWorkspaceSelection
    ? moreItems.filter((item) => ['profile', 'career', 'settings', 'help'].includes(item.id))
    : partnerWorkspace
      ? moreItems.filter((item) => ['profile', 'career', 'settings', 'help'].includes(item.id))
      : clinicWorkspace
        ? moreItems.filter((item) => clinicFinanceOnly
          ? ['profile', 'career', 'help'].includes(item.id)
          : ['profile', 'career', 'settings', 'help', 'integrations'].includes(item.id))
        : moreItems
  ).filter(canSee).concat(contextualMoreItems.filter((item) => canSee(item) && !contextualPaths.has(item.path)));
  const visibleAdmin = isAdmin ? adminItems.filter(canSee) : [];
  React.useEffect(() => {
    if (!isMobile || !sidebarOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') toggleSidebar(); };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', onKeyDown); };
  }, [isMobile, sidebarOpen, toggleSidebar]);
  if (!sidebarVisible && !(isMobile && sidebarOpen)) return null;
  const width = collapsed && !isMobile ? 76 : isMobile ? Math.min(320, Math.max(272, window.innerWidth - 24)) : 272;
  return <>
    {isMobile && sidebarOpen && <button type="button" aria-label={text('common.close','Закрыть')} className="fixed inset-0 z-[55] min-h-11 bg-black/50 backdrop-blur-[1px]" onClick={toggleSidebar} />}
    <motion.aside role={isMobile && sidebarOpen ? 'dialog' : undefined} aria-modal={isMobile && sidebarOpen ? true : undefined} aria-label="Навигация DentVision" data-testid="ecosystem-sidebar" data-mobile-open={isMobile ? (sidebarOpen ? 'true' : 'false') : undefined} initial={false} animate={{ width, x: isMobile && !sidebarOpen ? -width - 8 : 0 }} transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2, ease: [0.16, 1, 0.3, 1] }} className="fixed inset-y-0 left-0 z-[60] flex flex-col overflow-hidden border-r border-[var(--dv-border)] bg-[var(--dv-sidebar)]">
      <div className={cn('flex h-16 shrink-0 items-center border-b border-[var(--dv-border)] px-3', collapsed && !isMobile ? 'justify-center' : 'justify-between')}>
        <Link to="/" onClick={() => { if (isMobile) toggleSidebar(); }} aria-label="DentVision — главная" className={cn('flex min-h-11 min-w-0 items-center gap-2.5', collapsed && !isMobile && 'w-full justify-center')}>
          <Logo variant="compact" height={30} />
        </Link>
        {isMobile ? (
          <button type="button" onClick={toggleSidebar} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg p-2 text-[var(--dv-muted)]" aria-label={text('common.close','Закрыть')}><X size={18}/></button>
        ) : !collapsed ? (
          <button type="button" onClick={() => setCollapsed(true)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg p-2 text-[var(--dv-muted)]" aria-label="Свернуть меню"><ChevronRight className="rotate-180" size={17}/></button>
        ) : null}
      </div>
      <div className="px-3 pt-3">
        {collapsed && !isMobile ? (
          <div className="flex flex-col gap-1">
            {!isPatient && (
              <button type="button" onClick={() => setOpen(true)} aria-label="Поиск команд" className="flex min-h-11 w-full items-center justify-center rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] text-[var(--dv-accent)]">
                <Command size={17} aria-hidden="true"/>
              </button>
            )}
            <button type="button" onClick={() => setCollapsed(false)} aria-label="Развернуть меню" className="flex min-h-11 w-full items-center justify-center rounded-xl text-[var(--dv-muted)] hover:bg-[var(--dv-nav-hover)]">
              <ChevronRight size={17} aria-hidden="true"/>
            </button>
          </div>
        ) : !isPatient ? (
          <button type="button" onClick={() => setOpen(true)} aria-label="Поиск команд" className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] px-2.5 py-2 text-left">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--dv-accent-soft)] text-[var(--dv-accent)]"><Command size={14}/></span>
            <span className="flex-1 text-xs font-medium">Поиск</span><kbd className="rounded-md border px-1.5 py-0.5 text-[10px]">⌘K</kbd>
          </button>
        ) : null}
      </div>
      {!(partnerWorkspace && activeWorkspace) && (
        <div className={cn((collapsed && !isMobile) ? 'pt-2' : 'pt-3')}>
          <EcosystemContextCard user={user} collapsed={collapsed && !isMobile} isGuest={isGuest} onActionComplete={isMobile ? toggleSidebar : undefined} />
        </div>
      )}
      <nav data-onboarding="workspace-navigation" className="min-h-0 flex-1 overflow-y-auto px-3 py-4 [scrollbar-width:none]">
        {visibleGroups.map((group) => {
          const expanded = Boolean(openGroups[group.id])
            || group.items.some((item) => activePath(location.pathname, location.search, item.path))
            || (contextualWorkspace && !hasActiveContextualRoute && group.id === contextualGroups[0]?.id)

          return (
            <section key={group.id} className="mb-3">
              {(!collapsed || isMobile) && (
                <button
                  type="button"
                  onClick={() => setOpenGroups((value) => ({ ...value, [group.id]: !value[group.id] }))}
                  className="mb-1 flex min-h-11 w-full items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-[.12em] text-[var(--dv-muted)]"
                >
                  <span>{group.label}</span>
                  <ChevronRight size={12} className={cn(expanded && 'rotate-90')} />
                </button>
              )}
              {(expanded || collapsed) && (
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = activePath(location.pathname, location.search, item.path)
                    const navLink = (
                      <Link
                        key={item.id}
                        to={item.path}
                        aria-current={active ? 'page' : undefined}
                        aria-label={item.id === 'active-workspace' ? (active ? item.label : 'Открыть рабочий кабинет') : item.label}
                        data-testid={item.id === 'active-workspace' ? 'active-workspace-link' : undefined}
                        data-tooltip={collapsed && !isMobile ? item.label : undefined}
                        onClick={() => { if (isMobile) toggleSidebar() }}
                        className={cn(
                          'group relative flex min-h-11 w-full items-center gap-3 rounded-[11px] px-2.5 py-2 text-left transition',
                          collapsed ? 'justify-center px-2' : '',
                          active ? 'bg-[var(--dv-nav-active)] text-[var(--dv-text)]' : 'text-[var(--dv-muted)] hover:bg-[var(--dv-nav-hover)] hover:text-[var(--dv-text)]',
                        )}
                      >
                        {active && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-[var(--dv-accent)]" />}
                        <span className={cn(
                          'grid h-8 w-8 shrink-0 place-items-center rounded-[9px]',
                          active ? 'bg-[var(--dv-accent-soft)] text-[var(--dv-accent)]' : 'bg-[var(--dv-icon-bg)]',
                        )}>
                          {React.cloneElement(item.icon as React.ReactElement, { size: 17, strokeWidth: 1.8, 'aria-hidden': true })}
                        </span>
                        {(!collapsed || isMobile) && <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{item.label}</span>}
                      </Link>
                    )

                    return collapsed && !isMobile
                      ? <Tooltip key={item.id} content={item.label} side="right" delay={150} triggerClassName="w-full">{navLink}</Tooltip>
                      : navLink
                  })}
                </div>
              )}
            </section>
          )
        })}
        {visibleMore.length > 0 && <section className="mb-3"><button type="button" data-testid="sidebar-more-trigger" onClick={() => {
          if (collapsed && !isMobile) {
            setCollapsed(false);
            setOpenGroups((state) => ({ ...state, more: true }));
            return;
          }
          setOpenGroups((state) => ({ ...state, more: !state.more }));
        }} className={cn('mb-1 flex min-h-11 w-full items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-[.12em] text-[var(--dv-muted)]',collapsed&&'justify-center')}><span>{collapsed?'···':'Ещё в DentVision'}</span>{!collapsed&&<ChevronRight size={12} className={cn(openGroups.more&&'rotate-90')}/>}</button>{openGroups.more&&!collapsed&&<div className="space-y-0.5">{visibleMore.map(item=><Link key={item.id} to={item.path} onClick={() => { if (isMobile) toggleSidebar(); }} className="flex min-h-11 w-full items-center gap-3 rounded-[11px] px-2.5 py-2 text-left text-[13px] text-[var(--dv-muted)] hover:bg-[var(--dv-nav-hover)]"><span className="grid h-8 w-8 place-items-center rounded-[9px] bg-[var(--dv-icon-bg)]">{React.cloneElement(item.icon as React.ReactElement,{size:17,'aria-hidden':true})}</span><span>{item.label}</span></Link>)}</div>}</section>}
        {visibleAdmin.length > 0 && <section className="border-t border-[var(--dv-border)] pt-3"><div className="mb-1 px-2 py-1 text-[10px] font-semibold uppercase tracking-[.12em] text-[var(--dv-muted)]">Администрирование</div>{visibleAdmin.map(item=><Link key={item.id} to={item.path} onClick={() => { if (isMobile) toggleSidebar(); }} className="flex min-h-11 w-full items-center gap-3 rounded-[11px] px-2.5 py-2 text-left text-[13px] text-[var(--dv-muted)] hover:bg-[var(--dv-nav-hover)]"><span className="grid h-8 w-8 place-items-center rounded-[9px] bg-[var(--dv-icon-bg)]">{React.cloneElement(item.icon as React.ReactElement,{size:17,'aria-hidden':true})}</span><span className="min-w-0 flex-1 truncate">{item.label}</span>{item.id==='approvals'&&pendingApprovals>0&&<span className="rounded-full bg-[var(--dv-accent)] px-1.5 py-0.5 text-[10px] font-bold text-white">{pendingApprovals}</span>}</Link>)}</section>}
      </nav>
      <div className="border-t border-[var(--dv-border)] p-3"><div className={cn('flex items-center gap-2.5 rounded-xl p-2',collapsed&&!isMobile&&'justify-center')}><Avatar src={(user as any)?.avatar} name={(user as any)?.name || (user as any)?.firstName || 'User'} size="sm"/>{(!collapsed||isMobile)&&<div className="min-w-0 flex-1"><div className="truncate text-xs font-semibold">{(user as any)?.name || [(user as any)?.firstName,(user as any)?.lastName].filter(Boolean).join(' ') || 'DentVision'}</div><div className="truncate text-[10px] text-[var(--dv-muted)]">{activeWorkspace
          ? resolveWorkspaceRoleLabel(activeWorkspace.roleKey, activeWorkspace.role, activeWorkspace.roleLabel, getRoleDisplayLabel)
          : getRoleDisplayLabel((user as any)?.platformRole || (user as any)?.role) || 'Участник экосистемы'}</div></div>}{!isGuest&&(!collapsed||isMobile)&&<button type="button" onClick={logout} aria-label="Выйти" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg p-2 text-[var(--dv-muted)] hover:bg-[var(--dv-nav-hover)]"><LogOut size={15}/></button>}</div></div>
    </motion.aside>
  </>;
}
export default EcosystemSidebar;
