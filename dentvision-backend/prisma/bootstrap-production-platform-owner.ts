import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV !== 'production') {
    console.log('[PLATFORM_OWNER] Skipping production platform-owner bootstrap outside production.');
    return;
  }

  const rawEmail = process.env.PLATFORM_OWNER_EMAIL;
  const password = process.env.PLATFORM_OWNER_PASSWORD;

  // This bootstrap is opt-in. Production can run without silently minting an
  // owner account from a predictable default address or shared password.
  if (!rawEmail && !password) {
    console.log('[PLATFORM_OWNER] Not configured; no platform-owner account was created.');
    return;
  }
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || !password) {
    throw new Error('[PLATFORM_OWNER] Set both PLATFORM_OWNER_EMAIL and PLATFORM_OWNER_PASSWORD.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('[PLATFORM_OWNER] PLATFORM_OWNER_EMAIL must be a valid email address.');
  }
  if (password.length < 16) {
    throw new Error('[PLATFORM_OWNER] PLATFORM_OWNER_PASSWORD must contain at least 16 characters.');
  }

  const existingOwner = await prisma.user.findFirst({
    where: { role: 'PLATFORM_OWNER' },
    select: { id: true, email: true, isActive: true },
  });
  if (existingOwner && existingOwner.email !== email) {
    throw new Error('[PLATFORM_OWNER] A platform-owner identity already exists. Use the approved account-recovery process; bootstrap never creates a second owner.');
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true, isActive: true },
  });
  if (existing) {
    if (existing.role !== 'PLATFORM_OWNER') {
      throw new Error('[PLATFORM_OWNER] The configured email already belongs to another role. Bootstrap will not promote an existing account.');
    }
    // Never reset a privileged password or reactivate a deliberately disabled
    // account on every deployment.
    console.log(`[PLATFORM_OWNER] Existing owner preserved: ${email} (active=${existing.isActive}). Password/status unchanged.`);
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const owner = await prisma.user.create({
    data: {
      id: randomUUID(),
      email,
      password: passwordHash,
      firstName: (process.env.PLATFORM_OWNER_FIRST_NAME || 'Platform').trim(),
      lastName: (process.env.PLATFORM_OWNER_LAST_NAME || 'Owner').trim(),
      role: 'PLATFORM_OWNER',
      isActive: true,
    },
    select: { id: true, email: true },
  });

  console.log(`[PLATFORM_OWNER] Created the first platform-owner identity: ${owner.email}. Credentials are not logged.`);
}

main()
  .catch((error) => {
    console.error('[PLATFORM_OWNER] Bootstrap failed:', error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
