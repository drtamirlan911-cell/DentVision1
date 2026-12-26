import React, { useRef, useId } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { X } from 'lucide-react'
import { useDialogAccessibility } from './useDialogAccessibility'

interface DrawerProps {
  open: boolean
  onClose: () => void
  title?: string
  children: React.ReactNode
  side?: 'left' | 'right'
  width?: number
  className?: string
}

const sideVariants = {
  left: {
    initial: { x: '-100%' },
    animate: { x: 0 },
    exit: { x: '-100%' },
  },
  right: {
    initial: { x: '100%' },
    animate: { x: 0 },
    exit: { x: '100%' },
  },
}

function Drawer({ open, onClose, title, children, side = 'right', width = 320, className }: DrawerProps) {
  const contentRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const prefersReducedMotion = useReducedMotion()
  useDialogAccessibility({ open, onClose, contentRef })

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            ref={overlayRef}
            aria-hidden="true"
            data-testid="drawer-backdrop"
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.18 }}
            className="fixed inset-0 z-dialog bg-black/55 backdrop-blur-[4px]"
            onClick={(event) => {
              if (event.target === overlayRef.current) onClose()
            }}
          />
          <motion.div
            ref={contentRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={title ? undefined : 'Панель'}
            aria-labelledby={title ? titleId : undefined}
            initial={prefersReducedMotion ? false : sideVariants[side].initial}
            animate={sideVariants[side].animate}
            exit={prefersReducedMotion ? { opacity: 0 } : sideVariants[side].exit}
            transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 350, damping: 32 }}
            style={{
              width,
              maxWidth: 'min(90vw, 32rem)',
              top: 'var(--dv-safe-top)',
              bottom: 'var(--dv-safe-bottom)',
            }}
            className={cn(
              'fixed z-dialog flex flex-col overflow-hidden bg-surface-1 shadow-elev-3 ring-1 ring-white/[0.04]',
              side === 'left' ? 'left-0 border-r border-bdr-subtle' : 'right-0 border-l border-bdr-subtle',
              className
            )}
          >
            <div className="flex min-h-16 shrink-0 items-center justify-between gap-3 border-b border-bdr-subtle px-5 py-2">
              {title
                ? <h2 id={titleId} className="min-w-0 text-base font-semibold tracking-tight text-txt-primary">{title}</h2>
                : <span />}
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-txt-muted transition-colors hover:bg-surface-raised-hover hover:text-txt-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/40"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
              {children}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  )
}

export { Drawer }
