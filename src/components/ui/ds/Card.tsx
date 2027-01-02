import React from 'react'
import { cn } from '@/lib/utils'

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  hover?: boolean
  active?: boolean
  /** Opt in when the whole card is a single action and has no competing controls. */
  interactive?: boolean
  padding?: 'none' | 'sm' | 'md' | 'lg' | 'xl'
}

/**
 * `xl` exists for the few surfaces a screen is built around — the card a
 * patient reads their own history in, not the tiles beside it. Generous
 * padding is most of what separates a premium surface from a dense one, but
 * it only reads that way when it is rare: if every card is `xl`, none is.
 */
const paddingMap = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-6',
  xl: 'p-6 sm:p-8',
}

const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({
    className,
    hover = false,
    active = false,
    interactive = false,
    padding = 'md',
    children,
    onClick,
    onKeyDown,
    role,
    tabIndex,
    ...props
  }, ref) => {
    const keyboardInteractive = interactive && typeof onClick === 'function'

    const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
      const target = event.target
      const nestedAction = target instanceof Element
        ? target.closest('a, button, input, select, textarea, [contenteditable="true"], [role="button"]')
        : null
      if (nestedAction && nestedAction !== event.currentTarget) return
      onClick?.(event)
    }

    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      onKeyDown?.(event)
      if (event.defaultPrevented || !keyboardInteractive || event.target !== event.currentTarget) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      event.currentTarget.click()
    }

    return (
      <div
        ref={ref}
        role={role ?? (keyboardInteractive ? 'button' : undefined)}
        tabIndex={tabIndex ?? (keyboardInteractive ? 0 : undefined)}
        onClick={onClick ? handleClick : undefined}
        onKeyDown={keyboardInteractive ? handleKeyDown : onKeyDown}
        className={cn(
          'min-w-0 overflow-hidden rounded-xl border border-bdr-subtle bg-surface-raised shadow-elev-1',
          'transition-[background-color,border-color,box-shadow,transform] duration-base ease-dv',
          hover && 'cursor-pointer hover:bg-surface-raised-hover hover:border-bdr/50 hover:shadow-elev-2 hover:-translate-y-px',
          keyboardInteractive && 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0',
          active && 'border-dv-gold/30 bg-dv-gold/5',
          paddingMap[padding],
          className
        )}
        {...props}
      >
        {children}
      </div>
    )
  }
)

Card.displayName = 'Card'

function CardHeader({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center justify-between gap-2 pb-3', className)} {...props}>
      {children}
    </div>
  )
}

function CardTitle({ className, children, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3 className={cn('text-base font-semibold text-txt-primary', className)} {...props}>
      {children}
    </h3>
  )
}

function CardContent({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('', className)} {...props}>
      {children}
    </div>
  )
}

function CardFooter({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-2 border-t border-bdr-subtle pt-3', className)} {...props}>
      {children}
    </div>
  )
}

export { Card, CardHeader, CardTitle, CardContent, CardFooter }
