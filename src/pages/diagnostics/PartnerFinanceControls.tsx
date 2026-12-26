import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Archive, ArrowDownLeft, ArrowUpRight, RefreshCw, ShieldCheck } from 'lucide-react';

import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { QueryError } from '@/components/ui/ds/QueryError';
import { Skeleton } from '@/components/ui/ds/Skeleton';
import { useToast } from '@/components/ui/ds/Toast';
import { StatCard } from '@/components/ui/ds/StatCard';

export interface PartnerFinanceRefundPayload {
  operationId: string;
  amount: string;
  reason: string;
  externalReference: string;
  idempotencyKey: string;
}
export interface PartnerFinancePeriodPayload {
  periodStart: string;
  periodEnd: string;
  branchId?: string | null;
}

interface PartnerFinanceRecord {
  id: string;
  type: 'partner_economics' | 'partner_refund' | string;
  amountMinor: string;
  operationId: string | null;
  meta?: Record<string, unknown> | null;
  createdAt: string;
}
interface PartnerFinanceClose {
  id: string;
  vertical: string;
  partnerId: string;
  scopeKey: string;
  branchId: string | null;
  periodStart: string;
  periodEnd: string;
  grossMinor: string;
  refundMinor: string;
  commissionMinor: string;
  partnerNetMinor: string;
  payoutMinor: string;
  reservedPayoutMinor: string;
  reservedPayoutCount: number;
  transactionCount: number;
  refundCount: number;
  payoutCount: number;
  discrepancyCount: number;
  snapshotHash: string;
  hashValid: boolean;
  closedAt: string;
}
interface PartnerFinanceLedgerData {
  scope: { partnerId: string; branchId?: string | null; kind?: string };
  period: { from: string | null; to: string | null };
  records: PartnerFinanceRecord[];
  reconciliation: {
    checkedTransactions: number;
    checkedPayments: number;
    checkedPayouts: number;
    payoutMinor: string;
    commissionGrossMinor: string;
    commissionReversedMinor: string;
    commissionNetMinor: string;
    partnerNetGrossMinor: string;
    partnerNetReversedMinor: string;
    partnerNetAfterRefundMinor: string;
    discrepancies: Array<{ transactionId: string; code: string; message: string }>;
    discrepancyCount: number;
    ledgerGrossMinor: string;
    refundsMinor: string;
  };
  branchBreakdown?: Array<{
    branchId: string | null;
    grossMinor: string;
    refundMinor: string;
    commissionMinor: string;
    commissionReversedMinor: string;
    partnerNetMinor: string;
    partnerNetReversedMinor: string;
    operationCount: number;
    refundCount: number;
  }>;
}

const EMPTY_PARTNER_FINANCE_CLOSES: PartnerFinanceClose[] = [];
const EMPTY_PARTNER_FINANCE_BRANCH_ROWS: NonNullable<PartnerFinanceLedgerData['branchBreakdown']> = [];

interface PartnerFinanceDateRange {
  from: string;
  to: string;
}

function defaultPartnerFinanceDates(): { fromDate: string; toDate: string } {
  const today = new Date();
  const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1));
  return {
    fromDate: from.toISOString().slice(0, 10),
    toDate: today.toISOString().slice(0, 10),
  };
}

function toUtcDateRange(fromDate: string, toDate: string): PartnerFinanceDateRange | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) return null;
  const from = new Date(`${fromDate}T00:00:00.000Z`);
  const parts = toDate.split('-').map(Number);
  const toExclusive = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 1));
  if (Number.isNaN(from.getTime()) || Number.isNaN(toExclusive.getTime()) || from >= toExclusive) return null;
  return { from: from.toISOString(), to: toExclusive.toISOString() };
}

interface Props {
  cacheKey: string;
  title: string;
  canManage: boolean;
  loadLedger: (branchId?: string | null, period?: PartnerFinanceDateRange) => Promise<PartnerFinanceLedgerData>;
  loadPeriodCloses: (branchId?: string | null) => Promise<PartnerFinanceClose[]>;
  recordRefund: (payload: PartnerFinanceRefundPayload) => Promise<unknown>;
  closePeriod: (payload: PartnerFinancePeriodPayload) => Promise<PartnerFinanceClose>;
  branchId?: string | null;
}

function formatMinor(value: string | bigint | number | null | undefined): string {
  let minor: bigint;
  try { minor = BigInt(String(value ?? '0')); } catch { minor = 0n; }
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = (absolute / 100n).toLocaleString('ru-RU');
  const fraction = String(absolute % 100n).padStart(2, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `,${fraction}` : ''} ₸`;
}
function minorTextToTenge(value: string): string | null {
  const raw = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ''] = raw.split('.');
  try {
    const minor = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
    return minor > 0n ? raw : null;
  } catch { return null; }
}
function previousMonthValue(): string {
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, '0')}`;
}
function monthBounds(value: string): { periodStart: string; periodEnd: string } | null {
  if (!/^\d{4}-\d{2}$/.test(value)) return null;
  const [year, month] = value.split('-').map(Number);
  if (month < 1 || month > 12) return null;
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));
  return { periodStart: start.toISOString(), periodEnd: end.toISOString() };
}
function transactionLabel(type: string): string {
  if (type === 'partner_economics') return 'Начисление по операции';
  if (type === 'partner_refund') return 'Возврат / сторно';
  return type;
}
function shortHash(value: string): string {
  return value ? `${value.slice(0, 10)}…${value.slice(-6)}` : '—';
}

export function PartnerFinanceControls({
  cacheKey,
  title,
  canManage,
  loadLedger,
  loadPeriodCloses,
  recordRefund,
  closePeriod,
  branchId,
}: Props) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const initialLedgerDates = defaultPartnerFinanceDates();
  const [fromDate, setFromDate] = useState(initialLedgerDates.fromDate);
  const [toDate, setToDate] = useState(initialLedgerDates.toDate);
  const ledgerPeriod = useMemo(() => toUtcDateRange(fromDate, toDate), [fromDate, toDate]);
  const [periodMonth, setPeriodMonth] = useState(previousMonthValue);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('__all__');
  const [refundIdempotencyKey, setRefundIdempotencyKey] = useState(() => crypto.randomUUID());
  const [branchOptions, setBranchOptions] = useState<Array<{ branchId: string }>>([]);
  const [refundOperation, setRefundOperation] = useState<PartnerFinanceRecord | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [externalReference, setExternalReference] = useState('');

  useEffect(() => {
    setSelectedBranchId('__all__');
    setBranchOptions([]);
    setRefundOperation(null);
    setRefundAmount('');
    setRefundReason('');
    setExternalReference('');
    setRefundIdempotencyKey(crypto.randomUUID());
  }, [cacheKey, branchId]);

  const requestedBranchId = branchId || (selectedBranchId === '__all__' ? undefined : selectedBranchId || undefined);
  const ledgerQuery = useQuery({
    queryKey: ['partner-finance-ledger', cacheKey, requestedBranchId || 'all', fromDate, toDate],
    queryFn: () => ledgerPeriod ? loadLedger(requestedBranchId, ledgerPeriod) : Promise.reject(new Error('Выберите корректный период')),
    enabled: Boolean(ledgerPeriod),
    refetchInterval: 60_000,
  });
  const closesQuery = useQuery({
    queryKey: ['partner-finance-period-closes', cacheKey, requestedBranchId || 'all'],
    queryFn: () => loadPeriodCloses(requestedBranchId),
  });
  const closeBounds = useMemo(() => monthBounds(periodMonth), [periodMonth]);
  const closePreviewQuery = useQuery({
    queryKey: ['partner-finance-close-preview', cacheKey, requestedBranchId || 'all', periodMonth],
    queryFn: () => closeBounds
      ? loadLedger(requestedBranchId, { from: closeBounds.periodStart, to: closeBounds.periodEnd })
      : Promise.reject(new Error('Выберите корректный календарный месяц')),
    enabled: Boolean(canManage && closeBounds),
  });
  const ledger = ledgerQuery.data;
  const closes = closesQuery.data ?? EMPTY_PARTNER_FINANCE_CLOSES;
  const effectiveBranchId = branchId || (selectedBranchId === '__all__' ? null : selectedBranchId || ledger?.scope.branchId || null);
  const reconciliation = ledger?.reconciliation;
  const discrepancies = reconciliation?.discrepancies || [];
  const branchRows = ledger?.branchBreakdown ?? EMPTY_PARTNER_FINANCE_BRANCH_ROWS;
  useEffect(() => {
    const options = branchRows.filter((row) => row.branchId).map((row) => ({ branchId: row.branchId! }));
    if (options.length) setBranchOptions(options);
  }, [branchRows]);
  const hasVariance = (reconciliation?.discrepancyCount || discrepancies.length) > 0;
  const closeDiscrepancyCount = closePreviewQuery.data?.reconciliation?.discrepancyCount ?? closePreviewQuery.data?.reconciliation?.discrepancies.length ?? 0;

  const refundAmountTenge = minorTextToTenge(refundAmount);
  const refundMutation = useMutation({
    mutationFn: () => {
      if (!refundOperation?.operationId || !refundAmountTenge) throw new Error('Укажите операцию и положительную сумму возврата');
      return recordRefund({
        operationId: refundOperation.operationId,
        amount: refundAmountTenge,
        reason: refundReason.trim(),
        externalReference: externalReference.trim(),
        idempotencyKey: refundIdempotencyKey,
      });
    },
    onSuccess: () => {
      toast.success('Возврат отражён в финансовом ledger');
      setRefundOperation(null);
      setRefundAmount('');
      setRefundReason('');
      setExternalReference('');
      setRefundIdempotencyKey(crypto.randomUUID());
      queryClient.invalidateQueries({ queryKey: ['partner-finance-ledger', cacheKey] });
      queryClient.invalidateQueries({ queryKey: ['partner-finance-period-closes', cacheKey] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const closeMutation = useMutation({
    mutationFn: () => {
      if (!closeBounds) throw new Error('Выберите корректный календарный месяц');
      return closePeriod({ ...closeBounds, branchId: effectiveBranchId });
    },
    onSuccess: () => {
      toast.success('Финансовый период закрыт и зафиксирован');
      queryClient.invalidateQueries({ queryKey: ['partner-finance-ledger', cacheKey] });
      queryClient.invalidateQueries({ queryKey: ['partner-finance-period-closes', cacheKey] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const closedPeriods = useMemo(() => new Set(
    closes.map((close) => `${new Date(close.periodStart).toISOString().slice(0, 7)}:${close.scopeKey}`),
  ), [closes]);
  const closeMonthKey = `${periodMonth}:${effectiveBranchId || 'ORG'}`;
  const alreadyClosed = closedPeriods.has(closeMonthKey);

  if (!ledgerPeriod) return (
    <Card padding="md" className="space-y-3">
      <h3 className="text-sm font-semibold text-txt-primary">Период финансового журнала</h3>
      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1 text-[11px] text-txt-muted">С даты
          <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="block min-h-9 rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-xs text-txt-primary" />
        </label>
        <label className="space-y-1 text-[11px] text-txt-muted">По дату включительно
          <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="block min-h-9 rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-xs text-txt-primary" />
        </label>
      </div>
      <p className="text-xs text-error">Укажите корректный диапазон дат. Начало периода должно быть не позже его окончания.</p>
    </Card>
  );
  if (ledgerQuery.isPending) return <Card padding="lg"><Skeleton className="h-56" /></Card>;
  if (ledgerQuery.isError || !ledger || !reconciliation) {
    return <QueryError what="финансовый ledger партнёра" onRetry={() => ledgerQuery.refetch()} />;
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-txt-primary">{title}</h2>
          <p className="mt-1 text-xs text-txt-muted">
            {effectiveBranchId ? 'Филиальный финансовый контекст' : 'Организационный ledger'} · {reconciliation.checkedTransactions} проводок · {reconciliation.checkedPayments} связанных платежей · {fromDate} — {toDate}
          </p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="space-y-1 text-[11px] text-txt-muted">С даты
              <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="block min-h-9 rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-xs text-txt-primary" />
            </label>
            <label className="space-y-1 text-[11px] text-txt-muted">По дату включительно
              <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="block min-h-9 rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-xs text-txt-primary" />
            </label>
            {!ledgerPeriod && <p className="text-xs text-error">Некорректные границы периода</p>}
          </div>
          {!branchId && branchOptions.length > 0 && (
            <label className="mt-2 inline-flex flex-wrap items-center gap-2 text-xs text-txt-muted">
              Аналитика:
              <select value={selectedBranchId} onChange={(event) => setSelectedBranchId(event.target.value)}
                className="min-h-9 rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-xs text-txt-primary">
                <option value="__all__">Вся организация</option>
                {branchOptions.map((row) => (
                  <option key={row.branchId} value={row.branchId}>Филиал {row.branchId.slice(0, 12)}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        <Button size="sm" variant="secondary" onClick={() => {
          ledgerQuery.refetch();
          closesQuery.refetch();
        }} loading={ledgerQuery.isFetching || closesQuery.isFetching} icon={<RefreshCw size={14} />}>
          Обновить
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-6">
        <StatCard label="Начисленный оборот" value={formatMinor(reconciliation.ledgerGrossMinor)} icon={<ArrowUpRight size={16} />} />
        <StatCard label="Возвраты и сторно" value={formatMinor(reconciliation.refundsMinor)} icon={<ArrowDownLeft size={16} />} tone="warning" />
        <StatCard
          label="Комиссия net"
          value={formatMinor(reconciliation.commissionNetMinor)}
          hint={`Начислено ${formatMinor(reconciliation.commissionGrossMinor)} · сторно ${formatMinor(reconciliation.commissionReversedMinor)}`}
          icon={<ShieldCheck size={16} />}
        />
        <StatCard
          label="Доля партнёра после возвратов"
          value={formatMinor(reconciliation.partnerNetAfterRefundMinor)}
          hint={`Начислено ${formatMinor(reconciliation.partnerNetGrossMinor)} · сторно ${formatMinor(reconciliation.partnerNetReversedMinor)}`}
          icon={<ArrowDownLeft size={16} />}
          tone="success"
        />
        <StatCard
          label="Выплачено"
          value={formatMinor(reconciliation.payoutMinor)}
          hint={`${reconciliation.checkedPayouts} заявок`}
          icon={<ArrowUpRight size={16} />}
        />
        <StatCard
          label="Контроль ledger"
          value={reconciliation.discrepancyCount}
          hint={hasVariance ? 'Найдены расхождения' : 'Проводки согласованы'}
          icon={<ShieldCheck size={16} />}
          tone={hasVariance ? 'warning' : 'success'}
        />
      </div>

      {branchRows.length > 0 && (
        <Card padding="md" className="space-y-3">
          <h3 className="text-sm font-semibold text-txt-primary">Финансовая аналитика по филиалам</h3>
          <div role="region" aria-label="Финансовая аналитика по филиалам" tabIndex={0} className="overflow-x-auto rounded-xl overscroll-x-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50">
            <table aria-label="Сверка финансов по филиалам" className="w-full min-w-[680px] border-separate border-spacing-0 text-left text-xs">
              <thead><tr className="border-b border-bdr-subtle text-txt-muted">
                <th scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 py-3 pr-3 text-left text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">Филиал</th>
                <th scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 py-3 pr-3 text-right text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">Оборот</th>
                <th scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 py-3 pr-3 text-right text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">Возвраты</th>
                <th scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 py-3 pr-3 text-right text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">Комиссия net</th>
                <th scope="col" className="sticky top-0 z-[1] whitespace-nowrap border-b border-bdr-subtle bg-surface-1/95 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.055em] text-txt-secondary backdrop-blur-sm">Доля партнёра net</th>
              </tr></thead>
              <tbody>
                {branchRows.map((row) => (
                  <tr key={row.branchId || 'unassigned'} className="border-b border-bdr-subtle last:border-0 transition-colors hover:bg-surface-raised/70">
                    <td className="py-2 pr-3 text-txt-primary">{row.branchId || 'Без привязки к филиалу'}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-txt-primary">{formatMinor(row.grossMinor)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-txt-primary">{formatMinor(row.refundMinor)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-txt-primary">{formatMinor(BigInt(row.commissionMinor) - BigInt(row.commissionReversedMinor))}</td>
                    <td className="py-2 text-right tabular-nums text-txt-primary">{formatMinor(BigInt(row.partnerNetMinor) - BigInt(row.partnerNetReversedMinor))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {discrepancies.length > 0 && (
        <Card padding="md" className="space-y-2">
          <div className="flex items-center gap-2"><AlertTriangle size={16} /><h3 className="text-sm font-semibold text-txt-primary">Расхождения финансовой сверки</h3></div>
          {discrepancies.slice(0, 30).map((item, index) => (
            <div key={`${item.transactionId}:${item.code}:${index}`} className="rounded-lg border border-bdr-subtle p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="warning">{item.code}</Badge>
                <span className="font-mono text-[10px] text-txt-muted">{shortHash(item.transactionId)}</span>
              </div>
              <p className="mt-1 text-xs text-txt-secondary">{item.message}</p>
            </div>
          ))}
        </Card>
      )}

      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-txt-primary">Операции ledger</h3>
          <Badge variant="outline">{ledger.records.length}</Badge>
        </div>
        {ledger.records.length === 0 ? <p className="py-5 text-center text-xs text-txt-muted">За выбранный период проводок нет.</p> : (
          <div className="divide-y divide-bdr-subtle">
            {ledger.records.slice().reverse().map((record) => (
              <div key={record.id} className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-txt-primary">{transactionLabel(record.type)}</p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-txt-muted">{record.operationId || record.id}</p>
                  <p className="mt-0.5 text-[10px] text-txt-muted">{new Date(record.createdAt).toLocaleString('ru-RU')}</p>
                </div>
                <Badge variant={record.type === 'partner_refund' ? 'warning' : 'outline'}>{record.type === 'partner_refund' ? 'Сторно' : 'Начисление'}</Badge>
                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <strong className="text-sm tabular-nums text-txt-primary">{record.type === 'partner_refund' ? '−' : '+'}{formatMinor(record.amountMinor)}</strong>
                  {canManage && record.type === 'partner_economics' && record.operationId && (
                    <Button size="xs" variant="secondary" onClick={() => {
                      setRefundOperation(record);
                      setRefundIdempotencyKey(crypto.randomUUID());
                      setRefundAmount(formatMinor(record.amountMinor).replace(' ₸', '').replace(/\s/g, '').replace(',', '.'));
                    }}>Возврат</Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {canManage && refundOperation && (
        <Card padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-txt-primary">Оформить возврат по операции</h3>
            <Button size="xs" variant="ghost" onClick={() => { setRefundOperation(null); setRefundIdempotencyKey(crypto.randomUUID()); }}>Отмена</Button>
          </div>
          <p className="text-xs text-txt-muted">Операция {refundOperation.operationId}. Сервис пропорционально сторнирует долю партнёра и комиссию, исходную продажу не изменяет. Фактическое перечисление клиенту выполняется через платёжный канал отдельно — здесь фиксируется подтверждённое бухгалтерское отражение возврата.</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-txt-muted">
              Сумма возврата, ₸
              <input value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} inputMode="decimal" className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
            <label className="space-y-1 text-xs text-txt-muted">
              Внешний номер документа/транзакции
              <input value={externalReference} onChange={(event) => setExternalReference(event.target.value)} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
          </div>
          <label className="block space-y-1 text-xs text-txt-muted">
            Основание возврата
            <textarea value={refundReason} onChange={(event) => setRefundReason(event.target.value)} rows={2} className="w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary" />
          </label>
          <Button size="sm" loading={refundMutation.isPending} disabled={refundMutation.isPending || !refundAmountTenge || refundReason.trim().length < 8 || externalReference.trim().length < 4} onClick={() => refundMutation.mutate()}>
            Провести бухгалтерское сторно
          </Button>
        </Card>
      )}

      {canManage && (
        <Card padding="md" className="space-y-3">
          <div className="flex items-center gap-2"><Archive size={16} /><h3 className="text-sm font-semibold text-txt-primary">Закрытие финансового периода</h3></div>
          <p className="text-xs text-txt-muted">Закрывается полный календарный месяц UTC. Снимок и его SHA-256 фиксируются в базе; повторное закрытие вернёт существующий снимок без перезаписи.</p>
          {closePreviewQuery.isError && <p className="text-xs text-error">Не удалось предварительно сверить выбранный месяц. Закрытие заблокировано до успешной проверки.</p>}
          {closePreviewQuery.data && <p className="text-xs text-txt-muted">Предварительная сверка выбранного месяца: {closePreviewQuery.data.reconciliation.checkedTransactions} операций, расхождений: {closeDiscrepancyCount}.</p>}
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-xs text-txt-muted">Месяц
              <input type="month" value={periodMonth} onChange={(event) => setPeriodMonth(event.target.value)} className="block min-h-10 rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
            <Button size="sm" loading={closeMutation.isPending || closePreviewQuery.isFetching} disabled={closeMutation.isPending || closePreviewQuery.isFetching || closePreviewQuery.isError || closeDiscrepancyCount > 0 || alreadyClosed || !closeBounds} onClick={() => closeMutation.mutate()}>
              {alreadyClosed ? 'Период уже закрыт' : 'Закрыть период'}
            </Button>
          </div>
          {closesQuery.isError && <QueryError what="историю закрытых периодов" onRetry={() => closesQuery.refetch()} />}
          <div className="divide-y divide-bdr-subtle">
            {closes.slice(0, 8).map((close) => (
              <div key={close.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="text-xs font-medium text-txt-primary">{new Date(close.periodStart).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })} · {close.branchId ? 'филиал' : 'организация'}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-txt-muted">SHA-256 {shortHash(close.snapshotHash)}</p>
                  <p className="mt-0.5 text-[10px] text-txt-muted">{close.hashValid ? 'Хэш снимка подтверждён' : 'ХЭШ НЕ СОВПАДАЕТ — требуется аудит'}</p>
                  <p className="mt-0.5 text-[10px] text-txt-muted">Резерв выплат: {formatMinor(close.reservedPayoutMinor)} · {close.reservedPayoutCount} заявок</p>
                  <p className="mt-0.5 text-[10px] text-txt-muted">Свободно после резерва: {formatMinor(BigInt(close.partnerNetMinor) - BigInt(close.payoutMinor) - BigInt(close.reservedPayoutMinor))}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold tabular-nums text-txt-primary">{formatMinor(close.partnerNetMinor)}</p>
                  <Badge variant={close.discrepancyCount === 0 && close.hashValid ? 'success' : 'warning'}>{close.discrepancyCount} расхождений</Badge>
                </div>
              </div>
            ))}
            {closes.length === 0 && !closesQuery.isPending && <p className="py-4 text-center text-xs text-txt-muted">Закрытых периодов пока нет.</p>}
          </div>
        </Card>
      )}
    </section>
  );
}

export default PartnerFinanceControls;
