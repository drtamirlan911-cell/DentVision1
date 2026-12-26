import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, CheckCircle2, Clock3, ListChecks, MapPin, Pencil, Plus, RefreshCw, Save, X } from 'lucide-react'
import { Card } from '@/components/ui/ds/Card'
import { ConfirmModal } from '@/components/ui/ds/Modal'
import { Badge } from '@/components/ui/ds/Badge'
import * as api from '@/utils/api'
import {
  buildPartnerWorkLocationPatch,
  createPartnerLocationEditDraft,
  type PartnerLocationEditDraft,
} from './partnerLocationEditing'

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

type ServiceDraft = {
  selected: boolean;
  priceOverride: string;
  turnaround: string;
}

function locationServiceKey(service: any): string {
  return service.vertical + ':' + service.serviceId
}

function minorToTengeInput(value: string | null | undefined): string {
  if (!value) return ''
  try {
    const minor = BigInt(value)
    const whole = minor / 100n
    const fraction = String(minor % 100n).padStart(2, '0')
    return fraction === '00' ? String(whole) : String(whole) + '.' + fraction
  } catch {
    return ''
  }
}

function tengeInputToMinor(value: string): string | null {
  const normalized = value.trim().replace(',', '.')
  if (!normalized) return null
  const match = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(normalized)
  if (!match) return null
  const whole = BigInt(match[1])
  const fraction = BigInt((match[2] || '').padEnd(2, '0'))
  return (whole * 100n + fraction).toString()
}

const TURNAROUND_UNIT_LABELS: Record<string, string> = {
  MINUTES: 'мин.',
  HOURS: 'ч.',
  DAYS: 'дн.',
}

const SERVICE_VERTICAL_LABELS: Record<string, string> = {
  DIAGNOSTIC_STUDY: 'Диагностика',
  MEDICAL_LAB_TEST: 'Медицинский анализ',
  DENTAL_LAB_SERVICE: 'Зуботехническая работа',
}

function LocationServiceEditor({ locationId }: { locationId: string }) {
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const [draft, setDraft] = useState<Record<string, ServiceDraft>>({})
  const [saveMessage, setSaveMessage] = useState('')

  const query = useQuery({
    queryKey: ['partner-network', 'location-services', locationId],
    queryFn: () => api.getPartnerLocationServiceCandidates(locationId),
    enabled: Boolean(locationId && expanded),
    staleTime: 30_000,
  })

  useEffect(() => {
    if (!query.data?.services) return
    const next: Record<string, ServiceDraft> = {}
    for (const service of query.data.services) {
      next[locationServiceKey(service)] = {
        selected: service.assigned === true,
        priceOverride: minorToTengeInput(service.priceMinorOverride),
        turnaround: service.locationTurnaroundValue == null ? '' : String(service.locationTurnaroundValue),
      }
    }
    setDraft(next)
  }, [query.data])

  const services = query.data?.services || []
  const selectedCount = services.filter((service: any) => draft[locationServiceKey(service)]?.selected).length

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = services
        .filter((service: any) => draft[locationServiceKey(service)]?.selected)
        .map((service: any) => {
          const value = draft[locationServiceKey(service)] || { selected: false, priceOverride: '', turnaround: '' }
          const priceMinorOverride = value.priceOverride.trim() ? tengeInputToMinor(value.priceOverride) : null
          if (value.priceOverride.trim() && priceMinorOverride === null) {
            throw new Error('Цена должна быть числом с точностью не более двух знаков после запятой.')
          }
          const turnaroundValue = value.turnaround.trim() ? Number(value.turnaround) : null
          if (turnaroundValue !== null && (!Number.isSafeInteger(turnaroundValue) || turnaroundValue < 0)) {
            throw new Error('Срок выполнения должен быть целым неотрицательным числом.')
          }
          const turnaroundUnit = service.vertical === 'DIAGNOSTIC_STUDY'
            ? 'MINUTES'
            : service.vertical === 'MEDICAL_LAB_TEST' ? 'HOURS' : 'DAYS'
          return {
            vertical: service.vertical,
            serviceId: service.serviceId,
            priceMinorOverride,
            turnaroundValue,
            turnaroundUnit: turnaroundValue === null ? null : turnaroundUnit,
          }
        })
      return api.setPartnerLocationServices(locationId, payload)
    },
    onSuccess: () => {
      setSaveMessage('Услуги рабочей точки сохранены.')
      queryClient.invalidateQueries({ queryKey: ['partner-network', 'location-services', locationId] })
      queryClient.invalidateQueries({ queryKey: ['partner-network', 'directory'] })
    },
    onError: (error: any) => setSaveMessage(error?.message || 'Не удалось сохранить услуги.'),
  })

  return (
    <div className="mt-3 rounded-lg border border-bdr-subtle">
      <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left">
        <span className="inline-flex items-center gap-2 text-sm font-medium text-txt-primary"><ListChecks size={15} />Услуги этой точки</span>
        <span className="text-xs text-txt-muted">{expanded ? 'Свернуть' : 'Настроить'}{selectedCount ? ` · ${selectedCount} выбрано` : ''}</span>
      </button>
      {expanded && (
        <div className="space-y-3 border-t border-bdr-subtle p-3">
          <p className="text-xs text-txt-muted">
            Выберите услуги из действующего каталога вашей организации. Цена и срок здесь могут отличаться от общего прайса, но саму услугу нужно сначала создать в соответствующем каталоге.
          </p>
          {query.isLoading && <p className="text-sm text-txt-muted">Загрузка каталога услуг…</p>}
          {query.isError && <p className="text-sm text-red-400">Не удалось загрузить услуги. Проверьте доступ к каталогу организации.</p>}
          {!query.isLoading && !query.isError && services.length === 0 && (
            <p className="rounded-lg border border-dashed border-bdr-subtle p-3 text-xs text-txt-muted">
              В основном каталоге пока нет активных услуг. Сначала добавьте исследования, анализы или зуботехнические работы в соответствующем разделе.
            </p>
          )}
          <div className="space-y-2">
            {services.map((service: any) => {
              const key = locationServiceKey(service)
              const value = draft[key] || { selected: service.assigned === true, priceOverride: '', turnaround: '' }
              const basePrice = minorToTengeInput(service.basePriceMinor)
              const unit = service.vertical === 'DIAGNOSTIC_STUDY'
                ? 'MINUTES'
                : service.vertical === 'MEDICAL_LAB_TEST' ? 'HOURS' : 'DAYS'
              return (
                <div key={key} className="rounded-lg bg-surface-2 p-3">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" checked={value.selected} onChange={(event) => setDraft((current) => ({
                      ...current,
                      [key]: { ...value, selected: event.target.checked },
                    }))} className="mt-1" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-txt-primary">{service.name}</span>
                      <span className="mt-0.5 block text-xs text-txt-muted">{SERVICE_VERTICAL_LABELS[service.vertical] || service.vertical} · {String(service.category || '')}</span>
                      {service.description && <span className="mt-1 block text-xs text-txt-muted">{service.description}</span>}
                      <span className="mt-1 block text-xs text-txt-muted">
                        Каталожная цена: {basePrice ? `${basePrice} ₸` : 'не задана'}
                        {service.turnaroundValue != null ? ` · Срок: ${service.turnaroundValue} ${TURNAROUND_UNIT_LABELS[service.turnaroundUnit] || ''}` : ''}
                      </span>
                    </span>
                  </label>
                  {value.selected && (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <label className="space-y-1 text-xs text-txt-muted">
                        <span>Цена в этой точке, ₸ (пусто — общий прайс)</span>
                        <input value={value.priceOverride} onChange={(event) => setDraft((current) => ({
                          ...current,
                          [key]: { ...value, priceOverride: event.target.value },
                        }))} inputMode="decimal" placeholder={basePrice || 'Без изменения'} className="min-h-9 w-full rounded-md border border-bdr-subtle bg-surface-1 px-2 text-sm text-txt-primary" />
                      </label>
                      <label className="space-y-1 text-xs text-txt-muted">
                        <span>Срок в {TURNAROUND_UNIT_LABELS[unit]}</span>
                        <input value={value.turnaround} onChange={(event) => setDraft((current) => ({
                          ...current,
                          [key]: { ...value, turnaround: event.target.value },
                        }))} inputMode="numeric" placeholder={service.turnaroundValue == null ? 'Без изменения' : String(service.turnaroundValue)} className="min-h-9 w-full rounded-md border border-bdr-subtle bg-surface-1 px-2 text-sm text-txt-primary" />
                      </label>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {saveMessage && <p role="status" className="text-xs text-txt-muted">{saveMessage}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-txt-muted">Снятие галочки исключает услугу из этой точки, но не удаляет её из каталога организации.</p>
            <button type="button" disabled={saveMutation.isPending || query.isLoading || query.isError} onClick={() => saveMutation.mutate()} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-dv-gold px-3 text-xs font-semibold text-black disabled:opacity-40">
              <Save size={14} />Сохранить услуги
            </button>
          </div>
        </div>
      )}
    </div>
  )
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
  const [archiveLocationId, setArchiveLocationId] = useState<string | null>(null)
  const [editingLocation, setEditingLocation] = useState<{ id: string; draft: PartnerLocationEditDraft } | null>(null)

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
  const hostClinicsQuery = useQuery({
    queryKey: ['partner-network', 'clinic-directory', 'host-selector'],
    queryFn: () => api.searchPartnerClinicDirectory(),
    enabled: Boolean(organizationId && locationType === 'HOSTED_AT_CLINIC'),
    staleTime: 30_000,
  })

  const branches = useMemo(() => (branchQuery.data || []).filter((branch: any) => branch.active !== false), [branchQuery.data])
  const hostClinics = hostClinicsQuery.data || []
  const selectedHostClinic = hostClinics.find((clinic: any) => clinic.id === hostOrganizationId)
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

  const hostRequestMutation = useMutation({
    mutationFn: (id: string) => api.requestPartnerLocationHostApproval(id),
    onSuccess: () => { setMessage('Запрос на размещение повторно отправлен клинике.'); refresh() },
    onError: (error: any) => setMessage(error?.message || 'Не удалось повторно запросить согласие клиники.'),
  })

  const archiveMutation = useMutation({
    mutationFn: (id: string) => api.archivePartnerWorkLocation(id),
    onSuccess: () => { setMessage('Рабочая точка архивирована и больше не отображается в каталоге.'); refresh() },
    onError: (error: any) => setMessage(error?.message || 'Не удалось архивировать рабочую точку.'),
  })

  const editMutation = useMutation({
    mutationFn: ({ id, draft }: { id: string; draft: PartnerLocationEditDraft }) => {
      const parsed = buildPartnerWorkLocationPatch(draft)
      if (parsed.ok === false) throw new Error(parsed.error)
      return api.updatePartnerWorkLocation(id, parsed.data)
    },
    onSuccess: (result: any) => {
      const updated = result?.data ?? result
      setMessage(updated?.hostApprovalStatus === 'PENDING'
        ? 'Профиль обновлён. Согласие клиники ожидает подтверждения; после него отправьте точку на проверку DentVision.'
        : 'Профиль обновлён и возвращён в черновик. Отправьте точку на повторную проверку DentVision.')
      setEditingLocation(null)
      queryClient.invalidateQueries({ queryKey: ['partner-network', 'locations', organizationId] })
      queryClient.invalidateQueries({ queryKey: ['partner-network', 'directory'] })
    },
    onError: (error: any) => setMessage(error?.message || 'Не удалось обновить рабочую точку.'),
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
                <span className="font-medium text-txt-primary">Клиника, на территории которой будет работать партнёр</span>
                <select value={hostOrganizationId} onChange={(event) => { setHostOrganizationId(event.target.value); setHostBranchId('') }} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary">
                  <option value="">Выберите клинику</option>
                  {hostClinics.map((clinic: any) => <option key={clinic.id} value={clinic.id}>{clinic.name}{clinic.city ? ' · ' + clinic.city : ''}</option>)}
                </select>
                {hostClinicsQuery.isLoading && <span className="text-xs text-txt-muted">Загрузка открытых клиник…</span>}
                {!hostClinicsQuery.isLoading && hostClinics.length === 0 && <span className="text-xs text-txt-muted">Нет клиник, открытых для поиска партнёрами. Клиника может включить видимость в своём кабинете.</span>}
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium text-txt-primary">Филиал клиники (необязательно)</span>
                <select value={hostBranchId} onChange={(event) => setHostBranchId(event.target.value)} disabled={!selectedHostClinic} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary disabled:opacity-40">
                  <option value="">Вся клиника / филиал не выбран</option>
                  {(selectedHostClinic?.branches || []).map((branch: any) => <option key={branch.id} value={branch.id}>{branch.name}{branch.city ? ' · ' + branch.city : ''}</option>)}
                </select>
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
                <button
                  type="button"
                  disabled={editMutation.isPending}
                  aria-expanded={editingLocation?.id === location.id}
                  onClick={() => setEditingLocation((current) => current?.id === location.id
                    ? null
                    : { id: location.id, draft: createPartnerLocationEditDraft(location) })}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-sm font-medium text-txt-primary disabled:opacity-40"
                >
                  <Pencil size={14} />{editingLocation?.id === location.id ? 'Закрыть редактирование' : 'Изменить точку'}
                </button>
              </div>
              {editingLocation?.id === location.id && (
                <div className="mt-3 space-y-3 rounded-xl border border-dv-gold/20 bg-surface-2 p-3" data-testid={`partner-location-edit-${location.id}`}>
                  <div>
                    <h5 className="text-sm font-semibold text-txt-primary">Редактирование рабочей точки</h5>
                    <p className="mt-1 text-xs text-txt-muted">
                      Изменение профиля вернёт точку в черновик и потребует повторной проверки DentVision.
                      Для размещения на территории клиники изменение города, адреса или координат также потребует нового согласия клиники.
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-sm">
                      <span className="font-medium text-txt-primary">Название точки</span>
                      <input value={editingLocation!.draft.name} maxLength={140} onChange={(event) => setEditingLocation((current) => current ? { ...current, draft: { ...current.draft, name: event.target.value } } : current)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
                    </label>
                    <label className="space-y-1 text-sm">
                      <span className="font-medium text-txt-primary">Город</span>
                      <input value={editingLocation!.draft.city} maxLength={100} onChange={(event) => setEditingLocation((current) => current ? { ...current, draft: { ...current.draft, city: event.target.value } } : current)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
                    </label>
                    <label className="space-y-1 text-sm sm:col-span-2">
                      <span className="font-medium text-txt-primary">Адрес</span>
                      <input value={editingLocation!.draft.address} maxLength={240} onChange={(event) => setEditingLocation((current) => current ? { ...current, draft: { ...current.draft, address: event.target.value } } : current)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
                    </label>
                    <label className="space-y-1 text-sm">
                      <span className="font-medium text-txt-primary">Широта</span>
                      <input value={editingLocation!.draft.latitude} inputMode="decimal" placeholder="42.9000" onChange={(event) => setEditingLocation((current) => current ? { ...current, draft: { ...current.draft, latitude: event.target.value } } : current)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
                    </label>
                    <label className="space-y-1 text-sm">
                      <span className="font-medium text-txt-primary">Долгота</span>
                      <input value={editingLocation!.draft.longitude} inputMode="decimal" placeholder="71.3667" onChange={(event) => setEditingLocation((current) => current ? { ...current, draft: { ...current.draft, longitude: event.target.value } } : current)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
                    </label>
                    <label className="space-y-1 text-sm sm:col-span-2">
                      <span className="font-medium text-txt-primary">Контактный телефон точки</span>
                      <input value={editingLocation!.draft.contactPhone} maxLength={32} onChange={(event) => setEditingLocation((current) => current ? { ...current, draft: { ...current.draft, contactPhone: event.target.value } } : current)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
                    </label>
                    <label className="space-y-1 text-sm sm:col-span-2">
                      <span className="font-medium text-txt-primary">Категории услуг через запятую</span>
                      <input value={editingLocation!.draft.serviceCategories} onChange={(event) => setEditingLocation((current) => current ? { ...current, draft: { ...current.draft, serviceCategories: event.target.value } } : current)} className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
                    </label>
                    <label className="space-y-1 text-sm sm:col-span-2">
                      <span className="font-medium text-txt-primary">Города зоны обслуживания</span>
                      <input value={editingLocation!.draft.coverageCities} onChange={(event) => setEditingLocation((current) => current ? { ...current, draft: { ...current.draft, coverageCities: event.target.value } } : current)} placeholder="Тараз, Шу, Мерке" className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary" />
                    </label>
                  </div>
                  <fieldset className="space-y-2 text-sm">
                    <legend className="font-medium text-txt-primary">Способы обслуживания</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {SERVICE_MODES.map((mode) => (
                        <label key={mode.value} className="flex min-h-11 items-center gap-2 rounded-lg border border-bdr-subtle px-3">
                          <input
                            type="checkbox"
                            checked={editingLocation!.draft.serviceModes.includes(mode.value)}
                            onChange={(event) => setEditingLocation((current) => current ? {
                              ...current,
                              draft: {
                                ...current.draft,
                                serviceModes: event.target.checked
                                  ? [...current.draft.serviceModes, mode.value]
                                  : current.draft.serviceModes.filter((item) => item !== mode.value),
                              },
                            } : current)}
                          />
                          <span>{mode.label}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="flex flex-wrap gap-4 text-sm">
                    <label className="flex min-h-11 items-center gap-2">
                      <input type="checkbox" checked={editingLocation!.draft.isAddressPublic} onChange={(event) => setEditingLocation((current) => current ? { ...current, draft: { ...current.draft, isAddressPublic: event.target.checked } } : current)} />
                      Показывать точный адрес в каталоге
                    </label>
                    <label className="flex min-h-11 items-center gap-2">
                      <input type="checkbox" checked={editingLocation!.draft.isContactPublic} onChange={(event) => setEditingLocation((current) => current ? { ...current, draft: { ...current.draft, isContactPublic: event.target.checked } } : current)} />
                      Показывать телефон в каталоге
                    </label>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" disabled={editMutation.isPending} onClick={() => setEditingLocation(null)} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-sm text-txt-primary disabled:opacity-40">
                      <X size={14} />Отмена
                    </button>
                    <button
                      type="button"
                      disabled={editMutation.isPending || !buildPartnerWorkLocationPatch(editingLocation!.draft).ok}
                      onClick={() => editMutation.mutate({ id: location.id, draft: editingLocation!.draft })}
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-dv-gold px-4 text-sm font-semibold text-black disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Save size={14} />{editMutation.isPending ? 'Сохранение…' : 'Сохранить изменения'}
                    </button>
                  </div>
                </div>
              )}
              <LocationServiceEditor locationId={location.id} />
              <div className="mt-3 flex flex-wrap gap-2">
                {location.publicationStatus !== 'VERIFIED' && location.publicationStatus !== 'PENDING_REVIEW' && (
                  <button type="button" disabled={submitMutation.isPending || (location.locationType === 'HOSTED_AT_CLINIC' && location.hostApprovalStatus !== 'APPROVED')} onClick={() => submitMutation.mutate(location.id)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-xs font-medium text-txt-primary disabled:opacity-40">
                    <CheckCircle2 size={14} />Отправить на проверку
                  </button>
                )}
                {location.locationType === 'HOSTED_AT_CLINIC' && location.hostApprovalStatus === 'REJECTED' && (
                  <button type="button" disabled={hostRequestMutation.isPending} onClick={() => hostRequestMutation.mutate(location.id)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-xs font-medium text-txt-primary disabled:opacity-40">
                    <CheckCircle2 size={14} />Запросить согласие повторно
                  </button>
                )}
                {location.publicationStatus === 'PENDING_REVIEW' && <span className="inline-flex items-center gap-1 text-xs text-amber-400"><Clock3 size={14} />Ожидает проверки DentVision</span>}
                <button type="button" disabled={archiveMutation.isPending} onClick={() => setArchiveLocationId(location.id)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-xs text-red-400 disabled:opacity-40">
                  <Archive size={14} />Архивировать
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>
      <ConfirmModal
        open={archiveLocationId !== null}
        title="Архивировать рабочую точку?"
        message="Она перестанет отображаться в каталоге, история заказов сохранится."
        confirmLabel="Архивировать"
        variant="danger"
        onClose={() => setArchiveLocationId(null)}
        onConfirm={() => {
          const locationId = archiveLocationId
          setArchiveLocationId(null)
          if (locationId) archiveMutation.mutate(locationId)
        }}
      />
    </div>
  )
}

export default PartnerLocationsTab
