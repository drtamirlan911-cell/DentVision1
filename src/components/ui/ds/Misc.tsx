import React, { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

interface Tab {
  id: string
  label: string
  icon?: React.ReactNode
  count?: number
}

interface TabsProps {
  tabs: Tab[]
  active: string
  onChange: (id: string) => void
  className?: string
  size?: 'sm' | 'md'
  variant?: 'pill' | 'underline'
  wrap?: boolean
  ariaLabel?: string
}

function Tabs({ tabs, active, onChange, className, size = 'md', variant = 'pill', wrap = false, ariaLabel = 'Разделы — используйте горизонтальную прокрутку' }: TabsProps) {
  const underline = variant === 'underline'
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollHints, setScrollHints] = useState({ left: false, right: false })

  useEffect(() => {
    const element = scrollRef.current
    if (wrap || !element) {
      setScrollHints({ left: false, right: false })
      return
    }

    const updateHints = () => {
      const maxScroll = Math.max(0, element.scrollWidth - element.clientWidth)
      setScrollHints({
        left: element.scrollLeft > 2,
        right: maxScroll - element.scrollLeft > 2,
      })
    }

    updateHints()
    element.addEventListener('scroll', updateHints, { passive: true })
    window.addEventListener('resize', updateHints)
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateHints) : null
    observer?.observe(element)
    if (element.firstElementChild) observer?.observe(element.firstElementChild)

    return () => {
      element.removeEventListener('scroll', updateHints)
      window.removeEventListener('resize', updateHints)
      observer?.disconnect()
    }
  }, [tabs.length, wrap])

  // Keep the route-selected tab visible when a page opens from a deep link
  // or when active state changes outside a direct tab click.
  useEffect(() => {
    if (wrap) return
    const container = scrollRef.current
    if (!container) return

    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth)
    if (maxScroll <= 0) return

    const selected = container.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
    if (!selected) return

    const containerRect = container.getBoundingClientRect()
    const selectedRect = selected.getBoundingClientRect()
    const leftEdge = containerRect.left + (container.scrollLeft > 2 ? 28 : 0)
    // The scroller reserves 28px on the right for its fade/scroll hint.
    const rightEdge = containerRect.right - 28
    let nextScroll = container.scrollLeft

    if (selectedRect.left < leftEdge) {
      nextScroll -= leftEdge - selectedRect.left + 8
    } else if (selectedRect.right > rightEdge) {
      nextScroll += selectedRect.right - rightEdge + 8
    }

    nextScroll = Math.min(maxScroll, Math.max(0, nextScroll))
    if (Math.abs(nextScroll - container.scrollLeft) > 1) {
      container.scrollLeft = nextScroll
    }
  }, [active, tabs.length, wrap])

  return (
    <div className={cn('relative min-w-0', className)}>
      <div
        ref={scrollRef}
        className={cn(
          wrap
            ? 'w-full max-w-full overflow-visible'
            : 'w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain pr-7 scrollbar-none',
          underline && 'border-b border-bdr-subtle',
        )}
      >
        <div
          role="tablist"
          aria-label={ariaLabel}
          className={cn(
            wrap ? 'flex w-full min-w-0 flex-wrap items-center' : 'inline-flex min-w-max items-center',
            underline ? 'gap-0.5 sm:gap-1' : 'gap-1 rounded-xl bg-surface-2 p-1',
          )}
        >
          {tabs.map((tab) => {
            const isActive = active === tab.id

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => onChange(tab.id)}
                onKeyDown={(event) => {
                  const currentIndex = tabs.findIndex((item) => item.id === tab.id)
                  let nextIndex = currentIndex
                  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length
                  else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length
                  else if (event.key === 'Home') nextIndex = 0
                  else if (event.key === 'End') nextIndex = tabs.length - 1
                  else return

                  event.preventDefault()
                  onChange(tabs[nextIndex].id)
                  scrollRef.current
                    ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]
                    ?.focus()
                }}
                className={cn(
                  'relative flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap font-medium transition-[background-color,color,box-shadow] duration-base ease-dv dv-touch-target dv-touch-target--square',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/40 focus-visible:ring-offset-1 focus-visible:ring-offset-surface-0',
                  size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-3 py-2 text-xs sm:px-4 sm:text-sm',
                  underline
                    ? cn(
                        'rounded-t-lg after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:transition-colors after:duration-[180ms]',
                        isActive
                          ? 'text-txt-primary after:bg-dv-gold'
                          : 'text-txt-muted after:bg-transparent hover:text-txt-secondary',
                      )
                    : cn(
                        'rounded-lg',
                        isActive
                          ? 'bg-surface-raised text-dv-gold shadow-sm'
                          : 'text-txt-muted hover:bg-surface-raised hover:text-txt-secondary',
                      ),
                )}
              >
                {tab.icon && <span aria-hidden="true">{tab.icon}</span>}
                {tab.label}
                {tab.count !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-2xs font-bold tabular-nums',
                      isActive ? 'bg-dv-gold/20 text-dv-gold' : 'bg-surface-raised text-txt-muted',
                    )}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {!wrap && scrollHints.left && (
        <span
          aria-hidden="true"
          data-testid="tabs-scroll-hint-left"
          className="pointer-events-none absolute inset-y-0 left-0 z-10 flex w-7 items-center justify-start bg-gradient-to-r from-surface-0 via-surface-0/90 to-transparent pl-1 text-txt-muted lg:hidden"
        >
          <ChevronLeft size={14} />
        </span>
      )}
      {!wrap && scrollHints.right && (
        <span
          aria-hidden="true"
          data-testid="tabs-scroll-hint-right"
          className="pointer-events-none absolute inset-y-0 right-0 z-10 flex w-7 items-center justify-end bg-gradient-to-l from-surface-0 via-surface-0/90 to-transparent pr-1 text-txt-muted lg:hidden"
        >
          <ChevronRight size={14} />
        </span>
      )}
    </div>
  )
}

function Separator({ className, vertical }: { className?: string; vertical?: boolean }) {
  return (
    <div
      className={cn(
        vertical ? 'h-5 w-px bg-bdr-subtle' : 'h-px w-full bg-bdr-subtle',
        className
      )}
    />
  )
}

function Switch({
  checked,
  onCheckedChange,
  label,
  ariaLabel,
  disabled,
  className,
}: {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  label?: string
  ariaLabel?: string
  disabled?: boolean
  className?: string
}) {
  return (
    <div className={cn('flex items-center gap-2', disabled && 'opacity-50', className)}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel || label || 'Переключатель'}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          'relative inline-flex h-10 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-base ease-dv focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/40 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0',
          checked ? 'bg-dv-gold' : 'bg-surface-3 border border-bdr-subtle'
        )}
      >
        <span
          className={cn(
            'inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-base ease-dv',
            checked ? 'translate-x-[23px]' : 'translate-x-[3px]'
          )}
        />
      </button>
      {label && <span className="text-sm text-txt-primary">{label}</span>}
    </div>
  )
}

export { Tabs, Separator, Switch }
