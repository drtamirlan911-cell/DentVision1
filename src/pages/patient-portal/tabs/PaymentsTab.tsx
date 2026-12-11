import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Receipt } from 'lucide-react';
import { Card } from '@/components/ui/ds/Card';
import { Button } from '@/components/ui/ds/Button';
import { GlassCard } from '@/components/ui/ds/GlassCard';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import * as api from '@/utils/api';
import { useFormatters, StatusBadge, TabLoader, TabError } from '../shared';

const PAGE_SIZE = 50;

export function PaymentsTab() {
  const { t } = useTranslation();
  const query = useInfiniteQuery({
    queryKey: ['pp-invoices'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.apiRequest(`/api/patient-portal/invoices?limit=${PAGE_SIZE}&offset=${pageParam}`),
    getNextPageParam: (lastPage: any, pages) => Array.isArray(lastPage?.invoices) && lastPage.invoices.length === PAGE_SIZE
      ? pages.length * PAGE_SIZE
      : undefined,
  });
  const fmt = useFormatters();
  const pages = query.data?.pages || [];
  const invoices = pages.flatMap((page: any) => Array.isArray(page?.invoices) ? page.invoices : []);
  const summary = pages[0]?.summary || {};

  if (query.isLoading) return <TabLoader />;
  if (query.isError && !query.data) return <TabError onRetry={query.refetch} />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <GlassCard padding="sm">
          <p className="text-xs text-txt-muted">{t('patientPortal.payments.summary.total')}</p>
          <p className="text-lg font-bold text-txt-primary">{fmt.money(summary.total)}</p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="text-xs text-txt-muted">{t('patientPortal.payments.summary.paid')}</p>
          <p className="text-lg font-bold text-success">{fmt.money(summary.paid)}</p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="text-xs text-txt-muted">{t('patientPortal.payments.summary.unpaid')}</p>
          <p className="text-lg font-bold text-warning">{fmt.money(summary.unpaid)}</p>
        </GlassCard>
      </div>
      {!invoices.length ? (
        <EmptyState
          icon={<Receipt size={28} className="text-dv-gold" />}
          title={t('patientPortal.empty.payments')}
          description={t('patientPortal.empty.payments_desc')}
        />
      ) : (
        <div className="space-y-3">
          {invoices.map((invoice: any) => (
            <Card key={invoice.id} padding="md" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-txt-primary truncate">{invoice.clinic?.name}</p>
                <p className="text-xs text-txt-muted mt-0.5">{fmt.dateShort(invoice.createdAt)}</p>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                <p className="text-sm font-semibold text-txt-primary">{fmt.money(invoice.amount)}</p>
                <StatusBadge status={invoice.status} />
              </div>
            </Card>
          ))}
        </div>
      )}
      {query.hasNextPage && (
        <div className="flex justify-center pt-1">
          <Button type="button" variant="outline" className="min-h-11" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {t('patientPortal.payments.loadMore')}
          </Button>
        </div>
      )}
      {query.isFetchNextPageError && <p role="alert" className="text-center text-xs text-error">{t('patientPortal.payments.loadMoreError')}</p>}
    </div>
  );
}

export default PaymentsTab;
