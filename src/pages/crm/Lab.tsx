import React, { useEffect, useMemo, useState } from 'react'
import { useOutletContext, Link, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  FlaskConical, Plus, Printer, Clock, CheckCircle, Package, AlertTriangle,
  Edit, Trash2,
} from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useToast } from '@/components/ui/ds/Toast'
import { PaymentQrPanel } from '@/components/payments/PaymentQrPanel'
import { extractPaymentQrUrl } from '@/utils/paymentQr'
import { useDataQuery } from '../../queries/useDataQuery'
import { useAuth } from '@/store/auth.store'
import { queryKeys } from '../../queries/keys'
import * as api from '@/utils/api'
import { assignClinicLabOrder } from '@/utils/labPlatformApi'
import { Button } from '../../components/ui/ds/Button'
import { Card } from '../../components/ui/ds/Card'
import { Input, Select } from '../../components/ui/ds/Input'
import { Badge } from '../../components/ui/ds/Badge'
import { Modal, ConfirmModal } from '../../components/ui/ds/Modal'
import { EmptyState } from '../../components/ui/ds/EmptyState'
import { PageHeader } from '../../components/ui/ds/StatCard'
import { Tabs } from '../../components/ui/ds/Misc'
import { fd, today } from '../../utils/constants'
import { cn } from '../../lib/utils'
import { withEcosystemContext } from '@/config/ecosystemContextLink'
import { useEcosystemUrlContext } from '@/hooks/useEcosystemUrlContext'
import type { LabOrder, LabOrderStatus, User as UserType, Clinic, RoleInfo } from '../../types'

const STATUS_CFG: Record<string, { label: string; variant: string }> = {
  pending: { label: 'Ожидает', variant: 'default' },
  sent: { label: 'Отправлен', variant: 'info' },
  in_progress: { label: 'В работе', variant: 'info' },
  try_in: { label: 'Примерка', variant: 'warning' },
  adjustment: { label: 'Правка', variant: 'warning' },
  ready: { label: 'Готово', variant: 'success' },
  delivered: { label: 'Выдано', variant: 'gold' },
  remake: { label: 'Remake', variant: 'error' },
  delayed: { label: 'Просрочено', variant: 'error' },
  cancelled: { label: 'Отменено', variant: 'default' },
}

const STATUS_VARIANT: Record<string, string> = {
  pending: 'default', sent: 'info', in_progress: 'info', try_in: 'warning',
  adjustment: 'warning', ready: 'success', delivered: 'gold', remake: 'error',
  delayed: 'error', cancelled: 'default',
}

const PIPELINE_NEXT: Record<string, { status: string; label: string }> = {
  pending: { status: 'sent', label: 'Отправлен' },
  sent: { status: 'in_progress', label: 'В работе' },
  in_progress: { status: 'try_in', label: 'Примерка' },
  try_in: { status: 'adjustment', label: 'Правка' },
  adjustment: { status: 'ready', label: 'Готово' },
  ready: { status: 'delivered', label: 'Выдано' },
}

const ACTIVE_STATUSES = ['pending', 'sent', 'in_progress', 'try_in', 'adjustment', 'remake', 'delayed']
const COMPLETED_STATUSES = ['delivered', 'cancelled']

const LAB_TYPES = [
  { value: 'crown', label: 'Коронка' }, { value: 'bridge', label: 'Мост' },
  { value: 'veneer', label: 'Винир' }, { value: 'implant', label: 'Имплант' },
  { value: 'denture', label: 'Протез' }, { value: 'nightguard', label: 'Капа' },
  { value: 'wax', label: 'Wax-Up' }, { value: 'other', label: 'Другое' },
]
const MATERIALS = [
  { value: 'ceramic', label: 'Керамика' }, { value: 'zirconia', label: 'Диоксид циркония' },
  { value: 'metal_ceramic', label: 'Металлокерамика' }, { value: 'composite', label: 'Композит' },
  { value: 'pmma', label: 'PMMA' },
]
const EMPTY_FORM = { patientId: '', patientName: '', doctorId: '', labType: 'crown', material: 'zirconia', toothNumber: '', shade: '', dueDate: '', notes: '', status: 'pending' }
const TABS = [
  { id: 'active', label: 'Активные', icon: <Clock size={14} /> }, { id: 'ready', label: 'Готовые', icon: <CheckCircle size={14} /> },
  { id: 'completed', label: 'Завершённые', icon: <Package size={14} /> }, { id: 'waxup', label: 'Wax-Up / Smile Design', icon: <FlaskConical size={14} /> },
]
interface OutletContext { clinic: Clinic & { id: string }; user: UserType; roleInfo?: RoleInfo }
function escapeHtml(str: string): string { if (!str) return ''; return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;') }
function isWaxUpOrder(order: LabOrder & { labType?: string }): boolean { const type = (order.labType || '').toLowerCase(); const notes = order.notes || ''; return type.includes('wax') || /wax-up/i.test(notes) }
function printWorkOrder(order: Partial<LabOrder>): void {
  const labType = order.labType || order.type; const labTypeLabel = LAB_TYPES.find(t => t.value === labType)?.label || labType; const materialLabel = MATERIALS.find(m => m.value === order.material)?.label || order.material
  const printWindow = window.open('', '_blank'); printWindow!.document.write(`<!DOCTYPE html><html><head><title>Заказ-наряд №${escapeHtml(order.id?.slice(-6) || 'NEW')}</title><style>body{font-family:Arial,sans-serif;padding:40px;color:#333}.header{text-align:center;border-bottom:2px solid #C9A96E;padding-bottom:20px;margin-bottom:30px}.title{font-size:24px;font-weight:bold;color:#C9A96E;margin-bottom:10px}.subtitle{font-size:14px;color:#666}.section{margin-bottom:25px}.section-title{font-size:16px;font-weight:bold;color:#0D1B2E;border-bottom:1px solid #ddd;padding-bottom:8px;margin-bottom:12px}.row{display:flex;justify-content:space-between;margin-bottom:8px}.label{color:#666;font-size:13px}.value{font-weight:600;color:#333;font-size:14px}.highlight{color:#C9A96E}.footer{margin-top:40px;border-top:1px solid #ddd;padding-top:20px;font-size:12px;color:#999;text-align:center}.stamp{margin-top:30px;display:flex;justify-content:space-between}.stamp-box{border:1px solid #333;padding:15px 30px;text-align:center}@media print{body{padding:20px}.no-print{display:none}}</style></head><body><div class="header"><div class="title">ЗАКАЗ-НАРЯД</div><div class="subtitle">Стоматологическая лаборатория DentVision</div></div><div class="section"><div class="section-title">Общая информация</div><div class="row"><span class="label">№ заказа:</span><span class="value highlight">${escapeHtml(order.id?.slice(-6) || 'NEW')}</span></div><div class="row"><span class="label">Дата создания:</span><span class="value">${escapeHtml(fd(order.createdAt || today()))}</span></div><div class="row"><span class="label">Срок готовности:</span><span class="value highlight">${escapeHtml(fd(order.dueDate || ''))}</span></div><div class="row"><span class="label">Статус:</span><span class="value">${escapeHtml(STATUS_CFG[order.status || '']?.label || order.status || '')}</span></div></div><div class="section"><div class="section-title">Пациент</div><div class="row"><span class="label">ФИО:</span><span class="value">${escapeHtml(order.patientName || '')}</span></div></div><div class="section"><div class="section-title">Параметры работы</div><div class="row"><span class="label">Тип работы:</span><span class="value highlight">${escapeHtml(labTypeLabel || '')}</span></div><div class="row"><span class="label">Материал:</span><span class="value highlight">${escapeHtml(materialLabel || '')}</span></div>${order.toothNumber ? `<div class="row"><span class="label">Зуб:</span><span class="value">${escapeHtml(String(order.toothNumber))}</span></div>` : ''}${order.shade ? `<div class="row"><span class="label">Цвет (Shade):</span><span class="value">${escapeHtml(order.shade)}</span></div>` : ''}</div>${order.notes ? `<div class="section"><div class="section-title">Комментарии</div><div style="background:#f9f9f9;padding:15px;border-radius:8px;font-size:13px;line-height:1.5">${escapeHtml(order.notes)}</div></div>` : ''}<div class="stamp"><div class="stamp-box">Врач<br>_____________</div><div class="stamp-box">Техник<br>_____________</div><div class="stamp-box">Пациент<br>_____________</div></div><div class="footer">DentVision Lab | Распечатано: ${new Date().toLocaleString('ru-RU')}</div><button class="no-print" onclick="window.print()" style="margin-top:20px;padding:10px 30px;background:#C9A96E;color:white;border:none;border-radius:8px;cursor:pointer;font-size:14px">Печать</button><button class="no-print" onclick="window.close()" style="margin-top:20px;margin-left:10px;padding:10px 30px;background:#666;color:white;border:none;border-radius:8px;cursor:pointer;font-size:14px">Закрыть</button><script>setTimeout(()=>window.print(),500)</script></body></html>`); printWindow!.document.close()
}
const stagger = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.03 } } }
const fadeUp = { hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } }

export default function Lab() {
  const { clinic, user } = useOutletContext<OutletContext>()
  const { permissions, activeWorkspace } = useAuth()
  const granted = new Set(permissions || [])
  const can = (...keys: string[]) => granted.has('*') || keys.some((key) => granted.has(key))
  const canCreateOrder = can('patient.read', 'patients.read') && can('appointment.write', 'appointments.write') && can('lab.write')
  const canUpdateStatus = can('lab.write')
  const canDeleteOrder = can('appointment.write', 'appointments.write')
  const canAssignPartnerLab = can('appointment.write', 'appointments.write') && can('lab.write')
  const canPayLabPartner = can('billing.manage')
  const [searchParams, setSearchParams] = useSearchParams()
  const ecosystemContext = useEcosystemUrlContext()
  const { labOrders, upsertLabOrder, patients, doctors } = useDataQuery(clinic?.id)
  const queryClient = useQueryClient(); const { showToast } = useToast()
  const [activeTab, setActiveTab] = useState('active'); const [modalOpen, setModalOpen] = useState(false); const [editOrder, setEditOrder] = useState<LabOrder | null>(null)
  const [form, setForm] = useState(EMPTY_FORM); const [submitting, setSubmitting] = useState(false); const [deleteOrderId, setDeleteOrderId] = useState<string | null>(null)
  const [transferOrder, setTransferOrder] = useState<LabOrder | null>(null)
  const [selectedPartnerServiceId, setSelectedPartnerServiceId] = useState('')
  const [transferring, setTransferring] = useState(false)
  const [remakeOrder, setRemakeOrder] = useState<LabOrder | null>(null)
  const [remakeReason, setRemakeReason] = useState('')
  const [requestingRemake, setRequestingRemake] = useState(false)
  const [acceptanceOrder, setAcceptanceOrder] = useState<LabOrder | null>(null)
  const [acceptanceNote, setAcceptanceNote] = useState('')
  const [acceptingOrder, setAcceptingOrder] = useState(false)
  const [labPayment, setLabPayment] = useState<any>(null)
  const [labPaymentOrderId, setLabPaymentOrderId] = useState<string | null>(null)
  const [creatingLabPayment, setCreatingLabPayment] = useState(false)
  const clinicOrganizationId = activeWorkspace?.organizationId || ecosystemContext.organizationId || ''
  const transferBranchId = (transferOrder as any)?.branchId || ecosystemContext.branchId || activeWorkspace?.branchId || ''
  const dentalLabPartnerAssignmentsQuery = useQuery({
    queryKey: ['clinic-dental-lab-network-assignment', clinicOrganizationId, transferBranchId],
    queryFn: () => api.getPartnerReferralAssignmentOptions(clinicOrganizationId, transferBranchId),
    enabled: Boolean(transferOrder && clinicOrganizationId && transferBranchId),
    staleTime: 30_000,
  })
  const dentalLabAssignmentChoices = useMemo(() => (
    (dentalLabPartnerAssignmentsQuery.data || [])
      .filter((partner: any) => partner.partner?.type === 'DENTAL_LAB')
      .flatMap((partner: any) => (partner.locations || []).flatMap((location: any) => (
        (location.services || []).filter((service: any) => service.vertical === 'DENTAL_LAB_SERVICE').map((service: any) => ({
          value: String(service.mappingId), partner, location, service,
          label: `${partner.partner.name} · ${location.locationName}${location.city ? ' — ' + location.city : ''} · ${service.name}${service.priceMinor == null ? '' : ' · ' + (Number(service.priceMinor) / 100).toLocaleString('ru-RU') + ' ₸'}`,
        }))
      )))
  ), [dentalLabPartnerAssignmentsQuery.data])
  const selectedDentalLabAssignment = dentalLabAssignmentChoices.find(
    (choice: any) => choice.value === selectedPartnerServiceId,
  ) || null

  useEffect(() => {
    const patientId = ecosystemContext.patientId
    if (!canCreateOrder || !patientId || modalOpen || editOrder) return
    const patient = patients.find(p => p.id === patientId)
    if (!patient) return
    setEditOrder(null); setForm({ ...EMPTY_FORM, patientId, patientName: patient.name, doctorId: user?.id || '' }); setModalOpen(true)
    setSearchParams({}, { replace: true })
  }, [canCreateOrder, ecosystemContext.patientId, patients, user?.id, modalOpen, editOrder, setSearchParams])

  const contextLink = (path: string) => withEcosystemContext(path, ecosystemContext)
  const byStatus = (statuses: string[]) => labOrders.filter(o => statuses.includes(o.status))
  const active = byStatus(ACTIVE_STATUSES); const ready = byStatus(['ready']); const completed = byStatus(COMPLETED_STATUSES); const delayed = byStatus(['delayed']); const waxupOrders = labOrders.filter(isWaxUpOrder)
  const patientOptions = [{ value: '', label: '— Выберите пациента —' }, ...patients.map(p => ({ value: p.id, label: p.name }))]
  const doctorOptions = [{ value: '', label: '— Выберите врача —' }, ...doctors.map(d => ({ value: d.id, label: d.name }))]
  const openNew = () => { setEditOrder(null); setForm({ ...EMPTY_FORM, patientId: ecosystemContext.patientId || '', patientName: patients.find(p => p.id === ecosystemContext.patientId)?.name || '', doctorId: user?.id || '' }); setModalOpen(true) }
  const openEdit = (o: LabOrder) => {
    if ((o as any).laboratoryId) { showToast('Заказ уже передан партнёрской лаборатории и доступен только для просмотра.', 'info'); return }
    setEditOrder(o)
    setForm({ patientId: o.patientId || '', patientName: (o as any).patientName || '', doctorId: (o as any).doctorId || '', labType: (o as any).labType || 'crown', material: (o as any).material || 'zirconia', toothNumber: (o as any).toothNumber || '', shade: (o as any).shade || '', dueDate: o.dueDate || '', notes: o.notes || '', status: o.status || 'pending' })
    setModalOpen(true)
  }
  const openTransfer = (order: LabOrder) => { setTransferOrder(order); setSelectedPartnerServiceId('') }
  const submitTransfer = async () => {
    const choice = selectedDentalLabAssignment as any
    const laboratoryId = choice?.partner?.partner?.legacyId
    if (!transferOrder || !laboratoryId || !choice || transferring) return
    setTransferring(true)
    try {
      await assignClinicLabOrder(transferOrder.id, laboratoryId, choice.service.serviceId, {
        partnerConnectionId: choice.partner.connectionId,
        partnerWorkLocationId: choice.location.locationId,
        partnerServiceMappingId: choice.service.mappingId,
      })
      await queryClient.invalidateQueries({ queryKey: [...queryKeys.labOrders, clinic?.id] })
      showToast('Заказ передан лаборатории по подтверждённому договору', 'success')
      setTransferOrder(null)
      setSelectedPartnerServiceId('')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Не удалось передать заказ', 'error')
    } finally {
      setTransferring(false)
    }
  }
  const submitRemakeRequest = async () => {
    if (!remakeOrder || requestingRemake) return
    const reason = remakeReason.trim()
    if (reason.length < 5) { showToast('Укажите причину переделки (минимум 5 символов)', 'warning'); return }
    setRequestingRemake(true)
    try {
      await api.requestLabOrderRemake(remakeOrder.id, reason)
      await queryClient.invalidateQueries({ queryKey: [...queryKeys.labOrders, clinic?.id] })
      showToast('Запрос на переделку отправлен лаборатории', 'success')
      setRemakeOrder(null)
      setRemakeReason('')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Не удалось отправить запрос на переделку', 'error')
    } finally { setRequestingRemake(false) }
  }
  const submitClinicAcceptance = async () => {
    if (!acceptanceOrder || acceptingOrder) return
    setAcceptingOrder(true)
    try {
      await api.acceptLabOrderDelivery(acceptanceOrder.id, acceptanceNote)
      await queryClient.invalidateQueries({ queryKey: [...queryKeys.labOrders, clinic?.id] })
      showToast('Клиническая приёмка заказа подтверждена', 'success')
      setAcceptanceOrder(null)
      setAcceptanceNote('')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Не удалось подтвердить приёмку', 'error')
    } finally {
      setAcceptingOrder(false)
    }
  }
  const beginLabPartnerPayment = async (order: LabOrder & { servicePriceSnapshot?: number | null; serviceName?: string | null; invoice?: { id: string; invoiceNumber: string; amountMinor: string; status: string; paymentId?: string | null } | null }) => {
    if (!canPayLabPartner || creatingLabPayment) return
    const invoice = order.invoice
    const amountMinor = invoice ? BigInt(invoice.amountMinor) : 0n
    const amount = Number(amountMinor) / 100
    if (!invoice || invoice.status !== 'issued' || invoice.paymentId || amountMinor <= 0n || order.status !== 'delivered' || (order as any).clinicAcceptance?.status !== 'accepted') {
      showToast('Оплата доступна только после подтверждения клиникой приёмки последней поставки и по действующему счёту лаборатории.', 'warning')
      return
    }
    setCreatingLabPayment(true)
    try {
      const payment = await api.createPayment({
        amountMinor: amountMinor.toString(),
        invoiceId: invoice.id,
        domain: 'dental_lab',
        refType: 'dental_lab_order',
        refId: order.id,
        meta: { title: order.serviceName || 'Зуботехнический заказ' },
      })
      const qr = extractPaymentQrUrl(payment) || payment?.qr || payment?.qrUrl || null
      setLabPayment({ ...payment, qr, title: order.serviceName || 'Зуботехнический заказ', price: amount })
      setLabPaymentOrderId(order.id)
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Не удалось создать оплату зуботехнического заказа', 'error')
    } finally { setCreatingLabPayment(false) }
  }

  const confirmLabPartnerPayment = async () => {
    if (!labPayment?.id) return
    setCreatingLabPayment(true)
    try {
      const result = await api.confirmPayment(labPayment.id)
      if (result?.status === 'paid' || result?.settled || result?.alreadyPaid) {
        setLabPayment(null)
        setLabPaymentOrderId(null)
        await queryClient.invalidateQueries({ queryKey: [...queryKeys.labOrders, clinic?.id] })
        showToast('Оплата лаборатории подтверждена и отражена в Finance Core', 'success')
      } else {
        showToast('Платёж ещё не подтверждён провайдером', 'info')
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Не удалось подтвердить оплату', 'error')
    } finally { setCreatingLabPayment(false) }
  }
  const handlePatientSelect = (patientId: string) => { const patient = patients.find(p => p.id === patientId); setForm({ ...form, patientId, patientName: patient?.name || form.patientName }) }
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (submitting) return
    if (editOrder && (editOrder as any).laboratoryId) { showToast('Переданный заказ нельзя редактировать из клиники.', 'warning'); return }
    if ((!form.patientId && !form.patientName) || !form.dueDate) { showToast('Укажите пациента и срок готовности', 'warning'); return }
    setSubmitting(true)
    try {
      const newOrder = { ...form, ...(editOrder ? { id: editOrder.id } : {}), clinicId: clinic?.id, status: (editOrder?.status || 'pending') as LabOrderStatus }
      const savedOrder = await upsertLabOrder(newOrder as LabOrder)
      showToast(editOrder ? 'Заказ обновлён' : 'Заказ создан', 'success')
      if ((form.labType === 'crown' || form.labType === 'bridge') && form.material) {
        const savedData = savedOrder?.data || savedOrder
        printWorkOrder({ ...newOrder, ...(savedData && typeof savedData === 'object' ? savedData : {}) } as LabOrder)
      }
      setModalOpen(false)
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : ''
      if (code === 'LAB_ORDER_BRANCH_REQUIRED') {
        showToast('Выберите филиал в переключателе рабочего пространства перед созданием заказа.', 'warning')
      } else {
        showToast(error instanceof Error ? error.message : 'Не удалось сохранить заказ', 'error')
      }
    } finally { setSubmitting(false) }
  }
  const changeStatus = async (order: LabOrder, newStatus: string) => { await api.updateLabOrderStatus(order.id, newStatus); await queryClient.invalidateQueries({ queryKey: [...queryKeys.labOrders, clinic?.id] }); showToast(`Статус изменён: ${STATUS_CFG[newStatus]?.label}`, 'success') }
  const displayOrders = activeTab === 'active' ? active : activeTab === 'ready' ? ready : activeTab === 'completed' ? completed : []

  const renderOrderCard = (order: LabOrder & { labType?: string; material?: string; toothNumber?: string; shade?: string; patientName?: string; price?: number | null; serviceName?: string | null; servicePriceSnapshot?: number | null }) => {
    const partnerAssigned = Boolean((order as any).laboratoryId)
    const remakeRequest = (order as any).remakeRequest as { status?: string; reason?: string; responseNote?: string | null } | null
    const clinicAcceptance = (order as any).clinicAcceptance as { status?: string; acceptedAt?: string; note?: string | null; shipmentId?: string } | null
    const clinicAcceptanceHistory = ((order as any).clinicAcceptanceHistory || []) as Array<{ status?: string; acceptedAt?: string; note?: string | null; shipmentId?: string }>
    const labInvoice = (order as any).invoice as { id: string; invoiceNumber: string; amountMinor: string; status: string; paymentId?: string | null; issuedAt?: string } | null
    const isOverdue = order.dueDate && new Date(order.dueDate) < new Date() && order.status !== 'delivered'; const labTypeLabel = LAB_TYPES.find(t => t.value === order.labType)?.label || order.labType; const materialLabel = MATERIALS.find(m => m.value === order.material)?.label || order.material; const nextStep = PIPELINE_NEXT[order.status]
    return <motion.div key={order.id} variants={fadeUp}><Card padding="none" className="overflow-hidden"><div className="p-4"><div className="flex items-start justify-between mb-3"><div>{order.patientId ? <Link to={contextLink(`/crm/patients?patient=${order.patientId}`)} className="inline-flex min-h-10 items-center text-sm font-bold text-txt-primary hover:text-dv-gold transition-colors">{order.patientName}</Link> : <p className="text-sm font-bold text-txt-primary">{order.patientName}</p>}<p className="text-xs text-txt-muted mt-0.5">Создан {fd(order.createdAt || today())}</p></div><Badge variant={STATUS_VARIANT[order.status] as any || 'default'} size="sm">{STATUS_CFG[order.status]?.label || order.status}</Badge></div><div className="space-y-1.5 text-xs text-txt-secondary mb-3"><div className="flex justify-between"><span className="text-txt-muted">Тип:</span><span className="font-semibold text-txt-primary">{labTypeLabel}</span></div><div className="flex justify-between"><span className="text-txt-muted">Материал:</span><span className="font-semibold text-txt-primary">{materialLabel}</span></div>{order.toothNumber && <div className="flex justify-between"><span className="text-txt-muted">Зуб:</span><span className="font-semibold text-txt-primary">{order.toothNumber}</span></div>}{order.shade && <div className="flex justify-between"><span className="text-txt-muted">Цвет:</span><span className="font-semibold text-dv-gold">{order.shade}</span></div>}{order.dueDate && <div className="flex justify-between"><span className="text-txt-muted">Срок:</span><span className={cn('font-semibold', isOverdue ? 'text-error' : 'text-txt-secondary')}>{isOverdue ? '!!! ' : ''}{fd(order.dueDate)}</span></div>}</div>{order.notes && <div className="p-2.5 text-xs text-txt-muted rounded-lg bg-white/[0.02] border border-bdr-subtle mb-3">{order.notes}</div>}{partnerAssigned && <div className="mb-3 space-y-2 rounded-lg border border-bdr-subtle bg-white/[0.02] p-2.5 text-xs text-txt-secondary"><p>Передан зуботехническому партнёру. Производственный статус и QC ведёт лаборатория. Клиника сохраняет просмотр и может запросить переделку после доставки.</p>{(order as any).serviceName ? <div className="border-t border-bdr-subtle pt-2 font-medium text-txt-primary">{(order as any).serviceName} · {Number(order.servicePriceSnapshot ?? order.price ?? 0).toLocaleString('ru-RU')} ₸</div> : null}{labInvoice && <div className="rounded-md border border-bdr-subtle bg-surface-2 p-2"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-txt-primary">Счёт {labInvoice.invoiceNumber}</span><span>{labInvoice.status === 'paid' ? 'Оплачен' : labInvoice.status === 'issued' ? 'Ожидает оплаты' : labInvoice.status}</span></div><p className="mt-1">{(Number(BigInt(labInvoice.amountMinor)) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₸</p></div>}{(order as any).payment?.status === 'paid' && <p className="rounded-md bg-success/10 p-2 text-success">Оплата подтверждена · Finance Core</p>}{order.status === 'delivered' && canPayLabPartner && clinicAcceptance?.status === 'accepted' && labInvoice?.status === 'issued' && !labInvoice.paymentId && (order as any).payment?.status !== 'paid' && <Button variant="primary" size="sm" className="min-h-10 w-full" loading={creatingLabPayment && labPaymentOrderId === order.id} onClick={() => beginLabPartnerPayment(order as any)}>Оплатить счёт {labInvoice.invoiceNumber} · {(Number(BigInt(labInvoice.amountMinor)) / 100).toLocaleString('ru-RU')} ₸</Button>}{order.status === 'delivered' && canPayLabPartner && labInvoice?.status === 'issued' && clinicAcceptance?.status !== 'accepted' && <p className="rounded-md bg-warning/10 p-2 text-warning">Подтвердите клиническую приёмку последней поставки, чтобы оплатить счёт.</p>}{order.status === 'delivered' && canPayLabPartner && !labInvoice && <p className="rounded-md bg-surface-2 p-2 text-txt-muted">Ожидается официальный счёт от зуботехнической лаборатории.</p>}{labPaymentOrderId === order.id && labPayment && <PaymentQrPanel payment={labPayment} title={labPayment.title || 'Оплата зуботехнической работы'} amount={labPayment.price} busy={creatingLabPayment} onConfirm={confirmLabPartnerPayment} onCancel={() => { setLabPayment(null); setLabPaymentOrderId(null) }} hint="Платёж будет отнесён к этому заказу и проведён через партнёрский финансовый ledger." className="mt-2" />}{remakeRequest?.status === 'requested' && <p className="rounded-md bg-warning/10 p-2 text-warning">Запрос переделки ожидает решения лаборатории: {remakeRequest.reason}</p>}{remakeRequest?.status === 'rejected' && <p className="rounded-md bg-surface-2 p-2">Предыдущий запрос отклонён: {remakeRequest.responseNote || 'без комментария'}</p>}{clinicAcceptance?.status === 'accepted' && <div className="rounded-md border border-success/20 bg-success/5 p-2"><p className="font-semibold text-success">Клиника подтвердила приём работы</p>{clinicAcceptance.acceptedAt && <p className="mt-0.5 text-txt-muted">{fd(clinicAcceptance.acceptedAt)}</p>}{clinicAcceptance.note && <p className="mt-1 text-txt-secondary">Комментарий: {clinicAcceptance.note}</p>}</div>}{clinicAcceptanceHistory.length > 0 && <details className="rounded-md border border-bdr-subtle bg-surface-2 p-2"><summary className="cursor-pointer font-semibold text-txt-primary">Предыдущие приёмки: {clinicAcceptanceHistory.length}</summary><div className="mt-2 space-y-2">{clinicAcceptanceHistory.map((entry, index) => <div key={entry.shipmentId || String(index)} className="border-t border-bdr-subtle pt-2"><p className="text-txt-muted">{entry.acceptedAt ? fd(entry.acceptedAt) : 'Дата не указана'}</p>{entry.note && <p className="mt-1 text-txt-secondary">Комментарий: {entry.note}</p>}</div>)}</div></details>}{order.status === 'delivered' && canUpdateStatus && remakeRequest?.status !== 'requested' && clinicAcceptance?.status !== 'accepted' && <Button variant="primary" size="sm" className="min-h-10 w-full" onClick={() => { setAcceptanceOrder(order); setAcceptanceNote('') }}>Подтвердить клиническую приёмку</Button>}{order.status === 'delivered' && canUpdateStatus && remakeRequest?.status !== 'requested' && <Button variant="outline" size="sm" className="min-h-10 w-full" onClick={() => { setRemakeOrder(order); setRemakeReason('') }}>Запросить переделку</Button>}</div>}<div className="flex gap-1.5 flex-wrap">{!partnerAssigned && canUpdateStatus && nextStep && <Button variant="primary" size="sm" className="min-h-10" onClick={() => changeStatus(order, nextStep.status)}>{nextStep.label}</Button>}{!partnerAssigned && canUpdateStatus && !['remake', 'cancelled', 'delivered'].includes(order.status) && <Button variant="outline" size="sm" className="min-h-10" onClick={() => changeStatus(order, 'remake')}>Remake</Button>}{!partnerAssigned && canAssignPartnerLab && order.status === 'pending' && <Button variant="primary" size="sm" className="min-h-10 min-w-0 max-w-full whitespace-normal break-words text-left leading-tight" onClick={() => openTransfer(order)}>Передать в зуботехническую лабораторию</Button>}{!partnerAssigned && canCreateOrder && <Button variant="ghost" size="sm" className="min-h-10" icon={<Edit size={14} />} onClick={() => openEdit(order)}>Изменить</Button>}<Button variant="outline" size="sm" className="min-h-10" icon={<Printer size={14} />} onClick={() => printWorkOrder(order)}>Печать</Button>{!partnerAssigned && canUpdateStatus && ['pending', 'sent', 'in_progress'].includes(order.status) && <Button variant="danger" size="sm" className="min-h-10" icon={<AlertTriangle size={14} />} onClick={() => changeStatus(order, 'delayed')}>Просрочено</Button>}{!partnerAssigned && canDeleteOrder && <Button variant="ghost" size="sm" className="min-h-10 text-error/70 hover:text-error" icon={<Trash2 size={14} />} onClick={() => setDeleteOrderId(order.id)}>Удалить</Button>}</div></div></Card></motion.div>
  }

  return <div className="dv-page py-4 md:py-6 max-w-full overflow-x-hidden"><PageHeader title="Лаборатория" subtitle="Управление лабораторными заказами" icon={<FlaskConical size={20} />} actions={canCreateOrder ? <Button icon={<Plus size={16} />} onClick={openNew} className="min-h-11">Новый заказ</Button> : undefined} />
    <motion.div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5" variants={stagger} initial="hidden" animate="show">{[{ label: 'Активные', value: active.length, variant: 'info' }, { label: 'Готово', value: ready.length, variant: 'success' }, { label: 'Завершено', value: completed.length, variant: 'gold' }, { label: 'Просрочено', value: delayed.length, variant: 'error' }].map((s, i) => <motion.div key={i} variants={fadeUp}><Card padding="md" className="text-center"><p className={cn('text-3xl font-bold', s.variant === 'error' ? 'text-error' : s.variant === 'success' ? 'text-success' : s.variant === 'gold' ? 'text-dv-gold' : 'text-info')}>{s.value}</p><p className="text-xs text-txt-muted mt-1">{s.label}</p></Card></motion.div>)}</motion.div>
    <Tabs tabs={TABS} active={activeTab} onChange={setActiveTab} className="mb-5" />
    {activeTab === 'waxup' ? <Card padding="lg"><p className="text-sm font-bold text-txt-primary mb-4">Цифровой Wax-Up / Smile Design</p><label className="flex flex-col items-center justify-center p-10 border-2 border-dashed border-bdr rounded-xl cursor-pointer text-txt-secondary text-sm hover:border-dv-gold/40 hover:text-dv-gold transition-all mb-5"><input type="file" className="hidden" accept=".stl,.obj,.dcm,.png,.jpg" multiple onChange={() => showToast('Файл загружен для Wax-Up', 'success')} /><FlaskConical size={40} className="mb-3 text-txt-muted" /><p className="font-semibold text-txt-secondary mb-1">Загрузить файлы для Wax-Up</p><p className="text-xs text-txt-muted">Форматы: STL, OBJ, DICOM, PNG, JPG</p></label>{waxupOrders.length === 0 ? <EmptyState icon={<FlaskConical size={32} />} title="Нет Wax-Up заказов" description="Создайте заказ с типом Wax-Up или укажите wax-up в комментарии" /> : <motion.div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" variants={stagger} initial="hidden" animate="show">{waxupOrders.map(order => renderOrderCard(order as any))}</motion.div>}</Card> : displayOrders.length === 0 ? <EmptyState icon={<FlaskConical size={32} />} title={`Нет ${activeTab === 'active' ? 'активных' : activeTab === 'ready' ? 'готовых' : 'завершённых'} заказов`} description={activeTab === 'active' ? 'Нажмите «+ Новый заказ» для создания' : undefined} /> : <motion.div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" variants={stagger} initial="hidden" animate="show">{displayOrders.map(order => renderOrderCard(order as any))}</motion.div>}
    <Modal open={modalOpen} onClose={() => { setModalOpen(false); if (searchParams.toString()) setSearchParams({}, { replace: true }) }} title={editOrder ? 'Редактировать заказ' : 'Новый лабораторный заказ'} size="md"><form onSubmit={handleSubmit} className="space-y-4"><Select label="Пациент" className="min-h-11" value={form.patientId} onChange={e => handlePatientSelect(e.target.value)} options={patientOptions} />{form.patientId ? <p className="text-xs text-txt-muted -mt-2">{form.patientName}</p> : <Input label="Пациента нет в базе — впишите ФИО" className="min-h-11" value={form.patientName} onChange={e => setForm({ ...form, patientName: e.target.value })} placeholder="ФИО пациента" />}<Select label="Врач" className="min-h-11" value={form.doctorId} onChange={e => setForm({ ...form, doctorId: e.target.value })} options={doctorOptions} /><div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><Select label="Тип работы" value={form.labType} className="min-h-11" onChange={e => setForm({ ...form, labType: e.target.value })} options={LAB_TYPES} required /><Select label="Материал" value={form.material} className="min-h-11" onChange={e => setForm({ ...form, material: e.target.value })} options={MATERIALS} required /></div><div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><Input label="Номер зуба" value={form.toothNumber} className="min-h-11" onChange={e => setForm({ ...form, toothNumber: e.target.value })} placeholder="11, 21, 36..." /><Input label="Цвет (Shade)" value={form.shade} className="min-h-11" onChange={e => setForm({ ...form, shade: e.target.value })} placeholder="A1, A2, B1..." /></div><div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><Input label="Срок готовности" type="date" value={form.dueDate} className="min-h-11" onChange={e => setForm({ ...form, dueDate: e.target.value })} required /><div className="flex items-end pb-2 text-xs text-txt-muted">{editOrder ? `Текущий статус: ${STATUS_CFG[editOrder.status]?.label || editOrder.status}` : 'Новый заказ создаётся со статусом «Ожидает».'}</div></div><Input label="Комментарии для техника" value={form.notes} className="min-h-11" onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Особые пожелания, уточнения..." /><div className="flex flex-wrap gap-2 pt-2"><Button type="submit" className="flex-1 min-h-11" disabled={submitting}>{submitting ? 'Сохранение…' : 'Сохранить'}</Button><Button type="button" variant="ghost" onClick={() => setModalOpen(false)} className="min-h-11">Отмена</Button></div></form></Modal>
    <Modal open={!!transferOrder} onClose={() => { if (!transferring) { setTransferOrder(null); setSelectedPartnerServiceId('') } }} title="Передача в зуботехническую лабораторию" size="md">
      <div className="space-y-4">
        <p className="text-sm text-txt-secondary">Передача доступна только лаборатории, с которой клиника подтвердила сотрудничество, и только в пределах согласованной рабочей точки и услуги. Прямые обращения самостоятельных клиентов в лабораторию продолжают работать отдельно.</p>
        {!clinicOrganizationId && <p className="text-xs text-error">Не удалось определить организацию клиники. Откройте заказ из рабочего кабинета клиники.</p>}
        {!transferBranchId && <p className="text-xs text-error">У заказа не определён филиал. Привяжите заказ к филиалу клиники перед передачей.</p>}
        {dentalLabPartnerAssignmentsQuery.isLoading && <p className="text-sm text-txt-muted">Загрузка согласованных зуботехнических партнёров…</p>}
        {dentalLabPartnerAssignmentsQuery.isError && <p className="text-sm text-error">Не удалось загрузить согласованные варианты передачи. Повторите попытку.</p>}
        {!dentalLabPartnerAssignmentsQuery.isLoading && !dentalLabPartnerAssignmentsQuery.isError && dentalLabAssignmentChoices.length === 0 && transferBranchId && <p className="text-sm text-txt-muted">Для этого филиала нет активной связи с зуботехнической лабораторией или согласованная рабочая точка не публикует услуги.</p>}
        {dentalLabAssignmentChoices.length > 0 && <Select label="Партнёр · рабочая точка · услуга *" value={selectedPartnerServiceId} onChange={event => setSelectedPartnerServiceId(event.target.value)} options={[{ value: '', label: '— Выберите согласованную услугу —' }, ...dentalLabAssignmentChoices.map((choice: any) => ({ value: choice.value, label: choice.label }))]} />}
        {selectedDentalLabAssignment && <div className="rounded-lg border border-bdr-subtle bg-surface-2 p-3 text-xs text-txt-secondary">
          <p className="font-semibold text-txt-primary">{(selectedDentalLabAssignment as any).partner.partner.name} · {(selectedDentalLabAssignment as any).location.locationName}</p>
          <p className="mt-1">Услуга: {(selectedDentalLabAssignment as any).service.name}</p>
          <p className="mt-1">Цена: {(selectedDentalLabAssignment as any).service.priceMinor == null ? 'по согласованию' : (Number((selectedDentalLabAssignment as any).service.priceMinor) / 100).toLocaleString('ru-RU') + ' ₸'}</p>
          {(selectedDentalLabAssignment as any).service.agreementVersion ? <p className="mt-1">Договор: версия {(selectedDentalLabAssignment as any).service.agreementVersion}</p> : null}
          <p className="mt-2 text-txt-muted">Сумма и версия условий сохраняются в заказе; изменение прайса не меняет уже переданную работу.</p>
        </div>}
        <div className="flex gap-2 pt-2">
          <Button className="flex-1 min-h-11" disabled={!selectedDentalLabAssignment || transferring || dentalLabPartnerAssignmentsQuery.isLoading} onClick={submitTransfer}>{transferring ? 'Передача…' : 'Передать заказ'}</Button>
          <Button type="button" variant="ghost" className="min-h-11" disabled={transferring} onClick={() => { setTransferOrder(null); setSelectedPartnerServiceId('') }}>Отмена</Button>
        </div>
      </div>
    </Modal>
    <Modal open={!!acceptanceOrder} onClose={() => { if (!acceptingOrder) { setAcceptanceOrder(null); setAcceptanceNote('') } }} title="Подтверждение клинической приёмки" size="md">
      <div className="space-y-4">
        <p className="text-sm text-txt-secondary">Подтвердите, что доставленная работа осмотрена в клинике и соответствует согласованным клиническим требованиям. При необходимости оставьте замечание лаборатории.</p>
        <textarea className="min-h-24 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary" value={acceptanceNote} onChange={event => setAcceptanceNote(event.target.value)} maxLength={1000} placeholder="Посадка, краевое прилегание, окклюзия, контактные пункты, оттенок..." />
        <p className="text-xs text-txt-muted">{acceptanceNote.length}/1000. Подтверждение сохранится в истории заказа.</p>
        <div className="flex gap-2">
          <Button className="flex-1 min-h-11" disabled={acceptingOrder} loading={acceptingOrder} onClick={submitClinicAcceptance}>Подтвердить приёмку</Button>
          <Button type="button" variant="ghost" className="min-h-11" disabled={acceptingOrder} onClick={() => { setAcceptanceOrder(null); setAcceptanceNote('') }}>Отмена</Button>
        </div>
      </div>
    </Modal>
    <Modal open={!!remakeOrder} onClose={() => { if (!requestingRemake) { setRemakeOrder(null); setRemakeReason('') } }} title="Запрос переделки у лаборатории" size="md">
      <div className="space-y-4">
        <p className="text-sm text-txt-secondary">Укажите клиническую или техническую причину. Запрос будет направлен той же лаборатории и сохранится в истории заказа.</p>
        <textarea className="min-h-28 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 py-2 text-sm text-txt-primary" value={remakeReason} onChange={event => setRemakeReason(event.target.value)} maxLength={2000} placeholder="Например: нарушение краевого прилегания, окклюзионный контакт, несоответствие оттенка..." />
        <div className="flex gap-2">
          <Button className="flex-1 min-h-11" disabled={requestingRemake || remakeReason.trim().length < 5} loading={requestingRemake} onClick={submitRemakeRequest}>Отправить запрос</Button>
          <Button type="button" variant="ghost" className="min-h-11" disabled={requestingRemake} onClick={() => { setRemakeOrder(null); setRemakeReason('') }}>Отмена</Button>
        </div>
      </div>
    </Modal>
    <ConfirmModal open={!!deleteOrderId} onClose={() => setDeleteOrderId(null)} onConfirm={async () => { if (!deleteOrderId) return; try { await api.deleteLabOrder(deleteOrderId); await queryClient.invalidateQueries({ queryKey: [...queryKeys.labOrders, clinic?.id] }); showToast('Заказ удалён', 'success') } catch { showToast('Не удалось удалить', 'error') } }} title="Удалить заказ лаборатории?" message="Это действие необратимо." confirmLabel="Удалить" />
  </div>
}