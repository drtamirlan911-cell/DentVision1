import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Slot } from '@radix-ui/react-slot'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { registerDialogFocusBranch } from './useDialogAccessibility'

type PopoverAlign = 'start' | 'center' | 'end'
type PopoverWidth = 'auto' | 'trigger' | number

interface PopoverPosition {
  top: number
  left: number
  side: 'top' | 'bottom'
  triggerWidth: number
}

interface PopoverContextValue {
  isOpen: boolean
  setIsOpen: (value: boolean) => void
  align: PopoverAlign
  rootRef: React.RefObject<HTMLDivElement | null>
  triggerRef: React.MutableRefObject<HTMLElement | null>
  contentRef: React.MutableRefObject<HTMLDivElement | null>
  triggerId: string
  contentId: string
}

const PopoverContext = createContext<PopoverContextValue | null>(null)
const OFFSET = 6
const VIEWPORT_MARGIN = 8

export function getPopoverPosition(
  anchor: { top: number; right: number; bottom: number; left: number; width: number },
  content: { width: number; height: number },
  align: PopoverAlign,
  viewport: { width: number; height: number },
): PopoverPosition {
  const leftByAlign = align === 'start'
    ? anchor.left
    : align === 'center'
      ? anchor.left + (anchor.width - content.width) / 2
      : anchor.right - content.width
  const belowTop = anchor.bottom + OFFSET
  const aboveTop = anchor.top - content.height - OFFSET
  const fitsBelow = belowTop + content.height <= viewport.height - VIEWPORT_MARGIN
  const fitsAbove = aboveTop >= VIEWPORT_MARGIN
  const side = !fitsBelow && fitsAbove ? 'top' : 'bottom'
  const preferredTop = side === 'top' ? aboveTop : belowTop
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.width - content.width - VIEWPORT_MARGIN)
  const maxTop = Math.max(VIEWPORT_MARGIN, viewport.height - content.height - VIEWPORT_MARGIN)

  return {
    side,
    left: Math.min(Math.max(leftByAlign, VIEWPORT_MARGIN), maxLeft),
    top: Math.min(Math.max(preferredTop, VIEWPORT_MARGIN), maxTop),
    triggerWidth: anchor.width,
  }
}

interface PopoverProps {
  children: React.ReactNode
  align?: PopoverAlign
  className?: string
}

function Popover({ children, align = 'end', className }: PopoverProps) {
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const triggerId = 'dv-popover-trigger-' + useId()
  const contentId = 'dv-popover-content-' + useId()

  useEffect(() => {
    if (!isOpen) return

    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return
      if (rootRef.current?.contains(event.target) || contentRef.current?.contains(event.target)) return
      setIsOpen(false)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setIsOpen(false)
      triggerRef.current?.focus({ preventScroll: true })
    }

    const handleFocusIn = (event: FocusEvent) => {
      if (!(event.target instanceof Node)) return
      if (rootRef.current?.contains(event.target) || contentRef.current?.contains(event.target)) return
      setIsOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('keydown', handleKeyDown, true)
    document.addEventListener('focusin', handleFocusIn, true)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('keydown', handleKeyDown, true)
      document.removeEventListener('focusin', handleFocusIn, true)
    }
  }, [isOpen])

  const context: PopoverContextValue = {
    isOpen,
    setIsOpen,
    align,
    rootRef,
    triggerRef,
    contentRef,
    triggerId,
    contentId,
  }

  return (
    <PopoverContext.Provider value={context}>
      <div ref={rootRef} className={cn('relative inline-block', className)}>
        {children}
      </div>
    </PopoverContext.Provider>
  )
}

interface PopoverTriggerProps {
  children: React.ReactNode
  asChild?: boolean
  className?: string
}

function PopoverTrigger({ children, asChild = false, className }: PopoverTriggerProps) {
  const ctx = useContext(PopoverContext)
  if (!ctx) throw new Error('PopoverTrigger must be used within Popover')

  const triggerProps = {
    id: ctx.triggerId,
    type: 'button' as const,
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': ctx.isOpen,
    'aria-controls': ctx.contentId,
    'data-state': ctx.isOpen ? 'open' : 'closed',
    onClick: () => ctx.setIsOpen(!ctx.isOpen),
    className: cn('cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/40', className),
  }

  if (asChild) {
    if (!React.isValidElement(children)) {
      throw new Error('PopoverTrigger with asChild requires one valid React element')
    }
    return (
      <Slot {...triggerProps} ref={ctx.triggerRef as React.Ref<HTMLElement>}>
        {children}
      </Slot>
    )
  }

  return (
    <button {...triggerProps} ref={ctx.triggerRef as React.Ref<HTMLButtonElement>}>
      {children}
    </button>
  )
}

interface PopoverContentProps {
  children: React.ReactNode
  align?: PopoverAlign
  className?: string
  width?: PopoverWidth
}

function PopoverContent({ children, align, className, width = 'auto' }: PopoverContentProps) {
  const ctx = useContext(PopoverContext)
  const prefersReducedMotion = useReducedMotion()
  const [position, setPosition] = useState<PopoverPosition | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const cleanupBranchRef = useRef<(() => void) | null>(null)
  if (!ctx) throw new Error('PopoverContent must be used within Popover')

  const setContentNode = useCallback((node: HTMLDivElement | null) => {
    cleanupBranchRef.current?.()
    cleanupBranchRef.current = null
    contentRef.current = node
    ctx.contentRef.current = node
    if (node && ctx.triggerRef.current) {
      cleanupBranchRef.current = registerDialogFocusBranch(ctx.triggerRef.current, node)
    }
  }, [ctx])

  useEffect(() => () => cleanupBranchRef.current?.(), [])

  useLayoutEffect(() => {
    if (!ctx.isOpen) {
      setPosition(null)
      return
    }

    const updatePosition = () => {
      const trigger = ctx.triggerRef.current
      const content = contentRef.current
      if (!trigger || !content) return

      const anchor = trigger.getBoundingClientRect()
      const rect = content.getBoundingClientRect()
      const contentWidth = width === 'trigger'
        ? anchor.width
        : typeof width === 'number'
          ? width
          : rect.width

      setPosition(getPopoverPosition(
        { top: anchor.top, right: anchor.right, bottom: anchor.bottom, left: anchor.left, width: anchor.width },
        { width: contentWidth, height: rect.height },
        align ?? ctx.align,
        { width: window.innerWidth, height: window.innerHeight },
      ))
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updatePosition)
    if (observer) {
      if (ctx.triggerRef.current) observer.observe(ctx.triggerRef.current)
      if (contentRef.current) observer.observe(contentRef.current)
    }

    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      observer?.disconnect()
    }
  }, [ctx.isOpen, ctx.align, ctx.triggerRef, align, width])

  useLayoutEffect(() => {
    if (!ctx.isOpen) return
    const content = contentRef.current
    if (!content) return
    const firstFocusable = content.querySelector<HTMLElement>(
      'a[href], input:not([type="hidden"]), select, textarea, button:not(:disabled), [tabindex]:not([tabindex="-1"])',
    )
    firstFocusable?.focus({ preventScroll: true })
  }, [ctx.isOpen])

  const resolvedWidth = typeof width === 'number'
    ? width
    : width === 'trigger'
      ? position?.triggerWidth
      : undefined

  return typeof document !== 'undefined' && createPortal(
    <AnimatePresence>
      {ctx.isOpen && (
        <motion.div
          ref={setContentNode}
          id={ctx.contentId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={ctx.triggerId}
          data-state="open"
          data-side={position?.side ?? 'bottom'}
          initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.98, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: -4 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.15, ease: 'easeOut' }}
          className={cn(
            'fixed z-popover max-w-[calc(100vw-16px)] rounded-2xl border border-bdr-subtle bg-surface-1 shadow-elev-3 outline-none ring-1 ring-white/[0.04]',
            'max-h-[calc(100vh-16px)] overflow-y-auto overscroll-contain',
            className,
          )}
          style={{
            top: position?.top ?? -10000,
            left: position?.left ?? -10000,
            width: resolvedWidth,
            maxWidth: 'calc(100vw - 16px)',
            visibility: position ? 'visible' : 'hidden',
          }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

export { Popover, PopoverTrigger, PopoverContent }
