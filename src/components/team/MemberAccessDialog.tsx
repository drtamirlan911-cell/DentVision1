import { useEffect, useMemo, useState } from 'react';
import { LockKeyhole, Save, ShieldCheck } from 'lucide-react';

import * as api from '@/utils/api';
import { Modal } from '@/components/ui/ds/Modal';
import { iamPermissionSatisfies } from '@/iam/resolver';
import { Button } from '@/components/ui/ds/Button';

type Effect = 'INHERIT' | 'ALLOW' | 'DENY';
interface AccessPermission { key: string; name: string; description?: string | null; domain: string; canGrant: boolean }
interface MemberAccessData {
  userId: string;
  fullName?: string;
  roles: Array<{ key: string; name: string }>;
  effectivePermissions: string[];
  overrides: Array<{ permissionKey: string; effect: 'ALLOW' | 'DENY'; reason?: string | null; expiresAt?: string | null }>;
  availablePermissions: AccessPermission[];
  readOnly: boolean;
  note?: string;
}
interface MemberAccessDialogProps { open: boolean; onClose: () => void; userId: string | null; memberName: string }

const DOMAIN_LABELS: Record<string, string> = {
  patients: 'Пациенты', appointments: 'Записи и расписание', medical: 'Медицинские данные',
  billing: 'Финансы', inventory: 'Склад и материалы', lab: 'Лаборатория',
  diagnostics: 'Диагностика', files: 'Файлы и документы', staff: 'Команда',
  settings: 'Настройки', analytics: 'Аналитика', audit: 'Журнал действий',
  backup: 'Резервные копии', shop: 'Магазин и каталог', orders: 'Заказы и доставка',
  academy: 'Обучение', community: 'Сообщество', dashboard: 'Рабочая панель',
  jobs: 'Вакансии', profile: 'Профиль',
};

const PERMISSION_PRESENTATION: Record<string, { name: string; description: string }> = {
  'shop.write': {
    name: 'Изменение каталога',
    description: 'Создание, редактирование и удаление товаров и управление собственным ассортиментом.',
  },
  'orders.read': {
    name: 'Просмотр заказов',
    description: 'Просмотр состава заказов, клиники-покупателя, данных получателя и адреса доставки.',
  },
  'orders.manage': {
    name: 'Управление заказами и доставкой',
    description: 'Смена статусов, оформление отгрузок, подтверждение вручения и ответы на претензии.',
  },
};

function toLocalDateTime(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function unwrap<T>(response: any): T {
  if (response?.data?.data) return response.data.data as T;
  if (response?.data) return response.data as T;
  return response as T;
}

export function MemberAccessDialog({ open, onClose, userId, memberName }: MemberAccessDialogProps) {
  const [access, setAccess] = useState<MemberAccessData | null>(null);
  const [effects, setEffects] = useState<Record<string, Effect>>({});
  const [expiries, setExpiries] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    if (!open || !userId) {
      setAccess(null);
      setEffects({});
      setExpiries({});
      setReasons({});
      setError('');
      return () => { active = false; };
    }
    setLoading(true);
    setError('');
    api.getOrganizationMemberAccess(userId)
      .then((response) => {
        if (!active) return;
        const payload = unwrap<MemberAccessData>(response);
        setAccess(payload);
        const now = Date.now();
        const activeOverrides = (payload.overrides || [])
          .filter((item) => !item.expiresAt || new Date(item.expiresAt).getTime() > now);
        setEffects(Object.fromEntries(activeOverrides.map((item) => [item.permissionKey, item.effect])));
      setReasons(Object.fromEntries(activeOverrides.map((item) => [item.permissionKey, item.reason || ''])));
        setReasons(Object.fromEntries(activeOverrides.map((item) => [item.permissionKey, item.reason || ''])));
        setExpiries(Object.fromEntries(activeOverrides
          .filter((item) => item.expiresAt)
          .map((item) => [item.permissionKey, toLocalDateTime(item.expiresAt)])));
      })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Не удалось загрузить права сотрудника'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, userId]);

  const permissions = useMemo(() => {
    const rows = access?.availablePermissions || [];
    const query = search.trim().toLocaleLowerCase('ru');
    return rows.filter((item) => !query
      || item.key.toLocaleLowerCase('ru').includes(query)
      || item.name.toLocaleLowerCase('ru').includes(query)
      || (item.description || '').toLocaleLowerCase('ru').includes(query));
  }, [access, search]);

  const groups = useMemo(() => permissions.reduce<Record<string, AccessPermission[]>>((result, item) => {
    (result[item.domain] ||= []).push(item);
    return result;
  }, {}), [permissions]);

  const save = async () => {
    if (!userId || !access || access.readOnly || saving) return;
    setSaving(true);
    setError('');
    try {
      const now = Date.now();
      const existing = new Map((access.overrides || [])
        .filter((item) => !item.expiresAt || new Date(item.expiresAt).getTime() > now)
        .map((item) => [item.permissionKey, item]));
      const overrides = Object.entries(effects)
        .filter(([, effect]) => effect !== 'INHERIT')
        .map(([permissionKey, effect]) => {
          const previous = existing.get(permissionKey);
          return {
            permissionKey,
            effect: effect as 'ALLOW' | 'DENY',
            reason: Object.prototype.hasOwnProperty.call(reasons, permissionKey)
              ? (reasons[permissionKey].trim() || null)
              : (previous?.reason || null),
            expiresAt: expiries[permissionKey] ? new Date(expiries[permissionKey]).toISOString() : null,
          };
        });
      const response = await api.saveOrganizationMemberAccess(userId, overrides);
      const payload = unwrap<MemberAccessData>(response);
      setAccess(payload);
      const savedAt = Date.now();
      const activeOverrides = (payload.overrides || [])
        .filter((item) => !item.expiresAt || new Date(item.expiresAt).getTime() > savedAt);
      setEffects(Object.fromEntries(activeOverrides.map((item) => [item.permissionKey, item.effect])));
      setExpiries(Object.fromEntries(activeOverrides
        .filter((item) => item.expiresAt)
        .map((item) => [item.permissionKey, toLocalDateTime(item.expiresAt)])));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить права сотрудника');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Персональные права сотрудника" description={memberName || access?.fullName || 'Сотрудник'} size="full">
      <div className="space-y-4">
        <div className="rounded-xl border border-bdr-subtle bg-surface-2/50 p-3">
          <div className="flex items-start gap-2">
            <ShieldCheck size={18} className="mt-0.5 shrink-0 text-dv-gold" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-txt-primary">Должность задаёт базовые права. Здесь настраиваются исключения для конкретного сотрудника.</p>
              <p className="mt-1 text-xs text-txt-muted">«Наследовать» использует роль, «Разрешить» добавляет отдельное право, «Запретить» снимает его даже при наличии в роли.</p>
            </div>
          </div>
          {access?.roles?.length ? <p className="mt-2 text-xs text-txt-muted">Роль: {access.roles.map((role) => role.name).join(', ')}</p> : null}
          <p className="mt-2 text-xs text-txt-muted">{access?.note || 'Филиалы и назначенные задачи ограничиваются отдельно.'}</p>
        </div>

        {loading ? <div className="py-10 text-center text-sm text-txt-muted">Загрузка матрицы доступа…</div>
          : error && !access ? <div className="rounded-lg border border-error/30 bg-error/5 p-3 text-sm text-error">{error}</div>
          : access ? (
            <>
              <input value={search} onChange={(event) => setSearch(event.target.value)}
                placeholder="Найти разрешение: пациенты, финансы, склад…" aria-label="Поиск разрешения"
                className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary outline-none focus:ring-2 focus:ring-dv-gold/40" />
              <div className="max-h-[52dvh] space-y-4 overflow-y-auto pr-1">
                {Object.entries(groups).map(([domain, rows]) => (
                  <section key={domain} className="rounded-xl border border-bdr-subtle">
                    <div className="border-b border-bdr-subtle bg-surface-2/50 px-3 py-2">
                      <h3 className="text-sm font-semibold text-txt-primary">{DOMAIN_LABELS[domain] || domain}</h3>
                    </div>
                    <div className="divide-y divide-bdr-subtle">
                      {rows.map((permission) => {
                        const effect = effects[permission.key] || 'INHERIT';
                        const active = effect === 'ALLOW' || (effect === 'INHERIT' && iamPermissionSatisfies(access.effectivePermissions, permission.key));
                        const locked = access.readOnly;
                        const presentation = PERMISSION_PRESENTATION[permission.key];
                        const permissionName = presentation?.name || permission.name;
                        const permissionDescription = presentation?.description || permission.description || permission.key;
                        return (
                          <div key={permission.key} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-medium text-txt-primary">{permissionName}</p>
                                <span className={active ? 'rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-medium text-success' : 'rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-txt-muted'}>
                                  {active ? 'Доступ есть' : 'Доступа нет'}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] text-txt-muted">{permissionDescription}</p>
                              <p className="mt-1 font-mono text-[10px] text-txt-muted/80">{permission.key}</p>
                            </div>
                            <select aria-label={`Права: ${permissionName}`} value={effect} disabled={locked}
                              onChange={(event) => setEffects((current) => ({ ...current, [permission.key]: event.target.value as Effect }))}
                              className="min-h-11 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary disabled:opacity-50 sm:w-44">
                              <option value="INHERIT">Наследовать роль</option>
                              <option value="ALLOW" disabled={!permission.canGrant && effect !== 'ALLOW'}>Разрешить отдельно</option>
                              <option value="DENY">Запретить отдельно</option>
                            </select>
                            {effect !== 'INHERIT' && (
                              <label className="flex w-full flex-col gap-1 text-[11px] text-txt-muted sm:w-56">
                                Причина / комментарий
                                <textarea
                                  value={reasons[permission.key] || ''}
                                  maxLength={300}
                                  rows={2}
                                  disabled={locked}
                                  onChange={(event) => setReasons((current) => ({ ...current, [permission.key]: event.target.value }))}
                                  placeholder="Зачем сотруднику выдано или ограничено это право?"
                                  className="min-h-11 rounded-lg border border-bdr-subtle bg-surface-1 px-2 py-2 text-xs text-txt-primary disabled:opacity-50"
                                />
                                <span>До 300 символов; комментарий попадёт в журнал доступа.</span>
                              </label>
                            )}
                            {effect !== 'INHERIT' && (
                              <label className="flex w-full flex-col gap-1 text-[11px] text-txt-muted sm:w-48">
                                Действует до
                                <input
                                  type="datetime-local"
                                  value={expiries[permission.key] || ''}
                                  min={toLocalDateTime(new Date().toISOString())}
                                  disabled={access.readOnly}
                                  onChange={(event) => setExpiries((current) => ({ ...current, [permission.key]: event.target.value }))}
                                  className="min-h-11 rounded-lg border border-bdr-subtle bg-surface-1 px-2 text-xs text-txt-primary"
                                />
                                <span>Пусто — без срока</span>
                              </label>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
                {permissions.length === 0 && <p className="py-6 text-center text-sm text-txt-muted">Разрешения не найдены.</p>}
              </div>
              {access.readOnly && <p className="rounded-lg bg-surface-2 p-3 text-sm text-txt-muted"><LockKeyhole size={15} className="mr-2 inline" /> Права владельца защищены и не редактируются из карточки сотрудника.</p>}
              {error && <p className="text-sm text-error">{error}</p>}
              <div className="flex flex-col-reverse gap-2 border-t border-bdr-subtle pt-3 sm:flex-row sm:justify-end">
                <Button variant="ghost" className="min-h-11" onClick={onClose}>Закрыть</Button>
                {!access.readOnly && <Button className="min-h-11" loading={saving} disabled={saving} onClick={() => void save()}><Save size={15} /> Сохранить права</Button>}
              </div>
            </>
          ) : <p className="py-8 text-center text-sm text-txt-muted">Нет данных для настройки доступа.</p>}
      </div>
    </Modal>
  );
}
export default MemberAccessDialog;
