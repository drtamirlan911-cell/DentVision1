import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Wallet, ReceiptText } from 'lucide-react';
import { Card } from '@/components/ui/ds/Card';
import { Button } from '@/components/ui/ds/Button';
import { Badge } from '@/components/ui/ds/Badge';
import { Skeleton } from '@/components/ui/ds/Skeleton';
import { QueryError } from '@/components/ui/ds/QueryError';
import { useToast } from '@/components/ui/ds/Toast';
import * as api from '@/utils/api';
import type { TabProps } from './types';
import { DiagnosticCenterBookingCashier } from './DiagnosticCenterBookingCashier';

type PaymentMethod = 'cash' | 'card' | 'other';

function parseAmountMinor(value: string): bigint | null {
  const normalized = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ''] = normalized.split('.');
  try {
    return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  } catch {
    return null;
  }
}

function formatMinor(value: bigint): string {
  const whole = (value / 100n).toLocaleString('ru-RU');
  const fraction = String(value % 100n).padStart(2, '0').replace(/0+$/, '');
  return `${whole}${fraction ? `,${fraction}` : ''} ₸`;
}

export function CashierTab({ config, orgId }: TabProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const paymentsQuery = useQuery({
    queryKey: ['diagnostics', 'payments', config.kind, orgId],
    queryFn: () => config.getPayments(orgId),
    enabled: !!orgId,
  });
  const paymentsData = paymentsQuery.data;

  const referrals = (paymentsData?.data?.referrals || paymentsData?.referrals || []).filter((r: any) => !r.paid);
  const [selectedId, setSelectedId] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');

  const selected = referrals.find((r: any) => r.id === selectedId) || null;
  const defaultAmount = String(selected?.cost ?? '0');
  const amountText = paidAmount.trim() || defaultAmount;
  const amountMinor = parseAmountMinor(amountText);

  const pickReferral = (id: string) => {
    setSelectedId(id);
    setPaidAmount('');
    setPaymentMethod('cash');
  };

  const collectMutation = useMutation({
    mutationFn: (payload: { referralId: string; cost: string; paymentMethod: PaymentMethod }) =>
      config.collectPayment(orgId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['diagnostics', 'payments', config.kind, orgId] });
      queryClient.invalidateQueries({ queryKey: ['diagnostics'] });
      queryClient.invalidateQueries({ queryKey: ['diagnostics', 'center-dashboard', orgId] });
      queryClient.invalidateQueries({ queryKey: ['diagnostics', 'cash-register', config.kind, orgId] });
      toast.success(`Оплата ${amountMinor === null ? '' : formatMinor(amountMinor)} записана`);
      setSelectedId('');
      setPaidAmount('');
      setPaymentMethod('cash');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (paymentsQuery.isPending) return <Skeleton className="h-64" />;
  if (paymentsQuery.isError) {
    return <QueryError what="очередь оплаты" onRetry={() => paymentsQuery.refetch()} />;
  }

  return (
    <>
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
      <div className="lg:col-span-2">
        <Card padding="md">
          <h3 className="mb-3 text-sm font-semibold text-txt-primary">Очередь оплаты ({referrals.length})</h3>
          {referrals.length === 0 ? (
            <div className="flex h-32 items-center justify-center text-sm text-txt-muted">Нет неоплаченных направлений</div>
          ) : (
            <div className="max-h-[520px] space-y-2 overflow-y-auto pr-1">
              {referrals.map((referral: any) => {
                const active = referral.id === selectedId;
                return (
                  <button
                    key={referral.id}
                    type="button"
                    onClick={() => pickReferral(referral.id)}
                    className={`min-h-11 w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${active ? 'border-dv-gold bg-dv-gold/10' : 'border-bdr-subtle bg-surface-1/40 hover:border-dv-gold/40'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-txt-primary">{referral.patientName || 'Пациент'}</span>
                      <Badge variant="outline" className="shrink-0 border-bdr-subtle text-txt-muted">{referral.status}</Badge>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-txt-muted">
                      <span className="truncate">{referral.studyType || '—'}</span>
                      <span className="shrink-0 font-semibold text-txt-primary">{Number(referral.cost || 0).toLocaleString('ru-RU')} ₸</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <div className="lg:col-span-3">
        <Card padding="lg" className="h-full">
          {!selected ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-2 text-center text-txt-muted">
              <ReceiptText size={40} className="opacity-20" />
              <p className="text-sm">Выберите направление, чтобы принять оплату</p>
            </div>
          ) : (
            <>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold text-txt-primary">Касса — {selected.patientName || 'Пациент'}</h3>
                  <p className="mt-0.5 text-xs text-txt-muted">{selected.studyType || 'Услуга'} · {new Date(selected.createdAt).toLocaleDateString('ru-RU')}</p>
                </div>
                <Badge variant="outline" className="border-dv-gold/30 text-dv-gold">Приём оплаты</Badge>
              </div>

              <div className="mb-5 flex items-center justify-between gap-3 border-b border-bdr-subtle py-3 text-sm">
                <span className="text-txt-muted">Стоимость направления</span>
                <span className="font-semibold text-txt-primary">{Number(selected.cost || 0).toLocaleString('ru-RU')} ₸</span>
              </div>

              <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs text-txt-muted">
                  <span>Фактически принято, ₸</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={paidAmount}
                    onChange={(event) => setPaidAmount(event.target.value)}
                    placeholder={defaultAmount}
                    className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary focus:outline-none focus:ring-1 focus:ring-dv-gold"
                  />
                </label>
                <label className="block space-y-1 text-xs text-txt-muted">
                  <span>Способ оплаты</span>
                  <select
                    value={paymentMethod}
                    onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)}
                    className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary focus:outline-none focus:ring-1 focus:ring-dv-gold"
                  >
                    <option value="cash">Наличные</option>
                    <option value="card">Банковская карта</option>
                    <option value="other">Другой способ</option>
                  </select>
                </label>
              </div>

              <div className="mb-5 flex items-center justify-between rounded-xl border border-bdr-subtle bg-surface-1 p-4">
                <span className="text-sm font-medium text-txt-primary">К оплате</span>
                <span className="text-xl font-bold tabular-nums text-txt-primary">
                  {amountMinor === null ? '—' : formatMinor(amountMinor)}
                </span>
              </div>

              <p className="mb-4 text-xs leading-relaxed text-txt-muted">
                Способ и сумма оплаты сохраняются в кассовом журнале выбранного центра или лаборатории. Комиссия DentVision рассчитывается отдельно по утверждённым правилам и не задаётся кассиром вручную.
              </p>

              <Button
                variant="primary"
                className="min-h-11 w-full"
                icon={<Wallet size={16} />}
                loading={collectMutation.isPending}
                disabled={collectMutation.isPending || amountMinor === null || amountMinor <= 0n}
                onClick={() => collectMutation.mutate({ referralId: selected.id, cost: amountText, paymentMethod })}
              >
                Принять оплату {amountMinor === null ? '' : formatMinor(amountMinor)}
              </Button>
            </>
          )}
        </Card>
      </div>
    </div>
    {config.kind === 'CENTER' && <DiagnosticCenterBookingCashier centerId={orgId} />}
    </>
  );
}
