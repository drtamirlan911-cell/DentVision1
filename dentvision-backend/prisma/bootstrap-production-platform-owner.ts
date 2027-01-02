import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { resolvePlatformOwnerBootstrapDecision } from './lib/platform-owner-bootstrap-policy.js';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV !== 'production') {
    console.log('[PLATFORM_OWNER] Skipping production platform-owner bootstrap outside production.');
    return;
  }

  const email = String(process.env.PLATFORM_OWNER_EMAIL || '').trim().toLowerCase();
  if (!email) {
    console.log('[PLATFORM_OWNER] Not configured; no platform-owner account was changed.');
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('[PLATFORM_OWNER] PLATFORM_OWNER_EMAIL must be a valid email address.');
  }

  // Startup may create a new, dedicated owner identity or reuse an already
  // provisioned PLATFORM_OWNER. It must never convert SUPERADMIN (or any
  // tenant user), reactivate a disabled account, or remove a Super Admin role.
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true, isActive: true },
  });

  const superadminRole = await prisma.role.findUnique({
    where: { key: 'superadmin' },
    select: { id: true },
  });
  const existingPersonIds = existing
    ? await prisma.person.findMany({ where: { userId: existing.id }, select: { id: true } })
    : [];
  const hasPlatformSuperadminBinding = Boolean(
    superadminRole
      && existingPersonIds.length
      && await prisma.personRole.findFirst({
        where: {
          personId: { in: existingPersonIds.map(({ id }) => id) },
          roleId: superadminRole.id,
          scopeKey: 'platform',
        },
        select: { id: true },
      }),
  );

  const anotherOwner = await prisma.user.findFirst({
    where: { role: 'PLATFORM_OWNER', ...(existing ? { id: { not: existing.id } } : {}) },
    select: { id: true },
  });

  const decision = resolvePlatformOwnerBootstrapDecision({
    existingUserRole: existing?.role ?? null,
    existingUserIsActive: existing?.isActive ?? null,
    hasPlatformSuperadminBinding,
    anotherOwnerExists: Boolean(anotherOwner),
  });

  if (decision.action === 'skip') {
    console.error('[PLATFORM_OWNER] Bootstrap skipped without changing any account or role: ' + decision.reason);
    return;
  }

  const password = process.env.PLATFORM_OWNER_PASSWORD;
  if (decision.action === 'create' && (!password || password.length < 16)) {
    throw new Error('[PLATFORM_OWNER] PLATFORM_OWNER_PASSWORD must contain at least 16 characters when creating a new owner.');
  }

  const user = decision.action === 'reuse'
    ? { id: existing!.id, email }
    : await prisma.user.create({
        data: {
          id: randomUUID(),
          email,
          password: await bcrypt.hash(password!, 12),
          firstName: (process.env.PLATFORM_OWNER_FIRST_NAME || 'Platform').trim(),
          lastName: (process.env.PLATFORM_OWNER_LAST_NAME || 'Owner').trim(),
          role: 'PLATFORM_OWNER',
          isActive: true,
        },
        select: { id: true, email: true },
      });

  const ownerRole = await prisma.role.upsert({
    where: { key: 'platform_owner' },
    update: { name: 'Владелец платформы', description: 'Единственный владелец платформы DentVision', isSystem: true },
    create: {
      id: randomUUID(),
      key: 'platform_owner',
      name: 'Владелец платформы',
      description: 'Единственный владелец платформы DentVision',
      isSystem: true,
    },
    select: { id: true },
  });

  // The owner must not inherit the Super Admin operator permission graph.
  // Keep only the platform aggregate and platform-audit keys that exist in the
  // permission catalogue; the rest of the owner's narrow matrix is resolved
  // from ROLE_PERMISSIONS in src/lib/permissions.ts.
  const ownerPermissionKeys = ['admin.read', 'audit.read'];
  const ownerPermissions = await prisma.permission.findMany({
    where: { key: { in: ownerPermissionKeys } },
    select: { id: true, key: true },
  });
  if (ownerPermissions.length !== ownerPermissionKeys.length) {
    throw new Error('[PLATFORM_OWNER] The platform-owner permission catalogue is incomplete.');
  }
  await prisma.rolePermission.deleteMany({ where: { roleId: ownerRole.id } });
  await prisma.rolePermission.createMany({
    data: ownerPermissions.map(({ id }) => ({ roleId: ownerRole.id, permissionId: id })),
    skipDuplicates: true,
  });

  const person = await prisma.person.findFirst({
    where: { userId: user.id, organizationId: null, email },
    select: { id: true },
  }) || await prisma.person.create({
    data: {
      id: randomUUID(),
      fullName: [process.env.PLATFORM_OWNER_FIRST_NAME || 'Tamirlan', process.env.PLATFORM_OWNER_LAST_NAME || 'Narimanuly'].join(' ').trim(),
      personType: 'PLATFORM_ADMIN',
      userId: user.id,
      email,
    },
    select: { id: true },
  });

  await prisma.personRole.upsert({
    where: { personId_roleId_scopeKey: { personId: person.id, roleId: ownerRole.id, scopeKey: 'platform' } },
    update: { scopeType: 'platform', scopeId: null },
    create: {
      id: randomUUID(),
      personId: person.id,
      roleId: ownerRole.id,
      scopeType: 'platform',
      scopeId: null,
      scopeKey: 'platform',
    },
  });

  console.log('[PLATFORM_OWNER] Dedicated owner identity ready: ' + user.email + '; Super Admin identities and assignments were not changed.');
}

main()
  .catch((error) => {
    console.error('[PLATFORM_OWNER] Bootstrap failed:', error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
