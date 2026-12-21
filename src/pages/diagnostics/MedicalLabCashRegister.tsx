import { useQuery } from '@tanstack/react-query';
import { ArrowDownUp, CreditCard, ReceiptText, RefreshCw, Wallet } from 'lucide-react';

import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { QueryError } from '@/components/ui/ds/QueryError';
import { Skeleton } from '@/components/ui/ds/Skeleton';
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

function providerMethod(provider: string): 'cash' | 'card' | 'other' {
  const value = String(provider || '').toLowerCase();
  if (value === 'cash') return 'cash';
  if (value === 'card') return 'card';
  return 'other';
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
    ? rec.orphanPaymentCount + rec.duplicateReferenceCount + rec.amountMismatchCount + rec.invalidOrderAmountCount
    : 0;

  if (query.isPending) return <Card padding="lg"><Skeleton className="h-48" /></Card>;
  if (query.isError || !data || !rec) {
    return <QueryError what="кассовый журнал медицинской лаборатории" onRetry={() => query.refetch()} />;
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-txt-primary">Кассовый журнал подтверждённых оплат</h3>
          <p className="mt-1 text-xs text-txt-muted">
            {data.scope.kind === 'branch' ? `Активный филиал · ${data.scope.branchId || '—'}` : 'Вся организация'}
            {' · '}{new Date(data.period.from).toLocaleDateString('ru-RU')} — {new Date(data.period.to).toLocaleDateString('ru-RU')}
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => query.refetch()} loading={query.isFetching} icon={<RefreshCw size={14} />}>Обновить</Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card padding="md">
          <div className="flex items-center gap-2 text-xs text-txt-muted"><ArrowDownUp size={15} /> По ценам заказов</div>
          <p className="mt-2 text-xl font-semibold tabular-nums text-txt-primary">{formatMinor(rec.expectedPaidMinor)}</p>
          <p className="mt-1 text-xs text-txt-muted">{rec.paidOrderCount} оплаченных заказов</p>
        </Card>
        <Card padding="md">
          <div className="flex items-center gap-2 text-xs text-txt-muted"><Wallet size={15} /> Успешные платежи</div>
          <p className="mt-2 text-xl font-semibold tabular-nums text-txt-primary">{formatMinor(rec.recordedPaidMinor)}</p>
          <p className="mt-1 text-xs text-txt-muted">{rec.paymentCount} записей</p>
        </Card>
        <Card padding="md">
          <div className="flex items-center gap-2 text-xs text-txt-muted"><ReceiptText size={15} /> Разница</div>
          <p className="mt-2 text-xl font-semibold tabular-nums text-txt-primary">{formatMinor(rec.differenceMinor)}</p>
          <Badge variant={discrepancyCount === 0 && rec.complete && rec.differenceMinor === '0' ? 'success' : 'warning'}>
            {discrepancyCount === 0 && rec.complete && rec.differenceMinor === '0' ? 'Сверка совпала' : 'Требуется проверка'}
          </Badge>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {(['cash', 'card', 'other'] as const).map((method) => (
          <Card key={method} padding="md">
            <div className="flex items-center gap-2 text-xs text-txt-muted"><CreditCard size={15} />{method === 'cash' ? 'Наличные' : method === 'card' ? 'Карты' : 'Kaspi / QR / другое'}</div>
            <p className="mt-2 text-lg font-semibold tabular-nums text-txt-primary">{formatMinor(rec.byMethod[method].amountMinor)}</p>
            <p className="mt-1 text-xs text-txt-muted">{rec.byMethod[method].count} платежей</p>
          </Card>
        ))}
      </div>

      {(discrepancyCount > 0 || !rec.complete) && (
        <Card padding="md" className="space-y-2">
          <h4 className="text-sm font-semibold text-txt-primary">Контроль сверки</h4>
          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <p className="text-txt-muted">Платёж без заказа лаборатории: <strong className="text-txt-primary">{rec.orphanPaymentCount}</strong></p>
            <p className="text-txt-muted">Повторные оплаты одного заказа: <strong className="text-txt-primary">{rec.duplicateReferenceCount}</strong></p>
            <p className="text-txt-muted">Сумма не совпадает со снимком заказа: <strong className="text-txt-primary">{rec.amountMismatchCount}</strong></p>
            <p className="text-txt-muted">Некорректная цена в данных: <strong className="text-txt-primary">{rec.invalidOrderAmountCount}</strong></p>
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
          <p className="py-5 text-center text-xs text-txt-muted">За выбранный период подтверждённых оплат нет.</p>
        )}
      </Card>
    </section>
  );
}

export default MedicalLabCashRegister;
