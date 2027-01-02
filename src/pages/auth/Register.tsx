import React, { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { apiRequest, getPublishedLegalConsentDocument, getRequiredConsents, setTokens, updateConsent } from '@/utils/api';
import { getRegistrationOrganizationHome, resolveRegistrationOrganizationType } from '@/lib/registrationIntent';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { Loader2, UserPlus, AlertTriangle } from 'lucide-react';

interface RegisterProps { onBack: () => void; }
interface RegisterForm { name: string; firstName: string; lastName: string; email: string; phone: string; spec: string; city: string; clinicName: string; password: string; confirmPassword: string; }

const ROLE_COPY: Record<string, { title: string; subtitle: string; organization?: string }> = {
  doctor: { title: 'Создать аккаунт врача', subtitle: 'AI Workspace, клинический контекст и инструменты DentVision.' },
  patient: { title: 'Создать аккаунт пациента', subtitle: 'Врачи, клиники, диагностика, покупки и личный кабинет.' },
  owner: { title: 'Создать аккаунт владельца', subtitle: 'Создайте аккаунт и рабочую организацию сразу.', organization: 'Название клиники' },
  lab: { title: 'Создать аккаунт зуботехнической лаборатории', subtitle: 'Заказы клиник, производство, сроки и контроль готовности.', organization: 'Название зуботехнической лаборатории' },
  dental_lab: { title: 'Создать аккаунт зуботехнической лаборатории', subtitle: 'Заказы клиник, производство, сроки и контроль готовности.', organization: 'Название зуботехнической лаборатории' },
  medical_lab: { title: 'Создать аккаунт медицинской лаборатории', subtitle: 'Исследования, результаты и взаимодействие с клиниками.', organization: 'Название медицинской лаборатории' },
  laboratory: { title: 'Создать аккаунт лаборатории', subtitle: 'Выберите профиль лаборатории и сразу получите рабочее пространство.', organization: 'Название лаборатории' },
  diagnostic_center: { title: 'Создать аккаунт диагностического центра', subtitle: 'Приём направлений, исследования, результаты и кабинет центра.', organization: 'Название диагностического центра' },
  supplier: { title: 'Создать аккаунт поставщика', subtitle: 'Товары, остатки, заказы и кабинет поставщика Marketplace.', organization: 'Название компании-поставщика' },
  academy: { title: 'Создать аккаунт академии', subtitle: 'Курсы, преподаватели, слушатели и Academy OS.', organization: 'Название академии' },
  employer: { title: 'Создать аккаунт работодателя', subtitle: 'Вакансии, кандидаты, собеседования и самостоятельный подбор.', organization: 'Название организации-работодателя' },
  lecturer: { title: 'Создать аккаунт лектора', subtitle: 'Профиль эксперта, курсы, вебинары и выплаты.' },
  student: { title: 'Создать аккаунт студента', subtitle: 'Академия, обучение и личный прогресс.' },
  admin: { title: 'Подключить администратора', subtitle: 'Администратор подключается к клинике по приглашению владельца или другого уполномоченного сотрудника.' },
};

export default function Register({ onBack }: RegisterProps) {
  const [params] = useSearchParams();
  const role = params.get('role') || (params.get('portal') === 'patient' ? 'patient' : '');
  const [laboratoryProfile, setLaboratoryProfile] = useState<'medical_lab' | 'dental_lab' | null>(null);
  const [accountCreated, setAccountCreated] = useState(false);
  const requestedReturnTo = params.get('returnUrl') || params.get('returnTo') || '';
  const safeReturnTo = requestedReturnTo.startsWith('/')
    && !requestedReturnTo.startsWith('//')
    && !requestedReturnTo.includes('\\')
    && !requestedReturnTo.startsWith('/login')
    ? requestedReturnTo
    : role === 'patient' ? '/patient-portal?portal=patient' : '/ai';
  const copy = ROLE_COPY[role] || { title: 'Создать аккаунт DentVision', subtitle: 'Один аккаунт для экосистемы DentVision.' };
  const organizationType = resolveRegistrationOrganizationType(role) || (role === 'laboratory' ? laboratoryProfile : null);
  const [form, setForm] = useState<RegisterForm>({ name: '', firstName: '', lastName: '', email: '', phone: '', spec: '', city: '', clinicName: '', password: '', confirmPassword: '' });
  const [localError, setLocalError] = useState('');
  const [loading, setLoading] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [signupLegalDocs, setSignupLegalDocs] = useState<Partial<Record<'terms_of_service' | 'privacy_policy', { version: string }>>>({});
  const [signupLegalDocsLoaded, setSignupLegalDocsLoaded] = useState(false);
  const set = (k: keyof RegisterForm, v: string) => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => {
    let active = true;
    Promise.all([
      getPublishedLegalConsentDocument('terms_of_service').catch(() => null),
      getPublishedLegalConsentDocument('privacy_policy').catch(() => null),
    ]).then(([terms, privacy]) => {
      if (!active) return;
      setSignupLegalDocs({
        ...(terms?.version ? { terms_of_service: { version: terms.version } } : {}),
        ...(privacy?.version ? { privacy_policy: { version: privacy.version } } : {}),
      });
      setSignupLegalDocsLoaded(true);
    }).catch(() => {
      if (!active) return;
      setSignupLegalDocs({});
      setSignupLegalDocsLoaded(true);
    });
    return () => { active = false; };
  }, []);

  if (role === 'admin') return <Navigate to="/onboarding?mode=join" replace />;

  const validateOrganization = () => {
    if (role === 'laboratory' && !laboratoryProfile) { setLocalError('Выберите профиль: медицинская или зуботехническая лаборатория'); return false; }
    if (!organizationType) return true;
    if (!form.clinicName.trim()) { setLocalError(`Введите ${copy.organization?.toLowerCase() || 'название организации'}`); return false; }
    return true;
  };

  const createOrganizationAndOpen = async (email: string) => {
    if (!organizationType) return false;
    const organization = await apiRequest('/api/organizations/self-service', { method: 'POST', body: JSON.stringify({ type: organizationType, name: form.clinicName.trim(), city: form.city.trim() || undefined, phone: form.phone.trim() || undefined, email: email.trim().toLowerCase() || undefined }) });
    if (!organization?.accessToken) throw new Error('Сервер не подтвердил создание рабочего контекста. Повторите действие.');
    setTokens(organization.accessToken, organization.refreshToken || null);
    const destination = typeof organization.nextPath === 'string' && organization.nextPath.startsWith('/')
      ? organization.nextPath
      : getRegistrationOrganizationHome(organizationType);
    window.location.assign(destination);
    return true;
  };

  const assertSignupLegalDocsAvailable = async () => {
    if (!signupLegalDocsLoaded) {
      throw new Error('Проверяем актуальные юридические документы. Повторите регистрацию через несколько секунд.');
    }
    const [terms, privacy] = await Promise.all([
      getPublishedLegalConsentDocument('terms_of_service').catch(() => null),
      getPublishedLegalConsentDocument('privacy_policy').catch(() => null),
    ]);
    if (!terms?.version || !privacy?.version) {
      throw new Error('Регистрация временно недоступна: опубликованные пользовательское соглашение и политика конфиденциальности не загружены. Повторите попытку позже.');
    }
    if (
      terms.version !== signupLegalDocs.terms_of_service?.version
      || privacy.version !== signupLegalDocs.privacy_policy?.version
    ) {
      setSignupLegalDocs({
        terms_of_service: { version: terms.version },
        privacy_policy: { version: privacy.version },
      });
      setAgreed(false);
      throw new Error('Юридические документы обновились. Откройте новые редакции и подтвердите согласие повторно.');
    }
  };

  const recordMandatoryConsents = async () => {
    // Never turn a checkbox into acceptance of a draft or hash-unverified document.
    // The post-login legal gate will keep protected workspaces closed until the
    // approved version is published and the user explicitly accepts it.
    const status = await getRequiredConsents();
    for (const type of ['terms_of_service', 'privacy_policy'] as const) {
      const openedDocument = signupLegalDocs[type];
      const required = status.items.find((item) => item.type === type);
      if (required?.status === 'accepted' && required.requiredVersion === openedDocument?.version) continue;
      if (
        !openedDocument
        || !required
        || required.status === 'unpublished'
        || required.documentStatus !== 'PUBLISHED'
        || required.requiredVersion !== openedDocument.version
      ) {
        throw new Error('Опубликованная редакция юридического документа изменилась или временно недоступна. Обновите документы и подтвердите согласие повторно.');
      }
      await updateConsent(type, true, openedDocument.version);
    }
  };

  const finishGoogleSignup = async (idToken: string) => {
    setLocalError('');
    if (role === 'admin') { setLocalError('Администратор подключается к существующей клинике по приглашению владельца.'); return; }
    if (!agreed) { setLocalError('Перед регистрацией подтвердите ознакомление с пользовательским соглашением и политикой конфиденциальности.'); return; }
    if (!validateOrganization()) return;
    setLoading(true);
    try {
      await assertSignupLegalDocsAvailable();
      const result = await apiRequest('/api/auth/google', { method: 'POST', body: JSON.stringify({ idToken, role: role === 'patient' ? 'PATIENT' : undefined }) });
      if (!result?.accessToken) throw new Error('Сервер не вернул токен авторизации');
      setTokens(result.accessToken, result.refreshToken || null);
      setAccountCreated(true);
      const verifiedEmail = String(result?.user?.email || form.email).trim().toLowerCase();
      setForm(current => ({ ...current, email: verifiedEmail }));
      await recordMandatoryConsents();
      if (organizationType) { await createOrganizationAndOpen(verifiedEmail); return; }
      if (role === 'lecturer') await apiRequest('/api/lecturer/register', { method: 'POST', body: JSON.stringify({ bio: '', academyId: undefined }) });
      window.location.assign(safeReturnTo);
    } catch (err) { setLocalError((err as Error)?.message || 'Не удалось завершить регистрацию через Google'); }
    finally { setLoading(false); }
  };

  const handleSubmit = async () => {
    setLocalError('');
    if (role === 'admin') { setLocalError('Администратор подключается к существующей клинике по приглашению владельца.'); return; }
    if (!agreed) { setLocalError('Перед регистрацией подтвердите ознакомление с пользовательским соглашением и политикой конфиденциальности.'); return; }
    if (!accountCreated) {
      if (!form.name.trim()) { setLocalError('Введите имя'); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setLocalError('Введите корректный email'); return; }
      if (!validateOrganization()) return;
      if (form.password.length < 8) { setLocalError('Пароль должен быть не менее 8 символов'); return; }
      if (!/[A-Za-zА-Яа-я]/.test(form.password) || !/\d/.test(form.password)) { setLocalError('Пароль должен содержать буквы и цифры'); return; }
      if (form.password !== form.confirmPassword) { setLocalError('Пароли не совпадают'); return; }
    }
    setLoading(true);
    try {
      await assertSignupLegalDocsAvailable();
      if (!accountCreated) {
        const parts = form.name.trim().split(/\s+/).filter(Boolean);
        const result = await apiRequest('/api/auth/register', { method: 'POST', body: JSON.stringify({ email: form.email.trim().toLowerCase(), password: form.password, firstName: form.firstName.trim() || parts[0] || 'Пользователь', lastName: form.lastName.trim() || parts.slice(1).join(' '), phone: form.phone.trim() || undefined, role: role === 'patient' ? 'PATIENT' : undefined }) });
        if (!result?.accessToken) throw new Error('Сервер не вернул токен авторизации');
        setTokens(result.accessToken, result.refreshToken || null);
        setAccountCreated(true);
      }
      // Retry this idempotent ledger write if account creation succeeded but consent persistence failed.
      await recordMandatoryConsents();
      if (organizationType) { await createOrganizationAndOpen(form.email); return; }
      if (role === 'lecturer') await apiRequest('/api/lecturer/register', { method: 'POST', body: JSON.stringify({ bio: '', academyId: undefined }) });
      window.location.assign(safeReturnTo);
    } catch (err) { setLocalError((err as Error)?.message || 'Не удалось завершить регистрацию'); }
    finally { setLoading(false); }
  };

  return (
    <main className="min-h-screen min-h-[100dvh] bg-surface-0 text-txt-primary flex items-center justify-center p-4 overflow-y-auto">
      <section className="w-full max-w-xl rounded-3xl border border-dv-gold/20 bg-surface-1 p-6 sm:p-8 shadow-[0_40px_100px_rgba(0,0,0,.45)]">
        <button type="button" onClick={onBack} className="text-xs text-txt-muted hover:text-txt-primary">← Вернуться</button>
        <div className="mt-5 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-dv-gold/25 bg-dv-gold/10 text-dv-gold"><UserPlus size={22} /></div><h1 className="mt-4 text-2xl font-semibold tracking-tight">{copy.title}</h1><p className="mt-2 text-xs leading-5 text-txt-muted">{copy.subtitle}</p></div>
        {localError && <div className="mt-5 flex gap-2 rounded-xl border border-error/25 bg-error/10 px-3 py-2.5 text-xs text-error"><AlertTriangle size={15} />{localError}</div>}
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="text-xs"><span className="mb-1.5 block text-txt-secondary">Имя и фамилия</span><input value={form.name} disabled={accountCreated} onChange={e => set('name', e.target.value)} autoComplete="name" className="w-full rounded-xl border border-bdr-subtle bg-surface-0 px-3 py-3 outline-none focus:border-dv-gold/50 disabled:opacity-60" /></label>

          {role === 'laboratory' && (
            <fieldset className="rounded-xl border border-bdr-subtle bg-surface-0 p-3 sm:col-span-2" disabled={accountCreated}>
              <legend className="px-1 text-xs font-medium text-txt-secondary">Профиль лаборатории</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex min-h-11 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-xs"><input type="radio" name="laboratoryProfile" checked={laboratoryProfile === 'medical_lab'} onChange={() => setLaboratoryProfile('medical_lab')} />Медицинская лаборатория</label>
                <label className="flex min-h-11 items-center gap-2 rounded-lg border border-bdr-subtle px-3 text-xs"><input type="radio" name="laboratoryProfile" checked={laboratoryProfile === 'dental_lab'} onChange={() => setLaboratoryProfile('dental_lab')} />Зуботехническая лаборатория</label>
              </div>
            </fieldset>
          )}
          {role === 'patient' && (
            <div className="rounded-xl border border-dv-gold/20 bg-dv-gold/5 px-3 py-3 text-xs leading-relaxed text-txt-secondary sm:col-span-2">
              После регистрации откроется личный кабинет. Для безопасной привязки медицинской карты вставьте одноразовую ссылку, которую выдаст ваша клиника. ИИН для регистрации не требуется.
            </div>
          )}
          <label className="text-xs"><span className="mb-1.5 block text-txt-secondary">Email для входа</span><input type="email" value={form.email} disabled={accountCreated} onChange={e => set('email', e.target.value)} autoComplete="email" className="w-full rounded-xl border border-bdr-subtle bg-surface-0 px-3 py-3 outline-none focus:border-dv-gold/50 disabled:opacity-60" /></label>
          <label className="text-xs"><span className="mb-1.5 block text-txt-secondary">Телефон</span><input value={form.phone} disabled={accountCreated} onChange={e => set('phone', e.target.value)} autoComplete="tel" className="w-full rounded-xl border border-bdr-subtle bg-surface-0 px-3 py-3 outline-none focus:border-dv-gold/50 disabled:opacity-60" /></label>
          {organizationType && <label className="text-xs sm:col-span-2"><span className="mb-1.5 block text-txt-secondary">{copy.organization}</span><input value={form.clinicName} onChange={e => set('clinicName', e.target.value)} placeholder={copy.organization} className="w-full rounded-xl border border-bdr-subtle bg-surface-0 px-3 py-3 outline-none focus:border-dv-gold/50" /></label>}
          {organizationType && <label className="text-xs"><span className="mb-1.5 block text-txt-secondary">Город</span><input value={form.city} onChange={e => set('city', e.target.value)} placeholder="Астана" className="w-full rounded-xl border border-bdr-subtle bg-surface-0 px-3 py-3 outline-none focus:border-dv-gold/50" /></label>}
          <label className="text-xs"><span className="mb-1.5 block text-txt-secondary">Пароль</span><input type="password" value={form.password} onChange={e => set('password', e.target.value)} className="w-full rounded-xl border border-bdr-subtle bg-surface-0 px-3 py-3 outline-none focus:border-dv-gold/50" /></label>
          <label className="text-xs"><span className="mb-1.5 block text-txt-secondary">Повторите пароль</span><input type="password" value={form.confirmPassword} onChange={e => set('confirmPassword', e.target.value)} className="w-full rounded-xl border border-bdr-subtle bg-surface-0 px-3 py-3 outline-none focus:border-dv-gold/50" /></label>
        </div>
        {signupLegalDocsLoaded && (!signupLegalDocs.terms_of_service || !signupLegalDocs.privacy_policy) && (
          <div role="alert" className="mt-4 rounded-xl border border-error/25 bg-error/5 px-3 py-2.5 text-xs leading-5 text-txt-secondary">
            Регистрация временно недоступна: утверждённые редакции юридических документов не загружены. Рабочий аккаунт не будет создан без возможности зафиксировать согласия.
          </div>
        )}
        {!signupLegalDocsLoaded && (
          <p role="status" className="mt-4 text-xs text-txt-muted">Проверяем актуальные редакции соглашения и политики конфиденциальности…</p>
        )}
        <label className="mt-5 flex items-start gap-3 text-xs text-txt-secondary">
          <input type="checkbox" checked={agreed} disabled={!signupLegalDocsLoaded || !signupLegalDocs.terms_of_service || !signupLegalDocs.privacy_policy} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 disabled:cursor-not-allowed disabled:opacity-40" />
          <span>Я ознакомился с <a href={signupLegalDocs.terms_of_service ? `/terms?version=${encodeURIComponent(signupLegalDocs.terms_of_service.version)}` : '/terms'} target="_blank" rel="noreferrer" className="font-medium text-dv-gold underline underline-offset-2">пользовательским соглашением</a>{signupLegalDocs.terms_of_service && <span className="text-txt-muted"> (редакция {signupLegalDocs.terms_of_service.version})</span>} и <a href={signupLegalDocs.privacy_policy ? `/privacy?version=${encodeURIComponent(signupLegalDocs.privacy_policy.version)}` : '/privacy'} target="_blank" rel="noreferrer" className="font-medium text-dv-gold underline underline-offset-2">политикой конфиденциальности</a>{signupLegalDocs.privacy_policy && <span className="text-txt-muted"> (редакция {signupLegalDocs.privacy_policy.version})</span>} и принимаю только утверждённые и опубликованные редакции. Предварительные версии не считаются принятым юридическим документом.</span>
        </label>
        <button type="button" onClick={() => void handleSubmit()} disabled={loading || !signupLegalDocsLoaded || !signupLegalDocs.terms_of_service || !signupLegalDocs.privacy_policy} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-dv-gold px-4 text-sm font-semibold text-surface-0 disabled:opacity-60">{loading && <Loader2 size={16} className="animate-spin" />} {accountCreated ? 'Продолжить' : organizationType ? 'Создать аккаунт и рабочее пространство' : role === 'lecturer' ? 'Создать профиль лектора' : 'Создать аккаунт'}</button>
        {!accountCreated && signupLegalDocsLoaded && signupLegalDocs.terms_of_service && signupLegalDocs.privacy_policy && <div className="mt-4"><GoogleSignInButton text="signup_with" onCredential={(idToken) => void finishGoogleSignup(idToken)} /></div>}
      </section>
    </main>
  );
}
