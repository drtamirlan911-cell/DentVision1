import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link2, ShieldCheck } from 'lucide-react';

import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { useToast } from '@/components/ui/ds/Toast';
import * as api from '@/utils/api';
import { TabLoader, TabError } from './shared';

function ClaimPatientCard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [iin, setIin] = useState('');
  const [error, setError] = useState('');
  const digits = iin.replace(/\\D/g, '');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (digits.length !== 12) {
      setError(t('patientPortal.claim.invalidIin'));
      return;
    }
    setError('');
    try {
      await api.apiRequest('/api/patient-portal/claim', {
        method: 'POST',
        body: JSON.stringify({ iin: digits }),
      });
      setIin('');
      toast.success(t('patientPortal.claim.success'));
      await queryClient.invalidateQueries({ queryKey: ['pp-me'] });
    } catch (claimError: any) {
      setError(claimError?.message || t('patientPortal.claim.error'));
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
              <span className="text-sm font-medium text-txt-primary">{t('patientPortal.claim.iin')}</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={12}
                value={iin}
                onChange={(event) => { setIin(event.target.value.replace(/\\D/g, '').slice(0, 12)); setError(''); }}
                placeholder="000000000000"
                className="min-h-12 w-full rounded-xl border border-bdr-subtle bg-surface-0 px-4 text-base tracking-[0.15em] text-txt-primary outline-none transition focus:border-dv-gold focus:ring-2 focus:ring-dv-gold/20"
                aria-describedby="patient-card-claim-hint"
              />
            </label>
            <p id="patient-card-claim-hint" className="text-xs leading-relaxed text-txt-muted">{t('patientPortal.claim.hint')}</p>
            {error && <p role="alert" className="text-sm text-error">{error}</p>}
            <Button type="submit" block className="min-h-11 w-full" disabled={digits.length !== 12}>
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

export function PatientRecordGate({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['pp-me'],
    queryFn: () => api.apiRequest('/api/patient-portal/me'),
    retry: false,
  });

  if (isLoading) return <div className="mx-auto max-w-5xl p-4 sm:p-6"><TabLoader /></div>;
  if (isError) return <div className="mx-auto max-w-5xl p-4 sm:p-6"><TabError onRetry={refetch} /></div>;
  if (data?.data?.noPatientRecord) return <ClaimPatientCard />;

  return <>{children}</>;
}

export default PatientRecordGate;
