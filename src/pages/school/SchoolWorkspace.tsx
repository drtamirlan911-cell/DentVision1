import React, { useEffect, useState, useCallback, useRef } from 'react';
import { ListSkeleton } from '@/components/ui/ds';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { GraduationCap, BookOpen, Wallet, BarChart3, Plus, Trash2, Users, Award, Building2, Camera, ImageIcon, Radio, BookMarked } from 'lucide-react';
import * as api from '@/utils/api';
import { useAuth, useAuthStore } from '@/store/auth.store';
import { beginWorkspaceRequest, isWorkspaceRequestCurrent, selectWorkspaceContext } from '@/lib/workspaceContext';
import { useToast } from '@/components/ui/ds/Toast';
import { Button } from '@/components/ui/ds/Button';
import { Input, Select } from '@/components/ui/ds/Input';
import { Card, CardContent } from '@/components/ui/ds/Card';
import { Badge } from '@/components/ui/ds/Badge';
import { Modal } from '@/components/ui/ds/Modal';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import { PageHeader } from '@/components/ui/ds/StatCard';
import { PROFILE_PHOTO_ACCEPT, readImageAsDataUrl } from '@/lib/image-upload';
import { LECTURER_BENEFITS, PartnerBenefits } from '@/components/PartnerBenefits';
import { WorkspaceRoleStart } from '@/components/workspaces/WorkspaceRoleStart';
import { useCompactShell } from '@/hooks/useCompactShell';

interface LecturerCtx { scopeId: string; organizationId?: string; name?: string; roleLabel?: string; level?: string; academy?: { id: string; name: string } | null }

type OfferFormat = 'course' | 'webinar' | 'textbook' | 'office'

const FORMAT_OPTIONS = [
  { value: 'course', label: 'Онлайн-курс' },
  { value: 'webinar', label: 'Вебинар' },
  { value: 'textbook', label: 'Учебник / PDF' },
  { value: 'office', label: 'Офис-курс' },
]

const FORMAT_LABEL: Record<string, string> = {
  course: 'Курс',
  webinar: 'Вебинар',
  textbook: 'Учебник',
  office: 'Офис-курс',
}

const EMPTY_FORM = {
  format: 'course' as OfferFormat,
  title: '',
  price: '',
  category: '',
  duration: '',
  description: '',
  imageUrl: '',
  startsAt: '',
  seats: '50',
  fileUrl: '',
  pages: '',
  venue: '',
}

// Keys match the real `ExpertLevel` Prisma enum values (lowercase) as the
// backend actually serializes them — this used to be uppercase and never
// matched, silently falling back to the raw enum string everywhere below.
const LEVEL_LABEL: Record<string, string> = {
  new: 'Новый преподаватель', verified: 'Проверенный', expert: 'Эксперт', international_speaker: 'Международный спикер',
};

function fmtMoney(minor: string | number | undefined): string {
  return (Number(minor || 0) / 100).toLocaleString('ru-RU') + ' ₸';
}

export default function SchoolWorkspace() {
  const compactShell = useCompactShell();
  const navigate = useNavigate();
  const toast = useToast();
  const { activeWorkspace } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const tab: 'courses' | 'analytics' | 'finance' | 'profile' =
    requestedTab === 'analytics' || requestedTab === 'finance' || requestedTab === 'profile' ? requestedTab : 'courses';
  const selectTab = useCallback((nextTab: 'courses' | 'analytics' | 'finance' | 'profile') => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'courses') next.delete('tab');
    else next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  const [loading, setLoading] = useState(true);
  const [contexts, setContexts] = useState<LecturerCtx[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [contextSwitching, setContextSwitching] = useState(false);

  const [me, setMe] = useState<any>(null);
  const [courses, setCourses] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [publicationUpdatingId, setPublicationUpdatingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [listFilter, setListFilter] = useState<'all' | OfferFormat>('all');
  const [saving, setSaving] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [bio, setBio] = useState('');
  const [registering, setRegistering] = useState(false);
  const requestGenerationRef = useRef(0);

  const clearWorkspaceData = useCallback(() => {
    setToken(null);
    setMe(null);
    setBio('');
    setCourses([]);
    setAnalytics(null);
    setAddOpen(false);
    setDeleteTarget(null);
    setDeleting(false);
    setPublicationUpdatingId(null);
    setForm({ ...EMPTY_FORM });
    setListFilter('all');
    setSaving(false);
    setPhotoUploading(false);
  }, []);

  const loadAll = useCallback(async (t: string, generation: number) => {
    const [meRes, cRes, aRes] = await Promise.all([
      api.lecturerWs.me(t).catch(() => null),
      api.lecturerWs.courses(t).catch(() => []),
      api.lecturerWs.analytics(t).catch(() => null),
    ]);
    if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
    setMe(meRes);
    setBio(meRes?.bio || '');
    setCourses(Array.isArray(cRes) ? cRes : []);
    setAnalytics(aRes);
  }, []);

  const enter = useCallback(async (scopeId: string) => {
    const generation = beginWorkspaceRequest(requestGenerationRef);
    setLoading(true);
    setContextSwitching(true);
    clearWorkspaceData();
    try {
      let auth = useAuthStore.getState();
      let selectedContext = auth.workspaceContexts.find(
        (workspace) => workspace.scopeType === 'LECTURER' && workspace.scopeId === scopeId,
      );

      // The global workspace selector is the only context switcher. Refresh
      // memberships after lecturer onboarding, then use the same auth-store
      // contract as every other organization.
      if (!selectedContext) {
        const response = await api.getMyContexts();
        if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
        const lecturerContexts = (response.contexts || []).filter(
          (workspace: any) => workspace.scopeType === 'LECTURER',
        ) as LecturerCtx[];
        setContexts(lecturerContexts);
        selectedContext = lecturerContexts.find((workspace) => workspace.scopeId === scopeId) as any;
      }

      let accessToken = auth.activeWorkspace?.scopeType === 'LECTURER'
        && auth.activeWorkspace.scopeId === scopeId
        ? auth.token
        : null;

      if (!accessToken) {
        if (!selectedContext) throw new Error('Рабочее пространство преподавателя не найдено. Обновите список доступных кабинетов.');
        const switched = await auth.switchWorkspace(selectedContext as any);
        if (!switched) return;
        if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
        auth = useAuthStore.getState();
        accessToken = auth.token;
      }
      if (!accessToken) throw new Error('Не удалось определить активную сессию преподавателя');
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
      setToken(accessToken);
      await loadAll(accessToken, generation);
    } catch (error) {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        setToken(null);
        toast.error(error instanceof Error ? error.message : 'Не удалось войти в выбранную организацию преподавателя');
      }
    } finally {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        setContextSwitching(false);
        setLoading(false);
      }
    }
  }, [clearWorkspaceData, loadAll, toast]);

  useEffect(() => {
    const generation = beginWorkspaceRequest(requestGenerationRef);
    (async () => {
      try {
        const res = await api.getMyContexts();
        if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
        const lec = (res.contexts || []).filter((c: any) => c.scopeType === 'LECTURER') as LecturerCtx[];
        setContexts(lec);
        const preferred = selectWorkspaceContext(lec, {
          scopeId: activeWorkspace?.scopeType === 'LECTURER' ? activeWorkspace.scopeId : null,
          organizationId: activeWorkspace?.scopeType === 'LECTURER' ? activeWorkspace.organizationId : null,
        });
        if (preferred) {
          void enter(preferred.scopeId);
          return;
        }
      } catch { /* ignore */ } finally {
        if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) setLoading(false);
      }
    })();
    return () => {
      beginWorkspaceRequest(requestGenerationRef);
    };
    // mount-only — enter() is scoped to the initial contexts; re-calling on deps change is not desired
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const handleWorkspaceSwitch = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; scopeId?: string; scopeType?: string }>).detail;
      if (detail?.scopeType !== 'LECTURER') {
        beginWorkspaceRequest(requestGenerationRef);
        clearWorkspaceData();
        setContextSwitching(false);
        setLoading(false);
        return;
      }
      const prefix = 'LECTURER:';
      const scopeId = detail.scopeId || (String(detail.id || '').startsWith(prefix) ? String(detail.id).slice(prefix.length) : '');
      if (scopeId) void enter(scopeId);
    };
    window.addEventListener('dentvision:workspace-switched', handleWorkspaceSwitch);
    return () => window.removeEventListener('dentvision:workspace-switched', handleWorkspaceSwitch);
  }, [clearWorkspaceData, enter]);

  const becomeLecturer = async () => {
    setRegistering(true);
    try {
      const created = await api.lecturerWs.register({});
      const scopeId = created?.id || created?.lecturer?.id;
      if (!scopeId) throw new Error('Профиль создан, но id не получен');
      setContexts([{ scopeId, level: created.level || 'new', academy: created.academy || null }]);
      await enter(scopeId);
      toast.success('Профиль преподавателя создан');
    } catch (e: any) {
      toast.error(e?.message || 'Не удалось создать профиль преподавателя');
    } finally {
      setRegistering(false);
    }
  };

  const handlePhotoFile = async (file: File | null) => {
    const generation = requestGenerationRef.current;
    try {
      setPhotoUploading(true);
      const dataUrl = await readImageAsDataUrl(file);
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
      setForm((f) => ({ ...f, imageUrl: dataUrl }));
      toast.success('Фото загружено');
    } catch (e: any) {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        toast.error(e?.message || 'Не удалось загрузить фото');
      }
    } finally {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) setPhotoUploading(false);
    }
  };

  const handleAdd = async () => {
    if (!token) return;
    if (!form.title.trim()) { toast.error('Введите название'); return; }
    if ((form.format === 'webinar' || form.format === 'office') && !form.startsAt) {
      toast.error('Укажите дату и время');
      return;
    }
    if (form.format === 'textbook' && !form.fileUrl.trim()) {
      toast.error('Укажите ссылку на файл учебника');
      return;
    }
    const generation = requestGenerationRef.current;
    const actionToken = token;
    setSaving(true);
    try {
      await api.lecturerWs.createCourse(actionToken, {
        format: form.format,
        title: form.title.trim(),
        price: form.price ? Number(form.price) : undefined,
        category: form.category || undefined,
        duration: form.duration || undefined,
        description: form.description || undefined,
        imageUrl: form.imageUrl || undefined,
        startsAt: form.startsAt || undefined,
        seats: form.seats ? Number(form.seats) : undefined,
        fileUrl: form.fileUrl || undefined,
        pages: form.pages ? Number(form.pages) : undefined,
        venue: form.venue || undefined,
      });
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
      toast.success(`${FORMAT_LABEL[form.format] || 'Продукт'} создан`);
      setAddOpen(false);
      setForm({ ...EMPTY_FORM });
      await loadAll(actionToken, generation);
    } catch (e: any) {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        toast.error(e?.message || 'Ошибка при создании');
      }
    } finally {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!token || !deleteTarget || deleting) return;
    const generation = requestGenerationRef.current;
    const actionToken = token;
    setDeleting(true);
    try {
      await api.lecturerWs.deleteCourse(actionToken, deleteTarget.id);
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
      toast.success('Продукт DentVision Academy удалён');
      setDeleteTarget(null);
      await loadAll(actionToken, generation);
    } catch (e: any) {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        toast.error(e?.message || 'Не удалось удалить продукт');
      }
    } finally {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) setDeleting(false);
    }
  };

  const togglePublication = async (course: any) => {
    if (!token || publicationUpdatingId) return;
    const publicationStatus = course.publicationStatus === 'archived' ? 'published' : 'archived';
    const generation = requestGenerationRef.current;
    const actionToken = token;
    setPublicationUpdatingId(course.id);
    try {
      await api.lecturerWs.updateCourse(actionToken, course.id, { publicationStatus });
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
      toast.success(publicationStatus === 'archived' ? 'Продукт убран из публичного каталога. Доступ учащихся сохранён.' : 'Продукт снова опубликован в каталоге.');
      await loadAll(actionToken, generation);
    } catch (e: any) {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        toast.error(e?.message || 'Не удалось изменить публикацию продукта');
      }
    } finally {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) setPublicationUpdatingId(null);
    }
  };

  const saveBio = async () => {
    if (!token) return;
    const generation = requestGenerationRef.current;
    const actionToken = token;
    try {
      await api.lecturerWs.updateMe(actionToken, { bio });
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
      toast.success('Профиль сохранён');
      await loadAll(actionToken, generation);
    } catch (e: any) {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        toast.error(e?.message || 'Ошибка при сохранении');
      }
    }
  };

  const handlePayout = async () => {
    if (!token) return;
    const generation = requestGenerationRef.current;
    const actionToken = token;
    const balance = Number(analytics?.balanceMinor || 0);
    if (balance <= 0) { toast.error('Нет средств для вывода'); return; }
    try {
      await api.lecturerWs.requestPayout(actionToken, { amountMinor: String(balance) });
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return;
      toast.success('Заявка на выплату создана');
      await loadAll(actionToken, generation);
    } catch (e: any) {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        toast.error(e?.message || 'Ошибка при запросе выплаты');
      }
    }
  };

  if (loading) {
    return <ListSkeleton count={6} />;
  }

  if (contexts.length > 0 && !token) {
    const selectedLecturer = activeWorkspace?.scopeType === 'LECTURER';
    return (
      <div className="mx-auto max-w-[900px] space-y-4 overflow-x-hidden p-4 sm:p-6">
        <PageHeader
          title={selectedLecturer ? 'Не удалось открыть кабинет преподавателя' : 'Выберите рабочее пространство'}
          subtitle={selectedLecturer
            ? 'Рабочий контекст выбран, но данные DentVision Academy не загрузились. Повторите загрузку или проверьте доступ.'
            : 'Выбирайте академию или профиль преподавателя в общей панели рабочих пространств DentVision.'}
          icon={<GraduationCap size={22} />}
        />
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm text-txt-muted">
              {selectedLecturer ? activeWorkspace?.name || 'Активный профиль преподавателя' : 'Список доступных академий и профилей лектора находится в общих рабочих пространствах.'}
            </p>
            <Button className="min-h-11" disabled={contextSwitching} onClick={() => {
              if (selectedLecturer && activeWorkspace?.scopeId) void enter(activeWorkspace.scopeId);
              else navigate('/workspaces');
            }}>
              {selectedLecturer ? (contextSwitching ? 'Открываем…' : 'Повторить загрузку') : 'Открыть рабочие пространства'}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (contexts.length === 0) {
    return (
      <div className="p-4 sm:p-6 max-w-full overflow-x-hidden sm:max-w-[900px] mx-auto">
        <PageHeader title="Кабинет преподавателя · DentVision Academy" subtitle="Продажа курсов, вебинаров и учебных материалов · аналитика" icon={<GraduationCap size={22} />} />
        <EmptyState
          icon={<GraduationCap size={36} />}
          title="Станьте преподавателем DentVision Academy"
          description="Создайте профиль преподавателя, чтобы публиковать курсы, вебинары и учебники, смотреть аналитику и запрашивать выплаты."
          action={
              <div className="flex flex-wrap gap-2 justify-center">
              <Button
                size="sm"
                className="min-h-11"
                icon={<GraduationCap size={14} />}
                aria-label="Стать преподавателем"
                disabled={registering}
                onClick={() => void becomeLecturer()}
              >
                {registering ? 'Создание…' : 'Стать преподавателем'}
              </Button>
              <Button size="sm" className="min-h-11" variant="secondary" onClick={() => navigate('/school')}>
                Перейти в DentVision Academy
              </Button>
            </div>
          }
        />
        <PartnerBenefits benefits={LECTURER_BENEFITS} className="mt-6" />
      </div>
    );
  }

  const TABS: Array<{ id: typeof tab; label: string; icon: React.ReactNode }> = [
    { id: 'courses', label: 'Продукты', icon: <BookOpen size={15} /> },
    { id: 'analytics', label: 'Аналитика', icon: <BarChart3 size={15} /> },
    { id: 'finance', label: 'Финансы и выплаты', icon: <Wallet size={15} /> },
    { id: 'profile', label: 'Профиль', icon: <Building2 size={15} /> },
  ];

  const filteredProducts = listFilter === 'all'
    ? courses
    : courses.filter((c) => String(c.format || 'course') === listFilter);

  return (
    <div className="p-4 sm:p-6 max-w-full overflow-x-hidden xl:max-w-[1000px] mx-auto">
      <PageHeader
        title="Кабинет преподавателя · DentVision Academy"
        subtitle={me?.academy?.name ? `Академия: ${me.academy.name} · курсы · вебинары · учебные материалы` : 'Курсы, вебинары и учебные материалы · кабинет независимого преподавателя'}
        icon={<GraduationCap size={22} />}
        actions={me && (
          <Badge variant={me.level === 'expert' || me.level === 'international_speaker' ? 'success' : 'gold'}>
            <Award size={12} className="inline mr-1" />{LEVEL_LABEL[me.level] || me.level}
          </Badge>
        )}
      />
      {tab === 'courses' && (
        <WorkspaceRoleStart
          roleLabel="Преподаватель"
          heading="Создавайте и развивайте свои образовательные продукты"
          description="В этом кабинете вы управляете курсами, вебинарами и учебниками. После публикации отслеживайте продажи, прогресс учащихся и доступный баланс."
          steps={['Проверьте или создайте образовательный продукт', 'Подготовьте материалы и условия доступа', 'Проверяйте результаты в аналитике, а доступный баланс — в финансах']}
          actionLabel="Создать продукт"
          onAction={() => { setForm({ ...EMPTY_FORM }); setAddOpen(true); }}
        />
      )}

      <div className={compactShell ? 'flex flex-wrap gap-1 mt-4 mb-5 border-b border-white/[0.06]' : 'hidden'}>
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => selectTab(t.id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 min-h-11 text-sm font-medium border-b-2 -mb-px transition-colors ${tab === t.id ? 'border-dv-gold text-dv-gold' : 'border-transparent text-txt-muted hover:text-txt-primary'}`}
          >
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {tab === 'courses' && (
        <div>
          {me?.level === 'new' && (
            <div className="mb-4 rounded-lg border border-dv-gold/30 bg-dv-gold/10 px-3 py-2.5 text-sm text-txt-secondary">
              Профиль преподавателя ожидает подтверждения администрацией — платные продукты и выплаты станут доступны после проверки.
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex flex-wrap gap-1.5">
              {([{ id: 'all', label: 'Все' }, ...FORMAT_OPTIONS.map((f) => ({ id: f.value, label: f.label }))] as Array<{ id: string; label: string }>).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setListFilter(f.id as typeof listFilter)}
                  className={`px-2.5 py-1 rounded-md text-xs border transition-colors min-h-11 ${
                    listFilter === f.id
                      ? 'border-dv-gold/50 bg-dv-gold/10 text-dv-gold'
                      : 'border-bdr-subtle text-txt-muted hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <Button variant="primary" size="sm" className="min-h-11" icon={<Plus size={15} />} onClick={() => { setForm({ ...EMPTY_FORM }); setAddOpen(true); }}>
              Создать продукт
            </Button>
          </div>
          <p className="text-sm text-txt-muted mb-3">Показано: {filteredProducts.length} из {courses.length}</p>
          {filteredProducts.length === 0 ? (
            <EmptyState
              icon={<BookOpen size={32} />}
              title="Нет продуктов"
              description="Создайте курс, вебинар или учебник для продажи в DentVision Academy."
              action={<Button size="sm" className="min-h-11" icon={<Plus size={14} />} onClick={() => setAddOpen(true)}>Создать</Button>}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.map((c, i) => {
                const fmt = String(c.format || 'course');
                const isArchived = c.publicationStatus === 'archived';
                const hasLearningHistory =
                  Number(c._count?.enrollments || 0)
                  + Number(c._count?.assessmentAttempts || 0)
                  + Number(c._count?.certificates || 0) > 0;
                return (
                  <motion.div key={c.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.03, 0.3) }}>
                    <Card>
                      <CardContent>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex gap-3 min-w-0">
                            <div className="h-14 w-14 shrink-0 rounded-lg overflow-hidden bg-surface-1 flex items-center justify-center">
                              {c.imageUrl ? (
                                <img src={c.imageUrl} alt={c.title} className="h-full w-full object-cover" />
                              ) : fmt === 'webinar' ? (
                                <Radio size={18} className="text-dv-gold" />
                              ) : fmt === 'textbook' ? (
                                <BookMarked size={18} className="text-dv-gold" />
                              ) : (
                                <ImageIcon size={18} className="text-txt-muted" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Badge variant="gold" size="xs">{FORMAT_LABEL[fmt] || fmt}</Badge>
                                {isArchived && <Badge variant="default" size="xs">В архиве</Badge>}
                                {c.category && <span className="text-[10px] text-txt-muted">{c.category}</span>}
                              </div>
                              <p className="text-sm font-bold text-txt-primary truncate mt-1">{c.title}</p>
                              <p className="text-xs text-txt-muted mt-0.5">
                                {c._count?.enrollments ?? 0} зачислений
                                {fmt === 'course' ? ` · ${c._count?.lessons ?? 0} уроков` : ''}
                                {c.startsAt ? ` · ${String(c.startsAt).slice(0, 16).replace('T', ' ')}` : ''}
                              </p>
                              <p className="text-sm text-dv-gold font-semibold mt-1.5">{c.price ? Number(c.price).toLocaleString('ru-RU') + ' ₸' : 'Бесплатно'}</p>
                              {hasLearningHistory && (
                                <p className="text-xs text-txt-muted mt-2">
                                  Учебная история сохранена — удаление заблокировано
                                </p>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={hasLearningHistory}
                            onClick={() => setDeleteTarget({ id: c.id, title: c.title })}
                            className="p-1.5 rounded-lg text-error hover:bg-error/10 transition-colors shrink-0 min-h-11 min-w-11 inline-flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
                            aria-label={hasLearningHistory ? 'Удаление заблокировано: есть учебная история' : 'Удалить продукт'}
                            title={hasLearningHistory ? 'Есть история обучения' : 'Удалить продукт'}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                        <div className="mt-3 flex justify-end">
                          <Button
                            size="sm"
                            variant="secondary"
                            className="min-h-11"
                            disabled={publicationUpdatingId === c.id}
                            loading={publicationUpdatingId === c.id}
                            onClick={() => togglePublication(c)}
                          >
                            {isArchived ? 'Вернуть в каталог' : 'Убрать в архив'}
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'analytics' && analytics && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCell icon={<BarChart3 size={16} />} label="Всего заработано" value={fmtMoney(analytics.earnedMinor)} />
          <StatCell icon={<Users size={16} />} label="Студентов" value={String(analytics.studentCount)} />
          <StatCell icon={<BookOpen size={16} />} label="Курсов" value={String(analytics.courseCount)} />
        </div>
      )}

      {tab === 'finance' && analytics && (
        <div className="max-w-2xl space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <StatCell icon={<Wallet size={16} />} label="Доступно к выплате" value={fmtMoney(analytics.balanceMinor)} />
            <StatCell icon={<BarChart3 size={16} />} label="Всего заработано" value={fmtMoney(analytics.earnedMinor)} />
          </div>
          <div className="rounded-xl border border-bdr-subtle bg-surface-raised p-4">
            <h2 className="text-sm font-semibold text-txt-primary">Выплаты</h2>
            <p className="mt-1 text-sm text-txt-muted">Запросите перечисление доступного остатка. Выплата подтверждается платформой.</p>
            <Button variant="primary" className="mt-4 min-h-11" icon={<Wallet size={15} />} disabled={Number(analytics.balanceMinor) <= 0} onClick={handlePayout}>
              Запросить выплату ({fmtMoney(analytics.balanceMinor)})
            </Button>
          </div>
        </div>
      )}

      {tab === 'profile' && me && (
        <div className="max-w-full md:max-w-[560px] space-y-3">
          <div>
            <label className="text-xs text-txt-secondary mb-1.5 block">Уровень (устанавливается платформой)</label>
            <div className="text-sm text-txt-primary">{LEVEL_LABEL[me.level] || me.level}</div>
          </div>
          <Input label="О себе / биография" value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Кратко о вашем опыте" />
          <Button variant="primary" className="min-h-11" onClick={saveBio}>Сохранить профиль</Button>
        </div>
      )}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Новый продукт DentVision Academy" className="w-full max-w-full sm:max-w-md md:max-w-lg xl:max-w-2xl">
        <div className="space-y-3">
          <Select
            label="Тип продукта *"
            className="min-h-11"
            value={form.format}
            onChange={(e) => setForm((f) => ({ ...f, format: e.target.value as OfferFormat }))}
            options={FORMAT_OPTIONS}
          />
          <Input
            label="Название *"
            className="min-h-11"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder={
              form.format === 'webinar'
                ? 'Вебинар: цифровой протокол'
                : form.format === 'textbook'
                  ? 'Учебник по эндодонтии'
                  : 'Основы имплантации'
            }
          />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Цена, ₸" className="min-h-11" type="number" value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} placeholder="85000" />
            <Input label="Категория" className="min-h-11" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} placeholder="Хирургия" />
          </div>
          {(form.format === 'webinar' || form.format === 'office') && (
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Дата и время *"
                className="min-h-11"
                type="datetime-local"
                value={form.startsAt}
                onChange={(e) => setForm((f) => ({ ...f, startsAt: e.target.value }))}
              />
              <Input
                label="Мест"
                className="min-h-11"
                type="number"
                value={form.seats}
                onChange={(e) => setForm((f) => ({ ...f, seats: e.target.value }))}
                placeholder="50"
              />
            </div>
          )}
          {form.format === 'office' && (
            <Input label="Площадка / адрес" className="min-h-11" value={form.venue} onChange={(e) => setForm((f) => ({ ...f, venue: e.target.value }))} placeholder="Алматы, ул. …" />
          )}
          {form.format === 'textbook' && (
            <div className="grid grid-cols-2 gap-3">
              <Input label="Ссылка на файл *" className="min-h-11" value={form.fileUrl} onChange={(e) => setForm((f) => ({ ...f, fileUrl: e.target.value }))} placeholder="https://…/book.pdf" />
              <Input label="Страниц" className="min-h-11" type="number" value={form.pages} onChange={(e) => setForm((f) => ({ ...f, pages: e.target.value }))} placeholder="120" />
            </div>
          )}
          <Input
            label={form.format === 'webinar' ? 'Длительность (мин)' : 'Длительность'}
            className="min-h-11"
            value={form.duration}
            onChange={(e) => setForm((f) => ({ ...f, duration: e.target.value }))}
            placeholder={form.format === 'webinar' ? '90' : '24 часа'}
          />
          <Input label="Описание" className="min-h-11" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} placeholder="Краткое описание" />
          <div>
            <p className="text-xs text-txt-muted mb-1.5">Обложка</p>
            <input
              ref={photoInputRef}
              type="file"
              accept={PROFILE_PHOTO_ACCEPT}
              className="hidden"
              onChange={(e) => {
                void handlePhotoFile(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />
            {form.imageUrl ? (
              <div className="relative h-36 rounded-lg overflow-hidden border border-bdr-subtle mb-2">
                <img src={form.imageUrl} alt="Превью" className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, imageUrl: '' }))}
                  className="absolute top-2 right-2 rounded-md bg-black/50 px-2 py-1 text-[11px] text-txt-primary border-none cursor-pointer"
                >
                  Убрать
                </button>
              </div>
            ) : (
              <div className="h-28 rounded-lg border border-dashed border-white/15 bg-surface-1 flex items-center justify-center mb-2">
                <ImageIcon size={22} className="text-txt-muted" />
              </div>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={<Camera size={14} />}
              loading={photoUploading}
              onClick={() => photoInputRef.current?.click()}
            >
              {form.imageUrl ? 'Заменить фото' : 'Добавить фото'}
            </Button>
          </div>
          <div className="flex gap-3 pt-2">
            <Button variant="ghost" className="min-h-11" onClick={() => setAddOpen(false)}>Отмена</Button>
            <Button variant="primary" className="min-h-11" loading={saving} onClick={handleAdd} icon={<Plus size={15} />}>
              Создать {FORMAT_LABEL[form.format]?.toLowerCase() || 'продукт'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
        title="Подтвердите удаление"
        className="w-full max-w-full sm:max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-txt-primary">
            Удалить «{deleteTarget?.title || 'продукт'}»? Будут удалены сам продукт и его материалы. Продолжить можно только если у продукта нет зачислений, результатов оценивания и сертификатов.
          </p>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            <Button variant="ghost" className="min-h-11" disabled={deleting} onClick={() => setDeleteTarget(null)}>
              Отмена
            </Button>
            <Button variant="primary" className="min-h-11" loading={deleting} onClick={handleDelete}>
              Удалить продукт
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function StatCell({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="p-4 bg-surface-1 border border-bdr-subtle rounded-[14px]">
      <div className="flex items-center gap-2 text-dv-gold mb-2">{icon}</div>
      <p className="text-lg font-bold text-txt-primary">{value}</p>
      <p className="text-xs text-txt-muted mt-0.5">{label}</p>
    </div>
  );
}
