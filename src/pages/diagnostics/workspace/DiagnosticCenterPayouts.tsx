import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Wallet, ArrowDownToLine, RefreshCw } from 'lucide-react';

import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { QueryError } from '@/components/ui/ds/QueryError';
import { Skeleton } from '@/components/ui/ds/Skeleton';
import { useToast } from '@/components/ui/ds/Toast';
import * as api from '@/utils/api';

interface Props {
  centerId: string;
}

interface CenterFinanceData {
  wallet: { balance: string; currency: string };
  availableBalanceMinor: string;
  canRequestPayout: boolean;
  payouts: Array<{ id: string; amount: string; status: 'requested' | 'approved' | 'paid' | 'rejected'; createdAt: string; updatedAt: string }>;
  economics: {
    totals: { operations: number; grossMinor: string; commissionMinor: string; partnerPayoutMinor: string };
    discrepancies: number;
  };
}

function amountToMinor(value: string): bigint | null {
  const normalized = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ''] = normalized.split('.');
  try { return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2)); } catch { return null; }
}
function formatMinor(value: string | number | bigint): string {
  let minor: bigint;
  try { minor = BigInt(String(value)); } catch { minor = 0n; }
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = (absolute / 100n).toLocaleString('ru-RU');
  const fraction = String(absolute % 100n).padStart(2, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `,${fraction}` : ''} ₸`;
}
function payoutLabel(status: string): string {
  return ({ requested: 'На рассмотрении', approved: 'Одобрена', paid: 'Выплачена', rejected: 'Отклонена' } as Record<string, string>)[status] || status;
}

export function DiagnosticCenterPayouts({ centerId }: Props) {
  const qc = useQueryClient();
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const payoutRequestKey = useRef<string | null>(null);
  const query = useQuery({
    queryKey: ['diagnostics', 'center-finance', centerId],
    queryFn: () => api.getDiagnosticsCenterFinance(centerId),
    enabled: Boolean(centerId),
    refetchInterval: 60_000,
  });
  const data = (query.data?.wallet ? query.data : query.data?.data) as CenterFinanceData | undefined;
  const amountMinor = amountToMinor(amount);
  const mutation = useMutation({
    mutationFn: () => {
      const idempotencyKey = payoutRequestKey.current ?? (payoutRequestKey.current = crypto.randomUUID());
      return api.requestDiagnosticsCenterPayout(centerId, amount, idempotencyKey);
    },
    onSuccess: () => {
      payoutRequestKey.current = null;
      setAmount('');
      qc.invalidateQueries({ queryKey: ['diagnostics', 'center-finance', centerId] });
      toast.success('Заявка на выплату создана');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (query.isPending) return <Card padding="lg"><Skeleton className="h-44" /></Card>;
  if (query.isError || !data) return <QueryError what="баланс и выплаты центра" onRetry={() => query.refetch()} />;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-base font-semibold text-txt-primary">Баланс и выплаты центра</h2><p className="mt-1 text-xs text-txt-muted">Выплаты относятся к организации центра, а не к отдельному филиалу.</p></div>
        <Button size="sm" variant="secondary" onClick={() => query.refetch()} loading={query.isFetching} icon={<RefreshCw size={14} />}>Обновить</Button>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card padding="md"><div className="flex items-center gap-2 text-xs text-txt-muted"><Wallet size={15} /> Учётный баланс</div><p className="mt-2 text-xl font-semibold text-txt-primary">{formatMinor(data.wallet.balance)}</p></Card>
        <Card padding="md"><div className="flex items-center gap-2 text-xs text-txt-muted"><ArrowDownToLine size={15} /> Доступно к выплате</div><p className="mt-2 text-xl font-semibold text-txt-primary">{formatMinor(data.availableBalanceMinor)}</p></Card>
        <Card padding="md"><p className="text-xs text-txt-muted">Доля центра по расчётам</p><p className="mt-2 text-xl font-semibold text-txt-primary">{formatMinor(data.economics.totals.partnerPayoutMinor)}</p><p className="mt-1 text-[11px] text-txt-muted">{data.economics.totals.operations} расчётных операций</p></Card>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        {data.canRequestPayout ? (
          <Card padding="md" className="space-y-3">
            <h3 className="text-sm font-semibold text-txt-primary">Запросить выплату</h3>
            <label className="block space-y-1 text-xs text-txt-muted">Сумма, ₸
              <input type="text" inputMode="decimal" value={amount} onChange={(event) => { payoutRequestKey.current = null; setAmount(event.target.value); }} placeholder="Например, 50000.00" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
            {mutation.isError && <p className="text-xs text-error">{mutation.error instanceof Error ? mutation.error.message : 'Не удалось создать заявку'}</p>}
            <Button className="w-full" size="sm" loading={mutation.isPending} disabled={mutation.isPending || amountMinor === null || amountMinor <= 0n || amountMinor > BigInt(data.availableBalanceMinor)} onClick={() => mutation.mutate()}>Создать заявку</Button>
            <p className="text-[11px] leading-relaxed text-txt-muted">Сумма резервируется до решения по заявке. Фактическая проводка выполняется только после статуса «Выплачена».</p>
          </Card>
        ) : (
          <Card padding="md"><p className="text-sm text-txt-muted">Просмотр доступен. Запрашивать общую выплату могут только финансовые и руководящие роли организации.</p></Card>
        )}
        <Card padding="md" className="space-y-3">
          <h3 className="text-sm font-semibold text-txt-primary">История выплат</h3>
          {data.payouts.length ? <div className="divide-y divide-bdr-subtle">
            {data.payouts.map((payout) => <div key={payout.id} className="flex items-center justify-between gap-3 py-3">
              <div><p className="text-sm font-semibold text-txt-primary">{formatMinor(payout.amount)}</p><p className="mt-1 text-[11px] text-txt-muted">{new Date(payout.createdAt).toLocaleString('ru-RU')}</p></div>
              <Badge variant={payout.status === 'paid' ? 'success' : payout.status === 'rejected' ? 'error' : 'outline'}>{payoutLabel(payout.status)}</Badge>
            </div>)}
          </div> : <p className="py-5 text-center text-xs text-txt-muted">Заявок на выплату пока нет.</p>}
        </Card>
      </div>
      {data.economics.discrepancies > 0 && <p className="text-xs text-warning">В расчётном журнале найдены расхождения: {data.economics.discrepancies}.</p>}
    </section>
  );
}

export default DiagnosticCenterPayouts;
