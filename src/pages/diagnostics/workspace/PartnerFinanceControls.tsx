import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react';

import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { Modal } from '@/components/ui/ds/Modal';
import { formatKztMinor } from '@/lib/formatters';

interface FinancePeriod {
  from?: string;
  to?: string;
}

interface FinanceRefundPayload {
  operationId: string;
  amount: string;
  reason: string;
  externalReference: string;
  idempotencyKey: string;
}

interface FinanceClosePayload {
  periodStart: string;
  periodEnd: string;
  branchId?: string | null;
}

interface FinanceLedgerRecord {
  id: string;
  type: string;
  amountMinor: string;
  operationId?: string | null;
  createdAt: string;
}

interface FinanceBranchOption {
  id: string;
  name: string;
  city: string | null;
  active: boolean;
}

interface FinanceLedgerData {
  records: FinanceLedgerRecord[];
  availableBranches?: FinanceBranchOption[];
  reconciliation?: {
    discrepancyCount?: number;
    discrepancies?: Array<{ transactionId: string; code: string; message: string }>;
    checkedTransactions?: number;
    checkedPayments?: number;
    checkedPayouts?: number;
  };
  branchBreakdown?: Array<{
    branchId: string | null;
    branchName?: string | null;
    branchCity?: string | null;
    grossMinor: string;
    refundMinor: string;
    commissionMinor: string;
    commissionReversedMinor?: string;
    partnerNetMinor: string;
    partnerNetReversedMinor?: string;
  }>;
}

interface FinanceCloseRecord {
  id: string;
  periodStart: string;
  periodEnd: string;
  snapshotHash: string;
  hashValid?: boolean;
  grossMinor: string;
  refundMinor: string;
  commissionMinor: string;
  partnerNetMinor: string;
  payoutMinor: string;
  reservedPayoutMinor?: string;
  discrepancyCount: number;
}

interface Props {
  cacheKey: string;
  title: string;
  canManage: boolean;
  branchId?: string;
  loadLedger: (branchId: string | undefined, period: FinancePeriod) => Promise<unknown>;
  loadPeriodCloses: (branchId?: string) => Promise<unknown>;
  recordRefund: (payload: FinanceRefundPayload) => Promise<unknown>;
  closePeriod: (payload: FinanceClosePayload) => Promise<unknown>;
}

function unwrap<T>(value: unknown): T {
  if (value && typeof value === 'object' && 'data' in value) {
    return (value as { data: T }).data;
  }
  return value as T;
}

function monthBounds(offset: number): { from: string; to: string } {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

export function PartnerFinanceControls({
  cacheKey,
  title,
  canManage,
  branchId,
  loadLedger,
  loadPeriodCloses,
  recordRefund,
  closePeriod,
}: Props) {
  const queryClient = useQueryClient();
  const initialPeriod = useMemo(() => monthBounds(0), []);
  const previousMonth = useMemo(() => monthBounds(-1), []);
  const [selectedBranchId, setSelectedBranchId] = useState(branchId ?? '__all__');
  useEffect(() => { setSelectedBranchId(branchId ?? '__all__'); }, [branchId, cacheKey]);
  const effectiveBranchId = branchId || (selectedBranchId === '__all__' ? undefined : selectedBranchId);
  const [from, setFrom] = useState(initialPeriod.from);
  const [to, setTo] = useState(initialPeriod.to);
  const [closeFrom, setCloseFrom] = useState(previousMonth.from);
  const [closeTo, setCloseTo] = useState(previousMonth.to);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [operationId, setOperationId] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [externalReference, setExternalReference] = useState('');
  const refundKeyRef = useRef<string | null>(null);

  const ledgerQuery = useQuery({
    queryKey: [cacheKey, 'ledger', effectiveBranchId ?? null, from, to],
    queryFn: async () => unwrap<FinanceLedgerData>(await loadLedger(effectiveBranchId, { from, to })),
    enabled: Boolean(cacheKey),
  });
  const closesQuery = useQuery({
    queryKey: [cacheKey, 'period-closes', effectiveBranchId ?? null],
    queryFn: async () => unwrap<FinanceCloseRecord[]>(await loadPeriodCloses(effectiveBranchId)),
    enabled: Boolean(cacheKey),
  });
  const closePreviewQuery = useQuery({
    queryKey: [cacheKey, 'close-preview', effectiveBranchId ?? null, closeFrom, closeTo],
    queryFn: async () => unwrap<FinanceLedgerData>(await loadLedger(effectiveBranchId, { from: closeFrom, to: closeTo })),
    enabled: Boolean(canManage && cacheKey && closeFrom && closeTo && closeFrom < closeTo),
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: [cacheKey, 'ledger'] }),
      queryClient.invalidateQueries({ queryKey: [cacheKey, 'period-closes'] }),
    ]);
  };

  const refundMutation = useMutation({
    mutationFn: () => {
      const idempotencyKey = refundKeyRef.current ?? (refundKeyRef.current = crypto.randomUUID());
      return recordRefund({
        operationId: operationId.trim(),
        amount: refundAmount.trim(),
        reason: refundReason.trim(),
        externalReference: externalReference.trim(),
        idempotencyKey,
      });
    },
    onSuccess: async () => {
      refundKeyRef.current = null;
      setOperationId('');
      setRefundAmount('');
      setRefundReason('');
      setExternalReference('');
      await refresh();
    },
  });

  const closeMutation = useMutation({
    mutationFn: () => closePeriod({
      periodStart: closeFrom,
      periodEnd: closeTo,
      ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
    }),
    onSuccess: async () => {
      setCloseConfirmOpen(false);
      await refresh();
    },
  });

  const ledger = ledgerQuery.data;
  const closes = closesQuery.data ?? [];
  const discrepancies = ledger?.reconciliation?.discrepancies ?? [];
  const branchRows = ledger?.branchBreakdown ?? [];
  const branchOptions = ledger?.availableBranches ?? [];
  const selectedBranch = branchOptions.find((branch) => branch.id === effectiveBranchId);
  const discrepancyCount = ledger?.reconciliation?.discrepancyCount ?? discrepancies.length;
  const closeDiscrepancies = closePreviewQuery.data?.reconciliation?.discrepancies ?? [];
  const closeDiscrepancyCount = closePreviewQuery.data?.reconciliation?.discrepancyCount ?? closeDiscrepancies.length;

  return (
    <Card padding="lg" className="space-y-5 rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-bdr-subtle bg-surface-2/45 p-4 sm:p-5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-dv-gold/15 bg-dv-gold/10 text-dv-gold">
            <ShieldCheck size={18} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-txt-primary">{title}</h2>
            <p className="mt-1 max-w-3xl text-xs leading-5 text-txt-muted">
              Сквозной журнал, контроль расхождений, возвраты и неизменяемые закрытия месяцев.
              {branchId ? ' Данные ограничены активным филиалом.' : ' Данные организации включают её филиалы.'}
            </p>
          </div>
        </div>
        <Button size="sm" variant="secondary" className="min-h-11 shrink-0" onClick={() => { void refresh(); }} loading={ledgerQuery.isFetching || closesQuery.isFetching}>
          <RefreshCw size={14} /> Обновить
        </Button>
      </div>

      {!branchId && branchOptions.length > 0 && (
        <label className="block max-w-sm space-y-1.5 text-xs font-medium text-txt-secondary">
          <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-txt-muted">Филиал</span>
          <select value={selectedBranchId} onChange={(event) => setSelectedBranchId(event.target.value)} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary shadow-sm transition-colors focus-visible:border-dv-gold/40">
            <option value="__all__">Все филиалы организации</option>
            {branchOptions.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {[branch.name, branch.city].filter(Boolean).join(' · ')}{branch.active ? '' : ' · Неактивен'}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="rounded-2xl border border-bdr-subtle bg-surface-2/30 p-3 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-txt-muted">Период журнала</p>
          <span className="text-[11px] text-txt-muted">Фильтр по выбранным датам</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-xs font-medium text-txt-secondary">Начало журнала
            <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary shadow-sm" />
          </label>
          <label className="space-y-1.5 text-xs font-medium text-txt-secondary">Конец журнала
            <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary shadow-sm" />
          </label>
        </div>
      </div>

      {ledgerQuery.isError && <p className="text-sm text-error">Не удалось загрузить финансовый журнал.</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="min-w-0 rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-txt-muted">Проверено операций</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-txt-primary tabular-nums">{ledger?.reconciliation?.checkedTransactions ?? ledger?.records.length ?? '—'}</p>
          <p className="mt-1 text-xs text-txt-muted">В выбранном периоде</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-txt-muted">Платежи источника</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-txt-primary tabular-nums">{ledger?.reconciliation?.checkedPayments ?? '—'}</p>
          <p className="mt-1 text-xs text-txt-muted">Сверено с финансовым реестром</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-txt-muted">Расхождения</p>
          <p className="mt-2 flex min-h-8 flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight text-txt-primary tabular-nums">
            {discrepancyCount}
            {discrepancyCount > 0 ? <Badge variant="error">Требует разбора</Badge> : <Badge variant="success">Сверено</Badge>}
          </p>
          <p className="mt-1 text-xs text-txt-muted">По контрольным правилам</p>
        </div>
      </div>

      {discrepancies.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-status-danger/30 bg-error/5 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-txt-primary"><AlertTriangle size={16} className="text-error" /> Найденные расхождения</div>
          {discrepancies.slice(0, 8).map((item) => (
            <div key={`${item.transactionId}:${item.code}`} className="text-xs text-txt-muted">
              <span className="font-medium text-txt-primary">{item.code}</span> — {item.message}
            </div>
          ))}
        </div>
      )}

      {!effectiveBranchId && branchRows.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-txt-primary">Финансы по филиалам</h3>
          <div className="overflow-x-auto rounded-2xl border border-bdr-subtle bg-surface-raised shadow-elev-1">
            <table className="min-w-full text-xs">
              <thead className="bg-surface-2 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-txt-muted">
                <tr><th className="whitespace-nowrap px-4 py-3">Филиал</th><th className="whitespace-nowrap px-4 py-3 text-right">Оборот</th><th className="whitespace-nowrap px-4 py-3 text-right">Возвраты</th><th className="whitespace-nowrap px-4 py-3 text-right">Комиссия net</th><th className="whitespace-nowrap px-4 py-3 text-right">Доля партнёра net</th></tr>
              </thead>
              <tbody className="divide-y divide-bdr-subtle">
                {branchRows.map((row) => (
                  <tr key={row.branchId ?? '__unassigned__'}>
                    <td className="border-t border-bdr-subtle/70 px-4 py-3 text-txt-primary">{row.branchId ? [row.branchName || 'Филиал не найден', row.branchCity].filter(Boolean).join(' · ') : 'Без филиала'}</td>
                    <td className="border-t border-bdr-subtle/70 px-4 py-3 text-right tabular-nums text-txt-primary">{formatKztMinor(row.grossMinor)}</td>
                    <td className="border-t border-bdr-subtle/70 px-4 py-3 text-right tabular-nums text-txt-primary">{formatKztMinor(row.refundMinor)}</td>
                    <td className="border-t border-bdr-subtle/70 px-4 py-3 text-right tabular-nums text-txt-primary">{formatKztMinor(BigInt(row.commissionMinor) - BigInt(row.commissionReversedMinor ?? '0'))}</td>
                    <td className="border-t border-bdr-subtle/70 px-4 py-3 text-right tabular-nums text-txt-primary">{formatKztMinor(BigInt(row.partnerNetMinor) - BigInt(row.partnerNetReversedMinor ?? '0'))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-txt-primary">Журнал операций</h3>
        {ledgerQuery.isPending ? <p className="text-xs text-txt-muted">Загрузка журнала…</p> : (
          <div className="divide-y divide-bdr-subtle rounded-2xl border border-bdr-subtle bg-surface-raised px-4">
            {(ledger?.records ?? []).slice(0, 30).map((record) => (
              <div key={record.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs sm:py-3.5">
                <div className="min-w-0">
                  <p className="font-medium text-txt-primary">{record.type}</p>
                  <p className="truncate text-txt-muted">{record.operationId || record.id} · {new Date(record.createdAt).toLocaleString('ru-RU')}</p>
                </div>
                <span className="font-semibold tabular-nums text-txt-primary">{formatKztMinor(record.amountMinor)}</span>
              </div>
            ))}
            {ledger?.records?.length === 0 && <p className="py-3 text-xs text-txt-muted">За выбранный период операций нет.</p>}
          </div>
        )}
      </div>

      {canManage && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4 rounded-2xl border border-bdr-subtle bg-surface-2/30 p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-warning/10 text-warning"><RotateCcw size={16} /></span>
              <h3 className="text-sm font-semibold text-txt-primary">Провести возврат</h3>
            </div>
            <label className="block space-y-1 text-xs text-txt-muted">ID исходной операции
              <input value={operationId} onChange={(event) => { refundKeyRef.current = null; setOperationId(event.target.value); }} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
            <label className="block space-y-1 text-xs text-txt-muted">Сумма, ₸
              <input value={refundAmount} onChange={(event) => { refundKeyRef.current = null; setRefundAmount(event.target.value); }} inputMode="decimal" className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
            <label className="block space-y-1 text-xs text-txt-muted">Основание
              <textarea value={refundReason} onChange={(event) => { refundKeyRef.current = null; setRefundReason(event.target.value); }} rows={2} className="w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary" />
            </label>
            <label className="block space-y-1 text-xs text-txt-muted">Номер подтверждающего документа
              <input value={externalReference} onChange={(event) => { refundKeyRef.current = null; setExternalReference(event.target.value); }} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
            {refundMutation.isError && <p className="text-xs text-error">{refundMutation.error instanceof Error ? refundMutation.error.message : 'Не удалось провести возврат'}</p>}
            <Button size="sm" className="min-h-11 w-full" disabled={refundMutation.isPending || !operationId.trim() || refundAmount.trim().length === 0 || refundReason.trim().length < 8 || externalReference.trim().length < 4} loading={refundMutation.isPending} onClick={() => refundMutation.mutate()}>
              Провести возврат
            </Button>
          </div>

          <div className="space-y-4 rounded-2xl border border-bdr-subtle bg-surface-2/30 p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-dv-gold/10 text-dv-gold"><CalendarClock size={16} /></span>
              <h3 className="text-sm font-semibold text-txt-primary">Закрыть месяц</h3>
            </div>
            <label className="block space-y-1 text-xs text-txt-muted">Начало периода
              <input type="date" value={closeFrom} onChange={(event) => setCloseFrom(event.target.value)} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
            <label className="block space-y-1 text-xs text-txt-muted">Конец периода (не включается)
              <input type="date" value={closeTo} onChange={(event) => setCloseTo(event.target.value)} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
            {closeMutation.isError && <p className="text-xs text-error">{closeMutation.error instanceof Error ? closeMutation.error.message : 'Не удалось закрыть период'}</p>}
            <Button
              size="sm"
              className="min-h-11 w-full"
              variant="secondary"
              disabled={closeMutation.isPending || closePreviewQuery.isPending || closePreviewQuery.isFetching || closePreviewQuery.isError || !closePreviewQuery.data || !closeFrom || !closeTo || closeFrom >= closeTo || closeDiscrepancyCount > 0}
              loading={closePreviewQuery.isPending || closePreviewQuery.isFetching}
              onClick={() => setCloseConfirmOpen(true)}
            >
              <ShieldCheck size={14} /> Проверить и закрыть период
            </Button>
            {closePreviewQuery.isError && <p className="text-xs text-error">Не удалось предварительно сверить выбранный месяц. Закрытие заблокировано до успешной проверки.</p>}
            {closePreviewQuery.data && (
              <p className="text-[11px] text-txt-muted" aria-live="polite">
                Предварительная сверка выбранного месяца: {closePreviewQuery.data.reconciliation?.checkedTransactions ?? closePreviewQuery.data.records.length} операций, расхождений: {closeDiscrepancyCount}.
              </p>
            )}
            <p className="text-[11px] text-txt-muted">Закрытие возможно только для полного завершённого календарного месяца без расхождений. Сервер повторно сверяет этот же период в транзакции.</p>
          </div>
        </div>
      )}

      <Modal
        open={closeConfirmOpen}
        onClose={() => { if (!closeMutation.isPending) setCloseConfirmOpen(false); }}
        title="Подтвердите закрытие финансового периода"
        description="Закрытие фиксирует финансовые итоги за выбранный период. Поздние операции потребуют отдельной корректировки."
        size="md"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-bdr-subtle bg-surface-2 p-3">
            <p className="text-xs text-txt-muted">Период (конец не включается)</p>
            <p className="mt-1 text-sm font-semibold text-txt-primary tabular-nums">
              {new Date(`${closeFrom}T00:00:00`).toLocaleDateString('ru-RU')} — {new Date(`${closeTo}T00:00:00`).toLocaleDateString('ru-RU')}
            </p>
            <p className="mt-2 text-xs text-txt-secondary">
              {effectiveBranchId
                ? `Филиал: ${selectedBranch ? [selectedBranch.name, selectedBranch.city].filter(Boolean).join(' · ') : 'доступный филиал'}`
                : 'Область закрытия: все филиалы организации'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-bdr-subtle p-3">
              <p className="text-xs text-txt-muted">Проверено операций</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-txt-primary">
                {closePreviewQuery.data?.reconciliation?.checkedTransactions ?? closePreviewQuery.data?.records.length ?? '—'}
              </p>
            </div>
            <div className="rounded-lg border border-bdr-subtle p-3">
              <p className="text-xs text-txt-muted">Расхождения</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-txt-primary">{closeDiscrepancyCount}</p>
            </div>
          </div>
          {closeMutation.isError && (
            <p role="alert" className="text-sm text-error">
              {closeMutation.error instanceof Error ? closeMutation.error.message : 'Не удалось закрыть финансовый период.'}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setCloseConfirmOpen(false)} disabled={closeMutation.isPending}>
              Отмена
            </Button>
            <Button
              onClick={() => closeMutation.mutate()}
              loading={closeMutation.isPending}
              disabled={closeMutation.isPending || closePreviewQuery.isFetching || closePreviewQuery.isError || !closePreviewQuery.data || closeDiscrepancyCount > 0}
            >
              Подтвердить закрытие
            </Button>
          </div>
        </div>
      </Modal>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-txt-primary">История закрытий</h3>
        {closesQuery.isError && <p className="text-xs text-error">Не удалось загрузить историю закрытий.</p>}
        {(closes.slice(0, 12)).map((close) => (
          <div key={close.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-bdr-subtle bg-surface-raised p-4 text-xs shadow-elev-1">
            <div>
              <p className="font-medium text-txt-primary">{new Date(close.periodStart).toLocaleDateString('ru-RU')} — {new Date(close.periodEnd).toLocaleDateString('ru-RU')}</p>
              <p className="mt-1 text-txt-muted">Хеш: {close.snapshotHash.slice(0, 16)}…</p>
            </div>
            <div className="min-w-[190px] text-right">
              <p className="font-semibold text-txt-primary">Оборот {formatKztMinor(close.grossMinor)}</p>
              <p className="mt-1 text-txt-muted">Выплачено: {formatKztMinor(close.payoutMinor)}</p>
              <p className="text-txt-muted">В резерве: {formatKztMinor(close.reservedPayoutMinor ?? '0')}</p>
              <p className="text-txt-muted">Свободно: {formatKztMinor(BigInt(close.partnerNetMinor) - BigInt(close.payoutMinor) - BigInt(close.reservedPayoutMinor ?? '0'))}</p>
              <Badge variant={close.hashValid === false || close.discrepancyCount > 0 ? 'error' : 'success'}>{close.hashValid === false ? 'Хеш не совпадает' : close.discrepancyCount > 0 ? 'Расхождения' : 'Целостность подтверждена'}</Badge>
            </div>
          </div>
        ))}
        {closes.length === 0 && !closesQuery.isPending && <p className="text-xs text-txt-muted">Закрытых периодов пока нет.</p>}
      </div>
    </Card>
  );
}
