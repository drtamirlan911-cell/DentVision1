import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertDestructiveResetAllowed,
  DESTRUCTIVE_RESET_CONFIRMATION,
} from './destructive-reset-policy.js';

const LOCAL_TEST_DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/dentvision_test';

const seedEntrypoint = readFileSync(resolve(process.cwd(), 'dentvision-backend/prisma/seed.ts'), 'utf8');
const backendPackage = JSON.parse(
  readFileSync(resolve(process.cwd(), 'dentvision-backend/package.json'), 'utf8'),
) as {
  scripts: Record<string, string>;
  prisma?: { seed?: string };
};

describe('destructive database reset policy', () => {
  it.each(['production', 'Production', ' PRODUCTION '])(
    'permanently refuses %s even with the explicit confirmation',
    (nodeEnv) => {
      expect(() => assertDestructiveResetAllowed({
        nodeEnv,
        confirmation: DESTRUCTIVE_RESET_CONFIRMATION,
      })).toThrow('permanently disabled in production');
    },
  );

  it.each([undefined, '', 'staging', 'preview', 'local', 'ci'])(
    'fails closed when NODE_ENV is %s',
    (nodeEnv) => {
      expect(() => assertDestructiveResetAllowed({
        nodeEnv,
        confirmation: DESTRUCTIVE_RESET_CONFIRMATION,
      })).toThrow('requires NODE_ENV=development or NODE_ENV=test');
    },
  );

  it.each(['development', 'test'])(
    'allows %s only when the separate confirmation matches exactly',
    (nodeEnv) => {
      expect(() => assertDestructiveResetAllowed({
        nodeEnv,
        confirmation: DESTRUCTIVE_RESET_CONFIRMATION,
        databaseUrl: LOCAL_TEST_DATABASE_URL,
      })).not.toThrow();
    },
  );

  it.each([undefined, '', 'yes', 'true', 'I_UNDERSTAND'])(
    'refuses %s as an incomplete confirmation',
    (confirmation) => {
      expect(() => assertDestructiveResetAllowed({
        nodeEnv: 'development',
        confirmation,
        databaseUrl: LOCAL_TEST_DATABASE_URL,
      })).toThrow('DENTVISION_ALLOW_DESTRUCTIVE_DB_RESET');
    },
  );


  it.each([
    undefined,
    '',
    'not-a-url',
    'postgresql://test:test@db.example.com:5432/dentvision_test',
    'postgresql://test:test@ep-example.neon.tech:5432/dentvision',
  ])('refuses missing, malformed or remote database target %s', (databaseUrl) => {
    expect(() => assertDestructiveResetAllowed({
      nodeEnv: 'development',
      confirmation: DESTRUCTIVE_RESET_CONFIRMATION,
      databaseUrl,
    })).toThrow(/local PostgreSQL DATABASE_URL|remote database hosts are denied/);
  });

  it.each([
    'postgresql://test:test@localhost:5432/dentvision_dev',
    'postgresql://test:test@127.0.0.1:5432/dentvision_test',
    'postgresql://test:test@[::1]:5432/dentvision_test',
  ])('allows loopback PostgreSQL target %s with explicit confirmation', (databaseUrl) => {
    expect(() => assertDestructiveResetAllowed({
      nodeEnv: 'development',
      confirmation: DESTRUCTIVE_RESET_CONFIRMATION,
      databaseUrl,
    })).not.toThrow();
  });

  it('checks the policy before Prisma is constructed or application data is wiped', () => {
    const policyCall = seedEntrypoint.indexOf('assertDestructiveResetAllowed({');
    const prismaConstruction = seedEntrypoint.indexOf('new PrismaClient()');
    const wipeCall = seedEntrypoint.indexOf('await wipeApplicationData(prisma)');

    expect(policyCall).toBeGreaterThanOrEqual(0);
    expect(prismaConstruction).toBeGreaterThan(policyCall);
    expect(wipeCall).toBeGreaterThan(prismaConstruction);
  });

  it('keeps every destructive CLI and Prisma seed alias behind the guarded entrypoint', () => {
    expect(backendPackage.scripts['db:reset']).toBe('tsx prisma/seed.ts');
    expect(backendPackage.scripts['db:seed']).toBe('tsx prisma/seed.ts');
    expect(backendPackage.prisma?.seed).toBe('tsx prisma/seed.ts');
  });
});
