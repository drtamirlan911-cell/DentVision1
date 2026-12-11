import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Activity, ChevronDown, FileText, Image as ImageIcon, RotateCcw, Stethoscope } from 'lucide-react'
import { Card } from './ui/ds/Card'
import { Button } from './ui/ds/Button'
import { Badge } from './ui/ds/Badge'
import { AnatomicalToothSvg } from './odontogram/AnatomicalToothSvg'
import { SurfaceEditor } from './Odontogram3D'
import { archTeeth, getSurfaceDisplayKey, getSurfaceTranslationKey, normalizeTooth, STATUS_META, statusLabel, type Dentition, type PatientTeeth, type SurfaceKey, type ToothData, type ToothStatusKey } from '@/lib/odontogram'
import { cn } from '@/lib/utils'

interface Props {
  patientTeeth?: PatientTeeth
  selectedTooth?: number
  onToothClick: (n: number) => void
  onApplyStatus?: (n: number, s: string) => void
  onToothDataChange?: (n: number, d: ToothData) => void
  onAction?: (a: 'note' | 'photo' | 'clear', n?: number) => void
  dentition?: Dentition
  onDentitionChange?: (d: Dentition) => void
  onDraftChange?: (dirty: boolean) => void
  focusNoteRequest?: number
  readOnly?: boolean
}

const STATUS_TOOLS: ToothStatusKey[] = ['caries', 'filled', 'crown', 'implant', 'fracture', 'inflammation', 'missing', 'root', 'veneer', 'endo_ok', 'endo_fail']

function archPoint(index: number, count: number, upper: boolean) {
  const t = count <= 1 ? 0.5 : index / (count - 1)
  const x = 4.5 + t * 91
  const edgeY = upper ? 20 : 80
  const centerY = upper ? 48 : 52
  // Stronger U-shape: the first/last molars sit visibly farther back than
  // the incisors, matching the reference arch instead of a shallow sine wave.
  const curve = 1 - Math.pow(Math.abs(t - 0.5) * 2, 1.48)
  const y = edgeY + (centerY - edgeY) * curve
  const rotation = (upper ? 1 : -1) * (t - 0.5) * 30
  return { left: x, top: y, rotation }
}

function ArchTooth({
  n, index, count, upper, patientTeeth, selectedTooth, tool, onApplyStatus, onToothClick, toothSize,
}: {
  n: number
  index: number
  count: number
  upper: boolean
  patientTeeth: PatientTeeth
  selectedTooth?: number
  tool: ToothStatusKey | null
  onApplyStatus?: (n: number, s: string) => void
  onToothClick: (n: number) => void
  toothSize: number
}) {
  const t = normalizeTooth(patientTeeth[n] ?? patientTeeth[String(n)])
  const active = selectedTooth === n
  const p = archPoint(index, count, upper)

  return (
    <div
      key={n}
      className="absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
      style={{ left: `${p.left}%`, top: `${p.top}%` }}
    >
      <div style={{ transform: `rotate(${p.rotation}deg)` }}>
        <AnatomicalToothSvg
          toothNumber={n}
          status={t.status}
          surfaces={t.surfaces}
          selected={active}
          size={toothSize}
          view="occlusal"
          showLabels={false}
          onClick={() => {
            if (tool && onApplyStatus) onApplyStatus(n, tool)
            onToothClick(n)
          }}
        />
      </div>
      <span className={cn(
        'pointer-events-none absolute whitespace-nowrap text-[8px] tabular-nums sm:text-[10px]',
        upper ? '-bottom-5 sm:-bottom-6' : '-top-5 sm:-top-6',
        active ? 'font-semibold text-dv-gold' : 'text-txt-muted',
      )}>{n}</span>
      {Object.keys(t.surfaces || {}).length > 0 && (
        <span className={cn(
          'pointer-events-none absolute whitespace-nowrap text-[7px] text-txt-muted/80',
          upper ? '-bottom-8' : '-top-8',
        )}>{Object.keys(t.surfaces || {}).map((surface) => getSurfaceDisplayKey(n, surface as SurfaceKey)).join(' · ')}</span>
      )}
    </div>
  )
}

export function ClinicalOdontogram({
  patientTeeth = {},
  selectedTooth,
  onToothClick,
  onApplyStatus,
  onToothDataChange,
  onAction,
  onDraftChange,
  focusNoteRequest = 0,
  readOnly = false,
  dentition = 'permanent',
  onDentitionChange,
}: Props) {
  const { t } = useTranslation()
  const [tool, setTool] = useState<ToothStatusKey | null>(null)
  const [open, setOpen] = useState(true)
  const [pendingStatus, setPendingStatus] = useState<{ tooth: number; status: ToothStatusKey } | null>(null)
  const [pendingClearTooth, setPendingClearTooth] = useState<number | null>(null)
  // The reference chart is a crown/occlusal odontogram: large anatomical crowns
  // arranged on two continuous arches. Roots belong to the selected-tooth detail,
  // not to the 32-tooth overview.
  const [toothSize, setToothSize] = useState(44)

  useEffect(() => {
    const measure = () => {
      const w = window.innerWidth
      setToothSize(w < 390 ? 26 : w < 640 ? 32 : w < 1200 ? 42 : 50)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  const upper = archTeeth(dentition, true)
  const lower = archTeeth(dentition, false)
  const selected = selectedTooth ? normalizeTooth(patientTeeth[selectedTooth] ?? patientTeeth[String(selectedTooth)]) : null
  const status = selected?.status
  const diagnosis = selected?.diagnosis?.trim() || ''
  const surfaces = Object.entries(selected?.surfaces || {}).filter(([, v]) => v)
  const hasSurfaceFindings = surfaces.length > 0
  const hasWholeToothFinding = Boolean(status && status !== 'healthy')
  const hasClinicalMarks = hasWholeToothFinding || hasSurfaceFindings
  const statusDescription = hasSurfaceFindings
    ? status === 'healthy'
      ? 'Осмотрен · есть отметки на поверхностях'
      : status
        ? `${STATUS_META[status]?.label || statusLabel(status)} · есть отметки на поверхностях`
        : 'Есть отметки на поверхностях'
    : status === 'healthy'
      ? 'Без отмеченных состояний'
      : status
        ? STATUS_META[status]?.label || statusLabel(status)
        : 'Не обследован'
  const selectedBadge = hasSurfaceFindings
    ? 'Есть отметки'
    : status === 'healthy'
      ? 'Норма'
      : hasWholeToothFinding
        ? 'Находка'
        : 'Не обследован'
  const findings = useMemo(
    () => Object.entries(patientTeeth).filter(([, raw]) => {
      const t = normalizeTooth(raw)
      return Boolean(t.status && t.status !== 'healthy') || Object.keys(t.surfaces || {}).length > 0
    }).length,
    [patientTeeth],
  )

  const handleApplyStatus = (tooth: number, rawStatus: string) => {
    const status = rawStatus as ToothStatusKey
    if (['missing', 'extracted', 'implant', 'root', 'endo_fail'].includes(status)) {
      setPendingStatus({ tooth, status })
      return
    }
    onApplyStatus?.(tooth, status)
  }

  const confirmPendingStatus = () => {
    if (pendingStatus) onApplyStatus?.(pendingStatus.tooth, pendingStatus.status)
    setPendingStatus(null)
  }

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-bdr-subtle px-4 py-3.5">
        <div>
          <div className="flex items-center gap-2">
            <Stethoscope size={17} className="text-dv-gold" />
            <h3 className="m-0 text-sm font-semibold text-txt-primary">Одонтограмма</h3>
            {findings > 0 && <Badge variant="warning" size="sm">{findings}</Badge>}
          </div>
          <p className="m-0 mt-0.5 text-[11px] text-txt-muted">Анатомический вид · FDI · поверхности по типу зуба · выбор зуба → клинический контекст</p>
        </div>
        <div className="flex gap-1 rounded-lg border border-bdr-subtle p-0.5">
          {(['permanent', 'primary'] as const).map((mode) => (
            <button key={mode} type="button" aria-pressed={dentition === mode} onClick={() => onDentitionChange?.(mode)} className={cn('min-h-9 rounded-md px-3 py-1.5 text-[11px]', dentition === mode ? 'bg-surface-2 text-txt-primary' : 'text-txt-muted')}>
              {mode === 'permanent' ? 'Постоянные' : 'Молочные'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1fr)_330px]">
        <section className="min-w-0 px-2 py-5 sm:px-4 sm:py-7">
          {!readOnly && pendingStatus && (
            <div className="mx-1 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3" role="alert" data-testid="clinical-odontogram-status-confirmation">
              <div className="min-w-0">
                <p className="m-0 text-xs font-semibold text-txt-primary">Подтвердить изменение зуба {pendingStatus.tooth}?</p>
                <p className="m-0 mt-1 text-[11px] text-txt-secondary">
                  «{STATUS_META[pendingStatus.status]?.label || pendingStatus.status}» изменит клиническую запись.
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="secondary" onClick={() => setPendingStatus(null)}>Отмена</Button>
                <Button size="sm" onClick={confirmPendingStatus}>Подтвердить</Button>
              </div>
            </div>
          )}
          <div
            role="region"
            aria-label="Одонтограмма — прокрутка по горизонтали"
            tabIndex={0}
            className="overflow-x-auto overscroll-x-contain rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-dv-gold"
          >
            <div data-testid="odontogram-canvas" className="relative mx-auto w-full min-w-[720px] max-w-[1180px] rounded-2xl border border-bdr-subtle bg-surface-1/50 px-1 py-5 sm:px-3 sm:py-7">
            <div className="mb-1 flex items-center justify-center text-[9px] uppercase tracking-[.18em] text-txt-muted">
              <span className="text-dv-gold/75">FDI · пациентский вид · {dentition === 'permanent' ? 32 : 20} зубов</span>
            </div>
            <div className="relative mx-auto aspect-[1.42/1] min-h-[320px] w-full max-w-[1080px] overflow-visible sm:aspect-[1.62/1] sm:min-h-[360px] lg:aspect-[1.9/1] lg:min-h-[400px]">
              <div className="pointer-events-none absolute left-1/2 top-[7%] bottom-[7%] -translate-x-1/2 border-l border-dashed border-dv-gold/40" aria-hidden />
              <div className="pointer-events-none absolute left-[6%] right-[6%] top-1/2 border-t border-bdr-subtle/35" aria-hidden />
              <div className="pointer-events-none absolute left-[25%] top-[18%] h-[10%] border-l border-dashed border-bdr-subtle/25" aria-hidden />
              <div className="pointer-events-none absolute left-[75%] top-[18%] h-[10%] border-l border-dashed border-bdr-subtle/25" aria-hidden />
              <div className="pointer-events-none absolute left-[25%] bottom-[18%] h-[10%] border-l border-dashed border-bdr-subtle/25" aria-hidden />
              <div className="pointer-events-none absolute left-[75%] bottom-[18%] h-[10%] border-l border-dashed border-bdr-subtle/25" aria-hidden />
              {upper.map((n, index) => <ArchTooth key={n} n={n} index={index} count={upper.length} upper patientTeeth={patientTeeth} selectedTooth={selectedTooth} tool={readOnly ? null : tool} onApplyStatus={readOnly ? undefined : handleApplyStatus} onToothClick={onToothClick} toothSize={toothSize} />)}
              {lower.map((n, index) => <ArchTooth key={n} n={n} index={index} count={lower.length} upper={false} patientTeeth={patientTeeth} selectedTooth={selectedTooth} tool={readOnly ? null : tool} onApplyStatus={readOnly ? undefined : handleApplyStatus} onToothClick={onToothClick} toothSize={toothSize} />)}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[9px] text-txt-muted">
              <span>{t('diagnostics.surface_legend')}</span>
            </div>
            </div>
          </div>

                    {!readOnly && <div className="mt-7 flex flex-wrap justify-center gap-1.5">
            {STATUS_TOOLS.map((s) => (
              <button key={s} type="button" aria-pressed={tool === s} onClick={() => setTool(tool === s ? null : s)} className={cn('min-h-9 rounded-lg border px-2 py-1.5 text-[10px] transition-colors', tool === s ? 'border-dv-gold/50 bg-dv-gold/10 text-txt-primary' : 'border-bdr-subtle text-txt-secondary hover:bg-surface-2')}>
                <i className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: STATUS_META[s]?.color }} />
                {STATUS_META[s]?.label || statusLabel(s)}
              </button>
            ))}
          </div>}

          {!readOnly && <div className="mt-3 flex items-center justify-center gap-2 text-center text-[10px] text-txt-muted">
            {tool ? <><span className="h-2 w-2 rounded-full" style={{ background: STATUS_META[tool]?.color }} />{STATUS_META[tool]?.label || statusLabel(tool)} → выберите зуб</> : 'Клик по зубу открывает его клинический контекст'}
          </div>}
        </section>

        <aside className={cn('border-t border-bdr-subtle bg-surface-1/40 xl:border-l xl:border-t-0', !open && 'hidden xl:block')}>
          <div className="flex items-center justify-between border-b border-bdr-subtle px-4 py-3">
            <div className="flex items-center gap-2"><Activity size={15} className="text-dv-gold" /><span className="text-xs font-semibold">Клинический контекст</span></div>
            <button type="button" onClick={() => setOpen(!open)} aria-label="Свернуть" aria-expanded={open} className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md"><ChevronDown size={15} className={cn(open && 'rotate-180')} /></button>
          </div>

          {!selectedTooth ? (
            <div className="px-5 py-12 text-center">
              <Stethoscope size={20} className="mx-auto mb-3 text-txt-muted" />
              <p className="m-0 text-xs text-txt-secondary">Выберите зуб</p>
              <p className="m-0 mt-1 text-[10px] text-txt-muted">{readOnly ? "Нажмите на зуб, чтобы посмотреть его состояние и отметки." : "Находка, поверхности, диагноз и действия появятся здесь."}</p>
            </div>
          ) : (
            <div className="space-y-4 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-lg font-bold text-dv-gold">Зуб {selectedTooth}</div>
                  <div className="text-[10px] text-txt-muted">{statusDescription}</div>
                </div>
                <Badge variant={hasClinicalMarks ? 'warning' : 'default'} size="sm">
                  {selectedBadge}
                </Badge>
              </div>

              <div className="rounded-xl border border-bdr-subtle bg-surface-2/50 p-3">
                <div className="mb-2 text-[9px] font-semibold uppercase tracking-wide text-txt-muted">Клиническая оценка</div>
                <div className="grid grid-cols-2 gap-2">
                  <div><div className="text-[9px] uppercase tracking-wide text-txt-muted">Диагноз</div><div className="mt-1 text-[11px] text-txt-primary">{diagnosis || 'Не указан'}</div></div>
                  <div><div className="text-[9px] uppercase tracking-wide text-txt-muted">Заметка</div><div className="mt-1 line-clamp-2 text-[11px] text-txt-primary">{selected?.notes?.trim() || 'Нет заметки'}</div></div>
                </div>
                <div className="mb-2 mt-3 text-[9px] font-semibold uppercase tracking-wide text-txt-muted">Поверхности</div>
                {surfaces.length ? (
                  <div className="grid grid-cols-5 gap-1">
                    {surfaces.map(([s, v]) => <div key={s} className="rounded-lg border border-bdr-subtle p-2 text-center"><b className="text-xs">{getSurfaceDisplayKey(selectedTooth, s as SurfaceKey)}</b><div className="text-[8px] text-txt-muted">{t(`diagnostics.${getSurfaceTranslationKey(selectedTooth, s as SurfaceKey)}`)} · {statusLabel(String(v))}</div></div>)}
                  </div>
                ) : <div className="text-[10px] text-txt-muted">Нет отметок</div>}
              </div>

              {!readOnly && <div className="grid grid-cols-3 gap-1.5">
                <Button size="sm" variant="secondary" onClick={() => onAction?.('note', selectedTooth)} icon={<FileText size={13} />}>Заметка</Button>
                <Button size="sm" variant="secondary" onClick={() => onAction?.('photo', selectedTooth)} icon={<ImageIcon size={13} />}>Фото</Button>
                <Button size="sm" variant="secondary" onClick={() => setPendingClearTooth(selectedTooth ?? null)} icon={<RotateCcw size={13} />}>Сброс</Button>
              </div>}

              {!readOnly && pendingClearTooth !== null && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3" role="alert" data-testid="clinical-odontogram-clear-confirmation">
                  <p className="m-0 text-xs font-semibold text-txt-primary">Сбросить все отметки, диагноз и заметку зуба {pendingClearTooth}?</p>
                  <div className="mt-2 flex justify-end gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setPendingClearTooth(null)}>Отмена</Button>
                    <Button size="sm" onClick={() => { onAction?.('clear', pendingClearTooth); setPendingClearTooth(null) }}>Подтвердить сброс</Button>
                  </div>
                </div>
              )}

              {!readOnly && onToothDataChange && (
                <SurfaceEditor key={selectedTooth} toothNumber={selectedTooth} tooth={patientTeeth[selectedTooth] ?? patientTeeth[String(selectedTooth)]} focusNoteRequest={focusNoteRequest} onDraftChange={onDraftChange} onSave={onToothDataChange} onCancel={() => onToothClick(selectedTooth)} />
              )}
            </div>
          )}
        </aside>
      </div>
    </Card>
  )
}

export default ClinicalOdontogram
