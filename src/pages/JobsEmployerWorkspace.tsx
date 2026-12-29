import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, Navigate, useSearchParams } from 'react-router-dom';
import { BriefcaseBusiness, Users, Plus, ArrowLeft, RefreshCw, CalendarClock, Pencil, PauseCircle, PlayCircle } from 'lucide-react';
import { Card } from '@/components/ui/ds/Card';
import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Input, Textarea } from '@/components/ui/ds/Input';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import { PageHeader } from '@/components/ui/ds/StatCard';
import { useAuth } from '@/store/auth.store';
import { useIam } from '@/iam/useIam';
import { isEmployerOwnerWorkspaceRole, resolveEmployerWorkspaceAccess } from '@/lib/employerWorkspaceAccess';
import { useToast } from '@/components/ui/ds/Toast';
import { WorkspaceRoleStart } from '@/components/workspaces/WorkspaceRoleStart';
import WorkflowCoachCard from '@/components/onboarding/WorkflowCoachCard';
import { buildRoleOnboardingContextIdentity, reportRoleOnboardingTaskVerified } from '@/lib/roleOnboardingVerification';
import { getWorkspaceHomeTarget } from '@/lib/workspaceNavigation';
import EmployerTeamTab from './EmployerTeamTab';
import {
  createEmployerVacancy,
  updateEmployerVacancy,
  getEmployerVacancies,
  getEmployerStatus,
  getEmployerResumes,
  getEmployerVacancyApplications,
  updateEmployerApplicationStatus,
  createEmployerInvitation,
  createEmployerInterview,
  createEmployerJobOffer,
} from '@/utils/api';

type EmployerVacancy = { id: string; title: string; city: string; salary?: string; employmentType?: string; description?: string; tags?: string[]; status: string; applicationsCount?: number };
type EmployerStatus = { organizationType: string; organizationName: string; verificationStatus: string; canPublish: boolean };
type EmployerResume = {
  id: string;
  title: string;
  clinicName?: string;
  city: string;
  salary?: string;
  employmentType?: string;
  description?: string;
  tags?: string[];
  createdAt?: string;
  user?: { firstName?: string; lastName?: string };
};
type EmployerApplication = {
  id: string;
  vacancyId: string;
  userName?: string;
  user?: { firstName?: string; lastName?: string };
  coverNote?: string;
  status: string;
  createdAt: string;
  events?: Array<{ id: string; eventType: string; fromStatus?: string | null; toStatus?: string | null; message?: string | null; candidateVisible: boolean; createdAt: string }>;
  interviews?: Array<{ id: string; scheduledAt: string; timezone: string; durationMinutes: number; mode: string; location?: string | null; meetingUrl?: string | null; status: string; candidateResponse?: string | null; candidateRespondedAt?: string | null }>;
  offers?: Array<{ id: string; title: string; salary?: string | null; currency: string; employmentType: string; expiresAt: string; status: string; version: number; respondedAt?: string | null; candidateMessage?: string | null }>;
};

const NEXT_STATUS: Record<string, string[]> = {
  new: ['reviewing', 'rejected'],
  reviewing: ['interview', 'rejected'],
  interview: ['offer', 'rejected'],
  offer: ['hired', 'rejected'],
  hired: [],
  rejected: [],
};
const STATUS_LABEL: Record<string, string> = {
  new: 'Новый',
  reviewing: 'На рассмотрении',
  interview: 'Собеседование',
  offer: 'Предложение',
  hired: 'Нанят',
  rejected: 'Отклонён',
};

const VACANCY_STATUS_LABEL: Record<string, string> = { open: 'Активна', closed: 'Закрыта' };

function toLocalDateTimeInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const EMPTY_FORM = {
  title: '',
  city: '',
  salary: '',
  employmentType: 'Полная занятость',
  description: '',
  tags: '',
};

export default function JobsEmployerWorkspace() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedSection = searchParams.get('section');
  const candidateMarketRef = useRef<HTMLDivElement>(null);
  const employerTeamRef = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const { isAuthenticated, loading: authLoading, activeWorkspace, user, effectiveRole, role } = useAuth();
  const onboardingContextIdentity = buildRoleOnboardingContextIdentity({ userId: user?.id, workspace: activeWorkspace, effectiveRole, role: String(role || '') });
  const iam = useIam();
  const workspaceContextKey = JSON.stringify([
    String(activeWorkspace?.scopeType || ''),
    String(activeWorkspace?.scopeId || ''),
    String(activeWorkspace?.organizationId || ''),
    String(activeWorkspace?.branchId || ''),
    String(activeWorkspace?.roleKey || activeWorkspace?.role || ''),
  ]);
  const requestGenerationRef = useRef(0);
  const [vacancies, setVacancies] = useState<EmployerVacancy[]>([]);
  const [workspaceStatus, setWorkspaceStatus] = useState<EmployerStatus | null>(null);
  const [applications, setApplications] = useState<EmployerApplication[]>([]);
  const [resumes, setResumes] = useState<EmployerResume[]>([]);
  const [resumeQuery, setResumeQuery] = useState('');
  const [resumesLoading, setResumesLoading] = useState(false);
  const [selectedVacancyId, setSelectedVacancyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [appsLoading, setAppsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [interviewDraftId, setInterviewDraftId] = useState<string | null>(null);
  const [interviewDateTime, setInterviewDateTime] = useState('');
  const [interviewMeetingUrl, setInterviewMeetingUrl] = useState('');
  const [interviewAgenda, setInterviewAgenda] = useState('');
  const [offerDraftId, setOfferDraftId] = useState<string | null>(null);
  const [offerSalary, setOfferSalary] = useState('');
  const [offerStartAt, setOfferStartAt] = useState('');
  const [offerExpiresAt, setOfferExpiresAt] = useState(() => toLocalDateTimeInput(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)));
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingVacancyId, setEditingVacancyId] = useState<string | null>(null);
  const [vacancyBusyId, setVacancyBusyId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const selectedVacancy = useMemo(
    () => vacancies.find((item) => item.id === selectedVacancyId) || null,
    [vacancies, selectedVacancyId],
  );

  // A verified organization does not make every member a hiring manager.
  // The UI follows the same jobs.write capability required by employer APIs.
  const employerAccess = resolveEmployerWorkspaceAccess(
    iam.hasPermission('jobs.read'),
    iam.hasPermission('jobs.write'),
    workspaceStatus?.canPublish === true,
  );
  const canManageHiring = employerAccess.canManageHiring;
  const canPublishVacancies = employerAccess.canPublishVacancies;
  const canSearchCandidates = employerAccess.canSearchCandidates;
  const canInviteCandidates = employerAccess.canInviteCandidates;

  const employerRoleKey = String(activeWorkspace?.roleKey || activeWorkspace?.role || '').toLowerCase();
  const isEmployerOwner = isEmployerOwnerWorkspaceRole(employerRoleKey);
  const isRecruiterRole = employerRoleKey.includes('recruiter');
  const isViewerRole = employerRoleKey.includes('viewer');
  const employerRoleGuide = isRecruiterRole
    ? {
        role: 'Рекрутер',
        heading: 'Обрабатывайте отклики и сопровождайте кандидатов',
        description: 'Ваш рабочий маршрут — проверка новых откликов, коммуникация с кандидатами, назначение собеседований и отправка предложений. Публикация вакансий зависит от статуса организации и ваших прав.',
        steps: ['Откройте вакансию и разберите новые отклики', 'Назначьте собеседование и зафиксируйте решение', 'Отправьте предложение и проверьте ответ кандидата'],
      }
    : isViewerRole
      ? {
          role: 'Наблюдатель работодателя',
          heading: 'Следите за состоянием подбора специалистов',
          description: 'Просматривайте вакансии и этапы откликов. Открытые резюме доступны после юридической проверки организации. Изменение статусов, приглашения и публикация доступны только сотрудникам с правом управления наймом.',
          steps: ['Выберите нужную вакансию и проверьте этапы откликов', 'После проверки организации просмотрите открытые резюме подходящих специалистов', 'Передайте ответственному сотруднику кандидатов и вакансии, требующие внимания'],
        }
      : {
          role: 'Владелец / руководитель работодателя',
          heading: 'Управляйте вакансиями и процессом найма',
          description: 'Проверяйте юридический статус организации, публикуйте вакансии и контролируйте весь путь кандидата до предложения и выхода на работу.',
          steps: ['Проверьте готовность организации к публикации', 'Создайте вакансию и обработайте отклики', 'Контролируйте собеседования, предложения и сроки ответа'],
        };

  const visibleResumes = useMemo(() => {
    const query = resumeQuery.trim().toLocaleLowerCase();
    if (!query) return resumes;
    return resumes.filter((resume) => [
      resume.title,
      resume.clinicName,
      resume.city,
      resume.description,
      ...(resume.tags || []),
    ].some((value) => String(value || '').toLocaleLowerCase().includes(query)));
  }, [resumes, resumeQuery]);

  const loadVacancies = useCallback(async () => {
    const generation = requestGenerationRef.current;
    setLoading(true);
    try {
      const [list, status] = await Promise.all([getEmployerVacancies(), getEmployerStatus()]);
      if (generation !== requestGenerationRef.current) return;
      setVacancies(list as EmployerVacancy[]);
      setWorkspaceStatus(status);
      setSelectedVacancyId((current) => current && list.some((item: EmployerVacancy) => item.id === current)
        ? current
        : (list[0]?.id || ''));
    } catch (error: any) {
      if (generation !== requestGenerationRef.current) return;
      setVacancies([]);
      setWorkspaceStatus(null);
      setApplications([]);
      toast.error(error?.message || 'Нет доступа к кабинету работодателя');
    } finally {
      if (generation === requestGenerationRef.current) setLoading(false);
    }
  }, [toast]);

  const loadApplications = useCallback(async (vacancyId: string) => {
    const generation = requestGenerationRef.current;
    if (!vacancyId) {
      setApplications([]);
      return;
    }
    setAppsLoading(true);
    try {
      const list = await getEmployerVacancyApplications(vacancyId);
      if (generation !== requestGenerationRef.current) return;
      setApplications(list as EmployerApplication[]);
    } catch (error: any) {
      if (generation !== requestGenerationRef.current) return;
      setApplications([]);
      toast.error(error?.message || 'Не удалось загрузить отклики');
    } finally {
      if (generation === requestGenerationRef.current) setAppsLoading(false);
    }
  }, [toast]);

  const loadResumes = useCallback(async () => {
    const generation = requestGenerationRef.current;
    if (!canSearchCandidates) {
      setResumes([]);
      return;
    }
    setResumesLoading(true);
    try {
      const list = await getEmployerResumes();
      if (generation !== requestGenerationRef.current) return;
      setResumes(list as EmployerResume[]);
    } catch (error: any) {
      if (generation !== requestGenerationRef.current) return;
      setResumes([]);
      toast.error(error?.message || 'Не удалось загрузить резюме специалистов');
    } finally {
      if (generation === requestGenerationRef.current) setResumesLoading(false);
    }
  }, [toast, canSearchCandidates]);

  useEffect(() => {
    requestGenerationRef.current += 1;
    setLoading(isAuthenticated);
    setVacancies([]);
    setWorkspaceStatus(null);
    setApplications([]);
    setAppsLoading(false);
    setResumes([]);
    setResumesLoading(false);
    setSelectedVacancyId('');
    setStatusBusyId(null);
    setActionBusyId(null);
    setVacancyBusyId(null);
    setResumeQuery('');
    setShowForm(false);
    setEditingVacancyId(null);
    setForm(EMPTY_FORM);
    setInterviewDraftId(null);
    setOfferDraftId(null);
    setInterviewDateTime('');
    setInterviewMeetingUrl('');
    setInterviewAgenda('');
    setOfferSalary('');
    setOfferStartAt('');
    setOfferExpiresAt(toLocalDateTimeInput(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)));
    if (isAuthenticated && activeWorkspace?.scopeType === 'EMPLOYER') void loadVacancies();
    else setLoading(false);
    return () => {
      requestGenerationRef.current += 1;
    };
  }, [isAuthenticated, activeWorkspace?.scopeType, workspaceContextKey, loadVacancies]);

  useEffect(() => {
    if (selectedVacancyId) void loadApplications(selectedVacancyId);
    else setApplications([]);
  }, [selectedVacancyId, loadApplications]);

  useEffect(() => {
    if (canSearchCandidates) void loadResumes();
    else setResumes([]);
  }, [canSearchCandidates, loadResumes]);

  useEffect(() => {
    if (requestedSection !== 'candidates' || loading) return;
    candidateMarketRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [requestedSection, loading]);

  useEffect(() => {
    if (requestedSection !== 'team' || loading || !isEmployerOwner) return;
    employerTeamRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [requestedSection, loading, isEmployerOwner]);

  if (authLoading) return <div className="p-8 text-sm text-txt-muted">Загружаем кабинет работодателя…</div>;
  if (!isAuthenticated) return <Navigate to="/login?returnUrl=%2Femployer" replace />;
  if (activeWorkspace?.scopeType !== 'EMPLOYER') {
    const activeHome = activeWorkspace ? getWorkspaceHomeTarget({
      scopeType: activeWorkspace.scopeType,
      roleKey: activeWorkspace.roleKey || activeWorkspace.role,
      hasClinic: activeWorkspace.scopeType === 'CLINIC',
    }) : null;
    return <Navigate to={activeHome?.path || '/workspaces'} replace />;
  }

  const openVacancyEditor = (vacancy: EmployerVacancy) => {
    setEditingVacancyId(vacancy.id);
    setForm({
      title: vacancy.title || '',
      city: vacancy.city || '',
      salary: vacancy.salary || '',
      employmentType: vacancy.employmentType || 'Полная занятость',
      description: vacancy.description || '',
      tags: Array.isArray(vacancy.tags) ? vacancy.tags.join(', ') : '',
    });
    setShowForm(true);
  };

  const submitVacancy = async () => {
    if (!canPublishVacancies) {
      toast.error('Создание и изменение вакансий доступны сотрудникам с правом управления наймом после проверки организации.');
      return;
    }
    if (!form.title.trim() || !form.city.trim()) {
      toast.error('Укажите должность и город');
      return;
    }
    const tags = [...new Set(form.tags.split(',').map((tag) => tag.trim()).filter(Boolean))];
    if (tags.length > 20 || tags.some((tag) => tag.length > 40)) {
      toast.error('Укажите не более 20 тегов, каждый до 40 символов');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        city: form.city.trim(),
        salary: form.salary.trim(),
        employmentType: form.employmentType.trim(),
        description: form.description.trim(),
        tags,
      };
      if (editingVacancyId) {
        await updateEmployerVacancy(editingVacancyId, payload);
        toast.success('Вакансия обновлена');
        setSelectedVacancyId(editingVacancyId);
      } else {
        const created = await createEmployerVacancy(payload);
        if (created?.id) reportRoleOnboardingTaskVerified('employer.vacancy', onboardingContextIdentity);
        toast.success('Вакансия опубликована');
        if (created?.id) setSelectedVacancyId(created.id);
      }
      setForm(EMPTY_FORM);
      setEditingVacancyId(null);
      setShowForm(false);
      await loadVacancies();
    } catch (error: any) {
      toast.error(error?.message || (editingVacancyId ? 'Не удалось обновить вакансию' : 'Не удалось опубликовать вакансию'));
    } finally {
      setSaving(false);
    }
  };

  const toggleVacancyStatus = async (vacancy: EmployerVacancy) => {
    if (!canManageHiring) {
      toast.error('Изменять статус вакансии может только сотрудник с правом управления наймом.');
      return;
    }
    const nextStatus = vacancy.status === 'open' ? 'closed' : 'open';
    if (nextStatus === 'open' && !canPublishVacancies) {
      toast.error('Повторная публикация доступна после юридической проверки работодателя');
      return;
    }
    setVacancyBusyId(vacancy.id);
    try {
      await updateEmployerVacancy(vacancy.id, { status: nextStatus });
      toast.success(nextStatus === 'closed' ? 'Вакансия закрыта. История откликов сохранена' : 'Вакансия снова опубликована');
      await loadVacancies();
      if (selectedVacancyId === vacancy.id) await loadApplications(vacancy.id);
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось изменить статус вакансии');
    } finally {
      setVacancyBusyId(null);
    }
  };

  const changeApplicationStatus = async (application: EmployerApplication, status: string) => {
    if (!canManageHiring) {
      toast.error('Изменять этапы откликов может только сотрудник с правом управления наймом.');
      return;
    }
    setStatusBusyId(application.id);
    try {
      await updateEmployerApplicationStatus(application.id, status);
      toast.success('Этап отклика обновлён');
      await loadApplications(application.vacancyId);
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось изменить этап отклика');
    } finally {
      setStatusBusyId(null);
    }
  };

  const inviteCandidate = async (resume: EmployerResume) => {
    if (!canInviteCandidates) {
      toast.error('Приглашать кандидатов могут только сотрудники с правом управления наймом после проверки организации.');
      return;
    }
    if (!selectedVacancyId) {
      toast.error('Сначала выберите вакансию, к которой относится приглашение');
      return;
    }
    setActionBusyId(resume.id);
    try {
      await createEmployerInvitation({
        resumeId: resume.id,
        vacancyId: selectedVacancyId,
        message: `Мы заинтересованы в вашем профиле и хотим обсудить вакансию «${selectedVacancy?.title || ''}».`,
      });
      toast.success('Приглашение отправлено кандидату');
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось отправить приглашение');
    } finally {
      setActionBusyId(null);
    }
  };

  const scheduleInterview = async (application: EmployerApplication) => {
    if (!canManageHiring) {
      toast.error('Назначать собеседования может только сотрудник с правом управления наймом.');
      return;
    }
    if (!interviewDateTime || !interviewMeetingUrl.trim()) {
      toast.error('Укажите дату и ссылку на онлайн-собеседование');
      return;
    }
    setActionBusyId(application.id);
    try {
      await createEmployerInterview(application.id, {
        scheduledAt: new Date(interviewDateTime).toISOString(),
        durationMinutes: 30,
        timezone: 'Asia/Almaty',
        mode: 'online',
        meetingUrl: interviewMeetingUrl.trim(),
        agenda: interviewAgenda.trim() || undefined,
      });
      toast.success('Собеседование назначено. Кандидат получил уведомление');
      setInterviewDraftId(null);
      setInterviewDateTime('');
      setInterviewMeetingUrl('');
      setInterviewAgenda('');
      await loadApplications(application.vacancyId);
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось назначить собеседование');
    } finally {
      setActionBusyId(null);
    }
  };

  const sendJobOffer = async (application: EmployerApplication) => {
    if (!canManageHiring) {
      toast.error('Отправлять предложения может только сотрудник с правом управления наймом.');
      return;
    }
    if (!offerExpiresAt) {
      toast.error('Укажите срок действия предложения');
      return;
    }
    setActionBusyId(application.id);
    try {
      await createEmployerJobOffer(application.id, {
        title: selectedVacancy?.title || 'Предложение о работе',
        salary: offerSalary.trim() || undefined,
        currency: 'KZT',
        employmentType: 'Полная занятость',
        startAt: offerStartAt ? new Date(offerStartAt).toISOString() : undefined,
        expiresAt: new Date(offerExpiresAt).toISOString(),
      });
      toast.success('Предложение отправлено кандидату. Договор оформляется отдельно');
      setOfferDraftId(null);
      setOfferSalary('');
      await loadApplications(application.vacancyId);
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось отправить предложение');
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <main data-onboarding="employer-workspace" className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <PageHeader
        title="Кабинет работодателя"
        subtitle={activeWorkspace?.name || 'Вакансии и подбор специалистов'}
        icon={<BriefcaseBusiness size={20} />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="min-h-11" onClick={() => navigate('/jobs')}>
              <ArrowLeft size={15} /> Рынок вакансий
            </Button>
            {canManageHiring && (
              <Button className="min-h-11" disabled={!canPublishVacancies} onClick={() => { setEditingVacancyId(null); setForm(EMPTY_FORM); setShowForm(true); }}>
                <Plus size={15} /> Новая вакансия
              </Button>
            )}
          </div>
        }
      />

      <WorkspaceRoleStart
        compact
        roleLabel={employerRoleGuide.role}
        heading={employerRoleGuide.heading}
        description={employerRoleGuide.description}
        steps={employerRoleGuide.steps}
      />

      {!canManageHiring && (
        <Card padding="md" className="border border-bdr-subtle bg-surface-1">
          <p className="font-medium text-txt-primary">Режим просмотра</p>
          <p className="mt-1 text-sm text-txt-secondary">
            Вы можете просматривать вакансии, этапы подбора, историю собеседований и ответы кандидатов.
            Создание и изменение данных доступны сотрудникам, которым владелец выдал право управления наймом.
          </p>
        </Card>
      )}
      {canManageHiring && !canPublishVacancies && (
        <Card padding="md" className="border border-amber-500/30 bg-amber-500/[0.04]">
          <p className="font-medium text-txt-primary">Публикация и поиск кандидатов пока недоступны</p>
          <p className="mt-1 text-sm text-txt-secondary">
            Статус проверки организации: {workspaceStatus?.verificationStatus || 'не подтверждён'}.
            После юридической проверки и активации DentVision откроются создание вакансий, повторная публикация и поиск резюме.
          </p>
          <Button size="sm" variant="secondary" className="mt-3" onClick={() => navigate('/settings')}>
            Открыть документы организации
          </Button>
        </Card>
      )}
      {showForm && canPublishVacancies && (
        <Card padding="lg" className="space-y-3">
          <h2 className="font-semibold text-txt-primary">{editingVacancyId ? 'Редактировать вакансию' : 'Новая вакансия'}</h2>
          {editingVacancyId && <p className="text-sm text-txt-secondary">Изменения сразу появятся в каталоге после сохранения.</p>}
          <div className="grid gap-3 md:grid-cols-2">
            <Input label="Должность *" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
            <Input label="Город *" value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
            <Input label="Зарплата" value={form.salary} onChange={(event) => setForm({ ...form, salary: event.target.value })} />
            <Input label="Тип занятости" value={form.employmentType} onChange={(event) => setForm({ ...form, employmentType: event.target.value })} />
          </div>
          <Input label="Специализации / теги через запятую" value={form.tags} onChange={(event) => setForm({ ...form, tags: event.target.value })} />
          <Textarea label="Описание" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" className="min-h-11" onClick={() => { setShowForm(false); setEditingVacancyId(null); setForm(EMPTY_FORM); }}>Отмена</Button>
            <Button className="min-h-11" loading={saving} onClick={submitVacancy}>{editingVacancyId ? 'Сохранить изменения' : 'Опубликовать вакансию'}</Button>
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <Card data-onboarding="employer-vacancies" padding="md" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-txt-primary">Мои вакансии</h2>
              <p className="text-xs text-txt-muted">{vacancies.filter((item) => item.status === 'open').length} активных · {vacancies.length} всего</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => void loadVacancies()} disabled={loading}>
              <RefreshCw size={14} /> Обновить
            </Button>
          </div>
          {loading ? (
            <div className="py-8 text-center text-sm text-txt-muted">Загружаем вакансии…</div>
          ) : vacancies.length === 0 ? (
            <EmptyState
              icon={<BriefcaseBusiness size={26} />}
              title="Вакансий пока нет"
              description={canPublishVacancies
                ? 'Создайте первую вакансию от имени активной организации.'
                : 'Создать вакансию сможет владелец или сотрудник с правом управления наймом после проверки организации.'}
              action={canPublishVacancies
                ? <Button size="sm" onClick={() => setShowForm(true)}>Создать вакансию</Button>
                : undefined}
            />
          ) : (
            <div className="space-y-2">
              {vacancies.map((vacancy) => (
                <button key={vacancy.id} type="button" onClick={() => setSelectedVacancyId(vacancy.id)} className={`w-full rounded-xl border p-3 text-left transition ${selectedVacancyId === vacancy.id ? 'border-dv-gold/50 bg-dv-gold/[0.04]' : 'border-bdr-subtle hover:bg-surface-2'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-txt-primary">{vacancy.title}</span>
                    <Badge>{VACANCY_STATUS_LABEL[vacancy.status] || vacancy.status}</Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-3 text-xs text-txt-muted">
                    <span className="flex items-center gap-1"><BriefcaseBusiness size={12} /> {vacancy.city}</span>
                    <span className="flex items-center gap-1"><Users size={12} /> {vacancy.applicationsCount ?? 'Отклики'}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card data-onboarding="employer-candidate-pipeline" padding="md" className="space-y-3">
          <WorkflowCoachCard
            topic="employerPipeline"
            title="Подбор: вакансия, отклик, интервью и оффер"
            summary="У вакансии и отклика кандидата разные статусы. Каждое действие должно иметь ответственного и ответ кандидата."
            steps={[
              { title: "Проверьте верификацию работодателя", detail: "Публикация вакансий может быть недоступна до подтверждения организации. Исправьте данные и пройдите проверку, а не пытайтесь обойти ограничение." },
              { title: "Опубликуйте проверенную вакансию", detail: "Проверьте требования, город, занятость и условия. Закрытие вакансии останавливает новые отклики, но сохраняет историю существующих кандидатов." },
              { title: "Проводите кандидата по воронке", detail: "Просмотрите отклик, назначьте интервью и отслеживайте ответ: подтверждение, отказ или перенос. Не считайте отправленное приглашение подтверждённой встречей." },
              { title: "Отправьте оффер и дождитесь решения", detail: "Зафиксируйте условия и срок действия предложения. После принятия оффера отдельно выполните юридические действия по заключению договора." },
            ]}
            warning="Принятый оффер не является подписанным трудовым договором. Закрытие вакансии не удаляет отклики и историю найма."
          />
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-txt-primary">Воронка кандидатов</h2>
              <p className="text-xs text-txt-muted">{selectedVacancy?.title || 'Выберите вакансию'}</p>
            </div>
            {selectedVacancy && <Badge>{applications.length} откликов</Badge>}
          </div>
          {selectedVacancy && (
            <div className="space-y-2 border-b border-bdr-subtle pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{VACANCY_STATUS_LABEL[selectedVacancy.status] || selectedVacancy.status}</Badge>
                {selectedVacancy.salary && <span className="text-xs text-txt-muted">{selectedVacancy.salary}</span>}
                {selectedVacancy.employmentType && <span className="text-xs text-txt-muted">{selectedVacancy.employmentType}</span>}
              </div>
              {canManageHiring && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" className="min-h-11" disabled={!canPublishVacancies || vacancyBusyId === selectedVacancy.id} onClick={() => openVacancyEditor(selectedVacancy)}>
                    <Pencil size={14} /> Редактировать
                  </Button>
                  <Button size="sm" variant="secondary" className="min-h-11" loading={vacancyBusyId === selectedVacancy.id} disabled={vacancyBusyId === selectedVacancy.id || (selectedVacancy.status !== 'open' && !canPublishVacancies)} onClick={() => void toggleVacancyStatus(selectedVacancy)}>
                    {selectedVacancy.status === 'open' ? <><PauseCircle size={14} /> Закрыть вакансию</> : <><PlayCircle size={14} /> Опубликовать снова</>}
                  </Button>
                </div>
              )}
              <p className="text-xs text-txt-muted">Закрытие убирает вакансию из открытого каталога и останавливает новые отклики. Существующая история кандидатов сохраняется.</p>
            </div>
          )}
          {!selectedVacancy ? (
            <EmptyState icon={<Users size={26} />} title="Выберите вакансию" description="Здесь появятся кандидаты и этапы их рассмотрения." />
          ) : appsLoading ? (
            <div className="py-8 text-center text-sm text-txt-muted">Загружаем отклики…</div>
          ) : applications.length === 0 ? (
            <EmptyState icon={<Users size={26} />} title="Откликов пока нет" description="Новые отклики появятся здесь." />
          ) : (
            <div className="space-y-3">
              {applications.map((application) => {
                const name = [application.user?.firstName, application.user?.lastName].filter(Boolean).join(' ') || application.userName || 'Кандидат';
                const next = NEXT_STATUS[application.status] || [];
                return (
                  <div key={application.id} className="rounded-xl border border-bdr-subtle p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-txt-primary">{name}</p>
                      </div>
                      <Badge>{STATUS_LABEL[application.status] || application.status}</Badge>
                    </div>
                    {application.coverNote && <p className="mt-2 whitespace-pre-wrap text-sm text-txt-secondary">{application.coverNote}</p>}
                    {!!application.events?.length && (
                      <div className="mt-3 space-y-2 rounded-lg bg-surface-2 p-3">
                        <p className="text-xs font-semibold text-txt-secondary">История отклика и ответы кандидата</p>
                        <ol className="space-y-2">
                          {application.events.map((event) => (
                            <li key={event.id} className="flex gap-2 text-xs">
                              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-dv-gold" />
                              <div className="min-w-0">
                                <p className="text-txt-primary">{event.message || event.toStatus || event.eventType}</p>
                                <p className="mt-0.5 text-txt-muted">{new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Almaty' }).format(new Date(event.createdAt))}</p>
                              </div>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                    {!!application.interviews?.length && (
                      <div className="mt-3 space-y-2">
                        {application.interviews.map((interview) => (
                          <div key={interview.id} className="rounded-lg border border-bdr-subtle p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-txt-primary">Собеседование · {new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: interview.timezone || 'Asia/Almaty' }).format(new Date(interview.scheduledAt))}</p>
                              <Badge variant={interview.candidateResponse === 'confirmed' ? 'success' : interview.candidateResponse === 'declined' ? 'warning' : 'outline'}>
                                {interview.candidateResponse === 'confirmed' ? 'Кандидат подтвердил' : interview.candidateResponse === 'declined' ? 'Кандидат отклонил' : interview.candidateResponse === 'reschedule_requested' ? 'Просит перенести' : interview.status === 'proposed' ? 'Ожидает ответа' : interview.status}
                              </Badge>
                            </div>
                            <p className="mt-1 text-xs text-txt-muted">{interview.mode === 'online' ? 'Онлайн' : interview.mode === 'in_person' ? 'Лично' : 'Телефон'} · {interview.durationMinutes} мин.</p>
                          </div>
                        ))}
                      </div>
                    )}
                    {!!application.offers?.length && (
                      <div className="mt-3 space-y-2">
                        {application.offers.map((offer) => (
                          <div key={offer.id} className="rounded-lg border border-bdr-subtle p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-txt-primary">Оффер · версия {offer.version} · {offer.title}</p>
                              <Badge variant={offer.status === 'accepted' ? 'success' : offer.status === 'declined' ? 'warning' : 'outline'}>
                                {offer.status === 'accepted' ? 'Кандидат принял' : offer.status === 'declined' ? 'Кандидат отклонил' : offer.status === 'expired' ? 'Срок истёк' : 'Ожидает ответа'}
                              </Badge>
                            </div>
                            <p className="mt-1 text-xs text-txt-muted">{offer.salary || 'Условия обсуждаются'} {offer.currency} · действительно до {new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Asia/Almaty' }).format(new Date(offer.expiresAt))}</p>
                            {offer.candidateMessage && <p className="mt-2 text-xs text-txt-secondary">Ответ: {offer.candidateMessage}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                    {canManageHiring && (
                      <>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {(application.status === 'reviewing' || application.status === 'interview') && (
                            <Button size="sm" className="min-h-10" variant="secondary" onClick={() => { setInterviewDraftId(interviewDraftId === application.id ? null : application.id); setOfferDraftId(null); }}>
                              <CalendarClock size={14} /> Назначить собеседование
                            </Button>
                          )}
                          {(application.status === 'interview' || application.status === 'offer') && (
                            <Button size="sm" className="min-h-10" variant="secondary" onClick={() => { setOfferDraftId(offerDraftId === application.id ? null : application.id); setInterviewDraftId(null); }}>
                              <BriefcaseBusiness size={14} /> Отправить предложение
                            </Button>
                          )}
                        </div>
                        {interviewDraftId === application.id && (
                      <div className="mt-3 space-y-3 rounded-lg border border-bdr-subtle bg-surface-2 p-3">
                        <p className="text-sm font-semibold text-txt-primary">Назначить онлайн-собеседование</p>
                        <label className="block text-xs text-txt-muted">Дата и время (Тараз, UTC+5)
                          <input type="datetime-local" value={interviewDateTime} onChange={(event) => setInterviewDateTime(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
                        </label>
                        <Input label="Ссылка на встречу" value={interviewMeetingUrl} onChange={(event) => setInterviewMeetingUrl(event.target.value)} placeholder="https://…" />
                        <Textarea label="Повестка" value={interviewAgenda} onChange={(event) => setInterviewAgenda(event.target.value)} />
                        <div className="flex flex-wrap gap-2">
                          <Button className="min-h-10" size="sm" loading={actionBusyId === application.id} disabled={!!actionBusyId} onClick={() => void scheduleInterview(application)}>Отправить приглашение</Button>
                          <Button className="min-h-10" size="sm" variant="ghost" onClick={() => setInterviewDraftId(null)}>Отмена</Button>
                        </div>
                      </div>
                    )}
                    {offerDraftId === application.id && (
                      <div className="mt-3 space-y-3 rounded-lg border border-bdr-subtle bg-surface-2 p-3">
                        <p className="text-sm font-semibold text-txt-primary">Предложение о работе</p>
                        <Input label="Зарплата" value={offerSalary} onChange={(event) => setOfferSalary(event.target.value)} placeholder="Например, 500 000 ₸" />
                        <label className="block text-xs text-txt-muted">Предполагаемая дата выхода
                          <input type="datetime-local" value={offerStartAt} onChange={(event) => setOfferStartAt(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
                        </label>
                        <label className="block text-xs text-txt-muted">Предложение действительно до
                          <input type="datetime-local" value={offerExpiresAt} onChange={(event) => setOfferExpiresAt(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <Button className="min-h-10" size="sm" loading={actionBusyId === application.id} disabled={!!actionBusyId} onClick={() => void sendJobOffer(application)}>Отправить предложение</Button>
                          <Button className="min-h-10" size="sm" variant="ghost" onClick={() => setOfferDraftId(null)}>Отмена</Button>
                        </div>
                        <p className="text-xs text-txt-muted">Принятие предложения кандидатом не считается подписанием трудового договора.</p>
                      </div>
                    )}
                        {next.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {next.map((status) => (
                              <Button key={status} size="sm" variant="secondary" loading={statusBusyId === application.id} disabled={!!statusBusyId} onClick={() => void changeApplicationStatus(application, status)}>
                                {STATUS_LABEL[status] || status}
                              </Button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {(canSearchCandidates || requestedSection === 'candidates') && (
        <div ref={candidateMarketRef} id="employer-candidate-market" className="scroll-mt-6">
          {canSearchCandidates ? (
        <Card padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-txt-primary">База резюме специалистов</h2>
              <p className="text-xs text-txt-muted">Открытые резюме, опубликованные кандидатами в DentVision Jobs</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => void loadResumes()} disabled={resumesLoading}>
              <RefreshCw size={14} /> Обновить
            </Button>
          </div>
          <Input
            label="Поиск кандидатов"
            value={resumeQuery}
            onChange={(event) => setResumeQuery(event.target.value)}
            placeholder="Специальность, город, навыки…"
          />
          {resumesLoading ? (
            <div className="py-8 text-center text-sm text-txt-muted">Загружаем резюме…</div>
          ) : visibleResumes.length === 0 ? (
            <EmptyState
              icon={<Users size={26} />}
              title={resumeQuery.trim() ? 'Кандидаты не найдены' : 'Открытых резюме пока нет'}
              description={resumeQuery.trim() ? 'Измените поисковый запрос.' : 'Новые резюме появятся здесь после публикации кандидатами.'}
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {visibleResumes.map((resume) => (
                <article key={resume.id} className="rounded-xl border border-bdr-subtle p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-medium text-txt-primary">{resume.title}</h3>
                      {resume.clinicName && <p className="mt-1 text-xs text-txt-muted">{resume.clinicName}</p>}
                    </div>
                    <Badge>Резюме</Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-3 text-xs text-txt-muted">
                    {resume.city && <span>{resume.city}</span>}
                    {resume.salary && <span>{resume.salary}</span>}
                    {resume.employmentType && <span>{resume.employmentType}</span>}
                    {resume.createdAt && <span>{String(resume.createdAt).slice(0, 10)}</span>}
                  </div>
                  {resume.description && (
                    <p className="mt-3 whitespace-pre-wrap text-sm text-txt-secondary">{resume.description}</p>
                  )}
                  {!!resume.tags?.length && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {resume.tags.map((tag) => <Badge key={tag} variant="outline" size="xs">{tag}</Badge>)}
                    </div>
                  )}
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <p className="truncate text-xs text-txt-muted">{[resume.user?.firstName, resume.user?.lastName].filter(Boolean).join(' ') || 'Специалист DentVision'}</p>
                    {canInviteCandidates && (
                      <Button className="min-h-10 shrink-0" size="sm" variant="secondary" loading={actionBusyId === resume.id} disabled={!!actionBusyId || !selectedVacancyId} onClick={() => void inviteCandidate(resume)}>
                        Пригласить
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          <p className="text-xs text-txt-muted">Контактные данные и идентификаторы кандидатов не раскрываются в каталоге резюме.</p>
        </Card>
          ) : (
            <Card padding="md" className="border border-bdr-subtle bg-surface-1">
              <p className="font-medium text-txt-primary">База резюме пока недоступна</p>
              <p className="mt-1 text-sm text-txt-secondary">
                Поиск специалистов откроется сотрудникам с правом просмотра резюме после юридической проверки организации.
              </p>
            </Card>
          )}
        </div>
      )}

      {isEmployerOwner && (
        <section ref={employerTeamRef} id="employer-team" className="scroll-mt-6">
          <EmployerTeamTab organizationId={String(activeWorkspace?.organizationId || '')} />
        </section>
      )}
    </main>
  );
}
