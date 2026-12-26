import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import { Card } from '@/components/ui/ds/Card';
import { Skeleton } from '@/components/ui/ds/Skeleton';
import { QueryError } from '@/components/ui/ds/QueryError';
import { PageHeader } from '@/components/ui/ds/StatCard';
import { queryKeys } from '@/queries/keys';
import * as api from '@/utils/api';
import { cn } from '@/lib/utils';
import { useDiagnosticsOrgScope } from './orgScope';

const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const DAYS = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];

export default function DiagnosticCalendar() {
  const navigate = useNavigate();
  const { clinicId, orgKind, orgId } = useDiagnosticsOrgScope();
  const [date, setDate] = useState(new Date());

  const year = date.getFullYear();
  const month = date.getMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startPad = (firstDay.getDay() + 6) % 7;
  const daysInMonth = lastDay.getDate();

  const weeks: (number | null)[][] = [];
  let row: (number | null)[] = Array(startPad).fill(null);
  for (let d = 1; d <= daysInMonth; d++) {
    row.push(d);
    if (row.length === 7) { weeks.push(row); row = []; }
  }
  if (row.length > 0) { while (row.length < 7) row.push(null); weeks.push(row); }

  const monthStart = new Date(year, month, 1).toISOString().slice(0, 10);
  const monthEnd = new Date(year, month + 1, 0).toISOString().slice(0, 10);

  const scopeParams: Record<string, string> = orgKind === 'LAB' ? { labId: orgId } : orgKind === 'CENTER' ? { centerId: orgId } : { clinicId };
  const scopeReady = orgKind ? !!orgId : !!clinicId;
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.diagnostics.referrals({ ...scopeParams, limit: '200' }),
    queryFn: () => api.getDiagnosticReferrals({ ...scopeParams, limit: '200' }),
    enabled: scopeReady,
  });

  const referralsByDate = useMemo(() => {
    const map: Record<string, any[]> = {};
    (data?.items || []).forEach((r: any) => {
      const d = r.scheduledDate ? new Date(r.scheduledDate).toISOString().slice(0, 10) : new Date(r.createdAt).toISOString().slice(0, 10);
      if (!map[d]) map[d] = [];
      map[d].push(r);
    });
    return map;
  }, [data]);

  const prevMonth = () => setDate(new Date(year, month - 1, 1));
  const nextMonth = () => setDate(new Date(year, month + 1, 1));
  const today = new Date().toISOString().slice(0, 10);

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="p-6 space-y-4 max-w-full overflow-x-hidden">
      <PageHeader
        title="Календарь"
        subtitle="Исследования по датам"
        icon={<CalendarDays size={22} />}
      />

      {/* `isLoading` и `Skeleton` были заведены, но не дошли до разметки: и
          пока месяц грузится, и когда запрос упал, сетка рисовалась пустой —
          то есть «в этом месяце исследований нет». */}
      {isLoading && <Skeleton className="h-8 rounded-xl" />}
      {isError && <QueryError what="исследования месяца" onRetry={() => refetch()} />}

      <Card padding="md">
        <div className="flex flex-wrap items-center justify-between mb-4 gap-2">
          <button aria-label="Previous month" onClick={prevMonth} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-surface-1 text-txt-muted"><ChevronLeft size={18} /></button>
          <h2 className="text-base font-bold text-txt-primary">{MONTHS[month]} {year}</h2>
          <button aria-label="Next month" onClick={nextMonth} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-surface-1 text-txt-muted"><ChevronRight size={18} /></button>
        </div>

        <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
          <div className="grid grid-cols-7 gap-1 min-w-[560px]">
            {DAYS.map(d => <div key={d} className="text-center text-xs font-bold text-txt-muted py-2">{d}</div>)}
            {weeks.flat().map((d, i) => {
              const dateStr = d ? `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
              const dayRefs = dateStr ? referralsByDate[dateStr] : undefined;
              const isToday = dateStr === today;
              return (
                <div key={i} className={cn('min-h-[70px] p-1 rounded-lg border border-transparent', isToday && 'border-dv-gold/30 bg-dv-gold/5')}>
                  {d && (
                    <>
                      <div className="text-xs font-medium text-txt-primary mb-1">{d}</div>
                      {dayRefs && (
                        <div className="space-y-0.5">
                          {dayRefs.slice(0, 3).map((r: any) => (
                            <div key={r.id} onClick={() => navigate(`/diagnostics/referrals/${r.id}`)}
                              className="text-[9px] px-1 py-0.5 rounded bg-dv-gold/10 text-dv-gold truncate cursor-pointer hover:bg-dv-gold/20">
                              {r.patientName?.split(' ')[0]}
                            </div>
                          ))}
                          {dayRefs.length > 3 && <div className="text-[9px] text-txt-ghost px-1">+{dayRefs.length - 3}</div>}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </Card>
    </motion.div>
  );
}
