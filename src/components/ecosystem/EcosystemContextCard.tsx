import React from 'react';
import { Building2, ChevronRight, Globe2, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getRoleDisplayLabel, useAuth } from '@/store/auth.store';
import { getWorkspaceHomeTarget, isClinicFinanceOnlyRole, resolveWorkspaceRoleLabel } from '@/lib/workspaceNavigation';
import { firstAllowedCrmPath } from '@/lib/roleAccess';
import { cn } from '@/lib/utils';
import type { User as UserType } from '@/types';

interface Props { user: UserType | null; collapsed?: boolean; isGuest?: boolean }

const ROLE_LABELS: Record<string, string> = {
  doctor: 'Врач', owner: 'Руководитель', director: 'Директор', admin: 'Администратор', assistant: 'Ассистент',
  diagnostic_center: 'Диагностический центр', lab_diagnostic: 'Медицинская лаборатория', laboratory: 'Зуботехническая лаборатория',
  lab: 'Лаборатория', supplier: 'Поставщик', lecturer: 'Преподаватель', student: 'Студент', employer: 'Работодатель',
  job_seeker: 'Соискатель', patient: 'Пациент', superadmin: 'Суперадминистратор', support: 'Специалист поддержки',
  diagnostic_owner: 'Владелец диагностического центра', diagnostic_admin: 'Администратор диагностического центра', diagnostic_manager: 'Управляющий диагностического центра', diagnostic_operator: 'Оператор диагностического центра', radiologist: 'Рентгенолог', radiology_technician: 'Рентген-лаборант', diagnostic_reception: 'Регистратура диагностического центра', diagnostic_finance: 'Финансы диагностического центра', diagnostic_quality: 'Контроль качества диагностики',
  medical_lab_owner: 'Владелец медицинской лаборатории', medical_lab_admin: 'Администратор медицинской лаборатории', medical_lab_manager: 'Управляющий медицинской лаборатории', medical_lab_reception: 'Регистратура медицинской лаборатории', medical_lab_technician: 'Лаборант', medical_lab_validator: 'Валидатор результатов', medical_lab_doctor: 'Врач лаборатории', medical_lab_finance: 'Финансы медицинской лаборатории', medical_lab_quality: 'Контроль качества лаборатории',
  dental_lab_owner: 'Владелец зуботехнической лаборатории', dental_lab_admin: 'Администратор зуботехнической лаборатории', dental_lab_manager: 'Управляющий зуботехнической лаборатории', lab_coordinator: 'Координатор лаборатории', dental_technician: 'Зубной техник', cad_designer: 'CAD-дизайнер', ceramist: 'Керамист', orthodontic_technician: 'Ортодонтический техник', qc_specialist: 'Контроль качества лаборатории', lab_finance: 'Финансы лаборатории', user: 'Участник экосистемы', guest: 'Гость',
};

function roleLabel(user: UserType | null) {
  const raw = String((user as any)?.platformRole || (user as any)?.role || 'user').toLowerCase();
  return ROLE_LABELS[raw] || raw.replace(/_/g, ' ');
}

export const EcosystemContextCard: React.FC<Props> = ({ user, collapsed = false, isGuest = false }) => {
  const navigate = useNavigate();
  const { activeWorkspace, workspaceContexts, pages } = useAuth();
  const hasUnselectedWorkspaces = workspaceContexts.length > 0 && !activeWorkspace;
  const globalRole = [((user as any)?.platformRole || ''), ((user as any)?.role || '')]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const personalHome = /superadmin/.test(globalRole)
    ? { title: 'Панель администратора', subtitle: 'Управление платформой и экосистемой', path: '/admin' }
    : /support/.test(globalRole)
      ? { title: 'Очередь поддержки', subtitle: 'Обращения пользователей и помощь', path: '/help?view=queue' }
      : /patient|пациент/.test(globalRole)
        ? { title: 'Кабинет пациента', subtitle: 'Запись, лечение и медицинские документы', path: '/patient-portal' }
    : /student|студент/.test(globalRole)
      ? { title: 'Кабинет студента', subtitle: 'Курсы, обучение и сертификаты', path: '/school' }
      : /job_seeker|job-seeker|соискател/.test(globalRole)
        ? { title: 'Карьерный кабинет', subtitle: 'Резюме, отклики и вакансии', path: '/career' }
        : null;
  const needsWorkspace = workspaceContexts.length === 0 && !activeWorkspace && !personalHome;
  const org = activeWorkspace?.name || null;
  const label = hasUnselectedWorkspaces
    ? 'Контекст не выбран'
    : activeWorkspace
      ? resolveWorkspaceRoleLabel(activeWorkspace.roleKey, activeWorkspace.role, activeWorkspace.roleLabel, getRoleDisplayLabel)
      : roleLabel(user);
  const home = activeWorkspace ? getWorkspaceHomeTarget({
    scopeType: activeWorkspace.scopeType,
    roleKey: activeWorkspace.roleKey || activeWorkspace.role,
    hasClinic: activeWorkspace.scopeType === 'CLINIC',
  }) : null;
  const hasOrg = Boolean(activeWorkspace?.id);
  const clinicFinanceHome = home?.scopeType === 'CLINIC' && isClinicFinanceOnlyRole(activeWorkspace?.roleKey || activeWorkspace?.role)
    && (pages.includes('cashier') || pages.includes('finance'));
  const firstClinicPath = pages.length ? firstAllowedCrmPath(pages) : home?.path;
  const openSwitcher = () => window.dispatchEvent(new CustomEvent('dentvision:open-workspace-switcher'));
  const homePath = clinicFinanceHome ? '/crm/cashier'
    : home?.scopeType === 'CLINIC' ? (firstClinicPath && firstClinicPath !== '/' ? firstClinicPath : home.path) : home?.path;
  const openWorkspace = () => {
    if (activeWorkspace && homePath) navigate(homePath);
    else if (personalHome) navigate(personalHome.path);
    else if (workspaceContexts.length > 0) openSwitcher();
    else navigate('/workspaces');
  };

  if (collapsed) {
    return (
      <div className="mx-auto mb-2 flex flex-col items-center gap-1">
        <button type="button" title={personalHome?.title || (needsWorkspace ? 'Подключить рабочее пространство' : hasUnselectedWorkspaces ? 'Выбрать рабочее пространство' : `Открыть кабинет · ${org || home?.label || label} · ${label}`)} aria-label="Открыть рабочий кабинет" data-testid="active-workspace-link" onClick={openWorkspace} className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--dv-accent-soft)] text-[var(--dv-accent)] hover:opacity-90">{personalHome ? <UserRound size={16} /> : <Building2 size={16} />}</button>
      </div>
    );
  }

  return <div className={cn('mx-3 mb-2 rounded-xl border border-[var(--dv-border)] bg-[var(--dv-surface)] p-2.5', isGuest && 'border-[var(--dv-accent)]/20')}>
    <button type="button" aria-label="Открыть рабочий кабинет" data-testid="active-workspace-link" onClick={openWorkspace} className="flex min-h-11 w-full items-center gap-2.5 text-left">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--dv-accent-soft)] text-[var(--dv-accent)]">{hasOrg ? <Building2 size={15} /> : <Globe2 size={15} />}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-semibold text-[var(--dv-text)]">{personalHome?.title || (hasUnselectedWorkspaces ? 'Выберите рабочее пространство' : needsWorkspace ? 'Подключить рабочее пространство' : 'Открыть рабочий кабинет')}</span>
        <span className="mt-0.5 block truncate text-[10px] text-[var(--dv-muted)]">{personalHome?.subtitle || (hasUnselectedWorkspaces ? 'Организация и роль пока не выбраны' : needsWorkspace ? 'Клиника, лаборатория или партнёрская организация' : [org || home?.label || 'Личный контекст', label, home?.label].filter(Boolean).join(' · '))}</span>
      </span>
      <ChevronRight size={14} className="shrink-0 text-[var(--dv-muted)]" />
    </button>
    {!isGuest && needsWorkspace && !hasOrg && <button type="button" onClick={() => navigate('/workspaces')} className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--dv-border)] px-2 py-1.5 text-[10px] font-medium text-[var(--dv-muted)] hover:bg-[var(--dv-nav-hover)] hover:text-[var(--dv-text)]"><UserRound size={12} /> Подключить рабочий контекст</button>}
  </div>;
};

export default EcosystemContextCard;
