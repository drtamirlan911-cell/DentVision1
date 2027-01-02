import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, RefreshCw, ShieldCheck, TrendingUp } from 'lucide-react';
import { Badge, Button, Card, Select, Skeleton, StatCard } from '../../components/ui/ds';
import { apiRequest } from '../../utils/api';

type PartnerVertical = 'DIAGNOSTIC_3D' | 'MEDICAL_ANALYSIS' | 'DENTAL_LAB';

const VERTICAL_LABEL: Record<PartnerVertical, string> = {
  DIAGNOSTIC_3D: 'Диагностика 3D',
  MEDICAL_ANALYSIS: 'Медицинские анализы',
  DENTAL_LAB: 'Зуботехнические лаборатории',
};

const VERTICAL_OPTIONS = [
  { value: '', label: 'Все направления' },
  { value: 'DIAGNOSTIC_3D', label: VERTICAL_LABEL.DIAGNOSTIC_3D },
  { value: 'MEDICAL_ANALYSIS', label: VERTICAL_LABEL.MEDICAL_ANALYSIS },
  { value: 'DENTAL_LAB', label: VERTICAL_LABEL.DENTAL_LAB },
];

function formatMinor(value: unknown): string {
  try {
    const minor = BigInt(String(value ?? '0'));
    const negative = minor < 0n;
    const absolute = negative ? -minor : minor;
    const whole = absolute / 100n;
    const fraction = String(absolute % 100n).padStart(2, '0');
    const formatted = new Intl.NumberFormat('ru-RU').format(whole);
    return `${negative ? '−' : ''}${formatted}${fraction === '00' ? '' : `,${fraction}`} ₸`;
  } catch {
    return '—';
  }
}

function formatPercentBps(value: unknown): string {
  const bps = Number(value);
  if (!Number.isFinite(bps)) return '—';
  return `${(bps / 100).toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}%`;
}

function shortId(value: unknown): string {
  const text = String(value || '');
  return text ? `${text.slice(0, 8)}…` : '—';
}

function buildPeriodQuery(month: string, vertical: string): string {
  const params = new URLSearchParams();
  if (month) {
    const [year, monthNumber] = month.split('-').map(Number);
    if (Number.isInteger(year) && Number.isInteger(monthNumber) && monthNumber >= 1 && monthNumber <= 12) {
      const from = new Date(Date.UTC(year, monthNumber - 1, 1));
      const to = new Date(Date.UTC(year, monthNumber, 1));
      params.set('from', from.toISOString());
      params.set('to', to.toISOString());
    }
  }
  if (vertical) params.set('vertical', vertical);
  const query = params.toString();
  return query ? `?${query}` : '';
}

function queryPayload<T>(result: any): T {
  return (result?.data ?? result) as T;
}

export function PartnerEconomicsAdminPanel() {
  const [periodMonth, setPeriodMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [vertical, setVertical] = useState('');
  const query = useMemo(() => buildPeriodQuery(periodMonth, vertical), [periodMonth, vertical]);

  const dashboard = useQuery({
    queryKey: ['finance', 'partner-economics', 'dashboard', periodMonth, vertical],
    queryFn: async () => queryPayload<any>(await apiRequest(`/api/finance/partner-economics/dashboard${query}`)),
    staleTime: 30_000,
  });
  const reconciliation = useQuery({
    queryKey: ['finance', 'partner-economics', 'reconciliation', periodMonth, vertical],
    queryFn: async () => queryPayload<any>(await apiRequest(`/api/finance/partner-economics/reconciliation${query}`)),
    staleTime: 30_000,
  });
  const transparency = useQuery({
    queryKey: ['finance', 'partner-economics', 'transparency', periodMonth, vertical],
    queryFn: async () => queryPayload<any>(await apiRequest(`/api/finance/partner-economics/transparency${query}`)),
    staleTime: 30_000,
  });

  const verticalRows: any[] = Array.isArray(dashboard.data?.byVertical) ? dashboard.data.byVertical : [];
  const operationRows: any[] = Array.isArray(transparency.data?.rows) ? transparency.data.rows : [];
  const reconciliationRows: any[] = Array.isArray(reconciliation.data?.rows) ? reconciliation.data.rows : [];
  const alerts: any[] = Array.isArray(dashboard.data?.alerts) ? dashboard.data.alerts : [];
  const discrepancyRows = reconciliationRows.filter((row) =>
    !row.balanced || !row.amountsMatchSnapshot || !row.ledgerRoutingIntact
    || !row.transactionMetadataIntact || !row.ruleSnapshotIntact,
  );

  const totals = verticalRows.reduce((acc, row) => ({
    operations: acc.operations + Number(row.operations || 0),
    grossMinor: acc.grossMinor + BigInt(String(row.grossMinor || 0)),
    commissionMinor: acc.commissionMinor + BigInt(String(row.commissionMinor || 0)),
    partnerPayoutMinor: acc.partnerPayoutMinor + BigInt(String(row.partnerPayoutMinor || 0)),
    contributionMarginMinor: acc.contributionMarginMinor + BigInt(String(row.contributionMarginMinor || 0)),
    discrepancyCount: acc.discrepancyCount + Number(row.discrepancyCount || 0),
    lowMarginCount: acc.lowMarginCount + Number(row.lowMarginCount || 0),
    lossCount: acc.lossCount + Number(row.lossCount || 0),
  }), {
    operations: 0, grossMinor: 0n, commissionMinor: 0n, partnerPayoutMinor: 0n,
    contributionMarginMinor: 0n, discrepancyCount: 0, lowMarginCount: 0, lossCount: 0,
  });

  const isLoading = dashboard.isPending || reconciliation.isPending || transparency.isPending;
  const isError = dashboard.isError || reconciliation.isError || transparency.isError;
  const refresh = () => {
    void Promise.all([dashboard.refetch(), reconciliation.refetch(), transparency.refetch()]);
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-24 rounded-xl" />)}
        </div>
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    );
  }

  if (isError) {
    return (
      <Card padding="md" className="space-y-3">
        <div className="flex items-center gap-2 text-error">
          <AlertTriangle size={18} />
          <h3 className="text-sm font-semibold">Не удалось загрузить партнёрскую экономику</h3>
        </div>
        <p className="text-sm text-txt-secondary">Сводка, сверка и реестр операций должны загрузиться согласованно. Значения не заменяются нулями при ошибке.</p>
        <div><Button variant="secondary" className="min-h-11" onClick={refresh}>Повторить загрузку</Button></div>
      </Card>
    );
  }

  const periodLabel = periodMonth
    ? (() => {
        const [year, month] = periodMonth.split('-').map(Number);
        return Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12
          ? new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
          : 'Некорректный период';
      })()
    : 'Весь период';
  const alertCount = alerts.length;
  const reconciliationCount = Number(reconciliation.data?.discrepancies || 0);

  return (
    <div className="space-y-4">
      <Card padding="md" className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-txt-primary">Экономика партнёрской сети</h2>
            <p className="mt-1 text-xs text-txt-muted">Начисления, доли партнёров, маржинальность и целостность проводок по трём направлениям.</p>
          </div>
          <Button variant="ghost" className="min-h-11" onClick={refresh}><RefreshCw size={15} /> Обновить</Button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-txt-muted">
            Период (UTC)
            <input type="month" value={periodMonth} onChange={(event) => setPeriodMonth(event.target.value)} className="block min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary" />
          </label>
          <label className="space-y-1 text-xs text-txt-muted">
            Направление
            <Select className="min-h-11 w-full" options={VERTICAL_OPTIONS} value={vertical} onChange={(event) => setVertical(event.target.value)} />
          </label>
        </div>
        <p className="text-[11px] text-txt-muted">Отчётный период: {periodLabel}. Закрытие месяца остаётся отдельной операцией в финансовом ledger соответствующей организации.</p>
      </Card>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Операции" value={totals.operations.toLocaleString('ru-RU')} icon={<TrendingUp size={17} />} />
        <StatCard label="Валовой оборот" value={formatMinor(totals.grossMinor)} icon={<ArrowUpRight size={17} />} />
        <StatCard label="Комиссия платформы" value={formatMinor(totals.commissionMinor)} icon={<ShieldCheck size={17} />} />
        <StatCard label="Начислено партнёрам" value={formatMinor(totals.partnerPayoutMinor)} icon={<ArrowDownLeft size={17} />} />
      </div>

      <Card padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-txt-primary">Экономика по направлениям</h3>
            <p className="text-xs text-txt-muted">Суммы указаны в тенге; доля партнёра — начисление до фактической выплаты.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant={totals.discrepancyCount > 0 ? 'error' : 'success'}>{totals.discrepancyCount} расхождений модели</Badge>
            <Badge variant={totals.lossCount > 0 ? 'error' : 'success'}>{totals.lossCount} убыточных</Badge>
            <Badge variant={totals.lowMarginCount > 0 ? 'warning' : 'success'}>{totals.lowMarginCount} низкомаржинальных</Badge>
          </div>
        </div>
        <div className="overflow-x-auto overscroll-x-contain rounded-xl border border-bdr-subtle">
          <table className="w-full min-w-[820px] border-collapse">
            <thead>
              <tr className="border-b border-bdr-subtle bg-surface-2/70">
                {['Направление', 'Операции', 'Оборот', 'Комиссия', 'Доля партнёра', 'Маржа', 'Контроль'].map((label) => (
                  <th key={label} scope="col" className="px-3 py-3 text-left text-[10px] font-semibold uppercase tracking-wide text-txt-muted">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {verticalRows.map((row) => (
                <tr key={row.vertical} className="border-b border-bdr-subtle/60 last:border-0">
                  <td className="px-3 py-3 text-sm font-medium text-txt-primary">{VERTICAL_LABEL[row.vertical as PartnerVertical] || row.vertical}</td>
                  <td className="px-3 py-3 text-sm tabular-nums text-txt-secondary">{Number(row.operations || 0).toLocaleString('ru-RU')}</td>
                  <td className="px-3 py-3 text-sm tabular-nums text-txt-primary">{formatMinor(row.grossMinor)}</td>
                  <td className="px-3 py-3 text-sm tabular-nums text-txt-secondary">{formatMinor(row.commissionMinor)}</td>
                  <td className="px-3 py-3 text-sm tabular-nums text-txt-secondary">{formatMinor(row.partnerPayoutMinor)}</td>
                  <td className="px-3 py-3 text-sm tabular-nums text-txt-secondary">{formatMinor(row.contributionMarginMinor)} <span className="text-[10px] text-txt-muted">({formatPercentBps(row.contributionMarginBps)})</span></td>
                  <td className="px-3 py-3">
                    <Badge variant={Number(row.discrepancyCount || 0) > 0 || Number(row.lossCount || 0) > 0 ? 'error' : Number(row.lowMarginCount || 0) > 0 ? 'warning' : 'success'}>
                      {Number(row.discrepancyCount || 0) > 0 ? `${row.discrepancyCount} расхожд.` : Number(row.lossCount || 0) > 0 ? `${row.lossCount} убыт.` : Number(row.lowMarginCount || 0) > 0 ? `${row.lowMarginCount} низк. маржа` : 'В норме'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-txt-primary">Сигналы риска</h3>
              <p className="text-xs text-txt-muted">Проверки экономической модели и отрицательной маржи.</p>
            </div>
            <Badge variant={alertCount > 0 ? 'warning' : 'success'}>{alertCount}</Badge>
          </div>
          {alerts.length === 0 ? (
            <p className="rounded-lg bg-success/5 px-3 py-4 text-sm text-success">За выбранный период сигналов не обнаружено.</p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {alerts.slice(0, 30).map((alert, index) => (
                <div key={`${alert.transactionId}:${alert.type}:${index}`} className="rounded-lg border border-bdr-subtle p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant={alert.type === 'DISCREPANCY' || alert.type === 'LOSS' ? 'error' : 'warning'}>
                      {alert.type === 'DISCREPANCY' ? 'Расхождение' : alert.type === 'LOSS' ? 'Убыток' : 'Низкая маржа'}
                    </Badge>
                    <span className="text-[10px] text-txt-muted">{VERTICAL_LABEL[alert.vertical as PartnerVertical] || alert.vertical}</span>
                  </div>
                  <p className="mt-1 break-all font-mono text-[11px] text-txt-secondary">Операция {alert.operationId || shortId(alert.transactionId)}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-txt-primary">Целостность ledger</h3>
              <p className="text-xs text-txt-muted">Сверка суммы, направления проводок, получателя и снимка комиссионного правила.</p>
            </div>
            <Badge variant={reconciliationCount > 0 ? 'error' : 'success'}>{reconciliationCount} расхождений</Badge>
          </div>
          {discrepancyRows.length === 0 ? (
            <p className="rounded-lg bg-success/5 px-3 py-4 text-sm text-success">Все проверенные операции согласованы.</p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {discrepancyRows.slice(0, 30).map((row) => {
                const reasons = [
                  !row.balanced && 'Дебет/кредит не сходятся',
                  !row.amountsMatchSnapshot && 'Суммы расходятся со снимком',
                  !row.ledgerRoutingIntact && 'Неверный кошелёк или маршрут проводки',
                  !row.transactionMetadataIntact && 'Нарушена метаинформация операции',
                  !row.ruleSnapshotIntact && 'Нарушен снимок комиссионного правила',
                ].filter(Boolean);
                return (
                  <div key={row.transactionId} className="rounded-lg border border-error/20 bg-error/5 p-3">
                    <p className="break-all font-mono text-[10px] text-txt-muted">{row.operationId || row.transactionId}</p>
                    <p className="mt-1 text-sm font-medium text-txt-primary">{VERTICAL_LABEL[row.vertical as PartnerVertical] || row.vertical} · {formatMinor(row.grossMinor)}</p>
                    <p className="mt-1 text-xs text-error">{reasons.join(' · ')}</p>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-txt-primary">Реестр начислений</h3>
            <p className="text-xs text-txt-muted">Последние 50 операций за выбранный период и направление.</p>
          </div>
          <Badge>{operationRows.length}</Badge>
        </div>
        {operationRows.length === 0 ? (
          <p className="py-6 text-center text-sm text-txt-muted">За выбранный период операций нет.</p>
        ) : (
          <div className="overflow-x-auto overscroll-x-contain rounded-xl border border-bdr-subtle">
            <table className="w-full min-w-[920px] border-collapse">
              <thead>
                <tr className="border-b border-bdr-subtle bg-surface-2/70">
                  {['Операция', 'Партнёр', 'Направление', 'Оборот', 'Комиссия', 'Доля партнёра', 'Маржа', 'Статус'].map((label) => (
                    <th key={label} scope="col" className="px-3 py-3 text-left text-[10px] font-semibold uppercase tracking-wide text-txt-muted">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {operationRows.slice(0, 50).map((row) => (
                  <tr key={row.transactionId} className="border-b border-bdr-subtle/60 last:border-0">
                    <td className="px-3 py-3 font-mono text-xs text-txt-secondary" title={row.operationId}>{shortId(row.operationId)}</td>
                    <td className="px-3 py-3 font-mono text-xs text-txt-secondary" title={row.partnerId}>{shortId(row.partnerId)}</td>
                    <td className="px-3 py-3 text-xs text-txt-secondary">{VERTICAL_LABEL[row.vertical as PartnerVertical] || row.vertical}</td>
                    <td className="px-3 py-3 text-xs tabular-nums text-txt-primary">{formatMinor(row.grossMinor)}</td>
                    <td className="px-3 py-3 text-xs tabular-nums text-txt-secondary">{formatMinor(row.commissionMinor)}</td>
                    <td className="px-3 py-3 text-xs tabular-nums text-txt-secondary">{formatMinor(row.partnerPayoutMinor)}</td>
                    <td className="px-3 py-3 text-xs tabular-nums text-txt-secondary">{formatMinor(row.contributionMarginMinor)}</td>
                    <td className="px-3 py-3">
                      <Badge variant={row.status === 'LOSS' ? 'error' : row.status === 'LOW_MARGIN' ? 'warning' : 'success'}>
                        {row.status === 'LOSS' ? 'Убыток' : row.status === 'LOW_MARGIN' ? 'Низкая маржа' : 'В норме'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default PartnerEconomicsAdminPanel;
