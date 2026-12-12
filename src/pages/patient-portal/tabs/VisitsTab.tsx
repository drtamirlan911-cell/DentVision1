import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ClipboardList } from 'lucide-react';
import { Button } from '@/components/ui/ds/Button';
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
  const query = useInfiniteQuery({
    queryKey: ['pp-visits'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.apiRequest(`/api/patient-portal/visits?limit=50&offset=${pageParam}`),
    getNextPageParam: (lastPage: any, pages) => {
      const count = Array.isArray(lastPage) ? lastPage.length : 0;
      return count === 50 ? pages.length * 50 : undefined;
    },
  });
  const fmt = useFormatters();
  const items = query.data?.pages.flatMap((page: any) => Array.isArray(page) ? page : []) || [];

  if (query.isLoading) return <TabLoader />;
  if (query.isError && !query.data) return <TabError onRetry={query.refetch} />;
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
        const treatment = visit.treatment && typeof visit.treatment === 'object' && !Array.isArray(visit.treatment)
          ? visit.treatment as Record<string, unknown>
          : {};
        const treatmentSections = [
          ['icd10Codes', t('patientPortal.visits.icd10')],
          ['plan', t('patientPortal.visits.treatmentPlan')],
          ['proceduresDone', t('patientPortal.visits.proceduresDone')],
          ['prescriptions', t('patientPortal.visits.prescriptions')],
          ['nextVisitDate', t('patientPortal.visits.nextVisitDate')],
        ].map(([key, label]) => ({
          key,
          label,
          value: clinicalText(treatment[key]),
        })).filter((entry) => entry.value);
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
              {treatmentSections.map((entry) => (
                <section key={entry.key}>
                  <p className="text-xs font-semibold text-txt-muted">{entry.label}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-txt-secondary">{entry.value}</p>
                </section>
              ))}
              <p className="border-t border-bdr-subtle pt-2 text-xs text-txt-ghost">
                {visit.doctor?.firstName} {visit.doctor?.lastName}
                {visit.clinic?.name ? ` — ${visit.clinic.name}` : ''}
              </p>
            </CardContent>
          </Card>
        );
      })}
      {query.hasNextPage && (
        <div className="flex justify-center pt-1">
          <Button type="button" variant="outline" className="min-h-11" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {t('patientPortal.visits.loadMore')}
          </Button>
        </div>
      )}
      {query.isFetchNextPageError && (
        <p role="alert" className="text-center text-xs text-error">{t('patientPortal.visits.loadMoreError')}</p>
      )}
    </div>
  );
}

export default VisitsTab;
