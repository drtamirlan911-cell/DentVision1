// ═══════════════════════════════════════════════════════════════════
// ODONTOGRAM — anatomical teeth + fast surface/status editor + plan
// ═══════════════════════════════════════════════════════════════════

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { T } from '../utils/constants'
import { Card } from './ui/ds/Card'
import { Badge } from './ui/ds/Badge'
import { Button } from './ui/ds/Button'
import { AnatomicalToothSvg } from './odontogram/AnatomicalToothSvg'
import { OdontogramWebGL } from './odontogram/OdontogramWebGL'
import { ChartToolButton, StatusSwatch } from './odontogram/OdontogramPrimitives'
export { Tooth3D } from './odontogram/OdontogramPrimitives'
import { getToothMorphology } from './odontogram/toothMorphology'
import { cn } from '@/lib/utils'
import {
  WHOLE_TOOTH_STATUSES,
  SURFACE_STATUSES,
  SURFACE_KEYS,
  STATUS_META,
  statusColor,
  statusLabel,
  normalizeTooth,
  normalizeSurfaceStatus,
  buildPlanFromOdontogram,
  aiPlanPrompt,
  summarizeOdontogram,
  archTeeth,
  type Dentition,
  type ToothStatusKey,
  type ToothSurfaces,
  type ToothData,
  type PatientTeeth,
  type SurfaceKey,
  getSurfaceDisplayKey,
  getSurfaceTranslationKey,
  type PlanRecommendation,
} from '@/lib/odontogram'
import { Sparkles, Check, X, History, Pencil, Camera, Trash2 } from 'lucide-react'

/** Actions that are not a status — they operate on the selected tooth. */
export type ChartAction = 'note' | 'photo' | 'clear'

interface Odontogram3DProps {
  patientTeeth?: PatientTeeth
  onToothClick: (toothNumber: number) => void
  selectedTooth?: number
  /** Permanent (default) or primary dentition. Uncontrolled if no handler. */
  dentition?: Dentition
  onDentitionChange?: (next: Dentition) => void
  /** Tool-first editing: pick a status, then click teeth to stamp it. */
  activeTool?: string | null
  onToolChange?: (next: string | null) => void
  onApplyStatus?: (toothNumber: number, status: string) => void
  onAction?: (action: ChartAction, toothNumber?: number) => void
  onHistoryClick?: () => void
  /** The toolbar is part of the chart; hide it where the chart is read-only. */
  showToolbar?: boolean
}

export function Odontogram3D({
  patientTeeth = {},
  onToothClick,
  selectedTooth,
  dentition,
  onDentitionChange,
  activeTool,
  onToolChange,
  onApplyStatus,
  onAction,
  onHistoryClick,
  showToolbar = true,
}: Odontogram3DProps) {
  const { t } = useTranslation()
  const [ownDentition, setOwnDentition] = useState<Dentition>('permanent')
  const [ownTool, setOwnTool] = useState<string | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const [pendingStatus, setPendingStatus] = useState<{ tooth: number; status: string } | null>(null)
  const [chartView, setChartView] = useState<'clinical' | 'webgl'>('clinical')

  const mode: Dentition = dentition ?? ownDentition
  const setMode = (next: Dentition) => (onDentitionChange ? onDentitionChange(next) : setOwnDentition(next))
  const tool = activeTool !== undefined ? activeTool : ownTool
  const setTool = (next: string | null) => (onToolChange ? onToolChange(next) : setOwnTool(next))

  const [toothSize, setToothSize] = useState(38)
  useEffect(() => {
    const measure = () => {
      const w = window.innerWidth
      setToothSize(w < 480 ? 22 : w < 768 ? 27 : w < 1280 ? 33 : 38)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  const upperTeeth = useMemo(() => archTeeth(mode, true), [mode])
  const lowerTeeth = useMemo(() => archTeeth(mode, false), [mode])
  const toothOf = (n: number) => normalizeTooth(patientTeeth[n] ?? patientTeeth[String(n)])

  /** Statuses that can materially change the clinical record require an explicit confirmation. */
  const DESTRUCTIVE_STATUSES = new Set(['missing', 'extracted', 'implant', 'root', 'endo_fail'])

  const handleTooth = (n: number) => {
    if (tool && onApplyStatus) {
      if (DESTRUCTIVE_STATUSES.has(tool)) {
        setPendingStatus({ tooth: n, status: tool })
      } else {
        onApplyStatus(n, tool)
      }
      return
    }
    onToothClick(n)
  }

  const confirmPendingStatus = () => {
    if (!pendingStatus || !onApplyStatus) return
    onApplyStatus(pendingStatus.tooth, pendingStatus.status)
    setPendingStatus(null)
  }

  const archCurve = (index: number, count: number, upper: boolean) => {
    const center = (count - 1) / 2
    const normalized = center === 0 ? 0 : (index - center) / center
    // A real dental arch is deeper through the incisors and flatter towards the
    // molars. Cosine gives the chart a continuous U/∩ contour without kinks.
    const curve = Math.cos(normalized * Math.PI / 2)
    const depth = count < 16 ? 30 : 38
    const rotation = upper ? normalized * 26 : normalized * -26
    // Upper anterior teeth sit toward the opposing lower arch; lower anterior teeth mirror upward.
    // This keeps the two rows facing one another as a true dental-arch composition.
    const translateY = upper ? curve * depth : -curve * depth
    return { rotation, translateY }
  }

  const curvedArch = (teeth: readonly number[], upper: boolean) => {
    const toothCount = teeth.length
    const isPrimary = toothCount < 16
    const cell = isPrimary ? 'clamp(27px, 5.8vw, 42px)' : 'clamp(24px, 4.9vw, 42px)'
    const chartWidth = isPrimary ? 'min(640px, 100%)' : 'min(800px, 100%)'

    return (
      <div className="relative mx-auto w-full overflow-visible" style={{ maxWidth: chartWidth }}>
        <div
          className="relative mx-auto h-[176px] sm:h-[192px] md:h-[208px]"
          style={{ width: '100%' }}
          role="group"
          aria-label={upper ? 'Верхняя зубная дуга' : 'Нижняя зубная дуга'}
        >
          <span className="pointer-events-none absolute left-2 top-2 text-[10px] font-semibold tracking-[0.14em] text-cyan-300/70">
            {upper ? 'UR' : 'LR'}
          </span>
          <span className="pointer-events-none absolute right-2 top-2 text-[10px] font-semibold tracking-[0.14em] text-cyan-300/70">
            {upper ? 'UL' : 'LL'}
          </span>
          {teeth.map((n, index) => {
            const { rotation, translateY } = archCurve(index, toothCount, upper)
            const tooth = toothOf(n)
            const xPercent = toothCount <= 1 ? 50 : 6.5 + (index / (toothCount - 1)) * 87
            return (
              <div
                key={n}
                className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                style={{
                  left: `${xPercent}%`,
                  width: cell,
                  transform: `translate(-50%, calc(-50% + ${translateY}px)) rotate(${rotation}deg)`,
                }}
              >
                <span
                  className={cn(
                    'mb-1 text-[9px] font-semibold tabular-nums leading-none transition-colors sm:text-[10px]',
                    selectedTooth === n || hovered === n ? 'text-cyan-300 drop-shadow-[0_0_6px_rgba(34,211,238,0.55)]' : 'text-txt-muted',
                  )}
                >
                  {n}
                </span>
                <AnatomicalToothSvg
                  toothNumber={n}
                  status={tooth.status}
                  surfaces={tooth.surfaces}
                  selected={selectedTooth === n}
                  onClick={() => handleTooth(n)}
                  onHover={setHovered}
                  size={toothSize}
                  view="occlusal"
                  showLabels={false}
                />
              </div>
            )
          })}
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-1/2 h-[68%] w-[78%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border border-cyan-400/10"
            style={{ transform: `translate(-50%, ${upper ? '-8%' : '8%'})` }}
          />
        </div>
      </div>
    )
  }

  const hoveredMorph = hovered ? getToothMorphology(hovered) : null
  const selectedMorph = selectedTooth ? getToothMorphology(selectedTooth) : null
  const tipTooth = hovered ?? selectedTooth
  const tipMorph = hoveredMorph ?? selectedMorph
  const tipStatus = tipTooth ? toothOf(tipTooth).status : undefined
  const tipStatusLabel = tipStatus
    ? tipStatus === 'healthy' ? 'Без отмеченной патологии' : STATUS_META[tipStatus]?.label || tipStatus
    : 'Не обследован'

  const STATUS_TOOLS_PRIMARY = ['caries', 'filled', 'crown', 'implant']
  const STATUS_TOOLS_SECONDARY = ['extracted', 'fracture', 'inflammation', 'missing']
  const STATUS_TOOLS_MORE = WHOLE_TOOTH_STATUSES.filter(
    (s) => !STATUS_TOOLS_PRIMARY.includes(s) && !STATUS_TOOLS_SECONDARY.includes(s) && s !== 'healthy',
  )

  return (
    <Card padding="none" className="overflow-hidden max-w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 md:px-5">
        <div>
          <h3 className="text-base font-semibold text-txt-primary m-0">{t('diagnostics.odontogram')}</h3>
          <p className="mt-1 text-[10px] text-txt-muted">
            {mode === 'permanent' ? 'Постоянные зубы · FDI 11–48' : 'Молочные зубы · FDI 51–85'}
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-bdr-subtle p-0.5">
          {(['permanent', 'primary'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
              className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', 'focus:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50', mode === m ? 'bg-surface-2 text-txt-primary shadow-sm' : 'text-txt-muted hover:text-txt-secondary')}>
              {m === 'permanent' ? t('diagnostics.permanent_teeth') : t('diagnostics.primary_teeth')}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-bdr-subtle p-0.5" role="group" aria-label="Режим одонтограммы">
          <button
            type="button"
            onClick={() => setChartView('clinical')}
            aria-pressed={chartView === 'clinical'}
            className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50', chartView === 'clinical' ? 'bg-surface-2 text-txt-primary shadow-sm' : 'text-txt-muted hover:text-txt-secondary')}
          >
            2D
          </button>
          <button
            type="button"
            onClick={() => setChartView('webgl')}
            aria-pressed={chartView === 'webgl'}
            className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50', chartView === 'webgl' ? 'bg-surface-2 text-txt-primary shadow-sm' : 'text-txt-muted hover:text-txt-secondary')}
          >
            3D
          </button>
        </div>

        {onHistoryClick ? (
          <Button size="sm" variant="secondary" onClick={onHistoryClick} icon={<History size={14} />}>
            {t('diagnostics.change_history')}
          </Button>
        ) : <span className="text-[11px] text-txt-muted">{tool ? t('diagnostics.tool_hint_active', { tool: STATUS_META[tool]?.label || tool }) : t('diagnostics.click_status')}</span>}
      </div>

      <div className="border-y border-bdr-subtle bg-surface-0/60 px-2 py-3 sm:px-4">
        {pendingStatus && (
          <div className="mx-3 my-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3" role="alert" data-testid="odontogram-status-confirmation">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="m-0 text-xs font-semibold text-txt-primary">Подтвердить изменение зуба {pendingStatus.tooth}?</p>
                <p className="mt-1 mb-0 text-[11px] leading-4 text-txt-secondary">
                  Действие «{STATUS_META[pendingStatus.status]?.label || pendingStatus.status}» изменит клиническую запись и может повлиять на план лечения.
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="secondary" onClick={() => setPendingStatus(null)}>Отмена</Button>
                <Button size="sm" onClick={confirmPendingStatus}>Подтвердить</Button>
              </div>
            </div>
          </div>
        )}

        <div className="mx-auto grid max-w-[1180px] grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          {chartView === 'webgl' ? (
            <OdontogramWebGL
              upperTeeth={upperTeeth}
              lowerTeeth={lowerTeeth}
              patientTeeth={patientTeeth}
              selectedTooth={selectedTooth}
              onToothClick={handleTooth}
            />
          ) : (
            <div className="border-y border-bdr-subtle bg-surface-0/60 px-2 py-3 sm:px-4">
              <div className="mx-auto flex max-w-[820px] flex-col gap-0">
                {curvedArch(upperTeeth, true)}
                <div className="relative z-10 -my-2 flex items-center justify-center"><div className="h-5 w-px bg-bdr-subtle/60" aria-hidden /></div>
                {curvedArch(lowerTeeth, false)}
              </div>
            </div>
          )}

          {selectedTooth && (
            <div className="mx-3 mb-2 rounded-xl border border-bdr-subtle bg-surface-1/70 p-3 sm:p-4" data-testid="selected-tooth-anatomy">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="m-0 text-[10px] font-semibold uppercase tracking-[0.12em] text-txt-muted">Клинический контекст</p>
                  <p className="mt-1 mb-0 text-sm font-semibold text-txt-primary">Зуб {selectedTooth} · {selectedMorph?.label || 'анатомическая модель'}</p>
                </div>
                <span className="rounded-full border border-cyan-400/25 bg-cyan-400/10 px-2 py-1 text-[10px] text-cyan-300">
                  {tipStatusLabel}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3">
                <div className="relative mx-auto h-44 w-48 rounded-xl border border-cyan-400/10 bg-cyan-400/[0.025] p-1">
                  <svg viewBox="0 0 180 160" className="h-full w-full" role="img" aria-label="Анатомический срез зуба">
                    <defs>
                      <linearGradient id="anatomy-enamel" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#effcff" />
                        <stop offset="35%" stopColor="#67e8f9" />
                        <stop offset="70%" stopColor="#06b6d4" />
                        <stop offset="100%" stopColor="#075985" />
                      </linearGradient>
                      <linearGradient id="anatomy-dentin" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#f8c38a" stopOpacity="0.9" />
                        <stop offset="100%" stopColor="#b45309" stopOpacity="0.72" />
                      </linearGradient>
                      <linearGradient id="anatomy-pulp" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#fb7185" />
                        <stop offset="100%" stopColor="#be123c" />
                      </linearGradient>
                      <filter id="anatomy-glow" x="-60%" y="-60%" width="220%" height="220%">
                        <feGaussianBlur stdDeviation="2.2" result="blur" />
                        <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                      </filter>
                    </defs>
                    <path d="M38 58 C32 39 45 22 67 19 C90 15 115 19 129 36 C136 44 139 54 137 63 L126 70 C128 88 125 104 117 123 L108 145 C103 153 94 153 90 145 L82 124 C78 112 74 112 70 124 L61 145 C57 153 48 153 44 145 L35 123 C27 104 28 86 35 69 Z" fill="rgba(34,211,238,0.08)" stroke="#67e8f9" strokeWidth="2.5" filter="url(#anatomy-glow)" />
                    <path d="M45 58 C40 42 52 29 71 27 C92 24 112 28 123 41 C128 48 130 55 128 62 L118 69 C119 85 116 101 109 119 L101 140 C99 144 95 145 92 140 L83 118 C78 106 74 106 69 118 L60 140 C58 145 53 144 51 140 L42 119 C35 101 36 84 42 69 Z" fill="url(#anatomy-dentin)" fillOpacity="0.86" stroke="#fed7aa" strokeOpacity="0.75" strokeWidth="1.1" />
                    <path d="M55 57 C52 47 60 39 73 37 C87 35 101 37 109 46 C113 51 114 56 112 61 L104 68 C106 82 102 94 97 107 L89 130 C87 135 84 135 82 130 L75 108 C72 99 69 99 66 108 L58 130 C56 135 53 134 51 130 L44 108 C40 94 41 82 47 68 Z" fill="url(#anatomy-pulp)" fillOpacity="0.92" />
                    {selectedMorph?.roots === 3 ? (
                      <>
                        <path d="M79 50 C79 65 77 83 72 101 L64 137" fill="none" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" filter="url(#anatomy-glow)" />
                        <path d="M82 50 C83 65 82 83 82 101 L82 141" fill="none" stroke="#60a5fa" strokeWidth="2.2" strokeLinecap="round" filter="url(#anatomy-glow)" />
                        <path d="M85 50 C87 65 90 83 94 101 L101 137" fill="none" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" filter="url(#anatomy-glow)" />
                      </>
                    ) : selectedMorph?.roots === 2 ? (
                      <>
                        <path d="M79 50 C80 67 78 86 73 103 L67 139" fill="none" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" filter="url(#anatomy-glow)" />
                        <path d="M84 50 C85 67 88 86 92 103 L98 139" fill="none" stroke="#60a5fa" strokeWidth="2.2" strokeLinecap="round" filter="url(#anatomy-glow)" />
                      </>
                    ) : (
                      <path d="M81 50 C82 68 82 88 82 105 L82 140" fill="none" stroke="#60a5fa" strokeWidth="2.4" strokeLinecap="round" filter="url(#anatomy-glow)" />
                    )}
                    <path d="M51 56 C58 52 67 50 79 50" fill="none" stroke="#ecfeff" strokeWidth="2.2" strokeLinecap="round" />
                  </svg>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    ['Crown','Коронка'],
                    ['Dentin','Дентин'],
                    ['Pulp','Пульпа'],
                    ['Nerve','Нерв'],
                    ['Root','Корень'],
                  ].map(([key,label]) => (
                    <div key={key} className="rounded-lg border border-bdr-subtle bg-surface-2 px-2 py-2 text-center">
                      <p className="m-0 text-[10px] font-semibold text-txt-primary">{key}</p>
                      <p className="m-0 mt-0.5 text-[9px] text-txt-muted">{label}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                <div className="rounded-lg border border-bdr-subtle bg-surface-2/70 px-2.5 py-2">
                  <p className="m-0 text-[9px] uppercase tracking-wide text-txt-muted">Состояние</p>
                  <p className="mt-0.5 mb-0 text-[11px] font-semibold text-txt-primary">
                    {tipStatus && tipStatus !== 'healthy' ? (STATUS_META[tipStatus]?.label || tipStatus) : 'Интактный зуб'}
                  </p>
                </div>
                {(() => {
                  const surfaceEntries = Object.entries(toothOf(selectedTooth).surfaces || {})
                    .filter(([, value]) => value && normalizeSurfaceStatus(value) !== 'healthy')
                  return surfaceEntries.length > 0 ? (
                    <div className="rounded-lg border border-bdr-subtle bg-surface-2/70 px-2.5 py-2">
                      <p className="m-0 text-[9px] uppercase tracking-wide text-txt-muted">Поверхности</p>
                      <p className="mt-0.5 mb-0 text-[11px] text-txt-secondary">
                        {surfaceEntries.map(([surface, value]) => getSurfaceDisplayKey(selectedTooth, surface as SurfaceKey) + ': ' + (STATUS_META[normalizeSurfaceStatus(value) || '']?.label || normalizeSurfaceStatus(value) || value)).join(' · ')}
                      </p>
                    </div>
                  ) : null
                })()}
              </div>
            </div>
          )}
        </div>
      </div>      {tipTooth && tipMorph && (
        <p className="px-4 md:px-5 pb-1 text-center text-[11px] text-txt-secondary m-0">
          {t('diagnostics.tooth')} <span className="text-dv-gold font-semibold">{tipTooth}</span>{' · '}{tipMorph.label}
          {tipStatus && tipStatus !== 'healthy' ? ' · ' + (STATUS_META[tipStatus]?.label || tipStatus) : ''}
        </p>
      )}

      {showToolbar && (
        <div className="flex flex-wrap items-center justify-center gap-2 px-3 md:px-5 py-3">
          <div className="flex items-center gap-1 rounded-xl border border-bdr-subtle p-1">
            {STATUS_TOOLS_PRIMARY.map((s) => <ChartToolButton key={s} label={STATUS_META[s].label} active={tool === s} onClick={() => setTool(tool === s ? null : s)}><StatusSwatch status={s} /></ChartToolButton>)}
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-bdr-subtle p-1">
            {STATUS_TOOLS_SECONDARY.map((s) => <ChartToolButton key={s} label={STATUS_META[s].label} active={tool === s} onClick={() => setTool(tool === s ? null : s)}><StatusSwatch status={s} /></ChartToolButton>)}
          </div>
          {onAction && <div className="flex items-center gap-1 rounded-xl border border-bdr-subtle p-1">
            <ChartToolButton label={t('diagnostics.action_note')} onClick={() => onAction('note', selectedTooth)}><Pencil size={13} className="text-txt-secondary" /></ChartToolButton>
            <ChartToolButton label={t('diagnostics.action_photo')} onClick={() => onAction('photo', selectedTooth)}><Camera size={13} className="text-txt-secondary" /></ChartToolButton>
            <ChartToolButton label={t('diagnostics.action_clear')} onClick={() => onAction('clear', selectedTooth)}><Trash2 size={13} className="text-txt-secondary" /></ChartToolButton>
          </div>}
          {STATUS_TOOLS_MORE.length > 0 && <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-bdr-subtle p-1">
            {STATUS_TOOLS_MORE.map((s) => <ChartToolButton key={s} label={STATUS_META[s]?.label || s} active={tool === s} onClick={() => setTool(tool === s ? null : s)}><StatusSwatch status={s} /></ChartToolButton>)}
          </div>}
        </div>
      )}
    </Card>
  )
}

interface ToothEditorProps {
  toothNumber: number
  tooth?: string | ToothData
  onSave: (toothNumber: number, data: ToothData) => void
  onCancel: () => void
  onDraftChange?: (dirty: boolean) => void
  focusNoteRequest?: number
}

/**
 * Fast tooth editor:
 * - one click sets whole-tooth status (implant, endo, crown…)
 * - pick a surface paint, then tap I/V on anterior teeth or O/B on posterior teeth
 */
export function SurfaceEditor({ toothNumber, tooth, surfaces, onSave, onCancel, onDraftChange, focusNoteRequest = 0 }: ToothEditorProps & { surfaces?: ToothSurfaces }) {
  const { t } = useTranslation()
  const initial = normalizeTooth(tooth || { surfaces })
  const [status, setStatus] = useState<ToothStatusKey | undefined>(initial.status)
  const [editedSurfaces, setEditedSurfaces] = useState<ToothSurfaces>(initial.surfaces || {})
  const [paint, setPaint] = useState<ToothStatusKey>('caries')
  const [notes, setNotes] = useState<string>(initial.notes || '')
  const [diagnosis, setDiagnosis] = useState<string>(initial.diagnosis || '')
  const [pendingWholeStatus, setPendingWholeStatus] = useState<ToothStatusKey | null>(null)
  const noteInputRef = useRef<HTMLTextAreaElement>(null)

  // Rehydrate the local draft when the selected tooth or its persisted record
  // changes. This prevents stale clinical data from being saved to another tooth.
  useEffect(() => {
    const next = normalizeTooth(tooth || { surfaces })
    setStatus(next.status)
    setEditedSurfaces(next.surfaces || {})
    setPaint('caries')
    setNotes(next.notes || '')
    setDiagnosis(next.diagnosis || '')
  }, [toothNumber, tooth, surfaces])

  useEffect(() => {
    if (focusNoteRequest <= 0) return
    noteInputRef.current?.focus()
    noteInputRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }, [focusNoteRequest])

  const applyWhole = (next: ToothStatusKey) => {
    onDraftChange?.(true)
    setStatus(next)
    if (next === 'missing' || next === 'extracted' || next === 'implant') setEditedSurfaces({})
  }

  const requestWholeStatus = (next: ToothStatusKey) => {
    if (['missing', 'extracted', 'implant', 'root', 'endo_fail'].includes(next) && next !== status) {
      setPendingWholeStatus(next)
      return
    }
    applyWhole(next)
  }

  const confirmWholeStatus = () => {
    if (!pendingWholeStatus) return
    applyWhole(pendingWholeStatus)
    setPendingWholeStatus(null)
  }

  const paintSurface = (surface: SurfaceKey) => {
    onDraftChange?.(true)
    setEditedSurfaces((prev) => {
      const next = { ...prev }
      if (paint === 'healthy') {
        delete next[surface]
      } else {
        next[surface] = paint
      }
      return next
    })
    // Surface work implies tooth is present
    if (!status || status === 'missing') setStatus('healthy')
  }

  const handleSave = () => {
    onDraftChange?.(false)
    onSave(toothNumber, {
      ...(status ? { status } : {}),
      surfaces: editedSurfaces,
      diagnosis: diagnosis.trim() ? diagnosis.trim() : null,
      notes: notes.trim() ? notes.trim() : null,
    })
  }

  const handleCancel = () => {
    onDraftChange?.(false)
    setStatus(initial.status)
    setEditedSurfaces(initial.surfaces || {})
    setPaint('caries')
    setNotes(initial.notes || '')
    setDiagnosis(initial.diagnosis || '')
    setPendingWholeStatus(null)
    onCancel()
  }

  return (
    <Card className="p-3 sm:p-4 mt-2 sm:mt-3 space-y-3 sm:space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-dv-gold">{t('diagnostics.tooth')} {toothNumber}</span>
          <Badge variant="info">{status ? STATUS_META[status]?.label || status : 'Не обследован'}</Badge>
        </div>
        <p className="text-[10px] sm:text-[11px] text-txt-muted m-0">{t('diagnostics.status_surface')}</p>
      </div>

      {pendingWholeStatus && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3" role="alert" data-testid="surface-editor-status-confirmation">
          <p className="m-0 text-xs font-semibold text-txt-primary">Подтвердить изменение зуба {toothNumber}: «{STATUS_META[pendingWholeStatus]?.label || pendingWholeStatus}»?</p>
          <p className="mt-1 mb-0 text-[11px] text-txt-secondary">Это изменит клиническую запись и может повлиять на план лечения.</p>
          <div className="mt-2 flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setPendingWholeStatus(null)}>Отмена</Button>
            <Button size="sm" onClick={confirmWholeStatus}>Подтвердить</Button>
          </div>
        </div>
      )}

      {/* Whole-tooth statuses */}
      <div>
        <p className="text-[9px] sm:text-[10px] uppercase tracking-wide text-txt-muted font-semibold mb-1.5 sm:mb-2">{t('diagnostics.tooth_status')}</p>
        <div className="flex flex-wrap gap-1 sm:gap-1.5">
          {WHOLE_TOOTH_STATUSES.map((key) => {
            const meta = STATUS_META[key]
            const active = status === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => requestWholeStatus(key)}
                className={cn(
                  'px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg text-[10px] sm:text-[11px] font-semibold border transition-colors flex items-center gap-1 sm:gap-1.5',
                  active
                    ? 'border-transparent bg-[var(--status-color)] text-white'
                    : 'border-bdr-subtle text-txt-secondary hover:bg-surface-1',
                )}
                style={(active ? { '--status-color': meta.color } : undefined) as unknown as React.CSSProperties}
              >
                <span
                  className={cn(
                    'w-2 h-2 rounded-sm shrink-0',
                    active ? 'bg-white/90' : 'bg-[var(--status-color)]',
                  )}
                  style={(!active ? { '--status-color': meta.color } : undefined) as unknown as React.CSSProperties}
                />
                {meta.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Surface paint */}
      {status !== 'missing' && status !== 'extracted' && status !== 'implant' && (
        <div>
          <p className="text-[9px] sm:text-[10px] uppercase tracking-wide text-txt-muted font-semibold mb-1.5 sm:mb-2">
            {t('diagnostics.surfaces_hint')}
          </p>
          <div className="flex flex-wrap gap-1 sm:gap-1.5 mb-2 sm:mb-3">
            {SURFACE_STATUSES.map((key) => {
              const meta = STATUS_META[key]
              const active = paint === key
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPaint(key)}
                  className={cn(
                    'px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg text-[10px] sm:text-[11px] font-semibold border transition-colors',
                    active ? 'ring-2 ring-dv-gold/50 border-transparent text-txt-primary' : 'border-bdr-subtle text-txt-secondary',
                  )}
                  style={active ? { background: meta.color } : undefined}
                >
                  {meta.label}
                </button>
              )
            })}
          </div>

          <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
            {SURFACE_KEYS.map((surface) => {
              const current = normalizeSurfaceStatus(editedSurfaces[surface])
              const color = current && current !== 'healthy' ? statusColor(current) : undefined
              return (
                <button
                  key={surface}
                  type="button"
                  onClick={() => paintSurface(surface)}
                  className={cn(
                    'px-1 sm:px-2 py-2 sm:py-3 rounded-lg sm:rounded-xl border transition-all flex flex-col items-center gap-0.5 sm:gap-1',
                    color ? 'border-white/20' : 'border-bdr-subtle bg-surface-2 hover:bg-white/[0.07]',
                  )}
                  style={color ? { background: `${color}33`, boxShadow: `inset 0 0 0 1px ${color}` } : undefined}
                >
                  <span className="text-xs sm:text-sm font-bold text-txt-primary">{getSurfaceDisplayKey(toothNumber, surface)}</span>
                  <span className="text-[7px] sm:text-[9px] text-txt-muted leading-none">
                    {t(`diagnostics.${getSurfaceTranslationKey(toothNumber, surface)}`)}
                  </span>
                  <span className="text-[8px] sm:text-[10px] font-semibold leading-none" style={{ color: color || T.slate }}>
                    {current && current !== 'healthy' ? statusLabel(current) : '—'}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Tooth-level note — the chart toolbar's «Заметка» lands here, and the
          model already carried `notes`; nothing else was reading it. */}
      <div>
        <label
          htmlFor={`tooth-diagnosis-${toothNumber}`}
          className="block text-[9px] sm:text-[10px] uppercase tracking-wide text-txt-muted font-semibold mb-1.5"
        >
          Диагноз
        </label>
        <input
          id={`tooth-diagnosis-${toothNumber}`}
          value={diagnosis}
          onChange={(e) => {
            onDraftChange?.(true)
            setDiagnosis(e.target.value)
          }}
          placeholder="Например: K02.1 / глубокий кариес"
          className="w-full rounded-lg border border-bdr-subtle bg-surface-1 px-2.5 py-2 text-xs text-txt-primary placeholder:text-txt-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50 mb-3"
        />
      </div>

      <div>
        <label
          htmlFor={`tooth-note-${toothNumber}`}
          className="block text-[9px] sm:text-[10px] uppercase tracking-wide text-txt-muted font-semibold mb-1.5"
        >
          {t('diagnostics.action_note')}
        </label>
        <textarea
          ref={noteInputRef}
          id={`tooth-note-${toothNumber}`}
          value={notes}
          onChange={(e) => {
            onDraftChange?.(true)
            setNotes(e.target.value)
          }}
          rows={2}
          className="w-full rounded-lg border border-bdr-subtle bg-surface-1 px-2.5 py-2 text-xs text-txt-primary placeholder:text-txt-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50"
        />
      </div>

      <div className="flex gap-2 justify-end">
        <Button variant="ghost" size="sm" onClick={handleCancel} disabled={Boolean(pendingWholeStatus)} icon={<X size={14} />}>
          {t('common.cancel')}
        </Button>
        <Button size="sm" onClick={handleSave} disabled={Boolean(pendingWholeStatus)} icon={<Check size={14} />}>
          {t('common.save')}
        </Button>
      </div>
    </Card>
  )
}

interface AutoTreatmentPlanProps {
  teeth: PatientTeeth
  patientId?: string
  patientName?: string
  clinicId?: string
  onAddToPlan: (recommendations: PlanRecommendation[]) => void | Promise<void>
}

export function AutoTreatmentPlan({ teeth, patientId, patientName, clinicId, onAddToPlan }: AutoTreatmentPlanProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const recommendations = useMemo(() => buildPlanFromOdontogram(teeth), [teeth])
  const summary = useMemo(() => summarizeOdontogram(teeth, patientName), [teeth, patientName])
  const [busy, setBusy] = useState(false)

  const savePlan = async () => {
    setBusy(true)
    try {
      await onAddToPlan(recommendations)
    } finally {
      setBusy(false)
    }
  }

  const openAiPlan = () => {
    if (!patientId) return
    // Prefer local plan first — AI may 402 on free/starter; still open chat as optional refine.
    void savePlan().then(() => {
      const prompt = aiPlanPrompt(patientId, patientName || t('crm.patient_fallback'), teeth)
      navigate('/', { state: { aiQuery: prompt } })
    })
  }

  if (recommendations.length === 0) {
    const hasAssessment = Object.values(teeth || {}).some((raw) => {
      const tooth = normalizeTooth(raw)
      return Boolean(tooth.status) || Object.keys(tooth.surfaces || {}).length > 0
    })
    return (
      <Card className="p-4 mt-3 space-y-3">
        <div className="text-center text-sm text-emerald-400">
          {hasAssessment
            ? t('diagnostics.no_active_issues')
            : 'Одонтограмма ещё не заполнена. Внесите оценку зубов после осмотра.'}
        </div>
      </Card>
    )
  }

  const total = recommendations.reduce((s, r) => s + r.estimatedPrice, 0)

  return (
    <Card className="p-4 mt-3 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-dv-gold">{t('diagnostics.plan_from_odontogram')}</span>
          <Badge variant="warning">{recommendations.length}</Badge>
        </div>
        <span className="text-[11px] text-txt-muted">
          {t('diagnostics.estimate')} ~{new Intl.NumberFormat('ru-KZ', { style: 'currency', currency: 'KZT', maximumFractionDigits: 0 }).format(total)}
        </span>
      </div>

      <p className="text-[11px] text-txt-muted whitespace-pre-wrap m-0 max-h-24 overflow-y-auto opacity-80">
        {summary}
      </p>

      <div className="flex flex-col gap-2">
        {recommendations.map((rec, idx) => (
          <div
            key={`${rec.tooth}-${idx}`}
            className="px-3 py-2.5 rounded-xl border border-bdr-subtle bg-surface-1 flex justify-between items-center gap-2"
          >
            <div className="min-w-0">
              <p className="text-xs text-txt-primary font-semibold m-0">
                {t('diagnostics.plan_recommendation', { tooth: rec.tooth, procedure: rec.procedure })}
              </p>
              <p className="text-[10px] text-txt-muted m-0 mt-0.5">
                {rec.reason} · ~
                {new Intl.NumberFormat('ru-KZ', { style: 'currency', currency: 'KZT', maximumFractionDigits: 0 }).format(rec.estimatedPrice)}
              </p>
            </div>
            <Badge
              variant={rec.urgency === 'high' ? 'error' : rec.urgency === 'medium' ? 'warning' : 'default'}
              size="sm"
            >
              {rec.urgency === 'high' ? t('diagnostics.urgency_urgent') : rec.urgency === 'medium' ? t('diagnostics.urgency_recommended') : t('diagnostics.urgency_planned')}
            </Badge>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Button size="sm" onClick={() => void savePlan()} disabled={busy}>
          {busy ? t('diagnostics.saving') : t('diagnostics.add_to_treatment_plan')}
        </Button>
        {patientId && clinicId && (
          <Button size="sm" variant="secondary" icon={<Sparkles size={14} />} onClick={openAiPlan} disabled={busy}>
            {t('diagnostics.save_and_ai')}
          </Button>
        )}
      </div>
      <p className="text-[10px] text-txt-muted m-0">
        {t('diagnostics.ai_optional_hint')}
      </p>
    </Card>
  )
}

export function ToothLegend() {
  return (
    <div className="flex gap-1.5 sm:gap-2 md:gap-3 flex-wrap py-1 sm:py-2">
      {Object.entries(STATUS_META).map(([key, value]) => (
        <div key={key} className="flex items-center gap-1 sm:gap-1.5 text-[9px] sm:text-[10px] md:text-[11px] text-txt-muted">
          <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-sm shrink-0" style={{ background: value.color }} />
          {value.label}
        </div>
      ))}
    </div>
  )
}

export default Odontogram3D
