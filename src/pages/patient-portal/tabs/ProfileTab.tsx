import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { UserRound } from 'lucide-react';

import { Button } from '@/components/ui/ds/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/ds/Card';
import { Input } from '@/components/ui/ds/Input';
import { useToast } from '@/components/ui/ds/Toast';
import * as api from '@/utils/api';
import { useFormatters, TabLoader, TabError } from '../shared';

type ProfileForm = { phone: string; email: string; address: string };

export function ProfileTab() {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ProfileForm>({ phone: '', email: '', address: '' });

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['pp-me'],
    queryFn: () => api.apiRequest('/api/patient-portal/me'),
    retry: false,
  });
  const patient = data?.data;

  useEffect(() => {
    if (!patient || patient.noPatientRecord) return;
    setForm({
      phone: patient.phone || '',
      email: patient.email || '',
      address: patient.address || '',
    });
  }, [patient?.id, patient?.phone, patient?.email, patient?.address]);

  const save = useMutation({
    mutationFn: () => api.apiRequest('/api/patient-portal/me/profile', {
      method: 'PUT',
      body: JSON.stringify(form),
    }),
    onSuccess: async () => {
      toast.success(t('patientPortal.profile.saved'));
      await queryClient.invalidateQueries({ queryKey: ['pp-me'] });
    },
    onError: (error: any) => toast.error(error?.message || t('patientPortal.profile.saveError')),
  });

  if (isLoading) return <TabLoader />;
  if (isError || !patient || patient.noPatientRecord) return <TabError onRetry={refetch} />;

  const name = [patient.firstName, patient.lastName].filter(Boolean).join(' ').trim();

  return (
    <Card padding="md">
      <CardHeader>
        <CardTitle>{t('patientPortal.profile.title')}</CardTitle>
        <p className="text-xs text-txt-muted">{patient.clinic?.name || ''}</p>
      </CardHeader>
      <CardContent>
        <div className="mb-5 grid grid-cols-1 gap-3 rounded-xl bg-surface-1 p-3 sm:grid-cols-2">
          <div>
            <p className="text-xs text-txt-muted">{t('patientPortal.profile.fullName')}</p>
            <p className="mt-1 text-sm font-medium text-txt-primary">{name || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-txt-muted">{t('patientPortal.profile.birthDate')}</p>
            <p className="mt-1 text-sm font-medium text-txt-primary">{patient.birthDate ? fmt.dateShort(patient.birthDate) : '—'}</p>
          </div>
        </div>

        <form
          className="space-y-4"
          onSubmit={(event) => { event.preventDefault(); save.mutate(); }}
        >
          <Input
            label={t('patientPortal.profile.phone')}
            type="tel"
            autoComplete="tel"
            value={form.phone}
            onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
          />
          <Input
            label={t('patientPortal.profile.email')}
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
          />
          <Input
            label={t('patientPortal.profile.address')}
            autoComplete="street-address"
            value={form.address}
            onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))}
          />
          <p className="text-xs leading-relaxed text-txt-muted">{t('patientPortal.profile.clinicManaged')}</p>
          <div className="flex justify-end">
            <Button type="submit" className="min-h-11" loading={save.isPending}>
              {t('patientPortal.profile.save')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export default ProfileTab;
