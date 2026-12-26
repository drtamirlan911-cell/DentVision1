// ═══════════════════════════════════════════════════════════════
// DDS Dropdown — accessible menu built on Radix Dropdown Menu
// ═══════════════════════════════════════════════════════════════
import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react'
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import { motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { registerDialogFocusBranch } from './useDialogAccessibility'

type DropdownAlign = 'start' | 'center' | 'end'

interface DropdownContextValue {
  defaultAlign: DropdownAlign
  triggerRef: React.MutableRefObject<HTMLElement | null>
}

const DropdownContext = createContext<DropdownContextValue>({
  defaultAlign: 'end',
  triggerRef: { current: null },
})

interface DropdownProps {
  children: React.ReactNode
  align?: DropdownAlign
  className?: string
}

export function Dropdown({ children, align = 'end', className }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLElement | null>(null)

  return (
    <DropdownContext.Provider value={{ defaultAlign: align, triggerRef }}>
      <DropdownMenuPrimitive.Root open={open} onOpenChange={setOpen} modal={false}>
        <div className={cn('relative inline-flex', className)}>
          {children}
        </div>
      </DropdownMenuPrimitive.Root>
    </DropdownContext.Provider>
  )
}

interface TriggerProps {
  children: React.ReactNode
  asChild?: boolean
  className?: string
}

function Trigger({ children, asChild = false, className }: TriggerProps) {
  const ctx = useContext(DropdownContext)
  const setTriggerNode = useCallback((node: HTMLElement | null) => {
    ctx.triggerRef.current = node
  }, [ctx.triggerRef])

  return (
    <DropdownMenuPrimitive.Trigger
      asChild={asChild}
      ref={setTriggerNode}
      className={cn(
        'outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/40 focus-visible:ring-offset-2',
        className,
      )}
    >
      {children}
    </DropdownMenuPrimitive.Trigger>
  )
}

interface ContentProps {
  children: React.ReactNode
  align?: DropdownAlign
  className?: string
  width?: number | string
}

function Content({ children, align, className, width }: ContentProps) {
  const ctx = useContext(DropdownContext)
  const prefersReducedMotion = useReducedMotion()
  const contentRef = useRef<HTMLDivElement | null>(null)
  const cleanupBranchRef = useRef<(() => void) | null>(null)

  const setContentNode = useCallback((node: HTMLDivElement | null) => {
    cleanupBranchRef.current?.()
    cleanupBranchRef.current = null
    contentRef.current = node
    if (node && ctx.triggerRef.current) {
      cleanupBranchRef.current = registerDialogFocusBranch(ctx.triggerRef.current, node)
    }
  }, [ctx.triggerRef])

  useEffect(() => () => cleanupBranchRef.current?.(), [])

  const contentStyle = width
    ? {
        width: typeof width === 'number'
          ? width
          : width === 'trigger'
            ? 'var(--radix-dropdown-menu-trigger-width)'
            : width,
      }
    : undefined

  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        ref={setContentNode}
        align={align ?? ctx.defaultAlign}
        sideOffset={6}
        collisionPadding={8}
        avoidCollisions
        className={cn(
          'z-popover min-w-[12rem] overflow-hidden rounded-2xl border border-bdr-subtle bg-surface-1 shadow-elev-3 outline-none ring-1 ring-white/[0.04]',
          className,
        )}
        style={contentStyle}
      >
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: -3 }}
          animate={{ opacity: 1, y: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.12, ease: 'easeOut' }}
        >
          {children}
        </motion.div>
      </DropdownMenuPrimitive.Content>
    </DropdownMenuPrimitive.Portal>
  )
}

interface ItemProps {
  children: React.ReactNode
  onClick?: () => void
  danger?: boolean
  disabled?: boolean
  icon?: React.ReactNode
  className?: string
}

function Item({ children, onClick, danger, disabled, icon, className }: ItemProps) {
  return (
    <DropdownMenuPrimitive.Item
      disabled={disabled}
      onSelect={() => onClick?.()}
      className={cn(
        'flex min-h-11 w-full cursor-default select-none items-center gap-2 px-3 py-2.5 text-sm outline-none',
        'data-[highlighted]:bg-surface-raised-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        danger ? 'text-red-400' : 'text-txt-primary',
        className,
      )}
    >
      {icon && <span aria-hidden="true" className="shrink-0 text-txt-secondary">{icon}</span>}
      {children}
    </DropdownMenuPrimitive.Item>
  )
}

function Separator() {
  return <DropdownMenuPrimitive.Separator className="my-1 h-px bg-bdr-subtle" />
}

Dropdown.Trigger = Trigger
Dropdown.Content = Content
Dropdown.Item = Item
Dropdown.Separator = Separator
