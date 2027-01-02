import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, AlertTriangle, ArrowRight, BriefcaseBusiness, CheckCircle2, Clock3, FlaskConical, History, Inbox, PackageCheck, RefreshCw, ShieldCheck, Truck, Users, Wallet, Wrench } from 'lucide-react';
import { Card } from '@/components/ui/ds/Card';
import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Tabs } from '@/components/ui/ds/Misc';
import { PageHeader, StatCard } from '@/components/ui/ds/StatCard';
import { QueryError } from '@/components/ui/ds/QueryError';
import { Skeleton } from '@/components/ui/ds/Skeleton';
import { getLabPlatformDashboard, getLabPlatformFinance, getLabPlatformFinanceLedger, getLabPlatformFinancePeriodCloses, recordLabPlatformFinanceRefund, closeLabPlatformFinancePeriod, getLabPlatformOrderLifecycle, getLabPlatformOrders, getLabPlatformTeam, assignLabTechnician, issueLabPlatformInvoice, requestLabPlatformPayout, updateLabPlatformOrderStatus, updateLabPlatformQualityControl, updateLabPlatformRemakeRequest, createLabPlatformShipment, confirmLabPlatformDelivery, type LabPlatformOrder } from '@/utils/labPlatformApi';
import DentalLabServicesTab from './DentalLabServicesTab';
import DentalLabMaterialsTab from './DentalLabMaterialsTab';
import DentalLabInquiriesTab from './DentalLabInquiriesTab';
import DentalLabDirectOrdersTab from './DentalLabDirectOrdersTab';
import { PartnerFinanceControls } from './PartnerFinanceControls';
import { useEcosystemUrlContext } from '@/hooks/useEcosystemUrlContext';
import { useAuth } from '@/store/auth.store';
import { PartnerBranchSubscriptionBilling } from '@/components/billing/PartnerBranchSubscriptionBilling';
import EcosystemRelationRail from '@/components/ecosystem/EcosystemRelationRail';
import { WorkspaceRoleStart } from '@/components/workspaces/WorkspaceRoleStart';
import WorkflowCoachCard from '@/components/onboarding/WorkflowCoachCard';
import { buildRoleOnboardingContextIdentity, reportRoleOnboardingTaskVerified } from '@/lib/roleOnboardingVerification';
import { MemberAccessDialog } from '@/components/team/MemberAccessDialog';
import { useIam } from '@/iam';
import { getDentalLabAvailableTabs, hasDentalLabRole, resolveDentalLabRoleCapabilities, resolveDentalLabRoleLabel, resolveDentalLabWorkspaceRole, shouldLoadDentalLabProductionDashboard } from '@/lib/dentalLabWorkspaceRole';
import { resolveWorkspaceTab } from '@/lib/workspaceNavigation';
import { DENTAL_LAB_BOARD_STAGES, getVisibleDentalLabBoardStages } from '@/lib/dentalLabBoard';

const STAGES = DENTAL_LAB_BOARD_STAGES;

const NEXT: Record<string, string[]> = {
  pending: ['sent'], sent: ['in_progress'], in_progress: ['try_in', 'adjustment', 'qc', 'remake', 'delayed'],
  try_in: ['adjustment', 'qc', 'remake'], adjustment: ['qc', 'remake'], qc: [], ready: [],
  delivered: [], remake: ['in_progress'], delayed: ['in_progress'],
};

function formatMinor(value: string | number | null | undefined): string {
  const amount = Number(value || 0) / 100;
  return `${amount.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₸`;
}

function payoutAmountToMinor(value: string): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
}

function payoutStatusLabel(status: string): string {
  return ({ requested: 'На рассмотрении', approved: 'Одобрена', paid: 'Выплачена', rejected: 'Отклонена' } as Record<string, string>)[status] || status;
}

function Status({ status }: { status: string }) {
  const tone = status === 'ready' || status === 'delivered' ? 'success' : status === 'delayed' || status === 'remake' ? 'error' : 'outline';
  const label = STAGES.find((s) => s.id === status)?.label || status;
  return <Badge variant={tone as any}>{label}</Badge>;
}

const QC_CHECKS = [
  { id: 'fit', label: 'Посадка и контакт' },
  { id: 'margins', label: 'Краевое прилегание' },
  { id: 'shade', label: 'Цвет и эстетика' },
  { id: 'occlusion', label: 'Окклюзия' },
  { id: 'surface', label: 'Поверхность и полировка' },
  { id: 'documentation', label: 'Комплектность и маркировка' },
] as const;

function QualityControlForm({ busy, onSubmit }: { busy: boolean; onSubmit: (checks: Record<string, boolean>, note: string) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const complete = QC_CHECKS.every((check) => values[check.id] === 'pass' || values[check.id] === 'fail');
  const passed = complete && QC_CHECKS.every((check) => values[check.id] === 'pass');
  const checks = Object.fromEntries(QC_CHECKS.map((check) => [check.id, values[check.id] === 'pass']));
  return (
    <div className="space-y-3 rounded-xl border border-dv-gold/30 bg-surface-2 p-3">
      <div><p className="text-xs font-semibold text-txt-primary">Контроль качества</p><p className="mt-1 text-[11px] text-txt-muted">Каждый пункт требует явной оценки.</p></div>
      <div className="space-y-2">
        {QC_CHECKS.map((check) => (
          <label key={check.id} className="flex items-center justify-between gap-2 text-xs">
            <span className="text-txt-secondary">{check.label}</span>
            <select aria-label={check.label} value={values[check.id] || ''} onChange={(event) => setValues((current) => ({ ...current, [check.id]: event.target.value }))} className="max-w-[150px] rounded-lg border border-bdr-subtle bg-surface-1 px-2 py-1.5 text-xs">
              <option value="">Не проверено</option>
              <option value="pass">Соответствует</option>
              <option value="fail">Не соответствует</option>
            </select>
          </label>
        ))}
      </div>
      <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} maxLength={2000} placeholder="Замечание обязательно при несоответствии" className="w-full rounded-lg border border-bdr-subtle bg-surface-1 p-2 text-xs text-txt-primary" />
      <Button size="sm" variant="primary" className="w-full" disabled={!complete || busy || (!passed && !note.trim())} onClick={() => onSubmit(checks, note)}>{passed ? 'Подтвердить контроль качества' : 'Зафиксировать брак и отправить на переделку'}</Button>
    </div>
  );
}

function OrderCard({
  order, workspaceCacheScope, onStatus, onQc, onRemakeDecision, onDispatch, onConfirmDelivery, onAssignTechnician,
  technicians, canManageQc, canPerformQc, canManageShipping, canManageFinance, canAssignTechnician, canViewDetails,
  onIssueInvoice, invoiceBusy, qcBusy, remakeBusy, shipmentBusy, deliveryBusy, assignmentBusy,
}: {
  order: LabPlatformOrder;
  workspaceCacheScope: string;
  onStatus: (id: string, status: string) => void;
  onQc: (id: string, checks: Record<string, boolean>, note: string) => void;
  onRemakeDecision: (id: string, decision: 'accept' | 'reject', note: string) => void;
  onDispatch: (id: string, body: { method: 'COURIER' | 'PICKUP'; carrier?: string; trackingNumber?: string; trackingUrl?: string }) => void;
  onConfirmDelivery: (id: string, body: { proofUrl: string; recipientName: string; note?: string }) => void;
  onAssignTechnician: (id: string, technicianId: string | null) => void;
  technicians: Array<{ id: string; firstName: string; lastName: string; role?: string }>;
  canManageQc: boolean;
  canPerformQc: boolean;
  canManageShipping: boolean;
  canManageFinance: boolean;
  canAssignTechnician: boolean;
  canViewDetails: boolean;
  qcBusy: boolean;
  remakeBusy: boolean;
  shipmentBusy: boolean;
  deliveryBusy: boolean;
  assignmentBusy: boolean;
  invoiceBusy: boolean;
  onIssueInvoice: (id: string) => void;
}) {
  const [responseNote, setResponseNote] = useState('');
  const [shipmentMethod, setShipmentMethod] = useState<'COURIER' | 'PICKUP'>('COURIER');
  const [carrier, setCarrier] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const lifecycleQuery = useQuery({
    queryKey: ['lab-platform', workspaceCacheScope, 'lifecycle', order.id],
    queryFn: () => getLabPlatformOrderLifecycle(order.id),
    enabled: detailsOpen && canViewDetails,
  });
  const next = NEXT[order.status] || [];
  const primary = next.find((s) => !['remake', 'delayed'].includes(s));
  const shipment = order.shipment;
  const clinicAcceptedCurrentShipment = Boolean(
    order.clinicAcceptance?.status === 'accepted'
    && order.clinicAcceptance.shipmentId === shipment?.id
    && shipment?.status === 'delivered'
    && shipment.deliveredAt
    && shipment.proofUrl
    && shipment.recipientName,
  );
  const shipmentLabel = shipment?.status === 'delivered' ? 'Вручено'
    : shipment?.status === 'ready_for_pickup' ? 'Ожидает самовывоза'
    : shipment?.status === 'dispatched' ? 'Передано перевозчику' : '';

  return (
    <Card padding="md" className="space-y-4 rounded-2xl border border-bdr-subtle bg-surface-raised shadow-elev-1">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-txt-primary">{order.type || 'Лабораторная работа'}</p>
          <p className="mt-1 text-xs text-txt-muted">{order.patientName || 'Пациент'} · {order.clinicName || 'Клиника'}</p>
          {order.serviceName && <p className="mt-1 text-xs text-txt-secondary">{order.serviceName}{order.servicePriceSnapshot != null ? ` · ${Number(order.servicePriceSnapshot).toLocaleString('ru-RU')} ₸` : ''}</p>}
          {order.invoice ? <div className="mt-2 rounded-lg border border-bdr-subtle bg-surface-2 p-2"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-txt-primary">Счёт {order.invoice.invoiceNumber}</p><Badge variant={order.invoice.status === 'paid' ? 'success' : order.invoice.status === 'refunded' ? 'error' : order.invoice.status === 'issued' ? 'warning' : 'outline'}>{order.invoice.status === 'paid' ? 'Оплачен' : order.invoice.status === 'issued' ? 'Ожидает оплаты' : order.invoice.status === 'partially_refunded' ? 'Частичный возврат' : order.invoice.status === 'refunded' ? 'Возвращён' : order.invoice.status}</Badge></div><p className="mt-1 text-xs text-txt-secondary">{(Number(BigInt(order.invoice.amountMinor)) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₸ · {new Date(order.invoice.issuedAt).toLocaleDateString('ru-RU')}</p></div> : order.status === 'delivered' && canManageFinance && clinicAcceptedCurrentShipment ? <Button size="sm" variant="primary" className="mt-2 w-full" disabled={invoiceBusy} loading={invoiceBusy} onClick={() => onIssueInvoice(order.id)}>Выставить счёт клинике</Button> : order.status === 'delivered' && canManageFinance ? <p className="mt-2 rounded-lg bg-surface-2 p-2 text-[11px] text-txt-muted">Счёт будет доступен после подтверждения клиникой последней поставки.</p> : null}
      {order.payment?.status === 'paid' && <div className="mt-2 flex flex-wrap items-center gap-2"><Badge variant="success">Оплачено</Badge><span className="text-[11px] text-txt-muted">{new Date(order.payment.paidAt).toLocaleString('ru-RU')}</span></div>}
        </div>
        <Status status={order.status} />
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="min-w-0 rounded-xl border border-bdr-subtle bg-surface-2/70 p-3"><span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-txt-muted">Зуб</span><div className="mt-1.5 font-semibold tabular-nums text-txt-primary">{order.toothNumber || '—'}</div></div>
        <div className="min-w-0 rounded-xl border border-bdr-subtle bg-surface-2/70 p-3"><span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-txt-muted">Материал</span><div className="mt-1.5 truncate font-semibold text-txt-primary">{order.material || '—'}</div></div>
      </div>
      {order.deadline && <div className="flex items-center gap-2 text-xs text-txt-muted"><Clock3 size={13} /> Дедлайн {new Date(order.deadline).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>}
      {canAssignTechnician && (
        <label className="block space-y-1 text-xs text-txt-secondary">Ответственный техник
          <select aria-label={`Ответственный техник для заказа ${order.id}`} value={order.technicianId || ''} disabled={assignmentBusy} onChange={(event) => onAssignTechnician(order.id, event.target.value || null)} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary shadow-sm focus-visible:border-dv-gold/40">
            <option value="">Не назначен</option>
            {technicians.map((member) => <option key={member.id} value={member.id}>{member.firstName} {member.lastName} · {member.role || 'техник'}</option>)}
          </select>
          {!technicians.length && <span className="text-[11px] text-txt-muted">Добавьте сотрудника с ролью техника, CAD-дизайнера или керамиста.</span>}
        </label>
      )}
      {order.remakeRequest?.status === 'requested' && <div className="space-y-2 rounded-lg border border-warning/30 bg-warning/5 p-3"><p className="text-xs font-semibold text-txt-primary">Клиника запросила переделку</p><p className="text-xs text-txt-secondary">{order.remakeRequest.reason}</p>{canManageQc ? <><textarea className="min-h-20 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-xs text-txt-primary" value={responseNote} onChange={event => setResponseNote(event.target.value)} maxLength={2000} placeholder="Комментарий лаборатории; при отклонении обязателен" /><div className="flex flex-wrap gap-2"><Button size="sm" disabled={remakeBusy} onClick={() => onRemakeDecision(order.id, 'accept', responseNote)}>Принять переделку</Button><Button size="sm" variant="outline" disabled={remakeBusy || responseNote.trim().length < 5} onClick={() => onRemakeDecision(order.id, 'reject', responseNote)}>Отклонить запрос</Button></div></> : <p className="text-xs text-txt-muted">Ожидает решения владельца или менеджера лаборатории.</p>}</div>}
      {order.remakeRequest?.status === 'rejected' && <p className="rounded-lg bg-surface-2 p-2 text-xs text-txt-muted">Запрос переделки отклонён: {order.remakeRequest.responseNote || 'без комментария'}</p>}
      {order.status === 'qc' && (canPerformQc ? <QualityControlForm busy={qcBusy} onSubmit={(checks, note) => onQc(order.id, checks, note)} /> : <p className="rounded-lg bg-surface-2 p-3 text-xs text-txt-muted">Ожидает проверки владельцем или управляющим лаборатории.</p>)}

      {order.status === 'ready' && !shipment && canManageShipping && (
        <div className="space-y-3 rounded-xl border border-bdr-subtle bg-surface-2 p-3">
          <div>
            <p className="text-xs font-semibold text-txt-primary">Оформить выдачу заказа</p>
            <p className="mt-1 text-[11px] text-txt-muted">Статус «Доставлено» появится только после подтверждения получателя.</p>
          </div>
          <label className="block space-y-1 text-xs text-txt-secondary">Способ передачи
            <select value={shipmentMethod} onChange={(event) => setShipmentMethod(event.target.value as 'COURIER' | 'PICKUP')} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
              <option value="COURIER">Курьер / транспортная компания</option>
              <option value="PICKUP">Самовывоз из лаборатории</option>
            </select>
          </label>
          {shipmentMethod === 'COURIER' && <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-txt-secondary">Перевозчик
              <input value={carrier} onChange={(event) => setCarrier(event.target.value)} maxLength={100} placeholder="Название службы доставки" className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
            <label className="space-y-1 text-xs text-txt-secondary">Трек-номер
              <input value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} maxLength={120} placeholder="Номер отправления" className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
            <label className="space-y-1 text-xs text-txt-secondary sm:col-span-2">Ссылка отслеживания (HTTPS)
              <input value={trackingUrl} onChange={(event) => setTrackingUrl(event.target.value)} type="url" placeholder="https://..." className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
            </label>
          </div>}
          <Button size="sm" variant="primary" className="w-full" disabled={shipmentBusy || (shipmentMethod === 'COURIER' && (carrier.trim().length < 2 || trackingNumber.trim().length < 4))} onClick={() => onDispatch(order.id, { method: shipmentMethod, ...(shipmentMethod === 'COURIER' ? { carrier: carrier.trim(), trackingNumber: trackingNumber.trim(), ...(trackingUrl.trim() ? { trackingUrl: trackingUrl.trim() } : {}) } : {}) })}>
            {shipmentMethod === 'COURIER' ? 'Зарегистрировать отправку' : 'Подготовить к самовывозу'}
          </Button>
        </div>
      )}

      {shipment && (
        <div className="space-y-2 rounded-xl border border-bdr-subtle bg-surface-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-txt-primary">Доставка и выдача</p>
            <Badge variant={shipment.status === 'delivered' ? 'success' : 'warning'}>{shipmentLabel}</Badge>
          </div>
          <div className="space-y-1 text-xs text-txt-secondary">
            <p>Способ: {shipment.method === 'PICKUP' ? 'Самовывоз' : 'Курьерская доставка'}</p>
            {shipment.carrier && <p>Перевозчик: {shipment.carrier}</p>}
            {shipment.trackingNumber && <p>Трек-номер: <span className="font-semibold text-txt-primary">{shipment.trackingNumber}</span></p>}
            {shipment.trackingUrl && <a href={shipment.trackingUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center text-accent underline">Отследить отправление</a>}
            {shipment.recipientName && <p>Получатель: {shipment.recipientName}</p>}
            {shipment.deliveredAt && <p>Вручено: {new Date(shipment.deliveredAt).toLocaleString('ru-RU')}</p>}
            {shipment.proofUrl && <a href={shipment.proofUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center text-accent underline">Открыть подтверждение вручения</a>}
          </div>
          {shipment.status !== 'delivered' && canManageShipping && (
            <div className="space-y-2 border-t border-bdr-subtle pt-3">
              <p className="text-xs font-semibold text-txt-primary">Подтвердить получение</p>
              <label className="block space-y-1 text-xs text-txt-secondary">HTTPS-ссылка на фото, накладную или акт
                <input type="url" value={proofUrl} onChange={(event) => setProofUrl(event.target.value)} placeholder="https://..." className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
              </label>
              <label className="block space-y-1 text-xs text-txt-secondary">ФИО получателя
                <input value={recipientName} onChange={(event) => setRecipientName(event.target.value)} maxLength={120} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
              </label>
              <textarea value={deliveryNote} onChange={(event) => setDeliveryNote(event.target.value)} maxLength={500} rows={2} placeholder="Комментарий (необязательно)" className="w-full rounded-lg border border-bdr-subtle bg-surface-1 p-2 text-xs text-txt-primary" />
              <Button size="sm" variant="primary" className="w-full" disabled={deliveryBusy || proofUrl.trim().length < 8 || recipientName.trim().length < 2} onClick={() => onConfirmDelivery(order.id, { proofUrl: proofUrl.trim(), recipientName: recipientName.trim(), ...(deliveryNote.trim() ? { note: deliveryNote.trim() } : {}) })}>Подтвердить вручение</Button>
            </div>
          )}
        </div>
      )}
      {canViewDetails && (
        <div className="border-t border-bdr-subtle pt-3">
          <Button size="sm" variant="ghost" className="w-full justify-between" onClick={() => setDetailsOpen((value) => !value)}>
            <span className="inline-flex items-center gap-2"><History size={14} /> История и детали</span>
            <span>{detailsOpen ? 'Скрыть' : 'Открыть'}</span>
          </Button>
          {detailsOpen && <div className="mt-3 space-y-3 rounded-lg bg-surface-2 p-3">
            {lifecycleQuery.isLoading && <p className="text-xs text-txt-muted">Загрузка хронологии заказа…</p>}
            {lifecycleQuery.isError && <QueryError what="историю заказа" onRetry={() => lifecycleQuery.refetch()} />}
            {lifecycleQuery.data && <>
              {lifecycleQuery.data.order.notes && <div><p className="text-[11px] font-semibold text-txt-muted">Техническое задание клиники</p><p className="mt-1 whitespace-pre-wrap text-xs text-txt-secondary">{lifecycleQuery.data.order.notes}</p></div>}
              <div>
                <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-txt-primary"><Activity size={14} /> История производства</p>
                <div className="space-y-2">
                  {[
                    ...lifecycleQuery.data.events.map((event) => ({
                      key: `order-${event.id}`,
                      at: event.createdAt,
                      title: `${event.fromStatus ? STAGES.find((stage) => stage.id === event.fromStatus)?.label || event.fromStatus : 'Заказ передан'} → ${STAGES.find((stage) => stage.id === event.toStatus)?.label || event.toStatus}`,
                      note: event.note,
                      actorUserId: event.actorUserId,
                    })),
                    ...lifecycleQuery.data.shipmentEvents.map((event) => ({
                      key: `shipment-${event.id}`,
                      at: event.createdAt,
                      title: event.eventType === 'DISPATCHED' ? 'Передано перевозчику'
                        : event.eventType === 'READY_FOR_PICKUP' ? 'Подготовлено к самовывозу'
                        : event.eventType === 'DELIVERED' ? 'Вручено получателю' : event.eventType,
                      note: event.note,
                      actorUserId: event.actorUserId,
                    })),
                  ].sort((left, right) => new Date(left.at).getTime() - new Date(right.at).getTime()).map((event) => (
                    <div key={event.key} className="border-l-2 border-bdr-subtle pl-3">
                      <p className="text-xs font-medium text-txt-primary">{event.title}</p>
                      {event.note && <p className="mt-1 text-xs text-txt-secondary">{event.note}</p>}
                      <p className="mt-1 text-[10px] text-txt-muted">{new Date(event.at).toLocaleString('ru-RU')} · действие сотрудника {event.actorUserId ? event.actorUserId.slice(0, 8) : ''}</p>
                    </div>
                  ))}
                  {!lifecycleQuery.data.events.length && !lifecycleQuery.data.shipmentEvents.length && <p className="text-xs text-txt-muted">Событий пока нет.</p>}
                </div>
              </div>
              {!!lifecycleQuery.data.shipments.length && <div>
                <p className="mb-2 text-xs font-semibold text-txt-primary">Все отправки и выдачи</p>
                <div className="space-y-2">
                  {lifecycleQuery.data.shipments.map((item, index) => (
                    <div key={item.id} className="rounded-lg border border-bdr-subtle p-2">
                      <p className="text-xs font-medium text-txt-primary">Цикл {index + 1} · {item.method === 'PICKUP' ? 'Самовывоз' : 'Курьерская доставка'}</p>
                      <p className="mt-1 text-[11px] text-txt-muted">{item.status === 'delivered' ? 'Вручено' : item.status === 'ready_for_pickup' ? 'Ожидает самовывоза' : 'В пути'} · {new Date(item.dispatchedAt).toLocaleString('ru-RU')}</p>
                      {item.trackingNumber && <p className="mt-1 text-xs text-txt-secondary">Трек-номер: {item.trackingNumber}</p>}
                      {item.recipientName && <p className="text-xs text-txt-secondary">Получатель: {item.recipientName}</p>}
                      {item.proofUrl && <a href={item.proofUrl} target="_blank" rel="noreferrer" className="text-xs text-accent underline">Доказательство вручения</a>}
                    </div>
                  ))}
                </div>
              </div>}
            </>}
          </div>}
        </div>
      )}
      {primary && order.status !== 'qc' && <Button size="sm" variant="secondary" className="w-full" onClick={() => onStatus(order.id, primary)}>Следующий этап <ArrowRight size={14} /></Button>}
    </Card>
  );
}

export default function DentalLabPlatform() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const validTab = requestedTab === 'priority' || requestedTab === 'team' || requestedTab === 'services' || requestedTab === 'materials' || requestedTab === 'shipping' || requestedTab === 'finance' || requestedTab === 'quality' || requestedTab === 'direct_orders' || requestedTab === 'inquiries' ? requestedTab : 'board';
  const [tab, setTab] = useState(validTab);
  const [filter, setFilter] = useState<string | undefined>();
  const [expandedStages, setExpandedStages] = useState<Record<string, boolean>>({});
  const [accessMember, setAccessMember] = useState<{ id: string; role?: string; firstName: string; lastName: string; email: string } | null>(null);

  const qc = useQueryClient();
  const iam = useIam();
  const canManageTeamAccess = iam.hasPermission('staff.manage');
  const context = useEcosystemUrlContext();
  const { activeWorkspace, user, effectiveRole, role } = useAuth();
  const onboardingContextIdentity = buildRoleOnboardingContextIdentity({ userId: user?.id, workspace: activeWorkspace, effectiveRole, role: String(role || '') });
  // Billing identity and cached permissions follow only the selected workspace.
  const billingOrganizationId = String(activeWorkspace?.organizationId || '');
  const workspaceRoleScope = String(activeWorkspace?.roleKey || activeWorkspace?.role || '');
  const workspaceCacheScope = JSON.stringify([billingOrganizationId, String(activeWorkspace?.scopeId || ''), String(context.branchId || ''), workspaceRoleScope]);
  // The active organization-scoped membership is authoritative. Finance-only
  // roles do not have lab.read and must not request the production dashboard.
  const scopedAccess = resolveDentalLabRoleCapabilities(workspaceRoleScope);
  const hasEffectiveFinanceRead = iam.hasPermission('billing.read');
  const hasEffectiveFinanceManage = iam.hasPermission('billing.manage');
  const dashboardEnabled = shouldLoadDentalLabProductionDashboard(workspaceRoleScope);
  const financeOnly = (scopedAccess.canReadFinance || hasEffectiveFinanceRead) && !dashboardEnabled;
  const dashboard = useQuery({
    queryKey: ['lab-platform', workspaceCacheScope, 'dashboard'],
    queryFn: getLabPlatformDashboard,
    enabled: dashboardEnabled,
    refetchInterval: dashboardEnabled ? 30_000 : false,
  });
  // Backend membershipRole is a compatibility fallback, never an upgrade over
  // the active scoped role selected by IAM.
  const memberRole = resolveDentalLabWorkspaceRole(workspaceRoleScope, dashboard.data?.membershipRole);
  const {
    canManageQc,
    canPerformQc,
    canManageShipping,
    canReadFinance: canReadFinanceByRole,
    canManageFinance,
    canManageServices,
    canReadMaterials,
    canReadProduction,
    canConsumeMaterials,
    canReadOrders,
  } = resolveDentalLabRoleCapabilities(memberRole);
  const canReadFinance = canReadFinanceByRole || hasEffectiveFinanceRead;
  const canManagePartnerFinance = canManageFinance || hasEffectiveFinanceManage;
  const availableTabIdsBase = getDentalLabAvailableTabs(memberRole);
  const availableTabIds = canReadFinance && !availableTabIdsBase.includes('finance')
    ? [...availableTabIdsBase, 'finance']
    : availableTabIdsBase
  const fallbackTab = canPerformQc && !canManageQc ? 'quality'
    : canReadProduction ? 'board'
      : canReadFinance ? 'finance'
        : canManageShipping ? 'shipping'
          : availableTabIds[0] || 'board'
  const availableTabSignature = availableTabIds.join('|')

  useEffect(() => {
    if (dashboardEnabled && (dashboard.isLoading || dashboard.isError || !dashboard.data)) return
    const allowedTabs = availableTabSignature ? availableTabSignature.split('|') : []
    const nextTab = resolveWorkspaceTab(requestedTab, allowedTabs, fallbackTab)
    setTab(nextTab)
    if (requestedTab !== nextTab) {
      const nextParams = new URLSearchParams(searchParams)
      if (nextTab === 'board') nextParams.delete('tab')
      else nextParams.set('tab', nextTab)
      setSearchParams(nextParams, { replace: true })
    }
  }, [requestedTab, availableTabSignature, fallbackTab, dashboardEnabled, dashboard.isLoading, dashboard.isError, dashboard.data, searchParams, setSearchParams])

  const effectiveTab = !canReadProduction && tab === 'board' && canReadFinance ? 'finance'
    : !canReadProduction && tab === 'board' && canManageShipping ? 'shipping'
    : (tab === 'finance' && !canReadFinance)
      || (['team', 'inquiries'].includes(tab) && !canManageQc)
      || (tab === 'services' && !canReadProduction)
      || (tab === 'quality' && !canPerformQc)
      || (tab === 'materials' && !canReadMaterials)
      || (tab === 'direct_orders' && !canReadOrders)
      || (tab === 'shipping' && !canManageShipping)
      || (['board', 'priority'].includes(tab) && !canReadProduction) ? 'board' : tab;
  const orders = useQuery({ queryKey: ['lab-platform', workspaceCacheScope, 'orders', filter], queryFn: () => getLabPlatformOrders(filter), enabled: canReadOrders, refetchInterval: 30_000 });
  const team = useQuery({ queryKey: ['lab-platform', workspaceCacheScope, 'team'], queryFn: getLabPlatformTeam, enabled: canManageQc && (effectiveTab === 'team' || ['board', 'priority'].includes(effectiveTab)) });
  const finance = useQuery({ queryKey: ['lab-platform', workspaceCacheScope, 'finance'], queryFn: getLabPlatformFinance, enabled: effectiveTab === 'finance' && canReadFinance, refetchInterval: 30_000 });
  const statusMutation = useMutation({ mutationFn: ({ id, status }: { id: string; status: string }) => updateLabPlatformOrderStatus(id, status), onSuccess: () => { qc.invalidateQueries({ queryKey: ['lab-platform', workspaceCacheScope] }); } });
  const technicianMutation = useMutation({
    mutationFn: ({ id, technicianId }: { id: string; technicianId: string | null }) => assignLabTechnician(id, technicianId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['lab-platform', workspaceCacheScope] }); },
  });
  const qcMutation = useMutation({ mutationFn: ({ id, checks, note }: { id: string; checks: Record<string, boolean>; note: string }) => updateLabPlatformQualityControl(id, checks, note), onSuccess: () => { qc.invalidateQueries({ queryKey: ['lab-platform', workspaceCacheScope] }); } });
  const remakeMutation = useMutation({ mutationFn: ({ id, decision, note }: { id: string; decision: 'accept' | 'reject'; note: string }) => updateLabPlatformRemakeRequest(id, decision, note), onSuccess: () => { qc.invalidateQueries({ queryKey: ['lab-platform', workspaceCacheScope] }); } });
  const shipmentMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { method: 'COURIER' | 'PICKUP'; carrier?: string; trackingNumber?: string; trackingUrl?: string } }) => createLabPlatformShipment(id, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['lab-platform', workspaceCacheScope] }); },
  });
  const deliveryMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { proofUrl: string; recipientName: string; note?: string } }) => confirmLabPlatformDelivery(id, body),
    onSuccess: () => {
      reportRoleOnboardingTaskVerified('lab.production', onboardingContextIdentity);
      qc.invalidateQueries({ queryKey: ['lab-platform', workspaceCacheScope] });
    },
  });
  const technicians = (team.data || []).filter((member) => hasDentalLabRole(
    member.role,
    'technician',
    'dental_technician',
    'lab_technician',
    'cad_designer',
    'ceramist',
    'orthodontic_technician',
  ));
  const [payoutAmount, setPayoutAmount] = useState('');
  const payoutRequestKey = useRef<string | null>(null);
  useEffect(() => { payoutRequestKey.current = null; setPayoutAmount(''); setExpandedStages({}); }, [workspaceCacheScope]);
  const payoutAmountMinor = payoutAmountToMinor(payoutAmount);
  const invoiceMutation = useMutation({
    mutationFn: (id: string) => issueLabPlatformInvoice(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['lab-platform', workspaceCacheScope] }); },
  });
  const payoutMutation = useMutation({
    mutationFn: () => {
      const idempotencyKey = payoutRequestKey.current ?? (payoutRequestKey.current = crypto.randomUUID());
      return requestLabPlatformPayout(payoutAmount.trim(), idempotencyKey);
    },
    onSuccess: () => {
      payoutRequestKey.current = null;
      setPayoutAmount('');
      qc.invalidateQueries({ queryKey: ['lab-platform', workspaceCacheScope, 'finance'] });
    },
  });

  const grouped = useMemo(() => {
    const map: Record<string, LabPlatformOrder[]> = {};
    for (const stage of STAGES) map[stage.id] = [];
    for (const order of orders.data || []) (map[order.status] ||= []).push(order);
    return map;
  }, [orders.data]);
  // Keep the complete stage filter available, but do not fill the default board
  // with empty columns. Selecting a stage still reveals its explicit empty state.
  const visibleBoardStages = useMemo(
    () => getVisibleDentalLabBoardStages(STAGES, grouped, filter),
    [grouped, filter],
  );

  if (dashboardEnabled && dashboard.isLoading) return (
    <div
      role="status"
      aria-label="Загрузка кабинета зуботехнической лаборатории"
      aria-busy="true"
      className="mx-auto w-full max-w-[1680px] space-y-5 p-3 sm:p-5 xl:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-7 w-64 max-w-full rounded-lg" />
          <Skeleton className="h-4 w-80 max-w-full rounded-md" />
        </div>
        <Skeleton className="h-11 w-28 rounded-xl" />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.8fr)]">
        <Card padding="md" className="space-y-4">
          <Skeleton className="h-6 w-48 rounded-md" />
          <div className="space-y-2">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-20 rounded-xl" />
            ))}
          </div>
        </Card>
        <Card padding="md" className="space-y-4">
          <Skeleton className="h-6 w-36 rounded-md" />
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </Card>
      </div>
    </div>
  );
  if (dashboardEnabled && dashboard.isError) return (
    <div className="mx-auto w-full max-w-[1680px] p-3 sm:p-5 xl:p-6">
      <QueryError what="кабинет лаборатории" onRetry={() => dashboard.refetch()} />
    </div>
  );
  const d = dashboard.data || (financeOnly ? {
    lab: { id: activeWorkspace?.scopeId || '', name: activeWorkspace?.name || 'Зуботехническая лаборатория' },
    membershipRole: workspaceRoleScope,
    totals: { all: 0, active: 0, dueSoon: 0, overdue: 0 },
    byStatus: {},
    priority: [],
  } : undefined);
  if (!d) return <div className="mx-auto w-full max-w-[1680px] p-3 sm:p-5 xl:p-6"><QueryError what="данные кабинета лаборатории" onRetry={() => dashboard.refetch()} /></div>;

  const tabs = [
    ...(canPerformQc ? [{ id: 'quality', label: 'Контроль качества', icon: <CheckCircle2 size={14} /> }] : []),
    ...(canReadProduction ? [
      { id: 'board', label: 'Производство', icon: <Wrench size={14} /> },
      { id: 'priority', label: 'Приоритет', icon: <AlertTriangle size={14} /> },
      { id: 'materials', label: 'Материалы', icon: <PackageCheck size={14} /> },
    ] : []),
    ...(canReadOrders ? [{ id: 'direct_orders', label: 'B2B-заказы', icon: <BriefcaseBusiness size={14} /> }] : []),
    ...(canManageQc ? [
      { id: 'team', label: 'Команда', icon: <Users size={14} /> },
      { id: 'services', label: 'Услуги и цены', icon: <PackageCheck size={14} /> },
      { id: 'inquiries', label: 'Прямые запросы', icon: <Inbox size={14} /> },
    ] : []),
    ...(canManageShipping ? [{ id: 'shipping', label: 'Выдача и доставка', icon: <Truck size={14} /> }] : []),
    ...(canReadFinance ? [{ id: 'finance', label: 'Финансы', icon: <Wallet size={14} /> }] : []),
  ];
  const roleGuide = !canReadProduction && canManageFinance
    ? {
        role: resolveDentalLabRoleLabel(memberRole),
        heading: 'Работайте со счетами и выплатами лаборатории',
        description: 'Ваш основной раздел — финансы. Проверяйте выставленные счета, состояние расчётов и выплаты. Производственные действия остаются у назначенных сотрудников.',
        steps: ['Откройте финансовый раздел', 'Проверьте счета и доступный баланс', 'Подайте заявку на выплату и отслеживайте её статус'],
      }
    : !canReadProduction && canManageShipping
      ? {
          role: resolveDentalLabRoleLabel(memberRole),
          heading: 'Передавайте готовые работы клиникам',
          description: 'Здесь собраны заказы, которые ожидают отправки или выдачи. Фиксируйте перевозчика, отслеживание и подтверждение вручения.',
          steps: ['Откройте выдачу и доставку', 'Зарегистрируйте отправку или самовывоз', 'Подтвердите вручение с доказательством доставки'],
        }
      : canManageQc
        ? {
            role: resolveDentalLabRoleLabel(memberRole),
            heading: 'Управляйте производством и сроками заказов',
            description: 'Начните с производственной доски. Назначайте ответственных, контролируйте контроль качества, переделки и отгрузки.',
            steps: ['Проверьте новые и просроченные заказы', 'Назначьте техника и проконтролируйте качество изготовления', 'Завершите выдачу и проверьте финансовое закрытие'],
          }
        : memberRole.includes('qc')
          ? {
              role: resolveDentalLabRoleLabel(memberRole),
              heading: 'Проверяйте работы, ожидающие контроля качества',
              description: 'Ваш список содержит именно те заказы, которые ожидают контроля качества. Проверьте каждый обязательный пункт, зафиксируйте результат и при несоответствии укажите причину для переделки.',
              steps: ['Откройте очередь контроля качества', 'Проверьте посадку, края, оттенок, окклюзию и комплектность', 'Подтвердите качество работы или оформите переделку с замечанием'],
            }
          : {
              role: resolveDentalLabRoleLabel(memberRole),
              heading: 'Выполняйте назначенные лабораторные работы',
              description: 'Ваш основной рабочий маршрут — приоритетные заказы и материалы. Открывайте карточку работы, проверяйте срок и отмечайте следующий выполненный этап.',
              steps: ['Откройте приоритетные задачи', 'Проверьте срок и требования к работе', 'Обновите статус своего этапа'],
            };

  return (
    <div data-onboarding="dental-lab-workspace" className="mx-auto w-full max-w-[1680px] min-w-0 space-y-5 overflow-x-hidden p-3 sm:p-5 xl:p-6">
      {context.patientId || context.caseId ? <EcosystemRelationRail node="lab-order" title="Клинический контекст заказа" patientId={context.patientId} caseId={context.caseId} branchId={context.branchId} organizationId={context.organizationId} /> : null}
      <PageHeader
        eyebrow="ПАРТНЁРСКИЙ КАБИНЕТ · ЗУБОТЕХНИЧЕСКАЯ ЛАБОРАТОРИЯ"
        title={d.lab.name}
        subtitle="Зуботехническая лаборатория · заказы, производство, контроль качества и выдача"
        icon={<FlaskConical size={22} />}
        actions={(
          <Button
            size="sm"
            variant="ghost"
            className="min-h-11"
            onClick={() => {
              if (dashboardEnabled) dashboard.refetch()
              if (canReadOrders) orders.refetch()
              if (effectiveTab === 'finance' && canReadFinance) finance.refetch()
            }}
          >
            <RefreshCw size={15} /> Обновить
          </Button>
        )}
      />
      <WorkspaceRoleStart
        compact
        roleLabel={roleGuide.role}
        heading={roleGuide.heading}
        description={roleGuide.description}
        steps={roleGuide.steps}
      />
      {dashboardEnabled && <>
      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <StatCard label="В работе" value={d.totals.active} icon={<Wrench size={18} />} />
        <StatCard label="До 48 часов" value={d.totals.dueSoon} icon={<Clock3 size={18} />} tone="warning" />
        <StatCard label="Просрочено" value={d.totals.overdue} icon={<AlertTriangle size={18} />} tone="error" />
        <StatCard label="Готово" value={d.byStatus.ready || 0} icon={<PackageCheck size={18} />} tone="success" />
      </div>
      <Card padding="md" className="border-dv-gold/20 bg-surface-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-sm font-semibold">Контроль производства</p><p className="mt-1 text-xs text-txt-muted">Очередь синхронизирована с клиниками DentVision.</p></div>
          <div className="flex items-center gap-2 text-xs text-txt-muted"><CheckCircle2 size={15} /> {d.totals.all} заказов</div>
        </div>
      </Card>
      </>}
      {effectiveTab === 'board' && <>
        <WorkflowCoachCard
          topic="dentalLabProduction"
          title="Зуботехнический заказ: производство, QC и вручение"
          summary="Готовность изделия, прохождение контроля качества, отправка и подтверждённое вручение — отдельные этапы."
          steps={[
            { title: "Проверьте заказ и техническое задание", detail: "Сверьте изделие, материал, оттенок, файлы, срок и согласованную стоимость. Не начинайте производство по неполному заданию." },
            { title: "Ведите заказ по фактическим этапам", detail: "Назначьте исполнителя и переводите заказ через производство, примерку и коррекцию только после реального завершения соответствующего этапа." },
            { title: "Проведите независимый QC", detail: "Проверьте посадку, края, цвет, окклюзию, поверхность и комплектность. При отказе зафиксируйте причину, отправьте на коррекцию или переделку и повторите QC." },
            { title: "Оформите отправку и подтвердите вручение", detail: "Укажите перевозчика и трек-номер. После фактического вручения сохраните доказательство доставки и имя получателя." },
          ]}
          warning="READY не означает DELIVERED. Нельзя пропускать QC или закрывать переделку простым переводом заказа в готовность."
          className="mb-3"
        />
        <div data-onboarding="dental-lab-production-navigation">
        <Tabs
          size="sm"
          ariaLabel="Фильтр по этапам производства — используйте горизонтальную прокрутку"
          tabs={[
            { id: 'all', label: 'Все' },
            ...STAGES.map((stage) => ({
              id: stage.id,
              label: stage.label,
              count: d.byStatus[stage.id] || 0,
            })),
          ]}
          active={filter || 'all'}
          onChange={(id) => setFilter(id === 'all' ? undefined : id)}
          className="mb-2"
        />
        </div>
        {orders.isLoading ? (
          <Card padding="lg"><p className="m-0 text-sm text-txt-muted">Загружаем производственную очередь…</p></Card>
        ) : orders.isError ? (
          <QueryError what="производственную очередь" onRetry={() => void orders.refetch()} />
        ) : visibleBoardStages.length === 0 ? (
          <Card padding="lg">
            <div className="flex flex-col items-start gap-2">
              <p className="m-0 text-sm font-semibold text-txt-primary">Производственная очередь пока пуста</p>
              <p className="m-0 max-w-2xl text-xs leading-5 text-txt-muted">
                Новые заказы появятся здесь после того, как клиника отправит заявку и лаборатория примет её в работу.
                Этапы производства остаются доступны в фильтре выше.
              </p>
            </div>
          </Card>
        ) : (
          <div data-onboarding="dental-lab-production" className="grid gap-4 xl:grid-cols-4 2xl:grid-cols-6">
            {visibleBoardStages.map((stage) => (
              <section key={stage.id} className="min-w-0 space-y-3 rounded-2xl bg-surface-0/60 p-2">
                <div className="flex items-center justify-between px-1"><h3 className="text-xs font-semibold text-txt-secondary">{stage.label}</h3><Badge variant="outline">{grouped[stage.id]?.length || 0}</Badge></div>
                {(grouped[stage.id] || []).slice(0, expandedStages[stage.id] ? undefined : 20).map((order) => <OrderCard key={order.id} order={order} workspaceCacheScope={workspaceCacheScope} canManageQc={canManageQc} canPerformQc={canPerformQc} canManageShipping={canManageShipping} canManageFinance={canManageFinance} invoiceBusy={invoiceMutation.isPending} onIssueInvoice={(id) => invoiceMutation.mutate(id)} canAssignTechnician={canManageQc} canViewDetails={canManageQc || canReadProduction} technicians={technicians} assignmentBusy={technicianMutation.isPending} onAssignTechnician={(id, technicianId) => technicianMutation.mutate({ id, technicianId })} qcBusy={qcMutation.isPending} remakeBusy={remakeMutation.isPending} shipmentBusy={shipmentMutation.isPending} deliveryBusy={deliveryMutation.isPending} onQc={(id, checks, note) => qcMutation.mutate({ id, checks, note })} onRemakeDecision={(id, decision, note) => remakeMutation.mutate({ id, decision, note })} onStatus={(id, status) => statusMutation.mutate({ id, status })} onDispatch={(id, body) => shipmentMutation.mutate({ id, body })} onConfirmDelivery={(id, body) => deliveryMutation.mutate({ id, body })} />)}
                {(grouped[stage.id]?.length || 0) > 20 && (
                  <Button size="sm" variant="ghost" className="min-h-10 w-full" onClick={() => setExpandedStages((current) => ({ ...current, [stage.id]: !current[stage.id] }))}>
                    {expandedStages[stage.id] ? 'Свернуть' : 'Показать ещё ' + ((grouped[stage.id]?.length || 0) - 20)}
                  </Button>
                )}
                {!grouped[stage.id]?.length && <div className="rounded-xl border border-dashed border-bdr-subtle p-5 text-center text-xs text-txt-muted">На этом этапе пока нет заказов</div>}
              </section>
            ))}
          </div>
        )}
      </>}
      {effectiveTab === 'priority' && <div className="grid gap-3 lg:grid-cols-2">{d.priority.map((order) => <OrderCard key={order.id} order={order} workspaceCacheScope={workspaceCacheScope} canManageQc={canManageQc} canPerformQc={canPerformQc} canManageShipping={canManageShipping} canManageFinance={canManageFinance} invoiceBusy={invoiceMutation.isPending} onIssueInvoice={(id) => invoiceMutation.mutate(id)} canAssignTechnician={canManageQc} canViewDetails={canManageQc || canReadProduction} technicians={technicians} assignmentBusy={technicianMutation.isPending} onAssignTechnician={(id, technicianId) => technicianMutation.mutate({ id, technicianId })} qcBusy={qcMutation.isPending} remakeBusy={remakeMutation.isPending} shipmentBusy={shipmentMutation.isPending} deliveryBusy={deliveryMutation.isPending} onQc={(id, checks, note) => qcMutation.mutate({ id, checks, note })} onRemakeDecision={(id, decision, note) => remakeMutation.mutate({ id, decision, note })} onStatus={(id, status) => statusMutation.mutate({ id, status })} onDispatch={(id, body) => shipmentMutation.mutate({ id, body })} onConfirmDelivery={(id, body) => deliveryMutation.mutate({ id, body })} />)}{!d.priority.length && <Card padding="lg"><p className="text-sm text-txt-muted">Критических работ сейчас нет.</p></Card>}</div>}
      {effectiveTab === 'quality' && <div className="space-y-3">
        <div className="rounded-xl border border-bdr-subtle bg-surface-1 px-4 py-3">
          <p className="text-sm font-semibold text-txt-primary">Ожидают контроля качества</p>
          <p className="mt-1 text-xs text-txt-muted">Проверяйте только заказы на этапе QC. Результат проверки и замечания попадут в историю заказа.</p>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {(orders.data || []).filter((order) => order.status === 'qc').map((order) => <OrderCard key={order.id} order={order} workspaceCacheScope={workspaceCacheScope} canManageQc={canManageQc} canPerformQc={canPerformQc} canManageShipping={canManageShipping} canManageFinance={canManageFinance} invoiceBusy={invoiceMutation.isPending} onIssueInvoice={(id) => invoiceMutation.mutate(id)} canAssignTechnician={canManageQc} canViewDetails={canManageQc || canReadProduction} technicians={technicians} assignmentBusy={technicianMutation.isPending} onAssignTechnician={(id, technicianId) => technicianMutation.mutate({ id, technicianId })} qcBusy={qcMutation.isPending} remakeBusy={remakeMutation.isPending} shipmentBusy={shipmentMutation.isPending} deliveryBusy={deliveryMutation.isPending} onQc={(id, checks, note) => qcMutation.mutate({ id, checks, note })} onRemakeDecision={(id, decision, note) => remakeMutation.mutate({ id, decision, note })} onStatus={(id, status) => statusMutation.mutate({ id, status })} onDispatch={(id, body) => shipmentMutation.mutate({ id, body })} onConfirmDelivery={(id, body) => deliveryMutation.mutate({ id, body })} />)}
          {!(orders.data || []).some((order) => order.status === 'qc') && <Card padding="lg"><p className="text-sm text-txt-muted">Заказов, ожидающих контроля качества, сейчас нет.</p></Card>}
        </div>
      </div>}

      {effectiveTab === 'shipping' && <div className="grid gap-3 lg:grid-cols-2">
        {(orders.data || []).filter((order) => order.status === 'ready' || order.status === 'delivered').map((order) => <OrderCard key={order.id} order={order} workspaceCacheScope={workspaceCacheScope} canManageQc={canManageQc} canPerformQc={canPerformQc} canManageShipping={canManageShipping} canManageFinance={canManageFinance} invoiceBusy={invoiceMutation.isPending} onIssueInvoice={(id) => invoiceMutation.mutate(id)} canAssignTechnician={canManageQc} canViewDetails={canManageQc || canReadProduction} technicians={technicians} assignmentBusy={technicianMutation.isPending} onAssignTechnician={(id, technicianId) => technicianMutation.mutate({ id, technicianId })} qcBusy={qcMutation.isPending} remakeBusy={remakeMutation.isPending} shipmentBusy={shipmentMutation.isPending} deliveryBusy={deliveryMutation.isPending} onQc={(id, checks, note) => qcMutation.mutate({ id, checks, note })} onRemakeDecision={(id, decision, note) => remakeMutation.mutate({ id, decision, note })} onStatus={(id, status) => statusMutation.mutate({ id, status })} onDispatch={(id, body) => shipmentMutation.mutate({ id, body })} onConfirmDelivery={(id, body) => deliveryMutation.mutate({ id, body })} />)}
        {!(orders.data || []).some((order) => order.status === 'ready' || order.status === 'delivered') && <Card padding="lg"><p className="text-sm text-txt-muted">Нет заказов, ожидающих отправки, самовывоза или подтверждения вручения.</p></Card>}
      </div>}
      {effectiveTab === 'services' && canManageServices && <DentalLabServicesTab canManage={canManageServices} cacheScope={workspaceCacheScope} />}
      {effectiveTab === 'inquiries' && canManageQc && <DentalLabInquiriesTab cacheScope={workspaceCacheScope} />}
      {effectiveTab === 'direct_orders' && canReadOrders && <DentalLabDirectOrdersTab cacheScope={workspaceCacheScope} canAssignTechnician={canManageQc} canViewCommercials={canReadFinance} canManageFinance={canManagePartnerFinance} />}
      {effectiveTab === 'materials' && canReadMaterials && <DentalLabMaterialsTab canManage={canManageServices} canConsume={canConsumeMaterials} cacheScope={workspaceCacheScope} />}
      {effectiveTab === 'team' && <div className="space-y-3">
        <Card padding="md">
          <div className="divide-y divide-bdr-subtle">
            {(team.data || []).map((member) => (
              <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{member.firstName} {member.lastName}</p>
                  <p className="text-xs text-txt-muted">{member.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{member.role || 'Сотрудник'}</Badge>
                  {canManageTeamAccess && !hasDentalLabRole(member.role, 'owner') && (
                    <Button size="xs" variant="secondary" className="min-h-10" onClick={() => setAccessMember(member)}>
                      <ShieldCheck size={14} /> Права
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {!team.data?.length && <p className="py-6 text-center text-sm text-txt-muted">Команда пока не загружена.</p>}
          </div>
        </Card>
        <MemberAccessDialog
          open={Boolean(accessMember)}
          onClose={() => setAccessMember(null)}
          userId={accessMember?.id || null}
          memberName={[accessMember?.firstName, accessMember?.lastName].filter(Boolean).join(' ') || accessMember?.email || 'Сотрудник'}
        />
      </div>}
      {effectiveTab === 'finance' && (!canReadFinance
        ? <Card padding="lg"><p className="text-sm text-txt-muted">Финансовый раздел недоступен этой роли.</p></Card>
        : finance.isLoading
          ? <Card padding="lg"><div className="h-28 animate-pulse rounded-xl bg-surface-2" /></Card>
          : finance.isError
            ? <QueryError what="финансы лаборатории" onRetry={() => finance.refetch()} />
            : finance.data && <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {finance.data.scope.kind === 'organization' && finance.data.wallet && <Card padding="md"><p className="text-xs text-txt-muted">Учётный баланс организации</p><p className="mt-2 text-xl font-semibold text-txt-primary">{formatMinor(finance.data.wallet.balance)}</p><p className="mt-1 text-[11px] leading-snug text-txt-muted">Включает расчётные записи по платформенным операциям</p></Card>}
                {finance.data.scope.kind === 'organization' && <Card padding="md"><p className="text-xs text-txt-muted">Доступно к выплате</p><p className="mt-2 text-xl font-semibold text-txt-primary">{formatMinor(finance.data.availableBalanceMinor)}</p></Card>}
                <Card padding="md"><p className="text-xs text-txt-muted">Оплаченный оборот</p><p className="mt-2 text-xl font-semibold text-txt-primary">{formatMinor(finance.data.economics.totals.grossMinor)}</p></Card>
                <Card padding="md"><p className="text-xs text-txt-muted">Комиссия DentVision</p><p className="mt-2 text-xl font-semibold text-txt-primary">{formatMinor(finance.data.economics.totals.commissionMinor)}</p></Card>
              </div>
              <Card padding="md" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><h3 className="text-sm font-semibold text-txt-primary">Касса самостоятельных B2B-заказов</h3><p className="mt-1 text-xs text-txt-muted">Фактические поступления от внешних стоматологических практик</p></div>
                  <Badge variant={finance.data.directOrderCashRegister.complete && finance.data.directOrderCashRegister.differenceMinor === '0' && finance.data.directOrderCashRegister.missingPaymentCount === 0 && finance.data.directOrderCashRegister.orphanPaymentCount === 0 && finance.data.directOrderCashRegister.duplicateReferenceCount === 0 && finance.data.directOrderCashRegister.amountMismatchCount === 0 ? 'success' : 'warning'}>
                    {finance.data.directOrderCashRegister.complete ? 'Сверка B2B' : 'Сверка неполная'}
                  </Badge>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div><p className="text-xs text-txt-muted">По оплаченным заказам</p><p className="mt-1 text-lg font-semibold text-txt-primary">{formatMinor(finance.data.directOrderCashRegister.expectedPaidMinor)}</p><p className="text-[11px] text-txt-muted">{finance.data.directOrderCashRegister.totalPaidOrders} заказов</p></div>
                  <div><p className="text-xs text-txt-muted">Зафиксировано платежами</p><p className="mt-1 text-lg font-semibold text-txt-primary">{formatMinor(finance.data.directOrderCashRegister.recordedPaidMinor)}</p><p className="text-[11px] text-txt-muted">{finance.data.directOrderCashRegister.totalPaymentRows} записей</p></div>
                  <div><p className="text-xs text-txt-muted">Разница</p><p className="mt-1 text-lg font-semibold text-txt-primary">{formatMinor(finance.data.directOrderCashRegister.differenceMinor)}</p><p className="text-[11px] text-txt-muted">Ожидаемая сумма минус кассовые записи</p></div>
                </div>
                <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                  <p className="text-txt-muted">Наличные: <strong className="text-txt-primary">{formatMinor(finance.data.directOrderCashRegister.byMethod.cash.amountMinor)}</strong></p>
                  <p className="text-txt-muted">Карта: <strong className="text-txt-primary">{formatMinor(finance.data.directOrderCashRegister.byMethod.card.amountMinor)}</strong></p>
                  <p className="text-txt-muted">Другие: <strong className="text-txt-primary">{formatMinor(finance.data.directOrderCashRegister.byMethod.other.amountMinor)}</strong></p>
                </div>
                {(finance.data.directOrderCashRegister.missingPaymentCount + finance.data.directOrderCashRegister.orphanPaymentCount + finance.data.directOrderCashRegister.duplicateReferenceCount + finance.data.directOrderCashRegister.amountMismatchCount > 0 || !finance.data.directOrderCashRegister.complete) && (
                  <p className="text-xs text-warning">
                    Расхождения: без платежа — {finance.data.directOrderCashRegister.missingPaymentCount}; платежи без заказа — {finance.data.directOrderCashRegister.orphanPaymentCount}; дубликаты — {finance.data.directOrderCashRegister.duplicateReferenceCount}; несовпадения сумм — {finance.data.directOrderCashRegister.amountMismatchCount}.
                    {!finance.data.directOrderCashRegister.complete ? ' Записей больше лимита сверки; показана неполная выборка.' : ''}
                  </p>
                )}
                {finance.data.directOrderCashRegister.records.length > 0 && <div className="divide-y divide-bdr-subtle border-t border-bdr-subtle">
                  {finance.data.directOrderCashRegister.records.slice(0, 10).map((payment) => <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                    <span className="font-mono text-txt-muted">Заказ {(payment.orderId || '').slice(0, 12)}</span>
                    <span className="text-txt-muted">{payment.method === 'cash' ? 'Наличные' : payment.method === 'card' ? 'Карта' : 'Другой способ'} · {new Date(payment.createdAt).toLocaleDateString('ru-RU')}</span>
                    <strong className="text-txt-primary">{formatMinor(payment.amountMinor)}</strong>
                  </div>)}
                </div>}
              </Card>
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
                {canManagePartnerFinance && finance.data.canRequestPayout ? (
                  <Card padding="md" className="space-y-3">
                    <div><h3 className="text-sm font-semibold text-txt-primary">Запрос выплаты</h3><p className="mt-1 text-xs text-txt-muted">Сумма резервируется на время рассмотрения. Проводка выполняется только после статуса «Выплачена».</p></div>
                    <label className="block space-y-1 text-xs text-txt-secondary">Сумма, ₸
                      <input type="number" min="0.01" step="0.01" value={payoutAmount} disabled={payoutMutation.isPending} onChange={(event) => { payoutRequestKey.current = null; setPayoutAmount(event.target.value); }} placeholder="Например, 50000" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
                    </label>
                    {payoutMutation.isError && <p className="text-xs text-error">{payoutMutation.error instanceof Error ? payoutMutation.error.message : 'Не удалось создать заявку'}</p>}
                    <Button size="sm" className="w-full" loading={payoutMutation.isPending} disabled={payoutMutation.isPending || payoutAmountMinor === null || payoutAmountMinor <= 0n || payoutAmountMinor > BigInt(finance.data.availableBalanceMinor ?? '0')} onClick={() => payoutMutation.mutate()}>Запросить выплату</Button>
                  </Card>
                ) : (
                  <Card padding="md"><p className="text-sm text-txt-muted">Просмотр расчётов доступен. Для запроса выплаты требуется отдельное право billing.manage.</p></Card>
                )}
                <Card padding="md" className="space-y-3">
                  <h3 className="text-sm font-semibold text-txt-primary">Заявки на выплату</h3>
                  <div className="divide-y divide-bdr-subtle">
                    {finance.data.payouts.map((payout) => <div key={payout.id} className="flex items-center justify-between gap-3 py-3">
                      <div><p className="text-sm font-medium text-txt-primary">{formatMinor(payout.amount)}</p><p className="text-xs text-txt-muted">{new Date(payout.createdAt).toLocaleString('ru-RU')}</p></div>
                      <Badge variant={payout.status === 'paid' ? 'success' : payout.status === 'rejected' ? 'error' : 'outline'}>{payoutStatusLabel(payout.status)}</Badge>
                    </div>)}
                    {!finance.data.payouts.length && <p className="py-5 text-center text-xs text-txt-muted">Заявок на выплату пока нет.</p>}
                  </div>
                </Card>
              </div>
              <Card padding="md" className="space-y-3">
                <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold text-txt-primary">Расчёты по заказам</h3><Badge variant="outline">{finance.data.economics.totals.operations} оплат</Badge></div>
                {finance.data.economics.rows.length ? <div className="divide-y divide-bdr-subtle">
                  {finance.data.economics.rows.slice(0, 12).map((row) => <div key={row.transactionId} className="grid grid-cols-2 gap-2 py-3 text-xs sm:grid-cols-4">
                    <div><p className="text-txt-muted">Заказ</p><p className="mt-1 truncate font-medium text-txt-primary">{row.operationId.slice(0, 12)}</p></div>
                    <div><p className="text-txt-muted">Оплачено</p><p className="mt-1 font-medium text-txt-primary">{formatMinor(row.grossMinor)}</p></div>
                    <div><p className="text-txt-muted">Комиссия</p><p className="mt-1 font-medium text-txt-primary">{formatMinor(row.commissionMinor)}</p></div>
                    <div><p className="text-txt-muted">Доля лаборатории</p><p className="mt-1 font-medium text-txt-primary">{formatMinor(row.partnerPayoutMinor)}</p></div>
                  </div>)}
                </div> : <p className="py-5 text-center text-xs text-txt-muted">Оплаченных заказов пока нет. Начисления появятся после успешного расчёта.</p>}
                {finance.data.economics.discrepancies > 0 && <p className="text-xs text-error">Обнаружены расхождения в финансовых записях: {finance.data.economics.discrepancies}.</p>}
              </Card>
              <PartnerFinanceControls
                cacheKey={`dental-lab:${workspaceCacheScope}`}
                title="Возвраты, сверка ledger и закрытие периодов"
                canManage={canManagePartnerFinance}
                branchId={finance.data.scope.kind === 'branch' ? finance.data.scope.branchId : undefined}
                loadLedger={(branchId, period) => getLabPlatformFinanceLedger({ ...period, branchId: branchId || undefined })}
                loadPeriodCloses={(branchId) => getLabPlatformFinancePeriodCloses(branchId || undefined)}
                recordRefund={(payload) => recordLabPlatformFinanceRefund(payload)}
                closePeriod={(payload) => closeLabPlatformFinancePeriod(payload)}
              />
            </div>)}

      {effectiveTab === 'finance' && canReadFinance && finance.data?.scope.kind === 'organization' && billingOrganizationId && (
        <PartnerBranchSubscriptionBilling
          organizationId={billingOrganizationId}
          canReadBilling={canReadFinance}
          canManageBilling={canManagePartnerFinance}
        />
      )}
    </div>
  );
}