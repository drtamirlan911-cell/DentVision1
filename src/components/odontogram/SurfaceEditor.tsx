import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { T } from '../../utils/constants'
import { Card } from '../ui/ds/Card'
import { Badge } from '../ui/ds/Badge'
import { Button } from '../ui/ds/Button'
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
  type ToothStatusKey,
  type ToothSurfaces,
  type ToothData,
  type SurfaceKey,
  getSurfaceDisplayKey,
  getSurfaceTranslationKey,
} from '@/lib/odontogram'
import { Check, X } from 'lucide-react'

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

