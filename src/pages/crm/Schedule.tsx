import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams, useOutletContext } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Calendar, ChevronLeft, ChevronRight, Plus, Trash2, CheckCircle, XCircle,
  Clock, Search, ListOrdered, GripVertical, DollarSign, X, ArrowRight, User as UserIcon, Stethoscope,
  WifiOff, CloudOff, Printer, ClipboardCheck, Globe, Wallet, Loader2,
} from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useDataQuery } from '@/queries/useDataQuery'
import { useClinicPriceList } from '@/queries/priceList.query'
import { snapDuration } from '@/lib/clinicPrices'
import { queryKeys } from '@/queries/keys'
import * as api from '@/utils/api'
import {
  assertQueueableAppointmentChange,
  cacheDayAppointments,
  enqueueAppointmentDelete,
  enqueueAppointmentUpsert,
  flushSyncQueue,
  getSyncQueue,
  isLikelyOffline,
  readCachedDayAppointments,
  startSyncQueueListener,
  type SyncQueueContext,
} from '@/lib/syncQueue'
import { useAuth, canAcceptPayment } from '@/store/auth.store'
import { useIam } from '@/iam/useIam'
import { cn, today } from '@/lib/utils'
import { isValidIin } from '@/lib/iin'
import { Button } from '@/components/ui/ds/Button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/ds/Card'
import { Input, Select } from '@/components/ui/ds/Input'
import { DatePicker } from '@/components/ui/ds/DatePicker'
import { Badge, StatusBadge } from '@/components/ui/ds/Badge'
import { Modal, ConfirmModal } from '@/components/ui/ds/Modal'
import { Tabs } from '@/components/ui/ds/Misc'
import { EmptyState } from '@/components/ui/ds/EmptyState'
import type { Clinic, User as UserType, RoleInfo } from '@/types'
import { PageHeader, StatCard, type StatTone } from '@/components/ui/ds/StatCard'
import { WorkspaceRoleStart } from '@/components/workspaces/WorkspaceRoleStart'
import WorkflowCoachCard from '@/components/onboarding/WorkflowCoachCard'
import { Avatar } from '@/components/ui/ds/Avatar'
import { T, APPOINTMENT_STATUS, HOURS, ALL_SERVICES, PAY_METHODS, gid, DENTAL_ICD10, UPPER, LOWER, TOOTH_NAMES } from '@/utils/constants'
import { tg } from '@/utils/constants'
import { AcceptPaymentModal, type AcceptPaymentPayload } from '@/components/crm/AcceptPaymentModal'
import type { Appointment, Patient, WaitingListItem, User, Booking } from '@/types'

const STATUS_CFG: Record<string, { l: string; label: string; dot: string; bg: string }> = APPOINTMENT_STATUS
const WORK_START = '08:00'
const WORK_END = '20:00'
const HOUR_HEIGHT = 64
const MIN_PER_SLOT = 30

const EMPTY_FORM = {
  patientId: '', doctorId: '', service: '', time: '09:00', status: 'scheduled', notes: '', duration: 60,
  diagnosis: '', toothNumber: '', chairId: '',
}
const EMPTY_PATIENT = { name: '', phone: '', email: '', dob: '', gender: '', notes: '', iin: '' }
const EMPTY_WAIT = { patientId: '', patientName: '', patientPhone: '', doctorId: '', preferredDate: '', preferredTime: '', preferredService: '', notes: '' }

function timeToMinutes(t?: string | null): number {
  if (!t) return 0
  const [h, m] = String(t).split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}
function minutesToTop(minutes: number): number { return ((minutes - timeToMinutes(WORK_START)) / MIN_PER_SLOT) * (HOUR_HEIGHT / 2) }
function formatDuration(mins: number): string { if (mins < 60) return `${mins} мин`; const h = Math.floor(mins / 60); const m = mins % 60; return m ? `${h} ч ${m} мин` : `${h} ч` }
function getWeekStart(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00')
  const day = d.getDay()
  d.setDate(d.getDate() - (day === 0 ? 6 : day - 1))
  return d.toISOString().slice(0, 10)
}
function getWeekDates(weekStart: string): string[] {
  const dates: string[] = []
  const d = new Date(weekStart + 'T12:00:00')
  for (let i = 0; i < 7; i++) { dates.push(d.toISOString().slice(0, 10)); d.setDate(d.getDate() + 1) }
  return dates
}
const WEEKDAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

const stagger = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.04 } } }
const fadeUp = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } }

export default function Schedule() {
  const outlet = useOutletContext<{ clinic?: Clinic; user?: UserType; roleInfo?: RoleInfo }>() || {}
  const { user, roleInfo, clinic: authClinic, role, activeWorkspace } = useAuth()
  const iam = useIam()
  // Match Staff / IntelligenceLayout: prefer outlet + auth clinic over JWT claim alone.
  // Appointments API is JWT-scoped (works even with a stale user.clinicId), but
  // getClinicStaff(clinicId) needs the real clinic id — otherwise the grid is empty
  // while Staff still shows the roster.
  const clinicId = outlet.clinic?.id || authClinic?.id || user?.clinicId || ''
  const clinic = clinicId ? { id: clinicId } : null
  const activeClinic = outlet.clinic || authClinic || (clinicId ? { id: clinicId } : null)
  // Offline work is bound to the complete IAM context. A clinic match alone
  // is not sufficient when a user can switch branch/workspace before reconnect.
  const activeSyncContext = useMemo<SyncQueueContext | null>(() => {
    const context = api.getWorkspaceContext()
    const workspaceId = context?.workspaceId || activeWorkspace?.id || ''
    const workspaceBranchId = context
      ? context.branchId
      : activeWorkspace?.branchId ?? null
    const organizationId = context
      ? context.organizationId
      : activeWorkspace?.organizationId ?? null
    const userId = user?.id || ''
    const roleKey = context?.roleKey || activeWorkspace?.roleKey || ''
    if (!clinicId || !workspaceId || !userId || !roleKey) return null
    return { clinicId, organizationId, workspaceId, workspaceBranchId, userId, roleKey }
  }, [
    clinicId,
    user?.id,
    activeWorkspace?.id,
    activeWorkspace?.branchId,
    activeWorkspace?.organizationId,
    activeWorkspace?.roleKey,
  ])
  // Payment: admin / owner (руководитель) only — not doctors
  const canTakePayment = canAcceptPayment(role) || !!roleInfo?.canManageClinicSettings
  const {
    appointments: liveAppointments, patients, doctors: allStaff, waitingList, bookings, receipts,
    upsertAppointment: upsertAppointmentApi, deleteAppointment,
    upsertPatient, upsertReceipt,
    upsertWaitingListItem, deleteWaitingListItem,
    isLoading: crmLoading, isError: crmError, refetchCore,
  } = useDataQuery(clinicId)

  const { services: pricedServices } = useClinicPriceList(clinicId)

  const appointmentServiceId = useCallback((appointment: Appointment): string => {
    if (appointment.serviceId) return appointment.serviceId
    if (appointment.service && pricedServices.some((service) => service.id === appointment.service)) return appointment.service
    return pricedServices.find((service) =>
      service.name === appointment.serviceName || service.name === appointment.service || service.name === appointment.reason
    )?.id || ''
  }, [pricedServices])
  const appointmentServiceLabel = useCallback((appointment: Appointment): string => {
    const catalogService = pricedServices.find((service) =>
      service.id === appointment.serviceId || service.id === appointment.service
    )
    return catalogService?.name || appointment.serviceName || appointment.service || appointment.reason || ''
  }, [pricedServices])


  const queryClient = useQueryClient()
  const chairsQ = useQuery({
    queryKey: [...queryKeys.chairs, clinicId],
    queryFn: () => api.getChairs(clinicId),
    enabled: !!clinicId,
  })
  const chairs = chairsQ.data || []

  // Prefer role=doctor columns; fall back to full roster so schedule still renders.
  const doctors = useMemo(() => {
    const withId = (allStaff || []).filter((d) => d?.id)
    const onlyDoctors = withId.filter((d) => String(d.role || '').toLowerCase() === 'doctor')
    return onlyDoctors.length > 0 ? onlyDoctors : withId
  }, [allStaff])

  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [selDate, setSelDate] = useState(today())
  const [modalOpen, setModalOpen] = useState(false)
  const [editAppt, setEditAppt] = useState<Appointment | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [dragged, setDragged] = useState<Appointment | null>(null)
  const [overbookConfirm, setOverbookConfirm] = useState<{ message: string; retry: () => Promise<void> } | null>(null)
  const [viewMode, setViewMode] = useState<'doctors' | 'single' | 'chairs'>('doctors')
  const [periodMode, setPeriodMode] = useState<'day' | 'week'>('day')
  const [selectedDoctorFilter, setSelectedDoctorFilter] = useState('all')
  const [activeTab, setActiveTab] = useState('schedule')
  const [waitModalOpen, setWaitModalOpen] = useState(false)
  const [closeOpen, setCloseOpen] = useState(false)
  const [closeAppt, setCloseAppt] = useState<Appointment | null>(null)
  const [closeNotes, setCloseNotes] = useState('')
  // `code` — идентификатор услуги из прайса. Без него правило списания
  // «на эту услугу» не к чему привязать: по названию сопоставлять нельзя,
  // клиника переименовывает услуги в своём прайсе.
  const [closeServices, setCloseServices] = useState<Array<{ code?: string; name: string; price: number; matCost: number }>>([])
  const [closeSaving, setCloseSaving] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [payAppt, setPayAppt] = useState<Appointment | null>(null)
  const [paySaving, setPaySaving] = useState(false)
  const [payDefaultClose, setPayDefaultClose] = useState(false)
  const [waitForm, setWaitForm] = useState(EMPTY_WAIT)
  const [waitSaving, setWaitSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [editWaitId, setEditWaitId] = useState<string | null>(null)
  const [showNewPatient, setShowNewPatient] = useState(false)
  const [newPatient, setNewPatient] = useState(EMPTY_PATIENT)
  const newPatientIinError = newPatient.iin && !isValidIin(newPatient.iin) ? 'Неверный формат ИИН' : undefined
  const [searchAppts, setSearchAppts] = useState('')
  const [toast, setToast] = useState<{ msg: string; type: string } | null>(null)
  const [nextActionPrompt, setNextActionPrompt] = useState<{ patientId: string; patientName: string; doctorId: string } | null>(null)
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false)
  const [pendingSync, setPendingSync] = useState(0)

  const showToast = (msg: string, type: string = 'info'): void => { setToast({ msg, type }); setTimeout(() => setToast(null), 3000) }

  useEffect(() => {
    const onOff = () => setOffline(true)
    const onOn = () => setOffline(false)
    window.addEventListener('offline', onOff)
    window.addEventListener('online', onOn)
    const stop = startSyncQueueListener(activeSyncContext, (r) => {
      setPendingSync(getSyncQueue().length)
      if (r.flushed > 0) {
        void queryClient.invalidateQueries({ queryKey: [...queryKeys.appointments, clinicId] })
        showToast(`Синхронизировано: ${r.flushed}`, 'success')
      } else if (r.remaining > 0 && activeSyncContext) {
        // Remaining work may belong to another branch/workspace; keep it queued.
        setPendingSync(r.remaining)
      }
    })
    setPendingSync(getSyncQueue().length)
    return () => {
      window.removeEventListener('offline', onOff)
      window.removeEventListener('online', onOn)
      stop()
    }
  }, [
    clinicId,
    queryClient,
    activeSyncContext?.organizationId,
    activeSyncContext?.workspaceId,
    activeSyncContext?.workspaceBranchId,
    activeSyncContext?.userId,
    activeSyncContext?.roleKey,
    activeSyncContext,
  ])

  useEffect(() => {
    const patientId = searchParams.get('patient')
    if (!patientId || !patients.length) return
    const patient = patients.find((p) => p.id === patientId)
    if (!patient) return
    setForm((f) => ({ ...f, patientId }))
    setShowNewPatient(false)
    setModalOpen(true)
    setSearchParams({}, { replace: true })
  }, [searchParams, patients, setSearchParams])

  useEffect(() => {
    if (clinic?.id && liveAppointments.length) {
      cacheDayAppointments(activeSyncContext, selDate, liveAppointments.filter((a) => a.date === selDate))
    }
  }, [clinic?.id, activeSyncContext, selDate, liveAppointments])

  const appointments = useMemo(() => {
    if (liveAppointments.length) return liveAppointments
    if (clinic?.id) {
      const cached = readCachedDayAppointments(activeSyncContext, selDate)
      if (cached?.length) return cached
    }
    return liveAppointments
  }, [liveAppointments, clinic?.id, activeSyncContext, selDate])

  const applyQueuedAppointmentToCache = async (data: Partial<Appointment> & { id: string }) => {
    const key = [...queryKeys.appointments, clinicId]
    await queryClient.cancelQueries({ queryKey: key })
    const cachedCurrentDay = activeSyncContext
      ? readCachedDayAppointments(activeSyncContext, selDate)
      : null
    const previous = queryClient.getQueryData<Appointment[]>(key)
      ?? (liveAppointments.length > 0 ? liveAppointments : cachedCurrentDay ?? [])
    const index = previous.findIndex((appointment) => appointment.id === data.id)
    const previousDate = index >= 0 ? String(previous[index].date || '').slice(0, 10) : ''
    const next = [...previous]
    const merged = { ...(index >= 0 ? next[index] : {}), ...data, clinicId } as Appointment
    if (index >= 0) next[index] = merged
    else next.push(merged)
    queryClient.setQueryData<Appointment[]>(key, next)
    if (clinic?.id) {
      // Keep both sides of an offline reschedule visible after a reload.
      // The localStorage serializer still strips all patient/clinical fields.
      const affectedDates = new Set([
        selDate,
        previousDate,
        String(merged.date || '').slice(0, 10),
      ].filter(Boolean))
      for (const date of affectedDates) {
        // Preserve cached appointments already known for the destination day
        // when only the source day is available offline.
        const byId = new Map(
          (readCachedDayAppointments(activeSyncContext, date) || [])
            .map((appointment) => [appointment.id, appointment]),
        )
        for (const appointment of next) {
          const appointmentDate = String(appointment.date || '').slice(0, 10)
          if (appointmentDate === date) byId.set(appointment.id, appointment)
          else byId.delete(appointment.id)
        }
        cacheDayAppointments(activeSyncContext, date, [...byId.values()])
      }
    }
  }

  const queueOfflineAppointment = async (data: Partial<Appointment> & { force?: boolean; id?: string }) => {
    if (!data.id || !clinic?.id || !activeSyncContext) {
      throw new Error('Для офлайн-сохранения требуется активный контекст клиники и рабочего места')
    }
    const existing = liveAppointments.find((appointment) => appointment.id === data.id)
      || (editAppt?.id === data.id ? editAppt : null)
    const existingForQueue = existing && !existing.serviceId
      ? {
        ...existing,
        serviceId: pricedServices.find((service) =>
          service.id === existing.service || service.name === existing.service ||
          service.name === existing.serviceName || service.name === existing.reason
        )?.id,
      }
      : existing
    assertQueueableAppointmentChange(data as Partial<Appointment> & { id: string }, existingForQueue)
    const queued = { ...data, ...activeSyncContext, id: data.id }
    enqueueAppointmentUpsert(queued as any)
    // Apply the safe local edit only after the sanitized queue is durably written.
    await applyQueuedAppointmentToCache(queued)
    setPendingSync(getSyncQueue().length)
    return { ...data, __queuedOffline: true }
  }

  const upsertAppointment = async (data: Partial<Appointment> & { force?: boolean; id?: string }) => {
    // Do not start a request that cannot complete while the browser is explicitly
    // offline. Queue synchronously against the current IAM context instead.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return queueOfflineAppointment(data)
    }
    try {
      const result = await upsertAppointmentApi(data)
      setPendingSync(getSyncQueue().length)
      return result
    } catch (err) {
      if (isLikelyOffline(err)) return queueOfflineAppointment(data)
      throw err
    }
  }

  const ownDataOnly = !!roleInfo?.ownDataOnly
  const readOnly = !!roleInfo?.readOnly
  const canOpenCashier = iam.canAccessPage('cashier') || iam.canAccessPage('finance')
  const canManageScheduleBoard = !ownDataOnly && !readOnly
  const clinicRoleTokens = String(activeWorkspace?.roleKey || role || user?.effectiveRole || user?.role || '')
    .toLowerCase().split(',').map((value) => value.trim()).filter(Boolean);
  const isReceptionRole = clinicRoleTokens.some((value) => value.includes('reception') || value.includes('registr'));
  const isManagerRole = clinicRoleTokens.some((value) =>
    ['owner', 'director', 'admin', 'manager'].includes(value) || /[._](owner|director|admin|manager)$/.test(value),
  );
  const isDoctorRole = clinicRoleTokens.some((value) => value === 'doctor' || value.includes('.doctor'));
  const clinicRoleGuide = isReceptionRole
    ? {
        role: 'Регистратура',
        heading: 'Принимайте и координируйте записи пациентов',
        description: 'Начинайте с ближайших записей и входящих онлайн-заявок. Проверяйте контактные данные, подтверждайте время и передавайте пациента врачу.',
        steps: ['Проверьте записи и онлайн-заявки на сегодня', 'Подтвердите запись и подготовьте пациента', 'Передайте врачу актуальную информацию'],
        actionLabel: canManageScheduleBoard ? 'Создать запись' : undefined,
        action: () => { setEditAppt(null); setForm(EMPTY_FORM); setShowNewPatient(false); setNewPatient(EMPTY_PATIENT); setModalOpen(true); },
      }
    : isManagerRole
      ? {
          role: activeWorkspace?.roleLabel || roleInfo?.label || 'Руководитель клиники',
          heading: 'Координируйте поток пациентов и загрузку клиники',
          description: 'Проверяйте расписание команды, очередь ожидания и онлайн-заявки. При необходимости создавайте запись или распределяйте приёмы.',
          steps: ['Проверьте загрузку врачей и свободные окна', 'Разберите лист ожидания и онлайн-заявки', 'Проверьте изменения и незавершённые приёмы'],
          actionLabel: 'Открыть лист ожидания',
          action: () => setActiveTab('waiting'),
        }
      : isDoctorRole
        ? {
          role: 'Врач',
          heading: 'Начинайте рабочий день с ваших приёмов',
          description: 'Смотрите личную загрузку, открывайте запись пациента и продолжайте работу с его медицинской картой и планом лечения.',
          steps: ['Проверьте ближайшие приёмы', 'Откройте карточку пациента перед визитом', 'Зафиксируйте результат приёма и следующий шаг'],
          actionLabel: 'Показать записи на сегодня',
          action: () => { setSelDate(today()); setActiveTab('schedule'); },
        }
        : canManageScheduleBoard
          ? {
              role: activeWorkspace?.roleLabel || roleInfo?.label || 'Сотрудник клиники',
              heading: 'Организуйте ежедневную работу с расписанием',
              description: 'Используйте расписание как список задач команды. Проверяйте свободные окна, открывайте карточки пациентов и координируйте следующий шаг.',
              steps: ['Проверьте записи на сегодня', 'Откройте нужную запись и проверьте данные', 'Согласуйте следующий шаг с ответственным врачом'],
              actionLabel: 'Создать запись',
              action: () => { setEditAppt(null); setForm(EMPTY_FORM); setShowNewPatient(false); setNewPatient(EMPTY_PATIENT); setModalOpen(true); },
            }
          : {
            role: activeWorkspace?.roleLabel || roleInfo?.label || 'Сотрудник клиники',
            heading: 'Работайте с назначенными записями пациентов',
            description: 'Используйте расписание как список текущих задач. Открывайте доступные записи и передавайте информацию ответственному врачу.',
            steps: ['Проверьте свои записи на сегодня', 'Откройте карточку пациента', 'Подготовьте следующий шаг для врача'],
            actionLabel: 'Показать записи на сегодня',
            action: () => { setSelDate(today()); setActiveTab('schedule'); },
          }

  const dayAppts = useMemo(() => {
    let list = appointments.filter(a => a.date === selDate)
    if (ownDataOnly) list = list.filter(a => a.doctorId === user!.id)
    if (selectedDoctorFilter !== 'all') list = list.filter(a => a.doctorId === selectedDoctorFilter)
    if (searchAppts) {
      const q = searchAppts.toLowerCase()
      list = list.filter(a => {
        const p = patients.find(pt => pt.id === a.patientId)
        return p?.name?.toLowerCase().includes(q) || a.notes?.toLowerCase().includes(q) || appointmentServiceLabel(a).toLowerCase().includes(q)
      })
    }
    return list
  }, [appointments, selDate, ownDataOnly, user, selectedDoctorFilter, patients, searchAppts, appointmentServiceLabel])

  const dayWaitList = useMemo(
    () => waitingList.filter(w => {
      if (w.status !== 'waiting') return false
      const pref = w.preferredDate ?? (w as { preferred_date?: string }).preferred_date
      return !pref || pref === selDate
    }),
    [waitingList, selDate]
  )

  const pendingBookings = useMemo(
    () => (bookings as Booking[]).filter((b) => {
      if (b.status !== 'pending') return false
      return !b.date || b.date === selDate
    }),
    [bookings, selDate]
  )

  const weekStart = useMemo(() => getWeekStart(selDate), [selDate])
  const weekDates = useMemo(() => getWeekDates(weekStart), [weekStart])

  const weekApptsByDate = useMemo(() => {
    const map: Record<string, Appointment[]> = {}
    for (const d of weekDates) {
      let list = appointments.filter(a => a.date === d)
      if (ownDataOnly) list = list.filter(a => a.doctorId === user!.id)
      if (selectedDoctorFilter !== 'all') list = list.filter(a => a.doctorId === selectedDoctorFilter)
      if (searchAppts) {
        const q = searchAppts.toLowerCase()
        list = list.filter(a => {
          const p = patients.find(pt => pt.id === a.patientId)
          return p?.name?.toLowerCase().includes(q) || a.notes?.toLowerCase().includes(q) || appointmentServiceLabel(a).toLowerCase().includes(q)
        })
      }
      map[d] = list.sort((a, b) => a.time.localeCompare(b.time))
    }
    return map
  }, [appointments, weekDates, ownDataOnly, user, selectedDoctorFilter, patients, searchAppts, appointmentServiceLabel])

  const doctorColumns = useMemo(() => {
    let list =
      selectedDoctorFilter !== 'all'
        ? doctors.filter((d) => d.id === selectedDoctorFilter)
        : doctors

    // If staff roster failed to load, still render columns from appointment doctorIds
    // so a seeded schedule is never an empty «Нет врачей» wall in demos.
    if (list.length === 0) {
      const ids = Array.from(
        new Set(
          appointments
            .map((a) => a.doctorId)
            .filter((id): id is string => Boolean(id)),
        ),
      )
      list = ids.map(
        (id) =>
          ({
            id,
            name: id === user?.id ? user.name || 'Я' : 'Врач',
            role: 'doctor',
            clinicId: clinic?.id,
          }) as any,
      )
    }
    return list
  }, [doctors, selectedDoctorFilter, appointments, user, clinic?.id])

  // Цены берём из прайса клиники, а не из справочника: клиника, поднявшая
  // прайс, иначе видит при записи одну сумму, а в чеке — другую.
  const serviceOptions = useMemo(
    () => [
      { value: '', label: '— Выберите услугу —' },
      ...pricedServices.map(s => ({
        value: s.id,
        label: `${s.name} — ${tg(s.clinicPrice)}`,
        group: s.cat,
      })),
    ],
    [pricedServices],
  )
  const selectedService = pricedServices.find(s => s.id === form.service)
  // Тот же прайс, что и при записи. Раньше список собирался только из строк,
  // которые клиника явно сохранила, — у новой клиники он был пуст, и добавить
  // услугу при закрытии приёма было не из чего.
  const closeServiceOptions = useMemo(
    () => [
      { value: '', label: '— добавить услугу —' },
      ...pricedServices.map(s => ({
        value: s.id,
        label: `${s.name} · ${tg(s.clinicPrice)}`,
        group: s.cat,
      })),
    ],
    [pricedServices],
  )

  const openNew = (): void => { setEditAppt(null); setForm(EMPTY_FORM); setShowNewPatient(false); setNewPatient(EMPTY_PATIENT); setModalOpen(true) }
  const openSlotBooking = (time: string, doctorId: string, chairId = ''): void => {
    setEditAppt(null)
    setForm({ ...EMPTY_FORM, time, doctorId: doctorId || '', chairId })
    setShowNewPatient(false)
    setNewPatient(EMPTY_PATIENT)
    setModalOpen(true)
  }
  const openEdit = (a: Appointment): void => {
    setEditAppt(a)
    setForm({
      patientId: a.patientId || '',
      doctorId: a.doctorId || '',
      service: appointmentServiceId(a),
      time: a.time,
      status: a.status,
      notes: a.notes || '',
      duration: a.duration || 60,
      diagnosis: a.diagnosis || '',
      toothNumber: String(a.toothNumber || ''),
      chairId: a.chairId || '',
    })
    setShowNewPatient(false)
    setModalOpen(true)
  }
  const openFollowUp = (patientId: string, doctorId: string): void => {
    setEditAppt(null)
    setForm({ ...EMPTY_FORM, patientId, doctorId: doctorId || '' })
    setShowNewPatient(false)
    setNewPatient(EMPTY_PATIENT)
    setModalOpen(true)
  }

  const handleCreatePatient = async (): Promise<Patient | null> => {
    if (!newPatient.name.trim()) { showToast('Введите ФИО пациента', 'warning'); return null }
    if (newPatientIinError) { showToast(newPatientIinError, 'warning'); return null }
    try {
      const patientData = { ...newPatient, id: gid(), clinicId: clinic?.id, category: 'new' as const }
      const created = await upsertPatient(patientData as Partial<Patient>)
      showToast('Пациент добавлен', 'success')
      return created
    } catch (err: any) {
      showToast(err?.message || 'Ошибка создания пациента', 'error')
      return null
    }
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    if (submitting) return
    let patientId = form.patientId
    if (showNewPatient && !patientId) { const created = await handleCreatePatient(); if (!created) return; patientId = created.id }
    if (!patientId || !form.time) { showToast('Выберите пациента и время', 'warning'); return }
    if (!form.doctorId) { showToast('Выберите врача', 'warning'); return }
    const chair = chairs.find((c) => c.id === form.chairId)
    const selectedServiceChanged = Boolean(selectedService) && (
      !editAppt || selectedService!.id !== appointmentServiceId(editAppt)
    )
    const payload = {
      ...form,
      id: editAppt?.id || gid(),
      clinicId: clinic?.id,
      date: selDate,
      patientId,
      ...(selectedService ? {
        serviceId: selectedService.id,
        ...(selectedServiceChanged ? {
          serviceName: selectedService.name,
          servicePrice: selectedService.clinicPrice,
          reason: selectedService.name,
        } : {}),
      } : editAppt ? {} : { serviceId: form.service }),
      diagnosis: form.diagnosis,
      toothNumber: form.toothNumber,
      chairId: form.chairId || '',
      chairName: chair?.name || '',
      paymentStatus: editAppt?.paymentStatus || 'unpaid',
    }
    setSubmitting(true)
    try {
      const saved = await upsertAppointment(payload as any)
      if ((saved as any)?.__queuedOffline) {
        showToast('Запись сохранена на устройстве и отправится после восстановления сети', 'warning')
      } else {
        showToast(editAppt ? 'Запись обновлена' : 'Запись создана. Оплата: Касса → К оплате', 'success')
      }
      setModalOpen(false)
    } catch (err: any) {
      const msg = String(err?.message || '')
      if (msg.includes('Конфликт') || msg.includes('конфликт')) {
        setOverbookConfirm({
          message: `${msg}\n\nСохранить запись всё равно (овербукинг)?`,
          retry: async () => {
            try {
              const saved = await upsertAppointment({ ...payload, force: true } as any)
              showToast((saved as any)?.__queuedOffline
                ? 'Запись сохранена на устройстве и отправится после восстановления сети'
                : 'Запись сохранена с овербукингом', 'warning')
              setModalOpen(false)
            } catch {
              showToast('Ошибка сохранения', 'error')
            }
          },
        })
        return
      }
      showToast(msg || 'Ошибка сохранения', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>, timeSlot: string, doctorId: string): Promise<void> => {
    e.preventDefault()
    if (!dragged) return
    try {
      const saved = await upsertAppointment({ ...dragged, time: timeSlot, date: selDate, doctorId: doctorId || dragged.doctorId })
      showToast((saved as any)?.__queuedOffline
        ? 'Перенос сохранён на устройстве и отправится после восстановления сети'
        : 'Запись перенесена', (saved as any)?.__queuedOffline ? 'warning' : 'success')
    } catch (err: any) {
      const msg = String(err?.message || '')
      if (msg.includes('Конфликт') || msg.includes('конфликт')) {
        const d = dragged
        setOverbookConfirm({
          message: `${msg}\n\nПеренести всё равно?`,
          retry: async () => {
            const saved = await upsertAppointment({ ...d, time: timeSlot, date: selDate, doctorId: doctorId || d.doctorId, force: true })
            showToast((saved as any)?.__queuedOffline
              ? 'Перенос сохранён на устройстве и отправится после восстановления сети'
              : 'Перенесено с овербукингом', 'warning')
          },
        })
      } else {
        showToast(msg || 'Не удалось перенести', 'error')
      }
    }
    setDragged(null)
  }
  const handleDelete = async (): Promise<void> => {
    if (!editAppt) return
    try {
      await deleteAppointment(editAppt.id)
      showToast('Запись удалена', 'success')
      setModalOpen(false)
    } catch (err) {
      if (isLikelyOffline(err) && clinic?.id && activeSyncContext) {
        try {
          enqueueAppointmentDelete(editAppt.id, activeSyncContext)
          const key = [...queryKeys.appointments, clinic.id]
          await queryClient.cancelQueries({ queryKey: key })
          const cachedCurrentDay = readCachedDayAppointments(activeSyncContext, selDate)
          const previous = queryClient.getQueryData<Appointment[]>(key)
            ?? (liveAppointments.length > 0 ? liveAppointments : cachedCurrentDay ?? [])
          const next = previous.filter((appointment) => appointment.id !== editAppt.id)
          queryClient.setQueryData<Appointment[]>(key, next)
          cacheDayAppointments(activeSyncContext, selDate, next.filter((appointment) => String(appointment.date).slice(0, 10) === selDate))
          setPendingSync(getSyncQueue().length)
          showToast('Нет сети — удаление поставлено в очередь синхронизации', 'warning')
          setModalOpen(false)
        } catch (persistError) {
          showToast((persistError as Error)?.message || 'Не удалось сохранить удаление на устройстве', 'error')
        }
        return
      }
      showToast((err as Error)?.message || 'Не удалось удалить запись', 'error')
    }
  }

  const openCloseVisit = (appt: Appointment) => {
    setCloseAppt(appt)
    setCloseNotes(appt.notes || '')
    // Услугу записи разворачиваем через прайс: в `appt.service` лежит код
    // («s3»), и без разворачивания он попадал в строку закрытия как название.
    const booked = pricedServices.find((x) => x.id === appt.serviceId || x.id === appt.service)
    if (booked) {
      setCloseServices([{
        code: booked.id,
        name: booked.name,
        price: Number(appt.servicePrice || booked.clinicPrice || 0),
        matCost: booked.clinicMatCost,
      }])
    } else if (appt.serviceName || appt.service) {
      setCloseServices([{
        name: appointmentServiceLabel(appt),
        price: Number(appt.servicePrice || 0),
        matCost: Number((appt as any).matCost || 0),
      }])
    } else {
      setCloseServices([])
    }
    setCloseOpen(true)
    setModalOpen(false)
  }

  const handleCloseVisit = async () => {
    if (!closeAppt) return
    setCloseSaving(true)
    try {
      const res = await api.closeAppointment(closeAppt.id, {
        notes: closeNotes,
        services: closeServices,
        paymentStatus: closeAppt.paymentStatus || 'unpaid',
      })
      await queryClient.invalidateQueries({ queryKey: [...queryKeys.appointments, clinicId] })
      await queryClient.invalidateQueries({ queryKey: [...queryKeys.inventory, clinicId] })
      // Нехватку показываем отдельным предупреждением: списание прошло
      // частично, и врач должен узнать об этом сейчас, а не на инвентаризации.
      const short = Array.isArray(res?.shortages) ? res.shortages : []
      showToast(
        res?.deducted?.length
          ? `Приём закрыт. Списано: ${res.deducted.join(', ')}`
          : 'Приём закрыт',
        'success',
      )
      if (short.length > 0) {
        showToast(
          `Не хватило на складе: ${short.map((x: any) => `${x.name} (${x.taken} из ${x.requested})`).join(', ')}`,
          'warning',
        )
      }
      const closedPatientId = closeAppt.patientId
      const closedDoctorId = closeAppt.doctorId
      setCloseOpen(false)
      setCloseAppt(null)
      if (closedPatientId) {
        const patient = patients.find((p) => p.id === closedPatientId)
        setNextActionPrompt({ patientId: closedPatientId, patientName: patient?.name || 'пациента', doctorId: closedDoctorId || '' })
      }
    } catch (err: any) {
      showToast(err?.message || 'Не удалось закрыть приём', 'error')
    } finally {
      setCloseSaving(false)
    }
  }

  const suggestedPayAmount = (appt: Appointment | null, services?: Array<{ price: number }>) => {
    if (services?.length) {
      const sum = services.reduce((s, x) => s + Number(x.price || 0), 0)
      if (sum > 0) return sum
    }
    if (!appt) return 0
    const price = Number(appt.servicePrice || 0)
    if (price > 0) return price
    const fromCatalog = pricedServices.find((s) => s.id === appt.serviceId || s.id === appt.service || s.name === appt.service || s.name === appt.serviceName)
    return Number(fromCatalog?.clinicPrice || 0)
  }

  const openAcceptPayment = (appt: Appointment, opts?: { closeVisit?: boolean }) => {
    if (!canTakePayment) {
      showToast('Приём оплаты доступен администратору или руководителю', 'warning')
      return
    }
    setPayAppt(appt)
    setPayDefaultClose(!!opts?.closeVisit)
    setPayOpen(true)
    setModalOpen(false)
  }

  const handleAcceptPayment = async (payload: AcceptPaymentPayload) => {
    if (!payAppt || !clinicId) return
    if (!canTakePayment) {
      showToast('Приём оплаты доступен администратору или руководителю', 'warning')
      return
    }
    setPaySaving(true)
    try {
      const patient = patients.find((p) => p.id === payAppt.patientId)
      const serviceName = String(payAppt.serviceName || payAppt.service || payAppt.reason || 'Услуга')
      const status = payload.paymentType === 'credit'
        ? 'debt'
        : payload.paymentType === 'prepayment'
          ? 'partial'
          : 'paid'

      await upsertReceipt({
        id: gid(),
        clinicId,
        date: today(),
        status,
        total: payload.amount,
        payMethod: payload.method,
        paymentType: payload.paymentType,
        notes: payload.notes || '',
        patientId: payAppt.patientId || undefined,
        patientName: patient?.name || payAppt.patientName || '',
        service: serviceName,
        appointmentId: payAppt.id,
        diagnosis: payAppt.diagnosis || '',
        toothNumber: payAppt.toothNumber || '',
        items: [{ name: serviceName, price: payload.amount, qty: 1 }],
      })

      if (status === 'paid' || status === 'partial') {
        await upsertAppointment({
          id: payAppt.id,
          patientId: payAppt.patientId,
          doctorId: payAppt.doctorId,
          date: payAppt.date,
          time: payAppt.time,
          duration: payAppt.duration,
          paymentStatus: status === 'paid' ? 'paid' : 'partial',
        })
      }

      if (payload.closeVisit && !['done', 'cancelled'].includes(String(payAppt.status))) {
        const services = closeServices.length
          ? closeServices
          : [{
              ...(payAppt.service ? { code: String(payAppt.service) } : {}),
              name: serviceName,
              price: payload.amount,
              matCost: 0,
            }]
        await api.closeAppointment(payAppt.id, {
          notes: closeNotes || payAppt.notes || '',
          services,
          paymentStatus: status === 'paid' ? 'paid' : payAppt.paymentStatus || 'unpaid',
        })
        await queryClient.invalidateQueries({ queryKey: [...queryKeys.inventory, clinicId] })
      }

      await queryClient.invalidateQueries({ queryKey: [...queryKeys.appointments, clinicId] })
      await queryClient.invalidateQueries({ queryKey: [...queryKeys.receipts, clinicId] })
      showToast(
        status === 'debt' ? 'Долг оформлен' : status === 'partial' ? 'Частичная оплата принята' : 'Оплата принята',
        'success',
      )
      setPayOpen(false)
      setPayAppt(null)
      setCloseOpen(false)
      setCloseAppt(null)
    } catch (err: any) {
      showToast(err?.message || 'Не удалось принять оплату', 'error')
    } finally {
      setPaySaving(false)
    }
  }

  const printDaySchedule = () => {
    const rows = dayAppts.map((a) => {
      const p = patients.find((x) => x.id === a.patientId)
      const d = doctors.find((x) => x.id === a.doctorId)
      return `<tr><td>${a.time || ''}</td><td>${d?.name || '—'}</td><td>${p?.name || a.patientName || '—'}</td><td>${appointmentServiceLabel(a) || '—'}</td><td>${p?.phone || a.patientPhone || '—'}</td></tr>`
    }).join('')
    const html = `<!doctype html><html><head><meta charset="utf-8"/><title>Расписание ${selDate}</title>
      <style>body{font-family:sans-serif;padding:24px} table{width:100%;border-collapse:collapse;margin-top:16px} th,td{border:1px solid #333;padding:8px;text-align:left} th{background:#eee}</style></head>
      <body><h1>Расписание на ${selDate}</h1><p>${(activeClinic as any)?.name || 'Клиника'}</p>
      <table><thead><tr><th>Время</th><th>Врач</th><th>Пациент</th><th>Услуга</th><th>Телефон</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Нет записей</td></tr>'}</tbody></table>
      <script>window.onload=()=>window.print()</script></body></html>`
    const w = window.open('', '_blank')
    if (w) { w.document.write(html); w.document.close() }
  }

  const printZReport = async () => {
    let byMethod: Record<string, number> = {}
    let total = 0
    try {
      const report = await api.getFinanceReport({ from: selDate, to: selDate })
      for (const row of report?.byMethod || []) {
        byMethod[row.method] = Number(row.revenue || 0)
        total += Number(row.revenue || 0)
      }
    } catch { /* fallback below */ }
    if (total === 0) {
      const dayReceipts = (receipts || []).filter((r: any) => {
        const d = String(r.date || r.paidAt || r.createdAt || '').slice(0, 10)
        return d === selDate && ['paid', 'completed', 'PAID'].includes(String(r.status || ''))
      })
      byMethod = {}
      total = 0
      for (const r of dayReceipts) {
        const m = r.payMethod || 'Прочее'
        byMethod[m] = (byMethod[m] || 0) + Number(r.total || r.amount || 0)
        total += Number(r.total || r.amount || 0)
      }
    }
    const doneAppts = dayAppts.filter((a) => a.status === 'done')
    const unpaid = doneAppts.filter((a) => a.paymentStatus !== 'paid')
    const methodRows = Object.entries(byMethod).map(([m, v]) => `<tr><td>${m}</td><td style="text-align:right">${v.toLocaleString('ru-RU')} ₸</td></tr>`).join('')
    const html = `<!doctype html><html><head><meta charset="utf-8"/><title>Z-отчёт ${selDate}</title>
      <style>body{font-family:sans-serif;padding:24px} table{width:100%;border-collapse:collapse;margin-top:12px} th,td{border:1px solid #333;padding:8px}</style></head>
      <body><h1>Z-отчёт кассы</h1><p>${(activeClinic as any)?.name || ''} · ${selDate}</p>
      <p>Завершённых приёмов: <b>${doneAppts.length}</b> · Без оплаты: <b>${unpaid.length}</b></p>
      <h3>По способам оплаты</h3>
      <table><thead><tr><th>Способ</th><th>Сумма</th></tr></thead><tbody>${methodRows || '<tr><td colspan="2">Нет оплат</td></tr>'}</tbody>
      <tfoot><tr><th>Итого</th><th style="text-align:right">${total.toLocaleString('ru-RU')} ₸</th></tr></tfoot></table>
      <script>window.onload=()=>window.print()</script></body></html>`
    const w = window.open('', '_blank')
    if (w) { w.document.write(html); w.document.close() }
  }
  const shiftDate = (days: number): void => { const d = new Date(selDate); d.setDate(d.getDate() + days); setSelDate(d.toISOString().slice(0, 10)) }
  const shiftPeriod = (dir: -1 | 1): void => shiftDate(periodMode === 'week' ? dir * 7 : dir)

  const patientOptions = [{ value: '', label: '— Выберите пациента —' }, ...patients.map(p => ({ value: p.id, label: p.name }))]
  const doctorOptions = [{ value: '', label: '— Выберите врача —' }, ...doctors.map(d => ({ value: d.id, label: `${d.name} (${d.spec || 'Врач'})` }))]

  const dayStats = useMemo(() => ({
    total: dayAppts.length,
    scheduled: dayAppts.filter(a => ['scheduled', 'pending'].includes(a.status)).length,
    confirmed: dayAppts.filter(a => ['confirmed', 'reminderSent'].includes(a.status)).length,
    arrived: dayAppts.filter(a => a.status === 'arrived').length,
    inChair: dayAppts.filter(a => a.status === 'in_chair').length,
    done: dayAppts.filter(a => a.status === 'done').length,
    cancelled: dayAppts.filter(a => ['cancelled', 'noShow'].includes(a.status)).length,
  }), [dayAppts])

  const advanceStatus = async (appt: Appointment, e?: React.MouseEvent) => {
    e?.stopPropagation()
    const chain = ['scheduled', 'confirmed', 'arrived', 'in_chair', 'done'] as const
    const idx = chain.indexOf(appt.status as typeof chain[number])
    const next = idx >= 0 && idx < chain.length - 1 ? chain[idx + 1] : null
    if (!next) return
    try {
      const saved = await upsertAppointment({ ...appt, status: next })
      showToast((saved as any)?.__queuedOffline
        ? 'Изменение статуса сохранено на устройстве и отправится после восстановления сети'
        : `Статус: ${STATUS_CFG[next]?.label || next}`, (saved as any)?.__queuedOffline ? 'warning' : 'success')
    } catch {
      showToast('Не удалось сменить статус', 'error')
    }
  }

  const handleSaveWait = async (): Promise<void> => {
    if (waitSaving) return
    if (!waitForm.patientName.trim()) { showToast('Введите ФИО пациента', 'warning'); return }
    setWaitSaving(true)
    try {
      const doctor = doctors.find(d => d.id === waitForm.doctorId)
      await upsertWaitingListItem({ id: editWaitId || gid(), clinicId: clinic?.id, patientId: waitForm.patientId || undefined, patientName: waitForm.patientName, patientPhone: waitForm.patientPhone, doctorId: waitForm.doctorId || undefined, doctorName: doctor?.name || '', preferredDate: waitForm.preferredDate || undefined, preferredTime: waitForm.preferredTime || undefined, preferredService: waitForm.preferredService || '', notes: waitForm.notes || '', status: 'waiting' })
      showToast(editWaitId ? 'Запись обновлена' : 'Пациент добавлен в лист ожидания', 'success')
      setWaitModalOpen(false); setEditWaitId(null); setWaitForm(EMPTY_WAIT)
    } catch {
      showToast('Ошибка сохранения', 'error')
    } finally {
      setWaitSaving(false)
    }
  }

  const handleDeleteWait = async (id: string): Promise<void> => {
    try { await deleteWaitingListItem(id); showToast('Удалено', 'success') }
    catch { showToast('Ошибка удаления', 'error') }
  }

  const handleConfirmBooking = async (b: Booking): Promise<void> => {
    try {
      await api.confirmBooking(b.id)
      queryClient.invalidateQueries({ queryKey: [...queryKeys.bookings, clinicId] })
      queryClient.invalidateQueries({ queryKey: [...queryKeys.appointments, clinicId] })
      queryClient.invalidateQueries({ queryKey: [...queryKeys.patients, clinicId] })
      showToast('Заявка подтверждена — запись создана', 'success')
    } catch (e: any) {
      showToast(e?.message || 'Не удалось подтвердить', 'error')
    }
  }

  const handleRejectBooking = async (id: string): Promise<void> => {
    try {
      await api.deleteBooking(id)
      queryClient.invalidateQueries({ queryKey: [...queryKeys.bookings, clinicId] })
      showToast('Заявка отклонена', 'success')
    } catch {
      showToast('Ошибка', 'error')
    }
  }

  const handlePromoteFromWait = async (w: any): Promise<void> => {
    setForm({ ...EMPTY_FORM, patientId: w.patientId || w.patient_id || '', doctorId: w.doctorId || w.doctor_id || '', time: w.preferredTime || w.preferred_time || '09:00', service: w.preferredService || w.preferred_service || '' })
    setShowNewPatient(false); setModalOpen(true)
    try { await deleteWaitingListItem(w.id) } catch { /* non-fatal */ }
    showToast('Перенесён в форму записи', 'info')
  }

  const renderAppointmentBlock = (appt: Appointment, compact = false): React.ReactNode => {
    const patient = patients.find(p => p.id === appt.patientId)
    const sc = STATUS_CFG[appt.status] || STATUS_CFG.scheduled
    const dur = appt.duration || 60
    const heightPx = (dur / MIN_PER_SLOT) * (HOUR_HEIGHT / 2) - 4
    const toothLabel = appt.toothNumber ? `Зуб ${appt.toothNumber}` : ''
    const diagShort = appt.diagnosis ? appt.diagnosis.split(' — ')[0] : ''
    return (
      <motion.div
        key={appt.id}
        layout
        draggable
        onDragStart={() => setDragged(appt)}
        onClick={(e) => { e.stopPropagation(); openEdit(appt) }}
        whileHover={{ scale: 1.01 }}
        className="rounded-lg cursor-grab active:cursor-grabbing mb-1 transition-all"
        style={{ background: `${sc.dot}12`, borderLeft: `3px solid ${sc.dot}`, height: compact ? 32 : Math.max(heightPx, 40), padding: compact ? '6px 8px' : '8px 10px' }}
      >
        <div className="flex justify-between items-start gap-1">
          <span className="text-xs font-semibold text-txt-primary truncate">{patient?.name || 'Пациент'}</span>
          <span className="text-2xs font-bold whitespace-nowrap" style={{ color: sc.dot }}>{appt.time}</span>
        </div>
        <div className="text-2xs text-txt-muted mt-0.5 truncate">{appointmentServiceLabel(appt) || '—'}</div>
        {(diagShort || toothLabel) && (
          <div className="flex items-center gap-1 mt-0.5">
            {diagShort && <span className="text-2xs text-dv-gold/70 font-medium">{diagShort}</span>}
            {toothLabel && <span className="text-2xs text-emerald-400/70 font-medium">· {toothLabel}</span>}
          </div>
        )}
        {!compact && (
          <div className="flex justify-between items-center mt-1">
            <span className="text-2xs text-dv-gold/70">{formatDuration(dur)}</span>
            <div className="flex items-center gap-1">
              {appt.paymentStatus === 'paid' ? (
                <Badge variant="success" size="xs">Оплачено</Badge>
              ) : appt.paymentStatus === 'partial' ? (
                <Badge variant="warning" size="xs">Частично</Badge>
              ) : canTakePayment ? (
                <button
                  type="button"
                  title="Принять оплату"
                  onClick={(e) => {
                    e.stopPropagation()
                    openAcceptPayment(appt, { closeVisit: false })
                  }}
                  className="inline-flex min-h-11 items-center gap-1 rounded-md bg-warning/15 border border-warning/30 px-2 py-1 text-[10px] font-semibold text-warning hover:bg-warning/25 transition-colors"
                >
                  <Wallet size={10} />
                  Оплатить
                </button>
              ) : (
                <Badge variant="warning" size="xs">Не оплачено</Badge>
              )}
              <button
                type="button"
                title="Следующий статус"
                onClick={(e) => advanceStatus(appt, e)}
                className="inline-flex min-h-10 items-center"
              >
                <Badge variant="default" size="xs">{sc.label || (sc as any).l}</Badge>
              </button>
            </div>
          </div>
        )}
      </motion.div>
    )
  }

  const stats = [
    { label: 'Всего', value: dayStats.total, icon: <Calendar size={14} />, variant: 'info' },
    { label: 'Запись', value: dayStats.scheduled, icon: <Clock size={14} />, variant: 'warning' },
    { label: 'Подтверждено', value: dayStats.confirmed, icon: <CheckCircle size={14} />, variant: 'success' },
    { label: 'Пришёл', value: dayStats.arrived, icon: <UserIcon size={14} />, variant: 'warning' },
    { label: 'В кресле', value: dayStats.inChair, icon: <Stethoscope size={14} />, variant: 'gold' },
    { label: 'Готово', value: dayStats.done, icon: <CheckCircle size={14} />, variant: 'success' },
  ]

  return (
    <motion.div data-onboarding="clinic-schedule" data-testid="schedule-page" data-loading={crmLoading ? 'true' : 'false'} variants={stagger} initial="hidden" animate="show" className="dv-page max-w-7xl mx-auto space-y-4 px-3 sm:px-4 lg:px-6 py-4 md:py-6">
      {crmLoading && (
        <div className="rounded-xl border border-bdr-subtle bg-surface-2/60 px-4 py-3 text-sm text-txt-secondary flex items-center gap-2">
          <Loader2 size={16} className="animate-spin text-dv-gold shrink-0" />
          Загружаем расписание и пациентов…
        </div>
      )}
      {crmError && !crmLoading && (
        <div className="rounded-xl border border-error/30 bg-error/10 px-4 py-3 text-sm text-txt-primary flex flex-wrap items-center gap-3">
          <span className="flex-1">Не удалось загрузить данные клиники. Проверьте соединение и попробуйте снова.</span>
          <Button size="sm" variant="secondary" onClick={() => refetchCore()}>Повторить</Button>
        </div>
      )}
      {toast && (
        <div className={cn('fixed dv-float-above-nav right-4 z-50 px-4 py-3 rounded-xl text-sm font-medium shadow-lg animate-fade-up max-w-[calc(100vw-2rem)]',
          toast.type === 'success' && 'bg-success text-white',
          toast.type === 'error' && 'bg-error text-white',
          toast.type === 'warning' && 'bg-warning text-surface-0',
          toast.type === 'info' && 'bg-info text-white',
        )}>{toast.msg}</div>
      )}

      {/* Header */}
      <motion.div variants={fadeUp}>
        <PageHeader
          eyebrow="КЛИНИКА · УПРАВЛЕНИЕ ЗАПИСЬЮ"
          title="Расписание"
          subtitle="Управление записями и лист ожидания"
          icon={<Calendar size={20} />}
          actions={
            <div className="flex flex-wrap gap-2 items-center justify-start sm:justify-end">
              <Badge variant="outline" className="max-w-[190px] truncate">
                {activeClinic && 'name' in activeClinic && activeClinic.name ? activeClinic.name : 'Клиника'}
              </Badge>
              <Button variant="secondary" aria-label="Печать дня" title="Печать дня" onClick={printDaySchedule} icon={<Printer size={14} />}>
                <span className="hidden sm:inline">Печать дня</span>
              </Button>
              <Button variant="secondary" aria-label="Z-отчёт" title="Z-отчёт" onClick={printZReport} icon={<ClipboardCheck size={14} />}>
                <span className="hidden sm:inline">Z-отчёт</span>
              </Button>
              {canOpenCashier && (
                <Button variant="secondary" aria-label="Касса" title="Касса" onClick={() => navigate('/crm/cashier')} icon={<DollarSign size={14} />}>
                  <span className="hidden sm:inline">Касса</span>
                </Button>
              )}
              {!readOnly && (
                <>
                  <Button onClick={openNew} icon={<Plus size={14} />} className="hidden sm:inline-flex">Новая запись</Button>
                  <Button onClick={openNew} icon={<Plus size={14} />} className="sm:hidden !px-3">Новая</Button>
                </>
              )}
              {canManageScheduleBoard && (
                <Button variant="secondary" onClick={() => { setWaitForm(EMPTY_WAIT); setEditWaitId(null); setWaitModalOpen(true) }} icon={<ListOrdered size={14} />}>
                  <span className="hidden sm:inline">Лист ожидания</span>
                  <span className="sm:hidden">Ожидание</span>
                  {dayWaitList.length > 0 && <Badge variant="error" size="xs">{dayWaitList.length}</Badge>}
                </Button>
              )}
            </div>
          }
        />
      </motion.div>

      <WorkspaceRoleStart
        roleLabel={clinicRoleGuide.role}
        heading={clinicRoleGuide.heading}
        description={clinicRoleGuide.description}
        steps={clinicRoleGuide.steps}
        actionLabel={clinicRoleGuide.actionLabel}
        onAction={clinicRoleGuide.action}
      />

      {(offline || pendingSync > 0) && (
        <motion.div variants={fadeUp} className="flex items-center gap-2 px-3 py-2 rounded-xl border border-warning/30 bg-warning/10 text-sm text-txt-primary">
          {offline ? <WifiOff size={16} className="text-warning" /> : <CloudOff size={16} className="text-warning" />}
          <span className="flex-1">
            {offline ? 'Офлайн-режим: правки сохраняются в очередь синка.' : `Очередь синка: ${pendingSync}`}
          </span>
          {!offline && pendingSync > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                try {
                  const r = await flushSyncQueue(activeSyncContext)
                  setPendingSync(getSyncQueue().length)
                  if (r.flushed > 0) {
                    await queryClient.invalidateQueries({ queryKey: [...queryKeys.appointments, clinicId] })
                    showToast(`Синхронизировано: ${r.flushed}`, 'success')
                  } else {
                    showToast(r.remaining > 0 ? 'Нет записей для синхронизации в этой клинике' : 'Нечего синхронизировать', 'info')
                  }
                } catch {
                  setPendingSync(getSyncQueue().length)
                  showToast('Не удалось завершить синхронизацию. Повторите попытку.', 'error')
                }
              }}
            >
              Синхронизировать
            </Button>
          )}
        </motion.div>
      )}

      {/* Tabs */}
      <motion.div data-onboarding="clinic-schedule-navigation" variants={fadeUp} className="rounded-2xl border border-bdr-subtle bg-surface-1/80 p-1.5 shadow-sm">
        <Tabs
          ariaLabel="Разделы расписания клиники"
          tabs={[
            { id: 'schedule', label: 'Расписание', icon: <Calendar size={14} /> },
            { id: 'waiting', label: `Лист ожидания`, count: dayWaitList.length },
            { id: 'online', label: 'Онлайн-запись', icon: <Globe size={14} />, count: pendingBookings.length },
          ]}
          active={activeTab}
          onChange={setActiveTab}
        />
      </motion.div>

      {activeTab === 'schedule' ? (
        <>
          <WorkflowCoachCard
            topic="clinicSchedule"
            title="Запись: заявка, подтверждение и фактический визит"
            summary="Расписание показывает не только свободное время, но и реальный этап визита. Следующее действие зависит от ответа пациента и фактического прибытия."
            steps={[
              { title: "Подберите правильный слот", detail: "Проверьте пациента, филиал, врача, услугу, длительность и доступность кресла. Цена должна соответствовать прайсу, а запись — реальной мощности клиники." },
              { title: "Сохраните запись и подтвердите её", detail: "После создания записи отправьте подтверждение доступным каналом и дождитесь ответа пациента. Статус scheduled или pending означает планирование, а не согласованный визит." },
              { title: "Отметьте прибытие, перенос или неявку", detail: "Статус arrived используйте только после фактического прибытия. Перенос, отмена и неявка должны отражать реальное событие и не оставаться активной записью по ошибке." },
              { title: "Передайте визит медицинской команде", detail: "Когда пациент в кресле, врач фиксирует фактический приём и выполненные процедуры. После визита создайте следующий шаг или контрольную запись." },
            ]}
            warning="scheduled / confirmed / arrived / in_chair / done — разные этапы. Созданная запись не доказывает, что пациент пришёл или приём состоялся."
            className="mb-3"
          />
          {/* Controls bar */}
          <motion.div data-onboarding="clinic-schedule-controls" variants={fadeUp} className="flex flex-col gap-3 rounded-2xl border border-bdr-subtle bg-surface-1 p-3 shadow-sm sm:p-4">
            <div className="flex items-center gap-2 flex-wrap">
              <Button variant="ghost" size="icon-sm" aria-label="Назад" onClick={() => shiftPeriod(-1)} className="!min-w-11 !min-h-11"><ChevronLeft size={16} /></Button>
              <DatePicker value={selDate} onChange={e => setSelDate(e.target.value)}
                size="sm" aria-label="Дата"
                className="!h-10 !min-h-10 !text-sm bg-white/[0.04] border-bdr-subtle min-w-0" />
              <Button variant="ghost" size="icon-sm" aria-label="Вперёд" onClick={() => shiftPeriod(1)} className="!min-w-11 !min-h-11"><ChevronRight size={16} /></Button>
              <Button variant="outline" size="sm" onClick={() => setSelDate(today())} className="!min-h-10">Сегодня</Button>

              <div role="group" aria-label="Период расписания" className="inline-flex rounded-xl border border-bdr-subtle bg-surface-2/60 p-1">
                {([['day', 'День'], ['week', 'Неделя']] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={periodMode === key} onClick={() => setPeriodMode(key)}
                    className={cn('min-h-10 dv-touch-target rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/60',
                      periodMode === key ? 'bg-dv-gold/15 text-dv-gold shadow-sm' : 'text-txt-muted hover:text-txt-secondary')}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Input placeholder="Поиск..." value={searchAppts} onChange={e => setSearchAppts(e.target.value)}
                icon={<Search size={14} />} className="!w-full sm:!w-40 !h-9 min-w-0" />

              {doctors.length > 1 && (
                <Select value={selectedDoctorFilter} onChange={e => setSelectedDoctorFilter(e.target.value)}
                  options={[{ value: 'all', label: 'Все врачи' }, ...doctors.map(d => ({ value: d.id, label: d.name }))]}
                  className="!w-full sm:!w-44 !h-8 min-w-0" />
              )}

              {canManageScheduleBoard && (
                <div role="group" aria-label="Группировка расписания" className="inline-flex max-w-full overflow-x-auto rounded-xl border border-bdr-subtle bg-surface-2/60 p-1">
                  {([
                    { key: 'doctors' as const, label: 'Врачи', labelFull: 'По врачам' },
                    { key: 'chairs' as const, label: 'Кресла', labelFull: 'По креслам' },
                    { key: 'single' as const, label: 'Общий', labelFull: 'Общий' },
                  ]).map(m => (
                    <button key={m.key} type="button" aria-pressed={viewMode === m.key} onClick={() => setViewMode(m.key)}
                      className={cn('min-h-10 dv-touch-target rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/60 sm:px-3',
                        viewMode === m.key ? 'bg-dv-gold/15 text-dv-gold shadow-sm' : 'text-txt-muted hover:text-txt-secondary')}>
                      <span className="sm:hidden">{m.label}</span>
                      <span className="hidden sm:inline">{m.labelFull}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </motion.div>

          {periodMode === 'week' ? (
            <motion.div variants={fadeUp} className="dv-scroll-x overflow-x-auto overscroll-x-contain rounded-xl">
              <div className="grid grid-cols-7 gap-2 min-w-[560px] sm:min-w-[640px] md:min-w-[700px]">
                {weekDates.map((d, i) => {
                  const appts = weekApptsByDate[d] || []
                  const [, mo, dd] = d.split('-')
                  const isToday = d === today()
                  const isSelected = d === selDate
                  return (
                    <div key={d} className="flex min-h-[320px] flex-col overflow-hidden rounded-2xl border border-bdr-subtle bg-surface-1 shadow-sm">
                      <button
                        type="button"
                        onClick={() => { setSelDate(d); setPeriodMode('day') }}
                        className={cn('px-2 py-2 text-center border-b border-bdr-subtle transition-colors hover:bg-dv-gold/[0.06]',
                          isSelected && 'bg-dv-gold/10', isToday && 'ring-1 ring-inset ring-dv-gold/40')}
                      >
                        <p className="text-2xs font-semibold text-txt-muted">{WEEKDAY_LABELS[i]}</p>
                        <p className={cn('text-sm font-bold', isToday ? 'text-dv-gold' : 'text-txt-primary')}>{dd}.{mo}</p>
                        <p className="text-2xs text-txt-muted">{appts.length} зап.</p>
                      </button>
                      <div className="flex-1 p-1.5 space-y-1 overflow-y-auto" style={{ maxHeight: 480 }}>
                        {appts.length === 0 ? (
                          <p className="text-2xs text-txt-ghost text-center pt-4">Нет записей</p>
                        ) : (
                          appts.map(a => renderAppointmentBlock(a, true))
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </motion.div>
          ) : (
            <>
              {/* Stats */}
                      <motion.div variants={fadeUp} className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6">
                {stats.map((s) => (
                  <StatCard
                    key={s.label}
                    label={s.label}
                    value={s.value}
                    icon={s.icon}
                    tone={s.variant as StatTone}
                    className="h-full"
                  />
                ))}
              </motion.div>

              {/* Doctor / chair columns */}
              {viewMode === 'chairs' ? (
                chairs.length > 0 ? (
                  <motion.div variants={fadeUp} className="overflow-x-auto overscroll-x-contain">
                    <div
                      className="grid gap-3"
                      style={{
                        gridTemplateColumns: chairs.length === 1
                          ? 'minmax(0, 1fr)'
                          : `repeat(${Math.min(chairs.length, 4)}, minmax(min(100%, 260px), 1fr))`,
                        minWidth: chairs.length > 1 ? `${Math.min(chairs.length, 4) * 260}px` : undefined,
                      }}
                    >
                      {chairs.map((chair) => {
                        const chairAppts = dayAppts.filter((a) => a.chairId === chair.id)
                        return (
                          <Card key={chair.id} padding="none" className="overflow-hidden border border-bdr-subtle bg-surface-1 shadow-sm">
                            <div className="flex items-center gap-2.5 border-b border-bdr-subtle bg-gradient-to-r from-dv-gold/[0.08] to-transparent px-4 py-3">
                              <Stethoscope size={16} className="text-dv-gold" />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-txt-primary truncate">{chair.name}</p>
                                <p className="text-2xs text-txt-muted">{chairAppts.length} записей</p>
                              </div>
                            </div>
                            <div className="overflow-y-auto" style={{ maxHeight: 520 }}>
                              {HOURS.filter((h) => h >= WORK_START && h <= WORK_END).map((time) => {
                                const slotAppts = chairAppts.filter((a) => a.time === time)
                                const min = timeToMinutes(time)
                                const isLunch = min >= 720 && min < 780
                                return (
                                  <div
                                    key={time}
                                    onDragOver={(e) => e.preventDefault()}
                                    onDrop={async (e) => {
                                      e.preventDefault()
                                      if (!dragged) return
                                      try {
                                        const saved = await upsertAppointment({ ...dragged, time, date: selDate, chairId: chair.id, chairName: chair.name })
                                        showToast((saved as any)?.__queuedOffline
                                          ? 'Перенос сохранён на устройстве и отправится после восстановления сети'
                                          : 'Перенесено на кресло', (saved as any)?.__queuedOffline ? 'warning' : 'success')
                                      } catch (err: any) {
                                        const msg = String(err?.message || '')
                                        if (msg.includes('Конфликт') || msg.includes('конфликт')) {
                                          const d = dragged
                                          setOverbookConfirm({
                                            message: `${msg}\n\nПеренести всё равно?`,
                                            retry: async () => {
                                              const saved = await upsertAppointment({ ...d, time, date: selDate, chairId: chair.id, chairName: chair.name, force: true })
                                              showToast((saved as any)?.__queuedOffline
                                                ? 'Перенос сохранён на устройстве и отправится после восстановления сети'
                                                : 'Перенесено с овербукингом', 'warning')
                                            },
                                          })
                                        } else {
                                          showToast(msg || 'Не удалось перенести', 'error')
                                        }
                                      }
                                      setDragged(null)
                                    }}
                                    onClick={() => slotAppts.length === 0 && !isLunch && openSlotBooking(time, form.doctorId || doctors[0]?.id || '', chair.id)}
                                    className={cn('flex border-b border-bdr-subtle transition-colors',
                                      slotAppts.length === 0 && !isLunch && 'cursor-pointer hover:bg-dv-gold/[0.03]')}
                                    style={{ minHeight: HOUR_HEIGHT }}
                                  >
                                    <div className="w-12 shrink-0 px-1 text-center text-2xs font-semibold text-txt-muted pt-2.5 border-r border-bdr-subtle">{time}</div>
                                    <div className="flex-1 p-1">
                                      {isLunch ? (
                                        <p className="text-2xs text-dv-gold/40 italic text-center pt-3">Обед</p>
                                      ) : slotAppts.length === 0 ? (
                                        <p className="text-2xs text-txt-ghost text-center pt-3">Свободно</p>
                                      ) : (
                                        slotAppts.map((a) => renderAppointmentBlock(a))
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </Card>
                        )
                      })}
                    </div>
                  </motion.div>
                ) : (
                  <EmptyState icon={<Stethoscope size={32} />} title="Нет кресел" description="Кресла появятся автоматически после первого открытия расписания" />
                )
              ) : doctorColumns.length > 0 ? (
                <motion.div variants={fadeUp} className="overflow-x-auto overscroll-x-contain">
                  <div
                    className="grid gap-3"
                    style={{
                      gridTemplateColumns: viewMode === 'doctors'
                        ? (doctorColumns.length === 1
                          ? 'minmax(0, 1fr)'
                          : `repeat(${Math.min(doctorColumns.length, 4)}, minmax(min(100%, 260px), 1fr))`)
                        : '1fr',
                      minWidth: viewMode === 'doctors' && doctorColumns.length > 1
                        ? `${Math.min(doctorColumns.length, 4) * 260}px`
                        : undefined,
                    }}
                  >
                  {doctorColumns.map(doc => {
                    const docAppts = dayAppts.filter(a => a.doctorId === doc.id)
                    return (
                      <Card key={doc.id} padding="none" className="overflow-hidden border border-bdr-subtle bg-surface-1 shadow-sm">
                        <div className="flex items-center gap-2.5 border-b border-bdr-subtle bg-gradient-to-r from-dv-gold/[0.08] to-transparent px-4 py-3">
                          <Avatar name={doc.name || '?'} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-txt-primary truncate">{doc.name}</p>
                            <p className="text-2xs text-txt-muted">{doc.spec || 'Врач'} · {docAppts.length} записей</p>
                          </div>
                        </div>
                        <div className="overflow-y-auto" style={{ maxHeight: 520 }}>
                          {HOURS.filter(h => h >= WORK_START && h <= WORK_END).map(time => {
                            const slotAppts = docAppts.filter(a => a.time === time)
                            const min = timeToMinutes(time)
                            const isLunch = min >= 720 && min < 780
                            return (
                              <div key={time}
                                onDragOver={e => e.preventDefault()}
                                onDrop={e => handleDrop(e, time, doc.id)}
                                onClick={() => slotAppts.length === 0 && !isLunch && openSlotBooking(time, doc.id)}
                                className={cn('flex border-b border-bdr-subtle transition-colors',
                                  slotAppts.length === 0 && !isLunch && 'cursor-pointer hover:bg-dv-gold/[0.03]')}
                                style={{ minHeight: HOUR_HEIGHT }}>
                                <div className="w-12 shrink-0 px-1 text-center text-2xs font-semibold text-txt-muted pt-2.5 border-r border-bdr-subtle">{time}</div>
                                <div className="flex-1 p-1">
                                  {isLunch ? (
                                    <p className="text-2xs text-dv-gold/40 italic text-center pt-3">Обед</p>
                                  ) : slotAppts.length === 0 ? (
                                    <p className="text-2xs text-txt-ghost text-center pt-3">Свободно</p>
                                  ) : (
                                    slotAppts.map(a => renderAppointmentBlock(a))
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </Card>
                    )
                  })}
                  </div>
                </motion.div>
              ) : (
                <EmptyState
                  icon={<Calendar size={32} />}
                  title="Нет врачей"
                  description="Добавьте сотрудников с ролью «Врач», чтобы отобразить расписание"
                  action={
                    <Button size="sm" onClick={() => navigate('/crm/staff')} icon={<Plus size={14} />}>
                      Перейти к сотрудникам
                    </Button>
                  }
                />
              )}
            </>
          )}
        </>
      ) : activeTab === 'waiting' ? (
        /* Waiting List */
        <motion.div variants={fadeUp}>
          <Card padding="none">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-bdr-subtle">
              <div className="flex items-center gap-2">
                <ListOrdered size={16} className="text-dv-gold" />
                <span className="text-sm font-semibold text-txt-primary">Лист ожидания</span>
                <Badge variant="gold" size="xs">{dayWaitList.length}</Badge>
              </div>
              <Button size="sm" onClick={() => { setWaitForm(EMPTY_WAIT); setEditWaitId(null); setWaitModalOpen(true) }} icon={<Plus size={14} />}>Добавить</Button>
            </div>
            {dayWaitList.length === 0 ? (
              <EmptyState icon={<ListOrdered size={32} />} title="Лист ожидания пуст" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-bdr-subtle">
                      {['Пациент', 'Телефон', 'Врач', 'Время', 'Услуга', 'Действия'].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-txt-muted uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dayWaitList.map(w => (
                      <tr key={w.id} className="border-b border-bdr-subtle hover:bg-white/[0.02] transition-colors">
                        <td className="px-4 py-2.5 font-medium text-txt-primary">{(w as any).patientName || '—'}</td>
                        <td className="px-4 py-2.5 text-txt-secondary">{(w as any).patientPhone || '—'}</td>
                        <td className="px-4 py-2.5 text-dv-gold">{(w as any).doctorName || 'Любой'}</td>
                        <td className="px-4 py-2.5 text-txt-secondary">{(w as any).preferredTime || '—'} {(w as any).preferredDate ? `(${(w as any).preferredDate})` : ''}</td>
                        <td className="px-4 py-2.5 text-txt-secondary">{(w as any).preferredService || '—'}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex gap-1">
                            <Button size="icon-xs" variant="ghost" onClick={() => handlePromoteFromWait(w)} title="Записать" className="!min-w-11 !min-h-11"><CheckCircle size={13} className="text-success" /></Button>
                            <Button size="icon-xs" variant="ghost" onClick={() => { const ww = w as any; setEditWaitId(w.id); setWaitForm({ patientId: ww.patientId || '', patientName: ww.patientName || '', patientPhone: ww.patientPhone || '', doctorId: ww.doctorId || '', preferredDate: ww.preferredDate || '', preferredTime: ww.preferredTime || '', preferredService: ww.preferredService || '', notes: ww.notes || '' }); setWaitModalOpen(true) }} title="Редактировать" className="!min-w-11 !min-h-11"><GripVertical size={13} className="text-dv-gold" /></Button>
                            <Button size="icon-xs" variant="ghost" onClick={() => handleDeleteWait(w.id)} title="Удалить" className="!min-w-11 !min-h-11"><Trash2 size={13} className="text-error" /></Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </motion.div>
      ) : (
        /* Online bookings */
        <motion.div variants={fadeUp}>
          <Card padding="none">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-bdr-subtle">
              <div className="flex items-center gap-2">
                <Globe size={16} className="text-dv-gold" />
                <span className="text-sm font-semibold text-txt-primary">Онлайн-заявки</span>
                <Badge variant="gold" size="xs">{pendingBookings.length}</Badge>
              </div>
              {clinic?.id && (
                <Button size="sm" variant="outline" onClick={() => window.open(`/book/${clinic.id}`, '_blank')}>
                  Страница записи
                </Button>
              )}
            </div>
            {pendingBookings.length === 0 ? (
              <EmptyState
                icon={<Globe size={32} />}
                title="Нет новых заявок"
                description="Поделитесь ссылкой онлайн-записи с пациентами — заявки появятся здесь"
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-bdr-subtle">
                      {['Пациент', 'Телефон', 'Дата', 'Время', 'Врач', 'Услуга', 'Действия'].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-txt-muted uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pendingBookings.map((b) => (
                      <tr key={b.id} className="border-b border-bdr-subtle hover:bg-white/[0.02] transition-colors">
                        <td className="px-4 py-2.5 font-medium text-txt-primary">{b.patientName || '—'}</td>
                        <td className="px-4 py-2.5 text-txt-secondary">{b.patientPhone || b.phone || '—'}</td>
                        <td className="px-4 py-2.5 text-txt-secondary">{b.date ? b.date.split('-').reverse().join('.') : '—'}</td>
                        <td className="px-4 py-2.5 text-txt-secondary">{b.time || '—'}</td>
                        <td className="px-4 py-2.5 text-dv-gold">{(b as any).doctorName || 'Любой'}</td>
                        <td className="px-4 py-2.5 text-txt-secondary">{b.serviceName || '—'}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex gap-1">
                            <Button size="icon-xs" variant="ghost" onClick={() => handleConfirmBooking(b)} title="Подтвердить" className="!min-w-11 !min-h-11">
                              <CheckCircle size={13} className="text-success" />
                            </Button>
                            <Button size="icon-xs" variant="ghost" onClick={() => handleRejectBooking(b.id)} title="Отклонить" className="!min-w-11 !min-h-11">
                              <XCircle size={13} className="text-error" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </motion.div>
      )}

      {/* Appointment Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editAppt ? 'Редактировать запись' : 'Новая запись'} size="lg" className="max-md:!w-[calc(100vw-1rem)] max-md:!max-h-[calc(100vh-2rem)] max-md:!m-2">
        <form onSubmit={handleSubmit} className="space-y-3 overflow-y-auto">
          {!showNewPatient ? (
            <>
              <Select label="Пациент" value={form.patientId} onChange={e => setForm({ ...form, patientId: e.target.value })} options={patientOptions} required />
              <button type="button" onClick={() => setShowNewPatient(true)} className="w-full py-2 rounded-lg border border-dashed border-dv-gold/40 text-dv-gold text-xs font-semibold hover:bg-dv-gold/5 transition-colors">
                + Добавить нового пациента
              </button>
            </>
          ) : (
            <div className="p-3 rounded-xl bg-dv-gold/5 border border-dv-gold/20 space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-sm font-semibold text-dv-gold">Новый пациент</span>
                <button type="button" onClick={() => { setShowNewPatient(false); setNewPatient(EMPTY_PATIENT) }} className="text-xs text-txt-muted hover:text-txt-primary">Выбрать из списка</button>
              </div>
              <Input label="ФИО *" value={newPatient.name} onChange={e => setNewPatient({ ...newPatient, name: e.target.value })} placeholder="Иванов Иван Иванович" required />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input label="Телефон" value={newPatient.phone} onChange={e => setNewPatient({ ...newPatient, phone: e.target.value })} placeholder="+7 777 000 00 00" />
                <Input label="Дата рождения" type="date" value={newPatient.dob} onChange={e => setNewPatient({ ...newPatient, dob: e.target.value })} />
              </div>
              <Input label="ИИН" value={newPatient.iin} onChange={e => setNewPatient({ ...newPatient, iin: e.target.value })} placeholder="12 цифр" maxLength={12} error={newPatientIinError} />
            </div>
          )}

          <Select label="Врач" value={form.doctorId} onChange={e => setForm({ ...form, doctorId: e.target.value })} options={doctorOptions} />
          <Select
            label="Кресло"
            value={form.chairId}
            onChange={e => setForm({ ...form, chairId: e.target.value })}
            options={[{ value: '', label: '— Без кресла —' }, ...chairs.map((c) => ({ value: c.id, label: c.name }))]}
          />
          <Select label="Услуга из прайса" value={form.service}
            onChange={e => {
              const svc = pricedServices.find(s => s.id === e.target.value)
              setForm({ ...form, service: e.target.value })
              if (svc) {
                // Длительность подставляем только у новой записи: у уже
                // существующей врач мог развести время под себя.
                const snapped = editAppt ? undefined : snapDuration(svc.durationMin)
                setForm(f => ({
                  ...f,
                  serviceName: svc.name,
                  servicePrice: svc.clinicPrice,
                  ...(snapped ? { duration: snapped } : {}),
                }))
              }
            }}
            options={serviceOptions} required={!editAppt} />

          <div className={cn('grid grid-cols-1 gap-2', editAppt ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
            <Select label="Время" value={form.time} onChange={e => setForm({ ...form, time: e.target.value })} options={HOURS.map(h => ({ value: h, label: h }))} required />
            <Select label="Длительность" value={String(form.duration)} onChange={e => setForm({ ...form, duration: Number(e.target.value) })} options={[{ value: '30', label: '30 мин' }, { value: '45', label: '45 мин' }, { value: '60', label: '1 час' }, { value: '90', label: '1.5 ч' }, { value: '120', label: '2 часа' }]} />
            {editAppt && (
              <Select label="Статус" value={form.status} onChange={e => setForm({ ...form, status: e.target.value })} options={Object.entries(STATUS_CFG).map(([k, v]) => ({ value: k, label: v.label }))} />
            )}
          </div>

          {/* Diagnosis/tooth belong to the visit itself, not the booking —
              asking for them while just reserving a slot means guessing before
              the patient has even been seen. Shown only once there's an
              appointment on record to attach findings to. */}
          {editAppt && (
            <>
              <div className="space-y-1">
                <label className="text-2xs font-semibold text-txt-muted uppercase">Диагноз (МКБ-10)</label>
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-txt-muted" />
                  <input
                    placeholder="Введите код или название диагноза..."
                    value={form.diagnosis}
                    onChange={e => setForm({ ...form, diagnosis: e.target.value })}
                    className="w-full pl-9"
                    list="icd10-suggestions"
                  />
                  <datalist id="icd10-suggestions">
                    {DENTAL_ICD10.filter(d =>
                      d.code.toLowerCase().includes(form.diagnosis.toLowerCase()) ||
                      d.name.toLowerCase().includes(form.diagnosis.toLowerCase())
                    ).map(d => (
                      <option key={d.code} value={`${d.code} — ${d.name}`} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-2xs font-semibold text-txt-muted uppercase">Зуб (номер по FDI)</label>
                <select
                  className="dv-select"
                  value={form.toothNumber}
                  onChange={e => setForm({ ...form, toothNumber: e.target.value })}
                >
                  <option value="">— Выберите зуб —</option>
                  <optgroup label="Верхняя челюсть (правая)">
                    {[18,17,16,15,14,13,12,11].map(n => (
                      <option key={n} value={n}>{n} — {TOOTH_NAMES[n]}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Верхняя челюсть (левая)">
                    {[21,22,23,24,25,26,27,28].map(n => (
                      <option key={n} value={n}>{n} — {TOOTH_NAMES[n]}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Нижняя челюсть (левая)">
                    {[31,32,33,34,35,36,37,38].map(n => (
                      <option key={n} value={n}>{n} — {TOOTH_NAMES[n]}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Нижняя челюсть (правая)">
                    {[41,42,43,44,45,46,47,48].map(n => (
                      <option key={n} value={n}>{n} — {TOOTH_NAMES[n]}</option>
                    ))}
                  </optgroup>
                </select>
              </div>
            </>
          )}

          <Input label="Заметки" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Дополнительная информация" />

          {editAppt && (
            <div className={cn(
              'rounded-xl border p-3 flex items-center justify-between gap-3',
              editAppt.paymentStatus === 'paid'
                ? 'border-emerald-400/30 bg-emerald-400/5'
                : editAppt.paymentStatus === 'partial'
                  ? 'border-amber-400/30 bg-amber-400/5'
                  : 'border-warning/30 bg-warning/5',
            )}>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-txt-primary">
                  {editAppt.paymentStatus === 'paid'
                    ? 'Оплачено'
                    : editAppt.paymentStatus === 'partial'
                      ? 'Частичная оплата'
                      : 'Не оплачено'}
                </p>
                <p className="text-[11px] text-txt-muted truncate">
                  {canTakePayment
                    ? (suggestedPayAmount(editAppt) > 0
                      ? `Сумма: ${Number(suggestedPayAmount(editAppt)).toLocaleString('ru-RU')} ₸`
                      : 'Укажите услугу или введите сумму')
                    : 'Статус оплаты · приём оплаты — у администратора'}
                </p>
              </div>
              {editAppt.paymentStatus === 'paid' ? (
                <Badge variant="success" size="sm">Оплачено</Badge>
              ) : editAppt.paymentStatus === 'partial' ? (
                <Badge variant="warning" size="sm">Частично</Badge>
              ) : canTakePayment ? (
                <Button
                  type="button"
                  size="sm"
                  icon={<Wallet size={14} />}
                  onClick={() => openAcceptPayment(editAppt, { closeVisit: !['done', 'cancelled'].includes(String(editAppt.status)) })}
                >
                  {['done', 'cancelled'].includes(String(editAppt.status)) ? 'Принять оплату' : 'Оплатить и закрыть приём'}
                </Button>
              ) : (
                <Badge variant="warning" size="sm">Не оплачено</Badge>
              )}
            </div>
          )}

          <div className="flex gap-2 pt-2 flex-wrap">
            <Button type="submit" className="flex-1" disabled={submitting}>{submitting ? 'Сохранение…' : (editAppt ? 'Сохранить' : 'Создать запись')}</Button>
            {editAppt && !['done', 'cancelled'].includes(editAppt.status) && (
              <Button type="button" variant="secondary" icon={<ClipboardCheck size={14} />} onClick={() => openCloseVisit(editAppt)}>
                Закрыть приём
              </Button>
            )}
            {editAppt && <Button type="button" variant="danger" onClick={handleDelete} icon={<Trash2 size={14} />} aria-label="Удалить запись" />}
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>Отмена</Button>
          </div>
        </form>
      </Modal>

      <Modal open={closeOpen} onClose={() => setCloseOpen(false)} title="Закрыть приём" size="lg" className="max-md:!w-[calc(100vw-1rem)] max-md:!max-h-[calc(100vh-2rem)] max-md:!m-2">
        {closeAppt && (
          <div className="space-y-4 overflow-y-auto">
            <p className="text-sm text-txt-secondary">
              Укажите выполненные услуги и заметки. При включённом авто-списании материалы уйдут со склада.
            </p>
            <Input
              label="Заметки врача"
              value={closeNotes}
              onChange={(e) => setCloseNotes(e.target.value)}
              placeholder="Лечение, рекомендации, швы…"
            />
            <div className="space-y-2">
              <p className="text-xs font-semibold text-txt-muted uppercase tracking-wider">Услуги</p>
              {closeServices.map((s, idx) => (
                <div key={idx} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                  <Input
                    label="Услуга"
                    value={s.name}
                    onChange={(e) => {
                      const next = [...closeServices]
                      next[idx] = { ...next[idx], name: e.target.value }
                      setCloseServices(next)
                    }}
                    className="flex-1"
                  />
                  <Input
                    label="Цена"
                    type="number"
                    value={s.price || ''}
                    onChange={(e) => {
                      const next = [...closeServices]
                      next[idx] = { ...next[idx], price: Number(e.target.value) }
                      setCloseServices(next)
                    }}
                    className="w-full sm:w-28"
                  />
                  <Button variant="ghost" size="icon-sm" icon={<Trash2 size={14} />} onClick={() => setCloseServices(closeServices.filter((_, i) => i !== idx))} aria-label="Удалить услугу" className="!min-w-11 !min-h-11" />
                </div>
              ))}
              <div className="flex gap-2 flex-wrap">
                <Select
                  label="Из прайса"
                  value=""
                  onChange={(e) => {
                    const opt = pricedServices.find((p) => p.id === e.target.value)
                    if (!opt) return
                    setCloseServices([...closeServices, {
                      code: opt.id,
                      name: opt.name,
                      price: opt.clinicPrice,
                      matCost: opt.clinicMatCost,
                    }])
                  }}
                  options={closeServiceOptions}
                />
                <Button
                  variant="secondary"
                  className="self-end"
                  onClick={() => setCloseServices([...closeServices, { name: '', price: 0, matCost: 0 }])}
                >
                  Своя строка
                </Button>
              </div>
              <p className="text-sm font-semibold text-dv-gold">
                Итого: {closeServices.reduce((s, x) => s + Number(x.price || 0), 0).toLocaleString('ru-RU')} ₸
              </p>
            </div>
            <div className="flex flex-col gap-2">
              {canTakePayment && (
                <Button
                  className="w-full"
                  disabled={closeSaving}
                  icon={<Wallet size={16} />}
                  onClick={() => {
                    const total = closeServices.reduce((s, x) => s + Number(x.price || 0), 0)
                    openAcceptPayment(
                      { ...closeAppt, servicePrice: total || closeAppt.servicePrice },
                      { closeVisit: true },
                    )
                    setCloseOpen(false)
                  }}
                >
                  Принять оплату и завершить
                </Button>
              )}
              <div className="flex flex-wrap gap-2">
                <Button className="flex-1" variant={canTakePayment ? 'secondary' : undefined} disabled={closeSaving} onClick={handleCloseVisit}>
                  {closeSaving ? 'Сохранение…' : canTakePayment ? 'Завершить без оплаты' : 'Завершить приём'}
                </Button>
                <Button variant="ghost" onClick={() => setCloseOpen(false)}>Отмена</Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <AcceptPaymentModal
        open={payOpen}
        onClose={() => { setPayOpen(false); setPayAppt(null) }}
        patientName={
          patients.find((p) => p.id === payAppt?.patientId)?.name
          || payAppt?.patientName
          || 'Пациент'
        }
        serviceLabel={String(payAppt?.serviceName || payAppt?.service || payAppt?.reason || '')}
        diagnosis={payAppt?.diagnosis || ''}
        toothNumber={payAppt?.toothNumber || ''}
        suggestedAmount={suggestedPayAmount(payAppt, payDefaultClose ? closeServices : undefined)}
        defaultMethod={PAY_METHODS[1] || PAY_METHODS[0]}
        allowCloseVisit={payDefaultClose || !!(payAppt && !['done', 'cancelled'].includes(String(payAppt.status)))}
        defaultCloseVisit={payDefaultClose}
        saving={paySaving}
        clinicId={clinicId}
        appointmentId={payAppt?.id}
        patientId={payAppt?.patientId}
        onConfirm={handleAcceptPayment}
      />

      {/* Waiting List Modal */}
      <Modal open={waitModalOpen} onClose={() => setWaitModalOpen(false)} title={editWaitId ? 'Редактировать запись' : 'Добавить в лист ожидания'} className="max-md:!w-[calc(100vw-1rem)] max-md:!max-h-[calc(100vh-2rem)] max-md:!m-2">
        <div className="space-y-3 overflow-y-auto">
          <Select label="Пациент (из базы)" value={waitForm.patientId}
            onChange={e => { const p = patients.find(pt => pt.id === e.target.value); setWaitForm({ ...waitForm, patientId: e.target.value, patientName: p?.name || waitForm.patientName, patientPhone: p?.phone || waitForm.patientPhone }) }}
            options={[{ value: '', label: '— Или введите вручную —' }, ...patients.map(p => ({ value: p.id, label: p.name }))]} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Input label="ФИО пациента *" value={waitForm.patientName} onChange={e => setWaitForm({ ...waitForm, patientName: e.target.value })} placeholder="Иванов Иван Иванович" required />
            <Input label="Телефон" value={waitForm.patientPhone} onChange={e => setWaitForm({ ...waitForm, patientPhone: e.target.value })} placeholder="+7 777 000 00 00" />
          </div>
          <Select label="Желаемый врач" value={waitForm.doctorId} onChange={e => setWaitForm({ ...waitForm, doctorId: e.target.value })}
            options={[{ value: '', label: '— Любой врач —' }, ...doctors.map(d => ({ value: d.id, label: `${d.name} (${d.spec || 'Врач'})` }))]} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Input label="Желаемая дата" type="date" value={waitForm.preferredDate} onChange={e => setWaitForm({ ...waitForm, preferredDate: e.target.value })} />
            <Select label="Желаемое время" value={waitForm.preferredTime} onChange={e => setWaitForm({ ...waitForm, preferredTime: e.target.value })}
              options={[{ value: '', label: '— Любое —' }, ...HOURS.map(h => ({ value: h, label: h }))]} />
          </div>
          <Input label="Желаемая услуга" value={waitForm.preferredService} onChange={e => setWaitForm({ ...waitForm, preferredService: e.target.value })} placeholder="Консультация, отбеливание..." />
          <Input label="Заметки" value={waitForm.notes} onChange={e => setWaitForm({ ...waitForm, notes: e.target.value })} placeholder="Дополнительная информация" />
          <div className="flex flex-wrap gap-2 pt-2">
            <Button onClick={handleSaveWait} className="flex-1" loading={waitSaving} disabled={waitSaving}>{editWaitId ? 'Обновить' : 'Добавить'}</Button>
            <Button variant="ghost" onClick={() => { setWaitModalOpen(false); setEditWaitId(null) }}>Отмена</Button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={!!overbookConfirm}
        onClose={() => setOverbookConfirm(null)}
        onConfirm={() => { const c = overbookConfirm; setOverbookConfirm(null); c?.retry() }}
        title="Конфликт расписания"
        message={overbookConfirm?.message || ''}
        confirmLabel="Всё равно"
        variant="warning"
      />

      <Modal open={!!nextActionPrompt} onClose={() => setNextActionPrompt(null)} title="Приём закрыт">
        <div className="space-y-3">
          <p className="text-sm text-txt-secondary">
            Что дальше для пациента {nextActionPrompt?.patientName}?
          </p>
          <div className="flex flex-col gap-2">
            <Button
              className="w-full justify-center"
              onClick={() => {
                if (nextActionPrompt) navigate(`/crm/treatment-plans?patient=${nextActionPrompt.patientId}`)
                setNextActionPrompt(null)
              }}
            >
              Создать план лечения
            </Button>
            <Button
              variant="secondary"
              className="w-full justify-center"
              onClick={() => {
                if (nextActionPrompt) openFollowUp(nextActionPrompt.patientId, nextActionPrompt.doctorId)
                setNextActionPrompt(null)
              }}
            >
              Запланировать повтор
            </Button>
            <Button variant="ghost" className="w-full justify-center" onClick={() => setNextActionPrompt(null)}>
              Не сейчас
            </Button>
          </div>
        </div>
      </Modal>
    </motion.div>
  )
}
