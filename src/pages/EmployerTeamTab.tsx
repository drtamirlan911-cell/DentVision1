import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Mail, ShieldCheck, Trash2, UserPlus, Users, X } from 'lucide-react';

import * as api from '@/utils/api';
import { Badge } from '@/components/ui/ds/Badge';
import { Button } from '@/components/ui/ds/Button';
import { Card, CardContent } from '@/components/ui/ds/Card';
import { Input } from '@/components/ui/ds/Input';
import { ListSkeleton } from '@/components/ui/ds/Skeleton';
import { useToast } from '@/components/ui/ds/Toast';
import { ConfirmModal } from '@/components/ui/ds/Modal';
import { MemberAccessDialog } from '@/components/team/MemberAccessDialog';

type EmployerRole = 'employer_owner' | 'employer_recruiter' | 'employer_viewer';
interface EmployerMember {
  personId: string;
  userId: string;
  fullName: string;
  email?: string | null;
  joinedAt?: string;
  role: EmployerRole;
  roleName?: string;
}
interface EmployerInvitation {
  id: string;
  code: string;
  role: EmployerRole;
  email?: string | null;
  expiresAt?: string | null;
}
const ROLE_LABEL: Record<EmployerRole, string> = {
  employer_owner: 'Владелец',
  employer_recruiter: 'Рекрутер',
  employer_viewer: 'Наблюдатель',
};
function listFrom<T>(value: any, key?: string): T[] {
  const candidate = key && value && typeof value === 'object' ? value[key] : value;
  if (Array.isArray(candidate)) return candidate as T[];
  if (candidate && typeof candidate === 'object' && Array.isArray(candidate.items)) return candidate.items as T[];
  return [];
}

export default function EmployerTeamTab({ organizationId }: { organizationId: string }) {
  const toast = useToast();
  const [members, setMembers] = useState<EmployerMember[]>([]);
  const [invitations, setInvitations] = useState<EmployerInvitation[]>([]);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'employer_recruiter' | 'employer_viewer'>('employer_recruiter');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [accessMember, setAccessMember] = useState<EmployerMember | null>(null);
  const [removeTarget, setRemoveTarget] = useState<EmployerMember | null>(null);
  const generation = useRef(0);

  const load = useCallback(async () => {
    const current = ++generation.current;
    if (!organizationId) {
      setMembers([]);
      setInvitations([]);
      setError('Не удалось определить активную организацию работодателя.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [memberResponse, invitationResponse] = await Promise.all([
        api.getEmployerOrganizationMembers(),
        api.getOrganizationInvitations(organizationId),
      ]);
      if (generation.current !== current) return;
      setMembers(listFrom<EmployerMember>(memberResponse, 'members'));
      setInvitations(listFrom<EmployerInvitation>(invitationResponse));
    } catch (cause) {
      if (generation.current !== current) return;
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить команду работодателя');
    } finally {
      if (generation.current === current) setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void load();
    return () => { generation.current += 1; };
  }, [load]);

  const inviteMember = async () => {
    if (!organizationId || saving) return;
    setSaving(true);
    try {
      const response = await api.createOrganizationInvitation({
        organizationId, role: inviteRole, email: email.trim() || undefined, expiresInDays: 7,
      });
      const created = (response?.data || response) as EmployerInvitation;
      setEmail('');
      if (created?.id && created?.code) {
        setInvitations((current) => [created, ...current.filter((row) => row.id !== created.id)]);
      } else await load();
      toast.success('Приглашение сотруднику работодателя создано');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Не удалось создать приглашение');
    } finally {
      setSaving(false);
    }
  };

  const revokeInvite = async (invitation: EmployerInvitation) => {
    if (busyId) return;
    setBusyId(invitation.id);
    try {
      await api.revokeOrganizationInvitation(invitation.id);
      setInvitations((current) => current.filter((row) => row.id !== invitation.id));
      toast.success('Приглашение отозвано');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Не удалось отозвать приглашение');
    } finally { setBusyId(null); }
  };

  const changeRole = async (member: EmployerMember, role: EmployerRole) => {
    if (busyId || member.role === 'employer_owner' || role === member.role) return;
    setBusyId(member.userId);
    try {
      await api.updateOrganizationMemberRole(member.userId, role);
      setMembers((current) => current.map((row) => row.userId === member.userId ? { ...row, role, roleName: ROLE_LABEL[role] } : row));
      toast.success('Роль сотрудника обновлена');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Не удалось изменить роль сотрудника');
    } finally { setBusyId(null); }
  };

  const removeMember = async () => {
    if (!removeTarget || busyId) return;
    setBusyId(removeTarget.userId);
    try {
      await api.removeOrganizationMember(removeTarget.userId);
      setMembers((current) => current.filter((row) => row.userId !== removeTarget.userId));
      toast.success('Сотрудник удалён из команды. Исторические записи сохранены.');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Не удалось удалить сотрудника');
    } finally {
      setBusyId(null);
      setRemoveTarget(null);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      toast.success('Код приглашения скопирован');
    } catch { toast.error('Не удалось скопировать код'); }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-dv-gold/10 text-dv-gold"><Users size={19} /></div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-txt-primary">Команда работодателя</h2>
              <p className="mt-1 text-sm text-txt-muted">Подключайте рекрутеров и наблюдателей. Доступ каждого сотрудника ограничен этой организацией.</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px_auto] sm:items-end">
            <Input label="Email сотрудника (необязательно)" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="recruiter@company.kz" />
            <label className="flex flex-col gap-1 text-xs font-medium text-txt-secondary">
              Роль
              <select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as 'employer_recruiter' | 'employer_viewer')} className="min-h-11 rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary">
                <option value="employer_recruiter">Рекрутер — управление наймом</option>
                <option value="employer_viewer">Наблюдатель — просмотр</option>
              </select>
            </label>
            <Button className="min-h-11" loading={saving} disabled={saving} onClick={() => void inviteMember()}><UserPlus size={15} /> Пригласить</Button>
          </div>
          <p className="text-xs text-txt-muted">Одноразовый код действует 7 дней, его можно отозвать. Роль владельца не назначается через приглашение.</p>
        </CardContent>
      </Card>

      {error && <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-sm text-error">{error}</p><Button size="sm" variant="secondary" onClick={() => void load()}>Повторить</Button>
      </CardContent></Card>}

      <Card>
        <CardContent className="p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div><h3 className="text-sm font-semibold text-txt-primary">Сотрудники</h3><p className="mt-1 text-xs text-txt-muted">{members.length} в команде</p></div>
            <Button size="sm" variant="secondary" className="min-h-10" disabled={loading} onClick={() => void load()}>Обновить</Button>
          </div>
          {loading ? <ListSkeleton count={3} /> : members.length === 0 ? (
            <div className="rounded-xl border border-dashed border-bdr-subtle px-4 py-8 text-center">
              <Users size={24} className="mx-auto text-txt-muted" /><p className="mt-2 text-sm font-medium text-txt-primary">Команда пока пуста</p>
              <p className="mt-1 text-xs text-txt-muted">Создайте приглашение, чтобы подключить первого сотрудника.</p>
            </div>
          ) : <ul className="divide-y divide-bdr-subtle">
            {members.map((member) => {
              const name = member.fullName?.trim() || member.email || 'Сотрудник';
              const owner = member.role === 'employer_owner';
              return <li key={member.userId} className="flex flex-wrap items-center gap-3 py-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-semibold text-txt-secondary">{name.slice(0,1).toUpperCase()}</div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-txt-primary">{name}</p>
                  {member.email && <p className="break-all text-xs text-txt-muted">{member.email}</p>}
                  {member.joinedAt && <p className="mt-1 text-xs text-txt-muted">В команде с {new Date(member.joinedAt).toLocaleDateString('ru-RU')}</p>}
                </div>
                <Badge variant={owner ? 'success' : 'outline'}>{ROLE_LABEL[member.role] || member.roleName || member.role}</Badge>
                {!owner && <>
                  <label className="sr-only" htmlFor={\`employer-role-\${member.userId}\`}>Роль сотрудника {name}</label>
                  <select id={\`employer-role-\${member.userId}\`} value={member.role} disabled={Boolean(busyId)} onChange={(event) => void changeRole(member, event.target.value as EmployerRole)} className="min-h-10 rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-xs text-txt-primary">
                    <option value="employer_recruiter">Рекрутер</option><option value="employer_viewer">Наблюдатель</option>
                  </select>
                  <Button size="xs" variant="secondary" className="min-h-10" onClick={() => setAccessMember(member)} aria-label={\`Настроить персональные права: \${name}\`}><ShieldCheck size={14} /> Права</Button>
                  <Button size="xs" variant="danger" className="min-h-10" disabled={Boolean(busyId)} loading={busyId === member.userId} onClick={() => setRemoveTarget(member)} aria-label={\`Удалить сотрудника: \${name}\`}><Trash2 size={14} /> Убрать</Button>
                </>}
              </li>;
            })}
          </ul>}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2"><Mail size={16} className="text-txt-muted" /><div><h3 className="text-sm font-semibold text-txt-primary">Ожидающие приглашения</h3><p className="mt-1 text-xs text-txt-muted">Коды, которые ещё не были использованы</p></div></div>
          {loading ? <ListSkeleton count={2} /> : invitations.length === 0 ? <p className="rounded-xl bg-surface-1 px-4 py-6 text-center text-sm text-txt-muted">Нет активных приглашений</p> : (
            <ul className="divide-y divide-bdr-subtle">{invitations.map((invitation) => <li key={invitation.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1"><code className="rounded-md bg-surface-2 px-2 py-1 font-mono text-sm tracking-wider text-txt-primary">{invitation.code}</code>
                <p className="mt-2 text-xs text-txt-muted">{invitation.email || 'Доступно по коду'} · {ROLE_LABEL[invitation.role] || invitation.role} · {invitation.expiresAt ? \`до \${new Date(invitation.expiresAt).toLocaleDateString('ru-RU')}\` : 'без срока'}</p>
              </div>
              <Button size="xs" variant="secondary" className="min-h-10" onClick={() => void copyCode(invitation.code)}>{copiedCode === invitation.code ? <Check size={14} /> : <Copy size={14} />}{copiedCode === invitation.code ? 'Скопировано' : 'Копировать'}</Button>
              <Button size="xs" variant="ghost" className="min-h-10" loading={busyId === invitation.id} disabled={Boolean(busyId)} onClick={() => void revokeInvite(invitation)} aria-label="Отозвать приглашение"><X size={14} /> Отозвать</Button>
            </li>)}</ul>
          )}
        </CardContent>
      </Card>
      <MemberAccessDialog open={Boolean(accessMember)} onClose={() => setAccessMember(null)} userId={accessMember?.userId || null} memberName={accessMember?.fullName || accessMember?.email || 'Сотрудник'} />
      <ConfirmModal open={Boolean(removeTarget)} onClose={() => setRemoveTarget(null)} onConfirm={() => void removeMember()} title="Убрать сотрудника из команды?" message={\`\${removeTarget?.fullName || removeTarget?.email || 'Сотрудник'} потеряет доступ к кабинету работодателя. Его профиль и исторические записи сохранятся.\`} confirmLabel="Да, убрать сотрудника" variant="danger" />
    </div>
  );
}
