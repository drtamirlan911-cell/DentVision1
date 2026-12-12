import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Stethoscope } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/ds/Card';
import { Button } from '@/components/ui/ds/Button';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import * as api from '@/utils/api';
import { useFormatters, StatusBadge, TabLoader, TabError } from '../shared';

export function DiagnosticsTab() {
  const { t } = useTranslation();
  const query = useInfiniteQuery({
    queryKey: ['pp-diagnostics'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.apiRequest(`/api/patient-portal/diagnostics?limit=50&offset=${pageParam}`),
    getNextPageParam: (lastPage: any, pages) => Array.isArray(lastPage) && lastPage.length === 50
      ? pages.length * 50
      : undefined,
  });
  const fmt = useFormatters();
  const items = query.data?.pages.flatMap((page: any) => Array.isArray(page) ? page : []) || [];
  if (query.isLoading) return <TabLoader />;
  if (query.isError && !query.data) return <TabError onRetry={query.refetch} />;
  if (!items.length) {
    return (
      <EmptyState
        icon={<Stethoscope size={28} className="text-dv-gold" />}
        title={t('patientPortal.empty.diagnostics')}
        description={t('patientPortal.empty.diagnostics_desc')}
      />
    );
  }
  return (
    <div className="space-y-3">
      {items.map((r: any) => (
        <Card key={r.id} padding="md">
          <CardHeader>
            <CardTitle>{r.studyType || t('patientPortal.diagnostics.study')}</CardTitle>
            <StatusBadge status={r.status} />
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-xs text-txt-muted">
              <span className="text-txt-ghost">{t('patientPortal.diagnostics.category')}:</span> {r.category || '—'}
            </p>
            {(r.center?.name || r.lab?.name) && (
              <p className="text-xs text-txt-muted">
                {r.center?.name && <><span className="text-txt-ghost">{t('patientPortal.diagnostics.center')}:</span> {r.center.name}</>}
                {r.lab?.name && <><span className="text-txt-ghost">{t('patientPortal.diagnostics.lab')}:</span> {r.lab.name}</>}
              </p>
            )}
            {r.result?.reportText ? (
              <div className="mt-2 p-3 bg-surface-1 rounded-lg text-xs text-txt-primary max-h-32 overflow-y-auto whitespace-pre-wrap">
                {r.result.reportText}
              </div>
            ) : (
              <p className="text-xs text-txt-ghost italic">{t('patientPortal.diagnostics.no_report')}</p>
            )}
            {r.cost ? <p className="text-xs text-txt-muted mt-1">{t('patientPortal.diagnostics.cost')}: {fmt.money(r.cost)}</p> : null}
          </CardContent>
        </Card>
      ))}
      {query.hasNextPage && (
        <div className="flex justify-center pt-1">
          <Button type="button" variant="outline" className="min-h-11" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {t('patientPortal.diagnostics.loadMore')}
          </Button>
        </div>
      )}
      {query.isFetchNextPageError && <p role="alert" className="text-center text-xs text-error">{t('patientPortal.diagnostics.loadMoreError')}</p>}
    </div>
  );
}

export default DiagnosticsTab;
