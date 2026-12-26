import React, { useState, createContext, useContext, useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { ChevronDown } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'

interface AccordionContextValue {
  expanded: Set<string>
  toggle: (id: string) => void
  multiple?: boolean
}

const AccordionContext = createContext<AccordionContextValue | null>(null)

interface AccordionProps {
  children: React.ReactNode
  defaultExpanded?: string[]
  multiple?: boolean
  className?: string
}

function Accordion({ children, defaultExpanded = [], multiple = false, className }: AccordionProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set(defaultExpanded))

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        if (!multiple) next.clear()
        next.add(id)
      }
      return next
    })
  }

  return (
    <AccordionContext.Provider value={{ expanded, toggle, multiple }}>
      <div className={cn('space-y-1', className)}>{children}</div>
    </AccordionContext.Provider>
  )
}

interface AccordionItemProps {
  id: string
  children: React.ReactNode
  className?: string
}

function AccordionItem({ id, children, className }: AccordionItemProps) {
  return (
    <div
      data-accordion-item={id}
      className={cn('rounded-xl border border-bdr-subtle bg-surface-raised overflow-hidden', className)}
    >
      {children}
    </div>
  )
}

interface AccordionTriggerProps {
  id: string
  children: React.ReactNode
  className?: string
}

function AccordionTrigger({ id, children, className }: AccordionTriggerProps) {
  const ctx = useContext(AccordionContext)
  if (!ctx) throw new Error('AccordionTrigger must be used within Accordion')
  const isOpen = ctx.expanded.has(id)
  const prefersReducedMotion = useReducedMotion()

  return (
    <button
      type="button"
      id={id + '-trigger'}
      aria-expanded={isOpen}
      aria-controls={id}
      data-state={isOpen ? 'open' : 'closed'}
      onClick={() => ctx.toggle(id)}
      className={cn(
        'flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-txt-primary transition-colors hover:bg-surface-raised',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-dv-gold/40',
        className,
      )}
    >
      <span className="min-w-0 text-left">{children}</span>
      <motion.span
        aria-hidden="true"
        animate={{ rotate: isOpen ? 180 : 0 }}
        transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2 }}
        className="shrink-0 text-txt-muted"
      >
        <ChevronDown size={16} />
      </motion.span>
    </button>
  )
}

interface AccordionContentProps {
  id: string
  children: React.ReactNode
  className?: string
}

function AccordionContent({ id, children, className }: AccordionContentProps) {
  const ctx = useContext(AccordionContext)
  if (!ctx) throw new Error('AccordionContent must be used within Accordion')
  const isOpen = ctx.expanded.has(id)
  const prefersReducedMotion = useReducedMotion()
  const panelRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) return

    if (isOpen) panel.removeAttribute('inert')
    else panel.setAttribute('inert', '')
  }, [isOpen])

  return (
    <motion.div
      ref={panelRef}
      id={id}
      role="region"
      aria-labelledby={id + '-trigger'}
      aria-hidden={!isOpen}
      data-state={isOpen ? 'open' : 'closed'}
      initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
      animate={{ height: isOpen ? 'auto' : 0, opacity: isOpen ? 1 : 0 }}
      transition={prefersReducedMotion ? { duration: 0 } : { height: { duration: 0.2, ease: 'easeInOut' }, opacity: { duration: 0.15 } }}
      className="overflow-hidden"
    >
      <div className={cn('px-4 pb-3 text-sm text-txt-secondary', className)}>
        {children}
      </div>
    </motion.div>
  )
}

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent }
