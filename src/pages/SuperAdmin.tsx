import { useState, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Building2, CheckCircle, Ban, AlertTriangle, Users, Banknote, Pencil, ArrowRight,
  KeyRound, Trash2, Plus, Shield, UserPlus, Eye, EyeOff, Copy, RefreshCw,
  Search, LifeBuoy, Headphones, UserCheck, Activity, ShoppingCart, GraduationCap, LogOut,
  Brain, DollarSign, Microscope, BarChart3, Accessibility, Handshake, Gauge, ClipboardList, Bot, ShieldCheck, FlaskConical,
} from 'lucide-react';
import { useToast } from '@/components/ui/ds/Toast';
import { Button } from '../components/ui/ds/Button';
import { Card } from '../components/ui/ds/Card';
import { Input, Select } from '../components/ui/ds/Input';
import { Badge } from '../components/ui/ds/Badge';
import { Modal, ConfirmModal } from '../components/ui/ds/Modal';
import { StatCard, PageHeader } from '../components/ui/ds/StatCard';
import { QueryError } from '../components/ui/ds/QueryError';
import { Skeleton } from '../components/ui/ds/Skeleton';
import { tg, fd } from '../utils/constants';
import * as api from '@/utils/api';
import { queryKeys } from '@/queries/keys';
import { useAuth } from '@/store/auth.store';
import { DV_INSTANT_TRANSITION, DV_PAGE_ENTER_TRANSITION, DV_ROW_ENTER_TRANSITION } from '@/lib/motion';

const DiagnosticsTab = lazy(() => import('./superadmin/DiagnosticsTab'));
const MarketplaceTab = lazy(() => import('./superadmin/MarketplaceTab'));
const AcademyTab = lazy(() => import('./superadmin/AcademyTab'));
const AIGovernanceTab = lazy(() => import('./superadmin/AIGovernanceTab'));
const FinanceTab = lazy(() => import('./superadmin/FinanceTab'));
const BITab = lazy(() => import('./superadmin/BITab'));
const OpsTab = lazy(() => import('./superadmin/OpsTab'));
const QualityCenterTab = lazy(() => import('./superadmin/QualityCenterTab'));
const PlatformAdminsTab = lazy(() => import('./superadmin/PlatformAdminsTab'));
const AuditLogPage = lazy(() => import('./AuditLog'));
const AgentActivityPage = lazy(() => import('./AgentActivity'));
const SecurityCompliancePage = lazy(() => import('./SecurityCompliance'));
const PartnersTab = lazy(() => import('./superadmin/PartnersTab'));
const DataIntelligenceTab = lazy(() => import('./superadmin/DataIntelligenceTab'));
import OrganizationsPage from './admin/OrganizationsPage';
import PersonsPage from './admin/PersonsPage';

const PLANS: Record<string, { name: string; price: string }> = {
  // Keep aligned with dentvision-backend/src/modules/billing/clinicSubscription.service.ts.
  starter: { name: 'Starter', price: '19 900 ₸ / мес.' },
  professional: { name: 'Professional', price: '39 900 ₸ / мес.' },
  enterprise: { name: 'Enterprise', price: '79 900 ₸ / мес.' },
};

const PLAN_BADGE: Record<string, string> = {
  starter: 'bg-[#4e8cff]/10 text-[#4e8cff] border-[#4e8cff]/20',
  professional: 'bg-dv-gold/10 text-dv-gold border-dv-gold/20',
  enterprise: 'bg-[#9b5de5]/10 text-[#9b5de5] border-[#9b5de5]/20',
};

type Tab = 'dashboard' | 'clinics' | 'users' | 'diagnostics' | 'marketplace' | 'academy' | 'ai-governance' | 'platform-finance' | 'bi' | 'data-intelligence' | 'ops' | 'support' | 'quality' | 'organizations' | 'persons' | 'partners' | 'platform-admins' | 'audit' | 'agent-activity' | 'security';

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: <Activity size={16} /> },
  { id: 'clinics', label: 'Клиники', icon: <Building2 size={16} /> },
  { id: 'users', label: 'Пользователи', icon: <Users size={16} /> },
  { id: 'diagnostics', label: 'Диагностика', icon: <Microscope size={16} /> },
  { id: 'marketplace', label: 'Маркетплейс', icon: <ShoppingCart size={16} /> },
  { id: 'academy', label: 'Academy', icon: <GraduationCap size={16} /> },
  { id: 'partners', label: 'Партнёрская программа', icon: <Handshake size={16} /> },
  { id: 'ai-governance', label: 'AI Governance', icon: <Brain size={16} /> },
  { id: 'platform-finance', label: 'Финансы', icon: <DollarSign size={16} /> },
  { id: 'bi', label: 'BI Аналитика', icon: <BarChart3 size={16} /> },
  { id: 'data-intelligence', label: 'Data Intelligence', icon: <Gauge size={16} /> },
  { id: 'ops', label: 'Ops Center', icon: <Shield size={16} /> },
  { id: 'support', label: 'Поддержка', icon: <LifeBuoy size={16} /> },
  { id: 'quality', label: 'Quality', icon: <Accessibility size={16} /> },
  { id: 'organizations', label: 'Организации', icon: <Building2 size={16} /> },
  { id: 'persons', label: 'Персоны', icon: <Users size={16} /> },
  { id: 'platform-admins', label: 'Управление Super Admin', icon: <Shield size={16} /> },
  { id: 'audit', label: 'Аудит платформы', icon: <ClipboardList size={16} /> },
  { id: 'agent-activity', label: 'Активность ИИ', icon: <Bot size={16} /> },
  { id: 'security', label: 'Безопасность аккаунта', icon: <ShieldCheck size={16} /> },
];

// Logical grouping of the tabs so the platform admin isn't a 14-tab flat bar.
const TAB_GROUPS: { id: string; label: string; tabs: Tab[] }[] = [
  { id: 'overview', label: 'Обзор', tabs: ['dashboard'] },
  { id: 'clients', label: 'Клиенты', tabs: ['clinics', 'users', 'support', 'organizations', 'persons'] },
  { id: 'ecosystem', label: 'Экосистема', tabs: ['marketplace', 'academy', 'diagnostics', 'partners'] },
  { id: 'finance', label: 'Финансы и BI', tabs: ['platform-finance', 'bi', 'data-intelligence'] },
  { id: 'control', label: 'Контроль', tabs: ['ai-governance', 'ops', 'quality'] },
  { id: 'owner', label: 'Владелец', tabs: ['platform-admins', 'audit', 'agent-activity', 'security'] },
];

// The legal Platform Owner has a governance/oversight console. Day-to-day
// tenant, partner, support and user operations belong to named SUPERADMIN operators.
const PLATFORM_OWNER_TABS = new Set<Tab>([
  'dashboard', 'quality', 'bi', 'platform-admins', 'audit', 'agent-activity', 'security',
]);

const OWNER_ONLY_TABS = new Set<Tab>(['platform-admins', 'audit', 'agent-activity', 'security']);

const TabLoader = () => (
  <div className="space-y-4">
    {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
  </div>
);

export default function SuperAdmin() {
  const reduceMotion = useReducedMotion();
  const toast = useToast();
  const { showToast } = toast;
  const qc = useQueryClient();
  const { user } = useAuth();
  const platformRole = (user as { platformRole?: string } | null)?.platformRole;
  const userRole = user?.role;
  const isPlatformOwner = String(platformRole || userRole || '').toLowerCase() === 'platform_owner';
  const canOpenPlatformConsole = isPlatformOwner || String(platformRole || userRole || '').toLowerCase() === 'superadmin';

  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(() => {
    if (!requestedTab || !TABS.some((item) => item.id === requestedTab)) return 'dashboard';
    if (isPlatformOwner && !PLATFORM_OWNER_TABS.has(requestedTab)) return 'dashboard';
    if (requestedTab === 'platform-admins' && !isPlatformOwner) return 'dashboard';
    return requestedTab;
  });
  useEffect(() => {
    const t = searchParams.get('tab') as Tab | null;
    const allowed = (value: Tab) => (!isPlatformOwner || PLATFORM_OWNER_TABS.has(value))
      && (!OWNER_ONLY_TABS.has(value) || isPlatformOwner);
    if (t && TABS.some(tab => tab.id === t) && allowed(t)) setTab(t);
    else if (t) { setTab('dashboard'); setSearchParams({}, { replace: true }); }
  }, [searchParams, isPlatformOwner]);
  const handleTabChange = (t: Tab) => {
    if (isPlatformOwner && !PLATFORM_OWNER_TABS.has(t)) return;
    if (OWNER_ONLY_TABS.has(t) && !isPlatformOwner) return;
    setTab(t);
    setSearchParams(t === 'dashboard' ? {} : { tab: t }, { replace: true });
  }
  const [search, setSearch] = useState('');

  const stats = useQuery({ queryKey: queryKeys.admin.stats, queryFn: api.getAdminStats, staleTime: 30_000 });
  const clinics = useQuery({ queryKey: queryKeys.admin.clinics, queryFn: api.getAdminClinics, enabled: !isPlatformOwner, staleTime: 30_000 });
  const users = useQuery({ queryKey: queryKeys.admin.users(), queryFn: () => api.getAdminUsers(), enabled: !isPlatformOwner, staleTime: 30_000 });
  const support = useQuery({ queryKey: queryKeys.admin.support, queryFn: api.getAdminSupport, enabled: !isPlatformOwner, staleTime: 30_000 });

  const [clinicModal, setClinicModal] = useState<false | 'create' | 'edit'>(false);
  const [editClinic, setEditClinic] = useState<any>(null);
  const [clinicForm, setClinicForm] = useState({ name: '', city: '', phone: '', address: '', plan: 'starter' });
  const [clinicCredentials, setClinicCredentials] = useState<{ clinicName: string; directorLogin: string; tempPassword: string } | null>(null);
  const [pwModal, setPwModal] = useState<any>(null);
  /** Пользователь и ассистент, удаление которых ждёт подтверждения. */
  const [toDeleteUser, setToDeleteUser] = useState<any>(null);
  const [toDeleteSupport, setToDeleteSupport] = useState<any>(null);
  const [toExpireSupport, setToExpireSupport] = useState<any>(null);
  const [toResetSupport, setToResetSupport] = useState<any>(null);
  const [supportResetCredential, setSupportResetCredential] = useState<{ name: string; email: string; tempPassword: string; sessionsRevoked: number } | null>(null);
  const [pw, setPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [userModal, setUserModal] = useState(false);
  const [userForm, setUserForm] = useState({ login: '', name: '', email: '', role: 'doctor', clinicId: '', password: '' });
  const [newUserPw, setNewUserPw] = useState<string | null>(null);
  const [supportModal, setSupportModal] = useState(false);
  const [supportForm, setSupportForm] = useState({ name: '', email: '' });
  const [newSupportPw, setNewSupportPw] = useState<string | null>(null);

  const createClinic = useMutation({
    mutationFn: api.createAdminClinic,
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: queryKeys.admin.clinics });
      qc.invalidateQueries({ queryKey: queryKeys.admin.stats });
      showToast('Клиника создана. Временные данные директора доступны один раз в защищённом окне.', 'success');
      setClinicCredentials({ clinicName: d.name, directorLogin: d.directorLogin, tempPassword: d.tempPassword });
      setClinicModal(false);
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const updateClinic = useMutation({
    mutationFn: ({ id, ...rest }: any) => api.updateAdminClinic(id, rest),
    onSuccess: () => { qc.invalidateQueries({ queryKey: queryKeys.admin.clinics }); showToast('Клиника обновлена', 'success'); setClinicModal(false); },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const toggleClinic = useMutation({
    mutationFn: api.toggleAdminClinic,
    onSuccess: () => { qc.invalidateQueries({ queryKey: queryKeys.admin.clinics }); showToast('Статус обновлён', 'info'); },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const changePlan = useMutation({
    mutationFn: ({ id, plan }: any) => api.changeAdminClinicPlan(id, plan),
    onSuccess: () => { qc.invalidateQueries({ queryKey: queryKeys.admin.clinics }); showToast('Тариф изменён', 'success'); },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const extendSub = useMutation({
    mutationFn: ({ id, months }: any) => api.extendAdminClinic(id, months),
    onSuccess: () => { qc.invalidateQueries({ queryKey: queryKeys.admin.clinics }); showToast('Подписка продлена', 'success'); },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const resetPw = useMutation({
    mutationFn: ({ id, password }: any) => api.resetAdminUserPassword(id, password),
    onSuccess: () => { showToast('Пароль сброшен', 'success'); setPwModal(null); setPw(''); },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const createUser = useMutation({
    mutationFn: api.createAdminUser,
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: queryKeys.admin.users() });
      if (d.tempPassword) {
        setNewUserPw(d.tempPassword);
        showToast('Пользователь создан. Временный пароль доступен один раз.', 'success');
      } else {
        showToast('Пользователь создан, но временный пароль не получен.', 'warning');
        setUserModal(false);
      }
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const deleteUser = useMutation({
    mutationFn: api.deleteAdminUser,
    onSuccess: () => { qc.invalidateQueries({ queryKey: queryKeys.admin.users() }); showToast('Пользователь удалён', 'success'); },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const createSupport = useMutation({
    mutationFn: api.createAdminSupport,
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: queryKeys.admin.support });
      if (d.tempPassword) {
        // Keep the modal open until the one-time credential has been handed off.
        setNewSupportPw(d.tempPassword);
        showToast('Сотрудник поддержки создан', 'success');
      } else {
        showToast('Сотрудник создан, но временный пароль не получен', 'warning');
        setSupportModal(false);
      }
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const deleteSupport = useMutation({
    mutationFn: api.deleteAdminSupport,
    onSuccess: () => { qc.invalidateQueries({ queryKey: queryKeys.admin.support }); showToast('Ассистент удалён', 'success'); },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const expireSupportSessions = useMutation({
    mutationFn: api.expireAdminSupportSessions,
    onSuccess: (result) => {
      showToast(`Отозвано активных сессий: ${result.sessionsRevoked}`, 'success');
      setToExpireSupport(null);
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const resetSupportPassword = useMutation({
    mutationFn: (target: any) => api.resetAdminSupportPassword(target.id),
    onSuccess: (result) => {
      setToResetSupport(null);
      setSupportResetCredential({
        name: result.name,
        email: toResetSupport?.email || '',
        tempPassword: result.tempPassword,
        sessionsRevoked: result.sessionsRevoked,
      });
      qc.invalidateQueries({ queryKey: queryKeys.admin.support });
      showToast('Пароль поддержки заменён, старые сессии отозваны.', 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  if (!canOpenPlatformConsole) {
    return <Navigate to="/" replace />;
  }

  const s = stats.data;
  const clinicList = clinics.data || [];
  const userList = users.data || [];
  const supportList = support.data || [];

  const filterBySearch = (list: any[], fields: string[]) =>
    list.filter((item) => !search || fields.some((f) => String(item[f] || '').toLowerCase().includes(search.toLowerCase())));

  const copyToClip = (text: string) => { navigator.clipboard?.writeText(text); showToast('Скопировано', 'info'); };

  const renderTab = () => {
    switch (tab) {
      case 'diagnostics': return <Suspense fallback={<TabLoader />}><DiagnosticsTab /></Suspense>;
      case 'marketplace': return <Suspense fallback={<TabLoader />}><MarketplaceTab /></Suspense>;
      case 'academy': return <Suspense fallback={<TabLoader />}><AcademyTab /></Suspense>;
      case 'partners': return <Suspense fallback={<TabLoader />}><PartnersTab /></Suspense>;
      case 'ai-governance': return <Suspense fallback={<TabLoader />}><AIGovernanceTab /></Suspense>;
      case 'platform-finance': return <Suspense fallback={<TabLoader />}><FinanceTab /></Suspense>;
      case 'bi': return <Suspense fallback={<TabLoader />}><BITab /></Suspense>;
      case 'data-intelligence': return <Suspense fallback={<TabLoader />}><DataIntelligenceTab /></Suspense>;
      case 'ops': return <Suspense fallback={<TabLoader />}><OpsTab /></Suspense>;
      case 'quality': return <Suspense fallback={<TabLoader />}><QualityCenterTab /></Suspense>;
      case 'platform-admins': return isPlatformOwner ? <Suspense fallback={<TabLoader />}><PlatformAdminsTab /></Suspense> : null;
      case 'audit': return isPlatformOwner ? <Suspense fallback={<TabLoader />}><AuditLogPage /></Suspense> : null;
      case 'agent-activity': return isPlatformOwner ? <Suspense fallback={<TabLoader />}><AgentActivityPage /></Suspense> : null;
      case 'security': return isPlatformOwner ? <Suspense fallback={<TabLoader />}><SecurityCompliancePage /></Suspense> : null;
      case 'organizations': return <OrganizationsPage />;
      case 'persons': return <PersonsPage />;
      case 'dashboard': {
        // Attention feed: expiring / expired / blocked clinics, soonest first.
        type AttnRow = { c: any; daysLeft: number | null; blocked: boolean; expiring: boolean; expired: boolean };
        const attention: AttnRow[] = clinicList
          .map((c: any): AttnRow => {
            const end = c.subscription?.endDate ? new Date(c.subscription.endDate) : null;
            const daysLeft = end ? Math.floor((end.getTime() - Date.now()) / 86400000) : null;
            return {
              c,
              daysLeft,
              blocked: !c.active,
              expiring: daysLeft != null && daysLeft >= 0 && daysLeft <= 7,
              expired: daysLeft != null && daysLeft < 0,
            };
          })
          .filter((x: AttnRow) => x.blocked || x.expiring || x.expired)
          .sort((a: AttnRow, b: AttnRow) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999))
          .slice(0, 8);

        const Stat = ({ label, value, icon, tab }: { label: string; value: string | number; icon: ReactNode; tab: Tab }) => {
          const canNavigate = !isPlatformOwner || PLATFORM_OWNER_TABS.has(tab)
          return (
            <StatCard
              label={label}
              value={value}
              icon={icon}
              onClick={canNavigate ? () => handleTabChange(tab) : undefined}
              className={canNavigate ? 'h-full text-left' : 'h-full'}
            />
          )
        };

        if (isPlatformOwner) {
          return (
            <div data-testid="platform-owner-dashboard" className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold text-txt-primary">Сводка платформы</h2>
                  <p className="mt-1 text-sm text-txt-muted">Агрегированные показатели экосистемы и контроль привилегированного доступа.</p>
                </div>
                <Badge variant="info">Надзор владельца</Badge>
              </div>

              {s ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6 sm:gap-3">
                  <StatCard label="Активные организации" value={s.activeOrganizations ?? '—'} hint="Не архивированы" icon={<Building2 size={17} />} />
                  <StatCard label="Диагностические центры" value={s.activeDiagnosticCenters ?? '—'} hint="Активные" icon={<Microscope size={17} />} />
                  <StatCard label="Медицинские лаборатории" value={s.activeMedicalLabs ?? '—'} hint="Активные" icon={<FlaskConical size={17} />} />
                  <StatCard label="Поставщики" value={s.activeSuppliers ?? '—'} hint="Проверены и допущены" icon={<ShoppingCart size={17} />} />
                  <StatCard label="Академии" value={s.academies ?? '—'} hint="Зарегистрированные" icon={<GraduationCap size={17} />} />
                  <StatCard label="Super Admin операторы" value={`${s.activeSuperAdmins ?? '—'} / ${s.totalSuperAdmins ?? '—'}`} hint="Активные / всего" icon={<ShieldCheck size={17} />} />
                </div>
              ) : (
                <Card><p className="py-5 text-sm text-txt-muted">Агрегированная сводка платформы пока недоступна.</p></Card>
              )}

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <Card padding="lg" className="flex h-full flex-col gap-3">
                  <div className="flex items-center gap-2 text-txt-primary">
                    <ShieldCheck size={18} />
                    <h3 className="text-sm font-semibold">Привилегированные операторы</h3>
                  </div>
                  <p className="flex-1 text-sm leading-6 text-txt-muted">Создание отдельных учётных записей Super Admin, отзыв сессий и сброс доступа. Роль владельца нельзя назначить из этого списка.</p>
                  <Button variant="secondary" className="w-full min-h-11" onClick={() => handleTabChange('platform-admins')}>Управление Super Admin</Button>
                </Card>

                <Card padding="lg" className="flex h-full flex-col gap-3">
                  <div className="flex items-center gap-2 text-txt-primary">
                    <ClipboardList size={18} />
                    <h3 className="text-sm font-semibold">Аудит платформы</h3>
                  </div>
                  <p className="flex-1 text-sm leading-6 text-txt-muted">Проверка административных изменений, действий с привилегированными аккаунтами и истории операций.</p>
                  <Button variant="secondary" className="w-full min-h-11" onClick={() => handleTabChange('audit')}>Открыть аудит</Button>
                </Card>

                <Card padding="lg" className="flex h-full flex-col gap-3">
                  <div className="flex items-center gap-2 text-txt-primary">
                    <Accessibility size={18} />
                    <h3 className="text-sm font-semibold">Качество и устойчивость</h3>
                  </div>
                  <p className="flex-1 text-sm leading-6 text-txt-muted">Агрегированное состояние системы, доступность, производительность и результаты контрольных проверок.</p>
                  <Button variant="secondary" className="w-full min-h-11" onClick={() => handleTabChange('quality')}>Quality Center</Button>
                </Card>

                <Card padding="lg" className="flex h-full flex-col gap-3">
                  <div className="flex items-center gap-2 text-txt-primary">
                    <BarChart3 size={18} />
                    <h3 className="text-sm font-semibold">Экономика экосистемы</h3>
                  </div>
                  <p className="flex-1 text-sm leading-6 text-txt-muted">Платформенные агрегаты, динамика и юнит-экономика без доступа к клиническим рабочим спискам.</p>
                  <Button variant="secondary" className="w-full min-h-11" onClick={() => handleTabChange('bi')}>Открыть BI</Button>
                </Card>

                <Card padding="lg" className="flex h-full flex-col gap-3">
                  <div className="flex items-center gap-2 text-txt-primary">
                    <Bot size={18} />
                    <h3 className="text-sm font-semibold">Активность ИИ</h3>
                  </div>
                  <p className="flex-1 text-sm leading-6 text-txt-muted">Контроль событий и активности AI-агентов на уровне платформы.</p>
                  <Button variant="secondary" className="w-full min-h-11" onClick={() => handleTabChange('agent-activity')}>Открыть активность</Button>
                </Card>

                <Card padding="lg" className="flex h-full flex-col gap-3">
                  <div className="flex items-center gap-2 text-txt-primary">
                    <Shield size={18} />
                    <h3 className="text-sm font-semibold">Безопасность аккаунта</h3>
                  </div>
                  <p className="flex-1 text-sm leading-6 text-txt-muted">Проверка защиты текущего аккаунта владельца и его активных сессий.</p>
                  <Button variant="secondary" className="w-full min-h-11" onClick={() => handleTabChange('security')}>Проверить безопасность</Button>
                </Card>
              </div>

              <Card padding="lg" className="space-y-2">
                <h3 className="text-sm font-semibold text-txt-primary">Разделение полномочий</h3>
                <p className="text-sm leading-6 text-txt-muted">Владелец платформы отвечает за надзор, привилегированный доступ, аудит и агрегированную аналитику. Ежедневная работа с клиниками, партнёрами, пользователями и обращениями остаётся в отдельных кабинетах назначенных Super Admin операторов. Эти роли не объединяются.</p>
                <p className="text-xs leading-5 text-txt-muted">Оценочный MRR клиник считается по активным тарифам и не является суммой полученных платежей или бухгалтерской выручкой.</p>
              </Card>
            </div>
          );
        }

        return (
          <div className="space-y-6">
            {s && (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-4">
                <Stat label="Клиник" value={s.totalClinics} icon={<Building2 size={18} />} tab="clinics" />
                <Stat label="Активных" value={s.activeClinics} icon={<CheckCircle size={18} />} tab="clinics" />
                <Stat label="Заблокировано" value={s.blockedClinics} icon={<Ban size={18} />} tab="clinics" />
                <Stat label="Истекают" value={s.expiringSoon} icon={<AlertTriangle size={18} />} tab="clinics" />
                <Stat label="Пользователей" value={s.totalUsers} icon={<Users size={18} />} tab="users" />
                <Stat label="Оценочный MRR клиник" value={tg(s.mrr)} icon={<Banknote size={18} />} tab="platform-finance" />
              </div>
            )}

            <Card padding="none">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-bdr-subtle">
                <h3 className="text-sm font-semibold text-txt-primary flex items-center gap-2">
                  <AlertTriangle size={15} className="text-warning" /> Требуют внимания
                </h3>
                {!isPlatformOwner && <button onClick={() => handleTabChange('clinics')} className="text-xs text-dv-gold hover:text-dv-gold-light min-h-11">Все клиники</button>}
              </div>
              {attention.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-txt-muted">{isPlatformOwner ? 'Детальные списки клиник и действия с подписками доступны Super Admin операторам.' : 'Всё в порядке — нет истекающих или заблокированных клиник.'}</div>
              ) : (
                <div className="divide-y divide-bdr-subtle/60">
                  {attention.map(({ c, daysLeft, blocked, expired }) => (
                    <div key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-txt-primary truncate">{c.name}</div>
                        <div className="text-xs text-txt-muted">{c.city || '—'} · {PLANS[c.plan]?.name || c.plan}</div>
                      </div>
                      <Badge size="sm" variant={blocked ? 'error' : expired ? 'error' : 'warning'} dot>
                        {blocked ? 'Заблокирована' : expired ? 'Истекла' : `Истекает через ${daysLeft} дн.`}
                      </Badge>
                      {!isPlatformOwner && <div className="flex gap-1">
                        {blocked ? (
                          <Button size="xs" variant="ghost" className="min-h-11" onClick={() => toggleClinic.mutate(c.id)}>Активировать</Button>
                        ) : (
                          <>
                            <Button size="xs" variant="ghost" className="min-h-11" onClick={() => extendSub.mutate({ id: c.id, months: 1 })}>+1 мес</Button>
                            <Button size="xs" variant="ghost" className="min-h-11" onClick={() => extendSub.mutate({ id: c.id, months: 3 })}>+3 мес</Button>
                          </>
                        )}
                      </div>}
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
              <StatCard label="Записи сегодня" value={s?.todayAppointments ?? '—'} hint="По календарной дате платформы" icon={<Activity size={16} />} />
              <StatCard label="Новые клиники" value={s?.newClinicsThisMonth ?? '—'} hint="С начала месяца" icon={<Building2 size={16} />} />
              <StatCard label="Сотрудники поддержки" value={s?.supportActive ?? '—'} hint="Активных учётных записей" icon={<Headphones size={16} />} />
              <StatCard label="Открытые обращения" value={s?.openSupportTickets ?? '—'} hint="Все статусы кроме закрытых" icon={<LifeBuoy size={16} />} tone="warning" />
            </div>
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-txt-primary">Состояние экосистемы</h3>
                <span className="text-xs text-txt-muted">Часовой пояс метрик: {s?.platformTimeZone || 'Asia/Almaty'}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
                <StatCard label="Активные организации" value={s?.activeOrganizations ?? '—'} hint="Не архивированы" icon={<Building2 size={16} />} />
                <StatCard label="Диагностические центры" value={s?.activeDiagnosticCenters ?? '—'} hint="Активные" icon={<Microscope size={16} />} />
                <StatCard label="Медицинские лаборатории" value={s?.activeMedicalLabs ?? '—'} hint="Активные" icon={<FlaskConical size={16} />} />
                <StatCard label="Поставщики" value={s?.activeSuppliers ?? '—'} hint="Проверены и допущены к работе" icon={<ShoppingCart size={16} />} />
                <StatCard label="Академии" value={s?.academies ?? '—'} hint="Зарегистрированные" icon={<GraduationCap size={16} />} />
                <StatCard label="Super Admin операторы" value={`${s?.activeSuperAdmins ?? '—'} / ${s?.totalSuperAdmins ?? '—'}`} hint="Активные / всего" icon={<ShieldCheck size={16} />} />
              </div>
            </div>
            <p className="text-xs leading-5 text-txt-muted">Оценочный MRR рассчитывается по текущим активным тарифам клиник и прайс-листу платформы. Это не сумма фактически полученных платежей и не бухгалтерская выручка.</p>
          </div>
        );
      }
      case 'clinics': return (
        <>
          <div className="flex flex-wrap justify-end mb-2">
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-txt-muted" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Поиск..."
                  className="pl-8 pr-3 py-1.5 min-h-11 rounded-lg bg-surface-2 border border-bdr-subtle text-sm text-txt-primary placeholder:text-txt-muted focus:outline-none focus:ring-1 focus:ring-dv-gold/50 w-56" />
              </div>
              <Button icon={<Plus size={16} />} className="min-h-11" onClick={() => { setEditClinic(null); setClinicForm({ name: '', city: '', phone: '', address: '', plan: 'starter' }); setClinicModal('create'); }}>Клиника</Button>
            </div>
          </div>
          <Card padding="none">
            <div className="overflow-x-auto rounded-xl overscroll-x-contain">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-bdr-subtle">
                    {['Клиника', 'Контакты', 'Тариф', 'Подписка', 'Статус', 'Действия'].map(h => (
                      <th key={h} scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <AnimatePresence>
                    {filterBySearch(clinicList, ['name', 'city']).map((c: any) => {
                      const sub = c.subscription;
                      const endDate = sub?.endDate ? new Date(sub.endDate) : null;
                      const daysLeft = endDate ? Math.floor((endDate.getTime() - Date.now()) / 86400000) : null;
                      const isExpiring = daysLeft !== null && daysLeft <= 7 && daysLeft >= 0;
                      const isExpired = daysLeft !== null && daysLeft < 0;
                      return (
                        <motion.tr
                          key={c.id}
                          layout={!reduceMotion}
                          initial={reduceMotion ? false : { opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={reduceMotion ? undefined : { opacity: 0 }}
                          transition={reduceMotion ? DV_INSTANT_TRANSITION : DV_ROW_ENTER_TRANSITION}
                          className="border-b border-bdr-subtle/50 transition-colors hover:bg-surface-raised/70"
                        >
                          <td className="px-4 py-3">
                            <div className="text-sm font-semibold text-txt-primary">{c.name}</div>
                            <div className="text-xs text-txt-muted">{c.city || '—'} · {c._count?.memberships ?? 0} сотр. · {c._count?.patients ?? 0} пациен.</div>
                          </td>
                          <td className="px-4 py-3 text-sm text-txt-secondary">
                            <div>{c.phone || '—'}</div>
                          </td>
                          <td className="px-4 py-3">
                            <Badge size="sm" className={PLAN_BADGE[c.plan || '']}>{PLANS[c.plan]?.name || c.plan}</Badge>
                            <div className="mt-1">
                              <Select value={c.plan || ''} onChange={e => changePlan.mutate({ id: c.id, plan: e.target.value })}
                                options={Object.entries(PLANS).map(([k, v]) => ({ value: k, label: v.name }))} className="w-auto min-w-[90px] h-7 text-xs px-2" />
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {endDate ? (
                              <div>
                                <div className={`text-xs font-medium ${isExpired ? 'text-error' : isExpiring ? 'text-warning' : 'text-txt-muted'}`}>
                                  {isExpired ? 'Истекла' : `${daysLeft} дн.`}
                                </div>
                                <div className="text-xs text-txt-muted mb-1">{fd(sub.endDate)}</div>
                                <div className="flex gap-1">
                                  <Button size="xs" variant="ghost" className="min-h-11" onClick={() => extendSub.mutate({ id: c.id, months: 1 })}>+1</Button>
                                  <Button size="xs" variant="ghost" className="min-h-11" onClick={() => extendSub.mutate({ id: c.id, months: 3 })}>+3</Button>
                                </div>
                              </div>
                            ) : <span className="text-xs text-txt-muted">—</span>}
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={c.active ? 'success' : 'error'} size="sm" dot>{c.active ? 'Активна' : 'Заблокирована'}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex gap-1">
                              <Button size="icon-sm" variant="ghost" className="min-h-11" aria-label="Редактировать" onClick={() => { setEditClinic(c); setClinicForm({ name: c.name, city: c.city || '', phone: c.phone || '', address: c.address || '', plan: c.plan || 'starter' }); setClinicModal('edit'); }}><Pencil size={14} /></Button>
                              <Button size="icon-sm" variant="ghost" className="min-h-11" aria-label={c.active ? 'Заблокировать' : 'Активировать'} onClick={() => toggleClinic.mutate(c.id)}>{c.active ? <Ban size={14} /> : <CheckCircle size={14} />}</Button>
                            </div>
                          </td>
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>
                  {clinicList.length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-12 text-center text-txt-muted text-sm">Нет клиник</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      );
      case 'users': return (
        <>
          <div className="flex flex-wrap justify-end mb-2">
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-txt-muted" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Поиск..."
                  className="pl-8 pr-3 py-1.5 min-h-11 rounded-lg bg-surface-2 border border-bdr-subtle text-sm text-txt-primary placeholder:text-txt-muted focus:outline-none focus:ring-1 focus:ring-dv-gold/50 w-56" />
              </div>
              <Button icon={<UserPlus size={16} />} className="min-h-11" onClick={() => { setUserForm({ login: '', name: '', email: '', role: 'doctor', clinicId: '', password: '' }); setNewUserPw(null); setUserModal(true); }}>Пользователь</Button>
            </div>
          </div>
          <Card padding="none">
            <div className="overflow-x-auto rounded-xl overscroll-x-contain">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-bdr-subtle">
                    {['Пользователь', 'Логин', 'Роль', 'Клиника', 'Действия'].map(h => (
                      <th key={h} scope="col" className="sticky top-0 z-[1] border-b border-bdr-subtle bg-surface-1/95 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filterBySearch(userList, ['name', 'login', 'email']).map((u: any) => (
                    <tr key={u.id} className="border-b border-bdr-subtle/50 transition-colors hover:bg-surface-raised/70">
                      <td className="px-4 py-3">
                        <div className="text-sm font-semibold text-txt-primary">{u.name}</div>
                        <div className="text-xs text-txt-muted">{u.email || '—'}</div>
                      </td>
                      <td className="px-4 py-3 text-sm font-mono text-txt-secondary">{u.login}</td>
                      <td className="px-4 py-3"><Badge size="xs">{u.role}</Badge></td>
                      <td className="px-4 py-3 text-sm text-txt-muted">{u.clinicName || '—'}</td>
                      <td className="px-4 py-3">
                        <div className="flex gap-1">
                          <Button aria-label="Reset password" size="icon-sm" variant="ghost" className="min-h-11" title="Reset password" onClick={() => { setPwModal(u); setPw(''); }}><KeyRound size={14} /></Button>
                          <Button aria-label="Delete user" size="icon-sm" variant="danger" className="min-h-11" title="Delete user" onClick={() => setToDeleteUser(u)}><Trash2 size={14} /></Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {userList.length === 0 && (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-txt-muted text-sm">Нет пользователей</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      );
      case 'support': return (
        <>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-txt-muted">Управление учётными записями команды поддержки. Сами обращения, назначения и эскалации находятся в очереди поддержки.</p>
            <div className="flex flex-wrap gap-2">
              <a href="/help?view=queue" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-dv-gold/30 px-4 text-sm font-semibold text-dv-gold hover:bg-dv-gold/5">Очередь обращений <ArrowRight size={15} /></a>
              <Button icon={<Headphones size={16} />} className="min-h-11" onClick={() => { setSupportForm({ name: '', email: '' }); setNewSupportPw(null); setSupportModal(true); }}>Добавить сотрудника</Button>
            </div>
          </div>
          <Card padding="none">
            <div className="overflow-x-auto rounded-xl overscroll-x-contain">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-bdr-subtle">
                    {['Сотрудник', 'Email / логин', 'Роль', 'Создан', 'Действия'].map(h => (
                      <th key={h} scope="col" className="sticky top-0 z-[1] border-b border-bdr-subtle bg-surface-1/95 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {supportList.map((u: any) => (
                    <tr key={u.id} className="border-b border-bdr-subtle/50 transition-colors hover:bg-surface-raised/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full bg-dv-gold/10 flex items-center justify-center text-dv-gold"><Headphones size={14} /></div>
                          <div><div className="text-sm font-semibold text-txt-primary">{u.name}</div><Badge size="xs" className="mt-0.5">{u.platformRole || u.role}</Badge></div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm font-mono text-txt-secondary">{u.email || u.login || '—'}</td>
                      <td className="px-4 py-3"><Badge size="xs">Доступ к обращениям</Badge></td>
                      <td className="px-4 py-3 text-xs text-txt-muted">{u.createdAt ? fd(u.createdAt) : '—'}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <Button aria-label="Сбросить пароль поддержки" size="icon-sm" variant="ghost" className="min-h-11" title="Сбросить пароль и отозвать сессии" onClick={() => setToResetSupport(u)}><KeyRound size={14} /></Button>
                          <Button aria-label="Завершить все сессии" size="icon-sm" variant="ghost" className="min-h-11" title="Завершить все сессии" onClick={() => setToExpireSupport(u)}><LogOut size={14} /></Button>
                          <Button aria-label="Delete assistant" size="icon-sm" variant="danger" className="min-h-11" title="Delete assistant" onClick={() => setToDeleteSupport(u)}><Trash2 size={14} /></Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {supportList.length === 0 && (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-txt-muted text-sm">Нет сотрудников поддержки. Добавьте сотрудника, которому нужны доступы к очереди обращений.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      );
      default: return null;
    }
  };

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduceMotion ? DV_INSTANT_TRANSITION : DV_PAGE_ENTER_TRANSITION}
      className="dv-page mx-auto w-full max-w-[1680px] min-w-0 space-y-5 overflow-x-hidden p-3 sm:p-5 xl:p-6"
    >
      <PageHeader
        eyebrow={isPlatformOwner ? 'ВЛАДЕЛЕЦ ПЛАТФОРМЫ' : 'СИСТЕМНОЕ УПРАВЛЕНИЕ'}
        title={isPlatformOwner ? 'Управление DentVision' : 'Управление платформой'}
        subtitle={isPlatformOwner ? 'PLATFORM_OWNER · Владелец платформы' : 'SUPERADMIN · Операционное администрирование'}
        icon={<Shield size={20} />}
                actions={<Button icon={<RefreshCw size={16} />} variant="ghost" className="min-h-11" onClick={() => qc.invalidateQueries()}>Обновить</Button>}
      />

      {/* Сводка платформы читает `stats.data`, а списки клиник, пользователей
          и обращений — `|| []`. На упавшем запросе это давало пустую, но
          совершенно правдоподобную платформу. */}
      {(stats.isError || (!isPlatformOwner && (clinics.isError || users.isError || support.isError))) && (
        <QueryError
          what="данные платформы"
          onRetry={() => {
            stats.refetch();
            if (!isPlatformOwner) { clinics.refetch(); users.refetch(); support.refetch(); }
          }}
        />
      )}

      {(() => {
        const visibleGroups = TAB_GROUPS
          .map((group) => ({
            ...group,
            label: isPlatformOwner && group.id === 'finance' ? 'Аналитика' : group.label,
            tabs: group.tabs.filter((id) => (!isPlatformOwner || PLATFORM_OWNER_TABS.has(id))
              && (!OWNER_ONLY_TABS.has(id) || isPlatformOwner)),
          }))
          .filter((group) => group.tabs.length > 0);
        const activeGroup = visibleGroups.find((g) => g.tabs.includes(tab)) || visibleGroups[0];
        const groupTabs = TABS.filter((t) => activeGroup.tabs.includes(t.id));
        return (
          <div className="space-y-2">
            <div role="group" aria-label="Группы разделов платформы" className="flex gap-1 overflow-x-auto rounded-2xl border border-bdr-subtle bg-surface-2/65 p-1.5 shadow-elev-1">
              {visibleGroups.map((g) => {
                const active = g.id === activeGroup.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => { handleTabChange(g.tabs.includes(tab) ? tab : g.tabs[0]); setSearch(''); }}
                    className={`min-h-11 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50 ${active ? 'bg-surface-raised text-txt-primary shadow-elev-1' : 'text-txt-muted hover:bg-surface-raised/60 hover:text-txt-secondary'}`}
                  >
                    {g.label}
                  </button>
                );
              })}
            </div>
            {groupTabs.length > 1 && (
              <div role="group" aria-label={`Разделы группы: ${activeGroup.label}`} className="flex min-w-0 gap-1 overflow-x-auto rounded-2xl border border-bdr-subtle bg-surface-raised/55 p-1.5 px-2">
                {groupTabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={tab === t.id}
                    onClick={() => { handleTabChange(t.id); setSearch(''); }}
                    className={`flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50 ${tab === t.id ? 'bg-dv-gold/10 font-semibold text-dv-gold' : 'text-txt-muted hover:bg-surface-2/70 hover:text-txt-secondary'}`}
                  >
                    {t.icon}{t.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {renderTab()}

      <Modal open={!!clinicModal} onClose={() => setClinicModal(false)} title={clinicModal === 'edit' ? 'Редактировать клинику' : 'Новая клиника'}>
        <form onSubmit={e => { e.preventDefault(); if (!clinicForm.name.trim()) { showToast('Введите название', 'warning'); return; } if (clinicModal === 'edit' && editClinic) updateClinic.mutate({ id: editClinic.id, ...clinicForm }); else createClinic.mutate(clinicForm); }} className="space-y-4 max-w-full overflow-x-hidden">
          <Input label="Название *" value={clinicForm.name} onChange={e => setClinicForm({ ...clinicForm, name: e.target.value })} required />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Город" value={clinicForm.city} onChange={e => setClinicForm({ ...clinicForm, city: e.target.value })} />
            <Input label="Телефон" value={clinicForm.phone} onChange={e => setClinicForm({ ...clinicForm, phone: e.target.value })} />
          </div>
          <Input label="Адрес" value={clinicForm.address} onChange={e => setClinicForm({ ...clinicForm, address: e.target.value })} />
          {clinicModal === 'create' && (
            <Select label="Тариф" value={clinicForm.plan} onChange={e => setClinicForm({ ...clinicForm, plan: e.target.value })}
              options={Object.entries(PLANS).map(([k, v]) => ({ value: k, label: `${v.name} (${v.price})` }))} />
          )}
          {clinicModal === 'create' && (
            <div className="bg-dv-gold/5 border border-dv-gold/20 rounded-lg p-3 text-xs text-txt-secondary">
              Будет создан аккаунт директора с логином <code>admin_&lt;slug&gt;</code> и временным паролем.
            </div>
          )}
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="submit" className="min-h-11" loading={createClinic.isPending || updateClinic.isPending}>{clinicModal === 'edit' ? 'Сохранить' : 'Создать клинику'}</Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setClinicModal(false)}>Отмена</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(clinicCredentials)} onClose={() => setClinicCredentials(null)} title="Данные директора — показать один раз" size="md">
        {clinicCredentials && (
          <div className="space-y-4">
            <p className="text-sm text-txt-secondary">Клиника: <strong className="text-txt-primary">{clinicCredentials.clinicName}</strong></p>
            <div className="rounded-lg border border-dv-gold/25 bg-dv-gold/5 p-4">
              <p className="text-xs text-txt-muted">Логин директора</p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <code className="break-all text-sm text-txt-primary">{clinicCredentials.directorLogin}</code>
                <Button size="icon-sm" variant="ghost" aria-label="Скопировать логин директора" onClick={() => copyToClip(clinicCredentials.directorLogin)}><Copy size={14}/></Button>
              </div>
              <p className="mt-4 text-xs text-txt-muted">Временный пароль</p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <code className="break-all text-base font-mono text-txt-primary">{clinicCredentials.tempPassword}</code>
                <Button size="icon-sm" variant="ghost" aria-label="Скопировать временный пароль" onClick={() => copyToClip(clinicCredentials.tempPassword)}><Copy size={14}/></Button>
              </div>
            </div>
            <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs leading-5 text-txt-secondary">Передайте данные директору по отдельному защищённому каналу. Не отправляйте пароль в тикет, общий чат или массовую рассылку. После закрытия окна пароль повторно не появится.</p>
            <Button className="min-h-11 w-full" onClick={() => setClinicCredentials(null)}>Данные переданы безопасно</Button>
          </div>
        )}
      </Modal>

      <Modal open={userModal} onClose={() => { setUserModal(false); setNewUserPw(null); }} title="Новый пользователь">
        {newUserPw ? (
          <div className="space-y-4 max-w-full overflow-x-hidden">
            <div className="bg-success/10 border border-success/20 rounded-lg p-4 text-center">
              <UserCheck size={24} className="mx-auto text-success mb-2" />
              <p className="text-sm text-txt-primary font-medium">Пользователь создан!</p>
              <p className="text-xs text-txt-muted mt-1">Пароль:</p>
              <div className="mt-2 flex items-center justify-center gap-2">
                <code className="text-lg font-mono text-dv-gold bg-surface-2 px-3 py-1 rounded">{newUserPw}</code>
                <Button aria-label="Copy password" size="icon-sm" variant="ghost" title="Copy password" onClick={() => copyToClip(newUserPw)}><Copy size={14} /></Button>
              </div>
            </div>
            <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-txt-secondary">Пароль показывается один раз. Передайте его пользователю по отдельному защищённому каналу, не в тикет или общий чат.</div>
            <Button className="w-full min-h-11" onClick={() => { setNewUserPw(null); setUserModal(false); setUserForm({ login: '', name: '', email: '', role: 'doctor', clinicId: '', password: '' }); }}>Данные переданы безопасно</Button>
          </div>
        ) : (
          <form onSubmit={e => { e.preventDefault(); if (!userForm.login.trim() || !userForm.name.trim()) { showToast('Логин и имя обязательны', 'warning'); return; } createUser.mutate(userForm); }} className="space-y-4 max-w-full overflow-x-hidden">
            <Input label="Логин *" value={userForm.login} onChange={e => setUserForm({ ...userForm, login: e.target.value })} required />
            <Input label="Имя *" value={userForm.name} onChange={e => setUserForm({ ...userForm, name: e.target.value })} required />
            <Input label="Email" value={userForm.email} onChange={e => setUserForm({ ...userForm, email: e.target.value })} type="email" />
            <Select label="Роль" value={userForm.role} onChange={e => setUserForm({ ...userForm, role: e.target.value })}
              options={[{ value: 'doctor', label: 'Врач' }, { value: 'assistant', label: 'Ассистент' }, { value: 'admin', label: 'Администратор' }, { value: 'reception', label: 'Регистратор' }, { value: 'manager', label: 'Менеджер' }, { value: 'laboratory', label: 'Лаборант' }, { value: 'owner', label: 'Руководитель' }]} />
            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="submit" className="min-h-11" loading={createUser.isPending}>Создать</Button>
              <Button type="button" variant="ghost" className="min-h-11" onClick={() => setUserModal(false)}>Отмена</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={supportModal} onClose={() => { setSupportModal(false); setNewSupportPw(null); }} title="Новый сотрудник поддержки">
        {newSupportPw ? (
          <div className="space-y-4 max-w-full overflow-x-hidden">
            <div className="bg-success/10 border border-success/20 rounded-lg p-4 text-center">
              <Headphones size={24} className="mx-auto text-success mb-2" />
              <p className="text-sm text-txt-primary font-medium">Учётная запись сотрудника поддержки создана</p>
              <div className="mt-2 flex items-center justify-center gap-2">
                <code className="text-lg font-mono text-dv-gold bg-surface-2 px-3 py-1 rounded">{newSupportPw}</code>
                <Button aria-label="Copy password" size="icon-sm" variant="ghost" title="Copy password" onClick={() => copyToClip(newSupportPw)}><Copy size={14} /></Button>
              </div>
            </div>
            <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-txt-secondary">Пароль показывается только сейчас. Передайте его сотруднику по отдельному защищённому каналу. Не отправляйте пароль в тикет, email-рассылку или общий чат.</div>
            <Button className="w-full min-h-11" onClick={() => { setNewSupportPw(null); setSupportModal(false); setSupportForm({ name: '', email: '' }); }}>Готово</Button>
          </div>
        ) : (
          <form onSubmit={e => { e.preventDefault(); if (!supportForm.name.trim() || !supportForm.email.trim()) { showToast('Имя и рабочий email обязательны', 'warning'); return; } createSupport.mutate(supportForm); }} className="space-y-4 max-w-full overflow-x-hidden">
            <Input label="Имя сотрудника *" value={supportForm.name} onChange={e => setSupportForm({ ...supportForm, name: e.target.value })} required />
            <Input label="Рабочий email *" value={supportForm.email} onChange={e => setSupportForm({ ...supportForm, email: e.target.value })} type="email" required />
            <div className="rounded-lg border border-dv-gold/20 bg-dv-gold/5 p-3 text-xs text-txt-secondary space-y-2">
              <p>Будет создана роль <strong>SUPPORT</strong>: работа только с очередью обращений, ответами и статусами.</p>
              <p>Нет доступа к карточкам пациентов, клиническим данным, финансам, BI, настройкам платформы или созданию других администраторов.</p>
              <p>Super Admin остаётся отдельной привилегированной учётной записью и не назначается обычным помощникам.</p>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="submit" className="min-h-11" loading={createSupport.isPending}>Создать сотрудника</Button>
              <Button type="button" variant="ghost" className="min-h-11" onClick={() => setSupportModal(false)}>Отмена</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!pwModal} onClose={() => { setPwModal(null); setPw(''); }} title={`Сброс пароля: ${pwModal?.name || ''}`}>
        <form onSubmit={e => { e.preventDefault(); if (pw.length < 8 || !/[A-Za-zА-Яа-я]/.test(pw) || !/\d/.test(pw)) { showToast('Минимум 8 символов: нужны буквы и цифры', 'warning'); return; } resetPw.mutate({ id: pwModal.id, password: pw }); }} className="space-y-4 max-w-full overflow-x-hidden">
          <div className="text-sm text-txt-secondary">Логин: <strong className="text-txt-primary font-mono">{pwModal?.login}</strong></div>
          <div className="relative">
            <Input label="Новый пароль *" type={showPw ? 'text' : 'password'} value={pw} onChange={e => setPw(e.target.value)} placeholder="Минимум 8 символов, буквы и цифры" required />
            <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-3 top-9 text-txt-muted hover:text-txt-primary">
              {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="submit" className="min-h-11" loading={resetPw.isPending}>Сбросить</Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => { setPwModal(null); setPw(''); }}>Отмена</Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!toDeleteUser}
        onClose={() => setToDeleteUser(null)}
        onConfirm={() => { if (toDeleteUser) deleteUser.mutate(toDeleteUser.id); }}
        title="Удалить пользователя?"
        message={toDeleteUser ? `«${toDeleteUser.name}» потеряет доступ к системе. Действие необратимо.` : ''}
        confirmLabel="Удалить"
      />

      <ConfirmModal
        open={!!toDeleteSupport}
        onClose={() => setToDeleteSupport(null)}
        onConfirm={() => { if (toDeleteSupport) deleteSupport.mutate(toDeleteSupport.id); }}
        title="Удалить ассистента поддержки?"
        message={toDeleteSupport ? `«${toDeleteSupport.name}» потеряет доступ к панели поддержки. Действие необратимо.` : ''}
        confirmLabel="Удалить"
      />
      <ConfirmModal
        open={!!toExpireSupport}
        onClose={() => setToExpireSupport(null)}
        onConfirm={() => { if (toExpireSupport) expireSupportSessions.mutate(toExpireSupport.id); }}
        title="Завершить все сессии сотрудника?"
        message={toExpireSupport ? `Все активные устройства сотрудника «${toExpireSupport.name}» будут отключены. Учётная запись и история обращений сохранятся; сотрудник сможет войти снова.` : ''}
        confirmLabel="Завершить сессии"
      />
      <ConfirmModal
        open={!!toResetSupport}
        onClose={() => setToResetSupport(null)}
        onConfirm={() => { if (toResetSupport) resetSupportPassword.mutate(toResetSupport); }}
        title="Сбросить пароль сотрудника поддержки?"
        message={toResetSupport ? `Для «${toResetSupport.name}» будет создан новый одноразовый пароль. Все активные сессии завершатся, старый пароль перестанет работать.` : ''}
        confirmLabel="Сбросить пароль и завершить сессии"
      />
      <Modal open={!!supportResetCredential} onClose={() => setSupportResetCredential(null)} title="Новый пароль поддержки — показать один раз" size="md">
        {supportResetCredential && (
          <div className="space-y-4">
            <p className="text-sm text-txt-secondary">Сотрудник: <strong className="text-txt-primary">{supportResetCredential.name}</strong> · {supportResetCredential.email}</p>
            <div className="rounded-lg border border-dv-gold/25 bg-dv-gold/5 p-4">
              <p className="text-xs text-txt-muted">Временный пароль</p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <code className="break-all text-base font-mono text-txt-primary">{supportResetCredential.tempPassword}</code>
                <Button size="icon-sm" variant="ghost" aria-label="Скопировать новый пароль поддержки" onClick={() => copyToClip(supportResetCredential.tempPassword)}><Copy size={14}/></Button>
              </div>
            </div>
            <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs leading-5 text-txt-secondary">Отозвано активных сессий: {supportResetCredential.sessionsRevoked}. Передайте пароль только по отдельному защищённому каналу. Обязательная смена при первом входе ещё не реализована.</p>
            <Button className="min-h-11 w-full" onClick={() => setSupportResetCredential(null)}>Пароль передан безопасно</Button>
          </div>
        )}
      </Modal>
    </motion.div>
  );
}
