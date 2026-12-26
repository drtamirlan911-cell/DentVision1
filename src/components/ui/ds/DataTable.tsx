import React from 'react'
import { cn } from '@/lib/utils'
import { ChevronUp, ChevronDown, ChevronsUpDown } from 'lucide-react'

export interface Column<T> {
  key: string
  header: string
  sortable?: boolean
  className?: string
  render?: (row: T, index: number) => React.ReactNode
}

interface DataTableProps<T> {
  columns: Column<T>[]
  data: T[]
  sortKey?: string
  sortDir?: 'asc' | 'desc'
  onSort?: (key: string) => void
  rowKey?: (row: T, index: number) => string | number
  onRowClick?: (row: T, index: number) => void
  emptyText?: string
  className?: string
  compact?: boolean
  ariaLabel?: string
}

export function DataTable<T extends Record<string, any>>({
  columns,
  data,
  sortKey,
  sortDir = 'asc',
  onSort,
  rowKey,
  onRowClick,
  emptyText = 'Нет данных',
  className,
  compact = false,
  ariaLabel = 'Таблица данных',
}: DataTableProps<T>) {
  const pyClass = compact ? 'py-2.5' : 'py-3.5'

  const handleRowClick = (event: React.MouseEvent<HTMLTableRowElement>, row: T, index: number) => {
    const target = event.target
    if (target instanceof Element && target.closest('a, button, input, select, textarea, [contenteditable="true"]')) return
    onRowClick?.(row, index)
  }

  const handleRowKeyDown = (event: React.KeyboardEvent<HTMLTableRowElement>, row: T, index: number) => {
    if (event.target !== event.currentTarget) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    onRowClick?.(row, index)
  }

  return (
    <div
      role="region"
      aria-label={ariaLabel}
      tabIndex={0}
      data-dv-data-table
      className={cn(
        'w-full min-w-0 overflow-x-auto overscroll-x-contain rounded-2xl border border-bdr-subtle bg-surface-raised shadow-elev-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50',
        className
      )}
    >
      <table aria-label={ariaLabel} className="w-full min-w-full border-separate border-spacing-0 text-left text-sm">
        <thead>
          <tr className="border-b border-bdr-subtle">
            {columns.map((col) => {
              const isSorted = sortKey === col.key
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={col.sortable ? (isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
                  className={cn(
                    'sticky top-0 z-[1] border-b border-bdr-subtle bg-surface-2/95 px-4 text-left text-[10px] font-semibold uppercase tracking-[0.12em] text-txt-secondary whitespace-nowrap backdrop-blur-sm',
                    pyClass,
                    col.className
                  )}
                >
                  {col.sortable ? (
                    <button
                      type="button"
                      onClick={() => onSort?.(col.key)}
                      aria-label={`Сортировать по столбцу «${col.header}»`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-md text-left transition-colors hover:text-txt-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50"
                    >
                      <span>{col.header}</span>
                      <span aria-hidden="true" className="text-txt-muted">
                        {isSorted
                          ? sortDir === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                          : <ChevronsUpDown size={14} />}
                      </span>
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {data.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-12 text-center text-sm font-medium text-txt-secondary">
                {emptyText}
              </td>
            </tr>
          ) : (
            data.map((row, idx) => (
              <tr
                key={rowKey ? rowKey(row, idx) : idx}
                onClick={onRowClick ? (event) => handleRowClick(event, row, idx) : undefined}
                onKeyDown={onRowClick ? (event) => handleRowKeyDown(event, row, idx) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                aria-label={onRowClick ? `Открыть строку ${idx + 1}` : undefined}
                className={cn(
                  'group transition-colors duration-fast odd:bg-surface-2/25 hover:bg-surface-raised-hover',
                  onRowClick && 'cursor-pointer focus-visible:outline-none focus-visible:bg-surface-raised-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-dv-gold/50'
                )}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      'border-b border-bdr-subtle/70 px-4 text-sm text-txt-primary align-middle last:border-b-0 group-last:border-b-0',
                      'first:pl-5 last:pr-5 [overflow-wrap:anywhere]',
                      pyClass,
                      col.className
                    )}
                  >
                    {col.render ? col.render(row, idx) : row[col.key]}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
