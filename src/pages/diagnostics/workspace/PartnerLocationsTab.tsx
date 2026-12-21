import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, CheckCircle2, Clock3, MapPin, Plus, RefreshCw } from 'lucide-react'
import { Card } from '@/components/ui/ds/Card'
import { Badge } from '@/components/ui/ds/Badge'
import * as api from '@/utils/api'

type LocationType = 'OWN_BRANCH' | 'HOSTED_AT_CLINIC' | 'MOBILE_SERVICE' | 'DELIVERY_AREA' | 'PICKUP_POINT'

const LOCATION_TYPES: Array<{ value: LocationType; label: string; description: string }> = [
  { value: 'OWN_BRANCH', label: 'Собственный филиал', description: 'Физический филиал, уже зарегистрированный в вашей организации.' },
  { value: 'HOSTED_AT_CLINIC', label: 'На территории клиники', description: 'Точка партнёра внутри клиники. Клиника должна отдельно подтвердить размещение.' },
  { value: 'MOBILE_SERVICE', label: 'Выездное обслуживание', description: 'Специалист или мобильная бригада выезжает к клиенту.' },
  { value: 'DELIVERY_AREA', label: 'Зона доставки / забора', description: 'Территория курьерского обслуживания без создания филиала.' },
  { value: 'PICKUP_POINT', label: 'Пункт приёма / выдачи', description: 'Точка приёма материала или выдачи готовой работы.' },
]

const SERVICE_MODES = [
  { value: 'ON_SITE', label: 'Приём на месте' },
  { value: 'VISIT_CLINIC', label: 'Выезд в клинику' },
  { value: 'SPECIMEN_PICKUP', label: 'Забор материала' },
  { value: 'DELIVERY', label: 'Доставка' },
  { value: 'COURIER', label: 'Курьер' },
  { value: 'REMOTE', label: 'Удалённое взаимодействие' },
]

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Черновик',
  PENDING_REVIEW: 'На проверке',
  VERIFIED: 'Опубликована',
  REJECTED: 'Отклонена',
  SUSPENDED: 'Приостановлена',
}

const HOST_STATUS_LABELS: Record<string, string> = {
  NOT_REQUIRED: 'Согласие не требуется',
  PENDING: 'Ожидает согласия клиники',
  APPROVED: 'Клиника согласовала',
  REJECTED: 'Клиника отклонила',
}

function splitCsv(value: string): string[] {
  return Array.from(new Set(value.split(',').map((item) => item.trim()).filter(Boolean)))
}

export function PartnerLocationsTab({ organizationId }: { organizationId: string }) {
  const queryClient = useQueryClient()
  const [locationType, setLocationType] = useState<LocationType>('OWN_BRANCH')
  const [name, setName] = useState('')
  const [branchId, setBranchId] = useState('')
  const [hostOrganizationId, setHostOrganizationId] = useState('')
  const [hostBranchId, setHostBranchId] = useState('')
  const [city, setCity] = useState('')
  const [address, setAddress] = useState('')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [serviceCategories, setServiceCategories] = useState('')
  const [serviceModes, setServiceModes] = useState<string[]>(['ON_SITE'])
  const [coverageCities, setCoverageCities] = useState('')
  const [isAddressPublic, setIsAddressPublic] = useState(false)
  const [isContactPublic, setIsContactPublic] = useState(false)
  const [message, setMessage] = useState('')

  const branchQuery = useQuery({
    queryKey: ['partner-network', 'branches', organizationId],
    queryFn: () => api.listBranches({ organizationId }),
    enabled: Boolean(organizationId),
  })
  const locationsQuery = useQuery({
    queryKey: ['partner-network', 'locations', organizationId],
    queryFn: () => api.getPartnerWorkLocations(organizationId),
    enabled: Boolean(organizationId),
  })

  const branches = useMemo(() => (branchQuery.data || []).filter((branch: any) => branch.active !== false), [branchQuery.data])
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['partner-network', 'locations', organizationId] })

  const createMutation = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {
        organizationId,
        locationType,
        name,
        city: city || undefined,
        address: address || undefined,
        contactPhone: contactPhone || undefined,
        latitude: latitude.trim() ? Number(latitude) : undefined,
        longitude: longitude.trim() ? Number(longitude) : undefined,
        serviceCategories: splitCsv(serviceCategories),
        serviceModes,
        serviceArea: coverageCities.trim() ? { cities: splitCsv(coverageCities) } : undefined,
        isAddressPublic,
        isContactPublic,
        ...(locationType === 'OWN_BRANCH' ? { branchId } : {}),
        ...(locationType === 'HOSTED_AT_CLINIC' ? {
          hostOrganizationId,
          hostBranchId: hostBranchId || undefined,
        } : {}),
      }
      return api.createPartnerWorkLocation(payload as Record<string, unknown> & { organizationId: string })
    },
    onSuccess: () => {
      setMessage('Рабочая точка создана. Для отображения в каталоге отправьте её на проверку.')
      setName('')
      setAddress('')
      setLatitude('')
      setLongitude('')
      refresh()
    },
    onError: (error: any) => setMessage(error?.message || 'Не удалось создать рабочую точку. Проверьте данные и права доступа.'),
  })

  const submitMutation = useMutation({
    mutationFn: (id: string) => api.submitPartnerWorkLocation(id),
    onSuccess: () => { setMessage('Рабочая точка отправлена на проверку.'); refresh() },
    onError: (error: any) => setMessage(error?.message || 'Не удалось отправить точку на проверку.'),
  })

  const archiveMutation = useMutation({
    mutationFn: (id: string) => api.archivePartnerWorkLocation(id),
    onSuccess: () => { setMessage('Рабочая точка архивирована и больше не отображается в каталоге.'); refresh() },
    onError: (error: any) => setMessage(error?.message || 'Не удалось архивировать рабочую точку.'),
  })

  const canCreate = name.trim().length >= 2
    && splitCsv(serviceCategories).length > 0
    && serviceModes.length > 0
    && (locationType !== 'OWN_BRANCH' || Boolean(branchId))
    && (locationType !== 'HOSTED_AT_CLINIC' || Boolean(hostOrganizationId.trim() && city.trim() && address.trim()))
    && (!latitude.trim() && !longitude.trim() || Boolean(latitude.trim() && longitude.trim()))
    && !createMutation.isPending

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-txt-primary">Филиалы и география обслуживания</h2>
            <p className="mt-1 max-w-3xl text-sm text-txt-muted">
              Укажите, где партнёр принимает пациентов, забирает материал, выполняет исследования или доставляет готовые работы.
              Выездные и логистические зоны не создают оплачиваемый филиал.
            </p>
          </div>
          <Badge variant="info">Профиль партнёра</Badge>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium text-txt-primary">Тип рабочей точки</span>
            <select value={locationType} onChange={(event) => setLocationType(event.target.value as LocationType)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary">
              {LOCATION_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <span className="block text-xs text-txt-muted">{LOCATION_TYPES.find((item) => item.value === locationType)?.description}</span>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-txt-primary">Название точки</span>
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={140} placeholder="Например, Центральный филиал" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
          </label>

          {locationType === 'OWN_BRANCH' && (
            <label className="space-y-1 text-sm md:col-span-2">
              <span className="font-medium text-txt-primary">Существующий филиал организации</span>
              <select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary">
                <option value="">Выберите филиал</option>
                {branches.map((branch: any) => <option key={branch.id} value={branch.id}>{branch.name}{branch.city ? ` · ${branch.city}` : ''}</option>)}
              </select>
              {branchQuery.isLoading && <span className="text-xs text-txt-muted">Загрузка филиалов…</span>}
            </label>
          )}

          {locationType === 'HOSTED_AT_CLINIC' && (
            <>
              <label className="space-y-1 text-sm">
                <span className="font-medium text-txt-primary">ID организации-клиники</span>
                <input value={hostOrganizationId} onChange={(event) => setHostOrganizationId(event.target.value)} placeholder="ID клиники" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium text-txt-primary">ID филиала клиники (необязательно)</span>
                <input value={hostBranchId} onChange={(event) => setHostBranchId(event.target.value)} placeholder="ID филиала" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
              </label>
            </>
          )}

          <label className="space-y-1 text-sm">
            <span className="font-medium text-txt-primary">Город</span>
            <input value={city} onChange={(event) => setCity(event.target.value)} maxLength={100} placeholder="Тараз" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-txt-primary">Адрес</span>
            <input value={address} onChange={(event) => setAddress(event.target.value)} maxLength={240} placeholder="Улица, дом, помещение" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-txt-primary">Широта</span>
            <input value={latitude} onChange={(event) => setLatitude(event.target.value)} inputMode="decimal" placeholder="Например, 42.9000" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-txt-primary">Долгота</span>
            <input value={longitude} onChange={(event) => setLongitude(event.target.value)} inputMode="decimal" placeholder="Например, 71.3667" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
          </label>
          <label className="space-y-1 text-sm md:col-span-2">
            <span className="font-medium text-txt-primary">Контактный телефон рабочей точки</span>
            <input value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} maxLength={32} placeholder="+7…" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
          </label>
          <label className="space-y-1 text-sm md:col-span-2">
            <span className="font-medium text-txt-primary">Категории услуг через запятую</span>
            <input value={serviceCategories} onChange={(event) => setServiceCategories(event.target.value)} placeholder="DENTAL_DIAGNOSTICS, CBCT, OPG" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
          </label>
          <label className="space-y-1 text-sm md:col-span-2">
            <span className="font-medium text-txt-primary">Города зоны обслуживания (для выезда и доставки)</span>
            <input value={coverageCities} onChange={(event) => setCoverageCities(event.target.value)} placeholder="Тараз, Шу, Мерке" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
          </label>
          <fieldset className="space-y-2 text-sm md:col-span-2">
            <legend className="font-medium text-txt-primary">Способы обслуживания</legend>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {SERVICE_MODES.map((mode) => (
                <label key={mode.value} className="flex min-h-10 items-center gap-2 rounded-lg border border-bdr-subtle px-3">
                  <input type="checkbox" checked={serviceModes.includes(mode.value)} onChange={(event) => setServiceModes((current) => event.target.checked ? [...current, mode.value] : current.filter((item) => item !== mode.value))} />
                  <span>{mode.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-4 text-sm md:col-span-2">
            <label className="flex items-center gap-2"><input type="checkbox" checked={isAddressPublic} onChange={(event) => setIsAddressPublic(event.target.checked)} />Показывать точный адрес в каталоге</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={isContactPublic} onChange={(event) => setIsContactPublic(event.target.checked)} />Показывать телефон в каталоге</label>
          </div>
        </div>

        {message && <p role="status" className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-txt-primary">{message}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-txt-muted">Публичное отображение включается только после проверки DentVision. Размещение в клинике дополнительно требует согласия её владельца или администратора.</p>
          <button type="button" disabled={!canCreate} onClick={() => createMutation.mutate()} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-dv-gold px-4 text-sm font-semibold text-black disabled:cursor-not-allowed disabled:opacity-40">
            <Plus size={16} />Добавить рабочую точку
          </button>
        </div>
      </Card>

      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-txt-primary">Мои рабочие точки</h3>
            <p className="text-xs text-txt-muted">Каждая точка публикуется отдельно после проверки.</p>
          </div>
          <button type="button" onClick={() => refresh()} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-sm text-txt-primary"><RefreshCw size={14} />Обновить</button>
        </div>

        {locationsQuery.isLoading && <p className="text-sm text-txt-muted">Загрузка рабочих точек…</p>}
        {locationsQuery.isError && <p className="text-sm text-red-400">Не удалось загрузить рабочие точки. Проверьте доступ к организации.</p>}
        {!locationsQuery.isLoading && (locationsQuery.data || []).length === 0 && (
          <div className="rounded-xl border border-dashed border-bdr-subtle p-6 text-center">
            <MapPin className="mx-auto mb-2 text-txt-muted" size={24} />
            <p className="text-sm font-medium text-txt-primary">Рабочие точки пока не добавлены</p>
            <p className="mt-1 text-xs text-txt-muted">Добавьте филиал, место работы в клинике или зону выезда и доставки.</p>
          </div>
        )}
        <div className="grid gap-3 lg:grid-cols-2">
          {(locationsQuery.data || []).map((location: any) => (
            <div key={location.id} className="rounded-xl border border-bdr-subtle p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="font-semibold text-txt-primary">{location.name}</h4>
                  <p className="mt-1 text-xs text-txt-muted">{LOCATION_TYPES.find((item) => item.value === location.locationType)?.label || location.locationType}</p>
                </div>
                <Badge variant={location.publicationStatus === 'VERIFIED' ? 'success' : location.publicationStatus === 'REJECTED' ? 'error' : 'default'}>
                  {STATUS_LABELS[location.publicationStatus] || location.publicationStatus}
                </Badge>
              </div>
              <div className="mt-3 space-y-1 text-sm text-txt-muted">
                <p>{[location.city, location.address].filter(Boolean).join(', ') || 'Адрес не указан'}</p>
                <p>{(location.serviceCategories || []).join(' · ')}</p>
                <p>{(location.serviceModes || []).map((mode: string) => SERVICE_MODES.find((item) => item.value === mode)?.label || mode).join(' · ')}</p>
                {location.locationType === 'HOSTED_AT_CLINIC' && (
                  <p className="text-xs">{HOST_STATUS_LABELS[location.hostApprovalStatus] || location.hostApprovalStatus}</p>
                )}
                {location.latitude != null && location.longitude != null && (
                  <p className="text-xs">Координаты: {Number(location.latitude).toFixed(5)}, {Number(location.longitude).toFixed(5)}</p>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {location.publicationStatus !== 'VERIFIED' && location.publicationStatus !== 'PENDING_REVIEW' && (
                  <button type="button" disabled={submitMutation.isPending || (location.locationType === 'HOSTED_AT_CLINIC' && location.hostApprovalStatus !== 'APPROVED')} onClick={() => submitMutation.mutate(location.id)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-xs font-medium text-txt-primary disabled:opacity-40">
                    <CheckCircle2 size={14} />Отправить на проверку
                  </button>
                )}
                {location.publicationStatus === 'PENDING_REVIEW' && <span className="inline-flex items-center gap-1 text-xs text-amber-400"><Clock3 size={14} />Ожидает проверки DentVision</span>}
                <button type="button" disabled={archiveMutation.isPending} onClick={() => {
                  if (window.confirm('Архивировать рабочую точку? Она перестанет отображаться в каталоге, история заказов сохранится.')) archiveMutation.mutate(location.id)
                }} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-xs text-red-400 disabled:opacity-40">
                  <Archive size={14} />Архивировать
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

export default PartnerLocationsTab
