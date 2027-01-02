import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Navigate, useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  Calendar, FileText, Receipt, Activity, LogIn, UserPlus,
  ClipboardList, FileImage, User, CheckCircle2, Sparkles, HeartPulse, UserRound, Smile,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tabs } from '@/components/ui/ds/Misc';
import { ConsentGate } from './ConsentGate';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { Card } from '@/components/ui/ds/Card';
import { Button } from '@/components/ui/ds/Button';
import { PageHeader } from '@/components/ui/ds/StatCard';
import { useAuth } from '@/store/auth.store';
import type { PortalTab } from './shared';
import { AppointmentsTab } from './tabs/AppointmentsTab';
import { TreatmentsTab } from './tabs/TreatmentsTab';
import { VisitsTab } from './tabs/VisitsTab';
import { MedicalHistoryTab } from './tabs/MedicalHistoryTab';
import { DentitionTab } from './tabs/DentitionTab';
import { ProfileTab } from './tabs/ProfileTab';
import { PatientRecordGate } from './PatientRecordGate';
import { PaymentsTab } from './tabs/PaymentsTab';
import { DocumentsTab } from './tabs/DocumentsTab';
import { DiagnosticsTab } from './tabs/DiagnosticsTab';
import { AccessTab } from './tabs/AccessTab';
import { Assistant } from './Assistant';

export default function PatientPortal() {
  const { t } = useTranslation();
  const { user, isAuthenticated, loginWithGoogle, activeWorkspace, effectiveRole } = useAuth();
  const activeScopeType = String(activeWorkspace?.scopeType || '').toUpperCase();
  const activePersonType = String(activeWorkspace?.personType || '').toUpperCase();
  const activeRole = String(activeWorkspace?.roleKey || effectiveRole || user?.role || '').toUpperCase();
  // A patient identity in another active workspace is not sufficient. Require
  // explicit patient scope or an unscoped PATIENT role for legacy accounts.
  const isPatientContext = activeScopeType === 'PATIENT'
    || (activeScopeType === 'PERSON' && activePersonType === 'PATIENT')
    || (!activeScopeType && activeRole === 'PATIENT');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<PortalTab>('assistant');

  // A clinic identifier is used only to route the booking CTA. Patient identity
  // is established exclusively by a single-use invitation issued from the clinic.
  const linkClinicId = searchParams.get('clinic');
  const bookingClinicId = user?.clinicId || linkClinicId || null;
  const hasPatientInvitation = searchParams.get('portal') === 'patient' || searchParams.has('invite');
  const isConsumerAccount = ['USER', 'STUDENT', 'PATIENT'].includes(activeRole) || activePersonType === 'PATIENT';
  const patientPortalRequested = hasPatientInvitation && isConsumerAccount && (!activeScopeType || activeScopeType === 'PATIENT' || activeScopeType === 'PERSON');

  const tabs = useMemo(() => [
    { id: 'assistant' as PortalTab, label: t('patientPortal.tabs.assistant'), icon: <Sparkles size={14} /> },
    { id: 'profile' as PortalTab, label: t('patientPortal.tabs.profile'), icon: <UserRound size={14} /> },
    { id: 'appointments' as PortalTab, label: t('patientPortal.tabs.appointments'), icon: <Calendar size={14} /> },
    { id: 'treatments' as PortalTab, label: t('patientPortal.tabs.treatments'), icon: <Activity size={14} /> },
    { id: 'visits' as PortalTab, label: t('patientPortal.tabs.visits'), icon: <ClipboardList size={14} /> },
    { id: 'medicalHistory' as PortalTab, label: t('patientPortal.tabs.medicalHistory'), icon: <HeartPulse size={14} /> },
    { id: 'dentition' as PortalTab, label: t('patientPortal.tabs.dentition'), icon: <Smile size={14} /> },
    { id: 'payments' as PortalTab, label: t('patientPortal.tabs.payments'), icon: <Receipt size={14} /> },
    { id: 'documents' as PortalTab, label: t('patientPortal.tabs.documents'), icon: <FileImage size={14} /> },
    { id: 'diagnostics' as PortalTab, label: t('patientPortal.tabs.diagnostics'), icon: <FileText size={14} /> },
    { id: 'access' as PortalTab, label: t('patientPortal.tabs.access'), icon: <CheckCircle2 size={14} /> },
  ], [t]);

  const returnParams = new URLSearchParams();
  if (linkClinicId) returnParams.set('clinic', linkClinicId);
  if (patientPortalRequested) returnParams.set('portal', 'patient');
  const inviteToken = searchParams.get('invite');
  if (inviteToken) returnParams.set('invite', inviteToken);
  const portalReturnUrl = `/patient-portal${returnParams.toString() ? `?${returnParams.toString()}` : ''}`;

  // Do not expose the patient-facing surface in clinic/partner/platform contexts.
  if (isAuthenticated && user && !isPatientContext && !patientPortalRequested) {
    return <Navigate to="/ai" replace />;
  }
  if (!isAuthenticated || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-0 p-6">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm text-center">
          <Card padding="lg">
            <h1 className="text-2xl font-bold text-txt-primary mb-2">{t('patientPortal.title')}</h1>
            <p className="text-sm text-txt-muted mb-6">{t('patientPortal.subtitle')}</p>
            <div className="space-y-3">
              {/* Carry the clinic and phone through the login round-trip, so a
                  patient who arrives from a booking is still linked afterwards. */}
              <Button variant="primary" className="w-full" onClick={() => navigate(`/login?portal=patient&returnUrl=${encodeURIComponent(portalReturnUrl)}`)} icon={<LogIn size={16} />}>{t('patientPortal.login')}</Button>
              <Button variant="outline" className="w-full" onClick={() => navigate(`/login?portal=patient&register=1&returnUrl=${encodeURIComponent(portalReturnUrl)}`)} icon={<UserPlus size={16} />}>{t('patientPortal.register')}</Button>

              {/* The shortest path for a patient arriving from a booking: one
                  click instead of inventing a password for one more service. */}
              <GoogleSignInButton onCredential={(idToken) => void loginWithGoogle(idToken)} />

              <p className="text-xs text-txt-ghost pt-2">{t('patientPortal.link_hint')}</p>
            </div>
          </Card>
        </motion.div>
      </div>
    );
  }

  return (
    // Card linking and consent-status endpoints are deliberately available before
    // consent and return no clinical data. The clinical routes remain gated.
    <PatientRecordGate>
    <ConsentGate>
    <main data-onboarding="workspace-main" className="min-h-screen bg-surface-0">
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex"><span title="Пациент" aria-label="Текущая роль: Пациент" className="inline-flex items-center rounded-full border border-bdr-subtle bg-surface-1 px-3 py-1 text-xs font-medium text-txt-muted">Пациент</span></div>
      <div data-onboarding="patient-overview">
      <PageHeader
        title={t('patientPortal.title')}
        subtitle={t('patientPortal.welcome', { name: user.name || user.login })}
        icon={<User size={22} />}
        actions={
          <Button asChild variant="outline" size="sm" className="min-h-11" icon={<Calendar size={14} />} disabled={!bookingClinicId}>
            <Link to={bookingClinicId ? `/book/${bookingClinicId}` : '#'}>{t('patientPortal.book_online')}</Link>
          </Button>
        }
      />
      </div>

      <div data-onboarding="patient-navigation">
        <Tabs variant="underline" tabs={tabs} active={activeTab} onChange={(id) => setActiveTab(id as PortalTab)} />
      </div>

      <div data-onboarding="patient-content" className="min-h-[200px]">
        {activeTab === 'assistant' && <Assistant />}
        {activeTab === 'profile' && <ProfileTab />}
        {activeTab === 'appointments' && <AppointmentsTab />}
        {activeTab === 'treatments' && <TreatmentsTab />}
        {activeTab === 'visits' && <VisitsTab />}
        {activeTab === 'medicalHistory' && <MedicalHistoryTab />}
        {activeTab === 'dentition' && <DentitionTab />}
        {activeTab === 'payments' && <PaymentsTab />}
        {activeTab === 'documents' && <DocumentsTab />}
        {activeTab === 'diagnostics' && <DiagnosticsTab />}
        {activeTab === 'access' && <AccessTab />}
      </div>
    </motion.div>
    </main>
    </ConsentGate>
    </PatientRecordGate>
  );
}
