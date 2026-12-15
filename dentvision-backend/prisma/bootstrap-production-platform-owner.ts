import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';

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

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true, isActive: true },
  });
  const password = process.env.PLATFORM_OWNER_PASSWORD;
  if (!existing && (!password || password.length < 16)) {
    throw new Error('[PLATFORM_OWNER] PLATFORM_OWNER_PASSWORD must contain at least 16 characters when creating a new owner.');
  }
  if (existing && !['SUPERADMIN', 'PLATFORM_OWNER'].includes(existing.role)) {
    throw new Error('[PLATFORM_OWNER] Configured account has an incompatible role; no account was changed.');
  }

  const anotherOwner = await prisma.user.findFirst({
    where: { role: 'PLATFORM_OWNER', ...(existing ? { id: { not: existing.id } } : {}) },
    select: { id: true, email: true },
  });
  if (anotherOwner) {
    throw new Error('[PLATFORM_OWNER] Another owner already exists. Resolve ownership explicitly before deployment.');
  }

  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: { role: 'PLATFORM_OWNER' },
        select: { id: true, email: true },
      })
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
  const superadminRole = await prisma.role.findUnique({
    where: { key: 'superadmin' },
    select: { id: true },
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

  if (superadminRole) {
    const persons = await prisma.person.findMany({ where: { userId: user.id }, select: { id: true } });
    await prisma.personRole.deleteMany({
      where: { personId: { in: persons.map(({ id }) => id) }, roleId: superadminRole.id, scopeKey: 'platform' },
    });
  }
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

  console.log(`[PLATFORM_OWNER] Owner identity ready: ${user.email}; existing password and account status preserved.`);
}

main()
  .catch((error) => {
    console.error('[PLATFORM_OWNER] Bootstrap failed:', error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
