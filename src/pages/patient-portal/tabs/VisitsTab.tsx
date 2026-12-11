import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ClipboardList } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/ds/Card';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import * as api from '@/utils/api';
import { useFormatters, TabLoader, TabError } from '../shared';

function clinicalText(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    const parts = value.map(clinicalText).filter(Boolean);
    return parts.length ? parts.join('; ') : null;
  }
  if (typeof value !== 'object') return null;

  const record = value as Record<string, unknown>;
  const safeKeys = [
    'studyType', 'serviceName', 'name', 'title', 'description',
    'procedure', 'conclusion', 'recommendation', 'prescription',
  ];
  const parts = safeKeys
    .map((key) => clinicalText(record[key]))
    .filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export function VisitsTab() {
  const { t } = useTranslation();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['pp-visits'],
    queryFn: () => api.apiRequest('/api/patient-portal/visits'),
  });
  const fmt = useFormatters();
  const items = data?.data || [];
  if (isLoading) return <TabLoader />;
  if (isError) return <TabError onRetry={refetch} />;
  if (!items.length) {
    return (
      <EmptyState
        icon={<ClipboardList size={28} className="text-dv-gold" />}
        title={t('patientPortal.empty.visits')}
        description={t('patientPortal.empty.visits_desc')}
      />
    );
  }

  return (
    <div className="space-y-3">
      {items.map((visit: any) => {
        const treatment = clinicalText(visit.treatment);
        return (
          <Card key={visit.id} padding="md">
            <CardHeader>
              <CardTitle>{visit.diagnosis || t('patientPortal.visits.diagnosis')}</CardTitle>
              <p className="text-xs text-txt-muted">{fmt.dateShort(visit.date)}</p>
            </CardHeader>
            <CardContent className="space-y-3">
              {visit.complaints && (
                <section>
                  <p className="text-xs font-semibold text-txt-muted">{t('patientPortal.visits.complaints')}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-txt-secondary">{visit.complaints}</p>
                </section>
              )}
              {visit.anamnesis && (
                <section>
                  <p className="text-xs font-semibold text-txt-muted">{t('patientPortal.visits.anamnesis')}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-txt-secondary">{visit.anamnesis}</p>
                </section>
              )}
              {treatment && (
                <section>
                  <p className="text-xs font-semibold text-txt-muted">{t('patientPortal.visits.treatment')}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-txt-secondary">{treatment}</p>
                </section>
              )}
              <p className="border-t border-bdr-subtle pt-2 text-xs text-txt-ghost">
                {visit.doctor?.firstName} {visit.doctor?.lastName}
                {visit.clinic?.name ? ` — ${visit.clinic.name}` : ''}
              </p>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

export default VisitsTab;
