// ═══════════════════════════════════════════════════════════════
// DDS Tooltip — portal tooltip with collision-aware viewport positioning
// ═══════════════════════════════════════════════════════════════
import React, { useState, useRef, useEffect, useLayoutEffect, useId } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/utils'

type TooltipSide = 'top' | 'bottom' | 'left' | 'right'

interface TooltipProps {
  children: React.ReactNode
  content: React.ReactNode
  side?: TooltipSide
  delay?: number
  className?: string
  /** Classes for the trigger wrapper (default inline-flex). Use \`w-full\` in nav rails. */
  triggerClassName?: string
}

interface TooltipAnchorRect {
  top: number
  right: number
  bottom: number
  left: number
  width: number
  height: number
}

interface TooltipPosition {
  top: number
  left: number
  side: TooltipSide
}

const OFFSET = 8
const VIEWPORT_MARGIN = 8

const oppositeSide: Record<TooltipSide, TooltipSide> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
}

function getCoordinates(
  side: TooltipSide,
  anchor: TooltipAnchorRect,
  tooltip: { width: number; height: number },
) {
  switch (side) {
    case 'top':
      return { top: anchor.top - tooltip.height - OFFSET, left: anchor.left + (anchor.width - tooltip.width) / 2 }
    case 'bottom':
      return { top: anchor.bottom + OFFSET, left: anchor.left + (anchor.width - tooltip.width) / 2 }
    case 'left':
      return { top: anchor.top + (anchor.height - tooltip.height) / 2, left: anchor.left - tooltip.width - OFFSET }
    case 'right':
      return { top: anchor.top + (anchor.height - tooltip.height) / 2, left: anchor.right + OFFSET }
  }
}

export function getTooltipPosition(
  anchor: TooltipAnchorRect,
  tooltip: { width: number; height: number },
  preferredSide: TooltipSide,
  viewport: { width: number; height: number },
): TooltipPosition {
  const perpendicular: TooltipSide[] = preferredSide === 'top' || preferredSide === 'bottom'
    ? ['right', 'left']
    : ['bottom', 'top']
  const candidates = [preferredSide, oppositeSide[preferredSide], ...perpendicular]
  const fits = (candidate: TooltipSide) => {
    const point = getCoordinates(candidate, anchor, tooltip)
    return (
      point.top >= VIEWPORT_MARGIN
      && point.left >= VIEWPORT_MARGIN
      && point.top + tooltip.height <= viewport.height - VIEWPORT_MARGIN
      && point.left + tooltip.width <= viewport.width - VIEWPORT_MARGIN
    )
  }

  const selectedSide = candidates.find(fits) ?? preferredSide
  const point = getCoordinates(selectedSide, anchor, tooltip)
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.width - tooltip.width - VIEWPORT_MARGIN)
  const maxTop = Math.max(VIEWPORT_MARGIN, viewport.height - tooltip.height - VIEWPORT_MARGIN)

  return {
    side: selectedSide,
    left: Math.min(Math.max(point.left, VIEWPORT_MARGIN), maxLeft),
    top: Math.min(Math.max(point.top, VIEWPORT_MARGIN), maxTop),
  }
}

function getInitial(side: TooltipSide) {
  switch (side) {
    case 'top': return { opacity: 0, y: 4 }
    case 'bottom': return { opacity: 0, y: -4 }
    case 'left': return { opacity: 0, x: 4 }
    case 'right': return { opacity: 0, x: -4 }
  }
}

export function Tooltip({ children, content, side = 'top', delay = 300, className, triggerClassName }: TooltipProps) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<TooltipPosition | null>(null)
  const triggerRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const prefersReducedMotion = useReducedMotion()
  const tooltipId = 'dv-tooltip-' + useId()

  const show = () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setOpen(true), Math.max(0, delay))
  }

  const hide = () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    setOpen(false)
  }

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
  }, [])

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }

    const updatePosition = () => {
      const trigger = triggerRef.current
      const tooltip = tooltipRef.current
      if (!trigger || !tooltip) return

      const anchorRect = trigger.getBoundingClientRect()
      const tooltipRect = tooltip.getBoundingClientRect()
      setPosition(getTooltipPosition(
        anchorRect,
        { width: tooltipRect.width, height: tooltipRect.height },
        side,
        { width: window.innerWidth, height: window.innerHeight },
      ))
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)

    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(updatePosition)
    if (resizeObserver) {
      if (triggerRef.current) resizeObserver.observe(triggerRef.current)
      if (tooltipRef.current) resizeObserver.observe(tooltipRef.current)
    }

    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      resizeObserver?.disconnect()
    }
  }, [open, side, content])

  if (content === null || content === undefined || content === '') return <>{children}</>

  const originalDescribedBy = React.isValidElement(children)
    ? (children as React.ReactElement<{ 'aria-describedby'?: string }>).props['aria-describedby']
    : undefined
  const describedBy = [originalDescribedBy, open ? tooltipId : undefined].filter(Boolean).join(' ') || undefined

  return (
    <>
      <div
        ref={triggerRef}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        className={cn('inline-flex', triggerClassName)}
      >
        {React.isValidElement(children)
          ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
              'aria-describedby': describedBy,
            })
          : children}
      </div>
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={tooltipRef}
              initial={prefersReducedMotion ? false : getInitial(position?.side ?? side)}
              animate={{ opacity: 1, x: 0, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : getInitial(position?.side ?? side)}
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.15 }}
              className={cn(
                'fixed z-[9999] max-w-[calc(100vw-16px)] overflow-y-auto px-2.5 py-1.5 rounded-lg text-xs font-medium',
                'bg-surface-raised border border-bdr-subtle text-txt-primary shadow-elev-2 pointer-events-none',
                className
              )}
              style={{
                top: position?.top ?? -10000,
                left: position?.left ?? -10000,
                maxHeight: 'calc(100vh - 16px)',
                visibility: position ? 'visible' : 'hidden',
              }}
              id={tooltipId}
              role="tooltip"
              data-side={position?.side ?? side}
            >
              {content}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}
