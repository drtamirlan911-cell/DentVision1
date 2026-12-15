import prisma from './prisma.js';
import { permissionsForRole } from './permissions.js';

export interface ResolvedPermissionPolicy {
  permissions: string[];
  denied: string[];
}

const ACTIONS_SATISFYING: Record<string, string[]> = {
  read: ['read', 'write', 'delete', 'manage'],
  write: ['write', 'delete', 'manage'],
  delete: ['delete', 'manage'],
  manage: ['manage'],
};

function permissionKeysBlockedBy(permissionKey: string): string[] {
  const [domain, action, extra] = permissionKey.split('.');
  if (!domain || !action || extra) return [permissionKey];
  return (ACTIONS_SATISFYING[action] || [action]).map((candidate) => `${domain}.${candidate}`);
}

/**
 * Resolve one user's permissions in one access context.
 * The organization role is the baseline; personal ALLOW/DENY exceptions are
 * overlaid only inside that organization. A DENY removes higher actions which
 * could otherwise satisfy it through the standard permission ladder.
 */
export async function resolveUserPermissionPolicy(
  userId: string,
  scopeId?: string | null,
  fallbackRole?: string | null,
): Promise<ResolvedPermissionPolicy> {
  let baselineRole = fallbackRole || null;
  if (!baselineRole && !scopeId) {
    try {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
      baselineRole = user?.role || null;
    } catch {
      // Unscoped compatibility reads may fall back to the database role graph.
    }
  }

  const roleBaseline = baselineRole
    ? permissionsForRole(String(baselineRole).toUpperCase())
    : [];

  // Platform support is intentionally ticket-only. Do not merge any legacy
  // platform PersonRole grants into the SUPPORT account, even if an older seed
  // left patient/billing/BI permissions attached to its database role.
  if (!scopeId && String(baselineRole || '').toUpperCase() === 'SUPPORT') {
    return { permissions: roleBaseline, denied: [] };
  }

  // Platform ownership is a global governance identity. Users may also have
  // historical Person rows in clinics, labs, diagnostics, suppliers or Academy.
  // Never merge those tenant/partner grants into the global owner permission
  // set; scoped organization requests continue through the normal resolver.
  if (!scopeId && String(baselineRole || '').toUpperCase() === 'PLATFORM_OWNER') {
    return { permissions: roleBaseline, denied: [] };
  }

  let person: any = null;
  try {
    person = await prisma.person.findFirst({
      where: scopeId ? { userId, organizationId: scopeId } : { userId },
      include: {
        personRoles: {
          include: { role: { include: { permissions: { include: { permission: true } } } } },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  } catch (error) {
    // A scoped request cannot fall back to a broad role when membership or
    // personal DENY policy is unavailable.
    if (scopeId) throw error;
  }

  if (person) {
    const permissions = new Set<string>(roleBaseline);
    for (const personRole of person.personRoles || []) {
      if (scopeId && (personRole.scopeType !== 'organization' || personRole.scopeId !== scopeId)) continue;
      for (const rolePermission of personRole.role?.permissions || []) {
        if (rolePermission.permission?.key) permissions.add(rolePermission.permission.key);
      }
    }

    const denied = new Set<string>();
    if (scopeId) {
      // A failure to read the override table propagates; silently dropping a
      // denial would restore broader permissions inherited from the role.
      const overrides = await prisma.personPermissionOverride.findMany({
        where: {
          personId: person.id,
          scopeType: 'organization',
          scopeId,
          scopeKey: `organization:${scopeId}`,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        include: { permission: { select: { key: true } } },
      });
      const allows: string[] = [];
      const denials: string[] = [];
      for (const override of overrides || []) {
        const key = String(override.permission?.key || '');
        if (!key) continue;
        if (String(override.effect).toUpperCase() === 'DENY') denials.push(key);
        else if (String(override.effect).toUpperCase() === 'ALLOW') allows.push(key);
      }
      for (const key of allows) permissions.add(key);
      // Denials are applied last so a narrower DENY wins over any higher ALLOW.
      for (const key of denials) {
        for (const blockedKey of permissionKeysBlockedBy(key)) {
          permissions.delete(blockedKey);
          denied.add(blockedKey);
        }
      }
    }

    if (permissions.size > 0 || denied.size > 0) {
      return { permissions: Array.from(permissions), denied: Array.from(denied) };
    }
  }

  // Never infer a partner's permissions from the platform-wide/legacy UserRole.
  // Only a caller that already resolved a clinic role may supply a scoped fallback.
  if (scopeId) return { permissions: roleBaseline, denied: [] };

  if (!baselineRole) {
    try {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
      return {
        permissions: permissionsForRole(user?.role ? String(user.role).toUpperCase() : user?.role),
        denied: [],
      };
    } catch {
      return { permissions: roleBaseline, denied: [] };
    }
  }

  return { permissions: roleBaseline, denied: [] };
}

/** Backward-compatible list API; authorization middleware uses the full policy. */
export async function resolveUserPermissions(
  userId: string,
  scopeId?: string | null,
  fallbackRole?: string | null,
): Promise<string[]> {
  return (await resolveUserPermissionPolicy(userId, scopeId, fallbackRole)).permissions;
}
