import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/legal/legal.service.ts'),
  'utf8',
);

describe('legal document variable substitution contract', () => {
  it('keeps unknown and empty contract values visible as unresolved placeholders', () => {
    expect(source).toContain("String(val).trim() !== ''");
    expect(source).toContain('`{{${name}}}`');
    expect(source).not.toContain(": '—';");
  });

  it('fills generated document identifiers before draft snapshot creation', () => {
    expect(source).toContain('auto: docNumber');
    expect(source).toContain('ContractNumber: docNumber');
    expect(source).toContain('DocumentNumber: docNumber');
  });
});
