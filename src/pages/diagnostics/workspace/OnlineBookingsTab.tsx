import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Check, Clock3, Loader2, Phone, Plus, UserPlus, X } from 'lucide-react'

import { Card } from '@/components/ui/ds/Card'
import { Badge } from '@/components/ui/ds/Badge'
import { Button } from '@/components/ui/ds/Button'
import { QueryError } from '@/components/ui/ds/QueryError'
import { apiRequest, createPayment, confirmPayment } from '@/utils/api'
import { PaymentQrPanel } from '@/components/payments/PaymentQrPanel'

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
  payment?: { id: string; status: string; amountMinor: string; qr?: string | null } | null
  study?: { id: string; name: string; category?: string | null; price?: number | null; durationMin?: number | null }
}

const statusLabel: Record<string, string> = {
  pending: 'Новая',
  confirmed: 'Подтверждена',
  in_progress: 'В работе',
  completed: 'Завершена',
  cancelled: 'Отменена',
  declined: 'Отклонена',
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

function nextAction(status: string) {
  if (status === 'pending') return [{ value: 'confirmed', label: 'Подтвердить', icon: <Check size={15} /> }, { value: 'declined', label: 'Отклонить', icon: <X size={15} /> }]
  if (status === 'confirmed') return [{ value: 'in_progress', label: 'Принять в работу', icon: <Clock3 size={15} /> }]
  if (status === 'in_progress') return [{ value: 'completed', label: 'Завершить', icon: <Check size={15} /> }]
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
      else if (payment?.id) setPaymentView((current) => current ? { ...current, payment: { ...current.payment, ...payment } } : current)
      queryClient.invalidateQueries({ queryKey })
    },
  })

  const bookings: OnlineBooking[] = query.data?.bookings || query.data?.data?.bookings || []
  const counts = query.data?.counts || query.data?.data?.counts || {}
  const pendingCount = Number(counts.pending || 0)
  const canManageBilling = Boolean(query.data?.capabilities?.canManageBilling ?? query.data?.data?.capabilities?.canManageBilling)
  const canManageBookings = Boolean(query.data?.capabilities?.canManageBookings ?? query.data?.data?.capabilities?.canManageBookings)

  const visible = useMemo(() => bookings.filter((booking) => {
    if (['pending', 'confirmed', 'in_progress'].includes(booking.status)) return true
    // Keep completed direct visits visible until paid so the center can still
    // collect an overdue balance without reopening or rewriting the visit.
    return booking.status === 'completed'
      && ['WALK_IN', 'PUBLIC_ONLINE'].includes(String(booking.source || ''))
      && booking.priceMinorSnapshot != null
      && Number(booking.priceMinorSnapshot) > 0
      && booking.payment?.status !== 'paid'
  }), [bookings])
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
                {booking.payment?.status === 'pending' && <Badge variant="gold">Ожидает оплаты</Badge>}
                {booking.notes && <div className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-sm text-txt-secondary">{booking.notes}</div>}
              </div>

              <div className="flex shrink-0 flex-wrap gap-2">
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
                  && !['pending', 'paid'].includes(String(booking.payment?.status || ''))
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
                {canManageBookings && nextAction(booking.status).map((action) => (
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
              </div>
            </div>
          </Card>
        ))
      )}
    </div>
  )
}

export default OnlineBookingsTab
