import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Calendar, User, Building2 } from 'lucide-react';
import { Card } from '@/components/ui/ds/Card';
import { Button } from '@/components/ui/ds/Button';
import { ConfirmModal } from '@/components/ui/ds/Modal';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import { useToast } from '@/components/ui/ds/Toast';
import * as api from '@/utils/api';
import { useFormatters, StatusBadge, TabLoader, TabError } from '../shared';

const PAGE_SIZE = 50;

export function AppointmentsTab() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const fmt = useFormatters();
  const [cancelTarget, setCancelTarget] = useState<any>(null);

  const query = useInfiniteQuery({
    queryKey: ['pp-appointments'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.apiRequest(`/api/patient-portal/appointments?limit=${PAGE_SIZE}&offset=${pageParam}`),
    getNextPageParam: (lastPage: any, pages) => Array.isArray(lastPage) && lastPage.length === PAGE_SIZE
      ? pages.length * PAGE_SIZE
      : undefined,
  });

  const cancelAppointment = useMutation({
    mutationFn: (appointmentId: string) => api.apiRequest(`/api/patient-portal/appointments/${appointmentId}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      toast.success(t('patientPortal.appointments.cancelled'));
      queryClient.invalidateQueries({ queryKey: ['pp-appointments'] });
    },
    onError: (error: any) => toast.error(error?.message || t('patientPortal.appointments.cancelError')),
  });

  const items = query.data?.pages.flatMap((page: any) => Array.isArray(page) ? page : []) || [];
  if (query.isLoading) return <TabLoader />;
  if (query.isError && !query.data) return <TabError onRetry={query.refetch} />;

  return (
    <>
      {!items.length ? (
        <EmptyState
          icon={<Calendar size={28} className="text-dv-gold" />}
          title={t('patientPortal.empty.appointments')}
          description={t('patientPortal.empty.appointments_desc')}
        />
      ) : (
        <div className="space-y-3">
          {items.map((appointment: any) => {
            const status = String(appointment.status || '').toLowerCase();
            const appointmentTime = new Date(appointment.date).getTime();
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const canCancel = Number.isFinite(appointmentTime)
              && appointmentTime >= today.getTime()
              && !['cancelled', 'completed', 'done', 'no_show'].includes(status);

            return (
              <Card key={appointment.id} padding="md" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-txt-primary truncate">{appointment.procedureType || t('patientPortal.appointments.title')}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-txt-muted mt-1">
                    <span className="inline-flex items-center gap-1"><User size={12} /> {appointment.doctor?.firstName} {appointment.doctor?.lastName}</span>
                    <span className="inline-flex items-center gap-1"><Building2 size={12} /> {appointment.clinic?.name}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                  <div className="text-left sm:text-right">
                    <p className="text-sm font-medium text-txt-primary">{fmt.dateShort(appointment.date)} {appointment.time && `· ${appointment.time}`}</p>
                    <div className="mt-1"><StatusBadge status={appointment.status} /></div>
                  </div>
                  {canCancel && (
                    <Button size="sm" variant="outline" onClick={() => setCancelTarget(appointment)}>
                      {t('patientPortal.appointments.cancel')}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {query.hasNextPage && (
        <div className="flex justify-center pt-3">
          <Button type="button" variant="outline" className="min-h-11" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {t('patientPortal.appointments.loadMore')}
          </Button>
        </div>
      )}
      {query.isFetchNextPageError && <p role="alert" className="text-center text-xs text-error">{t('patientPortal.appointments.loadMoreError')}</p>}
      <ConfirmModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => {
          if (cancelTarget?.id) cancelAppointment.mutate(String(cancelTarget.id));
          setCancelTarget(null);
        }}
        title={t('patientPortal.appointments.cancelTitle')}
        message={cancelTarget ? t('patientPortal.appointments.cancelMessage', {
          date: fmt.dateShort(cancelTarget.date),
          time: cancelTarget.time || '',
        }) : ''}
        confirmLabel={t('patientPortal.appointments.confirmCancel')}
        variant="danger"
      />
    </>
  );
}

export default AppointmentsTab;
