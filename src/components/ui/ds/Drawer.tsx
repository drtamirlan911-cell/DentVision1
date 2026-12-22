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
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
            onClick={(e) => {
              if (e.target === overlayRef.current) onClose()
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
            transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 350, damping: 30 }}
            style={{ width, maxWidth: '90vw' }}
            className={cn(
              'fixed top-0 bottom-0 z-50 flex flex-col',
              'bg-surface-1 border-l border-bdr-subtle shadow-2xl',
              side === 'left' ? 'left-0 border-r' : 'right-0 border-l',
              className
            )}
          >
            <div className="flex min-h-14 items-center justify-between gap-3 border-b border-bdr-subtle px-4 py-2 flex-shrink-0">
              {title ? <h2 id={titleId} className="min-w-0 text-sm font-semibold text-txt-primary">{title}</h2> : <span />}
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-txt-muted hover:text-txt-primary hover:bg-surface-raised-hover transition-colors"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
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
