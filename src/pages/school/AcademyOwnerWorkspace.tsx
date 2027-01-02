import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  FileText,
  GraduationCap,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';

import { useAuth } from '@/store/auth.store';
import { RequireWorkspaceScope } from '@/components/auth/RequireWorkspaceScope';
import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Card, CardContent, CardHeader } from '@/components/ui/ds/Card';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import { Input, Textarea } from '@/components/ui/ds/Input';
import { ListSkeleton } from '@/components/ui/ds/Skeleton';
import { Modal } from '@/components/ui/ds/Modal';
import { PageHeader, StatCard } from '@/components/ui/ds/StatCard';
import { WorkspaceRoleStart } from '@/components/workspaces/WorkspaceRoleStart';
import WorkflowCoachCard from '@/components/onboarding/WorkflowCoachCard';
import { buildRoleOnboardingContextIdentity, reportRoleOnboardingTaskVerified } from '@/lib/roleOnboardingVerification';
import * as api from '@/utils/api';
import AcademyTeamTab from './AcademyTeamTab';

type AcademyTab = 'courses' | 'students' | 'team';
type CourseStatus = 'draft' | 'published' | 'archived';

interface AcademyCourse {
  id: string;
  title: string;
  description?: string | null;
  category?: string | null;
  instructor?: string | null;
  author?: string | null;
  price?: number | null;
  durationHours?: number | null;
  publicationStatus?: CourseStatus | string;
  modules?: AcademyCourseModule[];
  _count?: {
    lessons?: number;
    enrollments?: number;
    assessmentAttempts?: number;
    certificates?: number;
  };
}

interface AcademyCourseLesson {
  title: string;
  type: 'text' | 'video';
  contentUrl: string;
  duration: number;
  order: number;
}

interface AcademyCourseModule {
  title: string;
  lessons: AcademyCourseLesson[];
}

interface AcademyEnrollment {
  id: string;
  learner: { id: string; name: string; email: string };
  course: { id: string; title: string; publicationStatus?: string };
  progress: number;
  completed: boolean;
  accessStatus: string;
  acquisitionType: string;
  enrolledAt: string;
  updatedAt?: string | null;
  accessExpiresAt?: string | null;
}

interface CourseForm {
  title: string;
  description: string;
  category: string;
  instructor: string;
  price: string;
  durationHours: string;
  firstLessonTitle: string;
  firstLessonContent: string;
}

const EMPTY_FORM: CourseForm = {
  title: '',
  description: '',
  category: '',
  instructor: '',
  price: '0',
  durationHours: '',
  firstLessonTitle: '',
  firstLessonContent: '',
};

function statusLabel(status?: string) {
  if (status === 'published') return 'Опубликован';
  if (status === 'archived') return 'В архиве';
  return 'Черновик';
}

function statusVariant(status?: string): 'success' | 'warning' | 'default' {
  if (status === 'published') return 'success';
  if (status === 'archived') return 'warning';
  return 'default';
}

function historyCount(course: AcademyCourse) {
  return Number(course._count?.enrollments || 0)
    + Number(course._count?.assessmentAttempts || 0)
    + Number(course._count?.certificates || 0);
}

function progressValue(value: unknown) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, Math.min(100, numeric)) : 0;
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' }).format(date);
}

function normalizeCourseModules(course: AcademyCourse): AcademyCourseModule[] {
  const stored = Array.isArray(course.modules) ? course.modules : [];
  if (!stored.length) return [{ title: 'Модуль 1', lessons: [] }];
  return stored.map((module, moduleIndex) => ({
    ...module,
    title: String(module.title || `Модуль ${moduleIndex + 1}`),
    lessons: Array.isArray(module.lessons)
      ? module.lessons.map((lesson, lessonIndex) => ({
          ...lesson,
          title: String(lesson.title || `Урок ${lessonIndex + 1}`),
          type: lesson.type === 'video' ? 'video' : 'text',
          contentUrl: String(lesson.contentUrl || ''),
          duration: Math.max(0, Number(lesson.duration) || 0),
          order: Number.isFinite(Number(lesson.order)) ? Number(lesson.order) : lessonIndex,
        }))
      : [],
  }));
}

function accessLabel(status: string, completed: boolean, accessExpiresAt?: string | null) {
  if (completed) return { label: 'Завершено', variant: 'success' as const };
  if (status === 'refunded') return { label: 'Возврат оформлен', variant: 'warning' as const };
  if (status === 'suspended') return { label: 'Приостановлен', variant: 'warning' as const };
  const expiry = accessExpiresAt ? new Date(accessExpiresAt).getTime() : null;
  if (status === 'expired' || (expiry !== null && Number.isFinite(expiry) && expiry <= Date.now())) {
    return { label: 'Срок доступа истёк', variant: 'default' as const };
  }
  if (status === 'active') return { label: 'Доступ открыт', variant: 'success' as const };
  return { label: 'Доступ закрыт', variant: 'default' as const };
}

function AcademyContextPrompt() {
  return (
    <div className="mx-auto max-w-2xl p-4 sm:p-6">
      <Card>
        <CardContent className="space-y-4 p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-dv-gold/10 text-dv-gold">
              <GraduationCap size={22} />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-semibold text-txt-primary">Кабинет академии</h1>
              <p className="text-sm text-txt-secondary">Сначала выберите организацию Academy</p>
            </div>
          </div>
          <p className="text-sm leading-6 text-txt-secondary">
            Данные курсов и учащихся открываются только в контексте принадлежащей вам академии.
            Нажмите на название организации в верхней панели DentVision, выберите академию и вернитесь сюда.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function AcademyOwnerWorkspace() {
  const { user, loading, activeWorkspace } = useAuth();
  const organizationType = String(activeWorkspace?.scopeType || '').toUpperCase();

  if (loading) {
    return <div className="p-6"><ListSkeleton count={4} /></div>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (activeWorkspace?.scopeType === 'LECTURER') {
    return <Navigate to="/school/workspace" replace />;
  }
  if (organizationType !== 'ACADEMY') {
    return <AcademyContextPrompt />;
  }

  return (
    <RequireWorkspaceScope scopeType="ACADEMY">
      <AcademyManagement key={`${activeWorkspace?.scopeId || ''}:${activeWorkspace?.organizationId || ''}`} />
    </RequireWorkspaceScope>
  );
}

function AcademyManagement() {
  const { activeWorkspace, user, effectiveRole, role } = useAuth();
  const onboardingContextIdentity = buildRoleOnboardingContextIdentity({ userId: user?.id, workspace: activeWorkspace, effectiveRole, role: String(role || '') });
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab: AcademyTab = searchParams.get('tab') === 'students' ? 'students' : searchParams.get('tab') === 'team' || searchParams.get('section') === 'team' ? 'team' : 'courses';
  const [tab, setTab] = useState<AcademyTab>(requestedTab);
  const requestedSection = searchParams.get('section');
  const sectionTitles: Record<string, string> = {
    content: 'Редактор учебных материалов',
    assessments: 'Оценивание и тесты',
    certificates: 'Сертификаты',
    schedule: 'Расписание занятий',
    finance: 'Финансы академии',
    analytics: 'Аналитика обучения',
  };
  const [courses, setCourses] = useState<AcademyCourse[]>([]);
  const [enrollments, setEnrollments] = useState<AcademyEnrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    setTab(requestedTab);
    setQuery('');
  }, [requestedTab]);

  const [formOpen, setFormOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<AcademyCourse | null>(null);
  const [form, setForm] = useState<CourseForm>({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [busyCourseId, setBusyCourseId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AcademyCourse | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [accessTarget, setAccessTarget] = useState<{ enrollment: AcademyEnrollment; action: 'suspend' | 'restore' } | null>(null);
  const [accessReason, setAccessReason] = useState('');
  const [accessSaving, setAccessSaving] = useState(false);
  const [contentTarget, setContentTarget] = useState<AcademyCourse | null>(null);
  const [contentModules, setContentModules] = useState<AcademyCourseModule[]>([]);
  const [contentSaving, setContentSaving] = useState(false);
  const requestGeneration = useRef(0);

  const contextKey = `${activeWorkspace?.scopeType || 'none'}:${activeWorkspace?.scopeId || 'none'}:${activeWorkspace?.organizationId || 'none'}`;
  const requestedContentCourseId = searchParams.get('courseId');

  const loadData = useCallback(async (silent = false) => {
    const generation = ++requestGeneration.current;
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [courseRows, learnerRows] = await Promise.all([
        api.getManagedSchoolCourses(),
        api.getManagedSchoolEnrollments(),
      ]);
      if (generation !== requestGeneration.current) return;
      setCourses(Array.isArray(courseRows) ? courseRows : []);
      setEnrollments(Array.isArray(learnerRows) ? learnerRows : []);
    } catch (cause) {
      if (generation !== requestGeneration.current) return;
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить данные академии');
    } finally {
      if (generation === requestGeneration.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadData();
    return () => { requestGeneration.current += 1; };
    // The API client reads the active JWT. Reload whenever the selected Academy changes.
  }, [contextKey, loadData]);

  useEffect(() => {
    if (requestedSection !== 'content' || !requestedContentCourseId) return;
    const course = courses.find((item) => item.id === requestedContentCourseId);
    if (!course || contentTarget?.id === course.id) return;
    setContentTarget(course);
    setContentModules(normalizeCourseModules(course));
  }, [requestedSection, requestedContentCourseId, courses, contentTarget?.id]);

  const publishedCount = courses.filter((course) => course.publicationStatus === 'published').length;
  const archivedCount = courses.filter((course) => course.publicationStatus === 'archived').length;
  const activeLearners = enrollments.filter((row) => row.accessStatus === 'active' && !row.completed && (!row.accessExpiresAt || new Date(row.accessExpiresAt).getTime() > Date.now())).length;
  const completedLearners = enrollments.filter((row) => row.completed).length;

  const filteredCourses = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('ru-RU');
    if (!normalized) return courses;
    return courses.filter((course) =>
      [course.title, course.category, course.instructor, course.author]
        .some((value) => String(value || '').toLocaleLowerCase('ru-RU').includes(normalized)),
    );
  }, [courses, query]);

  const filteredEnrollments = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('ru-RU');
    if (!normalized) return enrollments;
    return enrollments.filter((row) =>
      [row.learner?.name, row.learner?.email, row.course?.title]
        .some((value) => String(value || '').toLocaleLowerCase('ru-RU').includes(normalized)),
    );
  }, [enrollments, query]);

  function openContent(course: AcademyCourse) {
    setContentTarget(course);
    setContentModules(normalizeCourseModules(course));
    setSearchParams({ section: 'content', courseId: course.id });
  }

  function closeContent() {
    if (contentSaving) return;
    setContentTarget(null);
    setSearchParams({ section: 'content' }, { replace: true });
  }

  function addContentModule() {
    setContentModules((current) => [
      ...current,
      { title: `Модуль ${current.length + 1}`, lessons: [] },
    ]);
  }

  function patchContentModule(moduleIndex: number, patch: Partial<AcademyCourseModule>) {
    setContentModules((current) => current.map((module, index) =>
      index === moduleIndex ? { ...module, ...patch } : module,
    ));
  }

  function addContentLesson(moduleIndex: number) {
    setContentModules((current) => current.map((module, index) => index === moduleIndex
      ? {
          ...module,
          lessons: [...module.lessons, {
            title: '',
            type: 'text',
            contentUrl: '',
            duration: 10,
            order: module.lessons.length,
          }],
        }
      : module,
    ));
  }

  function patchContentLesson(moduleIndex: number, lessonIndex: number, patch: Partial<AcademyCourseLesson>) {
    setContentModules((current) => current.map((module, index) => index === moduleIndex
      ? {
          ...module,
          lessons: module.lessons.map((lesson, rowIndex) =>
            rowIndex === lessonIndex ? { ...lesson, ...patch } : lesson,
          ),
        }
      : module,
    ));
  }

  function removeContentLesson(moduleIndex: number, lessonIndex: number) {
    setContentModules((current) => current.map((module, index) => index === moduleIndex
      ? { ...module, lessons: module.lessons.filter((_, rowIndex) => rowIndex !== lessonIndex) }
      : module,
    ));
  }

  function removeContentModule(moduleIndex: number) {
    setContentModules((current) => current.filter((_, index) => index !== moduleIndex));
  }

  async function saveCourseContent() {
    if (!contentTarget) return;
    if (contentHistoryLocked) {
      setNotice({ type: 'error', text: 'Материалы курса с учебной историей нельзя заменять. Создайте новую редакцию курса.' });
      return;
    }
    const normalized = contentModules.map((module) => ({
      title: module.title.trim(),
      lessons: module.lessons.map((lesson, index) => ({
        title: lesson.title.trim(),
        type: lesson.type,
        contentUrl: lesson.contentUrl.trim(),
        duration: Math.max(0, Math.floor(Number(lesson.duration) || 0)),
        order: index,
      })),
    }));
    const invalid = normalized.length === 0
      || normalized.some((module) => !module.title || module.lessons.length === 0
        || module.lessons.some((lesson) => !lesson.title || !lesson.contentUrl));
    if (invalid) {
      setNotice({ type: 'error', text: 'У каждого модуля должно быть название и хотя бы один заполненный урок.' });
      return;
    }

    setContentSaving(true);
    setNotice(null);
    try {
      await api.updateSchoolCourse(contentTarget.id, { modules: normalized });
      setNotice({ type: 'success', text: 'Учебные материалы сохранены.' });
      setContentTarget(null);
      setSearchParams({ section: 'content' }, { replace: true });
      await loadData(true);
    } catch (cause) {
      setNotice({ type: 'error', text: cause instanceof Error ? cause.message : 'Не удалось сохранить учебные материалы' });
    } finally {
      setContentSaving(false);
    }
  }

  function openCreate() {
    setEditingCourse(null);
    setForm({ ...EMPTY_FORM });
    setFormOpen(true);
  }

  function openEdit(course: AcademyCourse) {
    setEditingCourse(course);
    setForm({
      title: course.title || '',
      description: course.description || '',
      category: course.category || '',
      instructor: course.instructor || course.author || '',
      price: String(course.price ?? 0),
      durationHours: String(course.durationHours ?? ''),
      firstLessonTitle: '',
      firstLessonContent: '',
    });
    setFormOpen(true);
  }

  async function saveCourse(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.title.trim()) {
      setNotice({ type: 'error', text: 'Введите название курса' });
      return;
    }
    if (!editingCourse && (!form.description.trim() || !form.firstLessonTitle.trim() || !form.firstLessonContent.trim())) {
      setNotice({ type: 'error', text: 'Для черновика заполните описание и первый урок. Без этого курс нельзя будет опубликовать.' });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        category: form.category.trim() || null,
        instructor: form.instructor.trim() || null,
        price: Math.max(0, Number(form.price) || 0),
        durationHours: Math.max(0, Number(form.durationHours) || 0),
      };
      if (editingCourse) {
        // Do not send modules here: the API preserves lesson IDs and learner progress.
        await api.updateSchoolCourse(editingCourse.id, payload);
        setNotice({ type: 'success', text: 'Данные курса обновлены; уроки и учебная история сохранены.' });
      } else {
        await api.createSchoolCourse({
          ...payload,
          modules: [{
            title: 'Модуль 1',
            lessons: [{
              title: form.firstLessonTitle.trim(),
              type: 'text',
              contentUrl: form.firstLessonContent.trim(),
              duration: 10,
              order: 0,
            }],
          }],
        });
        setNotice({ type: 'success', text: 'Черновик создан с первым уроком. Проверьте материалы и опубликуйте курс, когда он готов.' });
      }
      setFormOpen(false);
      await loadData(true);
    } catch (cause) {
      setNotice({ type: 'error', text: cause instanceof Error ? cause.message : 'Не удалось сохранить курс' });
    } finally {
      setSaving(false);
    }
  }

  async function changePublication(course: AcademyCourse) {
    const status = course.publicationStatus === 'published' ? 'archived' : 'published';
    setBusyCourseId(course.id);
    setNotice(null);
    try {
      await api.updateSchoolCoursePublication(course.id, status);
      if (status === 'published') reportRoleOnboardingTaskVerified('academy.courses', onboardingContextIdentity);
      setNotice({
        type: 'success',
        text: status === 'published'
          ? 'Курс опубликован. Он снова доступен для новых учащихся.'
          : 'Курс скрыт из каталога. Доступ действующих учащихся сохранён.',
      });
      await loadData(true);
    } catch (cause) {
      setNotice({ type: 'error', text: cause instanceof Error ? cause.message : 'Не удалось изменить публикацию курса' });
    } finally {
      setBusyCourseId(null);
    }
  }

  function openAccessChange(enrollment: AcademyEnrollment, action: 'suspend' | 'restore') {
    setAccessReason('');
    setAccessTarget({ enrollment, action });
  }

  async function saveAccessChange() {
    if (!accessTarget || accessSaving) return;
    const reason = accessReason.trim();
    if (reason.length < 8 || reason.length > 400) {
      setNotice({ type: 'error', text: 'Укажите причину длиной от 8 до 400 символов.' });
      return;
    }
    setAccessSaving(true);
    setNotice(null);
    try {
      const result = await api.updateManagedSchoolEnrollmentAccess(accessTarget.enrollment.id, accessTarget.action, reason);
      const nextStatus = result?.accessStatus || (accessTarget.action === 'suspend' ? 'suspended' : 'active');
      setEnrollments((current) => current.map((row) => row.id === accessTarget.enrollment.id
        ? { ...row, accessStatus: nextStatus, updatedAt: result?.updatedAt || new Date().toISOString() }
        : row));
      setNotice({ type: 'success', text: accessTarget.action === 'suspend' ? 'Доступ к курсу приостановлен. Оплата и учебная история сохранены.' : 'Доступ к курсу восстановлен до исходной даты окончания.' });
      setAccessTarget(null);
      setAccessReason('');
    } catch (cause) {
      setNotice({ type: 'error', text: cause instanceof Error ? cause.message : 'Не удалось изменить доступ учащегося' });
    } finally {
      setAccessSaving(false);
    }
  }

  async function removeCourse() {
    if (!deleteTarget) return;
    setDeleting(true);
    setNotice(null);
    try {
      await api.deleteSchoolCourse(deleteTarget.id);
      setDeleteTarget(null);
      setNotice({ type: 'success', text: 'Курс удалён.' });
      await loadData(true);
    } catch (cause) {
      setNotice({ type: 'error', text: cause instanceof Error ? cause.message : 'Не удалось удалить курс' });
    } finally {
      setDeleting(false);
    }
  }

  const title = activeWorkspace?.name || 'Ваша академия';
  const contentHistoryLocked = Boolean(contentTarget && historyCount(contentTarget) > 0);

  return (
    <div data-onboarding="academy-workspace" className="mx-auto max-w-[1280px] space-y-5 overflow-x-hidden p-4 sm:p-6">
      <PageHeader
        title="Кабинет академии"
        subtitle={`${title} · каталог, публикация и управление учащимися`}
        icon={<GraduationCap size={22} />}
        actions={(
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="lg" icon={<RefreshCw size={15} />} loading={refreshing} onClick={() => void loadData(true)}>
              Обновить
            </Button>
            {tab === 'courses' && (
              <Button size="lg" icon={<Plus size={16} />} onClick={openCreate}>Новый курс</Button>
            )}
          </div>
        )}
      />

      {tab === 'courses' && !requestedSection && (
        <WorkspaceRoleStart
          roleLabel={activeWorkspace?.roleLabel || 'Руководитель академии'}
          heading="Управляйте курсами и набором учащихся"
          description="Сначала создайте курс с описанием и первым уроком. Проверьте учебные материалы, затем опубликуйте курс в каталоге. После старта обучения отслеживайте зачисления и прогресс учащихся."
          steps={[
            'Создайте курс, заполните описание и добавьте первый урок',
            'Проверьте материалы и опубликуйте курс для новых учащихся',
            'Следите за зачислениями, доступом и прогрессом обучения',
          ]}
          compact
        />
      )}

      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm ${notice.type === 'success' ? 'border-success/25 bg-success/5 text-success' : 'border-error/25 bg-error/5 text-error'}`}
        >
          {notice.text}
        </div>
      )}

      {tab === 'courses' && (
        <WorkflowCoachCard
          topic="academyCourse"
          title="Академия: подготовка курса, публикация и учебная история"
          summary="Публикация открывает набор, а архивация управляет будущими зачислениями. История уже обучающихся должна сохраняться."
          steps={[
            { title: "Создайте полноценный черновик", detail: "Заполните описание и первый урок. До публикации проверьте материалы, ссылки и назначенного лектора." },
            { title: "Проверьте программу и опубликуйте курс", detail: "У каждого модуля должно быть название и хотя бы один заполненный урок. Откройте материалы и убедитесь, что они доступны учащимся." },
            { title: "Следите за зачислениями и доступом", detail: "Оплата, активный доступ, приостановка и завершение обучения — разные состояния. Для приостановки указывайте причину; восстановление не должно стирать учебный прогресс." },
            { title: "Архивируйте без потери истории", detail: "Архив скрывает курс от новых учащихся, но не должен удалять историю существующих зачислений, оценок и сертификатов." },
          ]}
          warning="Не заменяйте материалы курса с учебной историей без предусмотренной новой редакции. Архивирование не равно удалению данных учащихся."
          className="mb-4"
        />
      )}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <StatCard label="Всего курсов" value={courses.length} icon={<BookOpen size={18} />} />
        <StatCard label="Опубликовано" value={publishedCount} icon={<BookOpen size={18} />} tone="success" />
        <StatCard label="Действующие учащиеся" value={activeLearners} icon={<Users size={18} />} tone="info" />
        <StatCard label="Завершили обучение" value={completedLearners} icon={<GraduationCap size={18} />} tone="success" />
        <StatCard label="В архиве" value={archivedCount} icon={<Archive size={18} />} tone="warning" />
      </div>

      {requestedSection && sectionTitles[requestedSection] && (
        <div className="rounded-xl border border-bdr-subtle bg-surface-raised px-4 py-3">
          <p className="text-sm font-medium text-txt-primary">{sectionTitles[requestedSection]}</p>
          <p className="mt-1 text-sm leading-5 text-txt-secondary">
            {requestedSection === 'content'
              ? 'Выберите курс в списке ниже, чтобы открыть редактор модулей и уроков. Если у курса уже есть зачисления, результаты оценивания или сертификаты, материалы будут доступны только для просмотра.'
              : 'Этот процесс ещё не подключён к рабочему кабинету полностью. Сейчас доступны управление карточками курсов, безопасная публикация и архивирование, а также реестр зачислений и прогресса учащихся. Неисполненные действия здесь не имитируются.'}
          </p>
          <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => setSearchParams({ tab: 'courses' }, { replace: true })}>
            Открыть управление курсами
          </Button>
        </div>
      )}

      <Card data-onboarding="academy-courses-and-learners">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">

          {tab !== 'team' && (
            <div className="w-full sm:max-w-xs">
              <Input
                aria-label={tab === 'courses' ? 'Поиск по курсам' : 'Поиск учащихся'}
                className="min-h-11"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={tab === 'courses' ? 'Найти курс…' : 'Имя, email или курс…'}
                icon={<Search size={16} />}
                clearable
              />
            </div>
          )}
        </CardHeader>
        <CardContent>
          {error && (
            <div className="mb-4 rounded-xl border border-error/25 bg-error/5 p-4 text-sm text-error">
              <p>{error}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => void loadData()}>
                Повторить загрузку
              </Button>
            </div>
          )}

          {tab === 'team' ? (
            <AcademyTeamTab organizationId={String(activeWorkspace?.organizationId || '')} />
          ) : loading ? (
            <ListSkeleton count={5} />
          ) : tab === 'courses' ? (
            filteredCourses.length === 0 ? (
              <EmptyState
                icon={<BookOpen size={22} />}
                title={query ? 'Курсы не найдены' : 'Пока нет курсов'}
                description={query ? 'Измените поисковый запрос.' : 'Создайте черновик первого курса. Перед публикацией проверьте содержание и назначьте ответственного лектора.'}
                action={!query ? <Button onClick={openCreate} icon={<Plus size={15} />}>Создать курс</Button> : undefined}
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {filteredCourses.map((course) => {
                  const history = historyCount(course);
                  const countKnown = Boolean(course._count);
                  const canDelete = countKnown && history === 0;
                  const status = String(course.publicationStatus || 'draft');
                  const actionLabel = status === 'published'
                    ? 'Убрать в архив'
                    : status === 'archived' ? 'Вернуть в каталог' : 'Опубликовать';
                  return (
                    <article key={course.id} className="min-w-0 rounded-xl border border-bdr-subtle bg-surface-raised p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="break-words text-base font-semibold text-txt-primary">{course.title}</h3>
                          <p className="mt-1 text-xs text-txt-muted">
                            {[course.category, course.instructor || course.author].filter(Boolean).join(' · ') || 'Категория и лектор не указаны'}
                          </p>
                        </div>
                        <Badge variant={statusVariant(status)}>{statusLabel(status)}</Badge>
                      </div>

                      {course.description && (
                        <p className="mt-3 line-clamp-2 text-sm leading-5 text-txt-secondary">{course.description}</p>
                      )}

                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-txt-muted sm:grid-cols-4">
                        <span>{Number(course._count?.lessons || 0)} уроков</span>
                        <span>{Number(course._count?.enrollments || 0)} зачислений</span>
                        <span>{Number(course.price || 0).toLocaleString('ru-RU')} ₸</span>
                        <span>{course.durationHours ? `${course.durationHours} ч` : 'Длительность —'}</span>
                      </div>

                      {history > 0 ? (
                        <p className="mt-3 text-xs text-txt-secondary">
                          История учащихся защищена: {history} записей об обучении, оценивании и сертификатах. Удаление недоступно.
                        </p>
                      ) : !countKnown ? (
                        <p className="mt-3 text-xs text-txt-muted">История ещё не загружена — удаление временно недоступно.</p>
                      ) : null}

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-bdr-subtle pt-3">
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" variant="ghost" size="sm" icon={<Pencil size={14} />} onClick={() => openEdit(course)}>
                            Изменить данные
                          </Button>
                          <Button type="button" variant="ghost" size="sm" icon={<FileText size={14} />} onClick={() => openContent(course)}>
                            Учебные материалы
                          </Button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            icon={status === 'published' ? <Archive size={14} /> : <ArchiveRestore size={14} />}
                            loading={busyCourseId === course.id}
                            disabled={busyCourseId !== null}
                            onClick={() => void changePublication(course)}
                          >
                            {actionLabel}
                          </Button>
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            icon={<Trash2 size={14} />}
                            disabled={!canDelete || busyCourseId !== null}
                            title={canDelete ? 'Удалить курс без истории' : 'Удаление запрещено при наличии или неизвестном состоянии учебной истории'}
                            onClick={() => setDeleteTarget(course)}
                          >
                            Удалить
                          </Button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : (
            filteredEnrollments.length === 0 ? (
              <EmptyState
                icon={<Users size={22} />}
                title={query ? 'Учащиеся не найдены' : 'Пока нет зачисленных учащихся'}
                description={query ? 'Измените поисковый запрос.' : 'Когда пользователь запишется на курс вашей академии, его прогресс появится здесь.'}
              />
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-txt-muted">
                  <Badge variant="success">{activeLearners} обучаются</Badge>
                  <Badge variant="default">{completedLearners} завершили</Badge>
                  <span>Показано записей: {filteredEnrollments.length}</span>
                </div>
                <div className="space-y-2 md:hidden">
                  {filteredEnrollments.map((row) => {
                    const progress = progressValue(row.progress);
                    const access = accessLabel(row.accessStatus, row.completed, row.accessExpiresAt);
                    const expiryTimestamp = row.accessExpiresAt ? new Date(row.accessExpiresAt).getTime() : null;
                    const accessExpired = row.accessStatus === 'expired'
                      || (expiryTimestamp !== null && (!Number.isFinite(expiryTimestamp) || expiryTimestamp <= Date.now()));
                    return (
                      <article key={row.id} className="rounded-xl border border-bdr-subtle bg-surface-raised p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold text-txt-primary">{row.learner?.name || 'Учащийся'}</p>
                            <p className="break-all text-xs text-txt-muted">{row.learner?.email || 'Email не указан'}</p>
                          </div>
                          <Badge variant={access.variant}>{access.label}</Badge>
                        </div>
                        <p className="mt-3 text-sm text-txt-secondary">{row.course?.title || 'Курс удалён'}</p>
                        <div className="mt-2 flex items-center justify-between text-xs text-txt-muted">
                          <span>Прогресс</span><span className="tabular-nums">{progress}%</span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2">
                          <div className="h-full rounded-full bg-dv-gold" style={{ width: `${progress}%` }} />
                        </div>
                        <p className="mt-2 text-xs text-txt-muted">Записан: {formatDate(row.enrolledAt)}</p>
                        {row.accessExpiresAt && <p className="mt-1 text-xs text-txt-muted">Доступ до: {formatDate(row.accessExpiresAt)}</p>}
                        {!row.completed && !accessExpired && row.accessStatus === 'active' && <Button size="sm" variant="outline" className="mt-3 min-h-10" onClick={() => openAccessChange(row, 'suspend')}>Приостановить доступ</Button>}
                        {!row.completed && !accessExpired && row.accessStatus === 'suspended' && <Button size="sm" variant="outline" className="mt-3 min-h-10" onClick={() => openAccessChange(row, 'restore')}>Восстановить доступ</Button>}
                      </article>
                    );
                  })}
                </div>
                <div className="hidden overflow-x-auto rounded-xl border border-bdr-subtle md:block">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="bg-surface-2 text-xs text-txt-muted">
                      <tr>
                        <th className="px-4 py-3 font-medium">Учащийся</th>
                        <th className="px-4 py-3 font-medium">Курс</th>
                        <th className="px-4 py-3 font-medium">Прогресс</th>
                        <th className="px-4 py-3 font-medium">Доступ</th>
                        <th className="px-4 py-3 font-medium">Дата записи</th>
                        <th className="px-4 py-3 font-medium">Действия</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEnrollments.map((row) => {
                        const progress = progressValue(row.progress);
                        const access = accessLabel(row.accessStatus, row.completed, row.accessExpiresAt);
                        const expiryTimestamp = row.accessExpiresAt ? new Date(row.accessExpiresAt).getTime() : null;
                        const accessExpired = row.accessStatus === 'expired'
                          || (expiryTimestamp !== null && (!Number.isFinite(expiryTimestamp) || expiryTimestamp <= Date.now()));
                        return (
                          <tr key={row.id} className="border-t border-bdr-subtle">
                            <td className="px-4 py-3">
                              <p className="font-medium text-txt-primary">{row.learner?.name || 'Учащийся'}</p>
                              <p className="text-xs text-txt-muted">{row.learner?.email || '—'}</p>
                            </td>
                            <td className="px-4 py-3 text-txt-secondary">{row.course?.title || 'Курс удалён'}</td>
                            <td className="px-4 py-3">
                              <div className="flex min-w-[116px] items-center gap-2">
                                <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                                  <div className="h-full rounded-full bg-dv-gold" style={{ width: `${progress}%` }} />
                                </div>
                                <span className="w-9 text-right text-xs tabular-nums text-txt-muted">{progress}%</span>
                              </div>
                            </td>
                            <td className="px-4 py-3"><Badge variant={access.variant}>{access.label}</Badge>{row.accessExpiresAt && <p className="mt-1 text-xs text-txt-muted">До {formatDate(row.accessExpiresAt)}</p>}</td>
                            <td className="px-4 py-3 text-xs text-txt-muted">{formatDate(row.enrolledAt)}</td>
                            <td className="px-4 py-3">
                              {!row.completed && !accessExpired && row.accessStatus === 'active' && <Button size="xs" variant="outline" onClick={() => openAccessChange(row, 'suspend')}>Приостановить</Button>}
                              {!row.completed && !accessExpired && row.accessStatus === 'suspended' && <Button size="xs" variant="outline" onClick={() => openAccessChange(row, 'restore')}>Восстановить</Button>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )
          )}
        </CardContent>
      </Card>

      <Modal
        open={formOpen}
        onClose={() => { if (!saving) setFormOpen(false); }}
        title={editingCourse ? 'Редактировать курс' : 'Новый курс'}
        description="Основные данные карточки. Структура уроков и тестов сохраняется отдельно, чтобы не повредить прогресс учащихся."
        size="lg"
      >
        <form className="space-y-3 overflow-y-auto p-4 sm:p-6" onSubmit={(event) => void saveCourse(event)}>
          <Input
            label="Название курса *"
            value={form.title}
            onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
            required
            maxLength={180}
            className="min-h-11"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Категория"
              value={form.category}
              onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
              maxLength={80}
              className="min-h-11"
            />
            <Input
              label="Автор / ведущий курса"
              value={form.instructor}
              onChange={(event) => setForm((current) => ({ ...current, instructor: event.target.value }))}
              maxLength={120}
              className="min-h-11"
            />
            <Input
              label="Цена, ₸"
              type="number"
              min="0"
              step="1"
              value={form.price}
              onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))}
              className="min-h-11"
            />
            <Input
              label="Продолжительность, часов"
              type="number"
              min="0"
              step="1"
              value={form.durationHours}
              onChange={(event) => setForm((current) => ({ ...current, durationHours: event.target.value }))}
              className="min-h-11"
            />
          </div>
          <Textarea
            label="Описание"
            value={form.description}
            onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
            rows={4}
            maxLength={4000}
          />
          {!editingCourse && (
            <>
              <Input
                label="Название первого урока *"
                value={form.firstLessonTitle}
                onChange={(event) => setForm((current) => ({ ...current, firstLessonTitle: event.target.value }))}
                required
                maxLength={180}
                className="min-h-11"
              />
              <Textarea
                label="Материал первого урока *"
                value={form.firstLessonContent}
                onChange={(event) => setForm((current) => ({ ...current, firstLessonContent: event.target.value }))}
                rows={5}
                required
                maxLength={20000}
              />
            </>
          )}
          {!editingCourse && (
            <p className="rounded-lg border border-bdr-subtle bg-surface-2/50 p-3 text-xs leading-5 text-txt-secondary">
              Новый курс создаётся как черновик. Заполните первый урок, затем опубликуйте курс. Автор в карточке — текстовое имя, назначение аккаунта лектора выполняется отдельно.
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 border-t border-bdr-subtle pt-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" className="min-h-11" disabled={saving} onClick={() => setFormOpen(false)}>
              Отмена
            </Button>
            <Button type="submit" className="min-h-11" loading={saving}>
              {editingCourse ? 'Сохранить данные' : 'Создать черновик'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(contentTarget)}
        onClose={closeContent}
        title={`Учебные материалы · ${contentTarget?.title || 'Курс'}`}
        description={contentHistoryLocked
          ? 'Курс имеет учебную историю. Материалы доступны для просмотра, но замена структуры уроков заблокирована.'
          : 'Управляйте модулями и уроками. Для публикации курс должен содержать хотя бы один заполненный урок.'}
        size="lg"
      >
        <div className="max-h-[70vh] space-y-4 overflow-y-auto p-4 sm:p-6">
          {contentHistoryLocked && (
            <div role="status" className="rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm text-txt-secondary">
              У этого курса есть зачисления, оценки или сертификаты. Существующие учебные материалы сохранены без изменений.
              Для новой программы требуется отдельная редакция курса; версионирование пока не подключено.
            </div>
          )}
          {contentModules.map((module, moduleIndex) => (
            <section key={moduleIndex} className="space-y-3 rounded-xl border border-bdr-subtle p-3 sm:p-4">
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Input
                    label={`Модуль ${moduleIndex + 1}`}
                    value={module.title}
                    disabled={contentHistoryLocked || contentSaving}
                    onChange={(event) => patchContentModule(moduleIndex, { title: event.target.value })}
                    maxLength={180}
                  />
                </div>
                {!contentHistoryLocked && (
                  <Button type="button" variant="ghost" size="sm" disabled={contentSaving} onClick={() => removeContentModule(moduleIndex)}>
                    Удалить модуль
                  </Button>
                )}
              </div>
              {module.lessons.map((lesson, lessonIndex) => (
                <div key={lessonIndex} className="space-y-3 rounded-lg bg-surface-2/60 p-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
                    <Input
                      label={`Урок ${lessonIndex + 1}`}
                      value={lesson.title}
                      disabled={contentHistoryLocked || contentSaving}
                      onChange={(event) => patchContentLesson(moduleIndex, lessonIndex, { title: event.target.value })}
                      maxLength={180}
                    />
                    <label className="block text-sm text-txt-secondary">
                      Тип материала
                      <select
                        aria-label={`Тип материала урока ${lessonIndex + 1}`}
                        className="mt-1 min-h-11 w-full rounded-lg border border-bdr-strong bg-surface-raised px-3 text-sm text-txt-primary"
                        value={lesson.type}
                        disabled={contentHistoryLocked || contentSaving}
                        onChange={(event) => patchContentLesson(moduleIndex, lessonIndex, { type: event.target.value === 'video' ? 'video' : 'text' })}
                      >
                        <option value="text">Текст</option>
                        <option value="video">Видео</option>
                      </select>
                    </label>
                  </div>
                  <Textarea
                    label={lesson.type === 'video' ? 'Ссылка на видео' : 'Текст / ссылка на материал'}
                    value={lesson.contentUrl}
                    disabled={contentHistoryLocked || contentSaving}
                    onChange={(event) => patchContentLesson(moduleIndex, lessonIndex, { contentUrl: event.target.value })}
                    rows={lesson.type === 'video' ? 2 : 4}
                    maxLength={20000}
                  />
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div className="w-40">
                      <Input
                        label="Длительность, минут"
                        type="number"
                        min="0"
                        step="1"
                        value={String(lesson.duration)}
                        disabled={contentHistoryLocked || contentSaving}
                        onChange={(event) => patchContentLesson(moduleIndex, lessonIndex, { duration: Number(event.target.value) })}
                      />
                    </div>
                    {!contentHistoryLocked && (
                      <Button type="button" variant="ghost" size="sm" disabled={contentSaving} onClick={() => removeContentLesson(moduleIndex, lessonIndex)}>
                        Удалить урок
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              {!contentHistoryLocked && (
                <Button type="button" variant="outline" size="sm" disabled={contentSaving} onClick={() => addContentLesson(moduleIndex)}>
                  <Plus size={14} /> Добавить урок
                </Button>
              )}
            </section>
          ))}
          {contentModules.length === 0 && (
            <EmptyState title="Модулей пока нет" description="Добавьте первый модуль, затем заполните его уроками." />
          )}
          {!contentHistoryLocked && (
            <Button type="button" variant="outline" size="sm" disabled={contentSaving} onClick={addContentModule}>
              <Plus size={14} /> Добавить модуль
            </Button>
          )}
          <div className="flex flex-col-reverse gap-2 border-t border-bdr-subtle pt-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" className="min-h-11" disabled={contentSaving} onClick={closeContent}>
              Закрыть
            </Button>
            {!contentHistoryLocked && (
              <Button type="button" className="min-h-11" loading={contentSaving} onClick={() => void saveCourseContent()}>
                Сохранить материалы
              </Button>
            )}
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(accessTarget)}
        onClose={() => { if (!accessSaving) { setAccessTarget(null); setAccessReason(''); } }}
        title={accessTarget?.action === 'suspend' ? 'Приостановить доступ к курсу?' : 'Восстановить доступ к курсу?'}
        description="Действие влияет только на право обучения. Платёж, история прогресса, экзамены и сертификаты не изменяются."
        size="sm"
      >
        <div className="space-y-4 p-4 sm:p-5">
          <div className="rounded-lg border border-bdr-subtle bg-surface-1 p-3 text-sm text-txt-secondary">
            <p className="font-medium text-txt-primary">{accessTarget?.enrollment.learner.name || 'Учащийся'}</p>
            <p className="mt-1">{accessTarget?.enrollment.course.title || 'Курс'}</p>
          </div>
          <Textarea label="Причина для внутреннего аудита (без персональных медицинских данных)" value={accessReason} onChange={(event) => setAccessReason(event.target.value)} rows={3} maxLength={400} placeholder="Укажите основание действия…" />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" className="min-h-11" disabled={accessSaving} onClick={() => { setAccessTarget(null); setAccessReason(''); }}>Отмена</Button>
            <Button type="button" variant="primary" className="min-h-11" loading={accessSaving} disabled={accessReason.trim().length < 8} onClick={() => void saveAccessChange()}>{accessTarget?.action === 'suspend' ? 'Приостановить' : 'Восстановить'}</Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
        title="Удалить курс?"
        description="Удаление необратимо. Курс можно удалить только при отсутствии зачислений, оцениваний и сертификатов."
        size="sm"
      >
        <div className="space-y-4 p-4 sm:p-5">
          <p className="text-sm leading-6 text-txt-secondary">
            Вы собираетесь удалить «{deleteTarget?.title || 'курс'}» и его материалы. Учебная история с учащимися не затрагивается, поскольку удаление при наличии такой истории запрещено сервером.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" className="min-h-11" disabled={deleting} onClick={() => setDeleteTarget(null)}>
              Отмена
            </Button>
            <Button type="button" variant="danger" className="min-h-11" loading={deleting} onClick={() => void removeCourse()}>
              Удалить курс
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
