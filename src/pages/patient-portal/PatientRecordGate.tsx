import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Link2, ShieldCheck } from 'lucide-react';

import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { useToast } from '@/components/ui/ds/Toast';
import * as api from '@/utils/api';
import { TabLoader, TabError } from './shared';

function tokenFromInput(value: string): string {
  const text = value.trim();
  try {
    const parsed = new URL(text);
    return parsed.searchParams.get('invite') || text;
  } catch {
    return text;
  }
}

function ClaimPatientCard({ initialToken, onClaimed }: { initialToken: string; onClaimed: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [token, setToken] = useState(initialToken);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const invitationToken = tokenFromInput(token);
    if (invitationToken.length < 40) {
      setError(t('patientPortal.claim.invalidToken'));
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await api.apiRequest('/api/patient-portal/claim', {
        method: 'POST',
        body: JSON.stringify({ token: invitationToken }),
      });
      toast.success(t('patientPortal.claim.success'));
      onClaimed();
      await queryClient.invalidateQueries({ queryKey: ['pp-me'] });
    } catch (claimError: any) {
      setError(claimError?.message || t('patientPortal.claim.error'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-8rem)] w-full max-w-xl items-center justify-center p-4 sm:p-6">
      <Card padding="lg" className="w-full shadow-elev-2">
        <div className="space-y-5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-dv-gold/10 text-dv-gold">
            <Link2 size={22} />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-txt-primary">{t('patientPortal.claim.title')}</h2>
            <p className="mt-2 text-sm leading-relaxed text-txt-muted">{t('patientPortal.claim.description')}</p>
          </div>
          <form onSubmit={submit} className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-txt-primary">{t('patientPortal.claim.inviteLink')}</span>
              <input
                type="text"
                autoComplete="off"
                value={token}
                onChange={(event) => { setToken(event.target.value); setError(''); }}
                placeholder={t('patientPortal.claim.placeholder')}
                className="min-h-12 w-full rounded-xl border border-bdr-subtle bg-surface-0 px-4 text-sm text-txt-primary outline-none transition focus:border-dv-gold focus:ring-2 focus:ring-dv-gold/20"
                aria-describedby="patient-card-claim-hint"
              />
            </label>
            <p id="patient-card-claim-hint" className="text-xs leading-relaxed text-txt-muted">{t('patientPortal.claim.hint')}</p>
            {error && <p role="alert" className="text-sm text-error">{error}</p>}
            <Button type="submit" className="min-h-11 w-full" disabled={tokenFromInput(token).length < 40 || submitting} loading={submitting}>
              {t('patientPortal.claim.submit')}
            </Button>
          </form>
          <div className="flex items-start gap-2 border-t border-bdr-subtle pt-4 text-xs leading-relaxed text-txt-muted">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-success" />
            <span>{t('patientPortal.claim.privacy')}</span>
          </div>
        </div>
      </Card>
    </div>
  );
}

export function PatientRecordGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['pp-me'],
    queryFn: () => api.apiRequest('/api/patient-portal/me'),
    retry: false,
  });

  if (isLoading) return <div className="mx-auto max-w-5xl p-4 sm:p-6"><TabLoader /></div>;
  if (isError) {
    // The server returns this before selecting any clinical fields when a
    // patient card is linked but mandatory consent is still missing.
    // Render the consent UI instead of treating the expected gate as an outage.
    if ((error as any)?.code === 'CONSENT_REQUIRED') return <>{children}</>;
    return <div className="mx-auto max-w-5xl p-4 sm:p-6"><TabError onRetry={refetch} /></div>;
  }
  if (data?.noPatientRecord === true) {
    return (
      <ClaimPatientCard
        initialToken={searchParams.get('invite') || ''}
        onClaimed={() => {
          const next = new URLSearchParams(searchParams);
          next.delete('invite');
          setSearchParams(next, { replace: true });
          void queryClient.invalidateQueries({ queryKey: ['pp-me'] });
        }}
      />
    );
  }

  return <>{children}</>;
}

export default PatientRecordGate;
