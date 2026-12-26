import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DataTable } from './DataTable'

afterEach(cleanup)

interface PaymentRow {
  id: string
  patient: string
  amount: number
}

const columns = [
  { key: 'patient', header: 'Пациент', sortable: true },
  {
    key: 'amount',
    header: 'Сумма',
    sortable: true,
    render: (row: PaymentRow) => `${row.amount.toLocaleString('ru-RU')} ₸`,
  },
]

const rows: PaymentRow[] = [
  { id: 'p-1', patient: 'Пациент 1', amount: 12500 },
]

describe('DataTable accessibility and dense data presentation', () => {
  it('exposes sorting as a named button and reports the active sort direction', () => {
    const onSort = vi.fn()
    const { rerender } = render(
      <DataTable columns={columns} data={rows} ariaLabel="Реестр оплат" onSort={onSort} />,
    )

    const table = screen.getByRole('table', { name: 'Реестр оплат' })
    expect(screen.getByRole('region', { name: 'Реестр оплат' })).toHaveAttribute('data-dv-data-table')
    const sortButton = screen.getByRole('button', { name: 'Сортировать по столбцу «Сумма»' })
    expect(table).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /Сумма/ })).toHaveAttribute('aria-sort', 'none')

    fireEvent.click(sortButton)
    expect(onSort).toHaveBeenCalledWith('amount')

    rerender(
      <DataTable
        columns={columns}
        data={rows}
        ariaLabel="Реестр оплат"
        sortKey="amount"
        sortDir="desc"
        onSort={onSort}
      />,
    )

    expect(screen.getByRole('columnheader', { name: /Сумма/ })).toHaveAttribute('aria-sort', 'descending')
  })

  it('opens a row from the keyboard but does not hijack nested actions', () => {
    const onRowClick = vi.fn()
    const rowColumns = [
      { key: 'patient', header: 'Пациент' },
      {
        key: 'action',
        header: 'Действие',
        render: () => <button type="button">Принять оплату</button>,
      },
    ]

    render(
      <DataTable
        columns={rowColumns}
        data={rows}
        onRowClick={onRowClick}
        rowKey={(row) => row.id}
      />,
    )

    const row = screen.getByRole('row', { name: 'Открыть строку 1' })
    row.focus()
    fireEvent.keyDown(row, { key: 'Enter' })
    expect(onRowClick).toHaveBeenCalledTimes(1)
    expect(onRowClick).toHaveBeenLastCalledWith(rows[0], 0)

    fireEvent.click(screen.getByRole('button', { name: 'Принять оплату' }))
    expect(onRowClick).toHaveBeenCalledTimes(1)
  })

  it('presents an explicit empty state without breaking table semantics', () => {
    render(<DataTable columns={columns} data={[]} emptyText="Операций за период нет" />)

    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Таблица данных' })).toHaveAttribute('data-dv-data-table')
    expect(screen.getByText('Операций за период нет')).toBeInTheDocument()
  })
})
