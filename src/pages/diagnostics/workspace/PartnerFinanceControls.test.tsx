import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PartnerFinanceControls } from './PartnerFinanceControls'

function renderFinance(reconciliation = { checkedTransactions: 3, discrepancyCount: 0, discrepancies: [] as Array<{ transactionId: string; code: string; message: string }> }) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })
  const loadLedger = vi.fn(async () => ({
    records: [],
    reconciliation,
  }))
  const loadPeriodCloses = vi.fn(async () => [])
  const closePeriod = vi.fn(async () => ({ success: true }))
  const recordRefund = vi.fn(async () => ({ success: true }))

  const view = render(
    <QueryClientProvider client={queryClient}>
      <PartnerFinanceControls
        cacheKey="partner-finance-test"
        title="Финансы партнёра"
        canManage
        loadLedger={loadLedger}
        loadPeriodCloses={loadPeriodCloses}
        recordRefund={recordRefund}
        closePeriod={closePeriod}
      />
    </QueryClientProvider>,
  )

  return { ...view, closePeriod, loadLedger }
}

describe('PartnerFinanceControls period-close confirmation', () => {
  it('requires an explicit confirmation before posting a period close', async () => {
    const { closePeriod } = renderFinance()

    const openConfirmation = await screen.findByRole('button', { name: /Проверить и закрыть период/i })
    await waitFor(() => expect(openConfirmation).toBeEnabled())

    fireEvent.click(openConfirmation)

    expect(closePeriod).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog', { name: /Подтвердите закрытие финансового периода/i })
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText(/Проверено операций/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/Расхождения/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Подтвердить закрытие/i }))

    await waitFor(() => expect(closePeriod).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Подтвердите закрытие финансового периода/i })).not.toBeInTheDocument())
  })

  it('keeps period close blocked when the reconciliation preview reports discrepancies', async () => {
    const { closePeriod } = renderFinance({
      checkedTransactions: 3,
      discrepancyCount: 1,
      discrepancies: [{ transactionId: 'tx-1', code: 'AMOUNT_MISMATCH', message: 'Суммы не совпадают' }],
    })

    const openConfirmation = await screen.findByRole('button', { name: /Проверить и закрыть период/i })
    await waitFor(() => expect(openConfirmation).toBeDisabled())
    expect(closePeriod).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: /Подтвердите закрытие финансового периода/i })).not.toBeInTheDocument()
  })
})
