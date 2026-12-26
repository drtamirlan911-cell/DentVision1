import { useQuery } from '@tanstack/react-query';
import { ArrowDownUp, CreditCard, ReceiptText, RefreshCw, Wallet } from 'lucide-react';

import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import { QueryError } from '@/components/ui/ds/QueryError';
import { Skeleton } from '@/components/ui/ds/Skeleton';
import { StatCard } from '@/components/ui/ds/StatCard';
import { getMedicalLabCashRegister } from '@/utils/medicalLabApi';

interface Props {
  cacheScope: string;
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

function providerLabel(provider: string): string {
  const value = String(provider || '').toLowerCase();
  if (value === 'cash') return 'Наличные';
  if (value === 'card') return 'Банковская карта';
  if (value.includes('kaspi')) return 'Kaspi / QR';
  if (value.includes('qr')) return 'QR-оплата';
  return provider || 'Другой провайдер';
}

export function MedicalLabCashRegister({ cacheScope }: Props) {
  const query = useQuery({
    queryKey: ['medical-lab-cash-register', cacheScope],
    queryFn: () => getMedicalLabCashRegister(),
    refetchInterval: 60_000,
  });
  const data = query.data;
  const rec = data?.reconciliation;
  const discrepancyCount = rec
    ? rec.missingPaymentCount + rec.orphanPaymentCount + rec.duplicatePaymentLinkCount + rec.amountMismatchCount
    : 0;
  const isReconciled = Boolean(rec && discrepancyCount === 0 && rec.complete && rec.differenceMinor === '0');

  if (query.isPending) return (
    <section
      role="status"
      aria-label="Загрузка кассового журнала медицинской лаборатории"
      aria-busy="true"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-5 w-52 max-w-full rounded-md" />
          <Skeleton className="h-3 w-72 max-w-full rounded-md" />
        </div>
        <Skeleton className="h-10 w-24 rounded-xl" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Card key={index} padding="md" className="space-y-3">
            <Skeleton className="h-4 w-36 max-w-full rounded-md" />
            <Skeleton className="h-8 w-40 max-w-full rounded-md" />
            <Skeleton className="h-3 w-28 rounded-md" />
          </Card>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Card key={index} padding="md" className="space-y-3">
            <Skeleton className="h-4 w-28 rounded-md" />
            <Skeleton className="h-7 w-36 max-w-full rounded-md" />
            <Skeleton className="h-3 w-24 rounded-md" />
          </Card>
        ))}
      </div>
      <Card padding="md" className="space-y-3">
        <Skeleton className="h-5 w-44 rounded-md" />
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-12 rounded-lg" />
        ))}
      </Card>
    </section>
  );
  if (query.isError || !data || !rec) {
    return <QueryError what="кассовый журнал медицинской лаборатории" onRetry={() => query.refetch()} />;
  }

  return (
    <section aria-label="Кассовый журнал медицинской лаборатории" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-txt-primary">Оплаты заказов лаборатории</h3>
          <p className="mt-1 text-xs text-txt-muted">
            {data.scope.kind === 'branch' ? 'Активный филиал' : 'Вся организация'}
            {' · '}{new Date(data.period.from).toLocaleDateString('ru-RU')} — {new Date(data.period.to).toLocaleDateString('ru-RU')}
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => query.refetch()} loading={query.isFetching} icon={<RefreshCw size={14} />}>Обновить</Button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
        <StatCard
          label="По проведённым начислениям"
          value={formatMinor(rec.expectedPaidMinor)}
          hint={`${rec.totalSettledOperations.toLocaleString('ru-RU')} расчётных операций`}
          icon={<ArrowDownUp size={16} />}
        />
        <StatCard
          label="Успешные платежи"
          value={formatMinor(rec.recordedPaidMinor)}
          hint={`${rec.totalPaymentRows.toLocaleString('ru-RU')} записей`}
          icon={<Wallet size={16} />}
        />
        <StatCard
          label="Разница сверки"
          value={formatMinor(rec.differenceMinor)}
          hint={isReconciled ? 'Сверка совпала' : 'Требуется проверка'}
          icon={<ReceiptText size={16} />}
          tone={isReconciled ? 'success' : 'warning'}
        />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
        <StatCard
          label="Наличные"
          value={formatMinor(rec.byMethod.cash.amountMinor)}
          hint={`${rec.byMethod.cash.count.toLocaleString('ru-RU')} платежей`}
          icon={<Wallet size={16} />}
        />
        <StatCard
          label="Банковские карты"
          value={formatMinor(rec.byMethod.card.amountMinor)}
          hint={`${rec.byMethod.card.count.toLocaleString('ru-RU')} платежей`}
          icon={<CreditCard size={16} />}
        />
        <StatCard
          label="Другие способы"
          value={formatMinor(rec.byMethod.other.amountMinor)}
          hint={`${rec.byMethod.other.count.toLocaleString('ru-RU')} платежей`}
          icon={<ReceiptText size={16} />}
        />
      </div>

      {(discrepancyCount > 0 || !rec.complete || rec.differenceMinor !== '0') && (
        <Card padding="md" className="space-y-2">
          <h4 className="text-sm font-semibold text-txt-primary">Контроль сверки</h4>
          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <p className="text-txt-muted">Платёж без расчётной проводки: <strong className="text-txt-primary">{rec.orphanPaymentCount}</strong></p>
            <p className="text-txt-muted">Повторная привязка платежа к расчётной операции: <strong className="text-txt-primary">{rec.duplicatePaymentLinkCount}</strong></p>
            <p className="text-txt-muted">Сумма платежа не совпадает с проводкой: <strong className="text-txt-primary">{rec.amountMismatchCount}</strong></p>
            <p className="text-txt-muted">Нет подтверждённой кассовой записи: <strong className="text-txt-primary">{rec.missingPaymentCount}</strong></p>
          </div>
          {!rec.complete && <p className="text-xs text-warning">Объём журнала превышает лимит выборки или область филиала слишком велика. Сверка неполная.</p>}
        </Card>
      )}

      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-sm font-semibold text-txt-primary">Последние поступления</h4>
          <Badge variant="outline">{rec.totalPaymentRows}</Badge>
        </div>
        {data.records.length ? (
          <div className="divide-y divide-bdr-subtle">
            {data.records.map((record) => (
              <div key={record.id} className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-txt-primary">Заказ {record.orderId ? record.orderId.slice(0, 12) : 'без ссылки'}</p>
                  <p className="mt-0.5 text-xs text-txt-muted">{new Date(record.createdAt).toLocaleString('ru-RU')}</p>
                </div>
                <Badge variant="outline">{providerLabel(record.provider)}</Badge>
                <p className="text-sm font-semibold tabular-nums text-txt-primary sm:text-right">{formatMinor(record.amountMinor)}</p>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={<ReceiptText size={28} />} title="Нет поступлений за выбранный период" description="Подтверждённые оплаты заказов появятся здесь автоматически." />
        )}
      </Card>
    </section>
  );
}

export default MedicalLabCashRegister;
