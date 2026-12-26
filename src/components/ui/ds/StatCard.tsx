import React from 'react'
import { cn } from '@/lib/utils'

/**
 * Tone tints the icon only — never the figure.
 *
 * The default is `gold` on purpose: in a row of unrelated measures colour
 * carries no meaning, and giving each tile its own hue reads as a legend that
 * decodes to nothing. Reach for a tone only when the value *is* a status —
 * an overdue count, a failure count — and the label alone still says which.
 */
export type StatTone = 'gold' | 'success' | 'warning' | 'error' | 'info'

const TONE_RING: Record<StatTone, string> = {
  gold: 'bg-dv-gold/10 text-dv-gold',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  error: 'bg-error/10 text-error',
  info: 'bg-info/10 text-info',
}

interface StatCardProps {
  label: string
  value: string | number
  icon: React.ReactNode
  change?: { value: number; positive: boolean }
  tone?: StatTone
  /** Secondary line under the label — the context the figure needs. */
  hint?: React.ReactNode
  className?: string
  onClick?: () => void
}

function StatCard({ label, value, icon, change, tone = 'gold', hint, className, onClick }: StatCardProps) {
  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? `${label}: ${value}` : undefined}
      onClick={onClick}
      onKeyDown={onClick ? (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onClick()
        }
      } : undefined}
      data-dv-stat-card
      className={cn(
        'group relative min-w-0 overflow-hidden rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1 transition-[background-color,border-color,box-shadow,transform] duration-base ease-dv sm:p-[18px]',
        onClick && 'cursor-pointer hover:-translate-y-0.5 hover:bg-surface-raised-hover hover:border-dv-gold/25 hover:shadow-elev-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0',
        className
      )}
    >
      <div className="flex items-start justify-between mb-2.5">
        <div aria-hidden="true" className={cn('flex h-9 w-9 items-center justify-center rounded-xl border border-current/10 sm:h-10 sm:w-10', TONE_RING[tone])}>
          {icon}
        </div>
        {change && (
          <span
            aria-label={`${change.positive ? 'Рост' : 'Снижение'} на ${Math.abs(change.value)} процентов`}
            className={cn(
              'rounded-full px-2 py-1 text-[11px] font-semibold tabular-nums',
              change.positive ? 'text-success bg-success/10' : 'text-error bg-error/10'
            )}
          >
            {change.positive ? '+' : '−'}{Math.abs(change.value)}%
          </span>
        )}
      </div>
      <p className="min-w-0 text-2xl sm:text-3xl font-semibold text-txt-primary tracking-tight tabular-nums [overflow-wrap:anywhere]">{value}</p>
      <p className="min-w-0 text-sm text-txt-secondary mt-0.5 [overflow-wrap:anywhere]">{label}</p>
      {hint && <p className="min-w-0 text-xs text-txt-secondary mt-0.5 [overflow-wrap:anywhere]">{hint}</p>}
    </div>
  )
}

function PageHeader({
  title,
  subtitle,
  eyebrow,
  icon,
  actions,
  className,
}: {
  /**
   * Node rather than string so a screen can compose its own title — a serif
   * lead with the patient's name set apart, say — without forking the header
   * or dropping to a raw `<h1>` the token guard would then have to police.
   * Plain strings keep working exactly as before.
   */
  title: React.ReactNode
  subtitle?: React.ReactNode
  /** Small contextual label above the title, e.g. workspace and business area. */
  eyebrow?: React.ReactNode
  icon?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <div
      data-dv-page-header
      className={cn(
        'relative mb-5 flex min-w-0 flex-col gap-4 rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1 sm:p-5 lg:mb-6 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between',
        className
      )}
    >
      <div className="flex min-w-0 items-start gap-3 sm:gap-4 lg:min-w-[16rem] lg:flex-1 lg:basis-64">
        {icon && (
          <div aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-dv-gold/15 bg-dv-gold/10 text-dv-gold shadow-sm sm:h-12 sm:w-12">
            {icon}
          </div>
        )}
        <div className="min-w-0 flex-1">
          {eyebrow && (
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.15em] text-dv-gold">
              {eyebrow}
            </p>
          )}
          <h1 className="break-words text-2xl font-semibold leading-tight tracking-tight text-txt-primary sm:text-[1.75rem] lg:text-3xl">{title}</h1>
          {subtitle && (
            <p className="mt-1.5 break-words text-sm leading-snug text-txt-secondary">{subtitle}</p>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 lg:w-auto lg:max-w-full lg:shrink-0 lg:justify-end">
          {actions}
        </div>
      )}
    </div>
  )
}

/**
 * The one number a screen leads with — at least 48px, exactly one per view.
 *
 * A dashboard where every figure is the same size has no lead, which is what
 * made these screens read flat: page titles and stat values sat within one step
 * of body text. This is the deliberate exception, so it stays a named component
 * rather than a size someone reaches for ad hoc.
 *
 * Proportional figures on purpose — `tabular-nums` gives every digit the width
 * of a zero, which looks loose at display sizes.
 */
function HeroStat({
  value,
  label,
  hint,
  icon,
  tone = 'gold',
  className,
}: {
  value: string | number
  label: string
  /** Secondary line — the context that makes the number mean something. */
  hint?: React.ReactNode
  icon?: React.ReactNode
  tone?: 'gold' | 'success' | 'warning' | 'error'
  className?: string
}) {
  const toneRing: Record<string, string> = {
    gold: 'bg-dv-gold/10 text-dv-gold',
    success: 'bg-success/10 text-success',
    warning: 'bg-warning/10 text-warning',
    error: 'bg-error/10 text-error',
  }

  return (
    <div className={cn('flex items-center gap-4 sm:gap-5', className)}>
      {icon && (
        <div className={cn('flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl sm:h-16 sm:w-16', toneRing[tone])}>
          {icon}
        </div>
      )}
      <div className="min-w-0">
        <p data-dv-hero-stat className="text-[clamp(2.5rem,5vw,4.5rem)] font-semibold leading-none tracking-tight text-txt-primary tabular-nums [overflow-wrap:anywhere]">
          {value}
        </p>
        <p className="mt-2 text-base font-medium text-txt-primary">{label}</p>
        {hint && <p className="mt-0.5 text-sm text-txt-muted">{hint}</p>}
      </div>
    </div>
  )
}

export { StatCard, PageHeader, HeroStat }
