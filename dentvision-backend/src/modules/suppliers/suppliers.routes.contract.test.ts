import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/suppliers/suppliers.routes.ts'),
  'utf8',
);

describe('supplier registration concurrency contract', () => {
  it('executes duplicate-registration advisory locks without deserializing void results', () => {
    const lockCount = (source.match(/\$executeRawUnsafe\(\s*'SELECT pg_advisory_xact_lock/g) || []).length;
    expect(lockCount).toBe(2);
    expect(source).not.toMatch(/\$queryRawUnsafe\(\s*'SELECT pg_advisory_xact_lock/);
    expect(source).toContain('supplier-register:${userId}:${normalizedName}');
    expect(source).toContain('supplier-register-bin:${input.bin}');
  });
});
