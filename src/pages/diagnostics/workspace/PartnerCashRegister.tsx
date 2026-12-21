import { useQuery } from '@tanstack/react-query';
import { ArrowDownUp, Banknote, CreditCard, ReceiptText, RefreshCw, Wallet } from 'lucide-react';

import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { QueryError } from '@/components/ui/ds/QueryError';
import { Skeleton } from '@/components/ui/ds/Skeleton';
import * as api from '@/utils/api';

type PartnerKind = 'CENTER' | 'LAB';

interface Props {
  kind: PartnerKind;
  organizationId: string;
  cacheScope?: string;
}

interface CashRegisterData {
  period: { from: string; to: string };
  records: Array<{
    id: string;
    referralId: string | null;
    source: 'referral' | 'booking';
    method: 'cash' | 'card' | 'other';
    amountMinor: string;
    createdAt: string;
  }>;
  reconciliation: {
    expectedPaidMinor: string;
    recordedPaidMinor: string;
    differenceMinor: string;
    paymentCount: number;
    paidOperationCount: number;
    missingPaymentCount: number;
    orphanPaymentCount: number;
    duplicateReferenceCount: number;
    amountMismatchCount: number;
    invalidOperationAmountCount: number;
    complete: boolean;
    totalPaymentRows: number;
    totalPaidOperations: number;
    byMethod: Record<'cash' | 'card' | 'other', { count: number; amountMinor: string }>;
  };
}

function formatMinor(value: string | number | bigint | null | undefined): string {
  let amount: bigint;
  try { amount = BigInt(String(value ?? '0')); } catch { amount = 0n; }
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const whole = (absolute / 100n).toLocaleString('ru-RU');
  const fraction = String(absolute % 100n).padStart(2, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `,${fraction}` : ''} ₸`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('ru-RU');
}

const METHOD_LABEL: Record<'cash' | 'card' | 'other', string> = {
  cash: 'Наличные',
  card: 'Банковская карта',
  other: 'Другой способ',
};

export function PartnerCashRegister({ kind, organizationId, cacheScope }: Props) {
  const query = useQuery({
    // Active branch and role are part of the cache boundary; never reuse a
    // previous branch's reconciled receipts after switching workspaces.
    queryKey: ['diagnostics', 'cash-register', kind, organizationId, cacheScope || 'default'],
    queryFn: () => api.getDiagnosticsPartnerCashRegister(kind, organizationId),
    enabled: Boolean(organizationId),
    refetchInterval: 60_000,
  });
  const raw = (query.data?.reconciliation ? query.data : query.data?.data) as CashRegisterData | undefined;
  const reconciliation = raw?.reconciliation;
  const discrepancyCount = reconciliation
    ? reconciliation.missingPaymentCount + reconciliation.orphanPaymentCount
      + reconciliation.duplicateReferenceCount + reconciliation.amountMismatchCount
      + reconciliation.invalidOperationAmountCount
    : 0;

  if (query.isPending) return <Card padding="lg"><Skeleton className="h-48" /></Card>;
  if (query.isError || !raw || !reconciliation) {
    return <QueryError what="кассовый журнал и сверку операций" onRetry={() => query.refetch()} />;
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-txt-primary">Кассовый журнал по направлениям</h2>
          <p className="mt-1 text-xs text-txt-muted">
            Прямые поступления центра или лаборатории по направлениям · {new Date(raw.period.from).toLocaleDateString('ru-RU')} — {new Date(raw.period.to).toLocaleDateString('ru-RU')}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => query.refetch()} loading={query.isFetching} icon={<RefreshCw size={14} />}>
          Обновить
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card padding="md">
          <div className="flex items-center gap-2 text-xs text-txt-muted"><ArrowDownUp size={15} /> Оплачено по операциям</div>
          <p className="mt-2 text-xl font-semibold tabular-nums text-txt-primary">{formatMinor(reconciliation.expectedPaidMinor)}</p>
          <p className="mt-1 text-xs text-txt-muted">{reconciliation.totalPaidOperations.toLocaleString('ru-RU')} направлений</p>
        </Card>
        <Card padding="md">
          <div className="flex items-center gap-2 text-xs text-txt-muted"><Wallet size={15} /> Зафиксировано в кассе</div>
          <p className="mt-2 text-xl font-semibold tabular-nums text-txt-primary">{formatMinor(reconciliation.recordedPaidMinor)}</p>
          <p className="mt-1 text-xs text-txt-muted">{reconciliation.totalPaymentRows.toLocaleString('ru-RU')} записей</p>
        </Card>
        <Card padding="md">
          <div className="flex items-center gap-2 text-xs text-txt-muted"><ReceiptText size={15} /> Разница сверки</div>
          <p className="mt-2 text-xl font-semibold tabular-nums text-txt-primary">{formatMinor(reconciliation.differenceMinor)}</p>
          <Badge variant={discrepancyCount === 0 && reconciliation.complete ? 'success' : 'warning'}>
            {discrepancyCount === 0 && reconciliation.complete ? 'Сверка совпала' : 'Есть расхождения'}
          </Badge>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {(['cash', 'card', 'other'] as const).map((method) => (
          <Card key={method} padding="md">
            <div className="flex items-center gap-2 text-xs text-txt-muted">
              {method === 'cash' ? <Banknote size={15} /> : method === 'card' ? <CreditCard size={15} /> : <ReceiptText size={15} />}
              {METHOD_LABEL[method]}
            </div>
            <p className="mt-2 text-lg font-semibold tabular-nums text-txt-primary">{formatMinor(reconciliation.byMethod[method].amountMinor)}</p>
            <p className="mt-1 text-xs text-txt-muted">{reconciliation.byMethod[method].count} операций</p>
          </Card>
        ))}
      </div>

      {(discrepancyCount > 0 || !reconciliation.complete) && (
        <Card padding="md" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-txt-primary">Контроль целостности</h3>
            <Badge variant="warning">{discrepancyCount} проблем</Badge>
          </div>
          <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <p className="text-txt-secondary">Нет кассовой записи: <strong className="text-txt-primary">{reconciliation.missingPaymentCount}</strong></p>
            <p className="text-txt-secondary">Платёж без оплаченного направления: <strong className="text-txt-primary">{reconciliation.orphanPaymentCount}</strong></p>
            <p className="text-txt-secondary">Повторные записи по направлению: <strong className="text-txt-primary">{reconciliation.duplicateReferenceCount}</strong></p>
            <p className="text-txt-secondary">Несовпадение сумм: <strong className="text-txt-primary">{reconciliation.amountMismatchCount}</strong></p>
            <p className="text-txt-secondary">Некорректные суммы в данных: <strong className="text-txt-primary">{reconciliation.invalidOperationAmountCount}</strong></p>
          </div>
          {!reconciliation.complete && (
            <p className="text-xs text-warning">
              Период содержит больше 1 000 записей одного типа. Сводка построена по выборке и не является полной сверкой.
            </p>
          )}
          <p className="text-xs text-txt-muted">
            Исторические оплаты, созданные до включения кассового журнала, отмечаются как отсутствующие записи. Не создавайте для них платежи задним числом без подтверждающих документов.
          </p>
        </Card>
      )}

      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-txt-primary">Последние кассовые операции</h3>
          <Badge variant="outline">{raw.records.length}</Badge>
        </div>
        {raw.records.length === 0 ? (
          <p className="py-6 text-center text-sm text-txt-muted">За выбранный период кассовых записей нет.</p>
        ) : (
          <div className="divide-y divide-bdr-subtle">
            {raw.records.map((record) => (
              <div key={record.id} className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-txt-primary">{record.source === 'booking' ? 'Прямая запись' : 'Направление'} {record.referralId ? record.referralId.slice(0, 12) : 'без ссылки'}</p>
                  <p className="mt-0.5 text-xs text-txt-muted">{formatDate(record.createdAt)}</p>
                </div>
                <Badge variant="outline">{METHOD_LABEL[record.method]}</Badge>
                <p className="text-sm font-semibold tabular-nums text-txt-primary sm:text-right">{formatMinor(record.amountMinor)}</p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}

export default PartnerCashRegister;
