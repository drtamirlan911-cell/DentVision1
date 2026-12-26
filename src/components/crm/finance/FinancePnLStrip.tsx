import React from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { TrendingUp, TrendingDown, Wallet, PiggyBank, AlertTriangle } from 'lucide-react'
import { StatCard } from '@/components/ui/ds/StatCard'
import { useTranslation } from 'react-i18next'

interface Props {
  money: (n: number) => string
  revenue: number
  expenses: number
  payroll: number
  profit: number
  debts: number
  loading?: boolean
  error?: boolean
  showPayroll?: boolean
  showProfit?: boolean
}

const stagger = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.04 } } }
const fadeUp = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } }

export function FinancePnLStrip({ money, revenue, expenses, payroll, profit, debts, loading, error, showPayroll = true, showProfit = true }: Props) {
  const { t } = useTranslation()
  const prefersReducedMotion = useReducedMotion()
  return (
    <motion.div
      className={`grid grid-cols-2 ${showPayroll && showProfit ? 'lg:grid-cols-5' : showPayroll || showProfit ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3 mb-5`}
      data-testid="finance-pnl-strip"
      data-loading={loading ? 'true' : 'false'}
      data-error={error ? 'true' : 'false'}
      aria-busy={Boolean(loading)}
      variants={prefersReducedMotion ? undefined : stagger}
      initial={prefersReducedMotion ? false : 'hidden'}
      animate={prefersReducedMotion ? undefined : 'show'}
    >
      <motion.div variants={prefersReducedMotion ? undefined : fadeUp}>
        <StatCard
          label={t('finance.revenue')}
          value={loading ? '…' : error ? '—' : money(revenue)}
          icon={<TrendingUp size={18} />}
        />
      </motion.div>
      <motion.div variants={prefersReducedMotion ? undefined : fadeUp}>
        <StatCard
          label={t('finance.expenses')}
          value={loading ? '…' : error ? '—' : money(expenses)}
          icon={<TrendingDown size={18} />}
        />
      </motion.div>
      {showPayroll && (
        <motion.div variants={prefersReducedMotion ? undefined : fadeUp}>
          <StatCard
            label={t('finance.payroll')}
            value={loading ? '…' : error ? '—' : money(payroll)}
            icon={<Wallet size={18} />}
          />
        </motion.div>
      )}
      {showProfit && (
        <motion.div variants={prefersReducedMotion ? undefined : fadeUp}>
          <StatCard
            label={t('finance.profit')}
            value={loading ? '…' : error ? '—' : money(profit)}
            icon={<PiggyBank size={18} />}
            className={profit < 0 ? 'ring-1 ring-error/30' : profit > 0 ? 'ring-1 ring-success/20' : undefined}
          />
        </motion.div>
      )}
      <motion.div variants={prefersReducedMotion ? undefined : fadeUp} className="col-span-2 lg:col-span-1">
        <StatCard
          label={t('finance.debts')}
          value={loading ? '…' : error ? '—' : money(debts)}
          icon={<AlertTriangle size={18} />}
          className={debts > 0 ? 'ring-1 ring-warning/30' : undefined}
        />
      </motion.div>
    </motion.div>
  )
}
