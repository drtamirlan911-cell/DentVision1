import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ListSkeleton } from '@/components/ui/ds';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, useReducedMotion, type Variants } from 'framer-motion';
import {
  AlertCircle, ClipboardList, Plus, Search, ArrowRight, User, Trash2, Pencil, Printer, RefreshCw, Sparkles,
} from 'lucide-react';
import { useAuth } from '@/store/auth.store';
import { useDataQuery } from '@/queries/useDataQuery';
import * as api from '@/utils/api';
import { Card, CardContent } from '@/components/ui/ds/Card';
import { Button } from '@/components/ui/ds/Button';
import { Input } from '@/components/ui/ds/Input';
import { Badge } from '@/components/ui/ds/Badge';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import { PageHeader } from '@/components/ui/ds/StatCard';
import { useToast } from '@/components/ui/ds/Toast';
import { ConfirmModal } from '@/components/ui/ds/Modal';
import { TreatmentPlanEditor } from '@/components/crm/TreatmentPlanEditor';
import { PresentationPreview } from '@/components/crm/PresentationPreview';
import { normalizeStages, planTotal } from '@/lib/treatment-plan';
import { printTreatmentPlan } from '@/lib/treatment-plan-print';

const planListVariants: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.045 } },
};
const planCardVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } },
};

const STATUS_LABELS: Record<string, string> = {
  draft: 'Черновик',
  proposed: 'Предложен',
  accepted: 'Принят',
  in_progress: 'В работе',
  completed: 'Завершён',
  cancelled: 'Отменён',
  active: 'Активен',
};

/**
 * Mandatory CRM section: Treatment Plans (DNA / Spec §05).
 * Full editor with services, teeth, stages, auto-sum and print/PDF.
 */
export default function TreatmentPlans() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user, clinic: authClinic } = useAuth();
  const { showToast } = useToast();
  const prefersReducedMotion = useReducedMotion();
  const clinicId = authClinic?.id || user?.clinicId || ''
  const { patients, visits } = useDataQuery(clinicId);
  const [search, setSearch] = useState('');
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadRequestGeneration = useRef(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<any | null>(null);
  const [presentationPlanId, setPresentationPlanId] = useState<string | null>(null);
  const [initialPatientId, setInitialPatientId] = useState('');
  const [deletePlanId, setDeletePlanId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const generation = ++loadRequestGeneration.current;
    if (!clinicId) {
      setPlans([]);
      setLoadError('Выберите рабочее место клиники, чтобы открыть планы лечения.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);
    try {
      const rows = await api.getTreatmentPlans(clinicId);
      if (generation !== loadRequestGeneration.current) return;
      setPlans(Array.isArray(rows) ? rows : []);
    } catch {
      if (generation !== loadRequestGeneration.current) return;
      setPlans([]);
      setLoadError('Не удалось загрузить планы лечения. Проверьте соединение и повторите попытку.');
    } finally {
      if (generation === loadRequestGeneration.current) setLoading(false);
    }
  }, [clinicId]);

  useEffect(() => {
    void load();
    return () => { loadRequestGeneration.current += 1; };
  }, [load]);

  useEffect(() => {
    const patientId = params.get('patient');
    const editId = params.get('edit');
    if (editId && plans.length) {
      const plan = plans.find((p) => p.id === editId);
      if (plan) {
        setEditingPlan(plan);
        setEditorOpen(true);
        setParams({}, { replace: true });
      }
    } else if (patientId && !editorOpen) {
      setEditingPlan(null);
      // Captured into state, not read live from `params` — setParams below
      // clears the query string in the same batch, and a value derived
      // straight from `params.get('patient')` would already be gone by the
      // time the editor re-renders with it.
      setInitialPatientId(patientId);
      setEditorOpen(true);
      setParams({}, { replace: true });
    }
  }, [params, plans, setParams, editorOpen]);

  const legacyPlans = useMemo(() => {
    const list = Array.isArray(visits) ? visits : [];
    const pats = Array.isArray(patients) ? patients : [];
    return list
      .filter((v: any) => v.treatmentPlan || v.treatment_plan)
      .map((v: any) => {
        const patient = pats.find((p: any) => p.id === v.patientId || p.id === v.patient_id);
        return {
          id: `visit-${v.id}`,
          legacy: true,
          patientId: v.patientId || v.patient_id,
          patientName: patient?.name || 'Пациент',
          title: 'План из визита',
          notes: v.treatmentPlan || v.treatment_plan,
          status: v.status || 'active',
          totalBudget: null,
          stages: [],
          updatedAt: v.visitDate || v.visit_date || v.createdAt || '',
        };
      });
  }, [visits, patients]);

  const combined = useMemo(() => {
    const all = [...plans, ...legacyPlans];
    return all.filter((p) =>
      !search ||
      String(p.patientName || '').toLowerCase().includes(search.toLowerCase()) ||
      String(p.title || '').toLowerCase().includes(search.toLowerCase()) ||
      String(p.diagnosis || p.notes || '').toLowerCase().includes(search.toLowerCase())
    );
  }, [plans, legacyPlans, search]);

  const patientOptions = Array.isArray(patients) ? patients : [];

  const openNew = () => {
    setEditingPlan(null);
    setInitialPatientId('');
    setEditorOpen(true);
  };

  const openEdit = (plan: any) => {
    setEditingPlan(plan);
    setEditorOpen(true);
  };

  const handlePrintPlan = async (plan: any) => {
    const patient = patientOptions.find((p: any) => p.id === plan.patientId);
    let clinicData = authClinic;
    try {
      if (clinicId) {
        const payload = await api.getClinicSettings(clinicId);
        clinicData = payload.clinic || clinicData;
      }
    } catch { /* fallback */ }

    const stages = normalizeStages(plan.stages || []);
    printTreatmentPlan({
      clinicName: clinicData?.name || 'Клиника',
      clinicAddress: clinicData?.address,
      clinicPhone: clinicData?.phone,
      clinicCity: clinicData?.city,
      patientName: patient?.name || plan.patientName || 'Пациент',
      patientPhone: patient?.phone,
      doctorName: user?.name,
      title: plan.title,
      diagnosis: plan.diagnosis || plan.notes,
      status: plan.status,
      stages,
      createdAt: plan.createdAt,
    });
  };

  const planTotalDisplay = (plan: any) => {
    const stages = normalizeStages(plan.stages || []);
    if (stages.some((s) => s.items?.length)) return planTotal(stages);
    return Number(plan.totalBudget) || 0;
  };

  return (
    <motion.div
      data-testid="treatment-plans-page"
      data-loading={loading ? 'true' : 'false'}
      data-state={loading ? 'loading' : loadError ? 'error' : combined.length === 0 ? 'empty' : 'ready'}
      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
      animate={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
      className="dv-page mx-auto w-full max-w-[1680px] min-w-0 overflow-x-hidden space-y-5 px-3 py-3 sm:px-5 sm:py-5 xl:px-6"
    >
      <PageHeader
        title="Планы лечения"
        subtitle="Услуги, зубы, этапы и автоматический расчёт стоимости"
        icon={<ClipboardList size={20} />}
        actions={
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge variant="outline" className="max-w-[200px] truncate">{authClinic?.name || 'Клиника'}</Badge>
            <Button size="sm" variant="secondary" className="min-h-11" onClick={() => navigate('/crm/dental-chart')}>
              <span className="hidden sm:inline">Зубная карта</span>
              <span className="sm:hidden">Карта</span>
              <ArrowRight size={14} className="ml-1.5" />
            </Button>
            <Button size="sm" className="min-h-11" onClick={openNew} icon={<Plus size={14} />}>
              <span className="hidden sm:inline">Новый план</span>
              <span className="sm:hidden">Новый</span>
            </Button>
          </div>
        }
      />

      <motion.div className="relative w-full max-w-xl rounded-2xl border border-bdr-subtle bg-surface-1 p-2 shadow-sm">
        <Search size={14} className="absolute left-5 top-1/2 -translate-y-1/2 text-txt-muted" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск по пациенту или плану…"
          aria-label="Поиск планов лечения"
          className="min-h-11 border-transparent bg-surface-2/60 pl-11 focus-visible:border-dv-gold/40"
        />
      </motion.div>

      {loading ? (
        <ListSkeleton count={4} />
      ) : loadError ? (
        <div role="alert" aria-live="polite" className="flex flex-col gap-4 rounded-2xl border border-error/25 bg-error/5 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <AlertCircle size={20} className="mt-0.5 shrink-0 text-error" />
            <div>
              <p className="font-medium text-txt-primary">Не удалось загрузить планы лечения</p>
              <p className="mt-1 text-sm text-txt-secondary">{loadError}</p>
            </div>
          </div>
          <Button size="sm" variant="secondary" className="min-h-11 shrink-0" onClick={() => void load()} icon={<RefreshCw size={14} />}>
            Повторить загрузку
          </Button>
        </div>
      ) : combined.length === 0 ? (
        <EmptyState
          icon={<ClipboardList size={28} />}
          title="Планов пока нет"
          description="Создайте план с услугами и этапами — сумма посчитается автоматически."
          action={
            <Button size="sm" className="min-h-11" onClick={openNew} icon={<Plus size={14} />}>
              Создать план
            </Button>
          }
        />
      ) : (
        <motion.div
          className="space-y-3"
          variants={prefersReducedMotion ? undefined : planListVariants}
          initial={prefersReducedMotion ? false : 'hidden'}
          animate={prefersReducedMotion ? undefined : 'show'}
        >
          {combined.map((p) => {
            const total = planTotalDisplay(p);
            const stages = normalizeStages(p.stages || []);
            return (
              <motion.div key={p.id} variants={prefersReducedMotion ? undefined : planCardVariants}>
              <Card data-testid="treatment-plan-card" className="border-bdr-subtle bg-surface-1 shadow-sm transition-colors hover:border-dv-gold/25">
                <CardContent className="flex flex-col justify-between gap-4 p-4 md:flex-row md:items-start sm:p-5">
                  <motion.div className="space-y-1 min-w-0 flex-1">
                    <motion.div className="flex items-center gap-2 flex-wrap">
                      <span className="min-w-0 break-words text-sm font-semibold leading-snug text-txt-primary">{p.title || 'План лечения'}</span>
                      <Badge variant="gold" size="xs">{STATUS_LABELS[p.status] || p.status}</Badge>
                      {p.legacy && <Badge size="xs">из визита</Badge>}
                    </motion.div>
                    <div className="text-xs text-txt-muted flex items-center gap-1">
                      <User size={12} />
                      {p.patientName || 'Пациент'}
                      {total > 0 && <span className="font-semibold tabular-nums text-txt-primary"> · {total.toLocaleString('ru-RU')} ₸</span>}
                    </div>
                    {(p.diagnosis || p.notes) && (
                      <p className="text-sm text-txt-secondary line-clamp-2">{p.diagnosis || p.notes}</p>
                    )}
                    {stages.length > 0 && (
                      <div className="space-y-1.5 pt-1 overflow-x-auto">
                        <p className="text-[11px] text-txt-muted">Этапы</p>
                        {stages.map((s, i) => (
                          <div key={s.id || i} className="flex items-center gap-2 flex-wrap">
                            <Badge
                              size="xs"
                              variant={s.status === 'done' || s.status === 'completed' ? 'success' : s.status === 'in_progress' ? 'gold' : 'default'}
                            >
                              {s.status === 'done' || s.status === 'completed' ? 'Готово' : s.status === 'in_progress' ? 'В работе' : 'Ожидает'}
                            </Badge>
                            <span className="text-xs text-txt-secondary">{s.title}</span>
                            {s.items?.length > 0 && (
                              <span className="text-[11px] text-txt-muted">
                                {s.items.length} усл.
                              </span>
                            )}
                            <span className="text-[11px] text-txt-muted">
                              {s.cost != null ? `${Number(s.cost).toLocaleString('ru-RU')} ₸` : ''}
                            </span>
                            {!p.legacy && (
                              <div className="flex gap-1 ml-auto flex-wrap">
                                {s.status !== 'in_progress' && s.status !== 'done' && s.status !== 'completed' && (
                                  <Button
                                    size="xs"
                                    variant="ghost"
                                    className="min-h-11"
                                    onClick={async () => {
                                      try {
                                        await api.updateTreatmentPlanStage(p.id, s.id || String(i), { status: 'in_progress' });
                                        showToast('Этап в работе', 'success');
                                        load();
                                      } catch { showToast('Не удалось обновить этап', 'error'); }
                                    }}
                                  >
                                    Старт
                                  </Button>
                                )}
                                {s.status !== 'done' && s.status !== 'completed' && (
                                  <Button
                                    size="xs"
                                    variant="secondary"
                                    className="min-h-11"
                                    onClick={async () => {
                                      try {
                                        await api.updateTreatmentPlanStage(p.id, s.id || String(i), { status: 'done' });
                                        showToast('Этап завершён', 'success');
                                        load();
                                      } catch { showToast('Не удалось завершить этап', 'error'); }
                                    }}
                                  >
                                    Готово
                                  </Button>
                                )}
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  className="min-h-11"
                                  onClick={() => navigate(`/crm/schedule?patient=${p.patientId}`)}
                                >
                                  Записать
                                </Button>
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  className="min-h-11"
                                  onClick={() => navigate(`/crm/cashier?patient=${p.patientId}&plan=${p.id}&stage=${s.id || i}`)}
                                >
                                  Счёт
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </motion.div>
                  {p.patientId && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2 shrink-0">
                      {!p.legacy && (
                        <>
                          <Button size="sm" className="min-h-11" onClick={() => openEdit(p)} icon={<Pencil size={14} />}>
                            Редактировать
                          </Button>
                          <Button size="sm" variant="secondary" className="min-h-11" onClick={() => handlePrintPlan(p)} icon={<Printer size={14} />}>
                            Печать / PDF
                          </Button>
                          <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setPresentationPlanId(p.id)} icon={<Sparkles size={14} />}>
                            Презентация
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        className="min-h-11"
                        onClick={() => navigate(`/crm/patients?patient=${p.patientId}&tab=odontogram`)}
                      >
                        Карта пациента
                        <ArrowRight size={14} className="ml-1.5" />
                      </Button>
                      {!p.legacy && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="min-h-11 text-error/80 hover:text-error"
                          icon={<Trash2 size={14} />}
                          onClick={() => setDeletePlanId(p.id)}
                        >
                          Удалить
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
              </motion.div>
            );
          })}
        </motion.div>
      )}

      <TreatmentPlanEditor
        open={editorOpen}
        onClose={() => { setEditorOpen(false); setEditingPlan(null); }}
        clinicId={clinicId}
        clinic={authClinic}
        doctorId={user?.id}
        doctorName={user?.name}
        patients={patientOptions}
        initialPatientId={editingPlan?.patientId || initialPatientId}
        plan={editingPlan}
        onSaved={load}
      />

      {presentationPlanId && (
        <PresentationPreview
          open={!!presentationPlanId}
          onClose={() => setPresentationPlanId(null)}
          planId={presentationPlanId}
        />
      )}

      <ConfirmModal
        open={!!deletePlanId}
        onClose={() => setDeletePlanId(null)}
        onConfirm={async () => {
          if (!deletePlanId) return;
          try {
            await api.deleteTreatmentPlan(deletePlanId);
            showToast('План удалён', 'success');
            load();
          } catch {
            showToast('Не удалось удалить план', 'error');
          }
        }}
        title="Удалить план лечения?"
        message="Это действие необратимо."
        confirmLabel="Удалить"
      />
    </motion.div>
  );
}
