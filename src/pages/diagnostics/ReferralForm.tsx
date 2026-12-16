import { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Send, User, Microscope, FlaskConical, Building2, FlaskRound as FlaskRoundIcon, Upload } from 'lucide-react';
import { useAuth } from '@/store/auth.store';
import { useToast } from '@/components/ui/ds/Toast';
import { Button } from '@/components/ui/ds/Button';
import { Input, Select, Textarea } from '@/components/ui/ds/Input';
import { Card } from '@/components/ui/ds/Card';
import { PageHeader } from '@/components/ui/ds/StatCard';
import { QueryError } from '@/components/ui/ds/QueryError';
import * as api from '@/utils/api';
import { queryKeys } from '@/queries/keys';
import FileUploader from '@/components/diagnostics/FileUploader';
import ToothSelector from '@/components/diagnostics/ToothSelector';
import { withEcosystemContext } from '@/config/ecosystemContextLink';
import type { EcosystemUrlContext } from '@/hooks/useEcosystemUrlContext';

type DiagCategory = '3D' | 'LABORATORY';
const CATEGORIES: { value: DiagCategory; label: string; icon: React.ReactNode }[] = [
  { value: '3D', label: '3D-диагностика', icon: <Microscope size={16} /> },
  { value: 'LABORATORY', label: 'Лабораторные исследования', icon: <FlaskConical size={16} /> },
];

const STUDY_TYPES: Record<string, { value: string; label: string }[]> = {
  '3D': [
    { value: 'CBCT', label: 'CBCT (КЛКТ)' },
    { value: 'OPG', label: 'ОПГ (Панорамный)' },
    { value: 'TRG', label: 'ТРГ (Телерентгенограмма)' },
    { value: 'TMJ', label: 'ВНЧС' },
    { value: 'STL', label: 'STL-скан' },
    { value: 'FACE_SCAN', label: 'Face Scan' },
    { value: 'DICOM', label: 'DICOM-загрузка' },
  ],
  'LABORATORY': [
    { value: 'ALLERGY', label: 'Аллергопробы' },
    { value: 'HISTOLOGY', label: 'Гистология' },
    { value: 'PCR', label: 'ПЦР' },
    { value: 'MICROBIOLOGY', label: 'Микробиология' },
    { value: 'BLOOD', label: 'Анализ крови' },
    { value: 'GENETICS', label: 'Генетика' },
    { value: 'BIOPSY', label: 'Биопсия' },
    { value: 'SALIVA', label: 'Анализ слюны' },
    { value: 'PATHOLOGY', label: 'Патология' },
    { value: 'OTHER', label: 'Другое' },
  ],
};

const PRIORITIES = [
  { value: 'NORMAL', label: 'Обычный' },
  { value: 'URGENT', label: 'Срочный' },
  { value: 'EMERGENCY', label: 'Экстренный' },
];

const GENDERS = [
  { value: '', label: 'Не указан' },
  { value: 'male', label: 'Мужской' },
  { value: 'female', label: 'Женский' },
];

export default function ReferralForm() {
  const { user, clinic, clinics, activeMembership } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialPatientName = searchParams.get('patientName') || '';
  const initialPatientPhone = searchParams.get('patientPhone') || '';
  const initialPatientId = searchParams.get('patientId') || searchParams.get('patient') || '';
  const ecosystemContext: EcosystemUrlContext = {
    patientId: initialPatientId || undefined,
    caseId: searchParams.get('caseId') || undefined,
    branchId: searchParams.get('branchId') || undefined,
    organizationId: searchParams.get('organizationId') || undefined,
  };

  const [category, setCategory] = useState<DiagCategory>('3D');
  const [form, setForm] = useState({
    patientName: initialPatientName, patientIin: '', patientBirth: '', patientGender: '',
    patientPhone: initialPatientPhone, patientEmail: '', pregnancy: false, allergies: '', specialNotes: '',
    studyType: 'CBCT', studyCategory: 'CBCT', complaints: '', preliminaryDx: '', studyGoal: '',
    commentForDoctor: '', commentForLab: '', priority: 'NORMAL',
    centerId: '', centerBranchId: '', labId: '',
  });

  const update = (key: string, value: any) => setForm(f => ({ ...f, [key]: value }));

  // Referral created from a patient's chart — pull IIN/DOB/gender/allergies
  // from records that already exist instead of asking the doctor to retype
  // them. allergies lives on Patient.medicalHistory and is already flattened
  // onto the GET /api/patients/:id response, so one fetch covers everything.
  const { data: prefillPatient } = useQuery({
    queryKey: queryKeys.patient(initialPatientId),
    queryFn: () => api.getPatient(initialPatientId),
    enabled: !!initialPatientId,
  });

  useEffect(() => {
    if (!prefillPatient) return;
    setForm(f => ({
      ...f,
      patientIin: f.patientIin || prefillPatient.iin || '',
      patientBirth: f.patientBirth || prefillPatient.dob || '',
      patientGender: f.patientGender || prefillPatient.gender || '',
      patientEmail: f.patientEmail || prefillPatient.email || '',
      allergies: f.allergies || (prefillPatient as any).allergies || '',
    }));
  }, [prefillPatient]);

  const selectedClinicId = clinic?.id || activeMembership?.clinicId || '';
  const clinicCity = clinic?.city || '';
  type ReferralDraftFile = { id: string; fileName: string; fileType: string; fileSize?: number; file?: File; fileUrl?: string };
  const [files, setFiles] = useState<ReferralDraftFile[]>([]);
  const [referralId, setReferralId] = useState<string | null>(null);
  const [uploadingPendingFiles, setUploadingPendingFiles] = useState(false);
  const [teeth, setTeeth] = useState<number[]>([]);

  const uploadPendingFiles = useCallback(async (targetReferralId: string, pending: ReferralDraftFile[]) => {
    if (!pending.length) {
      navigate(withEcosystemContext(`/diagnostics/referrals/${targetReferralId}`, ecosystemContext));
      return;
    }
    setUploadingPendingFiles(true);
    const uploaded: ReferralDraftFile[] = [];
    const failed: ReferralDraftFile[] = [];
    for (const item of pending) {
      if (!item.file) continue;
      try {
        const response = await api.uploadDiagnosticFile({ referralId: targetReferralId, file: item.file });
        uploaded.push({
          id: response.id,
          fileName: response.fileName || item.fileName,
          fileType: response.fileType || item.fileType,
          fileSize: response.fileSize || item.fileSize,
          fileUrl: 'stored',
        });
      } catch {
        failed.push(item);
      }
    }
    setFiles(current => [
      ...current.filter(item => !pending.some(pendingItem => pendingItem.id === item.id)),
      ...uploaded,
      ...failed,
    ]);
    setUploadingPendingFiles(false);
    if (failed.length) {
      toast.error(`Направление создано. Не удалось загрузить файлов: ${failed.length}. Повторите загрузку или удалите файл.`);
      return;
    }
    toast.success('Направление и файлы сохранены');
    navigate(withEcosystemContext(`/diagnostics/referrals/${targetReferralId}`, ecosystemContext));
  }, [navigate, ecosystemContext, toast]);

  const handleFileUpload = useCallback(async (file: File) => {
    if (!referralId) {
      const id = crypto.randomUUID();
      setFiles(prev => [...prev, { id, fileName: file.name, fileType: file.type, fileSize: file.size, file }]);
      return;
    }
    const response = await api.uploadDiagnosticFile({ referralId, file });
    setFiles(prev => [...prev, {
      id: response.id,
      fileName: response.fileName || file.name,
      fileType: response.fileType || file.type,
      fileSize: response.fileSize || file.size,
      fileUrl: 'stored',
    }]);
  }, [referralId]);

  const handleDeleteFile = useCallback(async (id: string) => {
    const file = files.find(item => item.id === id);
    if (!file) return;
    if (file.file) {
      setFiles(prev => prev.filter(item => item.id !== id));
      return;
    }
    try {
      await api.deleteDiagnosticFile(id);
      setFiles(prev => prev.filter(item => item.id !== id));
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось удалить файл');
    }
  }, [files, toast]);

  // Filter centers by clinic city when the clinic has one; otherwise show all.
  const centersQuery = useQuery({
    queryKey: queryKeys.diagnostics.centers(clinicCity || undefined),
    queryFn: () => api.getDiagnosticCenters(undefined, clinicCity || undefined),
    staleTime: 60_000,
  });
  const { data: centersData } = centersQuery;
  const centers = useMemo(() => (centersData?.data || []).map((c: any) => ({ value: c.id, label: c.city ? `${c.name} (${c.city})` : c.name })), [centersData]);

  const labsQuery = useQuery({
    queryKey: queryKeys.diagnostics.labs(),
    queryFn: () => api.getDiagnosticLaboratories(),
    staleTime: 60_000,
  });
  const { data: labsData } = labsQuery;
  const labs = useMemo(() => (labsData?.data || []).map((l: any) => ({ value: l.id, label: l.city ? `${l.name} (${l.city})` : l.name })), [labsData]);

  const { data: centerStudiesData } = useQuery({
    queryKey: queryKeys.diagnostics.centerPricing(form.centerId),
    queryFn: () => api.getDiagnosticsCenterPricing(form.centerId),
    enabled: !!form.centerId && category === '3D',
  });
  const centerStudies = useMemo(() => ((centerStudiesData?.data || []) as any[]).filter((s: any) => s.active), [centerStudiesData]);

  const { data: centerBranchesData, isLoading: centerBranchesLoading, isError: centerBranchesError, refetch: refetchCenterBranches } = useQuery({
    queryKey: ['diagnostics', 'center-branches', form.centerId],
    queryFn: () => api.getDiagnosticCenterBranches(form.centerId),
    enabled: !!form.centerId && category === '3D',
    staleTime: 60_000,
  });
  const centerBranches = useMemo(
    () => ((centerBranchesData?.data || centerBranchesData || []) as any[]).filter((branch: any) => branch.active !== false),
    [centerBranchesData],
  );
  const centerDefaultBranches = useMemo(() => centerBranches.filter((branch: any) => branch.isDefault), [centerBranches]);
  const centerBranchNeedsSelection = centerBranches.length > 1
    && centerDefaultBranches.length !== 1
    && !form.centerBranchId;

  useEffect(() => {
    if (!form.centerId) {
      if (form.centerBranchId) setForm((current) => ({ ...current, centerBranchId: '' }));
      return;
    }
    if (form.centerBranchId && centerBranches.some((branch: any) => branch.id === form.centerBranchId)) return;
    const nextBranchId = centerDefaultBranches.length === 1
      ? centerDefaultBranches[0].id
      : centerBranches.length === 1
        ? centerBranches[0].id
        : '';
    if (form.centerBranchId !== nextBranchId) {
      setForm((current) => ({ ...current, centerBranchId: nextBranchId }));
    }
  }, [form.centerId, form.centerBranchId, centerBranches, centerDefaultBranches]);

  const { data: labTestsData } = useQuery({
    queryKey: queryKeys.diagnostics.labPricing(form.labId),
    queryFn: () => api.getDiagnosticsLabPricing(form.labId),
    enabled: !!form.labId && category === 'LABORATORY',
  });
  const labTests = useMemo(() => ((labTestsData?.data || []) as any[]).filter((t: any) => t.active), [labTestsData]);

  const orgHasServices = category === '3D' ? centerStudies.length > 0 : labTests.length > 0;
  const orgStudies = category === '3D' ? centerStudies : labTests;

  // When the doctor picks a center/lab that has services, pre-select the first one
  useEffect(() => {
    if (orgHasServices && orgStudies.length > 0) {
      const valid = orgStudies.some((s: any) => s.name === form.studyType);
      if (!valid) {
        update('studyType', orgStudies[0].name);
        update('studyCategory', orgStudies[0].category);
      }
    }
  }, [form.centerId, form.labId, category, orgHasServices]); // eslint-disable-line react-hooks/exhaustive-deps

  const clinicsOpts = useMemo(() =>
    (clinics || []).map((c: any) => ({ value: c.id, label: c.name })), [clinics]);

  const createMutation = useMutation({
    mutationFn: (data: any) => api.createDiagnosticReferral(data),
    onSuccess: async (result: any) => {
      const rid = result?.data?.id || result?.id;
      if (!rid) {
        toast.error('Сервер создал направление, но не вернул его идентификатор.');
        return;
      }
      setReferralId(rid);
      await uploadPendingFiles(rid, files);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (referralId) {
      void uploadPendingFiles(referralId, files.filter(file => Boolean(file.file)));
      return;
    }
    if (!form.patientName.trim()) { toast.warn('Введите имя пациента'); return; }
    if (!form.studyType) { toast.warn('Выберите тип исследования'); return; }
    if (form.centerId && centerBranchNeedsSelection) {
      toast.warn('Выберите филиал диагностического центра для направления');
      return;
    }

    const payload = {
      patientId: initialPatientId || undefined,
      patientName: form.patientName,
      patientIin: form.patientIin || undefined,
      patientBirth: form.patientBirth || undefined,
      patientGender: form.patientGender || undefined,
      patientPhone: form.patientPhone || undefined,
      patientEmail: form.patientEmail || undefined,
      pregnancy: form.pregnancy || undefined,
      allergies: form.allergies || undefined,
      specialNotes: form.specialNotes || undefined,
      clinicId: selectedClinicId,
      doctorId: user!.id,
      category: (form.studyCategory || form.studyType) as any,
      studyType: form.studyType,
      complaints: form.complaints || undefined,
      preliminaryDx: form.preliminaryDx || undefined,
      studyGoal: form.studyGoal || undefined,
      commentForDoctor: form.commentForDoctor || undefined,
      commentForLab: form.commentForLab || undefined,
      priority: form.priority as any,
      centerId: form.centerId || undefined,
      centerBranchId: form.centerBranchId || undefined,
      labId: form.labId || undefined,
      anatomicalSites: teeth.length > 0 ? { teeth } : undefined,
    };

    createMutation.mutate(payload);
  };

  const currentStudies = STUDY_TYPES[category] || [];

  return (
    <motion.form onSubmit={handleSubmit} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      className="p-6 space-y-6 max-w-4xl max-w-full overflow-x-hidden">
      <PageHeader
        title="Новое направление"
        subtitle="Заполните информацию для направления на диагностику"
        icon={<Send size={22} />}
        actions={
          <Button variant="ghost" size="sm" className="min-h-11" icon={<ArrowLeft size={16} />} onClick={() => navigate(withEcosystemContext('/diagnostics', ecosystemContext))}>
            Назад
          </Button>
        }
      />

      {(centersQuery.isError || labsQuery.isError) && (
        <QueryError
          what={centersQuery.isError ? 'список центров' : 'список лабораторий'}
          onRetry={() => { centersQuery.refetch(); labsQuery.refetch(); }}
        />
      )}

      <Card padding="md">
        <label className="text-xs font-bold text-txt-muted uppercase tracking-wider mb-3 block">Тип диагностики</label>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map(c => (
            <button key={c.value} type="button" onClick={() => { setCategory(c.value); const first = STUDY_TYPES[c.value][0]?.value || ''; update('studyType', first); update('studyCategory', first); }}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all border min-h-11 ${category === c.value ? 'bg-dv-gold/10 border-dv-gold/40 text-dv-gold' : 'bg-surface-1 border-bdr-subtle text-txt-muted hover:text-txt-primary'}`}>
              {c.icon}{c.label}
            </button>
          ))}
        </div>
      </Card>

      <Card padding="md">
        <div className="flex items-center gap-2 mb-4">
          <User size={16} className="text-dv-gold" />
          <h2 className="text-sm font-bold text-txt-primary">Пациент</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-2 gap-3">
          <Input label="ФИО *" value={form.patientName} onChange={e => update('patientName', e.target.value)} placeholder="Иванов Иван Иванович" required />
          <Input label="ИИН" value={form.patientIin} onChange={e => update('patientIin', e.target.value)} placeholder="12 цифр" />
          <Input label="Дата рождения" type="date" value={form.patientBirth} onChange={e => update('patientBirth', e.target.value)} />
          <Select label="Пол" value={form.patientGender} onChange={e => update('patientGender', e.target.value)} options={GENDERS} />
          <Input label="Телефон" value={form.patientPhone} onChange={e => update('patientPhone', e.target.value)} placeholder="+7 777 000 00 00" />
          <Input label="Email" type="email" value={form.patientEmail} onChange={e => update('patientEmail', e.target.value)} />
        </div>
        <div className="flex items-center gap-4 mt-3">
          <label className="flex min-h-9 items-center gap-2 text-sm text-txt-secondary cursor-pointer">
            <input type="checkbox" checked={form.pregnancy} onChange={e => update('pregnancy', e.target.checked)}
              className="accent-dv-gold w-4 h-4" />
            Беременность
          </label>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
          <Input label="Аллергии" value={form.allergies} onChange={e => update('allergies', e.target.value)} placeholder="Лидокаин, йод..." />
          <Input label="Особые отметки" value={form.specialNotes} onChange={e => update('specialNotes', e.target.value)} placeholder="Противопоказания, ограничения" />
        </div>
      </Card>

      {category === '3D' && (
        <Card padding="md">
          <div className="flex items-center gap-2 mb-4">
            <Building2 size={16} className="text-dv-gold" />
            <h2 className="text-sm font-bold text-txt-primary">Диагностический центр</h2>
          </div>
          {centers.length > 0 ? (
            <Select label="Центр" value={form.centerId} onChange={e => {
              setForm(current => ({ ...current, centerId: e.target.value, centerBranchId: '', studyType: '', studyCategory: '' }));
            }}
              options={[{ value: '', label: 'Не выбран' }, ...centers]} />
          ) : (
            <p className="text-xs text-txt-muted italic">Нет доступных центров. Добавьте центр через SuperAdmin или регистрацию.</p>
          )}
          {!!form.centerId && centerBranchesLoading && (
            <p className="mt-2 text-xs text-txt-muted">Загружаем филиалы выбранного центра…</p>
          )}
          {!!form.centerId && centerBranchesError && (
            <QueryError what="филиалы диагностического центра" onRetry={() => void refetchCenterBranches()} />
          )}
          {!!form.centerId && !centerBranchesLoading && !centerBranchesError && centerBranches.length > 0 && (
            <div className="mt-3 space-y-1.5">
              <Select
                label="Филиал диагностического центра"
                value={form.centerBranchId}
                onChange={event => update('centerBranchId', event.target.value)}
                placeholder="Выберите филиал"
                options={[
                  { value: '', label: 'Выберите филиал' },
                  ...centerBranches.map((branch: any) => ({
                    value: branch.id,
                    label: `${branch.name}${branch.city ? ` — ${branch.city}` : ''}${branch.isDefault ? ' · Основной' : ''}`,
                  })),
                ]}
              />
              {centerBranchNeedsSelection && (
                <p className="text-xs text-error">У центра несколько филиалов без единственного основного. Для направления обязателен явный выбор.</p>
              )}
              {centerBranches.length === 1 && (
                <p className="text-xs text-txt-muted">Для направления автоматически выбран единственный активный филиал.</p>
              )}
            </div>
          )}
          {!!form.centerId && !centerBranchesLoading && !centerBranchesError && centerBranches.length === 0 && (
            <p className="mt-2 text-xs text-txt-muted">У центра пока нет активных филиалов. Направление будет принято на уровне центра.</p>
          )}
        </Card>
      )}

      {category === 'LABORATORY' && (
        <Card padding="md">
          <div className="flex items-center gap-2 mb-4">
            <FlaskRoundIcon size={16} className="text-dv-gold" />
            <h2 className="text-sm font-bold text-txt-primary">Лаборатория</h2>
          </div>
          {labs.length > 0 ? (
            <Select label="Лаборатория" value={form.labId} onChange={e => { update('labId', e.target.value); update('studyType', ''); update('studyCategory', ''); }}
              options={[{ value: '', label: 'Не выбрана' }, ...labs]} />
          ) : (
            <p className="text-xs text-txt-muted italic">Нет доступных лабораторий. Добавьте лабораторию через SuperAdmin или регистрацию.</p>
          )}
        </Card>
      )}

      <Card padding="md">
        <div className="flex items-center gap-2 mb-4">
          <Microscope size={16} className="text-dv-gold" />
          <h2 className="text-sm font-bold text-txt-primary">Исследование</h2>
        </div>
        {orgHasServices ? (
          <>
            <Select label="Услуга *" value={form.studyType} placeholder="Выберите услугу"
              onChange={e => { const name = e.target.value; const s = orgStudies.find((x: any) => x.name === name); update('studyType', name); update('studyCategory', s?.category || name); }}
              options={orgStudies.map((s: any) => ({ value: s.name, label: `${s.name}${Number(s.price) > 0 ? ` — ${Number(s.price).toLocaleString()} ₸` : ''}` }))} />
            {form.studyType && (() => {
              const chosen = orgStudies.find((x: any) => x.name === form.studyType);
              if (!chosen || !Number(chosen.price)) return null;
              return <p className="mt-2 text-sm text-txt-muted">Цена по прайсу центра: <span className="font-semibold text-dv-gold">{Number(chosen.price).toLocaleString()} ₸</span></p>;
            })()}
          </>
        ) : (
          <>
            <Select label="Тип исследования *" value={form.studyType} onChange={e => { update('studyType', e.target.value); update('studyCategory', e.target.value); }}
              options={currentStudies.map(s => ({ value: s.value, label: s.label }))} />
            {(form.centerId || form.labId) && (
              <p className="mt-2 text-xs text-txt-muted italic">У выбранного учреждения пока нет прайс-листа. Выберите тип исследования вручную — центр установит цену при принятии.</p>
            )}
          </>
        )}
      </Card>

      {category === '3D' && (
        <Card padding="md">
          <div className="flex items-center gap-2 mb-4">
            <Microscope size={16} className="text-dv-gold" />
            <h2 className="text-sm font-bold text-txt-primary">Зубы / Область</h2>
          </div>
          <ToothSelector selected={teeth} onChange={setTeeth} />
        </Card>
      )}

      <Card padding="md">
        <h2 className="text-sm font-bold text-txt-primary mb-4">Клиническая информация</h2>
        <div className="space-y-3">
          <Textarea label="Жалобы" value={form.complaints} onChange={e => update('complaints', e.target.value)} rows={2} placeholder="Что беспокоит пациента" />
          <Textarea label="Предварительный диагноз" value={form.preliminaryDx} onChange={e => update('preliminaryDx', e.target.value)} rows={2} placeholder="K00.0, K02.1..." />
          <Textarea label="Цель исследования" value={form.studyGoal} onChange={e => update('studyGoal', e.target.value)} rows={2} placeholder="Подтверждение диагноза, планирование имплантации..." />
          <Textarea label="Комментарий врачу" value={form.commentForDoctor} onChange={e => update('commentForDoctor', e.target.value)} rows={2} placeholder="Дополнительная информация для врача центра" />
          <Textarea label="Комментарий лаборатории" value={form.commentForLab} onChange={e => update('commentForLab', e.target.value)} rows={2} placeholder="Специфические требования" />
        </div>
      </Card>

      <Card padding="md">
        <h2 className="text-sm font-bold text-txt-primary mb-3">Приоритет</h2>
        <div className="flex flex-wrap gap-2">
          {PRIORITIES.map(p => (
            <button key={p.value} type="button" onClick={() => update('priority', p.value)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all border min-h-11 ${form.priority === p.value ? 'border-dv-gold/40 bg-dv-gold/10' : 'border-bdr-subtle bg-surface-1'}`}>
              {p.label}
            </button>
          ))}
        </div>
      </Card>

      <Card padding="md">
        <div className="flex items-center gap-2 mb-4">
          <Upload size={16} className="text-dv-gold" />
          <h2 className="text-sm font-bold text-txt-primary">Файлы</h2>
        </div>
        <FileUploader onUpload={handleFileUpload} files={files.map(f => ({ ...f, fileType: f.fileType }))} onDelete={handleDeleteFile} />
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-surface-1 rounded-xl border border-bdr-subtle">
        <div className="text-xs text-txt-muted">
          {selectedClinicId ? 'Направление от клиники — без ограничений' : 'Личный режим — до 5 направлений в день'}
        </div>
        <div className="flex gap-2">
          {!referralId && <Button type="button" variant="ghost" className="min-h-11" onClick={() => navigate(withEcosystemContext('/diagnostics', ecosystemContext))}>Отмена</Button>}
          {referralId && files.some(file => Boolean(file.file)) && (
            <Button type="button" variant="secondary" className="min-h-11" loading={uploadingPendingFiles} onClick={() => void uploadPendingFiles(referralId, files.filter(file => Boolean(file.file)))}>
              Повторить загрузку файлов
            </Button>
          )}
          <Button type={referralId ? 'button' : 'submit'} variant="primary" className="min-h-11" loading={createMutation.isPending || uploadingPendingFiles} disabled={uploadingPendingFiles}
            onClick={referralId ? () => navigate(withEcosystemContext(`/diagnostics/referrals/${referralId}`, ecosystemContext)) : undefined} icon={<Send size={16} />}>
            {referralId ? 'Открыть направление' : 'Отправить направление'}
          </Button>
        </div>
      </div>
    </motion.form>
  );
}
