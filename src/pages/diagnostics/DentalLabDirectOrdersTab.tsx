import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BriefcaseBusiness, CalendarClock, ClipboardList, RefreshCw, UserRound, Wallet } from 'lucide-react';
import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { QueryError } from '@/components/ui/ds/QueryError';
import {
  assignLabPlatformDirectOrderTechnician,
  getLabPlatformDirectOrders,
  getLabPlatformTeam,
  updateLabPlatformDirectOrderStatus,
  recordLabPlatformDirectOrderPayment,
  type DentalLabDirectOrder,
  type DentalLabDirectOrderStatus,
} from '@/utils/labPlatformApi';

const STATUS_LABEL: Record<DentalLabDirectOrderStatus, string> = {
  accepted: 'Принят',
  in_progress: 'В производстве',
  qc: 'Контроль качества',
  ready: 'Готов',
  remake: 'Переделка',
  delayed: 'Задержан',
  cancelled: 'Отменён',
  completed: 'Завершён',
};
const STATUS_ACTION: Record<DentalLabDirectOrderStatus, string> = {
  accepted: 'Принять в производство',
  in_progress: 'Передать в QC',
  qc: 'На QC',
  ready: 'Выдать практике',
  remake: 'Запустить переделку',
  delayed: 'Возобновить',
  cancelled: 'Отменён',
  completed: 'Завершён',
};
const money = (minor: string) => (Number(minor || 0) / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₸';
const date = (value: string | null) => value ? new Date(value).toLocaleDateString('ru-RU') : 'Не указан';

export default function DentalLabDirectOrdersTab({ cacheScope, canAssignTechnician, canViewCommercials, canManageFinance }: { cacheScope: string; canAssignTechnician: boolean; canViewCommercials: boolean; canManageFinance: boolean }) {
  const qc = useQueryClient();
  const [technicians, setTechnicians] = useState<Record<string, string>>({});
  const [paymentMethods, setPaymentMethods] = useState<Record<string, 'cash' | 'card' | 'other'>>({});
  const orders = useQuery({
    queryKey: ['lab-platform', cacheScope, 'direct-orders'],
    queryFn: getLabPlatformDirectOrders,
    refetchInterval: 30_000,
  });
  const team = useQuery({
    queryKey: ['lab-platform', cacheScope, 'team'],
    queryFn: getLabPlatformTeam,
    enabled: canAssignTechnician,
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: DentalLabDirectOrderStatus }) => updateLabPlatformDirectOrderStatus(id, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lab-platform', cacheScope, 'direct-orders'] }),
  });
  const technicianMutation = useMutation({
    mutationFn: ({ id, technicianId }: { id: string; technicianId: string | null }) => assignLabPlatformDirectOrderTechnician(id, technicianId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lab-platform', cacheScope, 'direct-orders'] }),
  });
  const paymentMutation = useMutation({
    mutationFn: ({ id, method }: { id: string; method: 'cash' | 'card' | 'other' }) => recordLabPlatformDirectOrderPayment(id, method),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lab-platform', cacheScope] }),
  });

  if (orders.isLoading) return <Card padding="lg"><div className="h-36 animate-pulse rounded-xl bg-surface-2" /></Card>;
  if (orders.isError) return <QueryError what="самостоятельные B2B-заказы" onRetry={() => orders.refetch()} />;

  const rows = orders.data || [];
  const active = rows.filter((order) => !['completed', 'cancelled'].includes(order.status)).length;
  const unpaid = rows.filter((order) => order.paymentStatus === 'unpaid').length;
  const allowedTechnicians = (team.data || []).filter((member) => ['technician', 'lab_technician', 'dental_lab_technician'].includes(String(member.role || '').toLowerCase()));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        <Card padding="md"><div className="flex items-center gap-2 text-xs text-txt-muted"><BriefcaseBusiness size={14} /> Прямые B2B-заказы</div><p className="mt-2 text-2xl font-semibold">{rows.length}</p></Card>
        <Card padding="md"><div className="flex items-center gap-2 text-xs text-txt-muted"><ClipboardList size={14} /> В работе</div><p className="mt-2 text-2xl font-semibold">{active}</p></Card>
        {canViewCommercials && <Card padding="md"><div className="flex items-center gap-2 text-xs text-txt-muted"><Wallet size={14} /> Ожидают оплаты</div><p className="mt-2 text-2xl font-semibold">{unpaid}</p></Card>}
      </div>
      <div className="flex items-center justify-between gap-3">
        <div><h2 className="text-base font-semibold">Заказы внешних практик</h2><p className="mt-1 text-xs text-txt-muted">Отдельная очередь, не связанная с пациентскими и клиническими LabOrder.</p></div>
        <Button size="sm" variant="secondary" onClick={() => orders.refetch()}><RefreshCw size={14} /> Обновить</Button>
      </div>
      {rows.length === 0 && <Card padding="lg"><div className="flex min-h-32 flex-col items-center justify-center text-center"><BriefcaseBusiness size={30} className="text-txt-ghost" /><p className="mt-3 text-sm text-txt-muted">Прямых заказов пока нет.</p><p className="mt-1 text-xs text-txt-ghost">Новые заказы появятся здесь, когда внешняя практика примет вашу смету.</p></div></Card>}
      <div className="grid gap-3 xl:grid-cols-2">
        {rows.map((order: DentalLabDirectOrder) => (
          <Card key={order.id} padding="md" className="border-bdr-subtle">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><p className="text-sm font-semibold">{order.practiceName}</p><p className="mt-1 break-all font-mono text-[10px] text-txt-ghost">{order.id}</p><p className="mt-1 text-xs text-txt-muted">{order.serviceName || 'Индивидуальная работа'} · {order.quantity} ед.</p></div>
              <Badge variant={order.status === 'completed' ? 'success' : order.status === 'delayed' ? 'warning' : 'outline'}>{STATUS_LABEL[order.status] || order.status}</Badge>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {canViewCommercials && order.canViewCommercials && <>
                <div><p className="text-[10px] text-txt-muted">Согласованная сумма</p><p className="mt-1 text-base font-semibold">{money(order.acceptedAmountMinor || '0')}</p></div>
                <div><p className="text-[10px] text-txt-muted">Оплата</p><p className="mt-1 text-sm font-medium">{order.paymentStatus === 'unpaid' ? 'Не оплачено' : order.paymentStatus === 'paid' ? 'Оплачено' : order.paymentStatus}</p>
                  {order.paymentMethod && <p className="mt-1 text-[10px] text-txt-muted">Способ: {order.paymentMethod === 'cash' ? 'наличные' : order.paymentMethod === 'card' ? 'карта' : order.paymentMethod} · {order.paymentAt ? new Date(order.paymentAt).toLocaleString('ru-RU') : ''}</p>}
                </div>
              </>}
              <div><p className="text-[10px] text-txt-muted">Филиал</p><p className="mt-1 text-xs">{order.branchName || 'Не указан'}</p></div>
              <div><p className="text-[10px] text-txt-muted">Плановое завершение</p><p className="mt-1 flex items-center gap-1 text-xs"><CalendarClock size={12} /> {date(order.targetCompletionAt)}</p></div>
            </div>
            {canManageFinance && canViewCommercials && order.canViewCommercials && order.paymentStatus === 'unpaid' && (
              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-bdr-subtle bg-surface-1 p-3">
                <select
                  aria-label="Способ оплаты прямого заказа"
                  value={paymentMethods[order.id] || 'cash'}
                  onChange={(event) => setPaymentMethods((current) => ({ ...current, [order.id]: event.target.value as 'cash' | 'card' | 'other' }))}
                  className="min-h-9 min-w-0 flex-1 rounded-lg border border-bdr-subtle bg-surface-0 px-2 text-xs"
                >
                  <option value="cash">Наличные</option>
                  <option value="card">Банковская карта</option>
                  <option value="other">Другой способ</option>
                </select>
                <Button size="sm" variant="primary" disabled={paymentMutation.isPending} loading={paymentMutation.isPending && paymentMutation.variables?.id === order.id}
                  onClick={() => paymentMutation.mutate({ id: order.id, method: paymentMethods[order.id] || 'cash' })}>
                  Зафиксировать полную оплату
                </Button>
                <p className="w-full text-[10px] leading-relaxed text-txt-muted">Будет зарегистрирована вся согласованная сумма заказа. Частичная оплата в этом действии не поддерживается.</p>
                {paymentMutation.isError && paymentMutation.variables?.id === order.id && <p className="w-full text-xs text-error">{paymentMutation.error instanceof Error ? paymentMutation.error.message : 'Не удалось зарегистрировать оплату'}</p>}
              </div>
            )}
            {(order.contactName || order.contactPhone) && <div className="mt-3 rounded-lg bg-surface-1 p-3 text-xs"><p className="font-medium">{order.contactName}</p><p className="mt-1 text-txt-muted">{order.contactPhone}{order.contactEmail ? ' · ' + order.contactEmail : ''}</p></div>}
            {order.specification && <div className="mt-3"><p className="text-[10px] text-txt-muted">Техническое задание</p><p className="mt-1 whitespace-pre-wrap text-xs leading-5">{order.specification}</p></div>}
            {order.requestedMaterial && <p className="mt-2 text-xs text-txt-muted">Материал: {order.requestedMaterial}</p>}
            {order.allowedTransitions.length > 0 && <div className="mt-4 flex flex-wrap gap-2">
              {order.allowedTransitions.map((nextStatus) => <Button key={nextStatus} size="sm" variant="secondary" loading={statusMutation.isPending && statusMutation.variables?.id === order.id} disabled={statusMutation.isPending} onClick={() => statusMutation.mutate({ id: order.id, status: nextStatus })}>{STATUS_ACTION[nextStatus] || STATUS_LABEL[nextStatus]}</Button>)}
            </div>}
            {canAssignTechnician && <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-bdr-subtle pt-3">
              <UserRound size={14} className="text-txt-muted" />
              <select value={technicians[order.id] ?? order.assignedTechnicianId ?? ''} onChange={(event) => { const value = event.target.value; setTechnicians((current) => ({ ...current, [order.id]: value })); technicianMutation.mutate({ id: order.id, technicianId: value || null }); }} disabled={technicianMutation.isPending} className="min-h-9 min-w-0 flex-1 rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-xs">
                <option value="">Не назначен</option>
                {allowedTechnicians.map((member) => <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>)}
              </select>
              {technicianMutation.isPending && <span className="text-[10px] text-txt-muted">Сохранение…</span>}
            </div>}
            {order.events.length > 0 && <div className="mt-3 border-t border-bdr-subtle pt-3"><p className="text-[10px] font-semibold text-txt-muted">История</p><div className="mt-2 space-y-1">{order.events.map((event) => <p key={event.id} className="text-[10px] text-txt-muted">{new Date(event.createdAt).toLocaleString('ru-RU')} · {STATUS_LABEL[event.toStatus as DentalLabDirectOrderStatus] || event.toStatus}{event.note ? ' · ' + event.note : ''}</p>)}</div></div>}
          </Card>
        ))}
      </div>
    </div>
  );
}
