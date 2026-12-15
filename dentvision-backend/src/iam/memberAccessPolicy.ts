export type MemberPermissionEffect = 'ALLOW' | 'DENY';
export interface ValidatedMemberPermissionOverride {
  permissionKey: string;
  effect: MemberPermissionEffect;
  reason: string | null;
  expiresAt: Date | null;
}
export type OverrideValidation =
  | { ok: true; overrides: ValidatedMemberPermissionOverride[] }
  | { ok: false; error: string };

const RESERVED_PERMISSION_KEYS = new Set(['academy.manage', 'compliance.manage', 'partner.manage']);
const SENSITIVE_PERMISSION_KEYS = new Set([
  'medical.manage', 'audit.read', 'backup.read', 'billing.delete', 'patients.delete', 'inventory.delete', 'staff.write',
]);
export const MEMBER_PERMISSION_OVERRIDE_LIMIT = 100;

export function isReservedMemberPermission(permissionKey: string): boolean {
  const key = String(permissionKey || '').trim().toLowerCase();
  return key === '*' || key.startsWith('admin.') || key.startsWith('platform.')
    || key.startsWith('security.') || RESERVED_PERMISSION_KEYS.has(key);
}

export function canGrantMemberPermission(permissionKey: string, actorPermissions: readonly string[]): boolean {
  const key = String(permissionKey || '').trim().toLowerCase();
  if (!key || isReservedMemberPermission(key)) return false;
  const actor = new Set(actorPermissions);
  const [domain, action] = key.split('.');
  const actionsSatisfyingRequired: Record<string, string[]> = {
    read: ['read', 'write', 'delete', 'manage'],
    write: ['write', 'delete', 'manage'],
    delete: ['delete', 'manage'],
    manage: ['manage'],
  };
  const hasGrant = actor.has('*') || (actionsSatisfyingRequired[action] || [action]).some(
    (candidate) => actor.has(`${domain}.${candidate}`),
  );
  if (!hasGrant) return false;
  const sensitive = SENSITIVE_PERMISSION_KEYS.has(key) || key.endsWith('.manage') || key.endsWith('.delete');
  return !sensitive || actor.has('*') || actor.has('staff.manage');
}

export function isProtectedOrganizationOwner(roleKeys: readonly string[]): boolean {
  return roleKeys.some((role) => {
    const key = String(role || '').trim().toLowerCase();
    return key === 'owner' || key === 'director' || key === 'org_owner'
      || key === 'academy_owner' || key === 'employer_owner' || key.endsWith('_owner');
  });
}

export function validateMemberPermissionOverrides(
  input: unknown,
  knownPermissionKeys: ReadonlySet<string>,
  actorPermissions: readonly string[],
  now = new Date(),
): OverrideValidation {
  if (!Array.isArray(input)) return { ok: false, error: 'Ожидается список персональных разрешений' };
  if (input.length > MEMBER_PERMISSION_OVERRIDE_LIMIT) return { ok: false, error: `Можно настроить не более ${MEMBER_PERMISSION_OVERRIDE_LIMIT} разрешений за раз` };
  const seen = new Set<string>();
  const overrides: ValidatedMemberPermissionOverride[] = [];
  for (const value of input) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'Некорректная запись разрешения' };
    const row = value as Record<string, unknown>;
    const permissionKey = String(row.permissionKey || '').trim().toLowerCase();
    const effect = String(row.effect || '').trim().toUpperCase();
    if (!permissionKey || !knownPermissionKeys.has(permissionKey) || isReservedMemberPermission(permissionKey)) {
      return { ok: false, error: `Разрешение «${permissionKey || 'не указано'}» нельзя назначить сотруднику` };
    }
    if (seen.has(permissionKey)) return { ok: false, error: `Разрешение «${permissionKey}» указано несколько раз` };
    seen.add(permissionKey);
    if (effect !== 'ALLOW' && effect !== 'DENY') return { ok: false, error: `Для «${permissionKey}» выбрано недопустимое действие` };
    if (effect === 'ALLOW' && !canGrantMemberPermission(permissionKey, actorPermissions)) {
      return { ok: false, error: `У вас нет права выдавать «${permissionKey}»` };
    }
    const reason = row.reason == null ? null : String(row.reason).trim();
    if (reason && reason.length > 300) return { ok: false, error: 'Комментарий к разрешению не должен превышать 300 символов' };
    let expiresAt: Date | null = null;
    if (row.expiresAt != null && String(row.expiresAt).trim() !== '') {
      const parsed = new Date(String(row.expiresAt));
      if (!Number.isFinite(parsed.getTime()) || parsed <= now) return { ok: false, error: `Срок действия «${permissionKey}» должен быть датой в будущем` };
      expiresAt = parsed;
    }
    overrides.push({ permissionKey, effect: effect as MemberPermissionEffect, reason: reason || null, expiresAt });
  }
  return { ok: true, overrides };
}
