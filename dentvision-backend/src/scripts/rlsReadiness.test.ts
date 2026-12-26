import { describe, expect, it } from 'vitest';
import {
  assessRlsPreflight,
  type EffectiveTablePrivileges,
  type RuntimePrincipalSnapshot,
} from './rlsReadiness.js';

const principal = (overrides: Partial<RuntimePrincipalSnapshot> = {}): RuntimePrincipalSnapshot => ({
  currentUser: 'dentvision_runtime',
  sessionUser: 'dentvision_runtime',
  isSuperuser: false,
  bypassesRls: false,
  canCreateRoles: false,
  canCreateDatabases: false,
  inheritsRoles: true,
  canAssumeElevatedRole: false,
  canCreatePublicObjects: false,
  sessionUserIsSuperuser: false,
  sessionUserBypassesRls: false,
  sessionUserCanCreateRoles: false,
  sessionUserCanCreateDatabases: false,
  sessionUserCanCreatePublicObjects: false,
  sessionUserCanAssumeElevatedRole: false,
  ...overrides,
});

const privileges = (overrides: Partial<EffectiveTablePrivileges> = {}): EffectiveTablePrivileges => ({
  select: true,
  insert: true,
  update: true,
  delete: true,
  truncate: false,
  ...overrides,
});

const readyInput = (overrides: Partial<Parameters<typeof assessRlsPreflight>[0]> = {}) => ({
  tableOwner: 'dentvision_migrator',
  rowLevelSecurityEnabled: true,
  forceRowLevelSecurity: true,
  policyCount: 2,
  runtimeMemberOfTableOwner: false,
  runtimePrivileges: privileges(),
  runtimePrincipal: principal(),
  ...overrides,
});

describe('RB-041 structural RLS preflight', () => {
  it('passes the structural gate only for a restricted non-owner runtime role with RLS and FORCE RLS', () => {
    const result = assessRlsPreflight(readyInput());

    expect(result.structuralPreflightPassed).toBe(true);
    expect(result.blockers).toEqual([]);
    expect(result.policySemanticsReviewed).toBe(false);
    expect(result.releaseApproved).toBe(false);
  });

  it('reports every missing database enforcement layer', () => {
    const result = assessRlsPreflight(readyInput({
      rowLevelSecurityEnabled: false,
      forceRowLevelSecurity: false,
      policyCount: 0,
    }));

    expect(result.structuralPreflightPassed).toBe(false);
    expect(result.blockers).toEqual([
      'FORCE_RLS_DISABLED',
      'NO_POLICIES',
      'RLS_DISABLED',
    ]);
  });

  it('rejects superuser and BYPASSRLS application principals', () => {
    const result = assessRlsPreflight(readyInput({
      runtimePrincipal: principal({
        isSuperuser: true,
        bypassesRls: true,
      }),
    }));

    expect(result.blockers).toContain('RUNTIME_ROLE_IS_SUPERUSER');
    expect(result.blockers).toContain('RUNTIME_ROLE_BYPASSES_RLS');
  });

  it('rejects application roles that can create roles, databases or public schema objects', () => {
    const result = assessRlsPreflight(readyInput({
      runtimePrincipal: principal({
        canCreateRoles: true,
        canCreateDatabases: true,
        canCreatePublicObjects: true,
      }),
    }));

    expect(result.blockers).toEqual(expect.arrayContaining([
      'RUNTIME_ROLE_CAN_CREATE_ROLES',
      'RUNTIME_ROLE_CAN_CREATE_DATABASES',
      'RUNTIME_ROLE_CAN_CREATE_PUBLIC_OBJECTS',
    ]));
  });

  it('rejects a role switch that can restore an elevated login role', () => {
    const result = assessRlsPreflight(readyInput({
      runtimePrincipal: principal({
        currentUser: 'dentvision_runtime',
        sessionUser: 'neondb_owner',
        sessionUserBypassesRls: true,
      }),
    }));

    expect(result.blockers).toContain('SESSION_ROLE_CAN_RESTORE_ELEVATED_CONTEXT');
  });

  it('rejects an elevated role reachable from the original session login after SET ROLE', () => {
    const result = assessRlsPreflight(readyInput({
      runtimePrincipal: principal({
        currentUser: 'dentvision_runtime',
        sessionUser: 'dentvision_login',
        sessionUserCanAssumeElevatedRole: true,
      }),
    }));

    expect(result.blockers).toContain('SESSION_ROLE_CAN_RESTORE_ELEVATED_CONTEXT');
  });

  it('rejects table ownership or membership in the table-owner role', () => {
    const owner = assessRlsPreflight(readyInput({
      runtimePrincipal: principal({ currentUser: 'dentvision_migrator' }),
    }));
    const member = assessRlsPreflight(readyInput({ runtimeMemberOfTableOwner: true }));

    expect(owner.blockers).toContain('RUNTIME_ROLE_OWNS_TABLE');
    expect(member.blockers).toContain('RUNTIME_ROLE_CAN_ASSUME_TABLE_OWNER');
  });

  it('allows a privileged migration owner when the runtime role cannot assume it', () => {
    const result = assessRlsPreflight(readyInput());

    expect(result.structuralPreflightPassed).toBe(true);
    expect(result.blockers).not.toContain('RUNTIME_ROLE_OWNS_TABLE');
  });

  it('rejects inherited membership in an elevated database role', () => {
    const result = assessRlsPreflight(readyInput({
      runtimePrincipal: principal({ canAssumeElevatedRole: true }),
    }));

    expect(result.blockers).toContain('RUNTIME_ROLE_CAN_ASSUME_ELEVATED_ROLE');
  });

  it('rejects TRUNCATE because it is not constrained by row-level policies', () => {
    const result = assessRlsPreflight(readyInput({
      runtimePrivileges: privileges({ truncate: true }),
    }));

    expect(result.blockers).toContain('RUNTIME_ROLE_CAN_TRUNCATE_TABLE');
  });

  it('fails closed when the runtime principal cannot be inspected', () => {
    const result = assessRlsPreflight(readyInput({ runtimePrincipal: null }));

    expect(result.structuralPreflightPassed).toBe(false);
    expect(result.blockers).toContain('RUNTIME_PRINCIPAL_UNAVAILABLE');
  });
});
