import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, TrendingUp, Clock, CheckCircle, Wallet } from 'lucide-react';
import { Card } from '@/components/ui/ds/Card';
import { Skeleton } from '@/components/ui/ds/Skeleton';
import { QueryError } from '@/components/ui/ds/QueryError';
import { PageHeader, StatCard } from '@/components/ui/ds/StatCard';
import { statusInfo, toneClasses } from '@/lib/referralStatus';
import { cn } from '@/lib/utils';
import { queryKeys } from '@/queries/keys';
import * as api from '@/utils/api';
import { useDiagnosticsOrgScope } from './orgScope';
import { useAuth } from '@/store/auth.store';
import { useIam } from '@/iam';
import { formatMinorCurrency, summarizePartnerSettlements } from './diagnosticStatistics';

const COMPLETED_STATUSES = ['COMPLETED', 'REVIEWED', 'DELIVERED', 'CLOSED'];

function PartnerFinanceAnalytics() {
  const { activeWorkspace } = useAuth();
  const workspaceKey = [
    activeWorkspace?.scopeType ?? 'no-scope',
    activeWorkspace?.scopeId ?? 'no-organization',
    activeWorkspace?.organizationId ?? 'no-canonical-organization',
    activeWorkspace?.branchId ?? 'all-branches',
    activeWorkspace?.roleKey ?? 'no-role',
  ].join(':');

  const query = useQuery({
    queryKey: ['diagnostics', 'finance-analytics', workspaceKey],
    queryFn: () => api.getDiagnosticsSettlements(),
  });
  const summary = useMemo(
    () => summarizePartnerSettlements(query.data?.items || []),
    [query.data?.items],
  );
  const formatDate = (value: string) => new Date(value).toLocaleDateString('ru-RU');
  const statusLabel: Record<string, string> = {
    open: 'К оплате',
    invoiced: 'Выставлен счёт',
    paid: 'Оплачен',
    void: 'Аннулирован',
  };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="p-4 sm:p-6 space-y-6 max-w-full overflow-x-hidden">
      <PageHeader
        title="Финансовая аналитика"
        subtitle="Комиссии и расчёты по вашему активному партнёрскому кабинету"
        icon={<Wallet size={22} />}
      />
      {query.isError && <QueryError what="финансовую аналитику" onRetry={() => void query.refetch()} />}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {query.isLoading
          ? [0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-28 rounded-xl" />)
          : (
            <>
              <StatCard label="Начислено комиссии" value={formatMinorCurrency(summary.totalMinor)} icon={<Wallet size={18} />} />
              <StatCard label="Оплачено" value={formatMinorCurrency(summary.paidMinor)} icon={<CheckCircle size={18} />} tone="success" />
              <StatCard label="К оплате" value={formatMinorCurrency(summary.outstandingMinor)} icon={<Clock size={18} />} />
              <StatCard label="Направлений в расчётах" value={summary.referralCount} icon={<BarChart3 size={18} />} />
            </>
          )}
      </div>

      <Card padding="md">
        <h3 className="text-sm font-semibold text-txt-primary mb-4">Периоды расчётов</h3>
        {query.isLoading ? (
          <Skeleton className="h-36 rounded-xl" />
        ) : summary.activeSettlementCount === 0 ? (
          <p className="text-sm text-txt-muted text-center py-8">Пока нет сформированных расчётов</p>
        ) : (
          <div className="space-y-3">
            {(query.data?.items || []).filter((item) => item.status !== 'void').map((item) => (
              <div key={item.id} className="flex flex-col gap-2 border-b border-bdr-subtle pb-3 last:border-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-txt-primary">
                    {formatDate(item.periodStart)} — {formatDate(item.periodEnd)}
                  </p>
                  <p className="text-xs text-txt-muted mt-1">
                    {item.referralCount} направлений · {statusLabel[item.status] || item.status}
                  </p>
                </div>
                <p className="text-sm font-semibold tabular-nums text-txt-primary">
                  {formatMinorCurrency(BigInt(item.commissionMinor || '0'))}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </motion.div>
  );
}

export default function DiagnosticStatistics() {
  const { clinicId, orgKind, orgId } = useDiagnosticsOrgScope();
  const iam = useIam();
  const { activeWorkspace } = useAuth();
  const hasOperationalRead = orgKind === 'CENTER'
    ? iam.hasPermission('diagnostics.read') || iam.hasPermission('diagnostics.manage')
    : orgKind === 'LAB'
      ? iam.hasPermission('lab.read') || iam.hasPermission('lab.manage')
      : false;
  const hasFinanceAnalyticsRead = iam.hasPermission('billing.read') && iam.hasPermission('analytics.read');
  const isPartnerFinanceOnly = Boolean(orgKind && !hasOperationalRead && hasFinanceAnalyticsRead);
  const isPartnerWithoutStatisticsAccess = Boolean(orgKind && !hasOperationalRead && !hasFinanceAnalyticsRead);
  const hasClinicDiagnosticsRead = iam.hasPermission('diagnostics.read') || iam.hasPermission('diagnostics.manage');
  const isClinicWithoutDiagnosticsRead = Boolean(clinicId && !hasClinicDiagnosticsRead);
  const isPartnerWithoutAnalyticsRead = Boolean(orgKind && !iam.hasPermission('analytics.read'));
  const scopeParams: Record<string, string> = orgKind === 'LAB' ? { labId: orgId } : orgKind === 'CENTER' ? { centerId: orgId } : { clinicId };
  const scopeReady = orgKind ? !!orgId : !!clinicId;

  // A finance role has analytics.read and billing.read, but deliberately does
  // not have access to referral/patient records. Its analytics are aggregates
  // from the active-scope settlement endpoint, never the clinical referral API.
  const referralQueryKey = [
    ...queryKeys.diagnostics.referrals({ ...scopeParams, limit: '500' }),
    activeWorkspace?.scopeType || '',
    activeWorkspace?.scopeId || '',
    activeWorkspace?.organizationId || '',
    activeWorkspace?.branchId || '',
    activeWorkspace?.roleKey || '',
  ];
  const { data: listData, isLoading, isError, refetch } = useQuery({
    queryKey: referralQueryKey,
    queryFn: () => api.getDiagnosticReferrals({ ...scopeParams, limit: '500' }),
    enabled: scopeReady && !isPartnerFinanceOnly && !isPartnerWithoutStatisticsAccess && !isPartnerWithoutAnalyticsRead && !isClinicWithoutDiagnosticsRead,
  });

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    (listData?.items || []).forEach((r: any) => {
      counts[r.status] = (counts[r.status] || 0) + 1;
    });
    return counts;
  }, [listData]);

  const dashData = useMemo(() => {
    const items: any[] = listData?.items || [];
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    return {
      total: listData?.total ?? items.length,
      todayCount: items.filter((r) => new Date(r.createdAt) >= todayStart).length,
      completed: items.filter((r) => COMPLETED_STATUSES.includes(r.status)).length,
      pending: items.filter((r) => !COMPLETED_STATUSES.includes(r.status)).length,
    };
  }, [listData]);

  if (isPartnerFinanceOnly) return <PartnerFinanceAnalytics />;
  if (isPartnerWithoutStatisticsAccess || isPartnerWithoutAnalyticsRead) {
    return (
      <Card padding="md">
        <PageHeader
          title="Нет доступа к статистике"
          subtitle="Для этой страницы требуется analytics.read и операционное или финансовое право активного кабинета."
          icon={<Wallet size={22} />}
        />
      </Card>
    );
  }
  if (isClinicWithoutDiagnosticsRead) {
    return (
      <Card padding="md">
        <PageHeader
          title="Нет доступа к клинической статистике"
          subtitle="Для просмотра направлений требуется право diagnostics.read."
          icon={<Wallet size={22} />}
        />
        <p className="mt-3 text-sm text-txt-muted">
          Финансовые показатели доступны в разделе «Финансы». Данные направлений и пациентов доступны только сотрудникам с операционными полномочиями.
        </p>
      </Card>
    );
  }

  const maxCount = Math.max(...Object.values(statusCounts), 1);

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="p-6 space-y-6 max-w-full overflow-x-hidden">
      <PageHeader
        title="Статистика"
        subtitle="Объём и структура направлений"
        icon={<BarChart3 size={22} />}
      />

      {isError && <QueryError what="статистику" onRetry={() => void refetch()} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {isLoading
          ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)
          : (
            <>
              <StatCard label="Всего" value={dashData?.total ?? 0} icon={<BarChart3 size={18} />} />
              <StatCard label="За сегодня" value={dashData?.todayCount ?? 0} icon={<TrendingUp size={18} />} />
              <StatCard label="В работе" value={dashData?.pending ?? 0} icon={<Clock size={18} />} />
              <StatCard label="Готово" value={dashData?.completed ?? 0} icon={<CheckCircle size={18} />} tone="success" />
            </>
          )}
      </div>

      <Card padding="md">
        <h3 className="text-sm font-semibold text-txt-primary mb-4">Распределение по статусам</h3>
        {Object.keys(statusCounts).length === 0 ? (
          <p className="text-sm text-txt-muted text-center py-8">Нет данных</p>
        ) : (
          <div className="space-y-3">
            {Object.entries(statusCounts).sort(([, a], [, b]) => b - a).map(([status, count]) => {
              const info = statusInfo(status);
              return (
                <div key={status}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="text-txt-primary">{info.label}</span>
                    <span className="text-txt-muted">{count}</span>
                  </div>
                  <div className="h-2 bg-surface-1 rounded-full overflow-hidden">
                    <div
                      className={cn('h-full rounded-full transition-all', toneClasses(info.tone).dot)}
                      style={{ width: `${(count / maxCount) * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </motion.div>
  );
}
