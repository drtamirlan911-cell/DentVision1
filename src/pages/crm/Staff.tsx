import React, { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Users, UserPlus, Shield, Stethoscope, Briefcase, Crown, Phone, Mail,
  Calendar, Lock, Edit, Eye, EyeOff, Clock, Award, Settings, Copy, Check, Link2, Camera, Trash2, ShieldCheck,
} from 'lucide-react'
import { useAuth } from '@/store/auth.store'
import { ORG_ROLES } from '@/store/auth.store'
import { useIam } from '@/iam/useIam'
import { useDataQuery } from '@/queries/useDataQuery'
import { queryKeys } from '@/queries/keys'
import { useQueryClient } from '@tanstack/react-query'
import { useToast } from '@/components/ui/ds/Toast'
import * as api from '@/utils/api'
import { Button } from '../../components/ui/ds/Button'
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/ds/Card'
import { Input, Textarea, Select } from '../../components/ui/ds/Input'
import { Badge } from '../../components/ui/ds/Badge'
import { Modal, ConfirmModal } from '../../components/ui/ds/Modal'
import { EmptyState } from '../../components/ui/ds/EmptyState'
import { PageHeader } from '../../components/ui/ds/StatCard'
import { Avatar } from '../../components/ui/ds/Avatar'
import { VISIBILITY_OPTIONS } from '../../utils/constants'
import { cn } from '../../lib/utils'
import { PROFILE_PHOTO_ACCEPT, readImageAsDataUrl } from '@/lib/image-upload'
import { MemberAccessDialog } from '@/components/team/MemberAccessDialog'
import type { User as UserType, Clinic, RoleInfo } from '../../types'

const ROLE_OPTIONS = [
  { value: 'doctor', label: 'Врач' },
  { value: 'assistant', label: 'Ассистент' },
  { value: 'cashier', label: 'Кассир' },
  { value: 'admin', label: 'Администратор' },
  { value: 'director', label: 'Руководитель' },
]

const isOwnerStaff = (role?: string) => ['owner', 'director'].includes(String(role || '').toLowerCase());

const INVITE_ROLE_OPTIONS = [
  { value: 'doctor', label: 'Врач' },
  { value: 'assistant', label: 'Ассистент' },
  { value: 'cashier', label: 'Кассир' },
  { value: 'admin', label: 'Администратор' },
  { value: 'director', label: 'Руководитель' },
]

const ROLE_ICON: Record<string, React.ReactNode> = {
  owner: <Crown size={18} />,
  director: <Crown size={18} />,
  admin: <Briefcase size={18} />,
  cashier: <Briefcase size={18} />,
  doctor: <Stethoscope size={18} />,
  assistant: <Shield size={18} />,
}

const ROLE_BADGE: Record<string, string> = {
  owner: 'gold',
  director: 'gold',
  admin: 'info',
  cashier: 'warning',
  doctor: 'success',
  assistant: 'default',
}

const ROLE_LABELS: Record<string, string> = {
  owner: 'Руководитель',
  director: 'Руководитель',
  admin: 'Администратор',
  cashier: 'Кассир',
  doctor: 'Врач',
  assistant: 'Ассистент',
}

const SPECS = [
  { value: '', label: '--- Без специализации ---' },
  { value: 'Терапевт', label: 'Терапевт' },
  { value: 'Ортопед', label: 'Ортопед' },
  { value: 'Хирург', label: 'Хирург' },
  { value: 'Ортодонт', label: 'Ортодонт' },
  { value: 'Пародонтолог', label: 'Пародонтолог' },
  { value: 'Детский стоматолог', label: 'Детский стоматолог' },
  { value: 'Имплантолог', label: 'Имплантолог' },
  { value: 'Ассистент', label: 'Ассистент' },
  { value: 'Администратор', label: 'Администратор' },
]

const PAGE_ICONS: Record<string, string> = {
  dashboard: 'Дашборд', schedule: 'Расписание', patients: 'Пациенты', 'medical-card': 'Карта',
  cashier: 'Финансы',
  finance: 'Финансы',
  'clinic-settings': 'Настройки клиники',
  pricelist: 'Прайс', lab: 'Лаборатория', ai: 'AI', staff: 'Сотрудники',
  promotions: 'Акции', inventory: 'Склад', shop: 'Магазин', school: 'Школа',
  analytics: 'Аналитика', settings: 'Настройки', reminders: 'Напоминания',
  admin: 'Админ', audit: 'Аудит', backup: 'Бэкап',
}

const ROLE_DESC: Record<string, string> = {
  director: 'Полный доступ: расписание, пациенты, финансы/касса, лаборатория, AI, персонал, настройки клиники.',
  admin: 'Администратор управляет расписанием, пациентами, сотрудниками и настройками клиники.',
  cashier: 'Кассир принимает оплату и работает со счетами в пределах назначенного филиала. Медицинская карта и склад недоступны.',
  doctor: 'Доступ: своё расписание, пациенты, лаборатория, AI. Видит только свои записи.',
  assistant: 'Ограниченный доступ: расписание (только просмотр), базовая информация о пациентах. Не может редактировать данные.',
}

interface OutletContext {
  clinic: Clinic & { id: string; name: string }
  user: UserType
  roleInfo?: RoleInfo
}

interface StaffForm {
  name: string
  login: string
  password: string
  role: string
  spec: string
  phone: string
  email: string
  bio: string
  photoUrl: string
  visibility: string
  experienceYears: number | string
  commissionPercent: number | string
  baseSalary: number | string
  payType: string
  workSchedule?: {
    start: string
    end: string
    workDays: string[]
  }
}

const EMPTY_FORM: StaffForm = {
  name: '', login: '', password: '', role: 'doctor', spec: '', phone: '',
  email: '', bio: '', photoUrl: '', visibility: 'public', experienceYears: 0,
  commissionPercent: 30,
  baseSalary: 0,
  payType: 'commission',
}

const stagger = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.03 } } }
const fadeUp = { hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } }

export default function Staff() {
  const { clinic, user } = useOutletContext<OutletContext>()
  const { addStaffMember, roleInfo, role, activeMembership } = useAuth()
  const iam = useIam()
  const clinicId = clinic?.id || user?.clinicId || ''
  const { users: staff } = useDataQuery(clinicId)
  const queryClient = useQueryClient()
  const { toast, showToast, clearToast } = useToast()
  const [modalOpen, setModalOpen] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteForm, setInviteForm] = useState({ email: '', role: 'doctor', expiresInDays: 7 })
  const [inviteResult, setInviteResult] = useState<{ code: string; email?: string | null; role?: string } | null>(null)
  const [inviteSaving, setInviteSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  const [profileModal, setProfileModal] = useState<UserType | null>(null)
  const [accessTarget, setAccessTarget] = useState<UserType | null>(null)
  const [form, setForm] = useState<StaffForm>(EMPTY_FORM)
  const [photoUploading, setPhotoUploading] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const photoInputRef = React.useRef<HTMLInputElement>(null)

  const handleStaffPhoto = async (file: File | null) => {
    if (!file) return
    setPhotoUploading(true)
    try {
      const dataUrl = await readImageAsDataUrl(file)
      setForm((prev) => ({ ...prev, photoUrl: dataUrl }))
      showToast('Фото загружено', 'success')
    } catch (e: any) {
      showToast(e?.message || 'Не удалось загрузить фото', 'error')
    } finally {
      setPhotoUploading(false)
    }
  }
  const [filter, setFilter] = useState('all')
  const [editingStaff, setEditingStaff] = useState<UserType | null>(null)
  const filtered = filter === 'all' ? staff : staff.filter(s => s.role === filter)

  const canManage = !!roleInfo?.canAddStaff || iam.can('canManageClinicSettings')
  const canGrantOwner = String(activeMembership?.role || '').toUpperCase() === 'OWNER' || String(role || '').toUpperCase() === 'SUPERADMIN'
  const staffRoleOptions = canGrantOwner ? ROLE_OPTIONS : ROLE_OPTIONS.filter((option) => option.value !== 'director')
  const inviteRoleOptions = canGrantOwner ? INVITE_ROLE_OPTIONS : INVITE_ROLE_OPTIONS.filter((option) => option.value !== 'director')
  const canManageMember = (member: UserType | null) => canManage && !!member && (!isOwnerStaff(member.role) || canGrantOwner)

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!clinicId) {
      showToast('Выберите клинику', 'warning')
      return
    }
    setInviteSaving(true)
    try {
      const inv = await api.createInvitation({
        clinicId,
        email: inviteForm.email.trim() || undefined,
        role: inviteForm.role,
        expiresInDays: Number(inviteForm.expiresInDays) || 7,
      })
      const code = inv?.code
      if (!code) throw new Error('Сервер не вернул код приглашения')
      setInviteResult({ code, email: inv.email, role: inv.role })
      showToast('Приглашение создано', 'success')
    } catch (err: any) {
      showToast(err?.message || 'Не удалось создать приглашение', 'error')
    } finally {
      setInviteSaving(false)
    }
  }

  const copyInviteCode = async () => {
    if (!inviteResult?.code) return
    try {
      await navigator.clipboard.writeText(inviteResult.code)
      setCopied(true)
      showToast('Код скопирован', 'success')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      showToast('Не удалось скопировать', 'warning')
    }
  }

  const openInvite = () => {
    setInviteForm({ email: '', role: 'doctor', expiresInDays: 7 })
    setInviteResult(null)
    setCopied(false)
    setInviteOpen(true)
  }

  const refreshStaff = () => {
    queryClient.invalidateQueries({ queryKey: [...queryKeys.users, clinicId] })
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!clinicId) {
      showToast('Выберите клинику', 'warning')
      return
    }

    if (editingStaff) {
      if (!form.name.trim()) {
        showToast('Укажите ФИО', 'warning')
        return
      }
      try {
        await api.updateClinicStaff(clinicId, editingStaff.id, {
          name: form.name.trim(),
          phone: form.phone || undefined,
          role: form.role,
          spec: form.spec || undefined,
          commissionPercent: Number(form.commissionPercent) || 0,
          baseSalary: Number(form.baseSalary) || 0,
          payType: form.payType || 'commission',
        })
        showToast('Сотрудник обновлён', 'success')
        setModalOpen(false)
        setForm(EMPTY_FORM)
        setEditingStaff(null)
        refreshStaff()
      } catch (err: any) {
        showToast(err?.message || 'Не удалось сохранить', 'error')
      }
      return
    }

    if (!form.name || !form.login || !form.password) {
      showToast('Заполните все обязательные поля', 'warning')
      return
    }
    if (form.password.length < 6) {
      showToast('Пароль должен быть не менее 6 символов', 'warning')
      return
    }
    try {
      const email = form.email?.trim() || `${form.login.trim().toLowerCase()}@dentvision.local`
      await api.upsertClinicStaff(clinicId, {
        email,
        password: form.password,
        name: form.name.trim(),
        phone: form.phone || undefined,
        role: form.role,
        spec: form.spec || undefined,
        commissionPercent: Number(form.commissionPercent) || 0,
        baseSalary: Number(form.baseSalary) || 0,
        payType: form.payType || 'commission',
      })
      showToast(`${ROLE_LABELS[form.role] || 'Сотрудник'} добавлен`, 'success')
      setModalOpen(false)
      setForm(EMPTY_FORM)
      setEditingStaff(null)
      refreshStaff()
    } catch (err: any) {
      showToast(err?.message || 'Не удалось добавить сотрудника', 'error')
    }
  }

  const openEditStaff = (member: UserType) => {
    setEditingStaff(member)
    setForm({
      name: member.name || '',
      login: member.login || '',
      password: '',
      role: member.role || 'doctor',
      spec: member.spec || '',
      phone: member.phone || '',
      email: member.email || '',
      bio: (member as any).bio || '',
      photoUrl: member.photoUrl || '',
      visibility: member.visibility || 'public',
      experienceYears: member.experienceYears || 0,
      commissionPercent: (member as any).commissionPercent ?? 30,
      baseSalary: (member as any).baseSalary ?? 0,
      payType: (member as any).payType || 'commission',
      workSchedule: (member as any).workSchedule || { start: '09:00', end: '18:00', workDays: ['пн', 'вт', 'ср', 'чт', 'пт'] },
    })
    setModalOpen(true)
  }

  const [deleteStaffTarget, setDeleteStaffTarget] = useState<UserType | null>(null)
  const confirmDeleteStaff = (member: UserType) => {
    if (!clinicId) {
      showToast('Выберите клинику', 'warning')
      return
    }
    if (member.id === user?.id) {
      showToast('Нельзя удалить самого себя', 'warning')
      return
    }
    setDeleteStaffTarget(member)
  }
  const handleDeleteStaff = async (member: UserType) => {
    setDeleteStaffTarget(null)
    setDeletingId(member.id)
    try {
      await api.deleteClinicStaff(clinicId, member.id)
      showToast('Сотрудник удалён из клиники', 'success')
      if (profileModal?.id === member.id) setProfileModal(null)
      if (editingStaff?.id === member.id) {
        setEditingStaff(null)
        setModalOpen(false)
      }
      refreshStaff()
    } catch (err: any) {
      showToast(err?.message || 'Не удалось удалить сотрудника', 'error')
    } finally {
      setDeletingId(null)
    }
  }

  const inviteModal = (
    <Modal
      open={inviteOpen}
      onClose={() => setInviteOpen(false)}
      title="Пригласить сотрудника"
      size="md"
    >
      {inviteResult ? (
        <div className="space-y-4">
          <p className="text-sm text-txt-secondary">
            Отправьте код сотруднику. Он войдёт в аккаунт и введёт код в разделе «Мои клиники» → «Вступить по коду».
          </p>
          <div className="p-4 rounded-xl border border-dv-gold/30 bg-dv-gold/5 text-center space-y-2">
            <p className="text-2xs uppercase tracking-wider text-txt-muted">Код приглашения</p>
            <p className="text-2xl font-bold tracking-[0.2em] text-dv-gold font-mono">{inviteResult.code}</p>
            {inviteResult.email && (
              <p className="text-xs text-txt-muted">для {inviteResult.email}</p>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <Button className="w-full sm:flex-1 min-h-11" icon={copied ? <Check size={16} /> : <Copy size={16} />} onClick={copyInviteCode}>
              {copied ? 'Скопировано' : 'Скопировать код'}
            </Button>
            <Button className="w-full sm:w-auto min-h-11" variant="ghost" onClick={() => { setInviteResult(null); setInviteForm({ email: '', role: 'doctor', expiresInDays: 7 }) }}>
              Ещё приглашение
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleInvite} className="space-y-4">
          <Input
            label="Email (необязательно)"
            type="email"
            value={inviteForm.email}
            onChange={e => setInviteForm({ ...inviteForm, email: e.target.value })}
            placeholder="doctor@example.com"
            icon={<Mail size={16} />}
          />
          <p className="text-2xs text-txt-muted -mt-2">
            Если указать email, код сможет использовать только этот адрес.
          </p>
          <Select
            label="Роль *"
            value={inviteForm.role}
            onChange={e => setInviteForm({ ...inviteForm, role: e.target.value })}
            options={inviteRoleOptions}
          />
          <div className={cn(
            'p-3 rounded-lg border text-xs text-txt-secondary',
            'bg-white/[0.02] border-bdr-subtle',
          )}>
            {ROLE_DESC[inviteForm.role] || 'Доступ определяется выбранной ролью.'}
          </div>
          <Input
            label="Срок действия (дней)"
            type="number"
            value={inviteForm.expiresInDays}
            onChange={e => setInviteForm({ ...inviteForm, expiresInDays: Number(e.target.value) || 7 })}
            min={1}
            max={90}
          />
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <Button type="submit" className="w-full sm:flex-1 min-h-11" disabled={inviteSaving} icon={<Link2 size={16} />}>
              {inviteSaving ? 'Создание…' : 'Создать приглашение'}
            </Button>
            <Button type="button" className="w-full sm:w-auto min-h-11" variant="ghost" onClick={() => setInviteOpen(false)}>Отмена</Button>
          </div>
        </form>
      )}
    </Modal>
  )

  const staffFormModal = (
    <Modal
      open={modalOpen}
      onClose={() => setModalOpen(false)}
      title={editingStaff ? 'Редактировать сотрудника' : 'Добавить сотрудника'}
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="ФИО *"
          value={form.name}
          onChange={e => setForm({ ...form, name: e.target.value })}
          placeholder="Иванова Мария Сергеевна"
          required
          icon={<Users size={16} />}
        />

        <Select
          label="Роль *"
          value={form.role}
          onChange={e => setForm({ ...form, role: e.target.value })}
          options={staffRoleOptions}
        />

        <Select
          label="Тип оплаты"
          value={form.payType}
          onChange={e => setForm({ ...form, payType: e.target.value })}
          options={[
            { value: 'commission', label: '% от услуг' },
            { value: 'salary', label: 'Фиксированный оклад' },
            { value: 'mixed', label: 'Оклад + %' },
          ]}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(form.payType === 'commission' || form.payType === 'mixed') && (
            <Input
              label="% от услуг"
              type="number"
              value={form.commissionPercent}
              onChange={e => setForm({ ...form, commissionPercent: e.target.value })}
              placeholder="30"
            />
          )}
          {(form.payType === 'salary' || form.payType === 'mixed') && (
            <Input
              label="Оклад / мес."
              type="number"
              value={form.baseSalary}
              onChange={e => setForm({ ...form, baseSalary: e.target.value })}
              placeholder="0"
            />
          )}
        </div>
        <p className="text-2xs text-txt-muted -mt-2">
          Зарплата считается в «Финансы → Зарплата»: оклад за период + % от (цена − материалы)
        </p>

        <div className={cn(
          'p-3 rounded-lg border text-xs text-txt-secondary',
          'bg-white/[0.02] border-bdr-subtle',
        )}>
          {ROLE_DESC[form.role]}
        </div>

        {(form.role === 'doctor' || form.role === 'assistant') && (
          <Select
            label="Специализация"
            value={form.spec}
            onChange={e => setForm({ ...form, spec: e.target.value })}
            options={SPECS}
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Телефон"
            value={form.phone}
            onChange={e => setForm({ ...form, phone: e.target.value })}
            placeholder="+7 777 000 00 00"
            icon={<Phone size={16} />}
          />
          <Input
            label="Email"
            type="email"
            value={form.email}
            onChange={e => setForm({ ...form, email: e.target.value })}
            placeholder="doctor@clinic.kz"
            icon={<Mail size={16} />}
          />
        </div>

        {form.role === 'doctor' && (
          <Input
            label="Стаж (лет)"
            type="number"
            min="0"
            max="60"
            value={form.experienceYears}
            onChange={e => setForm({ ...form, experienceYears: e.target.value })}
            icon={<Award size={16} />}
          />
        )}

        {form.role === 'doctor' && (
          <Textarea
            label="О себе (био)"
            value={form.bio}
            onChange={e => setForm({ ...form, bio: e.target.value })}
            placeholder="Расскажите о себе, образовании, опыте работы..."
            rows={3}
          />
        )}

        {form.role === 'doctor' && (
          <Select
            label="Видимость профиля"
            value={form.visibility}
            onChange={e => setForm({ ...form, visibility: e.target.value })}
            options={VISIBILITY_OPTIONS as any}
          />
        )}

        {form.role === 'doctor' && (
          <div className="rounded-xl border border-bdr-subtle bg-white/[0.02] p-3 space-y-3">
            <div className="flex items-center gap-3">
              <Avatar name={form.name || '?'} size="lg" src={form.photoUrl || undefined} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-txt-primary">Фото</p>
                <p className="text-[11px] text-txt-muted mt-0.5">JPG, PNG или WEBP до 5 МБ</p>
              </div>
            </div>
            <input
              ref={photoInputRef}
              type="file"
              accept={PROFILE_PHOTO_ACCEPT}
              className="hidden"
              onChange={(e) => {
                void handleStaffPhoto(e.target.files?.[0] || null)
                e.target.value = ''
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                icon={<Camera size={14} />}
                loading={photoUploading}
                onClick={() => photoInputRef.current?.click()}
              >
                Загрузить фото
              </Button>
              {form.photoUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-11"
                  onClick={() => setForm({ ...form, photoUrl: '' })}
                >
                  Убрать
                </Button>
              )}
            </div>
          </div>
        )}

        {form.role === 'doctor' && (
          <div className="p-3 rounded-lg border border-bdr-subtle bg-white/[0.02]">
            <p className="text-xs font-semibold text-txt-secondary mb-3 flex items-center gap-1.5">
              <Calendar size={14} /> График работы врача
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
              <Input
                label="Начало рабочего дня"
                type="time"
                value={form.workSchedule?.start || '09:00'}
                onChange={e => setForm({ ...form, workSchedule: { ...form.workSchedule!, start: e.target.value } })}
              />
              <Input
                label="Конец рабочего дня"
                type="time"
                value={form.workSchedule?.end || '18:00'}
                onChange={e => setForm({ ...form, workSchedule: { ...form.workSchedule!, end: e.target.value } })}
              />
            </div>
            <p className="text-xs text-txt-muted mb-2">Рабочие дни:</p>
            <div className="flex gap-1.5 flex-wrap">
              {['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map(day => {
                const isSelected = (form.workSchedule?.workDays || ['пн', 'вт', 'ср', 'чт', 'пт']).includes(day)
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => {
                      const current = form.workSchedule?.workDays || ['пн', 'вт', 'ср', 'чт', 'пт']
                      const updated = isSelected ? current.filter(d => d !== day) : [...current, day]
                      setForm({ ...form, workSchedule: { ...form.workSchedule!, workDays: updated } })
                    }}
                    className={cn(
                      'px-2.5 py-1 min-h-11 min-w-11 text-xs font-medium rounded-md border transition-colors',
                      isSelected
                        ? 'border-dv-gold/50 bg-dv-gold/10 text-dv-gold'
                        : 'border-bdr-subtle bg-transparent text-txt-muted hover:text-txt-secondary'
                    )}
                  >
                    {day.toUpperCase()}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="border-t border-bdr-subtle pt-4">
          <p className="text-xs font-bold text-txt-muted uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <Settings size={14} /> Данные для входа
          </p>
          {!editingStaff && (
            <Input
              label="Логин *"
              value={form.login}
              onChange={e => setForm({ ...form, login: e.target.value.toLowerCase().replace(/\s/g, '_') })}
              placeholder="doctor_name"
              required
              icon={<Lock size={16} />}
            />
          )}
          {!editingStaff && (
            <Input
              label="Пароль *"
              type="password"
              value={form.password}
              onChange={e => setForm({ ...form, password: e.target.value })}
              placeholder="Минимум 6 символов"
              required
              icon={<Lock size={16} />}
            />
          )}
          {editingStaff && (
            <p className="text-xs text-txt-muted rounded-lg border border-bdr-subtle bg-surface-2 p-3">
              Пароль нельзя менять из кабинета клиники. Сотрудник использует безопасную процедуру восстановления доступа.
            </p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2 pt-2">
          <Button type="submit" className="w-full sm:flex-1 min-h-11">{editingStaff ? 'Сохранить' : 'Добавить сотрудника'}</Button>
          <Button type="button" className="w-full sm:w-auto min-h-11" variant="ghost" onClick={() => setModalOpen(false)}>Отмена</Button>
        </div>
      </form>
    </Modal>
  )

  const profileDetailModal = (
    <Modal
      open={!!profileModal}
      onClose={() => setProfileModal(null)}
      title="Профиль сотрудника"
      size="md"
    >
      {profileModal && (
        <>
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 mb-5">
            <Avatar
              name={profileModal.name}
              src={profileModal.photoUrl}
              size="xl"
            />
            <div className="min-w-0 text-center sm:text-left">
              <p className="text-lg font-bold text-txt-primary">{profileModal.name}</p>
              <div className="flex flex-wrap justify-center sm:justify-start gap-2 mt-1">
                <Badge variant={ROLE_BADGE[profileModal.role] as any || 'default'}>{ROLE_LABELS[profileModal.role]}</Badge>
                {profileModal.spec && <Badge variant="info">{profileModal.spec}</Badge>}
              </div>
            </div>
          </div>

          <div className="space-y-2.5 text-sm text-txt-secondary">
            {profileModal.phone && (
              <div className="flex items-center gap-2.5">
                <Phone size={14} className="text-txt-muted shrink-0" />
                <span>{profileModal.phone}</span>
              </div>
            )}
            {profileModal.email && (
              <div className="flex items-center gap-2.5">
                <Mail size={14} className="text-txt-muted shrink-0" />
                <span>{profileModal.email}</span>
              </div>
            )}
            {profileModal.experienceYears! > 0 && (
              <div className="flex items-center gap-2.5">
                <Award size={14} className="text-txt-muted shrink-0" />
                <span>Стаж: {profileModal.experienceYears} лет</span>
              </div>
            )}
            {(profileModal as any).bio && (
              <div className="mt-3 p-3 rounded-lg bg-white/[0.02] border border-bdr-subtle text-sm leading-relaxed">
                {(profileModal as any).bio}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2 mt-5">
            {canManageMember(profileModal) && (
              <Button className="w-full sm:flex-1 min-h-11" icon={<Edit size={16} />} onClick={() => { setProfileModal(null); openEditStaff(profileModal) }}>
                Редактировать
              </Button>
            )}
            {canManageMember(profileModal) && profileModal.id !== user?.id && (
              <Button
                className="w-full sm:w-auto min-h-11"
                variant="danger"
                icon={<Trash2 size={16} />}
                loading={deletingId === profileModal.id}
                onClick={() => confirmDeleteStaff(profileModal)}
              >
                Удалить
              </Button>
            )}
            <Button className="w-full sm:w-auto min-h-11" variant="ghost" onClick={() => setProfileModal(null)}>Закрыть</Button>
          </div>
        </>
      )}
    </Modal>
  )

  return (
    <div className="dv-page py-4 md:py-6">
      <PageHeader
        title="Сотрудники"
        subtitle={`${clinic?.name} · ${staff.length} чел.`}
        icon={<Users size={20} />}
        actions={
          canManage ? (
            <div className="flex flex-col sm:flex-row gap-2 w-full">
              <Button className="w-full sm:w-auto min-h-11" icon={<Link2 size={16} />} onClick={openInvite}>
                Пригласить
              </Button>
              <Button className="w-full sm:w-auto min-h-11" variant="secondary" icon={<UserPlus size={16} />} onClick={() => { setForm(EMPTY_FORM); setEditingStaff(null); setModalOpen(true) }}>
                Добавить вручную
              </Button>
            </div>
          ) : undefined
        }
      />

      {/* Role count cards */}
      <motion.div
        className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6"
        variants={stagger}
        initial="hidden"
        animate="show"
      >
        {Object.entries(ROLE_LABELS).map(([role, label]) => {
          const count = staff.filter(s => s.role === role).length
          return (
            <motion.div key={role} variants={fadeUp}>
              <button
                onClick={() => setFilter(filter === role ? 'all' : role)}
                className={cn(
                  'w-full p-4 rounded-xl border text-center transition-all duration-200',
                  filter === role
                    ? 'border-dv-gold/50 bg-dv-gold/5'
                    : 'border-bdr-subtle bg-surface-raised hover:bg-surface-raised-hover hover:border-bdr/50'
                )}
              >
                <div className={cn(
                  'flex items-center justify-center w-10 h-10 rounded-xl mx-auto mb-2',
                  'bg-white/[0.05]',
                )}>
                  {ROLE_ICON[role]}
                </div>
                <p className="text-2xl font-bold text-txt-primary">{count}</p>
                <p className="text-xs text-txt-muted mt-0.5">{label}</p>
              </button>
            </motion.div>
          )
        })}
      </motion.div>

      {/* Staff grid */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users size={32} />}
          title="Нет сотрудников"
          description={canManage ? 'Добавьте первого сотрудника' : 'Нет данных'}
          action={
            canManage ? (
              <Button className="min-h-11" icon={<Link2 size={16} />} onClick={openInvite}>
                Пригласить
              </Button>
            ) : undefined
          }
        />
      ) : (
        <motion.div
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
          variants={stagger}
          initial="hidden"
          animate="show"
        >
          {filtered.map(member => {
            const isCurrentUser = member.id === user?.id
            return (
              <motion.div key={member.id} variants={fadeUp}>
                <Card padding="none" className="overflow-hidden group">
                  <div className="p-4">
                    {/* Top row */}
                    <div className="flex items-start justify-between mb-3">
                      <button
                        type="button"
                        onClick={() => setProfileModal(member)}
                        aria-label={`Открыть профиль сотрудника: ${member.name}`}
                        className="flex min-w-0 items-start gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50"
                      >
                        <Avatar
                          name={member.name}
                          src={member.photoUrl}
                          size="lg"
                          status="online"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-bold text-txt-primary transition-colors hover:text-dv-gold">
                            {member.name}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5">
                            <Badge variant={ROLE_BADGE[member.role] as any || 'default'} size="sm">
                              {ROLE_LABELS[member.role] || member.role}
                            </Badge>
                            {member.visibility === 'private' && (
                              <Badge variant="warning" size="sm">
                                <Lock size={10} /> Приватный
                              </Badge>
                            )}
                          </span>
                        </span>
                      </button>
                      {isCurrentUser && (
                        <Badge variant="gold" size="xs">Вы</Badge>
                      )}
                    </div>

                    {/* Details */}
                    <div className="space-y-1.5 text-xs text-txt-secondary">
                      {member.spec && (
                        <div className="flex items-center gap-2">
                          <Stethoscope size={12} className="text-txt-muted shrink-0" />
                          <span>{member.spec}</span>
                        </div>
                      )}
                      {member.email && (
                        <div className="flex items-center gap-2">
                          <Mail size={12} className="text-txt-muted shrink-0" />
                          <span className="truncate">{member.email}</span>
                        </div>
                      )}
                      {member.experienceYears! > 0 && (
                        <div className="flex items-center gap-2">
                          <Award size={12} className="text-txt-muted shrink-0" />
                          <span>Стаж: {member.experienceYears} {member.experienceYears === 1 ? 'год' : member.experienceYears! < 5 ? 'года' : 'лет'}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <Lock size={12} className="text-txt-muted shrink-0" />
                        <span className="font-mono text-txt-secondary">{member.login}</span>
                      </div>
                      {member.phone && (
                        <div className="flex items-center gap-2">
                          <Phone size={12} className="text-txt-muted shrink-0" />
                          <span>{member.phone}</span>
                        </div>
                      )}
                    </div>

                    {/* Bio preview */}
                    {(member as any).bio && (
                      <div className="mt-3 p-2.5 text-xs text-txt-secondary leading-relaxed rounded-lg bg-white/[0.02] border border-bdr-subtle line-clamp-2">
                        {(member as any).bio.length > 120 ? (member as any).bio.slice(0, 120) + '...' : (member as any).bio}
                      </div>
                    )}

                    {/* Access summary */}
                    <div className="mt-3 p-2.5 rounded-lg bg-white/[0.02] border border-bdr-subtle">
                      <p className="text-2xs font-bold text-txt-muted uppercase tracking-wider mb-2">Доступ</p>
                      <div className="flex gap-1 flex-wrap">
                        {(ORG_ROLES[member.role]?.pages || []).slice(0, 8).map(p => (
                          <Badge key={p} variant="default" size="xs">{PAGE_ICONS[p] || p}</Badge>
                        ))}
                        {(ORG_ROLES[member.role]?.pages || []).length > 8 && (
                          <Badge variant="default" size="xs">+{ORG_ROLES[member.role]!.pages.length - 8}</Badge>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    {canManageMember(member) && (
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                        {!isCurrentUser && !isOwnerStaff(member.role) && (
                          <Button
                            variant="secondary"
                            size="sm"
                            className="w-full sm:flex-1 sm:min-w-[5.75rem] min-h-11"
                            icon={<ShieldCheck size={14} />}
                            onClick={(e) => { e.stopPropagation(); setAccessTarget(member) }}
                          >
                            Права
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="w-full sm:flex-1 sm:min-w-[9.5rem] min-h-11"
                          icon={<Edit size={14} />}
                          onClick={(e) => { e.stopPropagation(); openEditStaff(member) }}
                        >
                          Редактировать
                        </Button>
                        {!isCurrentUser && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="w-full sm:flex-1 sm:min-w-[6.5rem] text-error hover:text-error min-h-11"
                            icon={<Trash2 size={14} />}
                            loading={deletingId === member.id}
                            onClick={(e) => { e.stopPropagation(); confirmDeleteStaff(member) }}
                            title="Удалить из клиники"
                          >
                            Удалить
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </Card>
              </motion.div>
            )
          })}
        </motion.div>
      )}

      {inviteModal}
      {staffFormModal}
      {profileDetailModal}
      <MemberAccessDialog
        open={Boolean(accessTarget)}
        onClose={() => setAccessTarget(null)}
        userId={accessTarget?.id || null}
        memberName={accessTarget?.name || accessTarget?.email || 'Сотрудник'}
      />

      <ConfirmModal
        open={!!deleteStaffTarget}
        onClose={() => setDeleteStaffTarget(null)}
        onConfirm={() => { if (deleteStaffTarget) void handleDeleteStaff(deleteStaffTarget) }}
        title="Удалить сотрудника?"
        message={`Удалить ${deleteStaffTarget?.name || deleteStaffTarget?.email || 'сотрудника'} из клиники? Доступ к этой клинике будет отозван. Аккаунт пользователя сохранится.`}
        confirmLabel="Удалить"
      />
    </div>
  )
}
