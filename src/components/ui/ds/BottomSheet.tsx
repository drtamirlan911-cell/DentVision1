import React, { useRef, useId } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { X } from 'lucide-react'
import { useDialogAccessibility } from './useDialogAccessibility'

interface BottomSheetProps {
  open: boolean
  onClose: () => void
  title?: string
  children: React.ReactNode
  maxHeight?: number
  className?: string
  showHandle?: boolean
}

function BottomSheet({ open, onClose, title, children, maxHeight = 85, className, showHandle = true }: BottomSheetProps) {
  const prefersReducedMotion = useReducedMotion()
  const contentRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useDialogAccessibility({ open, onClose, contentRef })

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            aria-hidden="true"
            data-testid="bottom-sheet-backdrop"
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.18 }}
            className="fixed inset-0 z-dialog bg-black/55 backdrop-blur-[4px] md:hidden"
            onClick={(event) => {
              if (event.target === event.currentTarget) onClose()
            }}
          />
          <motion.div
            ref={contentRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={title ? undefined : 'Дополнительная панель'}
            aria-labelledby={title ? titleId : undefined}
            initial={prefersReducedMotion ? false : { y: '100%', opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { y: '100%', opacity: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 32 }}
            style={{ maxHeight: `calc(${maxHeight}dvh - var(--dv-safe-top))` }}
            className={cn(
              'fixed bottom-0 left-0 right-0 z-dialog flex flex-col overflow-hidden border-t border-bdr-subtle bg-surface-1 shadow-elev-3 ring-1 ring-white/[0.04] md:hidden',
              'rounded-t-3xl',
              className
            )}
          >
            {showHandle && (
              <div className="flex shrink-0 items-center justify-center py-3">
                <div aria-hidden="true" className="h-1 w-10 rounded-full bg-txt-muted/40" />
              </div>
            )}
            <div className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-bdr-subtle px-4 pb-2 pt-1">
              {title
                ? <h2 id={titleId} className="min-w-0 flex-1 text-center text-base font-semibold tracking-tight text-txt-primary">{title}</h2>
                : <span className="flex-1" />}
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-txt-muted transition-colors hover:bg-surface-raised-hover hover:text-txt-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/40"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(var(--dv-safe-bottom)+1.5rem)] pt-4">
              {children}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  )
}

export { BottomSheet }
