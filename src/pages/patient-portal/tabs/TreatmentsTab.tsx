import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Activity } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/ds/Card';
import { Button } from '@/components/ui/ds/Button';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import * as api from '@/utils/api';
import { useFormatters, TabLoader, TabError } from '../shared';

const PAGE_SIZE = 50;

export function TreatmentsTab() {
  const { t } = useTranslation();
  const query = useInfiniteQuery({
    queryKey: ['pp-treatment-plans'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.apiRequest(`/api/patient-portal/treatment-plans?limit=${PAGE_SIZE}&offset=${pageParam}`),
    getNextPageParam: (lastPage: any, pages) => Array.isArray(lastPage) && lastPage.length === PAGE_SIZE
      ? pages.length * PAGE_SIZE
      : undefined,
  });
  const fmt = useFormatters();
  const plans = query.data?.pages.flatMap((page: any) => Array.isArray(page) ? page : []) || [];

  if (query.isLoading) return <TabLoader />;
  if (query.isError && !query.data) return <TabError onRetry={query.refetch} />;
  if (!plans.length) {
    return (
      <EmptyState
        icon={<Activity size={28} className="text-dv-gold" />}
        title={t('patientPortal.empty.treatmentPlans')}
        description={t('patientPortal.empty.treatmentPlans_desc')}
      />
    );
  }

  return (
    <div className="space-y-4">
      {plans.map((plan: any) => (
        <Card key={plan.id} padding="md">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <CardTitle>{plan.title || t('patientPortal.treatments.planVersion', { version: plan.version })}</CardTitle>
                <p className="mt-1 text-xs text-txt-muted">
                  {plan.clinic?.name || ''}
                  {plan.approvedAt ? ` · ${fmt.dateShort(plan.approvedAt)}` : ''}
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-success/20 bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
                {t('patientPortal.treatments.published')}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {plan.diagnosis && (
              <p className="text-sm text-txt-secondary">
                <span className="font-medium text-txt-muted">{t('patientPortal.visits.diagnosis')}:</span> {plan.diagnosis}
              </p>
            )}
            {(plan.stages || []).map((stage: any, index: number) => (
              <section key={stage.id || index} className="space-y-2 border-t border-bdr-subtle pt-3 first:border-0 first:pt-0">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-txt-primary">
                    {stage.title || t('patientPortal.treatments.stage', { number: index + 1 })}
                  </h3>
                  {stage.cost != null && <span className="text-sm font-semibold text-txt-primary">{fmt.money(stage.cost)}</span>}
                </div>
                {(stage.items || []).map((item: any, itemIndex: number) => (
                  <div key={item.id || itemIndex} className="rounded-lg bg-surface-1 px-3 py-2">
                    <p className="text-sm font-medium text-txt-primary">{item.serviceName || item.name || '—'}</p>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-txt-muted">
                      {Array.isArray(item.teeth) && item.teeth.length > 0 && (
                        <span>{t('patientPortal.treatments.tooth')}: {item.teeth.join(', ')}</span>
                      )}
                      {item.qty > 1 && <span>{t('patientPortal.treatments.quantity')}: {item.qty}</span>}
                      {item.price > 0 && <span>{t('patientPortal.treatments.unitPrice')}: {fmt.money(item.price)}</span>}
                    </div>
                  </div>
                ))}
                {stage.notes && <p className="text-xs text-txt-muted">{stage.notes}</p>}
              </section>
            ))}
            <div className="flex flex-wrap items-end justify-between gap-2 border-t border-bdr-subtle pt-3">
              <div>
                <p className="text-xs text-txt-muted">{t('patientPortal.treatments.expiry')}</p>
                <p className="text-sm text-txt-secondary">{plan.expiresAt ? fmt.dateShort(plan.expiresAt) : t('patientPortal.treatments.noExpiry')}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-txt-muted">{t('patientPortal.treatments.total')}</p>
                <p className="text-lg font-bold text-txt-primary">{fmt.money(plan.totalBudget)}</p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-txt-muted">{t('patientPortal.treatments.planNotice')}</p>
          </CardContent>
        </Card>
      ))}
      {query.hasNextPage && (
        <div className="flex justify-center pt-1">
          <Button type="button" variant="outline" className="min-h-11" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {t('patientPortal.treatments.loadMore')}
          </Button>
        </div>
      )}
      {query.isFetchNextPageError && <p role="alert" className="text-center text-xs text-error">{t('patientPortal.treatments.loadMoreError')}</p>}
    </div>
  );
}

export default TreatmentsTab;
