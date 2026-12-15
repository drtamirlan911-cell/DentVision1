import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Check, Clock3, Loader2, Phone, Plus, UserPlus, X } from 'lucide-react'

import { Card } from '@/components/ui/ds/Card'
import { Badge } from '@/components/ui/ds/Badge'
import { Button } from '@/components/ui/ds/Button'
import { QueryError } from '@/components/ui/ds/QueryError'
import { apiRequest, createPayment, confirmPayment, getPayment } from '@/utils/api'
import { PaymentQrPanel } from '@/components/payments/PaymentQrPanel'
import { formatMinorTenge, minorToTengeInput, parseTengeAmountToMinor } from './diagnosticRefundAmounts'

type OnlineBooking = {
  id: string
  studyId: string
  patientName: string
  patientPhone: string
  date: string
  time: string
  durationMin?: number | null
  notes?: string | null
  status: string
  source?: string | null
  createdAt: string
  updatedAt?: string | null
  priceMinorSnapshot?: string | number | null
  payment?: { id: string; status: string; amountMinor: string; refundedMinor?: string; remainingMinor?: string; qr?: string | null; externalId?: string | null; providerProvisioning?: { state?: string; lastErrorKind?: string } | null } | null
  study?: { id: string; name: string; category?: string | null; price?: number | null; durationMin?: number | null }
  encounter?: {
    id: string
    status: string
    operatorUserId?: string | null
    radiologistUserId?: string | null
    modalityId?: string | null
    scheduledAt?: string | null
    arrivedAt?: string | null
    startedAt?: string | null
    completedAt?: string | null
    deliveredAt?: string | null
    canSignResult?: boolean
    result?: { id?: string; conclusion?: string; signedAt?: string; version?: number } | null
    deliveryMethod?: 'IN_PERSON' | 'PRINTED' | null
    deliveryRecipientSnapshot?: string | null
    deliveryConfirmedAt?: string | null
  } | null
}

const statusLabel: Record<string, string> = {
  pending: 'Новая',
  confirmed: 'Подтверждена',
  in_progress: 'В работе',
  completed: 'Завершена',
  cancelled: 'Отменена',
  declined: 'Отклонена',
}

const encounterStatusLabel: Record<string, string> = {
  ACCEPTED: 'Принят центром',
  SCHEDULED: 'Запланировано',
  PATIENT_ARRIVED: 'Пациент прибыл',
  IN_PROGRESS: 'Исследование выполняется',
  COMPLETED: 'Заключение подписано',
  DELIVERED: 'Результат выдан',
  CANCELLED: 'Случай отменён',
}

function dateInputValue(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function timeInputValue(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function sourceLabel(source?: string | null) {
  if (source === 'WALK_IN') return 'С улицы'
  if (source === 'PUBLIC_ONLINE') return 'Онлайн-запись'
  if (source === 'CLINIC_REFERRAL') return 'Направление клиники'
  return 'Другой источник'
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' })
}

function nextAction(status: string, directBooking = false) {
  if (status === 'pending') return [{ value: 'confirmed', label: 'Подтвердить', icon: <Check size={15} /> }, { value: 'declined', label: 'Отклонить', icon: <X size={15} /> }]
  if (!directBooking && status === 'confirmed') return [{ value: 'in_progress', label: 'Принять в работу', icon: <Clock3 size={15} /> }]
  if (!directBooking && status === 'in_progress') return [{ value: 'completed', label: 'Завершить', icon: <Check size={15} /> }]
  return []
}

function encounterNextAction(status: string) {
  if (status === 'ACCEPTED') return [{ value: 'SCHEDULED', label: 'Запланировать' }]
  if (status === 'SCHEDULED') return [{ value: 'PATIENT_ARRIVED', label: 'Пациент прибыл' }]
  if (status === 'PATIENT_ARRIVED') return [{ value: 'IN_PROGRESS', label: 'Начать исследование' }]
  return []
}

export function OnlineBookingsTab({ centerId }: { centerId: string }) {
  const queryClient = useQueryClient()
  const [walkInOpen, setWalkInOpen] = useState(false)
  const [walkInName, setWalkInName] = useState('')
  const [walkInPhone, setWalkInPhone] = useState('')
  const [walkInStudyId, setWalkInStudyId] = useState('')
  const [walkInDate, setWalkInDate] = useState(() => dateInputValue(new Date()))
  const [walkInTime, setWalkInTime] = useState(() => timeInputValue(new Date()))
  const [walkInNotes, setWalkInNotes] = useState('')
  const [privacyNoticeAccepted, setPrivacyNoticeAccepted] = useState(false)
  const [paymentView, setPaymentView] = useState<{ payment: any; title: string; amount: number } | null>(null)
  const [assignmentDrafts, setAssignmentDrafts] = useState<Record<string, { operatorUserId: string; radiologistUserId: string; modalityId: string }>>({})
  const [reportDrafts, setReportDrafts] = useState<Record<string, string>>({})
  const [conclusionDrafts, setConclusionDrafts] = useState<Record<string, string>>({})
  const [amendmentReportDrafts, setAmendmentReportDrafts] = useState<Record<string, string>>({})
  const [amendmentConclusionDrafts, setAmendmentConclusionDrafts] = useState<Record<string, string>>({})
  const [amendmentReasonDrafts, setAmendmentReasonDrafts] = useState<Record<string, string>>({})
  const [deliveryDrafts, setDeliveryDrafts] = useState<Record<string, { method: 'IN_PERSON' | 'PRINTED'; recipient: string }>>({})
  const [refundDrafts, setRefundDrafts] = useState<Record<string, { amountTenge: string; reason: string; idempotencyKey: string }>>({})
  const queryKey = ['diagnostics', 'online-bookings', centerId]

  const query = useQuery({
    queryKey,
    queryFn: () => apiRequest(`/api/public/diagnostics/center/${encodeURIComponent(centerId)}/bookings?limit=100`),
    enabled: !!centerId,
    refetchInterval: 30000,
  })

  const catalogQuery = useQuery({
    queryKey: ['diagnostics', 'walk-in-catalog', centerId],
    queryFn: () => apiRequest(`/api/public/diagnostics/center/${encodeURIComponent(centerId)}/bookings/catalog`),
    enabled: Boolean(centerId && walkInOpen),
    staleTime: 60_000,
  })

  const walkInMutation = useMutation({
    mutationFn: () => apiRequest(`/api/public/diagnostics/center/${encodeURIComponent(centerId)}/bookings/walk-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientName: walkInName.trim(),
        patientPhone: walkInPhone,
        studyId: walkInStudyId,
        date: walkInDate,
        time: walkInTime,
        notes: walkInNotes.trim() || undefined,
        privacyNoticeAccepted,
      }),
    }),
    onSuccess: () => {
      setWalkInOpen(false)
      setWalkInName('')
      setWalkInPhone('')
      setWalkInStudyId('')
      setWalkInNotes('')
      setPrivacyNoticeAccepted(false)
      queryClient.invalidateQueries({ queryKey })
    },
  })

  const mutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest(`/api/public/diagnostics/center/${encodeURIComponent(centerId)}/bookings/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })

  const createPaymentMutation = useMutation({
    mutationFn: async (booking: OnlineBooking) => createPayment({
      amountMinor: String(booking.priceMinorSnapshot),
      refType: 'diagnostic_booking',
      refId: booking.id,
      meta: { title: `Оплата диагностики · ${booking.study?.name || 'Исследование'}` },
    }),
    onSuccess: (result: any, booking) => {
      const payment = result?.data?.payment || result?.data || result?.payment || result
      setPaymentView({
        payment,
        title: `Оплата диагностики · ${booking.study?.name || 'Исследование'}`,
        amount: Number(booking.priceMinorSnapshot || 0) / 100,
      })
      queryClient.invalidateQueries({ queryKey })
    },
  })

  const confirmPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!paymentView?.payment?.id) throw new Error('Не найден идентификатор платежа')
      return confirmPayment(String(paymentView.payment.id))
    },
    onSuccess: (result: any) => {
      const payment = result?.data?.payment || result?.data || result?.payment || result
      if (payment?.settled || payment?.status === 'paid') setPaymentView(null)
      else if (payment?.id) {
        setPaymentView((current) => {
          if (!current) return null
          return {
            payment: { ...current.payment, ...payment },
            title: current.title,
            amount: current.amount,
          }
        })
      }
      queryClient.invalidateQueries({ queryKey })
    },
  })

  const refreshPaymentMutation = useMutation({
    mutationFn: (paymentId: string) => getPayment(paymentId),
    onSuccess: (result: any) => {
      const payment = result?.data?.payment || result?.data || result?.payment || result
      if (payment?.id) {
        setPaymentView((current) => {
          if (!current || current.payment?.id !== payment.id) return current
          return {
            payment: { ...current.payment, ...payment },
            title: current.title,
            amount: current.amount,
          }
        })
      }
      queryClient.invalidateQueries({ queryKey })
    },
  })

  const capabilities = query.data?.capabilities || query.data?.data?.capabilities || {}
  const canManageAssignments = Boolean(capabilities.canManageAssignments)
  const canWorkAssignedEncounters = Boolean(capabilities.canWorkAssignedEncounters)
  const staffQuery = useQuery({
    queryKey: ['diagnostics', 'encounter-staff', centerId],
    queryFn: () => apiRequest(`/api/public/diagnostics/center/${encodeURIComponent(centerId)}/encounters/staff`),
    enabled: Boolean(centerId && canManageAssignments),
    staleTime: 60_000,
  })

  const assignmentMutation = useMutation({
    mutationFn: ({ encounterId, assignment }: { encounterId: string; assignment: { operatorUserId: string | null; radiologistUserId: string | null; modalityId: string | null } }) =>
      apiRequest(`/api/public/diagnostics/center/${encodeURIComponent(centerId)}/encounters/${encodeURIComponent(encounterId)}/assign`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(assignment),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })

  const encounterStatusMutation = useMutation({
    mutationFn: ({ encounterId, status, deliveryMethod, deliveryRecipient }: {
      encounterId: string; status: string; deliveryMethod?: 'IN_PERSON' | 'PRINTED'; deliveryRecipient?: string;
    }) =>
      apiRequest(`/api/public/diagnostics/center/${encodeURIComponent(centerId)}/encounters/${encodeURIComponent(encounterId)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status, deliveryMethod, deliveryRecipient,
          ...(status === 'DELIVERED' ? { deliveryConfirmed: true } : {}),
        }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })

  const reportMutation = useMutation({
    mutationFn: ({ encounterId, reportText, conclusion }: { encounterId: string; reportText: string; conclusion: string }) =>
      apiRequest(`/api/public/diagnostics/center/${encodeURIComponent(centerId)}/encounters/${encodeURIComponent(encounterId)}/result`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportText, conclusion }),
      }),
    onSuccess: (_result, variables) => {
      setReportDrafts((current) => ({ ...current, [variables.encounterId]: '' }))
      setConclusionDrafts((current) => ({ ...current, [variables.encounterId]: '' }))
      queryClient.invalidateQueries({ queryKey })
    },
  })

  const amendmentMutation = useMutation({
    mutationFn: ({ encounterId, reportText, conclusion, changeReason }: {
      encounterId: string; reportText: string; conclusion: string; changeReason: string;
    }) => apiRequest(`/api/public/diagnostics/center/${encodeURIComponent(centerId)}/encounters/${encodeURIComponent(encounterId)}/result/amend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reportText, conclusion, changeReason }),
    }),
    onSuccess: (_result, variables) => {
      setAmendmentReportDrafts((current) => ({ ...current, [variables.encounterId]: '' }))
      setAmendmentConclusionDrafts((current) => ({ ...current, [variables.encounterId]: '' }))
      setAmendmentReasonDrafts((current) => ({ ...current, [variables.encounterId]: '' }))
      queryClient.invalidateQueries({ queryKey })
    },
  })

  const refundMutation = useMutation({
    mutationFn: ({ paymentId, amountMinor, reason, idempotencyKey }: {
      paymentId: string; amountMinor: string; reason: string; idempotencyKey: string;
    }) =>
      apiRequest(`/api/payments/${encodeURIComponent(paymentId)}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ amountMinor, reason }),
      }),
    onSuccess: (_result, variables) => {
      setRefundDrafts((current) => {
        const next = { ...current }
        delete next[variables.paymentId]
        return next
      })
      queryClient.invalidateQueries({ queryKey })
    },
    // Refresh server-calculated balances even for ambiguous network/provider
    // failures; keep the same draft/key so an exact retry remains idempotent.
    onError: () => queryClient.invalidateQueries({ queryKey }),
  })

  const bookings: OnlineBooking[] = query.data?.bookings || query.data?.data?.bookings || []
  const counts = query.data?.counts || query.data?.data?.counts || {}
  const pendingCount = Number(counts.pending || 0)
  const canManageBilling = Boolean(query.data?.capabilities?.canManageBilling ?? query.data?.data?.capabilities?.canManageBilling)
  const canManageBookings = Boolean(query.data?.capabilities?.canManageBookings ?? query.data?.data?.capabilities?.canManageBookings)

  const visible = useMemo(() => bookings.filter((booking) => {
    const directBooking = ['WALK_IN', 'PUBLIC_ONLINE'].includes(String(booking.source || ''))
    if (['pending', 'confirmed', 'in_progress'].includes(booking.status)) return true

    // A cancelled direct visit with captured money must remain visible to
    // finance staff until its refund has been reconciled.
    if (booking.status === 'cancelled') {
      return directBooking && canManageBilling && booking.payment?.status === 'paid'
    }

    if (booking.status !== 'completed' || !directBooking) return false
    const clinicalHandoffOpen = booking.encounter?.status !== 'DELIVERED'
      && booking.encounter?.status !== 'CANCELLED'
    const balanceOpen = booking.priceMinorSnapshot != null
      && Number(booking.priceMinorSnapshot) > 0
      && !['paid', 'refunded'].includes(String(booking.payment?.status || ''))

    // Clinical handoff is independent of price. A free study still needs its
    // signed result delivered; an unpaid paid study remains for finance.
    return clinicalHandoffOpen || balanceOpen
  }), [bookings, canManageBilling])
  const walkInStudies = catalogQuery.data?.data?.studies || catalogQuery.data?.studies || []

  if (query.isLoading) {
    return <Card padding="lg"><div className="flex items-center gap-2 text-sm text-txt-secondary"><Loader2 size={17} className="animate-spin" /> Загружаем входящие визиты…</div></Card>
  }
  if (query.isError) {
    return <QueryError what="очередь входящих визитов диагностического центра" onRetry={() => query.refetch()} />
  }

  return (
    <div className="space-y-4">
      <Card padding="lg">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <CalendarClock size={20} />
              <h3 className="text-base font-semibold text-txt-primary">Входящие визиты</h3>
              {pendingCount > 0 && <Badge variant="gold">{pendingCount} новых</Badge>}
            </div>
            <p className="mt-1 text-sm text-txt-secondary">Входящие пациенты с публичной страницы и регистрации на стойке. Обновляется автоматически.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => query.refetch()}>Обновить</Button>
            {canManageBookings && <Button size="sm" onClick={() => setWalkInOpen((open) => !open)}><UserPlus size={15} className="mr-1" />Пациент с улицы</Button>}
          </div>
        </div>
      </Card>

      {paymentView && (
        <PaymentQrPanel
          payment={paymentView.payment}
          title={paymentView.title}
          amount={paymentView.amount}
          busy={confirmPaymentMutation.isPending}
          onConfirm={() => confirmPaymentMutation.mutate()}
          onCancel={() => setPaymentView(null)}
          hint="После оплаты проверьте статус. Выручка будет отражена в финансовом учёте центра после подтверждения платежа."
        />
      )}
      {createPaymentMutation.isError && (
        <p className="text-sm text-red-500">{createPaymentMutation.error instanceof Error ? createPaymentMutation.error.message : 'Не удалось выставить счёт'}</p>
      )}
      {confirmPaymentMutation.isError && (
        <p className="text-sm text-red-500">{confirmPaymentMutation.error instanceof Error ? confirmPaymentMutation.error.message : 'Не удалось проверить оплату'}</p>
      )}
      {assignmentMutation.isError && <p className="text-sm text-red-500">{assignmentMutation.error instanceof Error ? assignmentMutation.error.message : 'Не удалось сохранить назначения'}</p>}
      {encounterStatusMutation.isError && <p className="text-sm text-red-500">{encounterStatusMutation.error instanceof Error ? encounterStatusMutation.error.message : 'Не удалось изменить этап исследования'}</p>}
      {reportMutation.isError && <p className="text-sm text-red-500">{reportMutation.error instanceof Error ? reportMutation.error.message : 'Не удалось подписать заключение'}</p>}
      {refundMutation.isError && <p className="text-sm text-red-500">{refundMutation.error instanceof Error ? refundMutation.error.message : 'Не удалось выполнить возврат. Проверьте доступный баланс партнёра и состояние платежа.'}</p>}
      {amendmentMutation.isError && <p className="text-sm text-red-500">{amendmentMutation.error instanceof Error ? amendmentMutation.error.message : 'Не удалось исправить заключение'}</p>}

      {canManageBookings && walkInOpen && (
        <Card padding="lg">
          <div className="flex items-center gap-2">
            <UserPlus size={18} />
            <h3 className="text-base font-semibold text-txt-primary">Регистрация пациента без направления</h3>
          </div>
          <p className="mt-1 text-sm text-txt-secondary">Создайте визит, когда пациент обратился напрямую в центр. Запись останется в очереди центра и не будет привязана к клинике.</p>
          {catalogQuery.isError ? (
            <QueryError what="услуги диагностического центра" onRetry={() => catalogQuery.refetch()} />
          ) : catalogQuery.isLoading ? (
            <div className="mt-4 text-sm text-txt-secondary">Загружаем опубликованные услуги центра…</div>
          ) : walkInStudies.length === 0 ? (
            <div className="mt-4 text-sm text-txt-secondary">Сначала опубликуйте хотя бы одну активную услугу в каталоге центра.</div>
          ) : (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <label className="space-y-1 text-xs text-txt-secondary">
                ФИО пациента
                <input value={walkInName} onChange={(event) => setWalkInName(event.target.value)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" placeholder="Фамилия Имя Отчество" />
              </label>
              <label className="space-y-1 text-xs text-txt-secondary">
                Телефон
                <input value={walkInPhone} onChange={(event) => setWalkInPhone(event.target.value)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" placeholder="+7..." inputMode="tel" />
              </label>
              <label className="space-y-1 text-xs text-txt-secondary">
                Услуга / исследование
                <select value={walkInStudyId} onChange={(event) => setWalkInStudyId(event.target.value)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
                  <option value="">Выберите исследование</option>
                  {walkInStudies.map((study: any) => (
                    <option key={study.id} value={study.id}>{study.name}{study.price != null ? ` · ${Number(study.price).toLocaleString('ru-RU')} ₸` : ''}</option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-xs text-txt-secondary">
                  Дата
                  <input type="date" value={walkInDate} onChange={(event) => setWalkInDate(event.target.value)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
                </label>
                <label className="space-y-1 text-xs text-txt-secondary">
                  Время
                  <input type="time" value={walkInTime} onChange={(event) => setWalkInTime(event.target.value)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
                </label>
              </div>
              <label className="space-y-1 text-xs text-txt-secondary md:col-span-2">
                Примечание регистратуры
                <input value={walkInNotes} onChange={(event) => setWalkInNotes(event.target.value)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" placeholder="Необязательно" />
              </label>
              {walkInMutation.isError && <p className="text-sm text-red-500 md:col-span-2">{walkInMutation.error instanceof Error ? walkInMutation.error.message : 'Не удалось создать визит'}</p>}
              <label className="flex items-start gap-2 text-xs text-txt-secondary md:col-span-2">
                <input type="checkbox" checked={privacyNoticeAccepted} onChange={(event) => setPrivacyNoticeAccepted(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Пациент уведомлён об обработке контактных данных для организации записи и продолжения обслуживания центром.</span>
              </label>
              <div className="flex justify-end gap-2 md:col-span-2">
                <Button variant="secondary" onClick={() => setWalkInOpen(false)}>Отмена</Button>
                <Button disabled={!walkInName.trim() || !walkInPhone.trim() || !walkInStudyId || !walkInDate || !walkInTime || !privacyNoticeAccepted || walkInMutation.isPending} onClick={() => walkInMutation.mutate()}>
                  {walkInMutation.isPending ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} className="mr-1" />}
                  Зарегистрировать визит
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {visible.length === 0 ? (
        <Card padding="lg">
          <div className="py-8 text-center text-sm text-txt-secondary">Активных визитов нет.</div>
        </Card>
      ) : (
        visible.map((booking) => (
          <Card key={booking.id} padding="lg">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-semibold text-txt-primary">{booking.patientName}</h4>
                  <Badge variant={booking.status === 'pending' ? 'gold' : 'outline'}>{statusLabel[booking.status] || booking.status}</Badge>
                  <Badge variant="outline">{sourceLabel(booking.source)}</Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm text-txt-secondary">
                  <span className="inline-flex items-center gap-1.5"><CalendarClock size={14} /> {formatDate(booking.date)} · {booking.time}</span>
                  {booking.patientPhone && <span className="inline-flex items-center gap-1.5"><Phone size={14} /> {booking.patientPhone}</span>}
                  {booking.durationMin && <span>{booking.durationMin} мин</span>}
                </div>
                <div className="mt-3 text-sm text-txt-primary">{booking.study?.name || 'Исследование'}</div>
                {(booking.priceMinorSnapshot != null || booking.study?.price != null) && (
                  <div className="mt-1 text-sm font-medium text-txt-secondary">
                    {(booking.priceMinorSnapshot != null ? Number(booking.priceMinorSnapshot) / 100 : Number(booking.study?.price || 0)).toLocaleString('ru-RU')} ₸
                    {booking.priceMinorSnapshot == null && <span className="ml-2 text-xs text-amber-500">Цена не зафиксирована для старой записи</span>}
                  </div>
                )}
                {booking.payment?.status === 'paid' && <Badge variant="success">Оплачено</Badge>}
                {booking.payment?.status === 'refunded' && <Badge variant="outline">Возвращено</Badge>}
                {booking.payment?.status === 'pending' && <Badge variant="gold">Ожидает оплаты</Badge>}
                {canManageBilling && booking.source && ['WALK_IN', 'PUBLIC_ONLINE'].includes(booking.source)
                  && booking.payment?.status === 'pending' && !booking.payment.qr && (
                    <div className="mt-2 w-full rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                      <p className="text-xs text-amber-700">
                        {booking.payment.providerProvisioning?.state === 'UNKNOWN'
                          ? 'Провайдер не подтвердил создание QR. Платёж сохранён для сверки; не выставляйте повторный счёт.'
                          : 'Платёж зарезервирован. Ожидается подтверждение платёжного провайдера.'}
                      </p>
                      <Button size="sm" variant="secondary" className="mt-2"
                        disabled={refreshPaymentMutation.isPending}
                        onClick={() => refreshPaymentMutation.mutate(booking.payment!.id)}>
                        {refreshPaymentMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Clock3 size={14} />}
                        Обновить статус платежа
                      </Button>
                    </div>
                  )}
                {booking.notes && <div className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-sm text-txt-secondary">{booking.notes}</div>}
                {booking.encounter && (
                  <div className="mt-3 rounded-xl border border-bdr-subtle bg-surface-2 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-txt-muted">Рабочий случай центра</span>
                      <Badge variant={booking.encounter.status === 'COMPLETED' || booking.encounter.status === 'DELIVERED' ? 'success' : booking.encounter.status === 'CANCELLED' ? 'warning' : 'outline'}>
                        {encounterStatusLabel[booking.encounter.status] || booking.encounter.status}
                      </Badge>
                    </div>
                    {booking.encounter.result?.signedAt && (
                      <p className="mt-2 text-xs text-txt-muted">Подписано: {formatDate(booking.encounter.result.signedAt)} · версия {booking.encounter.result.version || 1}</p>
                    )}
                    {canManageAssignments && !['IN_PROGRESS', 'COMPLETED', 'DELIVERED', 'CANCELLED'].includes(booking.encounter.status) && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-3">
                        {(() => {
                          const draft = assignmentDrafts[booking.id] || {
                            operatorUserId: booking.encounter?.operatorUserId || '',
                            radiologistUserId: booking.encounter?.radiologistUserId || '',
                            modalityId: booking.encounter?.modalityId || '',
                          }
                          const operators = staffQuery.data?.operators || []
                          const radiologists = staffQuery.data?.radiologists || []
                          const modalities = staffQuery.data?.modalities || []
                          return (
                            <>
                              <label className="space-y-1 text-xs text-txt-muted">Оператор
                                <select value={draft.operatorUserId} onChange={(event) => setAssignmentDrafts((current) => ({ ...current, [booking.id]: { ...draft, operatorUserId: event.target.value } }))} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-sm text-txt-primary">
                                  <option value="">Не назначен</option>
                                  {operators.map((person: any) => <option key={person.userId} value={person.userId}>{[person.user.firstName, person.user.lastName].filter(Boolean).join(' ') || person.user.email}</option>)}
                                </select>
                              </label>
                              <label className="space-y-1 text-xs text-txt-muted">Рентгенолог
                                <select value={draft.radiologistUserId} onChange={(event) => setAssignmentDrafts((current) => ({ ...current, [booking.id]: { ...draft, radiologistUserId: event.target.value } }))} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-sm text-txt-primary">
                                  <option value="">Не назначен</option>
                                  {radiologists.map((person: any) => <option key={person.userId} value={person.userId}>{[person.user.firstName, person.user.lastName].filter(Boolean).join(' ') || person.user.email}</option>)}
                                </select>
                              </label>
                              <label className="space-y-1 text-xs text-txt-muted">Аппарат
                                <select value={draft.modalityId} onChange={(event) => setAssignmentDrafts((current) => ({ ...current, [booking.id]: { ...draft, modalityId: event.target.value } }))} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-sm text-txt-primary">
                                  <option value="">Не выбран</option>
                                  {modalities.map((item: any) => <option key={item.id} value={item.id}>{item.name} · {item.kind}{item.room ? ` · ${item.room}` : ''}</option>)}
                                </select>
                              </label>
                              <div className="sm:col-span-3 flex items-center justify-between gap-2">
                                {staffQuery.isError && <span className="text-xs text-red-500">Не удалось загрузить список сотрудников</span>}
                                <Button size="sm" variant="secondary" disabled={assignmentMutation.isPending || staffQuery.isLoading}
                                  onClick={() => assignmentMutation.mutate({ encounterId: booking.encounter!.id, assignment: { operatorUserId: draft.operatorUserId || null, radiologistUserId: draft.radiologistUserId || null, modalityId: draft.modalityId || null } })}>
                                  {assignmentMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
                                  Сохранить назначения
                                </Button>
                              </div>
                            </>
                          )
                        })()}
                      </div>
                    )}
                    {(['IN_PROGRESS', 'ACCEPTED', 'SCHEDULED', 'PATIENT_ARRIVED', 'COMPLETED'].includes(booking.encounter.status))
                      && (canManageBookings || canWorkAssignedEncounters)
                      && encounterNextAction(booking.encounter.status)
                        .filter((action) => action.value !== 'DELIVERED' || canManageAssignments || booking.encounter?.canSignResult)
                        .map((action) => (
                          <Button key={action.value} size="sm" className="mt-3 mr-2" variant="primary"
                            disabled={encounterStatusMutation.isPending}
                            onClick={() => encounterStatusMutation.mutate({ encounterId: booking.encounter!.id, status: action.value })}>
                            {encounterStatusMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Clock3 size={14} />}
                            {action.label}
                          </Button>
                        ))}
                    {booking.encounter.canSignResult && booking.encounter.status === 'IN_PROGRESS' && (
                      <div className="mt-4 space-y-2 rounded-lg border border-bdr-subtle bg-surface-1 p-3">
                        <p className="text-sm font-semibold text-txt-primary">Подписание заключения рентгенологом</p>
                        <label className="block space-y-1 text-xs text-txt-muted">Описание исследования
                          <textarea value={reportDrafts[booking.encounter!.id] || ''} onChange={(event) => setReportDrafts((current) => ({ ...current, [booking.encounter!.id]: event.target.value }))} rows={4} maxLength={20000} className="w-full rounded-lg border border-bdr-subtle bg-surface-raised p-3 text-sm text-txt-primary" placeholder="Опишите методику, находки и значимые особенности…" />
                        </label>
                        <label className="block space-y-1 text-xs text-txt-muted">Заключение
                          <textarea value={conclusionDrafts[booking.encounter!.id] || ''} onChange={(event) => setConclusionDrafts((current) => ({ ...current, [booking.encounter!.id]: event.target.value }))} rows={2} maxLength={5000} className="w-full rounded-lg border border-bdr-subtle bg-surface-raised p-3 text-sm text-txt-primary" placeholder="Краткий клинический вывод…" />
                        </label>
                        <div className="flex justify-end">
                          <Button size="sm" disabled={reportMutation.isPending || (reportDrafts[booking.encounter!.id] || '').trim().length < 30 || (conclusionDrafts[booking.encounter!.id] || '').trim().length < 5}
                            onClick={() => reportMutation.mutate({ encounterId: booking.encounter!.id, reportText: reportDrafts[booking.encounter!.id] || '', conclusion: conclusionDrafts[booking.encounter!.id] || '' })}>
                            {reportMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                            Подписать и завершить
                          </Button>
                        </div>
                      </div>
                    )}
                    {booking.encounter.result?.conclusion && (
                      <p className="mt-3 rounded-lg bg-surface-1 p-3 text-sm text-txt-secondary">{booking.encounter.result.conclusion}</p>
                    )}
                    {booking.encounter.result?.id
                      && booking.encounter.canSignResult
                      && ['COMPLETED', 'DELIVERED'].includes(booking.encounter.status) && (
                        <div className="mt-4 space-y-2 rounded-lg border border-bdr-subtle bg-surface-1 p-3">
                          <div>
                            <p className="text-sm font-semibold text-txt-primary">Исправление подписанного заключения</p>
                            <p className="mt-1 text-xs text-txt-muted">Предыдущая версия останется в истории. После повторной подписи результат потребуется выдать повторно.</p>
                          </div>
                          <label className="block space-y-1 text-xs text-txt-muted">Новое описание исследования
                            <textarea
                              value={amendmentReportDrafts[booking.encounter!.id] || ''}
                              onChange={(event) => setAmendmentReportDrafts((current) => ({ ...current, [booking.encounter!.id]: event.target.value }))}
                              rows={4}
                              maxLength={20000}
                              className="w-full rounded-lg border border-bdr-subtle bg-surface-raised p-3 text-sm text-txt-primary"
                              placeholder="Введите исправленное описание целиком…"
                            />
                          </label>
                          <label className="block space-y-1 text-xs text-txt-muted">Новое заключение
                            <textarea
                              value={amendmentConclusionDrafts[booking.encounter!.id] || ''}
                              onChange={(event) => setAmendmentConclusionDrafts((current) => ({ ...current, [booking.encounter!.id]: event.target.value }))}
                              rows={2}
                              maxLength={5000}
                              className="w-full rounded-lg border border-bdr-subtle bg-surface-raised p-3 text-sm text-txt-primary"
                              placeholder="Введите исправленный клинический вывод…"
                            />
                          </label>
                          <label className="block space-y-1 text-xs text-txt-muted">Причина исправления
                            <textarea
                              value={amendmentReasonDrafts[booking.encounter!.id] || ''}
                              onChange={(event) => setAmendmentReasonDrafts((current) => ({ ...current, [booking.encounter!.id]: event.target.value }))}
                              rows={2}
                              maxLength={1000}
                              className="w-full rounded-lg border border-bdr-subtle bg-surface-raised p-3 text-sm text-txt-primary"
                              placeholder="Укажите причину изменения (не менее 10 символов)…"
                            />
                          </label>
                          <div className="flex justify-end">
                            <Button
                              size="sm"
                              disabled={amendmentMutation.isPending
                                || (amendmentReportDrafts[booking.encounter!.id] || '').trim().length < 30
                                || (amendmentConclusionDrafts[booking.encounter!.id] || '').trim().length < 5
                                || (amendmentReasonDrafts[booking.encounter!.id] || '').trim().length < 10}
                              onClick={() => amendmentMutation.mutate({
                                encounterId: booking.encounter!.id,
                                reportText: amendmentReportDrafts[booking.encounter!.id] || '',
                                conclusion: amendmentConclusionDrafts[booking.encounter!.id] || '',
                                changeReason: amendmentReasonDrafts[booking.encounter!.id] || '',
                              })}
                            >
                              {amendmentMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                              Подписать исправленную версию
                            </Button>
                          </div>
                        </div>
                      )}
                    {booking.encounter.status === 'COMPLETED' && (canManageAssignments || booking.encounter.canSignResult) && (
                      <div className="mt-4 space-y-2 rounded-lg border border-bdr-subtle bg-surface-1 p-3">
                        <p className="text-sm font-semibold text-txt-primary">Подтверждение выдачи заключения</p>
                        {(() => {
                          const delivery = deliveryDrafts[booking.encounter!.id] || { method: 'IN_PERSON' as const, recipient: '' }
                          return (
                            <>
                              <label className="block space-y-1 text-xs text-txt-muted">Способ передачи
                                <select value={delivery.method} onChange={(event) => setDeliveryDrafts((current) => ({
                                  ...current,
                                  [booking.encounter!.id]: { ...delivery, method: event.target.value as 'IN_PERSON' | 'PRINTED' },
                                }))} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-raised px-3 text-sm text-txt-primary">
                                  <option value="IN_PERSON">Лично пациенту / представителю</option>
                                  <option value="PRINTED">Печатный документ</option>
                                </select>
                              </label>
                              <label className="block space-y-1 text-xs text-txt-muted">Фактический получатель
                                <input value={delivery.recipient} onChange={(event) => setDeliveryDrafts((current) => ({
                                  ...current,
                                  [booking.encounter!.id]: { ...delivery, recipient: event.target.value },
                                }))} maxLength={180} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-raised px-3 text-sm text-txt-primary" placeholder="ФИО получателя" />
                              </label>
                              <div className="flex justify-end">
                                <Button size="sm" disabled={encounterStatusMutation.isPending || delivery.recipient.trim().length < 2}
                                  onClick={() => encounterStatusMutation.mutate({
                                    encounterId: booking.encounter!.id,
                                    status: 'DELIVERED',
                                    deliveryMethod: delivery.method,
                                    deliveryRecipient: delivery.recipient.trim(),
                                  })}>
                                  {encounterStatusMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                                  Подтвердить выдачу
                                </Button>
                              </div>
                            </>
                          )
                        })()}
                      </div>
                    )}
                    {booking.encounter.status === 'DELIVERED' && booking.encounter.deliveryConfirmedAt && (
                      <p className="mt-3 text-xs text-txt-muted">
                        Передано: {booking.encounter.deliveryRecipientSnapshot || 'получатель не указан'} · {booking.encounter.deliveryMethod === 'PRINTED' ? 'печатный документ' : 'личная передача'} · {formatDate(booking.encounter.deliveryConfirmedAt)}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap gap-2">
                {canManageBilling
                   && booking.source && ['WALK_IN', 'PUBLIC_ONLINE'].includes(booking.source)
                   && booking.payment?.status === 'paid' && booking.payment.id && (
                     <div className="w-full max-w-xl space-y-2 rounded-lg border border-bdr-subtle bg-surface-1 p-3">
                       {(() => {
                         const payment = booking.payment!
                         const remainingRaw = String(payment.remainingMinor ?? payment.amountMinor)
                         const remainingIsValid = /^\\d+$/.test(remainingRaw)
                         const remainingMinor = remainingIsValid ? BigInt(remainingRaw) : 0n
                         const refundedRaw = String(payment.refundedMinor ?? '0')
                         const refundedMinor = /^\\d+$/.test(refundedRaw) ? refundedRaw : '0'
                         const draft = refundDrafts[payment.id]
                         const parsedAmountMinor = draft ? parseTengeAmountToMinor(draft.amountTenge) : null
                         if (!remainingIsValid || remainingMinor <= 0n) {
                           return <p className="text-xs text-txt-muted">Нет доступного остатка для возврата. Сверьте платёж и возвратные операции.</p>
                         }
                         return draft ? (
                           <>
                             <p className="text-sm font-semibold text-txt-primary">Возврат платежа</p>
                             <p className="text-xs text-txt-muted">
                               Оплачено: {formatMinorTenge(payment.amountMinor)} · Возвращено: {formatMinorTenge(refundedMinor)} · Остаток: {formatMinorTenge(remainingRaw)}
                             </p>
                             <label className="block space-y-1 text-xs text-txt-muted">Сумма возврата, ₸
                               <input
                                 type="text"
                                 inputMode="decimal"
                                 autoComplete="off"
                                 value={draft.amountTenge}
                                 onChange={(event) => setRefundDrafts((current) => ({
                                   ...current,
                                   [payment.id]: { ...draft, amountTenge: event.target.value },
                                 }))}
                                 maxLength={18}
                                 className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-raised px-3 text-sm text-txt-primary"
                                 placeholder="0,00"
                               />
                             </label>
                             <label className="block space-y-1 text-xs text-txt-muted">Причина возврата
                               <textarea
                                 value={draft.reason}
                                 onChange={(event) => setRefundDrafts((current) => ({
                                   ...current,
                                   [payment.id]: { ...draft, reason: event.target.value },
                                 }))}
                                 rows={2}
                                 maxLength={500}
                                 className="w-full rounded-lg border border-bdr-subtle bg-surface-raised p-3 text-sm text-txt-primary"
                                 placeholder="Укажите основание возврата…"
                               />
                             </label>
                             <p className="text-xs text-txt-muted">Сумма не должна превышать остаток. Возврат остановится, если деньги партнёра уже зарезервированы или выплачены.</p>
                             {refundMutation.isError && (
                               <p className="text-xs text-red-500">
                                 {refundMutation.error instanceof Error ? refundMutation.error.message : 'Не удалось провести возврат. Проверьте финансовую сверку.'}
                               </p>
                             )}
                             <div className="flex justify-end gap-2">
                               <Button size="sm" variant="secondary" disabled={refundMutation.isPending}
                                 onClick={() => setRefundDrafts((current) => {
                                   const next = { ...current }
                                   delete next[payment.id]
                                   return next
                                 })}>
                                 Отмена
                               </Button>
                               <Button size="sm" variant="primary"
                                 disabled={refundMutation.isPending
                                   || parsedAmountMinor === null
                                   || BigInt(parsedAmountMinor || '0') > remainingMinor
                                   || draft.reason.trim().length < 10}
                                 onClick={() => {
                                   if (!parsedAmountMinor || BigInt(parsedAmountMinor) > remainingMinor) return
                                   refundMutation.mutate({
                                     paymentId: payment.id,
                                     amountMinor: parsedAmountMinor,
                                     reason: draft.reason.trim(),
                                     idempotencyKey: draft.idempotencyKey,
                                   })
                                 }}>
                                 {refundMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                                 Подтвердить возврат
                               </Button>
                             </div>
                           </>
                         ) : (
                           <Button size="sm" variant="secondary"
                             onClick={() => setRefundDrafts((current) => ({
                               ...current,
                               [payment.id]: {
                                 amountTenge: minorToTengeInput(remainingRaw),
                                 reason: '',
                                 idempotencyKey: window.crypto.randomUUID(),
                               },
                             }))}>
                             Возврат
                           </Button>
                         )
                       })()}
                     </div>
                   )}
                 {canManageBilling && booking.source && ['WALK_IN', 'PUBLIC_ONLINE'].includes(booking.source) && booking.payment?.status === 'pending' && booking.payment.qr && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPaymentView({
                      payment: { id: booking.payment!.id, status: booking.payment!.status, qr: booking.payment!.qr, meta: { qr: booking.payment!.qr } },
                      title: `Оплата диагностики · ${booking.study?.name || 'Исследование'}`,
                      amount: Number(booking.payment!.amountMinor || 0) / 100,
                    })}
                  >
                    Показать QR
                  </Button>
                )}
                {canManageBilling
                  && booking.source && ['WALK_IN', 'PUBLIC_ONLINE'].includes(booking.source)
                  && ['confirmed', 'in_progress', 'completed'].includes(booking.status)
                  && booking.priceMinorSnapshot != null
                  && Number(booking.priceMinorSnapshot) > 0
                  && !['pending', 'paid', 'refunded'].includes(String(booking.payment?.status || ''))
                  && (
                    <Button
                      variant="primary"
                      size="sm"
                      loading={createPaymentMutation.isPending && createPaymentMutation.variables?.id === booking.id}
                      disabled={createPaymentMutation.isPending}
                      onClick={() => createPaymentMutation.mutate(booking)}
                    >
                      Выставить QR
                    </Button>
                  )}
                {canManageBookings && nextAction(booking.status, ['WALK_IN', 'PUBLIC_ONLINE'].includes(String(booking.source || ''))).map((action) => (
                  <Button
                    key={action.value}
                    variant={action.value === 'declined' ? 'secondary' : 'primary'}
                    size="sm"
                    disabled={mutation.isPending}
                    onClick={() => mutation.mutate({ id: booking.id, status: action.value })}
                  >
                    {mutation.isPending ? <Loader2 size={15} className="animate-spin" /> : action.icon}
                    {action.label}
                  </Button>
                ))}
                {canManageBookings && booking.encounter && !['DELIVERED', 'CANCELLED', 'COMPLETED'].includes(booking.encounter.status) && (
                  <Button variant="secondary" size="sm" disabled={mutation.isPending || encounterStatusMutation.isPending}
                    onClick={() => mutation.mutate({ id: booking.id, status: 'cancelled' })}>
                    Отменить визит
                  </Button>
                )}
              </div>
            </div>
          </Card>
        ))
      )}
    </div>
  )
}

export default OnlineBookingsTab
