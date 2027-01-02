import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  StatCard, PageHeader, GlassCard, Card, Button, Badge, Modal,
  Input, Select, EmptyState, Skeleton, Pagination,
} from '../../components/ui/ds';
import { useToast } from '../../components/ui/ds/Toast';
import { AreaChartComponent, DonutChartComponent } from '../../components/charts';
import * as api from '../../utils/api';
import { PartnerBranchSubscriptionAdminPanel } from '../../components/billing/PartnerBranchSubscriptionAdminPanel';
import { PartnerEconomicsAdminPanel } from './PartnerEconomicsAdminPanel';
import {
  DollarSign, Wallet, ArrowUpDown, AlertTriangle, Check, X, Search, Plus,
  RefreshCw, Shield, Activity, TrendingUp, CreditCard, Eye, Send, Building2,
} from 'lucide-react';

const fd = (d: string) => {
  if (!d) return '—';
  try { return new Date(d).toLocaleDateString('ru-RU'); } catch { return d; }
};

const fmtKzt = (n: number) => (Number(n) || 0).toLocaleString('ru-RU') + ' ₸';

// Каждая из 8 секций вкладки раньше показывала неудачную загрузку как
// EmptyState ("нет транзакций", "нет кошельков"...) — на финансовой вкладке
// это может стоить дороже, чем просто сбить с толку: реальный ноль и
// упавший запрос выглядят одинаково.
function FinanceQueryError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="rounded-xl border border-error/30 bg-error/10 px-4 py-3 text-sm text-txt-primary flex flex-wrap items-center gap-3">
      <span className="flex-1">Не удалось загрузить данные. Показанное может быть неполным.</span>
      <Button size="sm" variant="secondary" onClick={onRetry}>Повторить</Button>
    </div>
  );
}

const TX_PAGE_SIZE = 20;

const TX_TYPE_OPTIONS = [
  { value: '', label: 'Все типы' },
  { value: 'CREDIT', label: 'Приход' },
  { value: 'DEBIT', label: 'Расход' },
  { value: 'COMMISSION', label: 'Комиссия' },
  { value: 'REFUND', label: 'Возврат' },
];

const TX_STATUS_OPTIONS = [
  { value: '', label: 'Все статусы' },
  { value: 'COMPLETED', label: 'Завершена' },
  { value: 'PENDING', label: 'Ожидает' },
  { value: 'FAILED', label: 'Ошибка' },
  { value: 'CANCELLED', label: 'Отменена' },
];

const DISPUTE_STATUS_OPTIONS = [
  { value: '', label: 'Все' },
  { value: 'open', label: 'Открыт' },
  { value: 'review', label: 'На рассмотрении' },
  { value: 'resolved', label: 'Решён' },
  { value: 'rejected', label: 'Отклонён' },
];

const TX_STATUS_BADGE: Record<string, 'success' | 'error' | 'warning' | 'info' | 'default'> = {
  COMPLETED: 'success',
  PENDING: 'warning',
  FAILED: 'error',
  CANCELLED: 'error',
};

const TX_STATUS_LABEL: Record<string, string> = {
  COMPLETED: 'Завершена',
  PENDING: 'Ожидает',
  FAILED: 'Ошибка',
  CANCELLED: 'Отменена',
};

const TX_TYPE_LABEL: Record<string, string> = {
  CREDIT: 'Приход',
  DEBIT: 'Расход',
  COMMISSION: 'Комиссия',
  REFUND: 'Возврат',
};

const DISPUTE_STATUS_BADGE: Record<string, 'success' | 'error' | 'warning' | 'gold'> = {
  open: 'warning',
  review: 'gold',
  resolved: 'success',
  rejected: 'error',
};

const DISPUTE_STATUS_LABEL: Record<string, string> = {
  open: 'Открыт',
  review: 'На рассмотрении',
  resolved: 'Решён',
  rejected: 'Отклонён',
};

type SubTab = 'overview' | 'transactions' | 'wallets' | 'commissions' | 'payouts' | 'disputes' | 'ledger' | 'partner-economics' | 'partner-billing';

const SUB_TABS: { id: SubTab; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Обзор', icon: <Activity size={14} /> },
  { id: 'transactions', label: 'Транзакции', icon: <ArrowUpDown size={14} /> },
  { id: 'wallets', label: 'Кошельки', icon: <Wallet size={14} /> },
  { id: 'commissions', label: 'Комиссии', icon: <TrendingUp size={14} /> },
  { id: 'payouts', label: 'Выплаты', icon: <Send size={14} /> },
  { id: 'disputes', label: 'Споры', icon: <AlertTriangle size={14} /> },
  { id: 'ledger', label: 'Леджер', icon: <Shield size={14} /> },
  { id: 'partner-economics', label: 'Экономика партнёров', icon: <TrendingUp size={14} /> },
  { id: 'partner-billing', label: 'Филиальные подписки', icon: <Building2 size={14} /> },
];

/** Mirrors the `RevenueSource` enum in schema.prisma. */
const REVENUE_SOURCE_LABELS: Record<string, string> = {
  SaaS: 'Подписки клиник',
  SHOP: 'Магазин',
  MARKETPLACE: 'Маркетплейс',
  ACADEMY: 'Академия',
  AI: 'ИИ',
  PARTNER_BRANCH_SUBSCRIPTION: 'Подписки филиалов партнёров',
};

const PAYOUT_STATUS_OPTIONS = [
  { value: 'requested', label: 'Заявлено' },
  { value: 'approved', label: 'Одобрено' },
  { value: 'paid', label: 'Выплачено' },
  { value: 'rejected', label: 'Отклонено' },
];

const PAYOUT_STATUS_BADGE: Record<string, 'success' | 'error' | 'warning' | 'info'> = {
  requested: 'warning',
  approved: 'info',
  paid: 'success',
  rejected: 'error',
};

const PAYOUT_STATUS_LABEL: Record<string, string> = {
  requested: 'Заявлено',
  approved: 'Одобрено',
  paid: 'Выплачено',
  rejected: 'Отклонено',
};

const PAYOUT_OWNER_LABEL: Record<string, string> = {
  LECTURER: 'Лектор',
  SUPPLIER: 'Поставщик',
  CLINIC: 'Клиника',
  PARTNER: 'Партнёр',
  PLATFORM: 'Платформа',
  GATEWAY: 'Шлюз',
};

const WALLET_ICONS: Record<string, typeof DollarSign> = {
  platform: DollarSign,
  seller: CreditCard,
  gateway: Shield,
};

export default function FinanceTab() {
  const toast = useToast();
  const qc = useQueryClient();

  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [txPage, setTxPage] = useState(1);
  const [txType, setTxType] = useState('');
  const [txStatus, setTxStatus] = useState('');
  const [txSearch, setTxSearch] = useState('');
  const [txDateFrom, setTxDateFrom] = useState('');
  const [txDateTo, setTxDateTo] = useState('');

  const [manualModal, setManualModal] = useState(false);
  const [manualForm, setManualForm] = useState({ walletId: '', type: 'CREDIT' as 'CREDIT' | 'DEBIT', amount: '', description: '' });

  const [commModal, setCommModal] = useState(false);
  const [commEdit, setCommEdit] = useState<any>(null);
  // CommissionRule (schema) only has domain/scopeId/percentBps — no name,
  // targetType, or description. `percent` here is a UI convenience
  // (0-100) converted to/from the real percentBps (basis points) at the API boundary.
  const [commForm, setCommForm] = useState({ domain: '', scopeId: '', percent: '' });

  const [disputeDetail, setDisputeDetail] = useState<any>(null);
  const [payoutStatusFilter, setPayoutStatusFilter] = useState('requested');

  // This is a platform finance view. Do not query /api/billing/reports here:
  // that endpoint is intentionally scoped to a single active clinic. The platform
  // view uses platform-level finance APIs below instead.
  const revenueSources = useQuery({
    queryKey: ['finance', 'revenue-by-source'],
    queryFn: () => api.getRevenueBySource(),
    staleTime: 60_000,
  });

  const txParams: Record<string, string> = { page: String(txPage), limit: String(TX_PAGE_SIZE) };
  if (txType) txParams.type = txType;
  if (txStatus) txParams.status = txStatus;
  if (txSearch) txParams.search = txSearch;
  if (txDateFrom) txParams.from = txDateFrom;
  if (txDateTo) txParams.to = txDateTo;

  const transactions = useQuery({
    queryKey: ['finance', 'transactions', txParams],
    queryFn: () => apiFetch('/api/finance/transactions?' + new URLSearchParams(txParams).toString()),
    staleTime: 10_000,
  });

  // Platform overview uses platform-wide sources, never the clinic-only billing report.
  // Counts and commission sums use a bounded sample of the newest 200 transactions.
  const overviewTransactions = useQuery({
    queryKey: ['finance', 'overview-transactions'],
    queryFn: () => apiFetch('/api/finance/transactions?limit=200'),
    staleTime: 30_000,
  });

  const platformWallet = useQuery({
    queryKey: ['finance', 'platform-wallet'],
    queryFn: () => apiFetch('/api/finance/wallets/PLATFORM/system'),
    staleTime: 30_000,
  });

  const wallets = useQuery({
    queryKey: ['finance', 'wallets'],
    queryFn: () => apiFetch('/api/finance/wallets'),
    staleTime: 30_000,
  });

  const commissionRules = useQuery({
    queryKey: ['finance', 'commission-rules'],
    queryFn: () => apiFetch('/api/finance/commission-rules'),
    staleTime: 30_000,
  });

  const disputes = useQuery({
    queryKey: ['finance', 'disputes'],
    queryFn: () => apiFetch('/api/disputes'),
    staleTime: 10_000,
  });

  const payouts = useQuery({
    queryKey: ['finance', 'payouts', payoutStatusFilter],
    queryFn: () => apiFetch('/api/finance/payouts?status=' + payoutStatusFilter),
    staleTime: 10_000,
  });

  const ledgerHealth = useQuery({
    queryKey: ['finance', 'ledger-health'],
    queryFn: () => apiFetch('/api/finance/ledger/health'),
    staleTime: 30_000,
  });

  const createManualTx = useMutation({
    mutationFn: api.createManualTransaction,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['finance', 'transactions'] });
      qc.invalidateQueries({ queryKey: ['finance', 'wallets'] });
      toast.success('Транзакция создана');
      setManualModal(false);
      setManualForm({ walletId: '', type: 'CREDIT', amount: '', description: '' });
    },
    onError: (e: any) => toast.error(e.message || 'Ошибка создания транзакции'),
  });

  // POST /commission-rules upserts by (domain, scopeId) — there is no
  // separate edit-by-id route, so create and edit both go through here.
  const saveCommRule = useMutation({
    mutationFn: (data: { domain: string; scopeId?: string; percentBps: number }) =>
      apiFetch('/api/finance/commission-rules', { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['finance', 'commission-rules'] });
      toast.success(commEdit ? 'Правило обновлено' : 'Правило создано');
      setCommModal(false);
      setCommEdit(null);
      setCommForm({ domain: '', scopeId: '', percent: '' });
    },
    onError: (e: any) => toast.error(e.message || 'Ошибка'),
  });

  const updateDispute = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => apiFetch(`/api/disputes/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['finance', 'disputes'] });
      toast.success('Статус спора обновлён');
      setDisputeDetail(null);
    },
    onError: (e: any) => toast.error(e.message || 'Ошибка'),
  });

  const updatePayout = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => apiFetch(`/api/finance/payouts/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['finance', 'payouts'] });
      qc.invalidateQueries({ queryKey: ['finance', 'wallets'] });
      toast.success('Статус заявки обновлён');
    },
    onError: (e: any) => toast.error(e.message || 'Ошибка'),
  });

  const API_URL: string = (import.meta as any).env?.VITE_API_URL || (window.location.hostname.includes('vercel.app') ? 'https://dentvision-api.onrender.com' : 'http://localhost:3001');

  async function apiFetch(path: string, options: RequestInit = {}): Promise<any> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(options.headers as Record<string, string>) };
    const token = api.getAccessToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${API_URL}${path}`, { ...options, headers, credentials: 'include' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Request failed');
    return data;
  }

  const txData: any = transactions.data || {};
  const txList: any[] = Array.isArray(txData.data) ? txData.data : (Array.isArray(txData) ? txData : []);
  const txTotal: number = txData.total || txList.length;
  const txTotalPages = Math.max(1, Math.ceil(txTotal / TX_PAGE_SIZE));

  const walletRaw: any = wallets.data;
  const walletList: any[] = Array.isArray(walletRaw) ? walletRaw : (walletRaw?.data || []);
  const commRaw: any = commissionRules.data;
  const commList: any[] = Array.isArray(commRaw) ? commRaw : (commRaw?.data || []);
  const disputeRaw: any = disputes.data;
  const disputeList: any[] = Array.isArray(disputeRaw) ? disputeRaw : (disputeRaw?.data || []);
  const payoutRaw: any = payouts.data;
  const payoutList: any[] = Array.isArray(payoutRaw) ? payoutRaw : (payoutRaw?.data || []);
  const ledgerData: any = ledgerHealth.data || {};
  const overviewTxRaw: any = overviewTransactions.data;
  const overviewTxList: any[] = Array.isArray(overviewTxRaw?.data)
    ? overviewTxRaw.data
    : Array.isArray(overviewTxRaw) ? overviewTxRaw : [];
  const platformWalletRaw: any = platformWallet.data;
  const platformWalletData: any = platformWalletRaw?.data || platformWalletRaw || {};
  const totalTransactions = overviewTxList.length;
  const platformBalance = Number(platformWalletData.balance || 0) / 100;
  const totalCommissions = overviewTxList
    .filter((tx: any) => String(tx.type || '').toUpperCase() === 'COMMISSION')
    .reduce((sum: number, tx: any) => sum + Number(tx.amount || 0), 0) / 100;
  const disputesCount = disputeList.filter((d: any) => ['open', 'review'].includes(String(d.status || '').toLowerCase())).length;
  const completedTransactions = overviewTxList.filter((tx: any) => String(tx.status || '').toUpperCase() === 'COMPLETED').length;
  const pendingTransactions = overviewTxList.filter((tx: any) => String(tx.status || '').toUpperCase() === 'PENDING').length;
  const platformRevenue = Number(revenueSources.data?.totalMinor || 0) / 100;

  const dailyTotals = new Map<string, number>();
  for (const tx of overviewTxList) {
    const createdAt = tx.createdAt ? new Date(tx.createdAt) : null;
    if (!createdAt || Number.isNaN(createdAt.getTime())) continue;
    const day = createdAt.toISOString().slice(0, 10);
    dailyTotals.set(day, (dailyTotals.get(day) || 0) + Number(tx.amount || 0) / 100);
  }
  const chartData = Array.from(dailyTotals.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, amount]) => ({ date: fd(date), amount }));

  const txTypeDonutData = (() => {
    const counts: Record<string, number> = {};
    txList.forEach((t: any) => { const k = t.type || 'OTHER'; counts[k] = (counts[k] || 0) + 1; });
    return Object.entries(counts).map(([name, value]) => ({ name: TX_TYPE_LABEL[name] || name, value }));
  })();

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ['finance'] });
  };

  return (
    <div className="mx-auto w-full max-w-[1680px] min-w-0 space-y-5 overflow-x-hidden">
      <PageHeader
        title="Finance Management"
        subtitle="Финансы и биллинг платформы"
        icon={<DollarSign size={20} />}
        actions={
          <Button icon={<RefreshCw size={16} />} variant="ghost" onClick={refreshAll} className="min-h-11">Обновить</Button>
        }
      />

      <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1 sm:grid-cols-3 xl:grid-cols-4">
        {SUB_TABS.map(t => (
          <button key={t.id} onClick={() => setSubTab(t.id)}
            className={`flex min-h-[44px] w-full min-w-0 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-center text-sm font-medium leading-tight transition-colors ${subTab === t.id ? 'bg-surface-1 text-txt-primary shadow-sm' : 'text-txt-muted hover:text-txt-secondary'}`}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {subTab === 'overview' && (
        <div className="space-y-6">
          {(revenueSources.isLoading || overviewTransactions.isLoading || platformWallet.isLoading || transactions.isLoading || wallets.isLoading || commissionRules.isLoading || disputes.isLoading) ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
            </div>
          ) : (revenueSources.isError || overviewTransactions.isError || platformWallet.isError || transactions.isError || wallets.isError || commissionRules.isError || disputes.isError) ? (
            <FinanceQueryError onRetry={() => { void Promise.all([revenueSources.refetch(), overviewTransactions.refetch(), platformWallet.refetch(), transactions.refetch(), wallets.refetch(), commissionRules.refetch(), disputes.refetch()]); }} />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard label="Транзакции (последние 200)" value={totalTransactions} icon={<ArrowUpDown size={18} />} />
              <StatCard label="Баланс платформы" value={fmtKzt(platformBalance)} icon={<Wallet size={18} />} />
              <StatCard label="Комиссии (последние 200)" value={fmtKzt(totalCommissions)} icon={<TrendingUp size={18} />} />
              <StatCard label="Споры" value={disputesCount} icon={<AlertTriangle size={18} />} />
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <GlassCard padding="md" className="lg:col-span-2">
              <h3 className="text-sm font-semibold text-txt-primary mb-4">Сумма транзакций по дням (последние 200)</h3>
              {chartData.length > 0 ? (
                <AreaChartComponent data={chartData} xKey="date" yKey="amount" height={240} formatter={(v: number) => fmtKzt(v)} />
              ) : (
                <div className="flex items-center justify-center h-[240px] text-txt-muted text-sm">Нет данных</div>
              )}
            </GlassCard>
            <GlassCard padding="md">
              <h3 className="text-sm font-semibold text-txt-primary mb-4">По типам</h3>
              {txTypeDonutData.length > 0 ? (
                <DonutChartComponent data={txTypeDonutData} height={240} />
              ) : (
                <div className="flex items-center justify-center h-[240px] text-txt-muted text-sm">Нет данных</div>
              )}
            </GlassCard>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
            <StatCard label="Завершённых транзакций" value={completedTransactions} icon={<Check size={16} />} tone="success" />
            <StatCard label="Ожидающих" value={pendingTransactions} icon={<AlertTriangle size={16} />} tone="warning" />
            <StatCard label="Выручка" value={fmtKzt(platformRevenue)} icon={<DollarSign size={16} />} />
          </div>

          <GlassCard padding="md">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-txt-primary">Выручка по источникам</h3>
              <p className="text-xs text-txt-muted">за последние 30 дней</p>
            </div>
            {revenueSources.isLoading ? (
              <Skeleton className="h-32 rounded-xl" />
            ) : revenueSources.isError ? (
              <FinanceQueryError onRetry={() => revenueSources.refetch()} />
            ) : (revenueSources.data?.rows.length ?? 0) === 0 ? (
              <EmptyState
                icon={<DollarSign size={40} />}
                title="Продаж за период не было"
                description="Отдельно учитываются подписки клиник, филиалов партнёров, маркетплейс, академии и другие источники дохода"
              />
            ) : (
              <div className="space-y-2">
                {revenueSources.data!.rows.map(row => (
                  <div key={row.source} className="flex items-center justify-between gap-4 rounded-xl border border-bdr-subtle bg-white/[0.02] px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-txt-primary">{REVENUE_SOURCE_LABELS[row.source] || row.source}</p>
                      <p className="text-xs text-txt-muted">{row.sales} {row.sales === 1 ? 'продажа' : row.sales < 5 ? 'продажи' : 'продаж'}</p>
                    </div>
                    <p className="text-sm font-bold text-txt-primary whitespace-nowrap">{fmtKzt(Number(row.amountMinor) / 100)}</p>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-4 px-4 pt-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-txt-muted">Итого</p>
                  <p className="text-sm font-bold text-dv-gold whitespace-nowrap">{fmtKzt(Number(revenueSources.data!.totalMinor) / 100)}</p>
                </div>
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {subTab === 'transactions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 justify-end items-end">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-txt-muted" />
              <input value={txSearch} onChange={e => { setTxSearch(e.target.value); setTxPage(1); }} placeholder="Поиск..."
                className="pl-8 pr-3 py-1.5 min-h-11 rounded-lg bg-surface-2 border border-bdr-subtle text-sm text-txt-primary placeholder:text-txt-muted focus:outline-none focus:ring-1 focus:ring-dv-gold/50 w-full sm:w-48" />
            </div>
            <Select value={txType} onChange={e => { setTxType(e.target.value); setTxPage(1); }} options={TX_TYPE_OPTIONS} size="sm" className="w-auto min-w-[130px] min-h-11" />
            <Select value={txStatus} onChange={e => { setTxStatus(e.target.value); setTxPage(1); }} options={TX_STATUS_OPTIONS} size="sm" className="w-auto min-w-[130px] min-h-11" />
            <input type="date" value={txDateFrom} onChange={e => { setTxDateFrom(e.target.value); setTxPage(1); }}
              className="px-3 py-1.5 min-h-11 rounded-lg bg-surface-2 border border-bdr-subtle text-sm text-txt-primary focus:outline-none focus:ring-1 focus:ring-dv-gold/50" />
            <input type="date" value={txDateTo} onChange={e => { setTxDateTo(e.target.value); setTxPage(1); }}
              className="px-3 py-1.5 min-h-11 rounded-lg bg-surface-2 border border-bdr-subtle text-sm text-txt-primary focus:outline-none focus:ring-1 focus:ring-dv-gold/50" />
            <Button icon={<Plus size={16} />} className="min-h-11" onClick={() => setManualModal(true)}>Транзакция</Button>
          </div>

          {transactions.isLoading ? (
            <Skeleton className="h-64 rounded-xl" />
          ) : transactions.isError ? (
            <FinanceQueryError onRetry={() => transactions.refetch()} />
          ) : txList.length === 0 ? (
            <EmptyState icon={<ArrowUpDown size={40} />} title="Нет транзакций" description="Транзакции появятся здесь после создания" />
          ) : (
            <>
              <Card padding="none">
                <div className="overflow-x-auto rounded-xl overscroll-x-contain">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="border-b border-bdr-subtle">
                        {['ID', 'Тип', 'Сумма', 'Статус', 'Описание', 'Дата', ''].map(h => (
                          <th key={h} scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {txList.map((tx: any) => (
                        <tr key={tx.id} className="border-b border-bdr-subtle/50 hover:bg-surface-raised/70 transition-colors">
                          <td className="px-4 py-3">
                            <span className="text-xs text-txt-muted font-mono">{(tx.id || '').slice(0, 8)}...</span>
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={tx.type === 'CREDIT' ? 'success' : tx.type === 'DEBIT' ? 'error' : 'info'} size="sm">
                              {TX_TYPE_LABEL[tx.type] || tx.type}
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`text-sm font-semibold ${tx.type === 'CREDIT' ? 'text-success' : tx.type === 'DEBIT' ? 'text-error' : 'text-txt-primary'}`}>
                              {tx.type === 'CREDIT' ? '+' : '-'}{fmtKzt(Number(tx.amount || 0) / 100)}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={TX_STATUS_BADGE[tx.status] || 'default'} size="sm" dot>
                              {TX_STATUS_LABEL[tx.status] || tx.status}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-sm text-txt-secondary max-w-[200px] truncate">{tx.description || '—'}</td>
                          <td className="px-4 py-3 text-xs text-txt-muted">{fd(tx.createdAt)}</td>
                          <td className="px-4 py-3">
                            <Button aria-label="Подробнее" size="icon-sm" variant="ghost" onClick={() => setDisputeDetail(tx)} title="Подробнее"><Eye size={14} /></Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
              <div className="flex justify-center">
                <Pagination page={txPage} totalPages={txTotalPages} onPageChange={setTxPage} />
              </div>
            </>
          )}
        </div>
      )}

      {subTab === 'wallets' && (
        <div className="space-y-4">
          {wallets.isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-xl" />)}
            </div>
          ) : wallets.isError ? (
            <FinanceQueryError onRetry={() => wallets.refetch()} />
          ) : walletList.length === 0 ? (
            <EmptyState icon={<Wallet size={40} />} title="Нет кошельков" description="Кошельки появятся после создания транзакций" />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {walletList.map((w: any) => {
                const Icon = WALLET_ICONS[(w.type || '').toLowerCase()] || Wallet;
                return (
                  <GlassCard key={w.id || w.type} padding="md">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="p-2 rounded-lg bg-dv-gold/10 text-dv-gold"><Icon size={18} /></div>
                      <div>
                        <p className="text-sm font-semibold text-txt-primary">{w.name || w.type || 'Кошелёк'}</p>
                        <p className="text-xs text-txt-muted">{w.currency || 'KZT'}</p>
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-dv-gold">{fmtKzt(Number(w.balance || 0) / 100)}</p>
                    <div className="mt-2 flex gap-4 text-xs text-txt-muted">
                      <span>Приход: {fmtKzt(Number(w.totalCredit || 0) / 100)}</span>
                      <span>Расход: {fmtKzt(Number(w.totalDebit || 0) / 100)}</span>
                    </div>
                  </GlassCard>
                );
              })}
            </div>
          )}

          {walletList.length > 0 && (
            <Card padding="md">
              <h3 className="text-sm font-semibold text-txt-primary mb-3">Детали кошельков</h3>
              <div className="overflow-x-auto rounded-xl overscroll-x-contain">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-bdr-subtle">
                      {['Кошелёк', 'Тип', 'Баланс', 'Приход', 'Расход', 'Обновлён'].map(h => (
                        <th key={h} scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {walletList.map((w: any) => {
                      const Icon = WALLET_ICONS[(w.type || '').toLowerCase()] || Wallet;
                      return (
                        <tr key={w.id || w.type} className="border-b border-bdr-subtle/50 hover:bg-surface-raised/70 transition-colors">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <Icon size={14} className="text-dv-gold" />
                              <span className="text-sm text-txt-primary">{w.name || w.id || '—'}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant="info" size="sm">{w.type || '—'}</Badge>
                          </td>
                          <td className="px-4 py-3 text-sm font-semibold text-dv-gold">{fmtKzt(Number(w.balance || 0) / 100)}</td>
                          <td className="px-4 py-3 text-sm text-success">{fmtKzt(Number(w.totalCredit || 0) / 100)}</td>
                          <td className="px-4 py-3 text-sm text-error">{fmtKzt(Number(w.totalDebit || 0) / 100)}</td>
                          <td className="px-4 py-3 text-xs text-txt-muted">{fd(w.updatedAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {subTab === 'commissions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-end gap-2">
            <Button icon={<Plus size={16} />} className="min-h-11" onClick={() => { setCommEdit(null); setCommForm({ domain: '', scopeId: '', percent: '' }); setCommModal(true); }}>Правило</Button>
          </div>

          {commissionRules.isLoading ? (
            <Skeleton className="h-48 rounded-xl" />
          ) : commissionRules.isError ? (
            <FinanceQueryError onRetry={() => commissionRules.refetch()} />
          ) : commList.length === 0 ? (
            <EmptyState icon={<TrendingUp size={40} />} title="Нет правил комиссий" description="Создайте первое правило комиссии" action={<Button icon={<Plus size={16} />} onClick={() => { setCommEdit(null); setCommForm({ domain: '', scopeId: '', percent: '' }); setCommModal(true); }}>Создать правило</Button>} />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto rounded-xl overscroll-x-contain">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-bdr-subtle">
                      {['Домен', 'Область (scope)', 'Процент', 'Обновлено', 'Действия'].map(h => (
                        <th key={h} scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {commList.map((rule: any) => (
                      <tr key={rule.id} className="border-b border-bdr-subtle/50 hover:bg-surface-raised/70 transition-colors">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <TrendingUp size={14} className="text-dv-gold" />
                            <span className="text-sm font-semibold text-txt-primary">{rule.domain || '—'}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {rule.scopeId ? (
                            <span className="text-xs text-txt-secondary font-mono">{String(rule.scopeId).slice(0, 12)}…</span>
                          ) : (
                            <Badge variant="info" size="sm">По умолчанию для домена</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="gold" size="sm">{(rule.percentBps / 100).toFixed(2)}%</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-txt-muted">{fd(rule.updatedAt)}</td>
                        <td className="px-4 py-3">
                          <Button aria-label="Редактировать" size="icon-sm" variant="ghost" onClick={() => {
                            setCommEdit(rule);
                            setCommForm({ domain: rule.domain || '', scopeId: rule.scopeId || '', percent: String((rule.percentBps ?? 0) / 100) });
                            setCommModal(true);
                          }} title="Редактировать"><Eye size={14} /></Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {subTab === 'disputes' && (
        <div className="space-y-4">
          {disputes.isLoading ? (
            <Skeleton className="h-64 rounded-xl" />
          ) : disputes.isError ? (
            <FinanceQueryError onRetry={() => disputes.refetch()} />
          ) : disputeList.length === 0 ? (
            <EmptyState icon={<AlertTriangle size={40} />} title="Нет споров" description="Споры появятся здесь после обращений пользователей" />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto rounded-xl overscroll-x-contain">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-bdr-subtle">
                      {['ID', 'Тема', 'Статус', 'Сумма', 'Дата', 'Действия'].map(h => (
                        <th key={h} scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {disputeList.map((d: any) => (
                      <tr key={d.id} className="border-b border-bdr-subtle/50 hover:bg-surface-raised/70 transition-colors">
                        <td className="px-4 py-3">
                          <span className="text-xs text-txt-muted font-mono">{(d.id || '').slice(0, 8)}...</span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm font-semibold text-txt-primary">{d.subject || d.title || d.reason || '—'}</div>
                          {d.description && <div className="text-xs text-txt-muted mt-0.5 max-w-[240px] truncate">{d.description}</div>}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={DISPUTE_STATUS_BADGE[d.status] || 'default'} size="sm" dot>
                            {DISPUTE_STATUS_LABEL[d.status] || d.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-sm text-txt-primary">{d.amount ? fmtKzt(Number(d.amount || 0) / 100) : '—'}</td>
                        <td className="px-4 py-3 text-xs text-txt-muted">{fd(d.createdAt)}</td>
                        <td className="px-4 py-3">
                          <div className="flex gap-1">
                            <Button aria-label="Подробнее" size="icon-sm" variant="ghost" onClick={() => setDisputeDetail(d)} title="Подробнее"><Eye size={14} /></Button>
                            {d.status === 'open' && (
                              <Button aria-label="На рассмотрение" size="icon-sm" variant="outline" onClick={() => updateDispute.mutate({ id: d.id, status: 'review' })} title="На рассмотрение" loading={updateDispute.isPending}>
                                <RefreshCw size={14} />
                              </Button>
                            )}
                            {d.status === 'review' && (
                              <>
                                <Button aria-label="Решить" size="icon-sm" variant="success" onClick={() => updateDispute.mutate({ id: d.id, status: 'resolved' })} title="Решить" loading={updateDispute.isPending}>
                                  <Check size={14} />
                                </Button>
                                <Button aria-label="Отклонить" size="icon-sm" variant="danger" onClick={() => updateDispute.mutate({ id: d.id, status: 'rejected' })} title="Отклонить" loading={updateDispute.isPending}>
                                  <X size={14} />
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {subTab === 'payouts' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Select
              options={PAYOUT_STATUS_OPTIONS}
              value={payoutStatusFilter}
              onChange={(e) => setPayoutStatusFilter(e.target.value)}
              className="max-w-xs"
            />
            <Button aria-label="Обновить" size="icon-sm" variant="ghost" onClick={() => payouts.refetch()} title="Обновить">
              <RefreshCw size={14} />
            </Button>
          </div>
          {payouts.isLoading ? (
            <Skeleton className="h-64 rounded-xl" />
          ) : payouts.isError ? (
            <FinanceQueryError onRetry={() => payouts.refetch()} />
          ) : payoutList.length === 0 ? (
            <EmptyState icon={<Send size={40} />} title="Заявок нет" description="Заявки на выплату от лекторов и поставщиков появятся здесь" />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto rounded-xl overscroll-x-contain">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-bdr-subtle">
                      {['ID', 'Владелец', 'Сумма', 'Статус', 'Дата', 'Действия'].map(h => (
                        <th key={h} scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {payoutList.map((p: any) => (
                      <tr key={p.id} className="border-b border-bdr-subtle/50 hover:bg-surface-raised/70 transition-colors">
                        <td className="px-4 py-3">
                          <span className="text-xs text-txt-muted font-mono">{(p.id || '').slice(0, 8)}...</span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm font-semibold text-txt-primary">{PAYOUT_OWNER_LABEL[p.wallet?.ownerType] || p.wallet?.ownerType || '—'}</div>
                          <div className="text-xs text-txt-muted mt-0.5 font-mono">{p.wallet?.ownerId || '—'}</div>
                        </td>
                        <td className="px-4 py-3 text-sm text-txt-primary">{fmtKzt(Number(p.amount || 0) / 100)}</td>
                        <td className="px-4 py-3">
                          <Badge variant={PAYOUT_STATUS_BADGE[p.status] || 'default'} size="sm" dot>
                            {PAYOUT_STATUS_LABEL[p.status] || p.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-txt-muted">{fd(p.createdAt)}</td>
                        <td className="px-4 py-3">
                          <div className="flex gap-1">
                            {p.status === 'requested' && (
                              <>
                                <Button aria-label="Одобрить" size="icon-sm" variant="success" onClick={() => updatePayout.mutate({ id: p.id, status: 'approved' })} title="Одобрить" loading={updatePayout.isPending}>
                                  <Check size={14} />
                                </Button>
                                <Button aria-label="Отклонить" size="icon-sm" variant="danger" onClick={() => updatePayout.mutate({ id: p.id, status: 'rejected' })} title="Отклонить" loading={updatePayout.isPending}>
                                  <X size={14} />
                                </Button>
                              </>
                            )}
                            {p.status === 'approved' && (
                              <>
                                <Button aria-label="Отметить выплаченным" size="icon-sm" variant="success" onClick={() => updatePayout.mutate({ id: p.id, status: 'paid' })} title="Отметить выплаченным" loading={updatePayout.isPending}>
                                  <DollarSign size={14} />
                                </Button>
                                <Button aria-label="Отклонить" size="icon-sm" variant="danger" onClick={() => updatePayout.mutate({ id: p.id, status: 'rejected' })} title="Отклонить" loading={updatePayout.isPending}>
                                  <X size={14} />
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {subTab === 'ledger' && (
        <div className="space-y-4">
          {ledgerHealth.isLoading ? (
            <Skeleton className="h-48 rounded-xl" />
          ) : ledgerHealth.isError ? (
            <FinanceQueryError onRetry={() => ledgerHealth.refetch()} />
          ) : (
            <>
              <GlassCard padding="md">
                <div className="flex items-center gap-3 mb-4">
                  <div className={`p-2 rounded-lg ${ledgerData.healthy || ledgerData.balanced ? 'bg-success/10 text-success' : 'bg-[#EF4444]/10 text-error'}`}>
                    <Shield size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-txt-primary">Леджер: {ledgerData.healthy || ledgerData.balanced ? 'В норме' : 'Проблемы'}</h3>
                    <p className="text-xs text-txt-muted">{ledgerData.message || (ledgerData.healthy || ledgerData.balanced ? 'Двойная балансировка соблюдена' : 'Обнаружены расхождения')}</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-3 rounded-lg bg-surface-2 border border-bdr-subtle">
                    <p className="text-xs text-txt-muted mb-1">Всего записей</p>
                    <p className="text-lg font-bold text-txt-primary">{ledgerData.totalEntries ?? ledgerData.total ?? '—'}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-surface-2 border border-bdr-subtle">
                    <p className="text-xs text-txt-muted mb-1">Дебет итого</p>
                    <p className="text-lg font-bold text-error">{ledgerData.totalDebit != null ? fmtKzt(ledgerData.totalDebit) : '—'}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-surface-2 border border-bdr-subtle">
                    <p className="text-xs text-txt-muted mb-1">Кредит итого</p>
                    <p className="text-lg font-bold text-success">{ledgerData.totalCredit != null ? fmtKzt(ledgerData.totalCredit) : '—'}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-surface-2 border border-bdr-subtle">
                    <p className="text-xs text-txt-muted mb-1">Разница</p>
                    <p className={`text-lg font-bold ${(ledgerData.difference ?? 0) === 0 ? 'text-success' : 'text-error'}`}>
                      {ledgerData.difference != null ? fmtKzt(ledgerData.difference) : '—'}
                    </p>
                  </div>
                </div>
              </GlassCard>

              {Array.isArray(ledgerData.accounts) && ledgerData.accounts.length > 0 && (
                <Card padding="none">
                  <div className="px-4 py-3 border-b border-bdr-subtle">
                    <h3 className="text-sm font-semibold text-txt-primary">Счета леджера</h3>
                  </div>
                  <div className="overflow-x-auto rounded-xl overscroll-x-contain">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="border-b border-bdr-subtle">
                          {['Счёт', 'Дебет', 'Кредит', 'Баланс'].map(h => (
                            <th key={h} scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {ledgerData.accounts.map((a: any, idx: number) => (
                          <tr key={idx} className="border-b border-bdr-subtle/50 hover:bg-surface-raised/70 transition-colors">
                            <td className="px-4 py-3 text-sm text-txt-primary">{a.name || a.account || '—'}</td>
                            <td className="px-4 py-3 text-sm text-error">{fmtKzt(a.debit || 0)}</td>
                            <td className="px-4 py-3 text-sm text-success">{fmtKzt(a.credit || 0)}</td>
                            <td className="px-4 py-3">
                              <Badge variant={(a.balance ?? 0) >= 0 ? 'success' : 'error'} size="sm">{fmtKzt(a.balance || 0)}</Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}

              {Array.isArray(ledgerData.anomalies) && ledgerData.anomalies.length > 0 && (
                <Card padding="md">
                  <h3 className="text-sm font-semibold text-error mb-3 flex items-center gap-2"><AlertTriangle size={14} /> Аномалии</h3>
                  <div className="space-y-2">
                    {ledgerData.anomalies.map((a: any, idx: number) => (
                      <div key={idx} className="flex items-center gap-2 p-2 rounded-lg bg-error/5 border border-error/20">
                        <AlertTriangle size={14} className="text-error shrink-0" />
                        <span className="text-sm text-txt-secondary">{a.message || a.description || JSON.stringify(a)}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              <div className="flex justify-center">
                <Button icon={<RefreshCw size={16} />} className="min-h-11" variant="ghost" onClick={() => ledgerHealth.refetch()}>Проверить леджер</Button>
              </div>
            </>
          )}
        </div>
      )}

      {subTab === 'partner-economics' && <PartnerEconomicsAdminPanel />}
      {subTab === 'partner-billing' && <PartnerBranchSubscriptionAdminPanel />}

      <Modal open={manualModal} onClose={() => setManualModal(false)} title="Ручная транзакция">
        <form onSubmit={e => {
          e.preventDefault();
          if (!manualForm.walletId.trim()) { toast.warn('Выберите кошелёк'); return; }
          if (!manualForm.amount || Number(manualForm.amount) <= 0) { toast.warn('Укажите сумму'); return; }
          if (!manualForm.description.trim()) { toast.warn('Укажите описание'); return; }
          createManualTx.mutate({
            walletId: manualForm.walletId,
            type: manualForm.type,
            amount: Number(manualForm.amount),
            description: manualForm.description,
          });
        }} className="space-y-4">
          <Select label="Кошелёк *" className="min-h-11" value={manualForm.walletId} onChange={e => setManualForm({ ...manualForm, walletId: e.target.value })}
            options={[{ value: '', label: 'Выберите кошелёк' }, ...walletList.map((w: any) => ({ value: w.id, label: `${w.name || w.type} (${fmtKzt(Number(w.balance || 0) / 100)})` }))]} />
          <Select label="Тип *" className="min-h-11" value={manualForm.type} onChange={e => setManualForm({ ...manualForm, type: e.target.value as 'CREDIT' | 'DEBIT' })}
            options={[{ value: 'CREDIT', label: 'Приход (CREDIT)' }, { value: 'DEBIT', label: 'Расход (DEBIT)' }]} />
          <Input label="Сумма (₸) *" className="min-h-11" type="number" min="0" step="100" value={manualForm.amount} onChange={e => setManualForm({ ...manualForm, amount: e.target.value })} placeholder="0" />
          <Input label="Описание *" className="min-h-11" value={manualForm.description} onChange={e => setManualForm({ ...manualForm, description: e.target.value })} placeholder="Описание транзакции" />
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="submit" className="min-h-11" loading={createManualTx.isPending}>Создать</Button>
            <Button type="button" variant="ghost" onClick={() => setManualModal(false)}>Отмена</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!commModal} onClose={() => { setCommModal(false); setCommEdit(null); }} title={commEdit ? 'Редактировать правило' : 'Новое правило комиссии'}>
        <form onSubmit={e => {
          e.preventDefault();
          if (!commForm.domain.trim()) { toast.warn('Укажите домен'); return; }
          if (!commForm.percent || Number(commForm.percent) <= 0) { toast.warn('Укажите процент'); return; }
          saveCommRule.mutate({
            domain: commForm.domain.trim(),
            scopeId: commForm.scopeId.trim() || undefined,
            percentBps: Math.round(Number(commForm.percent) * 100),
          });
        }} className="space-y-4">
          <Input label="Домен *" className="min-h-11" value={commForm.domain} onChange={e => setCommForm({ ...commForm, domain: e.target.value })} placeholder="diagnostics, shop, academy…" />
          <Input label="Область (scope ID)" className="min-h-11" value={commForm.scopeId} onChange={e => setCommForm({ ...commForm, scopeId: e.target.value })} placeholder="Пусто — правило по умолчанию для всего домена" />
          <Input label="Процент (%) *" className="min-h-11" type="number" step="0.01" min="0" max="100" value={commForm.percent} onChange={e => setCommForm({ ...commForm, percent: e.target.value })} placeholder="5.00" />
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="submit" className="min-h-11" loading={saveCommRule.isPending}>{commEdit ? 'Сохранить' : 'Создать'}</Button>
            <Button type="button" variant="ghost" onClick={() => { setCommModal(false); setCommEdit(null); }}>Отмена</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!disputeDetail} onClose={() => setDisputeDetail(null)} title="Детали" size="lg">
        {disputeDetail && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-txt-muted mb-1">ID</p>
                <p className="text-sm font-mono text-txt-primary">{disputeDetail.id || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-txt-muted mb-1">Статус</p>
                <Badge variant={TX_STATUS_BADGE[disputeDetail.status] || DISPUTE_STATUS_BADGE[disputeDetail.status] || 'default'} size="md" dot>
                  {TX_STATUS_LABEL[disputeDetail.status] || DISPUTE_STATUS_LABEL[disputeDetail.status] || disputeDetail.status}
                </Badge>
              </div>
              <div>
                <p className="text-xs text-txt-muted mb-1">Тип</p>
                <p className="text-sm text-txt-primary">{TX_TYPE_LABEL[disputeDetail.type] || disputeDetail.type || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-txt-muted mb-1">Сумма</p>
                <p className="text-sm font-semibold text-dv-gold">{disputeDetail.amount ? fmtKzt(disputeDetail.amount) : '—'}</p>
              </div>
              <div>
                <p className="text-xs text-txt-muted mb-1">Создано</p>
                <p className="text-sm text-txt-secondary">{fd(disputeDetail.createdAt)}</p>
              </div>
              <div>
                <p className="text-xs text-txt-muted mb-1">Обновлено</p>
                <p className="text-sm text-txt-secondary">{fd(disputeDetail.updatedAt)}</p>
              </div>
            </div>
            {(disputeDetail.description || disputeDetail.subject || disputeDetail.title || disputeDetail.reason) && (
              <div>
                <p className="text-xs text-txt-muted mb-1">Описание</p>
                <p className="text-sm text-txt-secondary">{disputeDetail.description || disputeDetail.subject || disputeDetail.title || disputeDetail.reason}</p>
              </div>
            )}
            {Array.isArray(disputeDetail.supplierResponses) && disputeDetail.supplierResponses.length > 0 && (
              <section className="space-y-3 rounded-xl border border-bdr-subtle bg-surface-1 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-txt-primary">Ответы поставщиков</p>
                    <p className="text-xs text-txt-muted">Материалы для рассмотрения платформой · сами по себе не выполняют возврат</p>
                  </div>
                  <Badge size="sm">{disputeDetail.supplierResponses.length}</Badge>
                </div>
                {disputeDetail.supplierResponses.map((response: any) => (
                  <article key={response.id} className="rounded-lg border border-bdr-subtle bg-surface-2 p-3 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-txt-primary">{response.supplier?.name || 'Поставщик'}</p>
                        <p className="text-xs text-txt-muted">
                          {response.responseType === 'ACKNOWLEDGE_RETURN_REQUEST' ? 'Подтвердил получение претензии' : 'Оспаривает претензию'}
                        </p>
                      </div>
                      <span className="text-xs text-txt-muted">{fd(response.createdAt)}</span>
                    </div>
                    <p className="text-sm text-txt-secondary whitespace-pre-wrap break-words">{response.note}</p>
                    <p className="text-[11px] text-txt-muted">Участник: {response.actorUserId || '—'} · {response.supplier?.status || 'Статус не указан'}</p>
                  </article>
                ))}
              </section>
            )}
            {disputeDetail.walletId && (
              <div>
                <p className="text-xs text-txt-muted mb-1">Кошелёк</p>
                <p className="text-sm text-txt-secondary font-mono">{disputeDetail.walletId}</p>
              </div>
            )}
            {disputeDetail.refType && (
              <div>
                <p className="text-xs text-txt-muted mb-1">Ссылка</p>
                <p className="text-sm text-txt-secondary">{disputeDetail.refType}{disputeDetail.refId ? ` / ${disputeDetail.refId}` : ''}</p>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setDisputeDetail(null)}>Закрыть</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
