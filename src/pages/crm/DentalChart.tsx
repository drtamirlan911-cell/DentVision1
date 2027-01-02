import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Smile, Search, ArrowRight, Save } from 'lucide-react';
import { useAuth } from '@/store/auth.store';
import { useDataQuery } from '@/queries/useDataQuery';
import { AutoTreatmentPlan } from '@/components/Odontogram3D';
import { ClinicalOdontogram } from '@/components/ClinicalOdontogram';
import { syncOdontogramToTreatmentPlan } from '@/lib/odontogram-plan-sync';
import { statusLabel } from '@/lib/odontogram';
import { VisitDictation } from '@/components/odontogram/VisitDictation';
import { Card, CardContent } from '@/components/ui/ds/Card';
import { Button } from '@/components/ui/ds/Button';
import { Input } from '@/components/ui/ds/Input';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import { Badge } from '@/components/ui/ds/Badge';
import { PageHeader } from '@/components/ui/ds/StatCard';
import { useToast } from '@/components/ui/ds/Toast';
import { usePatientStore } from '@/store/patient.store';
import * as api from '@/utils/api';

/**
 * Mandatory CRM section: Dental Chart (Spec §05.4.6).
 * Persists FDI odontogram on Patient.teeth.
 */
export default function DentalChart() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requestedPatientId = params.get('patient');
  const { user, activeClinic, activeMembership, activeWorkspace } = useAuth();
  const { showToast } = useToast();
  const clinicId = activeClinic?.id || activeMembership?.clinicId || user?.clinicId || (activeWorkspace?.scopeType === 'clinic' ? activeWorkspace.scopeId : undefined);
  const workspaceDisplayName = activeWorkspace && 'name' in activeWorkspace && typeof activeWorkspace.name === 'string' && activeWorkspace.name
    ? activeWorkspace.name
    : activeClinic?.name;
  const { patients, upsertPatient } = useDataQuery(clinicId);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(requestedPatientId);
  const [selectedTooth, setSelectedTooth] = useState<number | undefined>();
  const [focusNoteRequest, setFocusNoteRequest] = useState(0);
  const [teeth, setTeeth] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const hasUnsavedChanges = dirty || editorDirty;
  const [loadedPatientId, setLoadedPatientId] = useState<string | null>(null);
  const [loadingChart, setLoadingChart] = useState(false);
  const [chartLoadError, setChartLoadError] = useState(false);
  const [reloadChart, setReloadChart] = useState(0);
  const [dentition, setDentition] = useState<'permanent' | 'primary'>('permanent');
  const [pendingPatientId, setPendingPatientId] = useState<string | null>(null);

  const chartContextKey = [
    user?.id || '',
    clinicId || '',
    activeWorkspace?.scopeType || '',
    activeWorkspace?.scopeId || '',
    String((activeWorkspace as any)?.organizationId || ''),
    String((activeWorkspace as any)?.branchId || ''),
    String((activeWorkspace as any)?.roleKey || ''),
  ].join(':');
  const chartGenerationRef = useRef(0);
  const editRevisionRef = useRef(0);
  const markChartDirty = () => {
    editRevisionRef.current += 1;
    setDirty(true);
  };

  const updatePatientQuery = (patientId: string) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('patient', patientId);
      return next;
    }, { replace: true });
  };

  const allPatients = useMemo(() => Array.isArray(patients) ? patients : [], [patients]);
  const list = useMemo(() => allPatients.filter((p: any) =>
    !search ||
    p.name?.toLowerCase().includes(search.toLowerCase()) ||
    p.fullName?.toLowerCase().includes(search.toLowerCase()) ||
    p.phone?.includes(search)
  ), [allPatients, search]);

  // Keep the active patient mounted when the search filter changes.
  const selected = allPatients.find((p: any) => p.id === selectedId) || null;
  const activeChartIdentityRef = useRef({ patientId: selectedId, contextKey: chartContextKey });
  // Update synchronously during render: an old request may settle after React
  // commits a patient/workspace switch but before passive effects run.
  activeChartIdentityRef.current = { patientId: selectedId, contextKey: chartContextKey };

  useEffect(() => {
    if (!selectedId && list.length === 1) {
      setSelectedId(list[0].id);
      updatePatientQuery(list[0].id);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, selectedId]);

  // Keep the selected patient aligned with direct links and in-app navigation.
  useEffect(() => {
    if (!requestedPatientId || requestedPatientId === selectedId) return;
    if (hasUnsavedChanges) {
      setPendingPatientId(requestedPatientId);
      return;
    }
    setSelectedId(requestedPatientId);
  }, [requestedPatientId, selectedId, hasUnsavedChanges]);

  useEffect(() => {
    let cancelled = false;
    chartGenerationRef.current += 1;
    editRevisionRef.current += 1;
    if (!selected) {
      setTeeth({});
      setDirty(false);
      setEditorDirty(false);
      setLoadedPatientId(null);
      setLoadingChart(false);
      setChartLoadError(false);
      setSelectedTooth(undefined);
      return () => { cancelled = true; };
    }

    // The patient list omits clinical data. Do not render or save an empty
    // fallback while the authoritative full patient record is loading.
    setTeeth({});
    setDirty(false);
    setEditorDirty(false);
    setLoadedPatientId(null);
    setLoadingChart(true);
    setChartLoadError(false);
    setSelectedTooth(undefined);
    setPendingPatientId(null);
    setDentition('permanent');
    void usePatientStore.getState().openPatient(selected.id, { clinicalChart: true });

    api.getPatient(selected.id)
      .then((detail) => {
        if (cancelled) return;
        setTeeth((detail as any).teeth || (detail as any).dentalChart || {});
        setLoadedPatientId(selected.id);
      })
      .catch(() => {
        if (cancelled) return;
        setTeeth({});
        setLoadedPatientId(null);
        setChartLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingChart(false);
      });

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, chartContextKey, reloadChart]);

  const saveChart = async () => {
    if (!selected) return;
    if (editorDirty) {
      showToast('Сначала нажмите «Сохранить» или «Отмена» в редакторе выбранного зуба.', 'warning');
      return;
    }
    if (loadedPatientId !== selected.id || loadingChart) {
      showToast('Полная клиническая карта ещё не загружена. Сохранение заблокировано.', 'error');
      return;
    }
    const saveGeneration = chartGenerationRef.current;
    const saveRevision = editRevisionRef.current;
    const saveIdentity = { patientId: selected.id, contextKey: chartContextKey };
    const isSaveContextCurrent = () => (
      chartGenerationRef.current === saveGeneration
      && activeChartIdentityRef.current.patientId === saveIdentity.patientId
      && activeChartIdentityRef.current.contextKey === saveIdentity.contextKey
    );
    const teethSnapshot = JSON.parse(JSON.stringify(teeth)) as Record<string, any>;
    setSaving(true);
    try {
      const clinicId = activeClinic?.id || activeMembership?.clinicId || user?.clinicId || (activeWorkspace?.scopeType === 'clinic' ? activeWorkspace.scopeId : undefined) || (selected as any).clinicId;
      await upsertPatient({
        id: selected.id,
        clinicId,
        name: selected.name || (selected as any).fullName,
        phone: selected.phone,
        teeth: teethSnapshot,
      } as any);
      if (isSaveContextCurrent() && editRevisionRef.current === saveRevision) setDirty(false);
      if (!isSaveContextCurrent()) return;
      if (clinicId) {
        try {
          const synced = await syncOdontogramToTreatmentPlan({
            clinicId,
            patientId: selected.id,
            patientName: selected.name || (selected as any).fullName,
            teeth: teethSnapshot,
          });
          if (isSaveContextCurrent()) showToast(synced ? `Карта сохранена · план: ${synced.count} поз.` : 'Зубная карта сохранена', 'success');
        } catch {
          if (isSaveContextCurrent()) showToast('Карта сохранена, но план лечения не синхронизирован.', 'warning');
        }
      } else if (isSaveContextCurrent()) {
        showToast('Зубная карта сохранена', 'success');
      }
    } catch {
      if (isSaveContextCurrent()) showToast('Не удалось сохранить карту', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="dv-page mx-auto w-full max-w-[1680px] min-w-0 overflow-x-hidden space-y-4 sm:space-y-5 px-3 py-3 sm:px-5 sm:py-5 xl:px-6"
    >
      <PageHeader
        title="Зубная карта"
        subtitle="FDI · постоянные и молочные зубы · поверхности · клинические отметки"
        icon={<Smile size={20} />}
        actions={
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {workspaceDisplayName && <Badge variant="outline" className="max-w-[200px] truncate">{workspaceDisplayName}</Badge>}
            <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-10" onClick={() => navigate('/crm/treatment-plans')} disabled={hasUnsavedChanges}>
              Планы лечения
              <ArrowRight size={14} className="ml-1.5" />
            </Button>
            {selected && (
              <Button size="sm" className="min-h-11 sm:min-h-10" onClick={saveChart} disabled={!dirty || editorDirty || saving || loadingChart || loadedPatientId !== selected?.id}>
                <Save size={14} className="mr-1.5" />
                {saving ? 'Сохранение…' : 'Сохранить'}
              </Button>
            )}
          </div>
        }
      />

      {pendingPatientId && (
        <Card className="border-amber-500/30">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-3">
            <p className="m-0 text-xs text-txt-primary">
              {hasUnsavedChanges
                ? 'Есть несохранённые изменения. Сначала сохраните или отмените правки зуба либо отбросьте их при переходе.'
                : 'Изменения сохранены. Перейти к выбранному пациенту?'}
            </p>
            <div className="flex shrink-0 gap-2">
              <Button size="sm" variant="secondary" onClick={() => {
                if (selectedId) updatePatientQuery(selectedId);
                setPendingPatientId(null);
              }}>Остаться</Button>
              <Button size="sm" onClick={() => {
                setSelectedId(pendingPatientId);
                updatePatientQuery(pendingPatientId);
                setPendingPatientId(null);
              }}>
                {hasUnsavedChanges ? 'Отбросить и перейти' : 'Перейти'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
        <Card className="h-fit">
          <CardContent className="p-3 space-y-3">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-txt-muted" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Пациент…"
                className="pl-9 min-h-11 sm:min-h-10"
              />
            </div>
            <div className="max-h-[60vh] overflow-y-auto space-y-1">
              {list.length === 0 ? (
                <p className="text-xs text-txt-muted p-2">Пациенты не найдены</p>
              ) : (
                list.map((p: any) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      if (p.id === selectedId) return;
                      if (hasUnsavedChanges) {
                        setPendingPatientId(p.id);
                        return;
                      }
                      setSelectedId(p.id);
                      updatePatientQuery(p.id);
                    }}
                    className={`w-full text-left px-3 py-2 min-h-11 sm:min-h-10 rounded-lg text-sm transition-colors ${
                      selectedId === p.id
                        ? 'bg-dv-gold/15 text-dv-gold border border-dv-gold/20'
                        : 'text-txt-secondary hover:bg-white/5'
                    }`}
                  >
                    <div className="font-medium truncate">{p.name || p.fullName}</div>
                    {p.phone && <div className="text-[11px] text-txt-muted">{p.phone}</div>}
                  </button>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3 sm:p-4">
            {!selected ? (
              <EmptyState
                icon={<Smile size={28} />}
                title="Выберите пациента"
                description="Зубная карта открывается в контексте пациента. Можно также попросить AI: «Открой зубную карту»."
              />
            ) : loadingChart ? (
              <div className="py-10 text-center text-sm text-txt-muted" role="status">Загружаем полную клиническую карту пациента…</div>
            ) : chartLoadError || loadedPatientId !== selected.id ? (
              <div className="flex flex-col items-center gap-3 py-10 text-center" role="alert">
                <p className="m-0 max-w-md text-sm text-txt-secondary">
                  Не удалось подтвердить загрузку полной клинической карты. Редактирование и сохранение заблокированы, чтобы не перезаписать существующие данные пустой картой.
                </p>
                <Button size="sm" variant="secondary" onClick={() => setReloadChart((value) => value + 1)}>Повторить загрузку</Button>
              </div>
            ) : (
              <div className="space-y-3 sm:space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-semibold text-txt-primary truncate">{selected.name || (selected as any).fullName}</h2>
                    <p className="text-xs text-txt-muted">
                      {selectedTooth ? `Зуб ${selectedTooth} · выберите статус` : 'Клик по зубу для выбора'}
                      {editorDirty ? ' · черновик зуба не сохранён' : dirty ? ' · есть несохранённые изменения' : ''}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-h-11 sm:min-h-10"
                    onClick={() => navigate(`/crm/patients?patient=${selected.id}&tab=odontogram`)}
                    disabled={hasUnsavedChanges}
                  >
                    Полная карта
                  </Button>
                </div>
                <ClinicalOdontogram
                  patientTeeth={teeth}
                  focusNoteRequest={focusNoteRequest}
                  onDraftChange={setEditorDirty}
                  selectedTooth={selectedTooth}
                  dentition={dentition}
                  onDentitionChange={(next) => {
                    if (editorDirty) {
                      showToast('Сначала сохраните или отмените изменения выбранного зуба.', 'warning');
                      return;
                    }
                    setDentition(next);
                    setSelectedTooth(undefined);
                  }}
                  onToothClick={(n) => {
                    if (editorDirty) {
                      showToast('Сначала сохраните или отмените изменения выбранного зуба.', 'warning');
                      return;
                    }
                    setSelectedTooth(n);
                  }}
                  onApplyStatus={(n, status) => {
                    if (editorDirty) {
                      showToast('Сначала сохраните или отмените изменения выбранного зуба.', 'warning');
                      return;
                    }
                    setTeeth((prev) => ({
                      ...prev,
                      [n]: {
                        ...(typeof prev[n] === 'object' ? prev[n] : {}),
                        status,
                        ...(status === 'missing' || status === 'extracted' || status === 'implant' ? { surfaces: {} } : {}),
                      },
                    }));
                    setSelectedTooth(n);
                    markChartDirty();
                  }}
                  onToothDataChange={(n, data) => {
                    setTeeth((prev) => ({
                      ...prev,
                      [n]: {
                        ...(typeof prev[n] === 'object' ? prev[n] : {}),
                        ...data,
                      },
                    }));
                    markChartDirty();
                  }}
                  onAction={(action, tooth) => {
                    if (!tooth) {
                      showToast('Сначала выберите зуб', 'error');
                      return;
                    }
                    if (action === 'note') {
                      setSelectedTooth(tooth);
                      setFocusNoteRequest((request) => request + 1);
                      return;
                    }
                    if (action === 'photo') {
                      if (hasUnsavedChanges) {
                        showToast('Сначала сохраните изменения одонтограммы, затем откройте фотопротокол.', 'warning');
                        return;
                      }
                      navigate(`/crm/patients?patient=${encodeURIComponent(selected.id)}&tab=photos&tooth=${tooth}`);
                      return;
                    }
                    if (editorDirty) {
                      showToast('Сначала сохраните или отмените изменения выбранного зуба.', 'warning');
                      return;
                    }
                    setTeeth((prev) => {
                      const next = { ...prev };
                      delete next[tooth];
                      delete next[String(tooth)];
                      return next;
                    });
                    markChartDirty();
                  }}
                />
                <AutoTreatmentPlan
                  teeth={teeth}
                  patientId={selected.id}
                  patientName={selected.name || (selected as any).fullName}
                  clinicId={clinicId || (selected as any).clinicId}
                  onAddToPlan={async () => {
                    if (loadedPatientId !== selected.id) {
                      showToast('Полная клиническая карта не загружена', 'error');
                      return;
                    }
                    if (hasUnsavedChanges) {
                      showToast('Сначала сохраните изменения одонтограммы', 'warning');
                      return;
                    }
                    const clinicId = activeClinic?.id || activeMembership?.clinicId || user?.clinicId || (activeWorkspace?.scopeType === 'clinic' ? activeWorkspace.scopeId : undefined) || (selected as any).clinicId;
                    if (!clinicId) {
                      showToast('Выберите клинику', 'error');
                      return;
                    }
                    try {
                      const synced = await syncOdontogramToTreatmentPlan({
                        clinicId,
                        patientId: selected.id,
                        patientName: selected.name || (selected as any).fullName,
                        teeth,
                      });
                      showToast(
                        synced
                          ? `${synced.created ? 'Создан' : 'Обновлён'} план · ${synced.count} поз.`
                          : 'Нет позиций для плана',
                        'success',
                      );
                      navigate(`/crm/treatment-plans?patient=${selected.id}`);
                    } catch {
                      showToast('Не удалось сохранить план лечения', 'error');
                    }
                  }}
                />
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </motion.div>
  );
}
