import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Settings, Save } from 'lucide-react';
import { Card } from '@/components/ui/ds/Card';
import { Input, Select } from '@/components/ui/ds/Input';
import { Button } from '@/components/ui/ds/Button';
import { PageHeader } from '@/components/ui/ds/StatCard';
import { useToast } from '@/components/ui/ds/Toast';
import { QueryError } from '@/components/ui/ds/QueryError';
import { useAuth } from '@/store/auth.store';
import * as api from '@/utils/api';

const DEFAULT_FORM = {
  defaultCategory: '3D' as '3D' | 'LABORATORY',
  notifyOnStatusChange: true,
  autoAssignCenter: false,
  requirePriority: true,
};

const PARTNER_WORKSPACE_SCOPES = new Set([
  'DIAGNOSTIC_CENTER',
  'LABORATORY',
  'MEDICAL_LAB',
  'MEDICAL_LABORATORY',
  'DENTAL_LAB',
  'DENTAL_LABORATORY',
]);

type OrganizationProfileForm = {
  name: string;
  taxId: string;
  address: string;
  phone: string;
  email: string;
};

const EMPTY_ORGANIZATION_PROFILE: OrganizationProfileForm = {
  name: '',
  taxId: '',
  address: '',
  phone: '',
  email: '',
};

export default function DiagnosticSettings() {
  const { clinic, activeWorkspace } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const scopeType = String(activeWorkspace?.scopeType || '').trim().toUpperCase();
  const roleKey = String(activeWorkspace?.roleKey || activeWorkspace?.role || '').trim().toLowerCase();
  const isPartnerWorkspace = PARTNER_WORKSPACE_SCOPES.has(scopeType);
  const canManageOrganizationProfile = /(^|[._-])owner($|[._-])/.test(roleKey);
  const organizationQueryKey = [
    'organization-profile',
    'me',
    activeWorkspace?.id,
    activeWorkspace?.organizationId,
    activeWorkspace?.scopeId,
  ] as const;

  const [form, setForm] = useState(DEFAULT_FORM);
  const [organizationForm, setOrganizationForm] = useState(EMPTY_ORGANIZATION_PROFILE);

  const organizationQuery = useQuery({
    queryKey: organizationQueryKey,
    queryFn: () => api.getMyOrganization(),
    enabled: isPartnerWorkspace && !!activeWorkspace?.id,
  });

  const organization = organizationQuery.data?.organization;
  useEffect(() => {
    if (!organization) return;
    setOrganizationForm({
      name: organization.name || '',
      taxId: organization.taxId || '',
      address: organization.address || '',
      phone: organization.phone || '',
      email: organization.email || '',
    });
  }, [organization?.id, organization?.updatedAt]);

  const saveOrganizationMutation = useMutation({
    mutationFn: () => api.updateMyOrganization({
      name: organizationForm.name.trim(),
      taxId: organizationForm.taxId.trim() || null,
      address: organizationForm.address.trim() || null,
      phone: organizationForm.phone.trim() || null,
      email: organizationForm.email.trim() || null,
    }),
    onSuccess: (updated) => {
      queryClient.setQueryData(organizationQueryKey, (current: any) =>
        current ? { ...current, organization: updated } : current,
      );
      toast.success('Профиль организации сохранён');
    },
    onError: (error: Error) => toast.error(error.message || 'Не удалось сохранить профиль организации'),
  });

  const settingsQuery = useQuery({
    queryKey: ['clinic-settings', clinic?.id],
    queryFn: () => api.getClinicSettings(clinic!.id),
    enabled: !!clinic?.id && !isPartnerWorkspace,
  });
  const { data, isLoading } = settingsQuery;

  useEffect(() => {
    if (data?.settings?.diagnostics) setForm({ ...DEFAULT_FORM, ...data.settings.diagnostics });
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () => api.saveClinicSettings(clinic!.id, { ...(data?.settings || {}), diagnostics: form }),
    onSuccess: () => toast.success('Настройки сохранены'),
    onError: (e: Error) => toast.error(e.message),
  });

  if (isPartnerWorkspace) {
    const workspaceLabel = scopeType === 'DIAGNOSTIC_CENTER'
      ? 'диагностического центра'
      : scopeType.includes('DENTAL') || roleKey.startsWith('dental_lab_') || roleKey.startsWith('dental_lab.')
        ? 'зуботехнической лаборатории'
        : 'медицинской лаборатории';

    return (
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="max-w-full overflow-x-hidden px-4 py-4 sm:px-6 sm:py-6 lg:px-8 space-y-6">
        <PageHeader
          title={`Настройки ${workspaceLabel}`}
          subtitle="Профиль организации и контактные данные"
          icon={<Settings size={22} />}
        />

        <Card padding="md">
          <div className="mb-5">
            <h3 className="text-sm font-semibold text-txt-primary">Профиль организации</h3>
            <p className="mt-1 text-xs text-txt-muted">
              Эти сведения используются в кабинетах, документах и коммуникациях с партнёрами.
            </p>
          </div>

          {organizationQuery.isError ? (
            <QueryError what="профиль организации" onRetry={() => organizationQuery.refetch()} />
          ) : organizationQuery.isLoading ? (
            <p className="py-5 text-sm text-txt-muted">Загрузка профиля организации…</p>
          ) : organization ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Название организации"
                  value={organizationForm.name}
                  onChange={(event) => setOrganizationForm((value) => ({ ...value, name: event.target.value }))}
                  disabled={!canManageOrganizationProfile || saveOrganizationMutation.isPending}
                  maxLength={180}
                />
                <Input
                  label="БИН / ИИН"
                  value={organizationForm.taxId}
                  onChange={(event) => setOrganizationForm((value) => ({ ...value, taxId: event.target.value }))}
                  disabled={!canManageOrganizationProfile || saveOrganizationMutation.isPending}
                  maxLength={24}
                />
                <Input
                  label="Юридический адрес"
                  value={organizationForm.address}
                  onChange={(event) => setOrganizationForm((value) => ({ ...value, address: event.target.value }))}
                  disabled={!canManageOrganizationProfile || saveOrganizationMutation.isPending}
                  maxLength={300}
                />
                <Input
                  label="Телефон"
                  type="tel"
                  value={organizationForm.phone}
                  onChange={(event) => setOrganizationForm((value) => ({ ...value, phone: event.target.value }))}
                  disabled={!canManageOrganizationProfile || saveOrganizationMutation.isPending}
                  maxLength={40}
                />
                <Input
                  label="Email организации"
                  type="email"
                  value={organizationForm.email}
                  onChange={(event) => setOrganizationForm((value) => ({ ...value, email: event.target.value }))}
                  disabled={!canManageOrganizationProfile || saveOrganizationMutation.isPending}
                  maxLength={254}
                />
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-bdr-subtle pt-4">
                {!canManageOrganizationProfile && (
                  <p className="text-xs text-txt-muted">
                    Изменять профиль организации может только назначенный владелец.
                  </p>
                )}
                {canManageOrganizationProfile && (
                  <span className="text-xs text-txt-muted">Изменения сохраняются в профиле активной организации.</span>
                )}
                <Button
                  variant="primary"
                  icon={<Save size={16} />}
                  loading={saveOrganizationMutation.isPending}
                  disabled={!canManageOrganizationProfile || !organizationForm.name.trim() || saveOrganizationMutation.isPending}
                  onClick={() => saveOrganizationMutation.mutate()}
                  className="min-h-11 h-11"
                >
                  Сохранить профиль
                </Button>
              </div>
            </>
          ) : (
            <p className="py-4 text-sm text-txt-muted">Для активного кабинета не найдена организация.</p>
          )}
        </Card>
      </motion.div>
    );
  }

  if (clinic?.id && settingsQuery.isError) {
    return (
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="max-w-full overflow-x-hidden px-4 py-4 sm:px-6 sm:py-6 lg:px-8 space-y-6">
        <PageHeader title="Настройки диагностики" subtitle="Значения по умолчанию для новых направлений" icon={<Settings size={22} />} />
        <QueryError what="настройки клиники" onRetry={() => settingsQuery.refetch()} />
      </motion.div>
    );
  }

  if (!clinic?.id) {
    return (
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="max-w-full overflow-x-hidden px-4 py-4 sm:px-6 sm:py-6 lg:px-8 space-y-6">
        <PageHeader title="Настройки диагностики" subtitle="Значения по умолчанию для новых направлений" icon={<Settings size={22} />} />
        <Card padding="md">
          <p className="text-sm text-txt-muted">
            Это настройки клиники, создающей направления. У вашего аккаунта нет привязки к клинике —
            изменить их отсюда нельзя.
          </p>
        </Card>
      </motion.div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="max-w-full overflow-x-hidden px-4 py-4 sm:px-6 sm:py-6 lg:px-8 space-y-6">
      <PageHeader
        title="Настройки диагностики"
        subtitle="Значения по умолчанию для новых направлений"
        icon={<Settings size={22} />}
      />

      <Card padding="md">
        <h3 className="text-sm font-semibold text-txt-primary mb-4">Основные</h3>
        <div className="space-y-4">
          <Select label="Категория по умолчанию" value={form.defaultCategory} disabled={isLoading}
            onChange={e => setForm(f => ({ ...f, defaultCategory: e.target.value as '3D' | 'LABORATORY' }))}
            options={[{ value: '3D', label: '3D-диагностика' }, { value: 'LABORATORY', label: 'Лаборатория' }]}
            className="min-h-11 h-11" />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="flex items-center gap-3 cursor-pointer min-h-11">
              <input type="checkbox" checked={form.notifyOnStatusChange} onChange={e => setForm(f => ({ ...f, notifyOnStatusChange: e.target.checked }))}
                className="accent-dv-gold w-4 h-4" />
              <div><p className="text-sm text-txt-primary">Уведомлять о смене статуса</p><p className="text-xs text-txt-muted">При изменении статуса направления</p></div>
            </label>

            <label className="flex items-center gap-3 cursor-pointer min-h-11">
              <input type="checkbox" checked={form.autoAssignCenter} onChange={e => setForm(f => ({ ...f, autoAssignCenter: e.target.checked }))}
                className="accent-dv-gold w-4 h-4" />
              <div><p className="text-sm text-txt-primary">Автоназначение центра</p><p className="text-xs text-txt-muted">По типу исследования</p></div>
            </label>

            <label className="flex items-center gap-3 cursor-pointer min-h-11">
              <input type="checkbox" checked={form.requirePriority} onChange={e => setForm(f => ({ ...f, requirePriority: e.target.checked }))}
                className="accent-dv-gold w-4 h-4" />
              <div><p className="text-sm text-txt-primary">Обязательный приоритет</p><p className="text-xs text-txt-muted">Требовать выбор приоритета при создании</p></div>
            </label>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-bdr-subtle flex flex-wrap justify-end gap-3">
          <Button variant="primary" icon={<Save size={16} />} loading={saveMutation.isPending} disabled={isLoading} onClick={() => saveMutation.mutate()}
            className="min-h-11 h-11">
            Сохранить
          </Button>
        </div>
      </Card>
    </motion.div>
  );
}
