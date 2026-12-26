import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useOutletContext } from 'react-router-dom'
import { DollarSign, Download, Edit, RotateCcw, Plus, Search, Clock, Percent } from 'lucide-react'
import { useToast } from '@/components/ui/ds/Toast'
import * as api from '@/utils/api'
import { Button } from '../../components/ui/ds/Button'
import { Card } from '../../components/ui/ds/Card'
import { Input, Select } from '../../components/ui/ds/Input'
import { Badge } from '../../components/ui/ds/Badge'
import { Modal } from '../../components/ui/ds/Modal'
import { EmptyState } from '../../components/ui/ds/EmptyState'
import { QueryError } from '../../components/ui/ds/QueryError'
import { Skeleton } from '../../components/ui/ds/Skeleton'
import { StatCard, PageHeader } from '../../components/ui/ds/StatCard'
import { tg, ALL_SERVICES, SERVICE_CATEGORIES } from '../../utils/constants'
import { cn } from '../../lib/utils'
import { downloadCsv } from '../../lib/financePeriod'
import type { Clinic, User, RoleInfo } from '../../types'

type ServiceRow = {
  id: string
  cat: string
  name: string
  price: number
  durationMin?: number
  matCost?: number
  icd?: string[]
  custom?: boolean
}

const CUSTOM_CAT = 'Свои услуги'

function parseCustomName(raw?: string | null): { cat: string; name: string } {
  if (!raw) return { cat: CUSTOM_CAT, name: 'Услуга' }
  const sep = raw.indexOf(' · ')
  if (sep > 0) {
    return { cat: raw.slice(0, sep) || CUSTOM_CAT, name: raw.slice(sep + 3) || raw }
  }
  return { cat: CUSTOM_CAT, name: raw }
}

/** Маржа в процентах от цены. Ниже этого — строка подсвечивается как убыточная. */
const THIN_MARGIN_PCT = 30

export default function PriceList() {
  const { clinic } = useOutletContext<{ clinic: Clinic; user: User; roleInfo: RoleInfo }>()
  const { showToast } = useToast()
  const [clinicPrices, setClinicPrices] = useState<Record<string, number>>({})
  // Себестоимость клиники хранится отдельно от цены: бэкенд принимал matCost
  // с самого начала, но страница его никогда не читала обратно — клиника
  // задавала материалы один раз и больше их не видела.
  const [clinicMatCosts, setClinicMatCosts] = useState<Record<string, number>>({})
  const [customServices, setCustomServices] = useState<ServiceRow[]>([])
  const [modalOpen, setModalOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [editingService, setEditingService] = useState<ServiceRow | null>(null)
  const [editMatCost, setEditMatCost] = useState(0)
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [newService, setNewService] = useState({ name: '', cat: SERVICE_CATEGORIES[0] || CUSTOM_CAT, price: 0, matCost: 0 })
  const [saving, setSaving] = useState(false)
  const [priceListStatus, setPriceListStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [priceListScope, setPriceListScope] = useState<string | null>(null)
  const [priceSaving, setPriceSaving] = useState(false)
  const [resettingServiceId, setResettingServiceId] = useState<string | null>(null)
  const requestGenerationRef = useRef(0)

  // A context switch hides the old clinic's rows immediately, before its effect runs.
  const priceListReady = Boolean(clinic?.id && priceListScope === clinic.id && priceListStatus === 'ready')
  const priceListLoading = Boolean(!clinic?.id || priceListScope !== clinic.id || priceListStatus === 'loading')
  const priceListError = Boolean(clinic?.id && priceListScope === clinic.id && priceListStatus === 'error')

  const reload = useCallback(async (): Promise<boolean> => {
    const clinicIdAtStart = clinic?.id || null
    const requestGeneration = ++requestGenerationRef.current

    setPriceListScope(clinicIdAtStart)
    setPriceListStatus(clinicIdAtStart ? 'loading' : 'error')
    setClinicPrices({})
    setClinicMatCosts({})
    setCustomServices([])

    if (!clinicIdAtStart) return false

    try {
      const rows = await api.getPriceList()
      if (requestGeneration !== requestGenerationRef.current) return false

      const prices: Record<string, number> = {}
      const mats: Record<string, number> = {}
      const customs: ServiceRow[] = []
      for (const r of rows || []) {
        if (!r.serviceCode) continue
        prices[r.serviceCode] = Number(r.price)
        if (r.matCost != null) mats[r.serviceCode] = Number(r.matCost)
        const isBase = ALL_SERVICES.some(s => s.id === r.serviceCode)
        if (!isBase) {
          const parsed = parseCustomName(r.name)
          customs.push({
            id: r.serviceCode,
            cat: parsed.cat,
            name: parsed.name,
            price: Number(r.price),
            matCost: Number(r.matCost || 0),
            custom: true,
          })
        }
      }
      setClinicPrices(prices)
      setClinicMatCosts(mats)
      setCustomServices(customs)
      setPriceListStatus('ready')
      return true
    } catch {
      if (requestGeneration === requestGenerationRef.current) {
        setClinicPrices({})
        setClinicMatCosts({})
        setCustomServices([])
        setPriceListStatus('error')
      }
      return false
    }
  }, [clinic?.id])

  useEffect(() => {
    setModalOpen(false)
    setAddOpen(false)
    setEditingService(null)
    setNewService({ name: '', cat: SERVICE_CATEGORIES[0] || CUSTOM_CAT, price: 0, matCost: 0 })
    setPriceSaving(false)
    setResettingServiceId(null)
    setSelectedCategory('all')
    void reload()
    return () => { requestGenerationRef.current += 1 }
  }, [reload])

  const allServices = useMemo<ServiceRow[]>(() => [
    ...ALL_SERVICES.map(s => ({ ...s, custom: false })),
    ...customServices,
  ], [customServices])

  const categories = useMemo(
    () => [...new Set([...SERVICE_CATEGORIES, ...customServices.map(s => s.cat)])],
    [customServices],
  )

  // useCallback, чтобы средняя маржа ниже могла честно указать их в
  // зависимостях: обе читают состояние прайса, и без стабильной ссылки
  // мемо пришлось бы перечислять это состояние в обход самих функций.
  const getServicePrice = useCallback((serviceId: string, basePrice?: number): number => {
    const custom = clinicPrices[serviceId]
    if (custom !== undefined) return custom
    const base = ALL_SERVICES.find(s => s.id === serviceId)
    return base?.price ?? basePrice ?? 0
  }, [clinicPrices])

  const getMatCost = useCallback((service: ServiceRow): number => {
    const own = clinicMatCosts[service.id]
    if (own !== undefined) return own
    return service.matCost ?? 0
  }, [clinicMatCosts])

  const handleSavePrice = async (
    serviceId: string,
    newPrice: number,
    name?: string,
    matCost?: number,
  ): Promise<boolean> => {
    const clinicIdAtStart = clinic?.id
    const requestGeneration = requestGenerationRef.current
    if (!priceListReady || !clinicIdAtStart) return false

    try {
      await api.upsertPriceListItem({ serviceCode: serviceId, price: Number(newPrice), name, matCost })
      if (requestGeneration !== requestGenerationRef.current || clinic?.id !== clinicIdAtStart) return false
      setClinicPrices(prev => ({ ...prev, [serviceId]: Number(newPrice) }))
      if (matCost !== undefined) {
        setClinicMatCosts(prev => ({ ...prev, [serviceId]: Number(matCost) }))
      }
      return true
    } catch {
      if (requestGeneration !== requestGenerationRef.current || clinic?.id !== clinicIdAtStart) return false
      showToast('Не удалось сохранить на сервер. Изменения не применены.', 'warning')
      return false
    }
  }

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allServices.filter(s => {
      if (selectedCategory !== 'all' && s.cat !== selectedCategory) return false
      if (!q) return true
      return (
        s.name.toLowerCase().includes(q)
        || s.cat.toLowerCase().includes(q)
        || (s.icd || []).some(c => c.toLowerCase().includes(q))
      )
    })
  }, [allServices, selectedCategory, search])

  const handleExport = () => {
    if (!priceListReady) return
    downloadCsv(
      `pricelist-${clinic?.name || 'clinic'}.csv`,
      ['Категория', 'Услуга', 'Цена, ₸', 'Материалы, ₸', 'Маржа, ₸', 'Минут'],
      filteredServices.map(s => {
        const price = getServicePrice(s.id, s.price)
        const mat = getMatCost(s)
        return [s.cat, s.name, price, mat, price - mat, s.durationMin ?? '']
      }),
    )
  }

  const openEdit = (service: ServiceRow) => {
    if (!priceListReady) return
    setEditingService({ ...service, price: getServicePrice(service.id, service.price) })
    setEditMatCost(getMatCost(service))
    setModalOpen(true)
  }

  const handleSave = async () => {
    if (!editingService || editingService.price <= 0 || !priceListReady || priceSaving) {
      if (editingService && !priceListReady) showToast('Дождитесь загрузки прайса этой клиники', 'warning')
      if (editingService && editingService.price <= 0) showToast('Введите корректную цену', 'warning')
      return
    }
    if (editMatCost > editingService.price) {
      showToast('Материалы дороже самой услуги — проверьте цифры', 'warning')
      return
    }
    const storedName = editingService.custom
      ? `${editingService.cat} · ${editingService.name}`
      : editingService.name

    const requestGeneration = requestGenerationRef.current
    setPriceSaving(true)
    try {
      const saved = await handleSavePrice(editingService.id, editingService.price, storedName, editMatCost)
      if (!saved) return
      showToast(`Цена на «${editingService.name}» обновлена`, 'success')
      setModalOpen(false)
      setEditingService(null)
    } finally {
      if (requestGenerationRef.current === requestGeneration) setPriceSaving(false)
    }
  }

  const handleReset = async (serviceId: string) => {
    const base = ALL_SERVICES.find(s => s.id === serviceId)
    const clinicIdAtStart = clinic?.id
    const requestGeneration = requestGenerationRef.current
    if (!base || !priceListReady || !clinicIdAtStart || resettingServiceId) return

    setResettingServiceId(serviceId)
    try {
      await api.upsertPriceListItem({
        serviceCode: serviceId,
        price: base.price,
        name: base.name,
        matCost: base.matCost ?? 0,
      })
      if (requestGeneration !== requestGenerationRef.current || clinic?.id !== clinicIdAtStart) return
      setClinicPrices(prev => { const next = { ...prev }; delete next[serviceId]; return next })
      setClinicMatCosts(prev => { const next = { ...prev }; delete next[serviceId]; return next })
      showToast('Цена сброшена к справочной', 'success')
    } catch {
      if (requestGeneration === requestGenerationRef.current && clinic?.id === clinicIdAtStart) {
        showToast('Не удалось сбросить цену. Текущие значения сохранены.', 'warning')
      }
    } finally {
      if (requestGenerationRef.current === requestGeneration && clinic?.id === clinicIdAtStart) {
        setResettingServiceId(null)
      }
    }
  }

  const handleAddService = async () => {
    if (!newService.name.trim()) {
      showToast('Укажите название услуги', 'warning')
      return
    }
    if (!newService.price || newService.price <= 0) {
      showToast('Укажите цену', 'warning')
      return
    }
    if (!priceListReady) {
      showToast('Сначала загрузите прайс этой клиники', 'warning')
      return
    }

    const clinicIdAtStart = clinic?.id
    const requestGeneration = requestGenerationRef.current
    setSaving(true)
    try {
      const row = await api.addPriceListService({
        name: newService.name.trim(),
        price: Number(newService.price),
        category: newService.cat || CUSTOM_CAT,
        matCost: Number(newService.matCost || 0),
      })
      if (requestGeneration !== requestGenerationRef.current || clinic?.id !== clinicIdAtStart) return

      if (row?.serviceCode) {
        setClinicPrices(prev => ({ ...prev, [row.serviceCode]: Number(row.price) }))
        setClinicMatCosts(prev => ({ ...prev, [row.serviceCode]: Number(row.matCost || 0) }))
        const parsed = parseCustomName(row.name)
        setCustomServices(prev => [
          ...prev,
          {
            id: row.serviceCode,
            cat: parsed.cat,
            name: parsed.name,
            price: Number(row.price),
            matCost: Number(row.matCost || 0),
            custom: true,
          },
        ])
      } else {
        const refreshed = await reload()
        if (!refreshed) {
          showToast('Услуга создана, но список не обновился. Повторите загрузку прайса над таблицей.', 'warning')
          setAddOpen(false)
          return
        }
      }

      showToast(`Услуга «${newService.name.trim()}» добавлена`, 'success')
      setAddOpen(false)
      setNewService({ name: '', cat: SERVICE_CATEGORIES[0] || CUSTOM_CAT, price: 0, matCost: 0 })
    } catch (err: any) {
      if (requestGeneration === requestGenerationRef.current && clinic?.id === clinicIdAtStart) {
        showToast(err?.message || 'Не удалось добавить услугу', 'error')
      }
    } finally {
      setSaving(false)
    }
  }

  const categoryOptions = [
    ...SERVICE_CATEGORIES.map(c => ({ value: c, label: c })),
    { value: CUSTOM_CAT, label: CUSTOM_CAT },
  ]

  const changedCount = useMemo(
    () => ALL_SERVICES.filter(s => {
      const p = clinicPrices[s.id]
      return p !== undefined && p !== s.price
    }).length,
    [clinicPrices],
  )

  /** Средняя маржа по видимому срезу — сразу отвечает «мы вообще зарабатываем?». */
  const avgMarginPct = useMemo(() => {
    const rows = filteredServices
      .map(s => ({ price: getServicePrice(s.id, s.price), mat: getMatCost(s) }))
      .filter(r => r.price > 0)
    if (!rows.length) return 0
    const total = rows.reduce((sum, r) => sum + (r.price - r.mat) / r.price, 0)
    return Math.round((total / rows.length) * 100)
  }, [filteredServices, getServicePrice, getMatCost])

  return (
    <div className="dv-page py-4 md:py-6 max-w-full overflow-x-hidden">
      <PageHeader
        title="Прайс-лист"
        subtitle={`${clinic?.name} · ${allServices.length} услуг в справочнике`}
        icon={<DollarSign size={20} />}
        actions={
          <div className="flex gap-2 flex-wrap">
            <Button icon={<Plus size={16} />} onClick={() => setAddOpen(true)} disabled={!priceListReady || saving} className="min-h-11">
              Добавить услугу
            </Button>
            <Button variant="secondary" icon={<Download size={16} />}
              onClick={handleExport} disabled={!priceListReady} className="min-h-11">
              Экспорт
            </Button>
          </div>
        }
      />

      <div className="mb-4">
        <Input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Поиск по названию, категории или коду МКБ-10"
          icon={<Search size={16} />}
          className="min-h-11"
        />
      </div>

      <div className="flex flex-wrap gap-2 mb-5">
        <Button variant={selectedCategory === 'all' ? 'outline' : 'ghost'} size="sm"
          onClick={() => setSelectedCategory('all')}
          className={cn('min-h-11', selectedCategory === 'all' ? 'border-dv-gold/50 text-dv-gold' : '')}>
          Все услуги
        </Button>
        {categories.map(cat => (
          <Button key={cat} variant={selectedCategory === cat ? 'outline' : 'ghost'} size="sm"
            onClick={() => setSelectedCategory(cat)}
            className={cn('min-h-11', selectedCategory === cat ? 'border-dv-gold/50 text-dv-gold' : '')}>
            {cat}
          </Button>
        ))}
      </div>

      {priceListLoading ? (
        <Card
          role="status"
          aria-label="Загрузка прайса клиники"
          aria-busy="true"
          padding="md"
          className="mb-5 space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-4 rounded-md" />
            ))}
          </div>
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-12 rounded-lg" />
          ))}
        </Card>
      ) : priceListError ? (
        <QueryError
          what="прайс-лист и себестоимость этой клиники"
          onRetry={() => { void reload() }}
          className="mb-5"
        />
      ) : (
        <Card padding="none" className="overflow-hidden mb-5">
          {filteredServices.length === 0 ? (
          <EmptyState
            icon={<Search size={28} />}
            title="Ничего не нашлось"
            description="Попробуйте другой запрос или снимите фильтр по категории."
            action={
              <Button variant="secondary" className="min-h-11"
                onClick={() => { setSearch(''); setSelectedCategory('all') }}>
                Сбросить фильтры
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-bdr-subtle">
                  {['Услуга', 'Категория', 'Справочная', 'Цена клиники', 'Материалы', 'Маржа', ''].map((h, i) => (
                    <th key={h || `col${i}`} className={cn(
                      'py-3 px-4 text-2xs font-bold text-txt-muted uppercase tracking-wider whitespace-nowrap',
                      i >= 2 ? 'text-right' : 'text-left',
                    )}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredServices.map((service, idx) => {
                  const basePrice = service.price
                  const clinicPrice = getServicePrice(service.id, service.price)
                  const matCost = getMatCost(service)
                  const isCustomPrice = !service.custom && clinicPrice !== basePrice
                  const margin = clinicPrice - matCost
                  const marginPct = clinicPrice > 0 ? Math.round((margin / clinicPrice) * 100) : 0
                  const thin = clinicPrice > 0 && marginPct < THIN_MARGIN_PCT
                  return (
                    <tr key={service.id} className={cn('border-b border-bdr-subtle last:border-b-0', idx % 2 !== 0 && 'bg-white/[0.01]')}>
                      <td className="py-3 px-4">
                        <div className="text-sm font-semibold text-txt-primary">
                          {service.name}
                          {service.custom && <Badge variant="gold" size="sm" className="ml-2">своя</Badge>}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          {service.durationMin ? (
                            <span className="inline-flex items-center gap-1 text-2xs text-txt-muted">
                              <Clock size={11} />{service.durationMin} мин
                            </span>
                          ) : null}
                          {(service.icd || []).map(code => (
                            <span key={code} className="text-2xs text-txt-muted font-mono">{code}</span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-4"><Badge variant="info" size="sm">{service.cat}</Badge></td>
                      <td className="py-3 px-4 text-right text-sm text-txt-secondary whitespace-nowrap">
                        {service.custom ? '—' : tg(basePrice)}
                      </td>
                      <td className={cn('py-3 px-4 text-right text-sm font-bold whitespace-nowrap', isCustomPrice || service.custom ? 'text-dv-gold' : 'text-success')}>
                        {tg(clinicPrice)}
                      </td>
                      <td className="py-3 px-4 text-right text-sm text-txt-secondary whitespace-nowrap">
                        {matCost > 0 ? tg(matCost) : '—'}
                      </td>
                      <td className={cn('py-3 px-4 text-right text-sm whitespace-nowrap', thin ? 'text-warning' : 'text-txt-secondary')}>
                        {clinicPrice > 0 ? `${tg(margin)} · ${marginPct}%` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex gap-1 justify-end">
                          <Button variant="ghost" size="icon-sm" icon={<Edit size={14} />} onClick={() => openEdit(service)} aria-label={`Изменить цену: ${service.name}`} className="min-h-11 min-w-11" />
                          {isCustomPrice && (
                            <Button variant="ghost" size="icon-sm" icon={<RotateCcw size={14} />}
                              onClick={() => handleReset(service.id)} loading={resettingServiceId === service.id} disabled={!priceListReady || resettingServiceId !== null || priceSaving || saving} className="text-error/60 hover:text-error min-h-11 min-w-11" aria-label={`Сбросить цену к справочной: ${service.name}`} />
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      )}

      {priceListReady && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Изменённых цен" value={changedCount} icon={<Edit size={18} />} />
        <StatCard label="Своих услуг" value={customServices.length} icon={<Plus size={18} />} />
        <StatCard label="Всего услуг" value={allServices.length} icon={<DollarSign size={18} />} />
        <StatCard label="Средняя маржа" value={`${avgMarginPct}%`} icon={<Percent size={18} />} />
      </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingService ? `Цена: ${editingService.name}` : 'Редактировать цену'}
        size="md"
        className="max-w-full sm:max-w-md"
      >
        {editingService && (
          <div className="space-y-4">
            <Input
              label="Цена для клиники (₸)"
              type="number"
              value={editingService.price}
              disabled={priceSaving}
              onChange={e => setEditingService({ ...editingService, price: Number(e.target.value) })}
              autoFocus
              className="min-h-11"
            />
            <Input
              label="Себестоимость материалов (₸)"
              type="number"
              value={editMatCost || ''}
              disabled={priceSaving}
              onChange={e => setEditMatCost(Number(e.target.value))}
              placeholder="0"
              className="min-h-11"
            />
            <div className="rounded-lg bg-surface-1 border border-bdr-subtle p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-txt-muted">Маржа с услуги</span>
                <span className="font-bold text-txt-primary">
                  {tg(editingService.price - editMatCost)}
                  {editingService.price > 0 && (
                    <span className="text-txt-muted font-normal">
                      {' · '}{Math.round(((editingService.price - editMatCost) / editingService.price) * 100)}%
                    </span>
                  )}
                </span>
              </div>
              <p className="text-2xs text-txt-muted mt-2">
                Из неё считается зарплата врача: (цена − материалы) × процент.
              </p>
            </div>
            {!editingService.custom && (
              <p className="text-2xs text-txt-muted">
                Справочная цена — {tg(ALL_SERVICES.find(s => s.id === editingService.id)?.price ?? 0)}.
                Ваша цена сохраняется только для этой клиники.
              </p>
            )}
            <div className="flex gap-2 pt-2">
              <Button onClick={handleSave} loading={priceSaving} disabled={!priceListReady || priceSaving} className="flex-1 min-h-11">Сохранить</Button>
              <Button variant="ghost" onClick={() => setModalOpen(false)} className="min-h-11">Отмена</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Добавить услугу в прайс"
        size="md"
        className="max-w-full sm:max-w-md"
      >
        <div className="space-y-4">
          <Input
            label="Название *"
            value={newService.name}
            disabled={saving}
            onChange={e => setNewService({ ...newService, name: e.target.value })}
            placeholder="Профгигиена AirFlow"
            autoFocus
            className="min-h-11"
          />
          <Select
            label="Категория"
            value={newService.cat}
            disabled={saving}
            onChange={e => setNewService({ ...newService, cat: e.target.value })}
            options={categoryOptions}
            className="min-h-11"
          />
          <Input
            label="Цена (₸) *"
            type="number"
            value={newService.price || ''}
            disabled={saving}
            onChange={e => setNewService({ ...newService, price: Number(e.target.value) })}
            placeholder="15000"
            className="min-h-11"
          />
          <Input
            label="Себестоимость материалов (₸)"
            type="number"
            value={newService.matCost || ''}
            disabled={saving}
            onChange={e => setNewService({ ...newService, matCost: Number(e.target.value) })}
            placeholder="2000"
            className="min-h-11"
          />
          <p className="text-2xs text-txt-muted -mt-2">Учитывается в зарплате врача: (цена − материалы) × %</p>
          <div className="flex gap-2 pt-2">
            <Button onClick={handleAddService} disabled={!priceListReady || saving} className="flex-1 min-h-11">
              {saving ? 'Сохранение…' : 'Добавить'}
            </Button>
            <Button variant="ghost" onClick={() => setAddOpen(false)} className="min-h-11">Отмена</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
