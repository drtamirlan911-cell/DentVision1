import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useOutletContext, useSearchParams, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import {
  UserPlus, Search, ArrowLeft, Phone, Mail, MapPin, Calendar, FileText, Camera,
  AlertTriangle, CreditCard, History, Smile, Star, User, Send, Trash2, Receipt, RefreshCw,
  Microscope, Link2,
} from 'lucide-react'
import { useToast } from '@/components/ui/ds/Toast'
import { useAuth } from '@/store/auth.store'
import { useDataQuery } from '../../queries/useDataQuery'
import * as api from '@/utils/api'
import { getRecallCandidates, findDuplicatePatients } from '@/utils/recall'
import { isValidIin, normalizeIin, iinBirthDate, iinSex } from '@/lib/iin'
import { Button } from '../../components/ui/ds/Button'
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/ds/Card'
import { Input, Textarea, Select } from '../../components/ui/ds/Input'
import { Badge } from '../../components/ui/ds/Badge'
import { Modal, ConfirmModal } from '../../components/ui/ds/Modal'
import { EmptyState } from '../../components/ui/ds/EmptyState'
import { PageHeader } from '../../components/ui/ds/StatCard'
import { Tabs } from '../../components/ui/ds/Misc'
import { Avatar } from '../../components/ui/ds/Avatar'
import { PaymentQrPanel } from '@/components/payments/PaymentQrPanel'
import { Odontogram3D, SurfaceEditor, AutoTreatmentPlan, ToothLegend } from '../../components/Odontogram3D'
import { syncOdontogramToTreatmentPlan } from '@/lib/odontogram-plan-sync'
import { canManagePatientPhotos, getPatientPhotoToothNumber, parsePatientPhotoToothNumber } from '@/lib/patient-photo'
import { canReadClinicalPatientChart, canReadPatientBilling } from '@/lib/patient-access'
import { getSurfaceDisplayKey, statusLabel, type SurfaceKey } from '@/lib/odontogram'
import { T, PATIENT_CATEGORY, calculateAge, formatPhone, fd, tg, gid, today } from '../../utils/constants'
import { cn, formatMoney } from '../../lib/utils'
import { isOnlineQrMethod } from '@/utils/payMethod'
import { extractPaymentQrUrl } from '@/utils/paymentQr'
import type { Patient, Appointment, Clinic, User as UserType, RoleInfo } from '../../types'
import { usePatientStore } from '@/store/patient.store'
import { AiInsightCard } from '@/components/patient/AiInsightCard'
import WorkflowCoachCard from '@/components/onboarding/WorkflowCoachCard'

const CAT_CFG = PATIENT_CATEGORY

const CAT_BADGE: Record<string, string> = {
  new: 'success',
  regular: 'gold',
  vip: 'info',
  debt: 'error',
}

const STATUS_BADGE: Record<string, string> = {
  scheduled: 'info',
  confirmed: 'success',
  done: 'success',
  completed: 'success',
  cancelled: 'error',
  noShow: 'error',
  reminderSent: 'warning',
}

const STATUS_LABEL: Record<string, string> = {
  scheduled: 'Запланирован',
  confirmed: 'Подтверждён',
  done: 'Завершён',
  completed: 'Завершён',
  cancelled: 'Отменён',
  noShow: 'Неявка',
}

const PHOTO_LABELS: Record<string, string> = {
  smile: 'Улыбка',
  face: 'Лицо',
  intraoral: 'Интраоральные',
  xray: 'Рентген',
}

const PHOTO_ICONS: Record<string, React.ReactNode> = {
  smile: <Smile size={14} />,
  face: <User size={14} />,
  intraoral: <Smile size={14} />,
  xray: <Camera size={14} />,
}

const EMPTY_FORM = {
  name: '', phone: '', email: '', dob: '', address: '', gender: '',
  category: 'new', notes: '', iin: '', noIinReason: '', teeth: {},
}

/** Mirrors NO_IIN_REASONS on the backend — «нет ИИН» stays a documented choice, not a free-text box. */
const NO_IIN_REASONS = [
  { value: 'foreign', label: 'Иностранный гражданин' },
  { value: 'no_document', label: 'Нет документа при себе' },
]

const EMPTY_PAYMENT = { amount: '', payMethod: 'QR-оплата' }

const stagger = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.03 } } }
const fadeUp = { hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } }

interface OutletContext {
  clinic: Clinic
  user: UserType
  roleInfo?: RoleInfo
}

export default function Patients() {
  const prefersReducedMotion = useReducedMotion()
  const outlet = useOutletContext<OutletContext>() || ({} as OutletContext)
  const { user, clinic: authClinic, roleInfo, role, effectiveRole, permissions, pages } = useAuth()
  const activeRole = String(effectiveRole || role || user?.role || '').toUpperCase()
  const permissionList = Array.isArray(permissions) ? permissions : []
  const permissionsNotLoaded = permissionList.length === 0
  const readOnly = !!roleInfo?.readOnly
  const canReadClinicalChart = canReadClinicalPatientChart(permissionList, activeRole, !permissionsNotLoaded)
  const canManagePhotos = canManagePatientPhotos(permissionList, activeRole, !permissionsNotLoaded, readOnly)
  const canReadBilling = canReadPatientBilling(permissionList, activeRole, !permissionsNotLoaded)
  const canWriteBilling = permissionList.includes('*') || permissionList.some(key => ['billing.write', 'billing.manage'].includes(key)) || (permissionsNotLoaded && ['OWNER', 'DIRECTOR', 'ADMIN', 'SUPERADMIN', 'CASHIER'].includes(activeRole))
  const canReadPatientSummary = canReadClinicalChart && canReadBilling
  const canEditPatient = permissionList.includes('*') || (permissionList.some(key => ['patients.write', 'patient.write'].includes(key)) && permissionList.includes('medical.read')) || (permissionsNotLoaded && ['OWNER', 'DIRECTOR', 'ADMIN', 'DOCTOR', 'SUPERADMIN'].includes(activeRole))
  const canAccessDiagnostics = (Array.isArray(pages) && pages.some(page => ['diagnostics-referrals', 'diagnostics-results', 'diagnostics-referral-create'].includes(page))) || ((!Array.isArray(pages) || pages.length === 0) && ['OWNER', 'DIRECTOR', 'ADMIN', 'DOCTOR', 'ASSISTANT', 'LAB'].includes(activeRole))
  const clinicId = outlet.clinic?.id || authClinic?.id || user?.clinicId || ''
  const clinic = (outlet.clinic?.id ? outlet.clinic : authClinic) || ({ id: clinicId } as Clinic)
  const navigate = useNavigate()
  const { patients, appointments, receipts, upsertPatient, deletePatient, upsertReceipt, isLoading: crmLoading, isError: crmError, refetchCore } = useDataQuery(clinicId || undefined)
  const { toast, showToast, clearToast } = useToast()
  const [params, setParams] = useSearchParams()

  const [selected, setSelected] = useState<Patient | null>(null)
  /** Диалог пополнения баланса: открыт и введённая сумма. */
  const [depositOpen, setDepositOpen] = useState(false)
  const [depositAmount, setDepositAmount] = useState('')
  const [depositBusy, setDepositBusy] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [activeTab, setActiveTab] = useState('info')
  const [search, setSearch] = useState('')
  /**
   * A full IIN is resolved on the server, not in this list.
   *
   * The screen loads only the first 200 patients and filters them in the
   * browser, so the person being looked for may simply not be loaded. The IIN
   * is also stored encrypted with a random IV, which is why the backend
   * matches it through the blind index rather than by substring — a partial
   * number cannot be searched at all, by design.
   */
  const [iinResults, setIinResults] = useState<Patient[] | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const iinError = form.iin && !isValidIin(form.iin) ? 'Неверный формат ИИН' : undefined
  /** Result of «Проверить ИИН»: what the system already knows about this number. */
  const [iinLookup, setIinLookup] = useState<api.IinLookup | null>(null)
  const [iinChecking, setIinChecking] = useState(false)
  const noIin = Boolean(form.noIinReason)
  const [editPatient, setEditPatient] = useState<Patient | null>(null)
  const [portalInviteUrl, setPortalInviteUrl] = useState('')
  const [teethState, setTeethState] = useState<Record<number, any>>({})
  const [selectedTooth, setSelectedTooth] = useState<number | null>(null)
  const [filterCat, setFilterCat] = useState('all')
  const [photos, setPhotos] = useState<Array<{ id: string; url: string; category: string; date: string; name: string; toothNumber: number | null }>>([])
  const [photosPatientId, setPhotosPatientId] = useState<string | null>(null)
  const photoLoadRequest = useRef(0)
  const activePhotosPatientId = useRef<string | null>(selected?.id || null)
  const [photoToothNumber, setPhotoToothNumber] = useState<number | null>(() => parsePatientPhotoToothNumber(params.get('tooth')))
  const [photoCategory, setPhotoCategory] = useState('smile')
  const photosForCategory = canReadClinicalChart && photosPatientId === selected?.id
    ? photos.filter((photo) => photo.category === photoCategory)
    : []
  const visiblePhotos = photoToothNumber === null
    ? photosForCategory
    : photosForCategory.filter((photo) => photo.toothNumber === photoToothNumber)
  const [photosLoading, setPhotosLoading] = useState(false)
  const [payment, setPayment] = useState(EMPTY_PAYMENT)
  const [pendingPay, setPendingPay] = useState<any>(null)
  const [payBusy, setPayBusy] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [patientSummary, setPatientSummary] = useState<{
    balance?: number
    paidTotal?: number
    openPlans?: number
    nextVisit?: { date?: string; time?: string; service?: string } | null
  } | null>(null)
  const [openPlanIds, setOpenPlanIds] = useState<Set<string>>(new Set())
  const [patientReferrals, setPatientReferrals] = useState<any[]>([])
  const [patientAudit, setPatientAudit] = useState<any[]>([])
  const [patientAuditPatientId, setPatientAuditPatientId] = useState<string | null>(null)
  const visiblePatientAudit = canReadClinicalChart && activeTab === 'history' && patientAuditPatientId === selected?.id ? patientAudit : []
  const [patientAuditLoading, setPatientAuditLoading] = useState(false)
  const [ccStatus, setCcStatus] = useState<'none' | 'pending' | 'approved' | 'declined' | null>(null)
  const [ccRequesting, setCcRequesting] = useState(false)

  useEffect(() => {
    if (!selected?.id || !canReadClinicalChart) { setCcStatus(null); return }
    let cancelled = false
    api.getCrossClinicStatus(selected.id).then((res) => {
      if (!cancelled) setCcStatus(res.status)
    }).catch(() => { if (!cancelled) setCcStatus(null) })
    return () => { cancelled = true }
  }, [selected?.id, canReadClinicalChart])

  const requestCrossClinicHistory = useCallback(async () => {
    if (!selected?.id || ccRequesting) return
    setCcRequesting(true)
    try {
      await api.requestCrossClinicAccess(selected.id)
      // Deliberately the same message regardless of whether a match was
      // found — the response shape never differs, so the UI must not either.
      showToast('Запрос отправлен. Если у пациента есть карта в другой клинике, ему придёт запрос на подтверждение.', 'success')
      setCcStatus('pending')
    } catch {
      showToast('Не удалось отправить запрос', 'error')
    } finally {
      setCcRequesting(false)
    }
  }, [selected?.id, ccRequesting, showToast])

  useEffect(() => {
    if (!selected?.id || activeTab !== 'history' || !canReadClinicalChart) {
      setPatientAudit([])
      setPatientAuditPatientId(null)
      setPatientAuditLoading(false)
      return
    }
    let cancelled = false
    setPatientAudit([])
    setPatientAuditPatientId(null)
    setPatientAuditLoading(true)
    api.getPatientOdontogramHistory(selected.id)
      .then((rows) => {
        if (!cancelled) {
          setPatientAudit(rows || [])
          setPatientAuditPatientId(selected.id)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPatientAudit([])
          setPatientAuditPatientId(selected.id)
        }
      })
      .finally(() => { if (!cancelled) setPatientAuditLoading(false) })
    return () => { cancelled = true }
  }, [selected?.id, activeTab, canReadClinicalChart])

  useEffect(() => {
    if (selected?.id && activeTab === 'diagnostics' && canAccessDiagnostics) {
      api.getDiagnosticReferrals({ patientId: selected.id, limit: '20' }).then((res: any) => {
        setPatientReferrals(res?.items || res?.data || []);
      }).catch(() => setPatientReferrals([]));
    }
  }, [selected?.id, activeTab, canAccessDiagnostics])

  useEffect(() => {
    if (!clinic?.id || !canReadClinicalChart) return
    let cancelled = false
    ;(async () => {
      try {
        const plans = await api.getTreatmentPlans(clinic.id)
        const ids = new Set<string>()
        for (const p of plans || []) {
          if (['draft', 'proposed', 'accepted', 'in_progress', 'active'].includes(p.status)) {
            if (p.patientId) ids.add(p.patientId)
          }
        }
        if (!cancelled) setOpenPlanIds(ids)
      } catch { /* ignore */ }
    })()
    return () => { cancelled = true }
  }, [clinic?.id, canReadClinicalChart])

  const recallList = useMemo(
    () => getRecallCandidates(patients, appointments, receipts, { inactiveDays: 180, openPlanPatientIds: openPlanIds }),
    [patients, appointments, receipts, openPlanIds],
  )
  const duplicates = useMemo(() => findDuplicatePatients(patients), [patients])

  useEffect(() => {
    setPhotoToothNumber(parsePatientPhotoToothNumber(params.get('tooth')))
  }, [params])

  useEffect(() => {
    const pid = params.get('patient')
    const tab = params.get('tab')
    if (pid && patients.length) {
      const p = patients.find((x) => x.id === pid)
      if (p) {
        setSelected(p)
        setTeethState((p as any).teeth || {})
        void usePatientStore.getState().openPatient(p.id, {
          clinicalChart: canReadClinicalChart,
          billingSummary: canReadPatientSummary,
        })
      }
    } else if (!canReadClinicalChart) {
      // Clear any patient context left by a previous privileged workspace.
      usePatientStore.getState().closePatient()
    }
    if (tab) {
      const allowed = tab === 'info'
        || (canReadClinicalChart && ['odontogram', 'photos', 'history'].includes(tab))
        || (canReadBilling && tab === 'payment')
        || (canAccessDiagnostics && tab === 'diagnostics')
      setActiveTab(allowed ? tab : 'info')
    }
  }, [params, patients, canReadClinicalChart, canReadPatientSummary, canReadBilling, canAccessDiagnostics])

  useEffect(() => {
    if (!selected?.id || !canReadPatientSummary) { setPatientSummary(null); return }
    let cancelled = false
    ;(async () => {
      try {
        const data = await api.getPatientSummary(selected.id)
        if (!cancelled) setPatientSummary(data)
      } catch {
        if (!cancelled) setPatientSummary(null)
      }
    })()
    return () => { cancelled = true }
  }, [selected?.id, canReadPatientSummary])

  // The list API deliberately omits clinical details. Fetch the record only
  // after selection and only for roles allowed to read a full medical card.
  useEffect(() => {
    if (!selected?.id || !canReadClinicalChart) return
    let cancelled = false
    api.getPatient(selected.id).then((detail) => {
      if (cancelled || !detail) return
      setSelected(current => current?.id === detail.id ? { ...current, ...detail } as Patient : current)
      setTeethState(detail.teeth || {})
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [selected?.id, canReadClinicalChart])

  const mapPatientImageToUi = (img: any) => {
    const meta = img?.metadata && typeof img.metadata === 'object' ? img.metadata : null
    const fromMetaCategory = meta?.category ? String(meta.category) : null
    const derivedCategory =
      fromMetaCategory ||
      (img?.type === 'X_RAY' ? 'xray' : 'smile')

    const createdAt = img?.createdAt ? String(img.createdAt) : null
    const date = createdAt ? new Date(createdAt).toISOString().slice(0, 10) : today()

    return {
      id: String(img.id),
      url: String(img.url || ''),
      category: derivedCategory,
      date,
      name: String(img.name || meta?.originalName || ''),
      toothNumber: getPatientPhotoToothNumber(meta),
    }
  }

  const loadPhotos = useCallback(async (patientId: string) => {
    // An upload may finish after the user has switched patients. Never let an
    // older closure initiate a request for a patient that is no longer active.
    if (activePhotosPatientId.current !== patientId) return
    const requestId = ++photoLoadRequest.current
    setPhotos([])
    setPhotosPatientId(null)
    setPhotosLoading(true)
    try {
      const list = await api.getPatientImages(patientId)
      if (photoLoadRequest.current !== requestId || activePhotosPatientId.current !== patientId) return
      setPhotos((list || []).map(mapPatientImageToUi))
      setPhotosPatientId(patientId)
    } catch {
      if (photoLoadRequest.current === requestId && activePhotosPatientId.current === patientId) {
        setPhotos([])
        setPhotosPatientId(patientId)
      }
    } finally {
      if (photoLoadRequest.current === requestId) setPhotosLoading(false)
    }
  }, [])

  useEffect(() => {
    activePhotosPatientId.current = selected?.id || null
    if (!selected?.id || !canReadClinicalChart) {
      photoLoadRequest.current += 1
      setPhotos([])
      setPhotosPatientId(null)
      setPhotosLoading(false)
      return
    }
    void loadPhotos(selected.id)
    return () => {
      photoLoadRequest.current += 1
    }
  }, [selected?.id, canReadClinicalChart, loadPhotos])

  useEffect(() => {
    const iin = normalizeIin(search)
    if (iin.length !== 12) { setIinResults(null); return }
    let cancelled = false
    api.searchPatients(iin)
      .then(rows => { if (!cancelled) setIinResults(rows) })
      .catch(() => { if (!cancelled) setIinResults([]) })
    return () => { cancelled = true }
  }, [search])

  const filtered = (iinResults ?? patients).filter(p => {
    const matchSearch = iinResults !== null
      || p.name?.toLowerCase().includes(search.toLowerCase())
      || p.phone?.includes(search)
      || p.email?.toLowerCase().includes(search.toLowerCase())
    if (filterCat === 'recall') {
      return matchSearch && recallList.some((r) => r.patient.id === p.id)
    }
    const matchCat = filterCat === 'all' || p.category === filterCat
    return matchSearch && matchCat
  })

  const openNew = () => {
    setPortalInviteUrl('')
    setEditPatient(null)
    setForm(EMPTY_FORM)
    setIinLookup(null)
    setModalOpen(true)
  }

  const openEdit = (p: Patient) => {
    setPortalInviteUrl('')
    setEditPatient(p)
    setForm({
      name: p.name || '', phone: p.phone || '', email: p.email || '',
      dob: p.dob || '', address: p.address || '', gender: (p as any).gender || '',
      category: p.category || 'regular', notes: p.notes || '', iin: p.iin || '',
      noIinReason: (p as any).noIinReason || '', teeth: p.teeth || {},
    })
    setIinLookup(null)
    setModalOpen(true)
  }

  /**
   * «Проверить ИИН» — the entry point, shaped after how a government service
   * treats the number: you type it, and the system fills in what it can
   * already tell you rather than asking you to type it twice.
   *
   * Birth date and sex come out of the number itself, so they are filled in
   * and shown as derived. A duplicate is caught here instead of surfacing as
   * an error after saving. Deliberately one explicit press, not a check on
   * every keystroke: this is a lookup by national ID and it is audited.
   */
  const checkIin = useCallback(async () => {
    const iin = normalizeIin(form.iin)
    if (!isValidIin(iin)) { showToast('Неверный формат ИИН', 'warning'); return }
    setIinChecking(true)
    try {
      const result = await api.lookupPatientByIin(iin)
      setIinLookup(result)
      setForm(f => ({
        ...f,
        // Only fills what is still empty — a value typed by hand is never
        // overwritten by one the system supplied.
        dob: f.dob || result.derived.birthDate || '',
        gender: f.gender || result.derived.gender || '',
      }))
    } catch (err: any) {
      showToast(err?.message || 'Не удалось проверить ИИН', 'error')
    } finally {
      setIinChecking(false)
    }
  }, [form.iin, showToast])

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (submitting) return
    if (!form.name.trim()) { showToast('Введите ФИО пациента', 'warning'); return }
    if (iinError) { showToast(iinError, 'warning'); return }
    // Required on create only — an older record without one is edited freely
    // and flagged in the card instead.
    if (!editPatient && !form.iin.trim() && !form.noIinReason) {
      showToast('Укажите ИИН или отметьте, почему его нет', 'warning'); return
    }
    setSubmitting(true)
    try {
      await upsertPatient({ ...form, id: editPatient?.id, clinicId: clinic?.id } as Partial<Patient>)
      showToast(editPatient ? 'Данные обновлены' : 'Пациент добавлен', 'success')
      setModalOpen(false)
      if (selected && selected.id === editPatient?.id) {
        setSelected(s => s ? { ...s, ...form } as Patient : null)
      }
    } catch (err: any) {
      showToast(err?.message || 'Ошибка сохранения', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async () => {
    if (!editPatient) return
    try {
      await deletePatient(editPatient.id)
      showToast('Пациент удалён', 'success')
      setModalOpen(false)
      if (selected?.id === editPatient.id) setSelected(null)
    } catch {
      showToast('Ошибка удаления', 'error')
    }
  }

  const handleToothClick = useCallback((toothNum: number) => {
    setSelectedTooth(t => t === toothNum ? null : toothNum)
  }, [])

  const handleSaveToothSurfaces = async (toothNum: number, data: any) => {
    const prev = teethState[toothNum]
    const base = typeof prev === 'object' && prev ? prev : {}
    const nextStatus = data?.status ?? (typeof prev === 'string' ? prev : prev?.status)
    const updated = {
      ...teethState,
      [toothNum]: {
        ...base,
        ...(nextStatus ? { status: nextStatus } : {}),
        surfaces: data?.surfaces ?? base.surfaces ?? {},
        diagnosis: data?.diagnosis !== undefined ? data.diagnosis : base.diagnosis ?? null,
        notes: data?.notes !== undefined ? data.notes : base.notes ?? null,
      },
    }
    if (selected) {
      try {
        await upsertPatient({
          id: selected.id,
          clinicId: clinic?.id || selected.clinicId,
          name: selected.name,
          phone: selected.phone,
          teeth: updated,
        } as any)
        setTeethState(updated)
        setSelectedTooth(null)
        const clinicId = clinic?.id || selected.clinicId
        if (clinicId) {
          try {
            const synced = await syncOdontogramToTreatmentPlan({
              clinicId,
              patientId: selected.id,
              patientName: selected.name,
              teeth: updated,
            })
            if (synced) {
              showToast(`Зубная карта сохранена · в план: ${synced.count} поз.`, 'success')
            } else {
              showToast('Зубная карта обновлена', 'success')
            }
          } catch {
            showToast('Зубная карта сохранена (план не синхронизирован)', 'success')
          }
        } else {
          showToast('Зубная карта обновлена', 'success')
        }
      } catch {
        showToast('Не удалось сохранить зубную карту. Изменения оставлены в редакторе.', 'error')
      }
    } else {
      setTeethState(updated)
      setSelectedTooth(null)
    }
  }

  const fileToDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(new Error('Не удалось прочитать файл'))
      reader.readAsDataURL(file)
    })

  const mapUiCategoryToBackendType = (cat: string): string => {
    if (cat === 'xray') return 'X_RAY'
    return 'PHOTO'
  }

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canManagePhotos) {
      showToast('Недостаточно прав для загрузки снимков пациента', 'warning')
      return
    }
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    if (!selected?.id) {
      showToast('Выберите пациента', 'warning')
      return
    }
    if (photosLoading) return

    setPhotosLoading(true)
    try {
      for (const file of files) {
        const url = await fileToDataUrl(file)
        await api.uploadPhoto({
          patientId: selected.id,
          type: mapUiCategoryToBackendType(photoCategory),
          url,
          metadata: {
            category: photoCategory,
            originalName: file.name,
            mimeType: file.type,
            size: file.size,
            toothNumber: photoToothNumber,
          },
        } as any)
      }
      await loadPhotos(selected.id)
      showToast('Фото сохранены', 'success')
    } catch (err: any) {
      showToast(err?.message || 'Не удалось сохранить фото', 'error')
    } finally {
      setPhotosLoading(false)
      // allow uploading the same file again
      if (e.target) e.target.value = ''
    }
  }

  const patientAppts = selected
    ? appointments.filter(a => a.patientId === selected.id).sort((a, b) => b.date.localeCompare(a.date))
    : []

  const createPatientPortalInvite = async () => {
    if (!editPatient) return
    try {
      const result = await api.apiRequest(`/api/patients/${editPatient.id}/portal-invitation`, { method: 'POST' })
      const token = result?.token
      const invitedClinicId = result?.clinicId || clinicId
      if (!token) throw new Error('Сервер не вернул ссылку для привязки')
      const inviteUrl = new URL('/patient-portal', window.location.origin)
      inviteUrl.searchParams.set('portal', 'patient')
      inviteUrl.searchParams.set('invite', String(token))
      if (invitedClinicId) inviteUrl.searchParams.set('clinic', String(invitedClinicId))
      setPortalInviteUrl(inviteUrl.toString())
      showToast('Одноразовая ссылка создана. Передайте её пациенту.', 'success')
    } catch (error: any) {
      showToast(error?.message || 'Не удалось создать ссылку для кабинета пациента', 'error')
    }
  }

  const formModal = (
    <Modal
      open={modalOpen}
      onClose={() => setModalOpen(false)}
      title={editPatient ? 'Редактировать пациента' : 'Новый пациент'}
      size="md"
      className="max-md:!w-[calc(100vw-1rem)] max-md:!max-h-[calc(100vh-2rem)] max-md:!m-2"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/*
          The IIN comes first because it is the identifier a Kazakhstan clinic
          actually works by — and because pressing «Проверить» fills in what
          the system can already tell from the number, instead of asking for it.
        */}
        <div className="rounded-xl border border-bdr-subtle bg-white/[0.02] p-3 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
            <div className="flex-1">
              <Input
                label="ИИН"
                value={form.iin}
                onChange={e => { setForm({ ...form, iin: e.target.value }); setIinLookup(null) }}
                placeholder="12 цифр"
                maxLength={12}
                inputMode="numeric"
                disabled={noIin}
                error={iinError}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 shrink-0"
              onClick={checkIin}
              disabled={noIin || iinChecking || !form.iin.trim()}
            >
              {iinChecking ? 'Проверяю…' : 'Проверить'}
            </Button>
          </div>

          {iinLookup?.existing && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-txt-primary">Такой пациент уже есть</p>
                <p className="text-xs text-txt-muted">{iinLookup.existing.name} · {iinLookup.existing.phone || 'без телефона'}</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const found = patients.find(p => p.id === iinLookup.existing!.id)
                  setModalOpen(false)
                  if (found) setSelected(found)
                  else navigate(`/crm/patients?patient=${iinLookup.existing!.id}`)
                }}
              >
                Открыть карточку
              </Button>
            </div>
          )}

          {iinLookup && !iinLookup.existing && (
            <p className="text-xs text-success">
              {'ИИН проверен. Дата рождения и пол выведены из номера — при необходимости их можно поправить.'}
            </p>
          )}

          <label className="flex items-center gap-2 text-sm text-txt-secondary">
            <input
              type="checkbox"
              checked={noIin}
              onChange={e => {
                setIinLookup(null)
                setForm({ ...form, noIinReason: e.target.checked ? 'foreign' : '', iin: e.target.checked ? '' : form.iin })
              }}
            />
            Нет ИИН
          </label>

          {noIin && (
            <select
              value={form.noIinReason}
              onChange={e => setForm({ ...form, noIinReason: e.target.value })}
              className="w-full min-h-11 px-3 rounded-lg bg-surface-2 border border-bdr-subtle text-sm text-txt-primary focus:outline-none focus:ring-2 focus:ring-dv-gold/40"
            >
              {NO_IIN_REASONS.map(r => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          )}
        </div>

        <Input
          label="ФИО"
          value={form.name}
          onChange={e => setForm({ ...form, name: e.target.value })}
          required
          placeholder="Иванов Иван Иванович"
          icon={<User size={16} />}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Телефон"
            value={form.phone}
            onChange={e => setForm({ ...form, phone: e.target.value })}
            required
            placeholder="+7 700 000 00 00"
            icon={<Phone size={16} />}
          />
          <Input
            label="Дата рождения"
            type="date"
            value={form.dob}
            onChange={e => setForm({ ...form, dob: e.target.value })}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-txt-muted">Пол</label>
            <select
              value={form.gender}
              onChange={e => setForm({ ...form, gender: e.target.value })}
              className="w-full min-h-11 px-3 rounded-lg bg-surface-2 border border-bdr-subtle text-sm text-txt-primary focus:outline-none focus:ring-2 focus:ring-dv-gold/40"
            >
              <option value="">Не указан</option>
              <option value="male">Мужской</option>
              <option value="female">Женский</option>
            </select>
          </div>
          <Input
            label="Email"
            type="email"
            value={form.email}
            onChange={e => setForm({ ...form, email: e.target.value })}
            placeholder="email@example.com"
            icon={<Mail size={16} />}
          />
        </div>
        <Input
          label="Адрес"
          value={form.address}
          onChange={e => setForm({ ...form, address: e.target.value })}
          placeholder="ул. Примерная, 1"
          icon={<MapPin size={16} />}
        />
        <Select
          label="Категория"
          value={form.category}
          onChange={e => setForm({ ...form, category: e.target.value })}
          options={Object.entries(CAT_CFG).map(([k, v]) => ({ value: k, label: v.l }))}
        />
        <Textarea
          label="Заметки / анамнез / аллергии"
          value={form.notes}
          onChange={e => setForm({ ...form, notes: e.target.value })}
          rows={3}
          placeholder="Аллергия на лидокаин, гипертония..."
        />
        {editPatient && (
          <section className="space-y-3 rounded-xl border border-bdr-subtle bg-surface-1 p-3">
            <div>
              <p className="text-sm font-semibold text-txt-primary">Кабинет пациента</p>
              <p className="mt-1 text-xs leading-relaxed text-txt-muted">Создайте одноразовую ссылку для безопасной привязки аккаунта. Ссылка действует 48 часов и может быть использована один раз.</p>
            </div>
            <Button type="button" variant="outline" className="min-h-11 w-full" icon={<Link2 size={16} />} onClick={() => void createPatientPortalInvite()}>
              Создать ссылку для пациента
            </Button>
            {portalInviteUrl && (
              <div className="space-y-2">
                <input
                  aria-label="Одноразовая ссылка для пациента"
                  readOnly
                  value={portalInviteUrl}
                  onFocus={(event) => event.currentTarget.select()}
                  className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-0 px-3 text-xs text-txt-secondary"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="w-full"
                  onClick={() => {
                    void navigator.clipboard?.writeText(portalInviteUrl)
                      .then(() => showToast('Ссылка скопирована', 'success'))
                      .catch(() => showToast('Выделите ссылку и скопируйте её вручную', 'info'))
                  }}
                >
                  Скопировать ссылку
                </Button>
              </div>
            )}
          </section>
        )}
        <div className="flex gap-2 pt-2">
          <Button type="submit" className="flex-1" disabled={submitting}>
            {submitting ? 'Сохранение…' : (editPatient ? 'Сохранить' : 'Добавить')}
          </Button>
          {editPatient && (
            <Button
              type="button"
              variant="danger"
              icon={<Trash2 size={16} />}
              onClick={() => { setConfirmDeleteOpen(true); setModalOpen(false) }}
            >
              Удалить
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
            Отмена
          </Button>
        </div>
      </form>
    </Modal>
  )

  const handleDeposit = async () => {
    if (!selected) return
    const amount = Number(depositAmount)
    // Прежний ввод шёл через window.prompt, и проверка `!amount || isNaN`
    // пропускала отрицательное число: минус в поле уводил баланс вниз.
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('Введите сумму больше нуля', 'warning')
      return
    }
    setDepositBusy(true)
    try {
      const updated = await api.depositPatient(selected.id, amount)
      setSelected({
        ...selected,
        prepaidBalance: updated?.prepaidBalance ?? (Number(selected.prepaidBalance || 0) + amount),
      })
      showToast('Баланс пополнен', 'success')
      setDepositOpen(false)
    } catch (err: any) {
      showToast(err?.message || 'Не удалось пополнить', 'error')
    } finally {
      setDepositBusy(false)
    }
  }

  const depositModal = (
    <Modal open={depositOpen && canWriteBilling} onClose={() => setDepositOpen(false)} title="Пополнить баланс" size="sm">
      <div className="space-y-4">
        <p className="text-sm text-txt-secondary m-0">
          Текущий баланс: <span className="font-bold text-dv-gold">{tg(Number(selected?.prepaidBalance || 0))}</span>
        </p>
        <Input
          label="Сумма пополнения (₸)"
          type="number"
          min="1"
          value={depositAmount}
          onChange={(e) => setDepositAmount(e.target.value)}
          autoFocus
          className="min-h-11"
        />
        <div className="flex gap-2 pt-2">
          <Button className="flex-1 min-h-11" loading={depositBusy} onClick={handleDeposit}>Пополнить</Button>
          <Button variant="ghost" className="min-h-11" onClick={() => setDepositOpen(false)}>Отмена</Button>
        </div>
      </div>
    </Modal>
  )

  const confirmDeleteModal = (
    <ConfirmModal
      open={confirmDeleteOpen}
      onClose={() => setConfirmDeleteOpen(false)}
      onConfirm={handleDelete}
      title="Удалить пациента?"
      message={`Вы уверены, что хотите удалить пациента ${editPatient?.name}? Это действие необратимо.`}
      confirmLabel="Удалить"
    />
  )

  // ── List View ──────────────────────────────────────────────
  if (!selected) {
    return (
      <div data-onboarding="clinic-patient-directory" data-testid="patients-page" data-loading={crmLoading ? 'true' : 'false'} className="dv-page mx-auto w-full max-w-[1680px] min-w-0 px-3 py-4 sm:px-4 md:py-6 lg:px-6">
        <PageHeader
          eyebrow="КЛИНИКА · ПАЦИЕНТСКАЯ БАЗА"
          title="Пациенты"
          subtitle={`База пациентов клиники · ${patients.length} чел.`}
          icon={<User size={20} />}
          actions={
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge variant="outline" className="max-w-[200px] truncate">
                {clinic.name || 'Клиника'}
              </Badge>
              {!readOnly && (
                <Button className="min-h-11" icon={<UserPlus size={16} />} onClick={openNew}>
                  Новый пациент
                </Button>
              )}
            </div>
          }
        />

        {crmLoading && (
          <div className="mb-4 rounded-xl border border-bdr-subtle bg-surface-2/60 px-4 py-3 text-sm text-txt-secondary flex items-center gap-2">
            <RefreshCw size={16} className="animate-spin text-dv-gold shrink-0" />
            Загружаем базу пациентов…
          </div>
        )}
        {crmError && !crmLoading && (
          <div className="mb-4 rounded-xl border border-error/30 bg-error/10 px-4 py-3 text-sm text-txt-primary flex flex-wrap items-center gap-3">
            <span className="flex-1">Не удалось загрузить пациентов.</span>
            <Button size="sm" variant="secondary" onClick={() => refetchCore()}>Повторить</Button>
          </div>
        )}

        <div className="mb-5 flex min-w-0 flex-wrap items-center gap-2 rounded-2xl border border-bdr-subtle bg-surface-1 p-3 shadow-sm sm:p-4">
          <div className="relative flex-1 min-w-[200px]">
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="ИИН целиком, ФИО, телефон, email..."
              aria-label="Поиск пациентов"
              icon={<Search size={16} />}
            />
          </div>
          <div role="group" aria-label="Фильтр пациентов" className="flex min-w-0 flex-wrap items-center gap-1.5">
          {Object.entries({ all: 'Все', ...Object.fromEntries(Object.entries(CAT_CFG).map(([k, v]) => [k, v.l])), recall: `Recall (${recallList.length})` }).map(([k, label]) => (
            <Button
              key={k}
              variant={filterCat === k ? 'outline' : 'ghost'}
              size="sm"
              onClick={() => setFilterCat(k)}
              aria-pressed={filterCat === k}
              className={cn(filterCat === k ? 'border-dv-gold/50 bg-dv-gold/10 text-dv-gold shadow-sm' : '', 'min-h-[44px] transition-colors sm:min-h-0')}
            >
              {label}
            </Button>
          ))}
          </div>
        </div>

        {duplicates.length > 0 && (
          <Card padding="md" className="mb-4 border-warning/30 bg-warning/5">
            <div className="flex items-start gap-2">
              <AlertTriangle size={16} className="text-warning shrink-0 mt-0.5" />
              <div className="text-sm text-txt-secondary">
                <p className="font-semibold text-warning mb-1">Возможные дубликаты ({duplicates.length})</p>
                {duplicates.slice(0, 3).map((d) => (
                  <p key={d.key} className="text-xs">
                    {d.match === 'phone' ? 'Телефон' : 'ФИО'}: {d.patients.map((p) => p.name).join(' · ')}
                  </p>
                ))}
              </div>
            </div>
          </Card>
        )}

        {filterCat === 'recall' && recallList.length > 0 && (
          <Card padding="md" className="mb-4 border-bdr-subtle bg-surface-1 shadow-sm">
            <p className="text-sm font-bold text-txt-primary mb-3 flex items-center gap-2">
              <RefreshCw size={14} className="text-dv-gold" />
              Smart Recall — нет визита 6+ мес.
            </p>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {recallList.slice(0, 20).map((r) => (
                <div key={r.patient.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-txt-primary truncate">{r.patient.name}</p>
                    <p className="text-[11px] text-txt-muted">
                      {r.daysSince === Infinity ? 'Никогда не был' : `${Math.floor(r.daysSince / 30)} мес. назад`}
                      {r.openPlansHint ? ' · открытый план' : ''}
                      {(r.balanceHint || 0) > 0 ? ` · долг ${tg(r.balanceHint || 0)}` : ''}
                    </p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <Button
                      size="xs"
                      variant="secondary"
                      icon={<Send size={12} />}
                      className="min-h-[44px] sm:min-h-0"
                      onClick={() => {
                        window.open(r.waLink, '_blank', 'noopener,noreferrer')
                        showToast(`Recall: ${r.patient.name}`, 'success')
                      }}
                    >
                      WhatsApp
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      icon={<Calendar size={12} />}
                      className="min-h-[44px] sm:min-h-0"
                      onClick={() => navigate(`/crm/schedule?patient=${r.patient.id}`)}
                    >
                      Записать
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Search size={32} />}
            title="Пациенты не найдены"
            description="Попробуйте изменить параметры поиска"
          />
        ) : (
          <motion.div
            data-testid="patients-results"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
            variants={prefersReducedMotion ? undefined : stagger}
            initial={prefersReducedMotion ? false : 'hidden'}
            animate={prefersReducedMotion ? undefined : 'show'}
          >
            {filtered.map(p => {
              const catKey = p.category || 'regular'
              const cat = CAT_CFG[catKey] || CAT_CFG.regular
              const age = calculateAge(p.dob || '')
              const pAppts = appointments.filter(a => a.patientId === p.id)
              const lastAppt = [...pAppts]
                .filter((a) => a?.date)
                .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0]

              return (
                <motion.div data-testid="patient-card" key={p.id} variants={prefersReducedMotion ? undefined : fadeUp}>
                  <Card
                    hover
                    interactive
                    aria-label={`Открыть карту пациента ${p.name}`}
                    className="group h-full border-bdr-subtle bg-surface-1 shadow-sm transition-all duration-200 hover:border-dv-gold/25 hover:shadow-elev-2"
                    onClick={() => {
                      setSelected(p)
                      setTeethState(p.teeth || {})
                      setActiveTab('info')
                      void usePatientStore.getState().openPatient(p.id, {
                        clinicalChart: canReadClinicalChart,
                        billingSummary: canReadPatientSummary,
                      })
                    }}
                  >
                    <div className="mb-3 flex min-w-0 items-start gap-3">
                      <Avatar
                        name={p.name}
                        size="md"
                        status={catKey === 'vip' ? 'busy' : 'online'}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-start gap-2">
                          <p className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-txt-primary group-hover:text-dv-gold transition-colors">
                            {p.name}
                          </p>
                          <Badge variant={(CAT_BADGE[catKey] || 'default') as any} size="sm" className="shrink-0 whitespace-nowrap">
                            {cat.l}
                          </Badge>
                        </div>
                        {age && <p className="mt-0.5 text-xs text-txt-muted">{age} лет</p>}
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs text-txt-secondary">
                      <div className="flex items-center gap-2">
                        <Phone size={12} className="text-txt-muted shrink-0" />
                        <span>{formatPhone(p.phone || '') || '---'}</span>
                      </div>
                      {p.email && (
                        <div className="flex items-center gap-2">
                          <Mail size={12} className="text-txt-muted shrink-0" />
                          <span className="truncate">{p.email}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <Calendar size={12} className="text-txt-muted shrink-0" />
                        <span>Визитов: {pAppts.length}{lastAppt ? ` · ${fd(lastAppt.date)}` : ''}</span>
                      </div>
                      {p.notes && (
                        <div className="flex items-center gap-2 text-warning">
                          <AlertTriangle size={12} className="shrink-0" />
                          <span className="truncate">{p.notes}</span>
                        </div>
                      )}
                    </div>
                  </Card>
                </motion.div>
              )
            })}
                </motion.div>
              )}


      {formModal}
      {confirmDeleteModal}
    </div>
  )
}

  // ── Detail View ──────────────────────────────────────────────
  const catKey = selected.category || 'regular'
  const cat = CAT_CFG[catKey] || CAT_CFG.regular

  const PATIENT_TABS = [
    { id: 'info', label: 'Карта', icon: <FileText size={14} /> },
    ...(canReadClinicalChart ? [
      { id: 'odontogram', label: 'Одонтограмма', icon: <Smile size={14} /> },
      { id: 'photos', label: 'Фотопротокол', icon: <Camera size={14} /> },
      { id: 'history', label: 'История', icon: <History size={14} /> },
    ] : []),
    ...(canReadBilling ? [
      { id: 'payment', label: 'Оплата', icon: <CreditCard size={14} /> },
    ] : []),
    ...(canAccessDiagnostics ? [
      { id: 'diagnostics', label: 'Диагностика', icon: <Microscope size={14} /> },
    ] : []),
  ]

  return (
    <div className="dv-page mx-auto w-full max-w-[1680px] min-w-0 px-3 py-4 sm:px-4 md:py-6 lg:px-6">
      <div role="group" aria-label="Действия с пациентом" className="mb-6 flex flex-col gap-3 rounded-2xl border border-bdr-subtle bg-surface-1 p-2 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" icon={<ArrowLeft size={16} />} onClick={() => {
          setSelected(null)
          usePatientStore.getState().closePatient()
        }}>
          К списку
        </Button>
        <div className="flex flex-wrap gap-2 justify-start sm:justify-end">
          {canReadClinicalChart && (<Button
            variant="outline"
            icon={<FileText size={16} />}
            className="min-h-[44px] sm:min-h-0"
            onClick={() => navigate(`/crm/medical-card?patient=${selected.id}`)}
          >
            Медкарта
          </Button>)}
          {canReadClinicalChart && (<Button
            variant="outline"
            icon={<FileText size={16} />}
            className="min-h-[44px] sm:min-h-0"
            onClick={() => navigate(`/crm/treatment-plans?patient=${selected.id}`)}
          >
            План лечения
          </Button>)}
          {canAccessDiagnostics && (<Button
            variant="outline"
            icon={<Microscope size={16} />}
            className="min-h-[44px] sm:min-h-0"
            onClick={() => navigate(`/diagnostics/referrals/new?patientId=${selected.id}&patientName=${encodeURIComponent(selected.name)}&patientPhone=${selected.phone || ''}`)}
          >
            Диагностика
          </Button>)}
          {canEditPatient && (<Button variant="secondary" icon={<FileText size={16} />} className="min-h-[44px] sm:min-h-0" onClick={() => openEdit(selected)}>
            Редактировать
          </Button>)}
          {/*
            Records older than the IIN requirement carry neither a number nor a
            stated reason. Flagged rather than force-fixed: the directory fills
            in as records are touched, which is how the platform accumulates
            IINs by working instead of by a one-off migration.
          */}
          {canEditPatient && !selected.iin && !(selected as any).noIinReason && (
            <Button
              variant="outline"
              icon={<AlertTriangle size={16} />}
              className="min-h-[44px] sm:min-h-0"
              onClick={() => openEdit(selected)}
            >
              ИИН не указан
            </Button>
          )}
          {canReadClinicalChart && selected.iin && ccStatus === 'none' && (
            <Button
              variant="outline"
              icon={<Send size={16} />}
              className="min-h-[44px] sm:min-h-0"
              disabled={ccRequesting}
              onClick={requestCrossClinicHistory}
            >
              Запросить историю из других клиник
            </Button>
          )}
          {canReadClinicalChart && selected.iin && ccStatus === 'pending' && (
            <Button variant="outline" icon={<Send size={16} />} className="min-h-[44px] sm:min-h-0" disabled>
              Запрос отправлен пациенту
            </Button>
          )}
          {canReadClinicalChart && selected.iin && ccStatus === 'declined' && (
            <Button
              variant="outline"
              icon={<Send size={16} />}
              className="min-h-[44px] sm:min-h-0"
              disabled={ccRequesting}
              onClick={requestCrossClinicHistory}
            >
              Запросить повторно
            </Button>
          )}
          {canReadClinicalChart && selected.iin && ccStatus === 'approved' && (
            <Button
              variant="outline"
              icon={<FileText size={16} />}
              className="min-h-[44px] sm:min-h-0"
              onClick={() => navigate(`/crm/medical-card?patient=${selected.id}`)}
            >
              История из других клиник доступна
            </Button>
          )}
        </div>
      </div>

      {canReadClinicalChart && (
        <WorkflowCoachCard
          topic="clinicPatientRecord"
          title="Карта пациента: одна запись, клинический итог и план лечения"
          summary="Корректная история начинается с одной карточки пациента и продолжается только подтверждёнными клиническими событиями."
          steps={[
            { title: "Сначала найдите существующую карточку", detail: "Поищите по ИИН, телефону и ФИО с учётом доступных полей. Проверьте возможные дубликаты и используйте существующую карточку, если это тот же человек." },
            { title: "Сверьте личность и контактные данные", detail: "Перед изменением медицинских данных убедитесь, что открыта правильная карточка. Учитывайте доступ к персональным и межклиническим данным: согласие и разрешения не следует обходить." },
            { title: "Зафиксируйте фактический клинический результат", detail: "Врач записывает жалобы, осмотр, диагноз, назначения и реально выполненные процедуры. Не подменяйте клиническую запись свободным комментарием." },
            { title: "Разделите план и выполненную работу", detail: "План лечения описывает рекомендуемые будущие этапы. Отмечайте процедуру выполненной только после фактического проведения, затем согласуйте контроль или следующий визит." },
          ]}
          warning="План лечения не означает, что процедуры уже выполнены или оплачены. Не создавайте новую карточку только из-за отличия в написании имени."
          className="mb-4"
        />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[280px_1fr] gap-5">
        {/* Patient card */}
        <div className="space-y-4">
          <Card padding="lg" className="border-bdr-subtle bg-surface-1 shadow-sm">
            <div className="text-center mb-5">
              <Avatar name={selected.name} size="xl" className="mx-auto mb-3" />
              <p className="text-base font-bold text-txt-primary">{selected.name}</p>
              <Badge variant={(CAT_BADGE[catKey] || 'default') as any} size="md" className="mt-2">
                {cat.l}
              </Badge>
            </div>

            {patientSummary && (
              <div className="grid grid-cols-2 gap-2 mb-4 text-left">
                <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-2.5">
                  <p className="text-[10px] text-txt-muted uppercase tracking-wide">Баланс</p>
                  <p className={cn('text-sm font-bold', (patientSummary.balance || 0) > 0 ? 'text-error' : 'text-success')}>
                    {tg(patientSummary.balance || 0)}
                  </p>
                </div>
                <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-2.5">
                  <p className="text-[10px] text-txt-muted uppercase tracking-wide">Планы</p>
                  <p className="text-sm font-bold text-txt-primary">{patientSummary.openPlans || 0} откр.</p>
                </div>
                <div className="col-span-2 rounded-lg bg-white/[0.03] border border-white/[0.06] p-2.5">
                  <p className="text-[10px] text-txt-muted uppercase tracking-wide">След. визит</p>
                  <p className="text-sm font-medium text-txt-primary">
                    {patientSummary.nextVisit
                      ? `${patientSummary.nextVisit.date || ''} ${patientSummary.nextVisit.time || ''} · ${patientSummary.nextVisit.service || 'приём'}`
                      : 'Не записан'}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-2.5 text-sm text-txt-secondary">
              {selected.phone && (
                <div className="flex items-center gap-2.5">
                  <Phone size={14} className="text-txt-muted shrink-0" />
                  <span>{formatPhone(selected.phone)}</span>
                </div>
              )}
              {selected.email && (
                <div className="flex items-center gap-2.5">
                  <Mail size={14} className="text-txt-muted shrink-0" />
                  <span className="truncate">{selected.email}</span>
                </div>
              )}
              {selected.dob && (
                <div className="flex items-center gap-2.5">
                  <Calendar size={14} className="text-txt-muted shrink-0" />
                  <span>{fd(selected.dob)} ({calculateAge(selected.dob)} лет)</span>
                </div>
              )}
              {selected.address && (
                <div className="flex items-center gap-2.5">
                  <MapPin size={14} className="text-txt-muted shrink-0" />
                  <span>{selected.address}</span>
                </div>
              )}
              {selected.notes && (
                <div className="mt-3 p-2.5 rounded-lg bg-warning/10 border border-warning/20 text-warning text-xs flex items-start gap-2">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <span>{selected.notes}</span>
                </div>
              )}
            </div>
          </Card>

          <Card padding="md" className="border-bdr-subtle bg-surface-1 shadow-sm">
            <p className="text-xs font-bold text-txt-muted uppercase tracking-wider mb-3">Статистика</p>
            <div className="space-y-2">
              {[
                { label: 'Визитов всего', value: patientAppts.length },
                { label: 'Завершено', value: patientAppts.filter(a => a.status === 'done').length },
                { label: 'Отменено', value: patientAppts.filter(a => a.status === 'cancelled').length },
              ].map((s, i) => (
                <div key={i} className="flex justify-between items-center py-1.5 border-b border-bdr-subtle last:border-b-0">
                  <span className="text-xs text-txt-secondary">{s.label}</span>
                  <span className="text-sm font-semibold text-txt-primary">{s.value}</span>
                </div>
              ))}
            </div>
          </Card>

          {canReadClinicalChart && <AiInsightCard patientId={selected.id} />}
        </div>

        {/* Right panel */}
        <Card padding="none" className="overflow-hidden border-bdr-subtle bg-surface-1 shadow-sm">
          <div className="border-b border-bdr-subtle px-3 sm:px-5">
            <Tabs tabs={PATIENT_TABS} active={activeTab} onChange={setActiveTab} size="sm" ariaLabel="Разделы карты пациента" />
          </div>

          <div className="p-3 sm:p-5">
            <AnimatePresence mode="wait">
              {activeTab === 'info' && (
                <motion.div key="info" initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }} transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.15 }}>
                  <p className="text-sm font-bold text-txt-primary mb-3">Планы и заметки</p>
                  <div className="p-4 rounded-xl border border-dashed border-bdr-subtle text-sm text-txt-secondary mb-5">
                    {selected.notes || 'Нет особых заметок. Для добавления нажмите «Редактировать».'}
                  </div>
                </motion.div>
              )}

              {activeTab === 'odontogram' && (
                <motion.div key="odonto" initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }} transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.15 }}>
                  <div className="mb-4">
                    <ToothLegend />
                  </div>
                  <Odontogram3D
                    patientTeeth={teethState}
                    onToothClick={handleToothClick}
                    selectedTooth={selectedTooth ?? undefined}
                  />
                  {selectedTooth && (
                    <SurfaceEditor
                      toothNumber={selectedTooth}
                      tooth={teethState[selectedTooth]}
                      surfaces={typeof teethState[selectedTooth] === 'object' ? teethState[selectedTooth]?.surfaces : {}}
                      onSave={handleSaveToothSurfaces}
                      onCancel={() => setSelectedTooth(null)}
                    />
                  )}
                  <AutoTreatmentPlan
                    teeth={teethState}
                    patientId={selected.id}
                    patientName={selected.name || (selected as any).fullName}
                    clinicId={clinic?.id || selected.clinicId}
                    onAddToPlan={async (recs) => {
                      const clinicId = clinic?.id || selected.clinicId
                      if (!clinicId) {
                        showToast('Выберите клинику', 'error')
                        return
                      }
                      try {
                        const synced = await syncOdontogramToTreatmentPlan({
                          clinicId,
                          patientId: selected.id,
                          patientName: selected.name,
                          teeth: teethState,
                        })
                        showToast(
                          synced
                            ? `${synced.created ? 'Создан' : 'Обновлён'} план · ${synced.count} поз.`
                            : `Нет позиций (${recs.length})`,
                          'success',
                        )
                        navigate(`/crm/treatment-plans?patient=${selected.id}`)
                      } catch {
                        showToast('Не удалось сохранить план лечения', 'error')
                      }
                    }}
                  />
                </motion.div>
              )}

              {activeTab === 'payment' && (
                <motion.div key="payment" initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }} transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.15 }}>
                  <p className="text-sm font-bold text-txt-primary mb-4">Оплата и финансовые операции</p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
                    {[
                      { label: 'Всего оплачено', value: patientAppts.filter(a => a.status === 'done').reduce((sum, a) => sum + (a.price || 0), 0), color: 'text-success' },
                      { label: 'Ожидает оплаты', value: patientAppts.filter(a => a.status === 'confirmed' || a.status === 'scheduled').reduce((sum, a) => sum + (a.price || 0), 0), color: 'text-warning' },
                      { label: 'Скидки', value: catKey === 'vip' ? '15%' : catKey === 'regular' ? '5%' : '0%', color: 'text-info' },
                    ].map((s, i) => (
                      <div key={i} className="p-4 rounded-xl border border-bdr-subtle bg-white/[0.02] text-center">
                        <p className="text-xs text-txt-muted mb-1.5">{s.label}</p>
                        <p className={cn('text-xl font-bold', s.color)}>
                          {typeof s.value === 'number' ? formatMoney(s.value) : s.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="p-4 rounded-xl border border-bdr-subtle bg-white/[0.02] mb-5 space-y-4">
                    <p className="text-sm font-semibold text-txt-primary m-0">Внести оплату</p>
                    {pendingPay ? (
                      <PaymentQrPanel
                        payment={pendingPay}
                        title={pendingPay.title || `Оплата · ${selected?.name || 'пациент'}`}
                        amount={Number(payment.amount)}
                        busy={payBusy}
                        onConfirm={async () => {
                          if (!pendingPay?.id || !selected?.id) return
                          setPayBusy(true)
                          try {
                            const res = await api.confirmPayment(pendingPay.id)
                            if (res?.status === 'paid' || res?.settled || res?.alreadyPaid) {
                              await upsertReceipt({
                                clinicId: clinic?.id,
                                patientId: selected.id,
                                patientName: selected.name,
                                amount: Number(payment.amount),
                                total: Number(payment.amount),
                                payMethod: payment.payMethod,
                                status: 'paid',
                                service: 'Оплата',
                                date: new Date().toISOString().slice(0, 10),
                                items: [{ name: 'Оплата', price: Number(payment.amount), qty: 1 }],
                              })
                              showToast(`Оплата ${tg(Number(payment.amount))} подтверждена`, 'success')
                              setPayment(EMPTY_PAYMENT)
                              setPendingPay(null)
                            } else {
                              showToast('Оплата ещё не подтверждена', 'info')
                            }
                          } catch (err: any) {
                            showToast(err?.message || 'Оплата не подтверждена', 'error')
                          } finally {
                            setPayBusy(false)
                          }
                        }}
                        onCancel={() => setPendingPay(null)}
                        hint="Покажите QR пациенту. После оплаты нажмите «Проверить оплату»."
                      />
                    ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                      <Input
                        label="Сумма (₸)"
                        type="number"
                        placeholder="0"
                        value={payment.amount}
                        onChange={e => setPayment({ ...payment, amount: e.target.value })}
                      />
                      <Select
                        label="Тип оплаты"
                        value={payment.payMethod}
                        onChange={e => setPayment({ ...payment, payMethod: e.target.value })}
                        options={[
                          { value: 'QR-оплата', label: 'QR / Kaspi' },
                          { value: 'cash', label: 'Наличные' },
                          { value: 'card', label: 'Карта' },
                          { value: 'transfer', label: 'Перевод' },
                        ]}
                      />
                      <Button
                        icon={<CreditCard size={16} />}
                        loading={payBusy}
                        className="min-h-[44px] sm:min-h-0"
                        onClick={async () => {
                          if (!selected?.id) { showToast('Выберите пациента', 'warning'); return }
                          if (!payment.amount || Number(payment.amount) <= 0) { showToast('Укажите сумму', 'warning'); return }
                          try {
                            if (isOnlineQrMethod(payment.payMethod)) {
                              setPayBusy(true)
                              const created = await api.createPayment({
                                amount: Number(payment.amount),
                                domain: 'crm',
                                refType: 'crm_invoice',
                                refId: selected.id,
                                meta: {
                                  clinicId: clinic?.id || null,
                                  patientId: selected.id,
                                  patientName: selected.name,
                                  title: `Оплата · ${selected.name}`,
                                },
                              })
                              const qr = extractPaymentQrUrl(created)
                              setPendingPay({
                                ...created,
                                qr: qr || created?.qr,
                                title: `Оплата · ${selected.name}`,
                              })
                              showToast(qr ? 'Счёт создан — покажите QR ниже' : 'Счёт создан — завершите оплату ниже', 'success')
                              return
                            }
                            await upsertReceipt({
                              clinicId: clinic?.id,
                              patientId: selected.id,
                              patientName: selected.name,
                              amount: Number(payment.amount),
                              total: Number(payment.amount),
                              payMethod: payment.payMethod,
                              status: 'paid',
                              service: 'Оплата',
                              date: new Date().toISOString().slice(0, 10),
                              items: [{ name: 'Оплата', price: Number(payment.amount), qty: 1 }],
                            })
                            showToast(`Оплата ${tg(Number(payment.amount))} внесена успешно`, 'success')
                            setPayment(EMPTY_PAYMENT)
                          } catch (err: any) {
                            showToast(err?.message || 'Не удалось сохранить оплату', 'error')
                          } finally {
                            setPayBusy(false)
                          }
                        }}
                      >
                        {isOnlineQrMethod(payment.payMethod) ? 'QR' : 'Внести'}
                      </Button>
                    </div>
                    )}
                    <div className="pt-4 border-t border-bdr-subtle flex items-end gap-3 flex-wrap">
                      <div className="flex-1 min-w-[140px]">
                        <p className="text-xs text-txt-muted mb-1">Предоплата / баланс</p>
                        <p className="text-lg font-bold text-dv-gold">{tg(Number(selected.prepaidBalance || 0))}</p>
                      </div>
                      {canWriteBilling && (<Button
                        variant="secondary"
                        size="sm"
                        onClick={() => { setDepositAmount('10000'); setDepositOpen(true) }}
                      >
                        Пополнить баланс
                      </Button>)}
                    </div>
                  </div>

                  <p className="text-sm font-semibold text-txt-primary mb-3">История платежей</p>
                  {(() => {
                    const patientReceipts = (receipts || []).filter(
                      (r: any) => r.patientId === selected?.id || r.patientName === selected?.name,
                    )
                    const fromAppts = patientAppts.filter(a => a.price)
                    if (patientReceipts.length === 0 && fromAppts.length === 0) {
                      return (
                        <EmptyState
                          icon={<CreditCard size={32} />}
                          title="Нет записей об оплате"
                          description="Внесите оплату выше или завершите приём в кассе"
                        />
                      )
                    }
                    return (
                      <div className="space-y-2">
                        {patientReceipts.map((r: any) => (
                          <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-bdr-subtle bg-white/[0.02]">
                            <div>
                              <p className="text-sm font-semibold text-txt-primary">{r.service || r.notes || 'Оплата'}</p>
                              <p className="text-xs text-txt-muted mt-0.5">{fd(r.date || r.paidAt || r.createdAt)}</p>
                            </div>
                            <Badge variant="success" size="sm">+{Number(r.total || r.amount || 0).toLocaleString()} ₸</Badge>
                          </div>
                        ))}
                        {fromAppts.map(a => (
                          <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-bdr-subtle bg-white/[0.02]">
                            <div>
                              <p className="text-sm font-semibold text-txt-primary">{a.reason || a.service || '---'}</p>
                              <p className="text-xs text-txt-muted mt-0.5">{fd(a.date)} · {a.time}</p>
                            </div>
                            <Badge variant="info" size="sm">+{(a.price || 0).toLocaleString()} ₸</Badge>
                          </div>
                        ))}
                      </div>
                    )
                  })()}
                </motion.div>
              )}

              {activeTab === 'photos' && (
                <motion.div key="photos" initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }} transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.15 }}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-bdr-subtle bg-surface-1/60 px-3 py-2">
                    <p className="m-0 text-xs text-txt-secondary">
                      {photoToothNumber !== null
                        ? `Новые снимки будут привязаны к зубу ${photoToothNumber} (FDI).`
                        : 'Общие снимки пациента без привязки к отдельному зубу.'}
                    </p>
                    {photoToothNumber !== null && (
                      <Button size="sm" variant="ghost" onClick={() => {
                        setPhotoToothNumber(null)
                        setParams((current) => {
                          const next = new URLSearchParams(current)
                          next.delete('tooth')
                          return next
                        }, { replace: true })
                      }}>Все фото пациента</Button>
                    )}
                  </div>
                  <div className="flex gap-2 mb-4 flex-wrap">
                    {Object.entries(PHOTO_LABELS).map(([key, label]) => (
                      <Button
                        key={key}
                        variant={photoCategory === key ? 'outline' : 'ghost'}
                        size="sm"
                        icon={PHOTO_ICONS[key]}
                        onClick={() => setPhotoCategory(key)}
                        className={cn(photoCategory === key ? 'border-dv-gold/50 text-dv-gold' : '', 'min-h-[44px] sm:min-h-0')}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>

                  {canManagePhotos ? (
                    <label className="flex flex-col items-center justify-center p-6 sm:p-8 border-2 border-dashed border-bdr rounded-xl cursor-pointer text-txt-secondary text-sm hover:border-dv-gold/40 hover:text-dv-gold transition-all mb-4">
                      <input type="file" accept="image/*" multiple onChange={handlePhotoUpload} className="hidden" />
                      <Camera size={32} className="mb-2 text-txt-muted" />
                      Нажмите для загрузки фото
                    </label>
                  ) : (
                    <p className="mb-4 rounded-lg border border-bdr-subtle bg-surface-1/40 px-3 py-2 text-xs text-txt-muted">
                      Просмотр снимков доступен. Для загрузки и удаления требуется право записи в карту пациента.
                    </p>
                  )}

                  {photosLoading ? (
                    <p className="py-6 text-center text-sm text-txt-muted">Загружаем снимки…</p>
                  ) : visiblePhotos.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                      {visiblePhotos.map(photo => (
                        <div key={photo.id} className="rounded-xl overflow-hidden border border-bdr-subtle group">
                          <img src={photo.url} alt={photo.name || (photo.toothNumber !== null ? `Фото зуба ${photo.toothNumber}` : 'Фото пациента')} className="w-full h-32 object-cover" />
                          <div className="flex items-center justify-between gap-2 p-2 text-xs text-txt-muted">
                            <span>{fd(photo.date)}</span>
                            <span>{photo.toothNumber !== null ? `Зуб ${photo.toothNumber}` : 'Общий снимок'}</span>
                            {canManagePhotos && (
                              <button
                                type="button"
                                aria-label={`Удалить снимок ${photo.name || photo.id}`}
                                onClick={async () => {
                                  try {
                                    await api.deletePhoto(photo.id)
                                    setPhotos(prev => prev.filter(p => p.id !== photo.id))
                                  } catch {
                                    showToast('Не удалось удалить фото', 'error')
                                  }
                                }}
                                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-error/60 transition-colors hover:text-error focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-error"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      icon={<Camera size={32} />}
                      title={photoToothNumber !== null ? `Нет фото зуба ${photoToothNumber} в этой категории` : 'Нет фото в этой категории'}
                    />
                  )}
                </motion.div>
              )}

              {activeTab === 'history' && (
                <motion.div key="history" initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }} transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.15 }}>
                  <p className="text-sm font-bold text-txt-primary mb-4">История посещений</p>
                  {patientAppts.length === 0 ? (
                    <EmptyState
                      icon={<History size={32} />}
                      title="Нет записей о посещениях"
                    />
                  ) : (
                    <div className="space-y-2">
                      {patientAppts.map(a => (
                        <div
                          key={a.id}
                          className={cn(
                            'flex items-center justify-between p-3 rounded-xl border border-bdr-subtle bg-white/[0.02]',
                            'border-l-3',
                            a.status === 'done' && 'border-l-success',
                            a.status === 'scheduled' && 'border-l-info',
                            a.status === 'confirmed' && 'border-l-success',
                            a.status === 'cancelled' && 'border-l-error',
                          )}
                        >
                          <div>
                            <p className="text-sm font-semibold text-txt-primary">{a.reason || a.service || '---'}</p>
                            <p className="text-xs text-txt-muted mt-0.5">{fd(a.date)} · {a.time}</p>
                          </div>
                          <Badge variant={(STATUS_BADGE[a.status] || 'default') as any} size="sm" dot>
                            {STATUS_LABEL[a.status] || a.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}

                  {canReadClinicalChart && (
                    <section className="mt-5 border-t border-bdr-subtle pt-4">
                      <p className="text-sm font-bold text-txt-primary mb-3">История изменений зубной карты</p>
                      {patientAuditLoading ? (
                        <p className="text-xs text-txt-muted">Загружаем журнал изменений…</p>
                      ) : visiblePatientAudit.filter((entry: any) => Array.isArray(entry.details?.toothChanges) && entry.details.toothChanges.length > 0).length === 0 ? (
                        <p className="text-xs text-txt-muted">Изменения зубов пока не зарегистрированы.</p>
                      ) : (
                        <div className="space-y-2">
                          {visiblePatientAudit.filter((entry: any) => Array.isArray(entry.details?.toothChanges) && entry.details.toothChanges.length > 0).map((entry: any) => (
                            <article key={entry.id} className="rounded-xl border border-bdr-subtle bg-white/[0.02] p-3">
                              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-txt-primary">{entry.userName || entry.userId || 'Система'}</span>
                                <time className="text-[11px] text-txt-muted" dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time>
                              </div>
                              <div className="space-y-2">
                                {entry.details.toothChanges.map((change: any) => (
                                  <div key={change.tooth} className="text-xs text-txt-secondary">
                                    <span className="font-semibold text-txt-primary">Зуб {change.tooth}</span>
                                    <span> · {change.changedFields.map((field: string) => ({ status: 'статус', surfaces: 'поверхности', diagnosis: 'диагноз', note: 'заметка' }[field] || field)).join(', ')}</span>
                                    {change.changedFields.includes('status') && (
                                      <p className="mt-0.5 mb-0">Статус: {change.before?.status ? statusLabel(change.before.status) : '—'} → {change.after?.status ? statusLabel(change.after.status) : '—'}</p>
                                    )}
                                    {change.changedFields.includes('surfaces') && (
                                      <p className="mt-0.5 mb-0">Поверхности: {Object.entries(change.before?.surfaces || {}).map(([surface, value]) => `${getSurfaceDisplayKey(change.tooth, surface as SurfaceKey)}: ${statusLabel(String(value))}`).join(', ') || '—'} → {Object.entries(change.after?.surfaces || {}).map(([surface, value]) => `${getSurfaceDisplayKey(change.tooth, surface as SurfaceKey)}: ${statusLabel(String(value))}`).join(', ') || '—'}</p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </article>
                          ))}
                        </div>
                      )}
                    </section>
                  )}
                </motion.div>
              )}

              {activeTab === 'diagnostics' && selected && (
                <motion.div key="diagnostics" initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }} transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.15 }}>
                  <p className="text-sm font-bold text-txt-primary mb-4">Диагностические направления</p>
                  {patientReferrals.length === 0 ? (
                    <EmptyState icon={<Microscope size={32} />} title="Нет направлений" description="Создайте направление кнопкой ниже" />
                  ) : (
                    <div className="space-y-2">
                      {patientReferrals.map((r: any) => {
                        const statusInfo: any = {
                          SENT: { label: 'Отправлено', color: '#3498DB' },
                          ACCEPTED: { label: 'Принято', color: '#F39C12' },
                          IN_PROGRESS: { label: 'В работе', color: '#C9A96E' },
                          COMPLETED: { label: 'Завершено', color: '#27AE60' },
                          REVIEWED: { label: 'Подтверждено', color: '#2ECC71' },
                        };
                        const si = statusInfo[r.status] || { label: r.status, color: '#95A5A6' };
                        return (
                          <button key={r.id} onClick={() => navigate(`/diagnostics/referrals/${r.id}`)}
                            className="w-full text-left flex items-start gap-3 p-3 rounded-xl border border-bdr-subtle bg-white/[0.02] hover:bg-surface-1 transition-colors">
                            <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0`} style={{ backgroundColor: si.color }} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-semibold text-txt-primary">{r.studyType || '—'}</p>
                                <Badge variant="outline" size="xs" style={{ borderColor: si.color, color: si.color }}>{si.label}</Badge>
                              </div>
                              <p className="text-xs text-txt-muted mt-0.5">{r.center?.name || r.lab?.name || '—'} · {r.clinic?.name || ''}</p>
                              <p className="text-xs text-txt-muted">{r.cost ? `${Number(r.cost).toLocaleString()} ₸` : ''} {r.paid ? '· Оплачено' : ''}</p>
                              {r.result?.reportText && <p className="text-xs text-txt-ghost mt-1 line-clamp-2">{r.result.reportText.slice(0, 120)}</p>}
                            </div>
                            <p className="text-xs text-txt-ghost shrink-0">{new Date(r.createdAt).toLocaleDateString()}</p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="mt-4 pt-4 border-t border-bdr-subtle">
                    <Button variant="outline" size="sm" icon={<Microscope size={14} />}
                      onClick={() => navigate(`/diagnostics/referrals/new?patientId=${selected.id}&patientName=${encodeURIComponent(selected.name || '')}&patientPhone=${selected.phone || ''}`)}>
                      Новое направление
                    </Button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </Card>
        {formModal}
        {confirmDeleteModal}
        {depositModal}
      </div>
    </div>
    )
  }
