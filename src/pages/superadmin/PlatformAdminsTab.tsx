import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Shield, UserCheck, UserX, RefreshCw } from 'lucide-react';
import * as api from '@/utils/api';
import type { PlatformAdminAccount } from '@/utils/api';
import { useAuth } from '@/store/auth.store';
import { useToast } from '@/components/ui/ds/Toast';
import { Button } from '@/components/ui/ds/Button';
import { Card } from '@/components/ui/ds/Card';
import { Badge } from '@/components/ui/ds/Badge';
import { Modal, ConfirmModal } from '@/components/ui/ds/Modal';
import { QueryError } from '@/components/ui/ds/QueryError';

function displayName(admin: PlatformAdminAccount) {
  return [admin.firstName, admin.lastName].filter(Boolean).join(' ') || admin.email;
}

export default function PlatformAdminsTab() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const role = String(user?.platformRole || user?.role || '').toLowerCase();
  const isOwner = role === 'platform_owner';

  const [showCreate, setShowCreate] = useState(false);
  const [newAdmin, setNewAdmin] = useState({ name: '', email: '' });
  const [oneTimePassword, setOneTimePassword] = useState<string | null>(null);
  const [passwordRecipient, setPasswordRecipient] = useState('');
  const [pendingStatus, setPendingStatus] = useState<PlatformAdminAccount | null>(null);
  const [pendingReset, setPendingReset] = useState<PlatformAdminAccount | null>(null);

  const admins = useQuery({
    queryKey: ['platform-admins'],
    queryFn: api.getPlatformAdmins,
    enabled: isOwner,
    staleTime: 10_000,
    retry: 1,
  });

  const create = useMutation({
    mutationFn: api.createPlatformAdmin,
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['platform-admins'] });
      setPasswordRecipient(result.email);
      setOneTimePassword(result.tempPassword);
      setShowCreate(false);
      setNewAdmin({ name: '', email: '' });
      showToast('Super Admin создан. Передайте пароль по защищённому каналу.', 'success');
    },
    onError: (error: Error) => showToast(error.message, 'error'),
  });

  const status = useMutation({
    mutationFn: (target: PlatformAdminAccount) => api.updatePlatformAdminStatus(target.id, !target.isActive),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['platform-admins'] });
      showToast(result.updated.isActive
        ? 'Доступ Super Admin восстановлен. Требуется новый вход.'
        : `Super Admin отключён. Отозвано сессий: ${result.sessionsRevoked}`, 'success');
      setPendingStatus(null);
    },
    onError: (error: Error) => showToast(error.message, 'error'),
  });

  const resetPassword = useMutation({
    mutationFn: (target: PlatformAdminAccount) => api.resetPlatformAdminPassword(target.id),
    onSuccess: (result, target) => {
      setPasswordRecipient(target.email);
      setOneTimePassword(result.tempPassword);
      setPendingReset(null);
      showToast(`Пароль заменён. Отозвано сессий: ${result.sessionsRevoked}`, 'success');
    },
    onError: (error: Error) => showToast(error.message, 'error'),
  });

  if (!isOwner) {
    return <Card><p className="text-sm text-txt-secondary">Управление Super Admin доступно только владельцу платформы.</p></Card>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-txt-primary">Управление Super Admin</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-txt-muted">
            Этот раздел доступен только PLATFORM_OWNER. Здесь создаются отдельные персональные аккаунты операторов,
            отзывается их доступ и выполняется восстановление пароля. Роль владельца нельзя назначить из интерфейса.
          </p>
        </div>
        <Button className="min-h-11" icon={<Plus size={16} />} onClick={() => setShowCreate(true)}>
          Добавить администратора
        </Button>
      </div>

      <div className="rounded-xl border border-dv-gold/20 bg-dv-gold/5 p-4">
        <div className="flex items-start gap-3">
          <Shield size={18} className="mt-0.5 shrink-0 text-dv-gold" />
          <div className="space-y-1 text-sm text-txt-secondary">
            <p className="font-semibold text-txt-primary">Правила привилегированного доступа</p>
            <p>Не делитесь учётными записями. Назначайте каждому администратору собственный рабочий email. При подозрении на компрометацию сначала отключите аккаунт: все его активные сессии будут отозваны.</p>
            <p>Включение обратно не восстанавливает старые сессии. Сотрудник должен пройти новый вход. Все эти операции записываются в аудит.</p>
          </div>
        </div>
      </div>

      {admins.isError && <QueryError what="список Super Admin" onRetry={() => admins.refetch()} />}
      <Card padding="none">
        <div className="flex items-center justify-between gap-3 border-b border-bdr-subtle p-4">
          <div>
            <h3 className="font-semibold text-txt-primary">Платформенные администраторы</h3>
            <p className="mt-1 text-xs text-txt-muted">Владелец платформы не отображается и не управляется из этого списка.</p>
          </div>
          <Button size="sm" variant="ghost" className="min-h-11" disabled={admins.isFetching} onClick={() => admins.refetch()}>
            <RefreshCw size={15} className={admins.isFetching ? 'animate-spin' : ''} />
            Обновить
          </Button>
        </div>
        {admins.isLoading ? (
          <div className="space-y-3 p-4"><div className="h-12 animate-pulse rounded-lg bg-surface-2" /><div className="h-12 animate-pulse rounded-lg bg-surface-2" /></div>
        ) : (admins.data || []).length === 0 ? (
          <div className="p-8 text-center">
            <Shield size={24} className="mx-auto text-txt-muted" />
            <p className="mt-2 text-sm font-medium text-txt-primary">Дополнительных Super Admin пока нет</p>
            <p className="mt-1 text-xs text-txt-muted">Для повседневной работы владельцу достаточно создать отдельные именные аккаунты оператора.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead><tr className="border-b border-bdr-subtle">
                {['Администратор', 'Рабочий email', 'Статус', 'Создан', 'Действия'].map(label => <th key={label} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-txt-muted">{label}</th>)}
              </tr></thead>
              <tbody>
                {(admins.data || []).map(admin => (
                  <tr key={admin.id} className="border-b border-bdr-subtle/60">
                    <td className="px-4 py-3">
                      <div className="font-medium text-sm text-txt-primary">{displayName(admin)}</div>
                      <div className="mt-0.5 font-mono text-xs text-txt-muted">{admin.id.slice(0, 8)}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-sm text-txt-secondary">{admin.email}</td>
                    <td className="px-4 py-3"><Badge variant={admin.isActive ? 'success' : 'warning'}>{admin.isActive ? 'Активен' : 'Отключён'}</Badge></td>
                    <td className="px-4 py-3 text-xs text-txt-muted">{new Date(admin.createdAt).toLocaleDateString('ru-RU')}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setPendingStatus(admin)}>
                          {admin.isActive ? <><UserX size={14} />Отключить</> : <><UserCheck size={14} />Включить</>}
                        </Button>
                        <Button size="icon-sm" variant="ghost" className="min-h-11" title="Сбросить пароль и завершить сессии" aria-label="Сбросить пароль" disabled={!admin.isActive || resetPassword.isPending} onClick={() => setPendingReset(admin)}>
                          <KeyRound size={15} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Добавить Super Admin" size="md">
        <form onSubmit={event => { event.preventDefault(); create.mutate(newAdmin); }} className="space-y-4">
          <label className="block text-sm font-medium text-txt-primary">Имя сотрудника
            <input required minLength={2} value={newAdmin.name} onChange={event => setNewAdmin({ ...newAdmin, name: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-2 px-3 text-sm" />
          </label>
          <label className="block text-sm font-medium text-txt-primary">Рабочий email
            <input required type="email" value={newAdmin.email} onChange={event => setNewAdmin({ ...newAdmin, email: event.target.value })} className="mt-1.5 min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-2 px-3 text-sm" />
          </label>
          <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs leading-5 text-txt-secondary">
            Создаётся только роль SUPERADMIN. Учётная запись владельца платформы здесь не создаётся и не изменяется. Временный пароль появится один раз после успешного создания.
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setShowCreate(false)}>Отмена</Button>
            <Button type="submit" className="min-h-11" loading={create.isPending}>Создать</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(oneTimePassword)} onClose={() => setOneTimePassword(null)} title="Одноразовый пароль администратора" size="md">
        <div className="space-y-4">
          <p className="text-sm text-txt-secondary">Аккаунт: <strong className="text-txt-primary">{passwordRecipient}</strong></p>
          <div className="rounded-lg border border-dv-gold/25 bg-dv-gold/5 p-4 text-center">
            <p className="text-xs text-txt-muted">Временный пароль — показывается только сейчас</p>
            <code className="mt-2 block break-all text-lg font-mono text-txt-primary">{oneTimePassword}</code>
          </div>
          <p className="text-xs leading-5 text-txt-muted">Передайте пароль сотруднику по отдельному защищённому каналу. Не отправляйте его в тикет, email-рассылку или общий чат. Обязательная смена пароля при первом входе ещё не реализована.</p>
          <Button className="min-h-11 w-full" onClick={() => setOneTimePassword(null)}>Пароль передан безопасно</Button>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(pendingStatus)}
        onClose={() => setPendingStatus(null)}
        onConfirm={() => { if (pendingStatus) status.mutate(pendingStatus); }}
        title={pendingStatus?.isActive ? 'Отключить Super Admin?' : 'Включить Super Admin?'}
        message={pendingStatus ? (pendingStatus.isActive
          ? `Учётная запись ${displayName(pendingStatus)} будет отключена, а все активные сессии отозваны. История аудита сохранится.`
          : `Учётная запись ${displayName(pendingStatus)} снова сможет входить после нового входа. Старые сессии не восстанавливаются.`) : ''}
        confirmLabel={pendingStatus?.isActive ? 'Отключить и отозвать сессии' : 'Включить'}
      />
      <ConfirmModal
        open={Boolean(pendingReset)}
        onClose={() => setPendingReset(null)}
        onConfirm={() => { if (pendingReset) resetPassword.mutate(pendingReset); }}
        title="Сбросить пароль Super Admin?"
        message={pendingReset ? `Будет создан новый временный пароль для ${displayName(pendingReset)}. Все активные сессии будут отозваны, после чего сотруднику потребуется войти заново. Старый пароль перестанет работать.` : ''}
        confirmLabel="Сбросить пароль и завершить сессии"
      />
    </div>
  );
}
