import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, CheckCircle2, MapPin, PauseCircle, Search, Send, ShieldCheck, XCircle, Clock3 } from 'lucide-react'
import { Card } from '@/components/ui/ds/Card'
import { StatCard } from '@/components/ui/ds/StatCard'
import { Badge } from '@/components/ui/ds/Badge'
import { ConfirmModal } from '@/components/ui/ds/Modal'
import * as api from '@/utils/api'
import { PartnerAgreementsPanel } from './PartnerAgreementsPanel'
import { PartnerConnectionScopesPanel } from './PartnerConnectionScopesPanel'
import { getCurrentCounterpartyOrganizationIds } from './partnerNetworkPresentation'

type Mode = 'CLINIC' | 'PARTNER'

const PARTNER_TYPES = [
  { value: '', label: 'Все типы партнёров' },
  { value: 'DIAGNOSTIC_CENTER', label: 'Диагностические центры' },
  { value: 'MEDICAL_LAB', label: 'Медицинские лаборатории' },
  { value: 'DENTAL_LAB', label: 'Зуботехнические лаборатории' },
]

const PARTNER_VERTICAL_LABELS: Record<string, string> = {
  DIAGNOSTIC_CENTER: 'Диагностический центр',
  MEDICAL_LAB: 'Медицинская лаборатория',
  DENTAL_LAB: 'Зуботехническая лаборатория',
}

function formatMinorTenge(value: string | number | null | undefined): string {
  if (value == null || value === '') return 'Цена по запросу'
  try {
    const minor = BigInt(value)
    const whole = String(minor / 100n)
    const fraction = String(minor % 100n).padStart(2, '0')
    return fraction === '00' ? whole + ' ₸' : whole + ',' + fraction + ' ₸'
  } catch {
    return 'Цена по запросу'
  }
}

const STATUS: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'error' }> = {
  REQUESTED: { label: 'Ожидает ответа', variant: 'warning' },
  ACTIVE: { label: 'Активна', variant: 'success' },
  PAUSED: { label: 'Приостановлена', variant: 'default' },
  REJECTED: { label: 'Отклонена', variant: 'error' },
  TERMINATED: { label: 'Завершена', variant: 'default' },
  EXPIRED: { label: 'Истекла', variant: 'default' },
}

function statusBadge(status: string) {
  const item = STATUS[status] || STATUS.REQUESTED
  return <Badge variant={item.variant} dot>{item.label}</Badge>
}

export function PartnerNetworkPanel({ organizationId, mode }: { organizationId: string; mode: Mode }) {
  const queryClient = useQueryClient()
  const [city, setCity] = useState('')
  const [partnerType, setPartnerType] = useState('')
  const [category, setCategory] = useState('')
  const [service, setService] = useState('')
  const [notice, setNotice] = useState('')
  const [showDirectory, setShowDirectory] = useState(true)
  const [pendingConfirmation, setPendingConfirmation] = useState<
    | { kind: 'REVOKE_HOST'; id: string }
    | { kind: 'TERMINATE_CONNECTION'; id: string }
    | null
  >(null)

  const directoryQuery = useQuery({
    queryKey: ['partner-network', 'directory', city, partnerType, category, service],
    queryFn: () => api.searchPartnerDirectory({
      city: city.trim() || undefined,
      partnerType: partnerType || undefined,
      category: category.trim() || undefined,
      service: service.trim() || undefined,
    }),
    enabled: Boolean(organizationId && mode === 'CLINIC' && showDirectory),
    staleTime: 30_000,
  })
  const connectionsQuery = useQuery({
    queryKey: ['partner-network', 'connections', organizationId],
    queryFn: () => api.getPartnerConnections(organizationId),
    enabled: Boolean(organizationId),
    staleTime: 15_000,
  })
  const clinicDirectoryQuery = useQuery({
    queryKey: ['partner-network', 'clinic-directory', city],
    queryFn: () => api.searchPartnerClinicDirectory(city),
    enabled: Boolean(organizationId && mode === 'PARTNER' && showDirectory),
    staleTime: 30_000,
  })
  const hostRequestsQuery = useQuery({
    queryKey: ['partner-network', 'host-requests', organizationId],
    queryFn: () => api.getPartnerLocationHostRequests(organizationId),
    enabled: Boolean(organizationId && mode === 'CLINIC'),
    staleTime: 15_000,
  })
  const hostDecisionMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVE' | 'REJECT' | 'REVOKE' }) =>
      api.decidePartnerLocationHostRequest(id, decision),
    onSuccess: (_data, variables) => {
      setNotice(variables.decision === 'APPROVE' ? 'Размещение партнёра согласовано.' : variables.decision === 'REJECT' ? 'Запрос отклонён.' : 'Согласие на размещение отозвано. Точка скрыта из каталога.')
      queryClient.invalidateQueries({ queryKey: ['partner-network', 'host-requests', organizationId] })
      queryClient.invalidateQueries({ queryKey: ['partner-network', 'directory'] })
    },
    onError: (error: any) => setNotice(error?.message || 'Не удалось изменить согласие на размещение.'),
  })
  const clinicVisibilityQuery = useQuery({
    queryKey: ['partner-network', 'clinic-discovery-visibility', organizationId],
    queryFn: () => api.getPartnerClinicDiscoveryVisibility(organizationId),
    enabled: Boolean(organizationId && mode === 'CLINIC'),
  })
  const clinicVisibilityMutation = useMutation({
    mutationFn: (enabled: boolean) => api.setPartnerClinicDiscoveryVisibility(organizationId, enabled),
    onSuccess: () => {
      setNotice('Настройка видимости клиники обновлена.')
      queryClient.invalidateQueries({ queryKey: ['partner-network', 'clinic-discovery-visibility', organizationId] })
    },
    onError: (error: any) => setNotice(error?.message || 'Не удалось изменить видимость клиники. Нужны права управления настройками.'),
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['partner-network', 'connections', organizationId] })
  const requestMutation = useMutation({
    mutationFn: (partnerOrganizationId: string) => api.requestPartnerConnection(organizationId, partnerOrganizationId),
    onSuccess: () => { setNotice('Предложение сотрудничества отправлено. Оно появится у партнёра во входящих заявках.'); refresh() },
    onError: (error: any) => setNotice(error?.message || 'Не удалось отправить приглашение. Проверьте права и статус связи.'),
  })
  const decisionMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'ACCEPT' | 'REJECT' }) => api.decidePartnerConnection(id, organizationId, decision),
    onSuccess: (_data, variables) => {
      setNotice(variables.decision === 'ACCEPT' ? 'Сотрудничество подтверждено.' : 'Предложение отклонено.')
      refresh()
    },
    onError: (error: any) => setNotice(error?.message || 'Не удалось обработать предложение.'),
  })
  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'PAUSED' | 'TERMINATED' }) => api.updatePartnerConnectionStatus(id, organizationId, status),
    onSuccess: () => { setNotice('Статус партнёрской связи обновлён.'); refresh() },
    onError: (error: any) => setNotice(error?.message || 'Не удалось изменить статус связи.'),
  })

  const connections = useMemo(() => connectionsQuery.data ?? [], [connectionsQuery.data])
  const existingPartnerIds = useMemo(
    () => getCurrentCounterpartyOrganizationIds(connections, 'partner'),
    [connections],
  )
  const existingClinicIds = useMemo(
    () => getCurrentCounterpartyOrganizationIds(connections, 'clinic'),
    [connections],
  )
  const clinicDirectory = clinicDirectoryQuery.data || []
  const locations = useMemo(() => directoryQuery.data ?? [], [directoryQuery.data])
  const groupedLocations = useMemo(() => {
    const groups = new Map<string, any>()
    for (const row of locations) {
      const key = row.partnerOrganizationId
      if (!key) continue
      const current = groups.get(key) || {
        id: key,
        name: row.partnerName,
        type: row.partnerVertical || row.partnerType,
        logo: row.partnerLogo,
        locations: [],
      }
      current.locations.push(row.location)
      groups.set(key, current)
    }
    return [...groups.values()]
  }, [locations])

  const pendingIncoming = connections.filter((item: any) =>
    item.status === 'REQUESTED' && item.requestedToOrganizationId === organizationId,
  )
  const pendingOutgoing = connections.filter((item: any) =>
    item.status === 'REQUESTED' && item.requestedByOrganizationId === organizationId,
  )
  const activeConnections = connections.filter((item: any) => item.status === 'ACTIVE')
  const pausedConnections = connections.filter((item: any) => item.status === 'PAUSED')
  const closedConnections = connections.filter((item: any) => ['REJECTED', 'TERMINATED', 'EXPIRED'].includes(item.status))

  if (!organizationId) {
    return <Card className="p-5"><p className="text-sm text-txt-muted">Сначала выберите активный рабочий контекст организации.</p></Card>
  }

  return (
    <div className="space-y-4" data-testid="partner-network-panel">
      <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-dv-gold/15 bg-dv-gold/10 text-dv-gold"><Building2 size={20} /></div>
            <div>
              <h2 className="text-base font-semibold text-txt-primary">{mode === 'CLINIC' ? 'Партнёрская сеть клиники' : 'Клиники-партнёры'}</h2>
              <p className="mt-1 max-w-3xl text-sm text-txt-muted">
                {mode === 'CLINIC'
                  ? 'Находите диагностические центры и лаборатории, отправляйте предложения и управляйте подтверждённым сотрудничеством.'
                  : 'Управляйте отношениями с клиниками. Ваша организация и сотрудники остаются независимыми от каждой клиники.'}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setShowDirectory((value) => !value)} className="min-h-11 rounded-lg border border-bdr-subtle px-3 text-sm text-txt-primary transition-colors hover:bg-surface-raised-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50">
              {showDirectory ? 'Скрыть каталог' : mode === 'CLINIC' ? 'Найти партнёра' : 'Найти клинику'}
            </button>
            <button type="button" onClick={() => refresh()} className="min-h-11 rounded-xl border border-bdr-subtle px-3 text-sm text-txt-primary transition-colors hover:bg-surface-raised-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50">Обновить</button>
          </div>
        </div>
        {notice && <p role="status" className="rounded-xl border border-bdr-subtle bg-surface-2 px-3 py-2.5 text-sm text-txt-primary">{notice}</p>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          <StatCard label="Активных связей" value={activeConnections.length} icon={<CheckCircle2 size={16} />} tone="success" />
          <StatCard label="На паузе" value={pausedConnections.length} icon={<PauseCircle size={16} />} tone="warning" />
          <StatCard label="Входящих заявок" value={pendingIncoming.length} icon={<Clock3 size={16} />} tone="info" />
          <StatCard label="Исходящих заявок" value={pendingOutgoing.length} icon={<Send size={16} />} tone="gold" />
        </div>
      </Card>

      {mode === 'CLINIC' && (
        <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
          <div>
            <h3 className="font-semibold text-txt-primary">Размещение партнёров в клинике</h3>
            <p className="text-xs text-txt-muted">Клиника отдельно разрешает размещение диагностического или лабораторного партнёра на своей территории. Согласие можно отозвать в любой момент.</p>
          </div>
          {hostRequestsQuery.isLoading && <p className="text-sm text-txt-muted">Загрузка запросов…</p>}
          {hostRequestsQuery.isError && <p className="text-sm text-red-400">Не удалось загрузить запросы на размещение.</p>}
          {!hostRequestsQuery.isLoading && (hostRequestsQuery.data || []).length === 0 && (
            <p className="rounded-lg border border-dashed border-bdr-subtle p-4 text-center text-xs text-txt-muted">Запросов на размещение пока нет.</p>
          )}
          {(hostRequestsQuery.data || []).map((request: any) => (
            <div key={request.id} className="rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1 transition-[border-color,box-shadow] hover:border-dv-gold/20 hover:shadow-elev-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-txt-primary">{request.partner?.name || 'Партнёр'}</p>
                  <p className="mt-1 text-sm text-txt-primary">{request.name}</p>
                  <p className="mt-1 text-xs text-txt-muted">{[request.city, request.address].filter(Boolean).join(', ')}</p>
                  {request.hostBranch && <p className="mt-1 text-xs text-txt-muted">Филиал клиники: {request.hostBranch.name}</p>}
                  <p className="mt-1 text-xs text-txt-muted">{(request.serviceCategories || []).join(' · ')}</p>
                </div>
                <Badge variant={request.hostApprovalStatus === 'APPROVED' ? 'success' : request.hostApprovalStatus === 'PENDING' ? 'warning' : 'default'}>
                  {request.hostApprovalStatus === 'APPROVED' ? 'Согласовано' : request.hostApprovalStatus === 'PENDING' ? 'Ожидает решения' : 'Согласие отсутствует'}
                </Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {request.hostApprovalStatus === 'PENDING' && (
                  <>
                    <button type="button" disabled={hostDecisionMutation.isPending} onClick={() => hostDecisionMutation.mutate({ id: request.id, decision: 'APPROVE' })} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-dv-gold px-3 text-xs font-semibold text-black disabled:opacity-40"><CheckCircle2 size={14} />Разрешить</button>
                    <button type="button" disabled={hostDecisionMutation.isPending} onClick={() => hostDecisionMutation.mutate({ id: request.id, decision: 'REJECT' })} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-bdr-subtle px-3 text-xs text-txt-primary disabled:opacity-40"><XCircle size={14} />Отклонить</button>
                  </>
                )}
                {request.hostApprovalStatus === 'APPROVED' && (
                  <button type="button" disabled={hostDecisionMutation.isPending} onClick={() => setPendingConfirmation({ kind: 'REVOKE_HOST', id: request.id })} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-bdr-subtle px-3 text-xs text-red-400 disabled:opacity-40"><XCircle size={14} />Отозвать согласие</button>
                )}
              </div>
            </div>
          ))}
        </Card>
      )}

      {mode === 'CLINIC' && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h3 className="font-semibold text-txt-primary">Видимость клиники в каталоге для партнёров</h3>
            <p className="text-xs text-txt-muted">Партнёрские организации увидят только название, город и публичные названия филиалов. Контакты и адреса не раскрываются.</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-txt-primary">
            <input
              type="checkbox"
              checked={clinicVisibilityQuery.data === true}
              disabled={clinicVisibilityMutation.isPending || clinicVisibilityQuery.isLoading}
              onChange={(event) => clinicVisibilityMutation.mutate(event.target.checked)}
            />
            Разрешить партнёрам находить клинику
          </label>
        </Card>
      )}

      {mode === 'PARTNER' && showDirectory && (
        <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
          <div>
            <h3 className="font-semibold text-txt-primary">Найти клинику</h3>
            <p className="text-xs text-txt-muted">Показываются только клиники, которые самостоятельно включили видимость в партнёрском каталоге.</p>
          </div>
          <input value={city} onChange={(event) => setCity(event.target.value)} placeholder="Город" className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary shadow-sm focus-visible:border-dv-gold/40 md:max-w-sm" />
          {clinicDirectoryQuery.isLoading && <p className="text-sm text-txt-muted">Поиск клиник…</p>}
          {clinicDirectoryQuery.isError && <p className="text-sm text-red-400">Не удалось загрузить каталог клиник.</p>}
          {!clinicDirectoryQuery.isLoading && clinicDirectory.length === 0 && <p className="rounded-lg border border-dashed border-bdr-subtle p-5 text-center text-sm text-txt-muted">Пока нет клиник, открытых для поиска партнёрами.</p>}
          <div className="grid gap-3 lg:grid-cols-2">
            {clinicDirectory.map((clinic: any) => (
              <div key={clinic.id} className="rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1 transition-[border-color,box-shadow] hover:border-dv-gold/20 hover:shadow-elev-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-semibold text-txt-primary">{clinic.name}</h4>
                    <p className="mt-1 text-xs text-txt-muted">{clinic.city || clinic.branches?.[0]?.city || 'Город не указан'}</p>
                  </div>
                  <Badge variant="success">Открыта для партнёров</Badge>
                </div>
                {(clinic.branches || []).length > 0 && (
                  <div className="mt-3 space-y-1 text-xs text-txt-muted">
                    {clinic.branches.map((branch: any) => <p key={branch.id}>{branch.name}{branch.city ? ' · ' + branch.city : ''}</p>)}
                  </div>
                )}
                <button
                  type="button"
                  disabled={existingClinicIds.has(clinic.id) || requestMutation.isPending}
                  onClick={() => requestMutation.mutate(clinic.id)}
                  className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg bg-dv-gold px-3 text-sm font-semibold text-black disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Send size={14} />{existingClinicIds.has(clinic.id) ? 'Уже есть связь / заявка' : 'Предложить сотрудничество'}
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}

      {mode === 'CLINIC' && showDirectory && (
        <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
          <div>
            <h3 className="font-semibold text-txt-primary">Найти партнёра</h3>
            <p className="text-xs text-txt-muted">Каталог показывает только опубликованные и проверенные рабочие точки.</p>
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            <label className="relative">
              <Search size={15} className="absolute left-3 top-3 text-txt-muted" />
              <input value={city} onChange={(event) => setCity(event.target.value)} placeholder="Город" className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 pl-9 pr-3 text-sm text-txt-primary shadow-sm focus-visible:border-dv-gold/40" />
            </label>
            <select value={partnerType} onChange={(event) => setPartnerType(event.target.value)} className="min-h-11 rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary shadow-sm focus-visible:border-dv-gold/40">
              {PARTNER_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <input value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Услуга: CBCT, OPG…" className="min-h-11 rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary shadow-sm focus-visible:border-dv-gold/40" />
            <input value={service} onChange={(event) => setService(event.target.value)} placeholder="Название исследования или работы" className="min-h-11 rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary shadow-sm focus-visible:border-dv-gold/40" />
          </div>
          {directoryQuery.isLoading && <p className="text-sm text-txt-muted">Поиск партнёров…</p>}
          {directoryQuery.isError && <p className="text-sm text-red-400">Не удалось загрузить каталог партнёров.</p>}
          {!directoryQuery.isLoading && groupedLocations.length === 0 && <p className="rounded-lg border border-dashed border-bdr-subtle p-5 text-center text-sm text-txt-muted">По заданным параметрам проверенные партнёры не найдены.</p>}
          <div className="grid gap-3 lg:grid-cols-2">
            {groupedLocations.map((partner: any) => {
              const connected = existingPartnerIds.has(partner.id)
              return (
                <div key={partner.id} className="rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1 transition-[border-color,box-shadow] hover:border-dv-gold/20 hover:shadow-elev-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-semibold text-txt-primary">{partner.name}</h4>
                      <p className="mt-1 text-xs text-txt-muted">{PARTNER_VERTICAL_LABELS[partner.type] || partner.type}</p>
                    </div>
                    <Badge variant="success"><ShieldCheck size={12} />Проверен</Badge>
                  </div>
                  <div className="mt-3 space-y-2">
                    {partner.locations.map((location: any) => (
                      <div key={location.id} className="rounded-lg bg-surface-2 p-2 text-xs text-txt-muted">
                        <p className="font-medium text-txt-primary">{location.name}</p>
                        <p className="mt-1 flex items-center gap-1"><MapPin size={12} />{[location.city, location.address].filter(Boolean).join(', ') || 'Адрес по запросу'}</p>
                        <p className="mt-1">{(location.serviceCategories || []).join(' · ')}</p>

                        <p className="mt-1">{(location.serviceModes || []).join(' · ')}</p>
                        {(location.services || []).length > 0 && (
                          <div className="mt-2 border-t border-bdr-subtle pt-2">
                            <p className="mb-1 font-medium text-txt-primary">Доступные услуги в этой точке</p>
                            {(location.services || []).map((item: any) => (
                              <div key={item.vertical + ':' + item.serviceId} className="flex flex-wrap items-start justify-between gap-2 py-1">
                                <span className="min-w-0 flex-1 text-txt-primary">{item.name}</span>
                                <span className="shrink-0">{formatMinorTenge(item.priceMinor)}</span>
                                {item.turnaroundValue != null && <span className="shrink-0 text-txt-muted">{item.turnaroundValue} {item.turnaroundUnit === 'MINUTES' ? 'мин.' : item.turnaroundUnit === 'HOURS' ? 'ч.' : 'дн.'}</span>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="mt-3">
                    <button type="button" disabled={connected || requestMutation.isPending} onClick={() => requestMutation.mutate(partner.id)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-dv-gold px-3 text-sm font-semibold text-black disabled:cursor-not-allowed disabled:opacity-40">
                      <Send size={14} />{connected ? 'Уже есть связь / заявка' : 'Предложить сотрудничество'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
        <div>
          <h3 className="font-semibold text-txt-primary">{mode === 'CLINIC' ? 'Мои партнёры и заявки' : 'Связи с клиниками'}</h3>
          <p className="text-xs text-txt-muted">Отношения между организациями не открывают полный доступ к пациентам, персоналу или финансам другой стороны.</p>
        </div>
        {connectionsQuery.isLoading && <p className="text-sm text-txt-muted">Загрузка партнёрских связей…</p>}
        {connectionsQuery.isError && <p className="text-sm text-red-400">Не удалось загрузить партнёрские связи.</p>}
        {pendingIncoming.map((connection: any) => (
          <div key={connection.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1">
            <div className="min-w-0">
              <p className="font-medium text-txt-primary">{mode === 'CLINIC' ? connection.partner?.name : connection.clinic?.name}</p>
              <p className="mt-1 text-xs text-txt-muted">Входящее предложение · {new Date(connection.requestedAt).toLocaleDateString('ru-RU')}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ id: connection.id, decision: 'ACCEPT' })} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-dv-gold px-3 text-xs font-semibold text-black"><CheckCircle2 size={14} />Принять</button>
              <button type="button" disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ id: connection.id, decision: 'REJECT' })} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-bdr-subtle px-3 text-xs text-txt-primary"><XCircle size={14} />Отклонить</button>
            </div>
          </div>
        ))}
        {connections.filter((connection: any) => !pendingIncoming.some((item: any) => item.id === connection.id)).map((connection: any) => {
          const counterparty = mode === 'CLINIC' ? connection.partner : connection.clinic
          return (
            <div key={connection.id} className="rounded-2xl border border-bdr-subtle bg-surface-raised p-4 shadow-elev-1 transition-[border-color,box-shadow] hover:border-dv-gold/20 hover:shadow-elev-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-txt-primary">{counterparty?.name || 'Организация-партнёр'}</p>
                  <p className="mt-1 text-xs text-txt-muted">{connection.status === 'REQUESTED' ? 'Исходящее приглашение' : 'Партнёрская связь'}</p>
                </div>
                {statusBadge(connection.status)}
              </div>
              {connection.scopes?.length > 0 && (
                <p className="mt-2 text-xs text-txt-muted">Согласованные области: {connection.scopes.length}</p>
              )}
              {['ACTIVE', 'PAUSED'].includes(connection.status) && (
                <PartnerConnectionScopesPanel connection={connection} organizationId={organizationId} />
              )}
              {['ACTIVE', 'PAUSED'].includes(connection.status) && (
                <PartnerAgreementsPanel connection={connection} organizationId={organizationId} />
              )}
              {connection.status === 'ACTIVE' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={statusMutation.isPending} onClick={() => statusMutation.mutate({ id: connection.id, status: 'PAUSED' })} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-bdr-subtle px-3 text-xs text-txt-primary"><PauseCircle size={14} />Приостановить</button>
                  <button type="button" disabled={statusMutation.isPending} onClick={() => setPendingConfirmation({ kind: 'TERMINATE_CONNECTION', id: connection.id })} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-bdr-subtle px-3 text-xs text-red-400"><XCircle size={14} />Завершить</button>
                </div>
              )}
              {connection.status === 'PAUSED' && (
                <button type="button" disabled={statusMutation.isPending} onClick={() => statusMutation.mutate({ id: connection.id, status: 'ACTIVE' })} className="mt-3 inline-flex min-h-9 items-center gap-1 rounded-lg border border-bdr-subtle px-3 text-xs text-txt-primary"><CheckCircle2 size={14} />Возобновить</button>
              )}
            </div>
          )
        })}
        {!connectionsQuery.isLoading && connections.length === 0 && <p className="rounded-lg border border-dashed border-bdr-subtle p-5 text-center text-sm text-txt-muted">Партнёрских связей пока нет.</p>}
      </Card>

      {closedConnections.length > 0 && (
        <Card className="space-y-2 p-4">
          <h3 className="font-semibold text-txt-primary">Архив отношений</h3>
          {closedConnections.map((connection: any) => (
            <div key={connection.id} className="flex items-center justify-between gap-3 border-b border-bdr-subtle py-2 last:border-0">
              <span className="text-sm text-txt-primary">{(mode === 'CLINIC' ? connection.partner?.name : connection.clinic?.name) || 'Организация'}</span>
              {statusBadge(connection.status)}
            </div>
          ))}
        </Card>
      )}
      <ConfirmModal
        open={pendingConfirmation !== null}
        title={pendingConfirmation?.kind === 'REVOKE_HOST' ? 'Отозвать согласие на размещение?' : 'Завершить сотрудничество?'}
        message={pendingConfirmation?.kind === 'REVOKE_HOST'
          ? 'Рабочая точка партнёра будет скрыта из каталога.'
          : 'История направлений и заказов сохранится. Новые операции по этой связи будут остановлены.'}
        confirmLabel={pendingConfirmation?.kind === 'REVOKE_HOST' ? 'Отозвать согласие' : 'Завершить'}
        variant="danger"
        onClose={() => setPendingConfirmation(null)}
        onConfirm={() => {
          const pending = pendingConfirmation
          setPendingConfirmation(null)
          if (pending?.kind === 'REVOKE_HOST') {
            hostDecisionMutation.mutate({ id: pending.id, decision: 'REVOKE' })
          } else if (pending?.kind === 'TERMINATE_CONNECTION') {
            statusMutation.mutate({ id: pending.id, status: 'TERMINATED' })
          }
        }}
      />
    </div>
  )
}

export default PartnerNetworkPanel
