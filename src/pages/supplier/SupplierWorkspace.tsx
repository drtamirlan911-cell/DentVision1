import React, { useEffect, useState, useCallback, useRef } from 'react'
import { ListSkeleton } from '@/components/ui/ds';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import {
  Store, Package, Wallet, BarChart3, Plus, Trash2, CheckCircle2, Clock,
  ShieldCheck, Building2, Sparkles, TrendingUp, AlertTriangle, RotateCcw, FileText, ExternalLink,
  Megaphone, Tag, Star, Truck, MapPin, ArrowRight, Box, Percent, Camera, ImageIcon, Users,
} from 'lucide-react'
import * as api from '@/utils/api'
import { useAuth, useAuthStore } from '@/store/auth.store'
import { useSearchParams } from 'react-router-dom'
import { beginWorkspaceRequest, isWorkspaceRequestCurrent, selectWorkspaceContext } from '@/lib/workspaceContext'
import { useToast } from '@/components/ui/ds/Toast'
import { Button } from '@/components/ui/ds/Button'
import { Input } from '@/components/ui/ds/Input'
import { Card, CardContent } from '@/components/ui/ds/Card'
import { Badge } from '@/components/ui/ds/Badge'
import { ConfirmModal, Modal } from '@/components/ui/ds/Modal'
import { EmptyState } from '@/components/ui/ds/EmptyState'
import { QueryError } from '@/components/ui/ds/QueryError'
import { PageHeader, StatCard } from '@/components/ui/ds/StatCard'
import { PROFILE_PHOTO_ACCEPT, readImageAsDataUrl } from '@/lib/image-upload'
import { SUPPLIER_BENEFITS, PartnerBenefits } from '@/components/PartnerBenefits';
import SupplierTeamTab from './SupplierTeamTab';
import { WorkspaceRoleStart } from '@/components/workspaces/WorkspaceRoleStart';
import WorkflowCoachCard from '@/components/onboarding/WorkflowCoachCard';
import { buildRoleOnboardingContextIdentity, reportRoleOnboardingTaskVerified } from '@/lib/roleOnboardingVerification';
import { resolveSupplierWorkspaceRoleGuide } from '@/lib/supplierWorkspaceRoleGuide';
import { getSupplierVerificationStatusLabel, isSupplierVerificationApproved } from '@/lib/supplierWorkspacePresentation';
import { canAccessSupplierWorkspaceTab, canManageSupplierCashbackRules, hasSupplierWorkspacePermission, isSupplierWorkspaceScope, resolveSupplierWorkspaceTab, type SupplierWorkspaceTab } from '@/lib/supplierWorkspaceNavigation'
import { safeSupplierDocumentUrl } from '@/lib/supplierDocumentUrl';
import { formatKztMinor, formatKztRounded } from '@/lib/formatters';

type TabId = SupplierWorkspaceTab
type SupplierDisputeResponseType = 'ACKNOWLEDGE_RETURN_REQUEST' | 'CONTEST_RETURN_REQUEST'

interface SupplierCtx {
  scopeId: string
  organizationId?: string
  name?: string
  roleLabel?: string
  role: string
  supplier?: { id: string; name: string; status: string }
}

const ORDER_STATUS: Record<string, string> = {
  pending: 'Новый',
  awaiting_payment: 'Ждёт оплаты',
  placed: 'Оформлен',
  paid: 'Оплачен',
  packing: 'Сборка',
  shipped: 'В пути',
  delivered: 'Доставлен',
  cancelled: 'Отменён',
  refunded: 'Возврат',
}

function fmtMoney(minor: string | number | undefined): string {
  return formatKztMinor(minor)
}

function isPositiveMinor(value: unknown): boolean {
  try { return BigInt(String(value ?? '0')) > 0n } catch { return false }
}

function fmtTenge(value: number): string {
  return formatKztRounded(value)
}

const insightIcon = (type: string) => {
  switch (type) {
    case 'stock': return <AlertTriangle size={16} />
    case 'demand': return <TrendingUp size={16} />
    case 'price': return <Tag size={16} />
    case 'rating': return <Star size={16} />
    case 'return': return <RotateCcw size={16} />
    case 'promo': return <Megaphone size={16} />
    default: return <Sparkles size={16} />
  }
}

const severityClass: Record<string, string> = {
  warning: 'border-warning/30 bg-warning/10 text-warning',
  success: 'border-success/30 bg-success/10 text-success',
  info: 'border-info/30 bg-info/10 text-info',
}

export default function SupplierWorkspace() {
  const prefersReducedMotion = useReducedMotion()
  const toast = useToast()
  const { activeWorkspace, user, effectiveRole, role } = useAuth()
  const onboardingContextIdentity = buildRoleOnboardingContextIdentity({ userId: user?.id, workspace: activeWorkspace, effectiveRole, role: String(role || '') })
  const [loading, setLoading] = useState(true)
  const [contexts, setContexts] = useState<SupplierCtx[]>([])
  const [contextsLoadError, setContextsLoadError] = useState(false)
  const [profileLoadError, setProfileLoadError] = useState(false)
  const [dashboardLoadError, setDashboardLoadError] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [contextSwitching, setContextSwitching] = useState(false)
  const [me, setMe] = useState<any>(null)
  const [dash, setDash] = useState<any>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const tab = resolveSupplierWorkspaceTab(requestedTab, me?.myRole, me?.workspacePermissions)
  useEffect(() => {
    if (loading) return
    const allowedTab = resolveSupplierWorkspaceTab(requestedTab, me?.myRole)
    if (requestedTab && requestedTab !== allowedTab) {
      const next = new URLSearchParams(searchParams)
      next.delete('tab')
      setSearchParams(next, { replace: true })
    }
  }, [requestedTab, loading, me?.myRole, me?.workspacePermissions, searchParams, setSearchParams])
  const openRecommendationStock = useCallback(() => {
    if (!canAccessSupplierWorkspaceTab('stock', me?.myRole, me?.workspacePermissions)) return
    const next = new URLSearchParams(searchParams)
    next.set('tab', 'stock')
    setSearchParams(next, { replace: true })
  }, [me?.myRole, me?.workspacePermissions, searchParams, setSearchParams])
  const [addOpen, setAddOpen] = useState(false)
  const [promoOpen, setPromoOpen] = useState(false)
  const [form, setForm] = useState({ name: '', price: '', stock: '', category: '', description: '', imageUrl: '' })
  const [promoForm, setPromoForm] = useState({ productId: '', title: '', discountPercent: '10', cashbackPercent: '10' })
  const [saving, setSaving] = useState(false)
  const [photoUploading, setPhotoUploading] = useState(false)
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [cashbackRules, setCashbackRules] = useState<any[]>([])
  const [defaultCb, setDefaultCb] = useState('1')
  const [cbSaving, setCbSaving] = useState(false)

  // Product Presets (quick-import)
  const [importOpen, setImportOpen] = useState(false)
  const [presets, setPresets] = useState<any[]>([])
  const [presetsLoading, setPresetsLoading] = useState(false)
  const [presetSearch, setPresetSearch] = useState('')
  const [quickPrice, setQuickPrice] = useState<Record<string, string>>({})
  const [quickStock, setQuickStock] = useState<Record<string, string>>({})
  const [quickAdding, setQuickAdding] = useState<string | null>(null)

  const [regForm, setRegForm] = useState({ name: '', kind: 'SUPPLIER', bin: '', phone: '', email: '', contactPerson: '', legalAddress: '' })
  const [regSaving, setRegSaving] = useState(false)
  const [shipmentOrder, setShipmentOrder] = useState<any>(null)
  const [shipmentForm, setShipmentForm] = useState({ carrier: '', trackingNumber: '', trackingUrl: '' })
  const [shipmentSaving, setShipmentSaving] = useState(false)
  const [deliveryOrder, setDeliveryOrder] = useState<any>(null)
  const [deliveryForm, setDeliveryForm] = useState({ proofUrl: '', recipientName: '', note: '' })
  const [deliverySaving, setDeliverySaving] = useState(false)
  const [deliveryZones, setDeliveryZones] = useState<any[]>([])
  const [deliveryZonesLoading, setDeliveryZonesLoading] = useState(false)
  const [deliveryZonesError, setDeliveryZonesError] = useState(false)
  const [deliveryZoneSaving, setDeliveryZoneSaving] = useState(false)
  const [deliveryZoneEditingId, setDeliveryZoneEditingId] = useState<string | null>(null)
  const [deliveryZoneForm, setDeliveryZoneForm] = useState({ name: '', cities: '', cost: '', freeFrom: '', estimatedDays: '' })
  const [returnResponseDispute, setReturnResponseDispute] = useState<any>(null)
  const [returnResponseNote, setReturnResponseNote] = useState('')
  const [returnResponseSaving, setReturnResponseSaving] = useState(false)

  const requestGenerationRef = useRef(0)
  const payoutIdempotencyKeyRef = useRef<string | null>(null)
  const [payoutSubmitting, setPayoutSubmitting] = useState(false)
  const activeTokenRef = useRef('')
  const loadAllGenerationRef = useRef(0)

  const clearWorkspaceData = useCallback(() => {
    activeTokenRef.current = ''
    loadAllGenerationRef.current += 1
    payoutIdempotencyKeyRef.current = null
    setPayoutSubmitting(false)
    setToken(null)
    setMe(null)
    setDash(null)
    setContextsLoadError(false)
    setProfileLoadError(false)
    setDashboardLoadError(false)
    setCashbackRules([])
    setDefaultCb('1')
    setAddOpen(false)
    setPromoOpen(false)
    setForm({ name: '', price: '', stock: '', category: '', description: '', imageUrl: '' })
    setPromoForm({ productId: '', title: '', discountPercent: '10', cashbackPercent: '10' })
    setShipmentOrder(null)
    setShipmentForm({ carrier: '', trackingNumber: '', trackingUrl: '' })
    setDeliveryOrder(null)
    setDeliveryForm({ proofUrl: '', recipientName: '', note: '' })
    setDeliveryZones([])
    setDeliveryZonesLoading(false)
    setDeliveryZonesError(false)
    setDeliveryZoneSaving(false)
    setDeliveryZoneEditingId(null)
    setDeliveryZoneForm({ name: '', cities: '', cost: '', freeFrom: '', estimatedDays: '' })
    setReturnResponseDispute(null)
    setReturnResponseNote('')
    setQuickPrice({})
    setQuickStock({})
    setQuickAdding(null)
    setSaving(false)
    setPhotoUploading(false)
    setShipmentSaving(false)
    setDeliverySaving(false)
    setReturnResponseSaving(false)
    setCbSaving(false)
    setContextSwitching(false)
  }, [])

  const isSupplierTokenCurrent = useCallback((candidate: string) => (
    candidate.length > 0 && activeTokenRef.current === candidate
  ), [])

  const loadAll = useCallback(async (t: string, generation = requestGenerationRef.current) => {
    const loadGeneration = ++loadAllGenerationRef.current
    const [meResult, dashResult] = await Promise.allSettled([
      api.supplierWs.me(t),
      api.supplierWs.dashboard(t),
    ])
    if (!isWorkspaceRequestCurrent(requestGenerationRef, generation) || !isSupplierTokenCurrent(t) || loadAllGenerationRef.current !== loadGeneration) return

    const meRes = meResult.status === 'fulfilled' ? meResult.value : null
    const dashRes = dashResult.status === 'fulfilled' ? dashResult.value : null
    const profileLoaded = meResult.status === 'fulfilled' && meRes != null
    const dashboardLoaded = dashResult.status === 'fulfilled' && dashRes != null

    setProfileLoadError(!profileLoaded)
    setDashboardLoadError(!dashboardLoaded)
    if (profileLoaded) setMe(meRes)
    if (dashboardLoaded) setDash(dashRes)

    const canLoadCashbackRules = profileLoaded
      && canManageSupplierCashbackRules(meRes?.myRole, meRes?.workspacePermissions)
    const rulesRes = canLoadCashbackRules
      ? await api.supplierWs.cashbackRules(t).catch(() => ({ rules: [] }))
      : { rules: [] }
    if (!isWorkspaceRequestCurrent(requestGenerationRef, generation) || !isSupplierTokenCurrent(t) || loadAllGenerationRef.current !== loadGeneration) return

    const rules = Array.isArray(rulesRes?.rules) ? rulesRes.rules : []
    setCashbackRules(rules)
    const allRule = rules.find((r: any) => r.scope === 'ALL' && r.active)
    if (allRule) setDefaultCb(String((allRule.rateBps / 100).toFixed(1)).replace(/\.0$/, ''))
  }, [isSupplierTokenCurrent])

  const refreshDeliveryZones = useCallback(async (supplierToken: string) => {
    const generation = requestGenerationRef.current
    setDeliveryZonesLoading(true)
    setDeliveryZonesError(false)
    try {
      const rows = await api.supplierWs.deliveryZones(supplierToken)
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation) || !isSupplierTokenCurrent(supplierToken)) return
      setDeliveryZones(Array.isArray(rows) ? rows : [])
    } catch {
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation) || !isSupplierTokenCurrent(supplierToken)) return
      setDeliveryZones([])
      setDeliveryZonesError(true)
    } finally {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation) && isSupplierTokenCurrent(supplierToken)) {
        setDeliveryZonesLoading(false)
      }
    }
  }, [isSupplierTokenCurrent])

  useEffect(() => {
    if (tab !== 'delivery' || !token || !canAccessSupplierWorkspaceTab('delivery', me?.myRole, me?.workspacePermissions)) return
    void refreshDeliveryZones(token)
  }, [tab, token, me?.myRole, me?.workspacePermissions, refreshDeliveryZones])

  const enterSupplier = useCallback(async (scopeId: string) => {
    const generation = beginWorkspaceRequest(requestGenerationRef)
    clearWorkspaceData()
    setLoading(true)
    setContextSwitching(true)
    try {
      let auth = useAuthStore.getState()
      let selectedContext = auth.workspaceContexts.find(
        (workspace) => isSupplierWorkspaceScope(workspace.scopeType) && workspace.scopeId === scopeId,
      )

      // Contexts can be created in this page after onboarding, so refresh the
      // membership list before failing. The actual switch always goes through
      // the shared auth store; this page never writes a workspace token itself.
      if (!selectedContext) {
        const response = await api.getMyContexts()
        if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return
        const supplierContexts = (response.contexts || []).filter(
          (workspace: any) => isSupplierWorkspaceScope(workspace.scopeType),
        ) as SupplierCtx[]
        setContexts(supplierContexts)
        selectedContext = supplierContexts.find((workspace) => workspace.scopeId === scopeId) as any
      }

      let accessToken = isSupplierWorkspaceScope(auth.activeWorkspace?.scopeType)
        && auth.activeWorkspace?.scopeId === scopeId
        ? auth.token
        : null

      if (!accessToken) {
        if (!selectedContext) {
          throw new Error('Рабочее пространство поставщика не найдено. Обновите список доступных кабинетов.')
        }
        const switched = await auth.switchWorkspace(selectedContext as any)
        if (!switched) return
        if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return
        auth = useAuthStore.getState()
        accessToken = auth.token
      }

      if (!accessToken) throw new Error('Не удалось определить активную сессию поставщика')
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return
      activeTokenRef.current = accessToken
      setToken(accessToken)
      await loadAll(accessToken, generation)
    } catch (error) {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        clearWorkspaceData()
        toast.error(error instanceof Error ? error.message : 'Не удалось открыть кабинет поставщика')
      }
    } finally {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        setContextSwitching(false)
        setLoading(false)
      }
    }
  }, [clearWorkspaceData, loadAll, toast])

  useEffect(() => {
    const generation = beginWorkspaceRequest(requestGenerationRef)
    ;(async () => {
      setContextsLoadError(false)
      try {
        const res = await api.getMyContexts()
        if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return
        const sup = (res.contexts || []).filter((c: any) => isSupplierWorkspaceScope(c.scopeType)) as SupplierCtx[]
        setContexts(sup)
        const preferred = selectWorkspaceContext(sup, {
          scopeId: isSupplierWorkspaceScope(activeWorkspace?.scopeType) ? (activeWorkspace?.scopeId ?? null) : null,
          organizationId: isSupplierWorkspaceScope(activeWorkspace?.scopeType) ? (activeWorkspace?.organizationId ?? null) : null,
        })
        if (preferred) {
          void enterSupplier(preferred.scopeId)
          return
        }
      } catch {
        if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
          setContexts([])
          setContextsLoadError(true)
        }
      } finally {
        if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) setLoading(false)
      }
    })()
    return () => {
      beginWorkspaceRequest(requestGenerationRef)
      activeTokenRef.current = ''
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const handleWorkspaceSwitch = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; scopeId?: string; scopeType?: string }>).detail
      if (!isSupplierWorkspaceScope(detail?.scopeType)) {
        beginWorkspaceRequest(requestGenerationRef)
        clearWorkspaceData()
        setLoading(false)
        return
      }
      const eventId = String(detail.id || '')
      const idMatch = /^(?:SUPPLIER|SUPPLIER_COMPANY):(.*)$/.exec(eventId)
      const scopeId = detail.scopeId || idMatch?.[1] || ''
      if (scopeId) void enterSupplier(scopeId)
    }
    window.addEventListener('dentvision:workspace-switched', handleWorkspaceSwitch)
    return () => window.removeEventListener('dentvision:workspace-switched', handleWorkspaceSwitch)
  }, [clearWorkspaceData, enterSupplier])

  const reloadContexts = async (): Promise<boolean> => {
    const generation = beginWorkspaceRequest(requestGenerationRef)
    setContextsLoadError(false)
    setLoading(true)
    try {
      const res = await api.getMyContexts()
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation)) return false
      const sup = (res.contexts || []).filter((c: any) => isSupplierWorkspaceScope(c.scopeType)) as SupplierCtx[]
      setContexts(sup)
      const preferred = selectWorkspaceContext(sup, {
        scopeId: isSupplierWorkspaceScope(activeWorkspace?.scopeType) ? (activeWorkspace?.scopeId ?? null) : null,
        organizationId: isSupplierWorkspaceScope(activeWorkspace?.scopeType) ? (activeWorkspace?.organizationId ?? null) : null,
      })
      if (preferred && isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        await enterSupplier(preferred.scopeId)
      }
      return true
    } catch {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) {
        setContexts([])
        setContextsLoadError(true)
      }
      return false
    } finally {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation)) setLoading(false)
    }
  }

  const handleRegister = async () => {
    if (!regForm.name.trim()) { toast.error('Укажите название компании'); return }
    setRegSaving(true)
    try {
      const supplier = await api.registerAsSupplier({
        name: regForm.name.trim(),
        kind: regForm.kind,
        bin: regForm.bin || undefined,
        phone: regForm.phone || undefined,
        email: regForm.email || undefined,
        contactPerson: regForm.contactPerson || undefined,
        legalAddress: regForm.legalAddress || undefined,
      })
      toast.success(supplier?.alreadyExists
        ? 'Существующий кабинет восстановлен'
        : 'Кабинет создан. Статус: на проверке')
      const contextsReloaded = await reloadContexts()
      if (supplier?.id && contextsReloaded) await enterSupplier(supplier.id)
      else if (!contextsReloaded) toast.error('Кабинет создан, но список доступных кабинетов не обновился. Повторите загрузку.')
    } catch (e: any) {
      toast.error(e?.message || 'Не удалось зарегистрировать компанию')
    } finally {
      setRegSaving(false)
    }
  }

  const canWrite = hasSupplierWorkspacePermission('shop.write', me?.myRole, me?.workspacePermissions)
  const canManageOrders = hasSupplierWorkspacePermission('orders.manage', me?.myRole, me?.workspacePermissions)
  const canManageDelivery = canAccessSupplierWorkspaceTab('delivery', me?.myRole, me?.workspacePermissions)
  const canViewFinance = canAccessSupplierWorkspaceTab('finance', me?.myRole, me?.workspacePermissions)
  const canRequestPayout = hasSupplierWorkspacePermission('billing.manage', me?.myRole, me?.workspacePermissions)
  const activeSupplierContext = contexts.find((context) => context.scopeId === String(me?.id || ''))
  const supplierOrganizationId = activeSupplierContext?.organizationId
    || (isSupplierWorkspaceScope(activeWorkspace?.scopeType) ? (activeWorkspace?.organizationId ?? '') : '')
    || ''
  const products = dash?.products || []
  const kpis = dash?.kpis || {}
  const insights = dash?.insights || []

  const resetDeliveryZoneForm = () => {
    setDeliveryZoneEditingId(null)
    setDeliveryZoneForm({ name: '', cities: '', cost: '', freeFrom: '', estimatedDays: '' })
  }

  const handleEditDeliveryZone = (zone: any) => {
    if (!canManageDelivery) return
    setDeliveryZoneEditingId(String(zone.id))
    setDeliveryZoneForm({
      name: String(zone.name || ''),
      cities: Array.isArray(zone.cities) ? zone.cities.join(', ') : '',
      cost: String(zone.cost ?? 0),
      freeFrom: zone.freeFrom == null ? '' : String(zone.freeFrom),
      estimatedDays: zone.estimatedDays == null ? '' : String(zone.estimatedDays),
    })
  }

  const handleSaveDeliveryZone = async () => {
    const supplierToken = token
    if (!supplierToken || !canManageDelivery) return
    const name = deliveryZoneForm.name.trim()
    const cities = [...new Set(deliveryZoneForm.cities.split(/[;,\n]/).map((city) => city.trim()).filter(Boolean))]
    const cost = Number(deliveryZoneForm.cost)
    const freeFrom = deliveryZoneForm.freeFrom.trim() ? Number(deliveryZoneForm.freeFrom) : null
    const estimatedDays = deliveryZoneForm.estimatedDays.trim() ? Number(deliveryZoneForm.estimatedDays) : null

    if (name.length < 2 || name.length > 100) { toast.error('Название зоны: от 2 до 100 символов'); return }
    if (!cities.length || cities.length > 30) { toast.error('Укажите от 1 до 30 городов или регионов'); return }
    if (!deliveryZoneForm.cost.trim() || !Number.isSafeInteger(cost) || cost < 0 || cost > 10_000_000) { toast.error('Стоимость должна быть целым числом от 0 до 10 000 000 ₸'); return }
    if (freeFrom !== null && (!Number.isSafeInteger(freeFrom) || freeFrom < 1 || freeFrom > 1_000_000_000)) { toast.error('Порог бесплатной доставки должен быть положительным целым числом'); return }
    if (estimatedDays !== null && (!Number.isSafeInteger(estimatedDays) || estimatedDays < 1 || estimatedDays > 365)) { toast.error('Срок доставки должен быть от 1 до 365 дней'); return }

    const payload = { name, cities, cost, freeFrom, estimatedDays }
    setDeliveryZoneSaving(true)
    try {
      if (deliveryZoneEditingId) {
        await api.supplierWs.updateDeliveryZone(supplierToken, deliveryZoneEditingId, payload)
        toast.success('Зона доставки обновлена')
      } else {
        await api.supplierWs.createDeliveryZone(supplierToken, payload)
        toast.success('Зона доставки создана')
      }
      resetDeliveryZoneForm()
      await refreshDeliveryZones(supplierToken)
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось сохранить зону доставки')
    } finally {
      if (isSupplierTokenCurrent(supplierToken)) setDeliveryZoneSaving(false)
    }
  }

  const handleToggleDeliveryZone = async (zone: any) => {
    const supplierToken = token
    if (!supplierToken || !canManageDelivery) return
    try {
      if (zone.isActive) {
        await api.supplierWs.deactivateDeliveryZone(supplierToken, String(zone.id))
        toast.success('Зона доставки отключена')
      } else {
        await api.supplierWs.updateDeliveryZone(supplierToken, String(zone.id), { isActive: true })
        toast.success('Зона доставки включена')
      }
      await refreshDeliveryZones(supplierToken)
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось изменить статус зоны доставки')
    }
  }

  const handlePhotoFile = async (file: File | null) => {
    const supplierToken = token
    if (!supplierToken) return
    const generation = requestGenerationRef.current
    try {
      setPhotoUploading(true)
      const dataUrl = await readImageAsDataUrl(file)
      if (!isWorkspaceRequestCurrent(requestGenerationRef, generation) || !isSupplierTokenCurrent(supplierToken)) return
      setForm((f) => ({ ...f, imageUrl: dataUrl }))
      toast.success('Фото загружено')
    } catch (e: any) {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation) && isSupplierTokenCurrent(supplierToken)) {
        toast.error(e?.message || 'Не удалось загрузить фото')
      }
    } finally {
      if (isWorkspaceRequestCurrent(requestGenerationRef, generation) && isSupplierTokenCurrent(supplierToken)) {
        setPhotoUploading(false)
      }
    }
  }

  const handleAdd = async () => {
    if (!token) return
    if (!form.name.trim() || !form.price) { toast.error('Введите название и цену'); return }
    setSaving(true)
    try {
      await api.supplierWs.createProduct(token, {
        name: form.name.trim(),
        price: Number(form.price),
        stock: Number(form.stock) || 0,
        category: form.category || undefined,
        description: form.description || undefined,
        imageUrl: form.imageUrl || undefined,
      })
      if (!isSupplierTokenCurrent(token)) return
      reportRoleOnboardingTaskVerified('supplier.catalog', onboardingContextIdentity)
      toast.success('Товар добавлен')
      setAddOpen(false)
      setForm({ name: '', price: '', stock: '', category: '', description: '', imageUrl: '' })
      await loadAll(token)
    } catch (e: any) {
      toast.error(e?.message || 'Ошибка при добавлении')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!token) return
    try {
      await api.supplierWs.deleteProduct(token, id)
      if (!isSupplierTokenCurrent(token)) return
      toast.success('Товар удалён')
      await loadAll(token)
    } catch (e: any) {
      toast.error(e?.message || 'Ошибка при удалении')
    }
  }

  const loadPresets = useCallback(async (search?: string) => {
    setPresetsLoading(true)
    try {
      const res = await api.getProductPresets({ search })
      setPresets(Array.isArray(res.data) ? res.data : [])
    } catch { /* ignore */ } finally {
      setPresetsLoading(false)
    }
  }, [])

  const handleQuickAdd = async (preset: any) => {
    if (!token) return
    const price = quickPrice[preset.id]
    if (!price) { toast.error('Укажите цену'); return }
    setQuickAdding(preset.id)
    try {
      await api.quickAddPreset(preset.id, Number(price), Number(quickStock[preset.id]) || 10)
      if (!isSupplierTokenCurrent(token)) return
      reportRoleOnboardingTaskVerified('supplier.catalog', onboardingContextIdentity)
      toast.success(`${preset.name} — добавлен в каталог`)
      setQuickPrice((p) => { const n = { ...p }; delete n[preset.id]; return n })
      setQuickStock((s) => { const n = { ...s }; delete n[preset.id]; return n })
      await loadAll(token)
    } catch (e: any) {
      toast.error(e?.message || 'Ошибка при добавлении')
    } finally {
      setQuickAdding(null)
    }
  }

  const handleStock = async (id: string, stock: number) => {
    if (!token) return
    try {
      await api.supplierWs.updateProduct(token, id, { stock })
      if (!isSupplierTokenCurrent(token)) return
      await loadAll(token)
      toast.success('Остаток обновлён')
    } catch (e: any) {
      toast.error(e?.message || 'Не удалось обновить остаток')
    }
  }

  const handleOrderStatus = async (id: string, status: string) => {
    if (!token) return
    try {
      const result = await api.supplierWs.updateOrderStatus(token, id, status)
      if (!isSupplierTokenCurrent(token)) return
      if (status === 'cancelled' && result?.refundPending) {
        toast.error('Заказ отменён, но возврат DentCash ожидает повторной обработки')
      } else if (status === 'cancelled') {
        toast.success('Заказ отменён, возврат DentCash завершён')
      } else {
        toast.success('Статус заказа обновлён')
      }
      await loadAll(token)
    } catch (e: any) {
      toast.error(e?.message || 'Не удалось обновить заказ')
    }
  }


  const handleCreateShipment = async () => {
    if (!token || !shipmentOrder) return
    if (!shipmentForm.carrier.trim() || !shipmentForm.trackingNumber.trim()) {
      toast.error('Укажите перевозчика и трек-номер')
      return
    }
    setShipmentSaving(true)
    try {
      await api.supplierWs.createShipment(token, shipmentOrder.id, shipmentForm)
      if (!isSupplierTokenCurrent(token)) return
      toast.success('Отгрузка зарегистрирована')
      setShipmentOrder(null)
      setShipmentForm({ carrier: '', trackingNumber: '', trackingUrl: '' })
      await loadAll(token)
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось зарегистрировать отгрузку')
    } finally {
      setShipmentSaving(false)
    }
  }

  const handleConfirmDelivery = async () => {
    if (!token || !deliveryOrder) return
    if (!deliveryForm.proofUrl.trim() || !deliveryForm.recipientName.trim()) {
      toast.error('Нужны HTTPS-ссылка на подтверждение вручения и имя получателя')
      return
    }
    setDeliverySaving(true)
    try {
      await api.supplierWs.confirmDelivery(token, deliveryOrder.id, deliveryForm)
      if (!isSupplierTokenCurrent(token)) return
      reportRoleOnboardingTaskVerified('supplier.orders', onboardingContextIdentity)
      toast.success('Вручение подтверждено')
      setDeliveryOrder(null)
      setDeliveryForm({ proofUrl: '', recipientName: '', note: '' })
      await loadAll(token)
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось подтвердить доставку')
    } finally {
      setDeliverySaving(false)
    }
  }

  const handleSupplierDisputeResponse = async (responseType: SupplierDisputeResponseType) => {
    if (!token || !returnResponseDispute) return
    const note = returnResponseNote.trim()
    if (note.length < 10 || note.length > 2000) { toast.error('Комментарий должен содержать от 10 до 2000 символов'); return }
    setReturnResponseSaving(true)
    try {
      await api.supplierWs.respondToReturn(token, returnResponseDispute.id, { responseType, note })
      if (!isSupplierTokenCurrent(token)) return
      toast.success('Позиция поставщика зарегистрирована')
      setReturnResponseDispute(null)
      setReturnResponseNote('')
      await loadAll(token)
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось отправить ответ')
    } finally {
      setReturnResponseSaving(false)
    }
  }

  const handlePromo = async () => {
    if (!token || !promoForm.productId) { toast.error('Выберите товар'); return }
    setSaving(true)
    try {
      const discountPercent = promoForm.discountPercent.trim() === '' ? 10 : Number(promoForm.discountPercent)
      const cashbackPercent = promoForm.cashbackPercent.trim() === '' ? 10 : Number(promoForm.cashbackPercent)
      const result = await api.supplierWs.createPromotion(token, {
        productId: promoForm.productId,
        title: promoForm.title || undefined,
        discountPercent,
        cashbackPercent,
      })
      if (!isSupplierTokenCurrent(token)) return
      toast.success(result?.cashbackRule
        ? 'Скидка и правило кэшбэка созданы'
        : 'Скидочная акция создана без дополнительного кэшбэка')
      setPromoOpen(false)
      setPromoForm({ productId: '', title: '', discountPercent: '10', cashbackPercent: '10' })
      await loadAll(token)
    } catch (e: any) {
      toast.error(e?.message || 'Не удалось создать акцию')
    } finally {
      setSaving(false)
    }
  }

  const saveDefaultCashback = async () => {
    if (!token) return
    setCbSaving(true)
    try {
      const pct = Math.min(15, Math.max(0, Number(defaultCb) || 0))
      await api.supplierWs.upsertCashbackRule(token, {
        scope: 'ALL',
        rateBps: Math.round(pct * 100),
        active: true,
      })
      if (!isSupplierTokenCurrent(token)) return
      toast.success('Базовый кэшбэк сохранён')
      await loadAll(token)
    } catch (e: any) {
      toast.error(e?.message || 'Ошибка')
    } finally {
      setCbSaving(false)
    }
  }

  const toggleOwnBrand = async (productId: string, ownBrand: boolean) => {
    if (!token) return
    try {
      await api.supplierWs.updateProduct(token, productId, { ownBrand })
      if (!isSupplierTokenCurrent(token)) return
      toast.success(ownBrand ? 'Свой бренд' : 'Обычный товар')
      await loadAll(token)
    } catch (e: any) {
      toast.error(e?.message || 'Ошибка')
    }
  }

  const setProductCashback = async (productId: string, percentStr: string) => {
    if (!token) return
    const pct = Math.min(15, Math.max(0, Number(percentStr) || 0))
    try {
      await api.supplierWs.upsertCashbackRule(token, {
        scope: 'PRODUCT',
        scopeKey: productId,
        rateBps: Math.round(pct * 100),
        active: pct > 0,
      })
      if (!isSupplierTokenCurrent(token)) return
      toast.success('Кэшбэк товара обновлён')
      await loadAll(token)
    } catch (e: any) {
      toast.error(e?.message || 'Ошибка')
    }
  }

  const handlePayout = async () => {
    if (!token || payoutSubmitting) return
    const balanceMinor = String(kpis.balanceMinor ?? '0')
    if (!isPositiveMinor(balanceMinor)) { toast.error('Нет доступных средств для вывода'); return }
    try {
      setPayoutSubmitting(true)
      const idempotencyKey = payoutIdempotencyKeyRef.current ?? (payoutIdempotencyKeyRef.current = crypto.randomUUID())
      await api.supplierWs.requestPayout(token, { amountMinor: balanceMinor }, idempotencyKey)
      if (!isSupplierTokenCurrent(token)) return
      payoutIdempotencyKeyRef.current = null
      toast.success('Заявка на выплату создана')
      await loadAll(token)
    } catch (e: any) {
      if (isSupplierTokenCurrent(token)) toast.error(e?.message || 'Ошибка при запросе выплаты')
    } finally {
      if (isSupplierTokenCurrent(token)) setPayoutSubmitting(false)
    }
  }

  if (loading) {
    return (
      <ListSkeleton count={6} />
    )
  }

  if (contextsLoadError) {
    return (
      <div className="mx-auto max-w-[900px] space-y-4 overflow-x-hidden p-4 sm:p-6">
        <PageHeader
          title="Не удалось загрузить кабинеты поставщика"
          subtitle="Сбой получения доступных рабочих пространств не означает, что у вас нет кабинета."
          icon={<Store size={22} />}
        />
        <QueryError
          what="список доступных кабинетов поставщика"
          onRetry={() => { void reloadContexts() }}
        />
      </div>
    )
  }

  if (contexts.length > 0 && !token) {
    const selectedSupplier = isSupplierWorkspaceScope(activeWorkspace?.scopeType)
    return (
      <div className="mx-auto max-w-[900px] space-y-4 overflow-x-hidden p-4 sm:p-6">
        <PageHeader
          title={selectedSupplier ? 'Не удалось открыть кабинет поставщика' : 'Выберите рабочее пространство'}
          subtitle={selectedSupplier
            ? 'Рабочий контекст выбран, но данные кабинета не загрузились. Повторите загрузку или проверьте доступ.'
            : 'Переключайте организации в общей панели DentVision. Здесь отображается только выбранный кабинет.'}
          icon={<Store size={22} />}
        />
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm text-txt-muted">
              {selectedSupplier ? activeWorkspace?.name || 'Активный поставщик' : 'Организации поставщиков доступны в списке рабочих пространств.'}
            </p>
            {selectedSupplier && activeWorkspace?.scopeId && (
              <Button className="min-h-11" disabled={contextSwitching} onClick={() => void enterSupplier(activeWorkspace.scopeId)}>
                {contextSwitching ? 'Открываем…' : 'Повторить загрузку'}
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }

  if (profileLoadError || dashboardLoadError) {
    return (
      <div className="mx-auto max-w-[900px] space-y-4 overflow-x-hidden p-4 sm:p-6">
        <PageHeader
          title={profileLoadError ? 'Не удалось проверить профиль поставщика' : 'Не удалось загрузить данные кабинета'}
          subtitle="Данные не считаются пустыми. Рабочее пространство и его права доступа не изменялись."
          icon={<Store size={22} />}
        />
        <QueryError
          what={profileLoadError ? 'профиль и права поставщика' : 'операционные данные кабинета поставщика'}
          onRetry={() => { if (token) void loadAll(token) }}
        />
      </div>
    )
  }

  if (contexts.length === 0) {
    return (
      <div className="p-6 max-w-full md:max-w-[900px] overflow-x-hidden mx-auto space-y-4">
        <PageHeader
          title="Кабинет поставщика"
          subtitle="Заказы клиник, каталог товаров, остатки, возвраты и отгрузки"
          icon={<Store size={22} />}
        />
        <EmptyState
          icon={<Store size={36} />}
          title="Откройте кабинет поставщика"
          description="Зарегистрируйте компанию и продавайте клиникам расходники, оборудование и материалы на маркетплейсе DentVision."
        />
        <Card>
          <CardContent className="p-5 space-y-3">
            <p className="text-sm font-medium text-txt-primary">Регистрация компании</p>
            <Input label="Название компании *" value={regForm.name} onChange={(e) => setRegForm({ ...regForm, name: e.target.value })} placeholder="ТОО DentSupply" />
            <label className="block text-xs text-txt-secondary">
              Тип компании
              <select
                value={regForm.kind}
                onChange={(event) => setRegForm({ ...regForm, kind: event.target.value })}
                className="mt-1.5 min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary"
              >
                <option value="SUPPLIER">Поставщик</option>
                <option value="MANUFACTURER">Производитель</option>
                <option value="DISTRIBUTOR">Дистрибьютор</option>
                <option value="BRAND_REPRESENTATIVE">Представитель бренда</option>
              </select>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="БИН" value={regForm.bin} onChange={(e) => setRegForm({ ...regForm, bin: e.target.value })} />
              <Input label="Телефон" value={regForm.phone} onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })} />
              <Input label="Email" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} />
              <Input label="Контактное лицо" value={regForm.contactPerson} onChange={(e) => setRegForm({ ...regForm, contactPerson: e.target.value })} />
            </div>
            <Input label="Юр. адрес" value={regForm.legalAddress} onChange={(e) => setRegForm({ ...regForm, legalAddress: e.target.value })} />
            <div className="flex flex-wrap justify-end pt-1">
              <Button className="min-h-11" onClick={handleRegister} disabled={regSaving}>{regSaving ? 'Создание…' : 'Создать кабинет'}</Button>
            </div>
          </CardContent>
        </Card>
        <PartnerBenefits benefits={SUPPLIER_BENEFITS} />
      </div>
    )
  }

  const supplierRoleGuide = resolveSupplierWorkspaceRoleGuide(me?.myRole);

  return (
    <div data-onboarding="supplier-workspace" className="dv-page mx-auto w-full max-w-[1440px] min-w-0 space-y-5 overflow-x-hidden p-3 sm:p-5 xl:p-6">
      <PageHeader
        eyebrow="ПАРТНЁРЫ · ПОСТАВЩИК"
        title="Кабинет поставщика"
        subtitle={`${me?.name || 'Поставщик'} · заказы клиник, каталог, остатки и отгрузки`}
        icon={<Store size={22} />}
        actions={me && (
          <Badge variant={isSupplierVerificationApproved(me.status) ? 'success' : 'gold'}>
            {isSupplierVerificationApproved(me.status)
              ? <ShieldCheck size={12} className="inline mr-1" />
              : <Clock size={12} className="inline mr-1" />}
            {getSupplierVerificationStatusLabel(me.status)}
          </Badge>
        )}
      />

      {me && !isSupplierVerificationApproved(me.status) && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="flex items-start gap-3 p-4">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-500" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-txt-primary">Каталог пока не опубликован</p>
              <p className="mt-1 text-sm text-txt-secondary">
                Компания проходит проверку. Вы можете подготовить товары и остатки, но покупатели не увидят предложения и не смогут оформить заказ до подтверждения поставщика платформой.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'overview' && (
        <WorkspaceRoleStart
          compact
          roleLabel={supplierRoleGuide.roleLabel}
          heading={supplierRoleGuide.heading}
          description={supplierRoleGuide.description}
          steps={supplierRoleGuide.steps}
        />
      )}

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-6">
        {canViewFinance && <StatCell icon={<Wallet size={16} />} label="К выплате" value={fmtMoney(kpis.balanceMinor)} />}
        {canViewFinance && <StatCell icon={<TrendingUp size={16} />} label="Выручка 30 дн" value={fmtTenge(kpis.revenue30 || 0)} />}
        <StatCell icon={<CheckCircle2 size={16} />} label="Заказов" value={String(kpis.orders30 || 0)} />
        <StatCell icon={<Star size={16} />} label="Рейтинг" value={kpis.avgRating != null ? String(kpis.avgRating) : '—'} />
        <StatCell icon={<AlertTriangle size={16} />} label="Низкий остаток" value={String(kpis.lowStockCount || 0)} />
        <StatCell icon={<RotateCcw size={16} />} label="Возвраты" value={String(kpis.openReturns || 0)} />
      </div>
      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2 }}
        >
          {tab === 'overview' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-txt-primary flex items-center gap-2">
                  <Sparkles size={16} className="text-dv-gold" /> AI-рекомендации
                </h3>
                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setPromoOpen(true)} icon={<Tag size={14} />}>Акция</Button>
                    <Button size="sm" className="min-h-11" onClick={() => setAddOpen(true)} icon={<Plus size={14} />}>Товар</Button>
                  </div>
                )}
              </div>

              {insights.length === 0 ? (
                <EmptyState
                  icon={<Sparkles size={28} />}
                  title="Пока нет сигналов"
                  description="Добавьте товары и получите первые заказы — AI подскажет по остаткам и спросу."
                />
              ) : (
                <div className="space-y-2">
                  {insights.map((ins: any) => (
                    <div key={ins.id} className={`rounded-xl border p-4 ${severityClass[ins.severity] || severityClass.info}`}>
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 opacity-90">{insightIcon(ins.type)}</div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold">{ins.title}</p>
                          <p className="text-sm opacity-90 mt-1">{ins.message}</p>
                          {ins.productName && (
                            <button
                              className="text-xs mt-2 underline underline-offset-2 opacity-80 hover:opacity-100"
                              onClick={openRecommendationStock}
                            >
                              Открыть «{ins.productName}» <ArrowRight size={10} className="inline" />
                            </button>
                          )}
                        </div>
                        {ins.metric != null && (
                          <Badge size="xs" variant="gold">{ins.metric}{ins.type === 'demand' ? '%' : ''}</Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Card>
                  <CardContent className="p-4 space-y-2">
                    <p className="text-xs text-txt-muted uppercase tracking-wide">Последние продажи</p>
                    {(dash?.orders || []).slice(0, 4).map((o: any) => (
                      <div key={o.id} className="flex justify-between text-sm gap-2">
                        <span className="text-txt-primary truncate">{o.clinicName}</span>
                        <span className="text-dv-gold shrink-0">{fmtTenge(o.subtotal)}</span>
                      </div>
                    ))}
                    {(dash?.orders || []).length === 0 && <p className="text-sm text-txt-muted">Заказов пока нет</p>}
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-4 space-y-2">
                    <p className="text-xs text-txt-muted uppercase tracking-wide">Критичные остатки</p>
                    {(dash?.stock?.low || []).slice(0, 4).map((p: any) => (
                      <div key={p.id} className="flex justify-between text-sm gap-2">
                        <span className="text-txt-primary truncate">{p.name}</span>
                        <span className="text-amber-300 shrink-0">{p.stock} шт</span>
                      </div>
                    ))}
                    {(dash?.stock?.low || []).length === 0 && <p className="text-sm text-txt-muted">Все остатки в норме</p>}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}

          {tab === 'sales' && (
            <div data-onboarding="supplier-sales" className="space-y-3">
              <WorkflowCoachCard
                topic="supplierSale"
                title="Продажа поставщика: оплата, сборка, отправка и вручение"
                summary="Заказ клиники становится исполненным только после проверки наличия, корректного платёжного статуса и подтверждённого результата доставки."
                steps={[
                  { title: "Проверьте SKU и остаток", detail: "Сверьте позиции и количество с физическим складом. Если товара не хватает, не заменяйте его молча — согласуйте изменение с покупателем." },
                  { title: "Проверьте статус заказа и оплаты", detail: "Заказ, ожидающий оплату, не равен оплаченному. Перед сборкой убедитесь, что финансовое условие выполнено или явно разрешена другая схема." },
                  { title: "Соберите и зарегистрируйте отправку", detail: "Проверьте комплектность, упаковку и количество. Укажите перевозчика и трек-номер, когда заказ фактически передан в доставку." },
                  { title: "Подтвердите вручение и сверку", detail: "После получения укажите имя получателя и доказательство вручения. Затем отдельно сверьте возвраты, удержания и доступную к выплате сумму." },
                ]}
                warning="Трек-номер доказывает отправку, а не вручение. Статус «доставлен» не означает, что выплата уже поступила поставщику."
              />
              <p className="text-sm text-txt-muted">Заказы клиник по вашим товарам</p>
              {(dash?.orders || []).length === 0 ? (
                <EmptyState icon={<Truck size={28} />} title="Продаж пока нет" description="Когда клиника оформит заказ с вашим товаром, он появится здесь." />
              ) : (
                (dash.orders as any[]).map((o) => (
                  <Card key={o.id} className="overflow-hidden rounded-2xl border border-bdr-subtle bg-surface-raised shadow-elev-1 transition-[border-color,box-shadow] hover:border-dv-gold/20">
                    <CardContent className="space-y-4 p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-txt-primary">{o.clinicName}</p>
                          <p className="text-xs text-txt-muted">
                            {o.buyerName} · {new Date(o.createdAt).toLocaleString('ru-RU')}
                          </p>
                        </div>
                        <div className="text-right">
                          <Badge size="xs">{ORDER_STATUS[o.supplierFulfillmentStatus || o.status] || o.supplierFulfillmentStatus || o.status}</Badge>
                          <p className="text-sm font-bold text-dv-gold mt-1">{fmtTenge(o.subtotal)}</p>
                        </div>
                      </div>
                      <div className="space-y-1">
                        {o.items.map((it: any, idx: number) => (
                          <div key={idx} className="flex justify-between text-xs text-txt-secondary">
                            <span>{it.name} × {it.qty}</span>
                            <span>{fmtTenge(it.total)}</span>
                          </div>
                        ))}
                      </div>
                      {o.delivery && (
                        <div className="rounded-lg border border-bdr-subtle bg-surface-2 p-3 text-xs space-y-1">
                          <p className="font-semibold text-txt-primary">
                            {o.delivery.method === 'self' ? 'Самовывоз' : o.delivery.method === 'post' ? 'Почта' : 'Курьерская доставка'}
                          </p>
                          {o.delivery.city && <p className="text-txt-secondary">Город: {o.delivery.city}</p>}
                          {o.delivery.address && <p className="text-txt-secondary">Адрес: {o.delivery.address}</p>}
                          {o.delivery.zoneName && <p className="text-txt-secondary">Ваш тариф: {o.delivery.zoneName}</p>}
                          {o.delivery.pricingKnown
                            ? <p className="text-txt-secondary">{o.delivery.chargeStatus === 'PREVIEW_ONLY' ? 'Оценка доставки (не списана)' : 'Сохранённая стоимость доставки (статус оплаты не определён)'}: {fmtTenge(o.delivery.quotedCostKzt || 0)}{o.delivery.estimatedDays ? ` · ${o.delivery.estimatedDays} дн.` : ''}</p>
                            : <p className="text-txt-muted">Тариф доставки для этого заказа не был сохранён.</p>}
                        </div>
                      )}
                      {o.cancellationRefundPending && (
                        <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs space-y-2">
                          <p className="font-semibold text-warning">Возврат DentCash ещё не завершён</p>
                          <p className="text-warning/80">Заказ уже отменён и товар возвращён на остаток. Повторная обработка не отменяет заказ повторно и не меняет склад.</p>
                          {canWrite && (
                            <Button size="xs" variant="secondary" className="min-h-11" onClick={() => handleOrderStatus(o.id, 'cancelled')}>
                              Повторить возврат DentCash
                            </Button>
                          )}
                        </div>
                      )}
                      {o.supplierShipment && (
                        <div className="rounded-lg border border-bdr-subtle bg-surface-2 p-3 text-xs space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-txt-primary">{o.supplierShipment.carrier} · {o.supplierShipment.trackingNumber}</span>
                            <Badge size="xs">{o.supplierShipment.status === 'delivered' ? 'Вручено' : 'В пути'}</Badge>
                          </div>
                          {o.supplierShipment.trackingUrl && <a className="underline text-dv-gold" href={o.supplierShipment.trackingUrl} target="_blank" rel="noreferrer">Отследить отправление</a>}
                          {o.supplierShipment.proofOfDeliveryUrl && <a className="block underline text-dv-gold" href={o.supplierShipment.proofOfDeliveryUrl} target="_blank" rel="noreferrer">Подтверждение вручения</a>}
                          {(o.supplierShipment.events || []).map((event: any) => <p key={event.id} className="text-txt-muted">{event.eventType} · {new Date(event.createdAt).toLocaleString('ru-RU')}</p>)}
                        </div>
                      )}
                      {canWrite && !['delivered', 'cancelled', 'refunded'].includes(o.supplierFulfillmentStatus || o.status) && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {!['packing', 'shipped'].includes(o.status) && !o.supplierShipment && (
                            <Button size="xs" variant="secondary" className="min-h-11" onClick={() => handleOrderStatus(o.id, 'packing')}>В сборку</Button>
                          )}
                          {(o.status === 'packing' || o.status === 'shipped') && !o.supplierShipment && (
                            <Button size="xs" variant="secondary" className="min-h-11" onClick={() => { setShipmentOrder(o); setShipmentForm({ carrier: '', trackingNumber: '', trackingUrl: '' }) }}>Оформить отгрузку</Button>
                          )}
                          {o.supplierShipment?.status === 'shipped' && (
                            <Button size="xs" className="min-h-11" onClick={() => { setDeliveryOrder(o); setDeliveryForm({ proofUrl: '', recipientName: '', note: '' }) }}>Подтвердить вручение</Button>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          )}

          {tab === 'stock' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-txt-muted">Управление остатками · низкий порог ≤ 5 шт</p>
                {canWrite && <Button size="sm" className="min-h-11" onClick={() => setAddOpen(true)} icon={<Plus size={14} />}>Добавить</Button>}
              </div>
              {products.length === 0 ? (
                <EmptyState icon={<Box size={28} />} title="Нет товаров" description="Добавьте первый SKU в каталог." />
              ) : (
                products.map((p: any) => (
                  <Card
                    key={p.id}
                    className={p.stock <= 5
                      ? 'rounded-2xl border border-bdr-subtle bg-surface-raised shadow-elev-1 ring-1 ring-amber-500/30'
                      : 'rounded-2xl border border-bdr-subtle bg-surface-raised shadow-elev-1'}
                  >
                    <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-txt-primary truncate">{p.name}</p>
                        <p className="text-xs text-txt-muted">{p.category || 'Без категории'} · {fmtTenge(p.price)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          className="w-24"
                          value={String(p.stock)}
                          onChange={(e) => {
                            const next = Number(e.target.value)
                            setDash((d: any) => ({
                              ...d,
                              products: d.products.map((x: any) => x.id === p.id ? { ...x, stock: next } : x),
                            }))
                          }}
                          onBlur={(e) => handleStock(p.id, Number(e.target.value) || 0)}
                          disabled={!canWrite}
                        />
                        <span className="text-xs text-txt-muted">шт</span>
                        {p.stock <= 5 && <Badge size="xs" variant="gold">мало</Badge>}
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          )}

          {tab === 'returns' && (
            <div className="space-y-3">
              <WorkflowCoachCard
                topic="supplierReturns"
                title="Претензия и возврат: ответ поставщика не возвращает деньги"
                summary="Рассмотрение обращения, позиция поставщика и финансовый возврат — разные процедуры. Не обещайте возврат до его подтверждения."
                steps={[
                  { title: "Проверьте основание претензии", detail: "Сверьте заказ, позицию, причину, состояние товара и историю доставки. Используйте документы и сообщения, относящиеся к конкретному заказу." },
                  { title: "Зафиксируйте позицию поставщика", detail: "Подтвердите получение претензии или оспорьте её с конкретным объяснением. Ответ должен быть предметным и относиться к заявленным требованиям." },
                  { title: "Дождитесь решения по претензии", detail: "Платформа или уполномоченная сторона рассматривает материалы и определяет дальнейшее действие. Не считайте ответ поставщика окончательным финансовым решением." },
                  { title: "Проверьте отдельную финансовую операцию", detail: "Если возврат одобрен, проследите за отдельной операцией возврата и её статусом. Исходный платёж и история претензии должны сохраниться." },
                ]}
                warning="ACKNOWLEDGE_RETURN_REQUEST означает подтверждение получения претензии, а не автоматическое согласие вернуть деньги."
              />
              <p className="text-sm text-txt-muted">Претензии по заказам и товарам поставщика. Ответ фиксирует вашу позицию для платформенного рассмотрения и не выполняет возврат денег.</p>
              {(dash?.returns || []).length === 0 ? (
                <EmptyState icon={<RotateCcw size={28} />} title="Претензий нет" description="Обращения по вашим заказам и товарам появятся здесь." />
              ) : (
                (dash.returns as any[]).map((r) => (
                  <Card key={r.id} className="overflow-hidden rounded-2xl border border-bdr-subtle bg-surface-raised shadow-elev-1 transition-[border-color,box-shadow] hover:border-dv-gold/20">
                    <CardContent className="space-y-4 p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-txt-primary">{r.reason}</p>
                          <p className="text-xs text-txt-muted mt-1">{r.refType} · {r.refId} · {new Date(r.createdAt).toLocaleString('ru-RU')}</p>
                        </div>
                        <Badge size="xs">{r.status}</Badge>
                      </div>
                      {r.supplierResponse ? (
                        <div className="rounded-lg border border-bdr-subtle bg-surface-2 p-3 space-y-1">
                          <p className="text-xs font-semibold text-txt-primary">{r.supplierResponse.responseType === 'ACKNOWLEDGE_RETURN_REQUEST' ? 'Поставщик подтвердил получение претензии' : 'Поставщик оспаривает претензию'}</p>
                          <p className="text-sm text-txt-secondary whitespace-pre-wrap">{r.supplierResponse.note}</p>
                          <p className="text-[11px] text-txt-muted">{new Date(r.supplierResponse.createdAt).toLocaleString('ru-RU')}</p>
                        </div>
                      ) : (
                        <p className="text-xs text-txt-muted">{r.canRespond ? 'Ожидается официальный ответ поставщика.' : 'Для этого обращения ответ поставщика в текущем процессе не предусмотрен.'}</p>
                      )}
                      {canManageOrders && r.canRespond && !r.supplierResponse && (
                        <div className="flex flex-wrap justify-end">
                          <Button size="sm" className="min-h-11" onClick={() => { setReturnResponseDispute(r); setReturnResponseNote('') }}>Ответить на претензию</Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          )}

          {tab === 'ads' && (
            <div className="space-y-4">
              <Card>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start gap-2">
                    <Percent size={16} className="text-dv-gold mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-txt-primary">DentCash — кэшбэк покупателям</p>
                      <p className="text-xs text-txt-muted mt-0.5">
                        1 DentCash = 1 ₸. Списывается с вашего кошелька при начислении. Свой бренд — повышенный % по умолчанию платформы.
                      </p>
                    </div>
                  </div>
                  {canWrite && (
                    <div className="flex flex-wrap items-end gap-3">
                      <Input
                        label="Базовый кэшбэк %"
                        type="number"
                        value={defaultCb}
                        onChange={(e) => setDefaultCb(e.target.value)}
                        className="w-28"
                      />
                      <Button size="sm" className="min-h-11" loading={cbSaving} onClick={() => void saveDefaultCashback()}>
                        Сохранить
                      </Button>
                    </div>
                  )}
                  {cashbackRules.filter((r) => r.active && r.scope !== 'ALL').length > 0 && (
                    <div className="text-xs text-txt-muted space-y-1 pt-2 border-t border-bdr-subtle">
                      <p className="font-medium text-txt-primary/60">Переопределения</p>
                      {cashbackRules.filter((r) => r.active && r.scope !== 'ALL').map((r) => (
                        <p key={r.id}>
                          {r.scope}
                          {r.scopeKey ? ` · ${String(r.scopeKey).slice(0, 8)}…` : ''}
                          {r.category ? ` · ${r.category}` : ''}
                          {' — '}
                          {(r.rateBps / 100).toFixed(1)}%
                        </p>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-txt-muted">Акции с повышенным кэшбэком (до 15%)</p>
                {canWrite && <Button size="sm" className="min-h-11" onClick={() => setPromoOpen(true)} icon={<Tag size={14} />}>Создать акцию</Button>}
              </div>
              {(dash?.promotions || []).length > 0 ? (
                <div className="space-y-2">
                  {(dash.promotions as any[]).map((p: any) => (
                    <div key={p.id} className="rounded-lg border border-dv-gold/20 bg-dv-gold/5 px-3 py-2 text-sm text-white">
                      {p.title} · {p.productName}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-txt-muted">Пока нет активных акций</p>
              )}

              <div className="space-y-2">
                <p className="text-xs uppercase tracking-wide text-txt-muted">Товары: свой бренд и % кэшбэка</p>
                {products.length === 0 ? (
                  <p className="text-sm text-txt-muted">Добавьте товары во вкладке «Каталог»</p>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {products.slice(0, 40).map((p: any) => {
                      const rule = cashbackRules.find((r) => r.scope === 'PRODUCT' && r.scopeKey === p.id && r.active)
                      return (
                        <Card key={p.id}>
                          <CardContent className="p-3 flex flex-wrap items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-txt-primary truncate">{p.name}</p>
                              <p className="text-xs text-txt-muted">{p.category || '—'}</p>
                            </div>
                            {canWrite && (
                              <>
                                <label className="flex items-center gap-1.5 text-xs text-txt-primary/70 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(p.ownBrand)}
                                    onChange={(e) => void toggleOwnBrand(p.id, e.target.checked)}
                                    className="rounded border-white/20"
                                  />
                                  Свой бренд
                                </label>
                                <Input
                                  label=""
                                  type="number"
                                  defaultValue={rule ? String(rule.rateBps / 100) : ''}
                                  placeholder="%"
                                  className="w-20"
                                  onBlur={(e) => {
                                    if (e.target.value !== '') void setProductCashback(p.id, e.target.value)
                                  }}
                                />
                              </>
                            )}
                            {!canWrite && rule && (
                              <span className="text-xs text-dv-gold">{(rule.rateBps / 100).toFixed(1)}%</span>
                            )}
                          </CardContent>
                        </Card>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'analytics' && (
            <div className="space-y-4">
              <p className="text-sm text-txt-muted">Аналитика спроса по вашему ассортименту</p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <StatCell icon={<BarChart3 size={16} />} label="Продаж всего" value={String(kpis.salesCount || 0)} />
                {canViewFinance && <StatCell icon={<Wallet size={16} />} label="Заработано" value={fmtMoney(kpis.earnedMinor)} />}
                <StatCell icon={<Package size={16} />} label="SKU" value={String(kpis.productCount || 0)} />
                <StatCell icon={<Star size={16} />} label="Рейтинг" value={kpis.avgRating != null ? String(kpis.avgRating) : '—'} />
              </div>
              {(dash?.demandTop || []).length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs uppercase tracking-wide text-txt-muted">Горячий спрос</p>
                  {(dash.demandTop as any[]).map((d) => (
                    <div key={d.id} className="rounded-xl border border-success/20 bg-success/10 p-4">
                      <p className="text-sm font-semibold text-success">{d.title}</p>
                      <p className="text-sm text-success/90 mt-1">{d.message}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={<TrendingUp size={28} />}
                  title="Спрос пока стабильный"
                  description="Когда клиники начнут чаще покупать ваши позиции, здесь появятся сигналы роста."
                />
              )}
            </div>
          )}

          {tab === 'finance' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-txt-primary">Финансы и выплаты</h2>
                <p className="mt-1 text-sm text-txt-muted">Учётный баланс, доступные средства и история перечислений поставщику.</p>
              </div>
                <Card padding="md" className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs text-txt-muted">Учётный баланс</p>
                      <p className="mt-1 text-lg font-semibold text-txt-primary">{fmtMoney(kpis.accountingBalanceMinor)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-txt-muted">Доступно к выплате</p>
                      <p className="mt-1 text-lg font-semibold text-txt-primary">{fmtMoney(kpis.balanceMinor)}</p>
                    </div>
                    {canRequestPayout && (
                      <Button variant="outline" className="min-h-11" icon={<Wallet size={15} />} disabled={payoutSubmitting || !isPositiveMinor(kpis.balanceMinor)} loading={payoutSubmitting} onClick={handlePayout}>
                        Запросить выплату ({fmtMoney(kpis.balanceMinor)})
                      </Button>
                    )}
                  </div>
                  <div className="border-t border-bdr-subtle pt-3">
                    <h3 className="text-sm font-semibold text-txt-primary">История выплат</h3>
                    {(dash?.payouts || []).length > 0 ? (
                      <div className="mt-2 divide-y divide-bdr-subtle">
                        {(dash.payouts as any[]).slice(0, 10).map((payout) => (
                          <div key={payout.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                            <div>
                              <p className="font-medium text-txt-primary">{fmtMoney(payout.amount)}</p>
                              <p className="text-xs text-txt-muted">{new Date(payout.createdAt).toLocaleDateString('ru-RU')}</p>
                            </div>
                            <Badge variant={payout.status === 'paid' ? 'success' : payout.status === 'rejected' ? 'error' : 'outline'}>
                              {({ requested: 'Заявлена', approved: 'Одобрена', paid: 'Выплачена', rejected: 'Отклонена' } as Record<string, string>)[payout.status] || payout.status}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-txt-muted">Запросов на выплату пока нет.</p>
                    )}
                  </div>
                </Card>
            </div>
          )}

          {tab === 'catalog' && (
            <div data-onboarding="supplier-catalog">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <p className="text-sm text-txt-muted">Товаров: {products.length}</p>
                <div className="flex flex-wrap gap-2">
                  {canWrite && <Button size="sm" variant="ghost" className="min-h-11" icon={<Sparkles size={14} />} onClick={() => { loadPresets(); setImportOpen(true) }}>Быстрый импорт</Button>}
                  {canWrite && <Button size="sm" className="min-h-11" icon={<Plus size={15} />} onClick={() => setAddOpen(true)}>Добавить товар</Button>}
                </div>
              </div>
              {products.length === 0 ? (
                <EmptyState icon={<Package size={32} />} title="Нет товаров" description="Добавьте первый товар в каталог." />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {products.map((p: any, i: number) => (
                    <motion.div key={p.id} initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={prefersReducedMotion ? { duration: 0 } : { delay: Math.min(i * 0.03, 0.3) }}>
                      <Card>
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex gap-3 min-w-0">
                              <div className="h-14 w-14 shrink-0 rounded-lg overflow-hidden bg-surface-1 flex items-center justify-center">
                                {p.imageUrl ? (
                                  <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" />
                                ) : (
                                  <ImageIcon size={18} className="text-txt-muted" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-txt-primary truncate">{p.name}</p>
                                <p className="text-xs text-txt-muted mt-0.5">{p.category || 'Без категории'} · остаток {p.stock}</p>
                                <p className="text-sm text-dv-gold font-semibold mt-1.5">{fmtTenge(p.price)}</p>
                                {p.rating != null && (
                                  <p className="text-xs text-txt-muted mt-1 flex items-center gap-1">
                                    <Star size={11} className="text-dv-gold" /> {p.rating}
                                  </p>
                                )}
                              </div>
                            </div>
                            {canWrite && (
                              <button onClick={() => handleDelete(p.id)} className="p-1.5 min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-error hover:bg-error/10 transition-colors shrink-0" aria-label="Удалить">
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    </motion.div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'delivery' && canManageDelivery && (
            <div className="space-y-4">
              <WorkflowCoachCard
                topic="supplierDelivery"
                title="Доставка поставщика: зона, отправка и доказательство вручения"
                summary="Настройки зоны доставки влияют на предложение покупателю, а отправление и фактическое вручение фиксируются в конкретном заказе."
                steps={[
                  { title: "Настройте реальные зоны доставки", detail: "Укажите обслуживаемые города, тариф, порог бесплатной доставки и ожидаемый срок. Не обещайте доставку в регион, который не обслуживается." },
                  { title: "Создайте отправление по собранному заказу", detail: "Проверьте адрес и комплектность, затем внесите перевозчика и корректный трек-номер после передачи отправления." },
                  { title: "Отслеживайте ход доставки", detail: "Используйте статус перевозчика и сообщайте о задержке. Не отмечайте заказ вручённым только по появлению трек-номера." },
                  { title: "Подтвердите фактическое получение", detail: "После вручения укажите имя получателя и ссылку на доказательство доставки. Проверьте, что подтверждение относится к нужному заказу." },
                ]}
                warning="Создание отправления и подтверждение вручения — разные действия. Не подтверждайте получение за покупателя."
              />
              <div>
                <h2 className="text-base font-semibold text-txt-primary">Зоны доставки</h2>
                <p className="mt-1 text-sm text-txt-muted">
                  Настройте города, тариф, порог бесплатной доставки и ожидаемый срок. Условия будут показаны покупателям только после сохранения.
                </p>
              </div>

              <Card>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-txt-primary">
                      {deliveryZoneEditingId ? 'Редактировать зону' : 'Добавить зону'}
                    </h3>
                    {deliveryZoneEditingId && (
                      <Button size="sm" variant="ghost" className="min-h-11" disabled={deliveryZoneSaving} onClick={resetDeliveryZoneForm}>
                        Отмена редактирования
                      </Button>
                    )}
                  </div>
                  <Input label="Название зоны *" value={deliveryZoneForm.name} onChange={(event) => setDeliveryZoneForm((value) => ({ ...value, name: event.target.value }))} placeholder="Алматы и область" />
                  <Input label="Города и регионы *" value={deliveryZoneForm.cities} onChange={(event) => setDeliveryZoneForm((value) => ({ ...value, cities: event.target.value }))} placeholder="Алматы, Конаев, Талгар" />
                  <p className="text-[11px] text-txt-muted -mt-2">Перечислите через запятую, точку с запятой или с новой строки.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Input label="Стоимость, ₸ *" type="number" value={deliveryZoneForm.cost} onChange={(event) => setDeliveryZoneForm((value) => ({ ...value, cost: event.target.value }))} placeholder="2500" />
                    <Input label="Бесплатно от, ₸" type="number" value={deliveryZoneForm.freeFrom} onChange={(event) => setDeliveryZoneForm((value) => ({ ...value, freeFrom: event.target.value }))} placeholder="Не задано" />
                    <Input label="Срок, дней" type="number" value={deliveryZoneForm.estimatedDays} onChange={(event) => setDeliveryZoneForm((value) => ({ ...value, estimatedDays: event.target.value }))} placeholder="Не задан" />
                  </div>
                  <div className="flex justify-end">
                    <Button className="min-h-11" loading={deliveryZoneSaving} disabled={deliveryZoneSaving || !deliveryZoneForm.name.trim() || !deliveryZoneForm.cities.trim() || !deliveryZoneForm.cost.trim()} onClick={() => void handleSaveDeliveryZone()}>
                      {deliveryZoneEditingId ? 'Сохранить изменения' : 'Создать зону'}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {deliveryZonesLoading ? (
                <ListSkeleton count={3} />
              ) : deliveryZonesError ? (
                <div role="alert" className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm text-txt-secondary">
                  <p>Не удалось загрузить зоны доставки.</p>
                  <Button variant="secondary" size="sm" className="mt-3 min-h-11" onClick={() => token && void refreshDeliveryZones(token)}>Повторить</Button>
                </div>
              ) : deliveryZones.length === 0 ? (
                <EmptyState icon={<Truck size={32} />} title="Зоны доставки ещё не настроены" description="Создайте первую зону. Пока зона не настроена, магазин не будет показывать доставку как бесплатную." />
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {deliveryZones.map((zone) => (
                    <Card key={zone.id}>
                      <CardContent className="space-y-3 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-txt-primary">{zone.name}</h3>
                            <p className="mt-1 flex items-start gap-1.5 text-xs text-txt-muted">
                              <MapPin size={13} className="mt-0.5 shrink-0" />
                              {Array.isArray(zone.cities) && zone.cities.length ? zone.cities.join(', ') : 'Города не указаны'}
                            </p>
                          </div>
                          <Badge variant={zone.isActive ? 'success' : 'outline'}>{zone.isActive ? 'Активна' : 'Отключена'}</Badge>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg bg-surface-2 p-3">
                          <div>
                            <p className="text-[11px] text-txt-muted">Тариф</p>
                            <p className="mt-1 text-sm font-semibold text-txt-primary">{Number(zone.cost) === 0 ? 'Бесплатно' : fmtTenge(Number(zone.cost))}</p>
                          </div>
                          <div>
                            <p className="text-[11px] text-txt-muted">Бесплатно от</p>
                            <p className="mt-1 text-sm font-semibold text-txt-primary">{zone.freeFrom == null ? '—' : fmtTenge(Number(zone.freeFrom))}</p>
                          </div>
                          <div>
                            <p className="text-[11px] text-txt-muted">Срок</p>
                            <p className="mt-1 text-sm font-semibold text-txt-primary">{zone.estimatedDays == null ? 'Не указан' : `${zone.estimatedDays} дн.`}</p>
                          </div>
                        </div>
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button variant="secondary" size="sm" className="min-h-11" onClick={() => handleEditDeliveryZone(zone)}>Изменить</Button>
                          <Button variant={zone.isActive ? 'ghost' : 'secondary'} size="sm" className="min-h-11" onClick={() => void handleToggleDeliveryZone(zone)}>
                            {zone.isActive ? 'Отключить' : 'Включить'}
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'team' && canAccessSupplierWorkspaceTab('team', me?.myRole, me?.workspacePermissions) && (
            <SupplierTeamTab
              token={token!}
              supplierId={String(me.id)}
              organizationId={supplierOrganizationId}
              canManageTeam={hasSupplierWorkspacePermission('staff.manage', me?.myRole, me?.workspacePermissions)}
            />
          )}

          {tab === 'profile' && me && (
            <ProfileTab me={me} canWrite={canWrite} token={token!} onSaved={() => token && loadAll(token)} />
          )}
        </motion.div>
      </AnimatePresence>

      <Modal open={!!shipmentOrder} onClose={() => { if (!shipmentSaving) setShipmentOrder(null) }} title="Регистрация отгрузки">
        <div className="space-y-3">
          <p className="text-sm text-txt-secondary">Укажите перевозчика и трек-номер. Заказ перейдёт в статус «В пути» только через регистрацию отгрузки.</p>
          <Input label="Перевозчик *" value={shipmentForm.carrier} onChange={(e) => setShipmentForm(v => ({ ...v, carrier: e.target.value }))} placeholder="Казпочта / курьер / транспортная компания" />
          <Input label="Трек-номер *" value={shipmentForm.trackingNumber} onChange={(e) => setShipmentForm(v => ({ ...v, trackingNumber: e.target.value }))} placeholder="Номер отправления" />
          <Input label="Ссылка отслеживания" value={shipmentForm.trackingUrl} onChange={(e) => setShipmentForm(v => ({ ...v, trackingUrl: e.target.value }))} placeholder="https://…" />
          <Button className="min-h-11 w-full" disabled={shipmentSaving || !shipmentForm.carrier.trim() || !shipmentForm.trackingNumber.trim()} loading={shipmentSaving} onClick={handleCreateShipment}>Зарегистрировать отправку</Button>
        </div>
      </Modal>
      <Modal open={!!deliveryOrder} onClose={() => { if (!deliverySaving) setDeliveryOrder(null) }} title="Подтверждение вручения">
        <div className="space-y-3">
          <p className="text-sm text-txt-secondary">Доставка будет закрыта после сохранения HTTPS-доказательства вручения и имени получателя.</p>
          <Input label="HTTPS-ссылка на фото / документ вручения *" value={deliveryForm.proofUrl} onChange={(e) => setDeliveryForm(v => ({ ...v, proofUrl: e.target.value }))} placeholder="https://storage…" />
          <Input label="Получатель *" value={deliveryForm.recipientName} onChange={(e) => setDeliveryForm(v => ({ ...v, recipientName: e.target.value }))} placeholder="ФИО получателя" />
          <Input label="Комментарий" value={deliveryForm.note} onChange={(e) => setDeliveryForm(v => ({ ...v, note: e.target.value }))} placeholder="Место и дополнительные детали" />
          <Button className="min-h-11 w-full" disabled={deliverySaving || !deliveryForm.proofUrl.trim() || !deliveryForm.recipientName.trim()} loading={deliverySaving} onClick={handleConfirmDelivery}>Подтвердить вручение</Button>
        </div>
      </Modal>
      <Modal open={!!returnResponseDispute} onClose={() => { if (!returnResponseSaving) setReturnResponseDispute(null) }} title="Ответ по претензии">
        <div className="space-y-3">
          <p className="text-sm text-txt-secondary">Выберите позицию и изложите факты. Ответ будет сохранён в истории претензии и передан на рассмотрение платформе. Он не меняет статус спора, не подтверждает автоматический возврат и не списывает средства.</p>
          <div className="rounded-lg border border-bdr-subtle bg-surface-2 p-3">
            <p className="text-xs text-txt-muted">Претензия</p>
            <p className="text-sm text-txt-primary mt-1">{returnResponseDispute?.reason || '—'}</p>
            <p className="text-xs text-txt-muted mt-1">{returnResponseDispute?.refType} · {returnResponseDispute?.refId}</p>
          </div>
          <label className="block text-xs text-txt-muted" htmlFor="supplier-return-response-note">Пояснение поставщика *</label>
          <textarea id="supplier-return-response-note" value={returnResponseNote} onChange={(event) => setReturnResponseNote(event.target.value)} maxLength={2000} rows={5}
            className="w-full rounded-lg bg-surface-1 border border-bdr-subtle px-3 py-2 text-sm text-txt-primary placeholder:text-txt-muted focus:outline-none focus:ring-2 focus:ring-dv-gold/40"
            placeholder="Укажите факты, сроки, комплектность, состояние товара и предложенный вариант урегулирования…" />
          <p className="text-[11px] text-txt-muted">{returnResponseNote.trim().length}/2000 · минимум 10 символов</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Button className="min-h-11" variant="secondary" loading={returnResponseSaving} disabled={returnResponseSaving || returnResponseNote.trim().length < 10} onClick={() => void handleSupplierDisputeResponse('ACKNOWLEDGE_RETURN_REQUEST')}>Подтвердить получение</Button>
            <Button className="min-h-11" loading={returnResponseSaving} disabled={returnResponseSaving || returnResponseNote.trim().length < 10} onClick={() => void handleSupplierDisputeResponse('CONTEST_RETURN_REQUEST')}>Оспорить претензию</Button>
          </div>
        </div>
      </Modal>
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Новый товар" className="w-full max-w-full sm:max-w-lg lg:max-w-xl">
        <div className="space-y-3">
          <Input label="Название *" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Имплант титановый BLT" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Цена, ₸ *" type="number" value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} placeholder="150000" />
            <Input label="Остаток" type="number" value={form.stock} onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))} placeholder="10" />
          </div>
          <Input label="Категория" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} placeholder="Импланты" />
          <Input label="Описание" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} placeholder="Краткое описание" />
          <div>
            <p className="text-xs text-txt-muted mb-1.5">Фото товара</p>
            <input
              ref={photoInputRef}
              type="file"
              accept={PROFILE_PHOTO_ACCEPT}
              className="hidden"
              onChange={(e) => {
                void handlePhotoFile(e.target.files?.[0] || null)
                e.target.value = ''
              }}
            />
            {form.imageUrl ? (
              <div className="relative h-36 rounded-lg overflow-hidden border border-bdr-subtle mb-2">
                <img src={form.imageUrl} alt="Превью" className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, imageUrl: '' }))}
                  className="absolute top-2 right-2 rounded-md bg-black/50 px-2 py-1 text-[11px] text-txt-primary border-none cursor-pointer"
                >
                  Убрать
                </button>
              </div>
            ) : (
              <div className="h-28 rounded-lg border border-dashed border-white/15 bg-surface-1 flex items-center justify-center mb-2">
                <ImageIcon size={22} className="text-txt-muted" />
              </div>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              icon={<Camera size={14} />}
              loading={photoUploading}
              onClick={() => photoInputRef.current?.click()}
            >
              {form.imageUrl ? 'Заменить фото' : 'Добавить фото'}
            </Button>
          </div>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button variant="ghost" className="min-h-11" onClick={() => setAddOpen(false)}>Отмена</Button>
            <Button loading={saving} className="min-h-11" onClick={handleAdd} icon={<Plus size={15} />}>Добавить</Button>
          </div>
        </div>
      </Modal>

      <Modal open={promoOpen} onClose={() => setPromoOpen(false)} title="Запустить акцию" className="w-full max-w-full sm:max-w-lg lg:max-w-xl">
        <div className="space-y-3">
          <label className="text-xs text-txt-muted block">Товар</label>
          <select
            value={promoForm.productId}
            onChange={(e) => setPromoForm((f) => ({ ...f, productId: e.target.value }))}
            className="w-full rounded-lg bg-surface-1 border border-bdr-subtle px-3 py-2 min-h-11 text-sm text-white"
          >
            <option value="">Выберите товар…</option>
            {products.map((p: any) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <Input label="Название акции" value={promoForm.title} onChange={(e) => setPromoForm((f) => ({ ...f, title: e.target.value }))} placeholder="−10% на расходники" />
          <Input label="Скидка %" type="number" value={promoForm.discountPercent} onChange={(e) => setPromoForm((f) => ({ ...f, discountPercent: e.target.value }))} />
          <Input
            label="Кэшбэк DentCash %"
            type="number"
            value={promoForm.cashbackPercent}
            onChange={(e) => setPromoForm((f) => ({ ...f, cashbackPercent: e.target.value }))}
            placeholder="до 15%"
          />
          <div className="flex flex-wrap gap-3 pt-2">
            <Button variant="ghost" className="min-h-11" onClick={() => setPromoOpen(false)}>Отмена</Button>
            <Button loading={saving} className="min-h-11" onClick={handlePromo} icon={<Tag size={15} />}>Запустить</Button>
          </div>
        </div>
      </Modal>

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Быстрый импорт товаров">
        <div className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
          <Input
            placeholder="Поиск по названию, бренду…"
            value={presetSearch}
            onChange={(e) => { setPresetSearch(e.target.value); loadPresets(e.target.value) }}
          />
          {presetsLoading ? (
            <p className="text-center text-sm text-txt-muted py-6">Загрузка…</p>
          ) : presets.length === 0 ? (
            <p className="text-center text-sm text-txt-muted py-6">Ничего не найдено</p>
          ) : (
            <div className="space-y-2">
              {presets.map((preset: any) => (
                <div key={preset.id} className="rounded-xl border border-bdr-subtle bg-surface-1 p-3">
                  <div className="flex items-start gap-3">
                    <div className="h-14 w-14 shrink-0 rounded-lg overflow-hidden bg-surface-1 flex items-center justify-center">
                      {preset.imageUrl ? (
                        <img src={preset.imageUrl} alt={preset.name} className="h-full w-full object-cover" />
                      ) : (
                        <Package size={18} className="text-txt-muted" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-txt-primary truncate">{preset.name}</p>
                      {preset.brand && <p className="text-[11px] text-txt-muted">{preset.brand}</p>}
                      {preset.description && <p className="text-xs text-txt-muted mt-1 line-clamp-2">{preset.description}</p>}
                      <div className="flex items-center gap-2 mt-1.5">
                        {preset.avgPrice > 0 && <span className="text-xs text-dv-gold">Ср. цена: {fmtTenge(preset.avgPrice)}</span>}
                        <span className="text-[10px] text-txt-primary/40">/{preset.unit || 'шт'}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <Input
                      placeholder="Цена, ₸"
                      type="number"
                      value={quickPrice[preset.id] ?? ''}
                      onChange={(e) => setQuickPrice((p) => ({ ...p, [preset.id]: e.target.value }))}
                    />
                    <Input
                      placeholder="Остаток"
                      type="number"
                      value={quickStock[preset.id] ?? '10'}
                      onChange={(e) => setQuickStock((s) => ({ ...s, [preset.id]: e.target.value }))}
                      className="w-20"
                    />
                    <Button
                      size="sm"
                      className="min-h-11"
                      icon={<Plus size={13} />}
                      loading={quickAdding === preset.id}
                      onClick={() => handleQuickAdd(preset)}
                    >
                      Добавить
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  )
}

function StatCell({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return <StatCard label={label} value={value} icon={icon} className="h-full" />
}

function ProfileTab({ me, canWrite, token, onSaved }: { me: any; canWrite: boolean; token: string; onSaved: () => void }) {
  const toast = useToast()
  const [form, setForm] = useState({
    name: me.name || '', bin: me.bin || '', legalAddress: me.legalAddress || '', city: me.city || '', contactPerson: me.contactPerson || '', phone: me.phone || '', email: me.email || '',
  })
  const [saving, setSaving] = useState(false)
  const [documents, setDocuments] = useState<any[]>([])
  const [documentsLoading, setDocumentsLoading] = useState(true)
  const [documentsError, setDocumentsError] = useState('')
  const [documentType, setDocumentType] = useState('registration_certificate')
  const [documentUrl, setDocumentUrl] = useState('')
  const [documentSaving, setDocumentSaving] = useState(false)
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(null)
  const [documentToRemove, setDocumentToRemove] = useState<any>(null)

  useEffect(() => {
    let active = true
    if (!canWrite) {
      setDocuments([])
      setDocumentsLoading(false)
      return () => { active = false }
    }
    setDocumentsLoading(true)
    setDocumentsError('')
    api.supplierWs.documents(token)
      .then((result) => { if (active) setDocuments(Array.isArray(result) ? result : []) })
      .catch((error: any) => { if (active) setDocumentsError(error?.message || 'Не удалось загрузить документы') })
      .finally(() => { if (active) setDocumentsLoading(false) })
    return () => { active = false }
  }, [token, canWrite])

  const save = async () => {
    setSaving(true)
    try {
      await api.supplierWs.updateMe(token, form)
      toast.success('Профиль сохранён')
      onSaved()
    } catch (e: any) {
      toast.error(e?.message || 'Ошибка при сохранении')
    } finally {
      setSaving(false)
    }
  }

  const addDocument = async () => {
    const url = documentUrl.trim()
    if (!url) { toast.error('Укажите HTTPS-ссылку на документ'); return }
    setDocumentSaving(true)
    try {
      const created = await api.supplierWs.addDocument(token, { type: documentType, url })
      setDocuments((current) => [created, ...current.filter((item) => item.id !== created.id)])
      setDocumentUrl('')
      toast.success('Документ добавлен')
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось добавить документ')
    } finally {
      setDocumentSaving(false)
    }
  }

  const removeDocument = async (document: any) => {
    setDeletingDocumentId(String(document.id))
    try {
      await api.supplierWs.deleteDocument(token, String(document.id))
      setDocuments((current) => current.filter((item) => item.id !== document.id))
      toast.success('Документ удалён')
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось удалить документ')
    } finally {
      setDeletingDocumentId(null)
    }
  }

  const documentTypes: Record<string, string> = {
    registration_certificate: 'Свидетельство о регистрации',
    tax_certificate: 'Справка о постановке на учёт',
    bank_details: 'Банковские реквизиты',
    license: 'Лицензия',
    contract: 'Договор',
    other: 'Другой документ',
  }

  return (
    <div className="max-w-[760px] space-y-5">
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-txt-primary">Профиль компании</h2>
        <Input label="Название компании" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} disabled={!canWrite} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="БИН" value={form.bin} onChange={(e) => setForm((f) => ({ ...f, bin: e.target.value }))} disabled={!canWrite} />
          <Input label="Контактное лицо" value={form.contactPerson} onChange={(e) => setForm((f) => ({ ...f, contactPerson: e.target.value }))} disabled={!canWrite} />
        </div>
        <Input label="Юридический адрес" value={form.legalAddress} onChange={(e) => setForm((f) => ({ ...f, legalAddress: e.target.value }))} disabled={!canWrite} />
        <Input label="Город" value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} placeholder="Алматы" disabled={!canWrite} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Телефон" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} disabled={!canWrite} />
          <Input label="Email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} disabled={!canWrite} />
        </div>
        {canWrite && <Button loading={saving} onClick={save}>Сохранить профиль</Button>}
      </section>

      <section className="space-y-3 border-t border-bdr-subtle pt-5">
        <div>
          <h2 className="text-base font-semibold text-txt-primary flex items-center gap-2"><FileText size={17} /> Документы компании</h2>
          <p className="mt-1 text-sm text-txt-muted">Закрытый реестр документов для проверки DentVision. Ссылка должна начинаться с HTTPS; файлы откроются в новой вкладке.</p>
        </div>
        {canWrite ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-3 items-end">
              <label className="block text-sm text-txt-secondary">
                Тип документа
                <select value={documentType} onChange={(event) => setDocumentType(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-txt-primary">
                  {Object.entries(documentTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <Input label="HTTPS-ссылка на документ" value={documentUrl} onChange={(event) => setDocumentUrl(event.target.value)} placeholder="https://…" />
            </div>
            <div className="flex justify-end">
              <Button className="min-h-11" loading={documentSaving} disabled={documentSaving || !documentUrl.trim()} onClick={() => void addDocument()}>Добавить документ</Button>
            </div>
            {documentsLoading ? (
              <div className="rounded-xl border border-bdr-subtle p-4 text-sm text-txt-muted">Загружаем документы…</div>
            ) : documentsError ? (
              <div role="alert" className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm text-txt-secondary">
                <p>{documentsError}</p>
                <Button variant="secondary" size="sm" className="mt-2 min-h-11" onClick={() => {
                  setDocumentsLoading(true)
                  setDocumentsError('')
                  api.supplierWs.documents(token).then((result) => setDocuments(Array.isArray(result) ? result : []))
                    .catch((error: any) => setDocumentsError(error?.message || 'Не удалось загрузить документы'))
                    .finally(() => setDocumentsLoading(false))
                }}>Повторить</Button>
              </div>
            ) : documents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-bdr-subtle p-5 text-sm text-txt-muted">Документы ещё не добавлены.</div>
            ) : (
              <div className="space-y-2">
                {documents.map((document) => (
                  <div key={document.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bdr-subtle p-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-txt-primary">{documentTypes[document.type] || document.type}</p>
                      <p className="mt-1 text-xs text-txt-muted">{document.verified ? 'Проверен платформой' : 'Не проверен'}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {safeSupplierDocumentUrl(document.url) ? (
                        <a href={safeSupplierDocumentUrl(document.url)!} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm text-dv-gold hover:bg-surface-2" aria-label="Открыть документ">
                          <ExternalLink size={14} /> Открыть
                        </a>
                      ) : (
                        <span className="px-2 text-xs text-txt-muted">Ссылка недоступна</span>
                      )}
                      <Button size="sm" variant="ghost" className="min-h-11" loading={deletingDocumentId === document.id}
                        disabled={Boolean(deletingDocumentId) || String(me.status).toLowerCase() !== 'pending'}
                        onClick={() => setDocumentToRemove(document)}>Удалить</Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {String(me.status).toLowerCase() !== 'pending' && documents.length > 0 && (
              <p className="text-xs text-txt-muted">После отправки документов на проверку их удаление заблокировано. Для замены документа обратитесь в поддержку платформы.</p>
            )}
          </>
        ) : (
          <p className="rounded-xl border border-bdr-subtle p-4 text-sm text-txt-muted">Реестр документов доступен владельцу и управляющему компании.</p>
        )}
      </section>
      <ConfirmModal
        open={Boolean(documentToRemove)}
        onClose={() => setDocumentToRemove(null)}
        onConfirm={() => {
          if (documentToRemove) void removeDocument(documentToRemove)
          setDocumentToRemove(null)
        }}
        title="Удалить документ компании?"
        message={`${documentToRemove ? documentTypes[documentToRemove.type] || 'Документ' : 'Документ'} будет удалён из реестра компании. Запись о действии сохранится в журнале безопасности.`}
        confirmLabel="Да, удалить документ"
        variant="danger"
      />
    </div>
  )
}
