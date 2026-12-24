import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assertDestructiveResetAllowed,
  DESTRUCTIVE_RESET_CONFIRMATION,
} from './destructive-reset-policy.js';

const seedEntrypoint = readFileSync(new URL('../seed.ts', import.meta.url), 'utf8');
const backendPackage = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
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
      })).not.toThrow();
    },
  );

  it.each([undefined, '', 'yes', 'true', 'I_UNDERSTAND'])(
    'refuses %s as an incomplete confirmation',
    (confirmation) => {
      expect(() => assertDestructiveResetAllowed({
        nodeEnv: 'development',
        confirmation,
      })).toThrow('DENTVISION_ALLOW_DESTRUCTIVE_DB_RESET');
    },
  );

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
