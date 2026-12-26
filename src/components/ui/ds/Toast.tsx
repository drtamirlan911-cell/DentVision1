// ═══════════════════════════════════════════════════════════════
// DDS Toast — notification system with auto-dismiss
// ═══════════════════════════════════════════════════════════════
import React, { createContext, useContext, useState, useCallback, useMemo } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { CheckCircle, AlertCircle, AlertTriangle, Info, X } from 'lucide-react'
import { cn } from '@/lib/utils'

type ToastType = 'success' | 'error' | 'warning' | 'info'

interface ToastItem {
  id: string
  type: ToastType
  title: string
  description?: string
  duration?: number
}

interface ToastContextValue {
  toast: (options: { type?: ToastType; title: string; description?: string; duration?: number }) => string
  dismiss: (id: string) => void
  dismissAll: () => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

const ICONS: Record<ToastType, React.ReactNode> = {
  success: <CheckCircle size={18} className="text-emerald-400" />,
  error: <AlertCircle size={18} className="text-red-400" />,
  warning: <AlertTriangle size={18} className="text-amber-400" />,
  info: <Info size={18} className="text-sky-400" />,
}

const BG_CLASSES: Record<ToastType, string> = {
  success: 'border-emerald-500/20 bg-emerald-500/5',
  error: 'border-red-500/20 bg-red-500/5',
  warning: 'border-amber-500/20 bg-amber-500/5',
  info: 'border-sky-500/20 bg-sky-500/5',
}

let _counter = 0

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const prefersReducedMotion = useReducedMotion()
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const dismiss = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])

  const dismissAll = useCallback(() => setToasts([]), [])

  const toast = useCallback(
    ({ type = 'info', title, description, duration = 4000 }: { type?: ToastType; title: string; description?: string; duration?: number }) => {
      const id = `toast-${++_counter}`
      setToasts(prev => [...prev.slice(-4), { id, type, title, description, duration }])
      if (duration > 0) {
        setTimeout(() => dismiss(id), duration)
      }
      return id
    },
    [dismiss]
  )

  const value = useMemo<ToastContextValue>(() => ({ toast, dismiss, dismissAll }), [toast, dismiss, dismissAll])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Toast container */}
      <div role="region" aria-label="Уведомления" className="fixed dv-float-above-nav right-4 left-4 sm:left-auto z-toast flex max-h-[calc(100dvh-var(--dv-chrome-bottom)-var(--dv-safe-top)-1rem)] w-auto max-w-sm flex-col gap-2 overflow-y-auto overscroll-contain pointer-events-none ml-auto sm:w-full">
        <AnimatePresence mode="popLayout">
          {toasts.map(t => (
            <motion.div
              key={t.id}
              layout={!prefersReducedMotion}
              role={t.type === 'error' ? 'alert' : 'status'}
              aria-atomic="true"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 48, scale: 0.98 }}
              transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 32 }}
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 bg-surface-raised shadow-elev-2',
                BG_CLASSES[t.type]
              )}
            >
              <span className="mt-0.5 shrink-0">{ICONS[t.type]}</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-txt-primary">{t.title}</p>
                {t.description && (
                  <p className="mt-0.5 text-xs text-txt-secondary line-clamp-2">{t.description}</p>
                )}
              </div>
              <button
                aria-label="Закрыть уведомление"
                onClick={() => dismiss(t.id)}
                className="-mr-2 -mt-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-txt-secondary transition-colors hover:bg-surface-raised-hover hover:text-txt-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/40"
              >
                <X size={14} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  // Stable helpers — avoid new object identity every render (breaks useCallback/useEffect deps).
  return React.useMemo(() => ({
    ...ctx,
    showToast: (msg: string, type: ToastType = 'info') => { ctx.toast({ title: msg, type }); return () => {} },
    success: (msg: string) => ctx.toast({ title: msg, type: 'success' }),
    error: (msg: string) => ctx.toast({ title: msg, type: 'error' }),
    warn: (msg: string) => ctx.toast({ title: msg, type: 'warning' }),
    info: (msg: string) => ctx.toast({ title: msg, type: 'info' }),
    clearToast: () => ctx.dismissAll(),
  }), [ctx])
}
