import { describe, expect, it } from 'vitest';
import {
  buildRlsInventoryReport,
  classifyScope,
  type RlsInventoryRow,
} from './rlsInventory.js';

const row = (overrides: Partial<RlsInventoryRow> = {}): RlsInventoryRow => ({
  tableName: 'example',
  ownerRole: 'neondb_owner',
  rowLevelSecurityEnabled: false,
  forceRowLevelSecurity: false,
  policyCount: 0,
  columns: [],
  foreignKeys: [],
  ...overrides,
});

describe('RLS ownership inventory classification', () => {
  it('recognizes direct organization and clinic key candidates without declaring a policy', () => {
    const result = classifyScope(row({
      columns: [
        { name: 'organization_id', dataType: 'text' },
        { name: 'clinicId', dataType: 'text' },
      ],
    }));

    expect(result.classification).toBe('DIRECT_TENANT_KEY_CANDIDATE');
    expect(result.candidateColumns).toEqual(['organization_id', 'clinicId']);
    expect(result.reviewRequired).toBe(true);
  });

  it('requires both discriminator and identifier for polymorphic scope candidates', () => {
    const result = classifyScope(row({
      columns: [
        { name: 'scopeType', dataType: 'text' },
        { name: 'scopeId', dataType: 'text' },
      ],
    }));

    expect(result.classification).toBe('POLYMORPHIC_SCOPE_CANDIDATE');
    expect(result.candidateColumns).toEqual(['scopeType', 'scopeId']);
  });

  it('does not mistake user ownership for organization isolation', () => {
    const result = classifyScope(row({
      columns: [{ name: 'userId', dataType: 'text' }],
    }));

    expect(result.classification).toBe('USER_OWNED_REVIEW');
    expect(result.candidateColumns).toEqual(['userId']);
  });

  it('marks patient children for inherited clinical scope review', () => {
    const result = classifyScope(row({
      columns: [{ name: 'patient_id', dataType: 'text' }],
    }));

    expect(result.classification).toBe('PATIENT_CHILD_REVIEW');
  });

  it('uses foreign keys only as an inherited-scope review hint', () => {
    const result = classifyScope(row({
      columns: [{ name: 'sessionId', dataType: 'text' }],
      foreignKeys: [{
        name: 'message_session_fkey',
        columns: ['sessionId'],
        referencedTable: 'ai_sessions',
        referencedColumns: ['id'],
      }],
    }));

    expect(result.classification).toBe('INHERITED_SCOPE_REVIEW');
    expect(result.reviewRequired).toBe(true);
  });

  it('does not silently classify tables without scope metadata as global-safe', () => {
    const result = classifyScope(row());

    expect(result.classification).toBe('NO_SCOPE_METADATA_REVIEW');
    expect(result.reviewRequired).toBe(true);
  });

  it('reports RLS and policy coverage without claiming tenant protection', () => {
    const report = buildRlsInventoryReport([
      row({ tableName: 'patients', columns: [{ name: 'clinicId', dataType: 'text' }] }),
      row({ tableName: 'users', columns: [{ name: 'email', dataType: 'text' }] }),
    ]);

    expect(report.summary).toMatchObject({
      tableCount: 2,
      rlsEnabledCount: 0,
      forceRlsCount: 0,
      policyCount: 0,
      distinctOwnerRoles: 1,
      tablesRequiringManualReview: 2,
    });
    expect(report.safety).toContain('not approved RLS predicates');
    expect(report.tables.map((item) => item.classification)).toEqual([
      'DIRECT_TENANT_KEY_CANDIDATE',
      'NO_SCOPE_METADATA_REVIEW',
    ]);
  });
});
