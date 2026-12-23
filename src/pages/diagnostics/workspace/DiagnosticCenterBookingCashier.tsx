import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, ReceiptText, Wallet } from 'lucide-react';

import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { QueryError } from '@/components/ui/ds/QueryError';
import { Skeleton } from '@/components/ui/ds/Skeleton';
import { useToast } from '@/components/ui/ds/Toast';
import * as api from '@/utils/api';
import { formatKztMinor } from '@/lib/formatters';

type PaymentMethod = 'cash' | 'card' | 'other';

interface Props {
  centerId: string;
}

export function DiagnosticCenterBookingCashier({ centerId }: Props) {
  const qc = useQueryClient();
  const toast = useToast();
  const [selectedId, setSelectedId] = useState('');
  const [methods, setMethods] = useState<Record<string, PaymentMethod>>({});
  const query = useQuery({
    queryKey: ['diagnostics', 'center-cashier-bookings', centerId],
    queryFn: () => api.getDiagnosticsCenterCashierBookings(centerId),
    enabled: Boolean(centerId),
    refetchInterval: 45_000,
  });
  const bookings = (query.data?.data || query.data || []) as api.DiagnosticCenterCashierBooking[];
  const selected = bookings.find((booking) => booking.id === selectedId) || null;
  const collect = useMutation({
    mutationFn: (payload: { bookingId: string; paymentMethod: PaymentMethod }) =>
      api.collectDiagnosticsCenterBookingCashPayment(centerId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['diagnostics', 'center-cashier-bookings', centerId] });
      qc.invalidateQueries({ queryKey: ['diagnostics', 'cash-register', 'CENTER', centerId] });
      qc.invalidateQueries({ queryKey: ['diagnostics', 'center-finance', centerId] });
      toast.success('Оплата самостоятельной записи зарегистрирована');
      setSelectedId('');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (query.isPending) return <Card padding="md"><Skeleton className="h-36" /></Card>;
  if (query.isError) return <QueryError what="самостоятельные записи к оплате" onRetry={() => query.refetch()} />;

  return (
    <Card padding="md" className="space-y-4 rounded-2xl border border-bdr-subtle bg-surface-raised shadow-elev-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-txt-primary">Самостоятельные записи центра</h3>
          <p className="mt-1 text-xs text-txt-muted">Прямые и публичные записи без направления клиники</p>
        </div>
        <Badge variant="outline">{bookings.length} к оплате</Badge>
      </div>
      {!bookings.length ? (
        <p className="py-5 text-center text-sm text-txt-muted">Нет подтверждённых неоплаченных самостоятельных записей.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
          <div className="max-h-[420px] space-y-2 overflow-y-auto">
            {bookings.map((booking) => (
              <button
                key={booking.id}
                type="button"
                aria-pressed={selectedId === booking.id}
                onClick={() => setSelectedId(booking.id)}
                className={`min-h-11 w-full rounded-xl border px-3 py-3 text-left transition-[border-color,background-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50 ${selectedId === booking.id ? 'border-dv-gold/50 bg-dv-gold/10 shadow-elev-1' : 'border-bdr-subtle bg-surface-1/40 hover:border-dv-gold/35 hover:bg-surface-raised-hover'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-txt-primary">{booking.patientName}</span>
                  <Badge variant="outline">{booking.source === 'WALK_IN' ? 'Без записи' : 'Онлайн'}</Badge>
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-txt-muted">
                  <span><CalendarClock size={12} className="mr-1 inline" />{new Date(booking.date).toLocaleDateString('ru-RU')} · {booking.time}</span>
                  <strong className="text-txt-primary">{booking.priceMinorSnapshot ? formatKztMinor(booking.priceMinorSnapshot) : 'Цена не закреплена'}</strong>
                </div>
              </button>
            ))}
          </div>
          <div className="rounded-2xl border border-bdr-subtle bg-surface-2/35 p-4 shadow-inner sm:p-5">
            {!selected ? (
              <div className="flex min-h-48 flex-col items-center justify-center gap-2 text-center text-txt-muted">
                <ReceiptText size={36} className="opacity-20" />
                <p className="text-sm">Выберите самостоятельную запись</p>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <h4 className="text-sm font-semibold text-txt-primary">{selected.patientName}</h4>
                  <p className="mt-1 text-xs text-txt-muted">{new Date(selected.date).toLocaleDateString('ru-RU')} · {selected.time} · {selected.source === 'WALK_IN' ? 'Самостоятельная запись' : 'Публичная запись'}</p>
                </div>
                <div className="flex items-center justify-between gap-2 border-y border-bdr-subtle py-3 text-sm">
                  <span className="text-xs font-medium uppercase tracking-[0.08em] text-txt-muted">Цена из снимка записи</span>
                  <strong className="text-txt-primary">{selected.priceMinorSnapshot ? formatKztMinor(selected.priceMinorSnapshot) : 'Не указана'}</strong>
                </div>
                <label className="block space-y-1 text-xs text-txt-muted">
                  <span>Способ оплаты</span>
                  <select
                    value={methods[selected.id] || 'cash'}
                    onChange={(event) => setMethods((current) => ({ ...current, [selected.id]: event.target.value as PaymentMethod }))}
                    className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-0 px-3 text-sm text-txt-primary"
                  >
                    <option value="cash">Наличные</option>
                    <option value="card">Банковская карта</option>
                    <option value="other">Другой способ</option>
                  </select>
                </label>
                <Button
                  variant="primary"
                  className="min-h-11 w-full"
                  icon={<Wallet size={16} />}
                  loading={collect.isPending}
                  disabled={collect.isPending || !selected.priceMinorSnapshot || BigInt(selected.priceMinorSnapshot) <= 0n}
                  onClick={() => collect.mutate({ bookingId: selected.id, paymentMethod: methods[selected.id] || 'cash' })}
                >
                  Принять оплату {selected.priceMinorSnapshot ? formatKztMinor(selected.priceMinorSnapshot) : ''}
                </Button>
                <p className="text-[11px] leading-relaxed text-txt-muted">
                  Регистрируется фактически принятая центром оплата. Она не увеличивает баланс выплаты DentVision и не создаёт платформенную комиссию повторно.
                </p>
                {collect.isError && <p className="text-xs text-error">{collect.error instanceof Error ? collect.error.message : 'Не удалось принять оплату'}</p>}
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

export default DiagnosticCenterBookingCashier;
