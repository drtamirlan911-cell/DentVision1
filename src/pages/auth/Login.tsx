import React, { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { AlertTriangle, ArrowLeft, Eye, EyeOff, LogIn, UserPlus } from 'lucide-react'
import { useAuth } from '@/store/auth.store'
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton'
import { Button, Input } from '@/components/ui/ds'
import { Logo } from '@/components/brand'
import Register from './Register'

const CONTEXTS: Record<string, { title: string; description: string; register: string }> = {
  doctor: { title: 'Продолжить как врач', description: 'AI Workspace, пациенты, CRM и клинический рабочий процесс.', register: 'Создать аккаунт врача' },
  patient: { title: 'Продолжить как пациент / покупатель', description: 'Врачи, клиники, диагностика, покупки и личный кабинет.', register: 'Создать аккаунт пациента' },
  owner: { title: 'Войти в клинику как владелец', description: 'Команда, финансы, аналитика и управление клиникой.', register: 'Создать аккаунт владельца' },
  admin: { title: 'Продолжить как сотрудник клиники', description: 'Войдите в существующую клинику по приглашению владельца или уполномоченного администратора.', register: 'Присоединиться по приглашению' },
  lab: { title: 'Войти в зуботехническую лабораторию', description: 'Внешние заказы, производство, контроль качества и доставка.', register: 'Создать аккаунт лаборатории' },
  dental_lab: { title: 'Войти в зуботехническую лабораторию', description: 'Внешние заказы, производство, контроль качества и доставка.', register: 'Создать аккаунт лаборатории' },
  medical_lab: { title: 'Войти в медицинскую лабораторию', description: 'Самостоятельные обращения, анализы, образцы и результаты.', register: 'Создать аккаунт лаборатории' },
  diagnostic_center: { title: 'Войти в диагностический центр', description: 'Собственные записи, исследования, заключения и финансы.', register: 'Создать аккаунт диагностического центра' },
  laboratory: { title: 'Войти в лабораторию', description: 'Выберите медицинский или зуботехнический профиль после входа.', register: 'Создать аккаунт лаборатории' },
  supplier: { title: 'Войти в кабинет поставщика', description: 'Каталог, склад, продажи, заказы, доставка и выплаты.', register: 'Создать аккаунт поставщика' },
  academy: { title: 'Войти в академию', description: 'Курсы, слушатели, преподаватели и управление обучением.', register: 'Создать аккаунт академии' },
  employer: { title: 'Войти в кабинет работодателя', description: 'Вакансии, кандидаты, собеседования и найм.', register: 'Создать аккаунт работодателя' },
}

export default function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const { user, effectiveRole, login, loginWithGoogle, loading, error } = useAuth()
  const role = params.get('role') || ''
  const context = CONTEXTS[role] || { title: 'Добро пожаловать в DentVision', description: 'Войдите, чтобы продолжить в своей рабочей среде.', register: 'Создать аккаунт' }
  const [loginStr, setLoginStr] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showRegister, setShowRegister] = useState(params.get('register') === '1')
  const [localError, setLocalError] = useState('')

  const returnUrl = useMemo(() => params.get('returnUrl') || ((location.state as any)?.from?.pathname ? `${(location.state as any).from.pathname}${(location.state as any).from.search || ''}` : '/'), [params, location.state])

  useEffect(() => {
    if (params.get('guest')) navigate('/', { replace: true })
  }, [params, navigate])

  useEffect(() => {
    if (!user) return
    if (params.get('portal') === 'patient' || user.role === 'patient' || String(effectiveRole || '').toLowerCase() === 'patient') {
      const patientReturnUrl = returnUrl.startsWith('/patient-portal')
        && !returnUrl.startsWith('//')
        && !returnUrl.includes('\\')
        ? returnUrl
        : '/patient-portal';
      navigate(patientReturnUrl, { replace: true });
      return;
    }
    const partnerRole = String(effectiveRole || '').toLowerCase()
    const baseRole = String(user.role || '').toLowerCase()
    if (['student', 'regular', 'learner'].includes(partnerRole) || (!partnerRole && ['student', 'regular', 'learner'].includes(baseRole))) { navigate('/school', { replace: true }); return }
    if (partnerRole.startsWith('diagnostic_') || ['radiologist', 'radiology_technician'].includes(partnerRole)) { navigate('/diagnostics/center', { replace: true }); return }
    if (partnerRole.startsWith('medical_lab_')) { navigate('/diagnostics/lab?workspace=medical-lab', { replace: true }); return }
    if (partnerRole.startsWith('dental_lab_') || ['lab_coordinator', 'dental_technician', 'cad_designer', 'ceramist', 'orthodontic_technician', 'qc_specialist', 'lab_finance'].includes(partnerRole)) { navigate('/diagnostics/lab', { replace: true }); return }
    const platformRoles = [partnerRole, baseRole, String((user as any).platformRole || '').toLowerCase()]
    if (platformRoles.some(value => ['platform_owner', 'superadmin', 'developer'].includes(value))) { navigate('/admin', { replace: true }); return }
    if (platformRoles.some(value => value === 'support')) { navigate('/help', { replace: true }); return }
    const target = returnUrl && !returnUrl.includes('/login') && returnUrl !== '/' ? returnUrl : '/ai'
    navigate(target, { replace: true })
  }, [user, effectiveRole, navigate, params, returnUrl])

  if (showRegister) return <Register onBack={() => setShowRegister(false)} />

  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setLocalError('')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginStr.trim())) { setLocalError('Введите корректный email'); return }
    if (!password || password.length < 4) { setLocalError('Введите пароль (минимум 4 символа)'); return }
    await login(loginStr.trim().toLowerCase(), password)
  }
  const displayError = error || localError

  return (
    <main className="relative flex min-h-screen min-h-[100dvh] items-center justify-center overflow-hidden bg-surface-0 p-4 text-txt-primary">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-dv-gold/8 via-transparent to-transparent" />
      <motion.section initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} className="relative z-10 w-full max-w-md rounded-3xl border border-dv-gold/20 bg-surface-1/95 p-6 shadow-[0_40px_100px_rgba(0,0,0,.45)] sm:p-8">
        <button type="button" onClick={() => navigate('/')} className="mb-5 flex min-h-11 items-center gap-2 rounded-xl px-2 text-xs text-txt-muted hover:text-txt-primary"><ArrowLeft size={14} /> Вернуться в DentVision</button>
        <div className="text-center"><Logo variant="full" height={50} responsive={false} title="DentVision" /><div className="mt-4 inline-flex items-center gap-2 rounded-full border border-dv-gold/20 bg-dv-gold/5 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[.12em] text-dv-gold"><LogIn size={12} /> {role ? `Режим: ${role}` : 'Авторизация'}</div><h1 className="mt-4 text-2xl font-semibold tracking-tight">{context.title}</h1><p className="mt-2 text-xs leading-5 text-txt-muted">{context.description}</p></div>
        {displayError && <div className="mt-5 flex gap-2 rounded-xl border border-error/25 bg-error/10 px-3 py-2.5 text-xs text-error"><AlertTriangle size={15} className="mt-0.5 shrink-0" />{displayError}</div>}
        <form onSubmit={submit} className="mt-6 space-y-4"><Input label="Email" type="email" value={loginStr} onChange={e => setLoginStr(e.target.value)} placeholder="name@example.com" autoComplete="email" className="min-h-11" /><Input label="Пароль" type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="Введите пароль" autoComplete="current-password" suffix={<button type="button" className="flex min-h-11 min-w-11 items-center justify-center" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button>} /><Button type="submit" loading={loading} disabled={loading} variant="primary" size="lg" className="w-full min-h-11">{loading ? 'Входим…' : 'Войти в DentVision'}</Button></form>
        <div className="mt-4"><GoogleSignInButton text="signin_with" onCredential={idToken => void loginWithGoogle(idToken)} /></div><button type="button" onClick={() => navigate('/forgot-password')} className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl text-[11px] text-txt-muted hover:text-dv-gold">Забыли пароль?</button>
        <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl border border-bdr-subtle bg-surface-0 p-3"><div><div className="text-xs font-semibold">{role === 'admin' ? 'Уже есть приглашение?' : 'Новый пользователь?'}</div><div className="mt-0.5 text-[10px] text-txt-muted">{role === 'admin' ? 'Сотрудник подключается к существующей организации, а не создаёт новую.' : 'Регистрация откроет доступ к экосистеме.'}</div></div><button type="button" onClick={() => role === 'admin' ? navigate('/onboarding?mode=join') : setShowRegister(true)} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-dv-gold/30 px-3 text-[11px] font-semibold text-dv-gold hover:bg-dv-gold/10"><UserPlus size={14} /> {context.register}</button></div>
      </motion.section>
    </main>
  )
}