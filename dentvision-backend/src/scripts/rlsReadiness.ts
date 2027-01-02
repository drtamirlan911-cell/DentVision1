export type RuntimePrincipalSnapshot = {
  currentUser: string;
  sessionUser: string;
  isSuperuser: boolean;
  bypassesRls: boolean;
  canCreateRoles: boolean;
  canCreateDatabases: boolean;
  inheritsRoles: boolean;
  canAssumeElevatedRole: boolean;
  canCreatePublicObjects: boolean;
  sessionUserIsSuperuser: boolean;
  sessionUserBypassesRls: boolean;
  sessionUserCanCreateRoles: boolean;
  sessionUserCanCreateDatabases: boolean;
  sessionUserCanCreatePublicObjects: boolean;
  sessionUserCanAssumeElevatedRole: boolean;
};

export type EffectiveTablePrivileges = {
  select: boolean;
  insert: boolean;
  update: boolean;
  delete: boolean;
  truncate: boolean;
};

export type RlsPolicyMetadata = {
  name: string;
  command: string;
  permissive: boolean;
  roles: string[];
  usingExpression: string | null;
  checkExpression: string | null;
};

export type RlsPreflightBlocker =
  | 'RLS_DISABLED'
  | 'FORCE_RLS_DISABLED'
  | 'NO_POLICIES'
  | 'RUNTIME_PRINCIPAL_UNAVAILABLE'
  | 'RUNTIME_ROLE_IS_SUPERUSER'
  | 'RUNTIME_ROLE_BYPASSES_RLS'
  | 'RUNTIME_ROLE_CAN_CREATE_ROLES'
  | 'RUNTIME_ROLE_CAN_CREATE_DATABASES'
  | 'RUNTIME_ROLE_CAN_CREATE_PUBLIC_OBJECTS'
  | 'SESSION_ROLE_CAN_RESTORE_ELEVATED_CONTEXT'
  | 'RUNTIME_ROLE_OWNS_TABLE'
  | 'RUNTIME_ROLE_CAN_ASSUME_TABLE_OWNER'
  | 'RUNTIME_ROLE_CAN_ASSUME_ELEVATED_ROLE'
  | 'RUNTIME_ROLE_CAN_TRUNCATE_TABLE';

export type RlsPreflightAssessment = {
  structuralPreflightPassed: boolean;
  blockers: RlsPreflightBlocker[];
  policySemanticsReviewed: false;
  releaseApproved: false;
};

export type RlsPreflightInput = {
  tableOwner: string;
  rowLevelSecurityEnabled: boolean;
  forceRowLevelSecurity: boolean;
  policyCount: number;
  runtimeMemberOfTableOwner: boolean;
  runtimePrivileges: EffectiveTablePrivileges;
  runtimePrincipal: RuntimePrincipalSnapshot | null;
};

export function assessRlsPreflight(input: RlsPreflightInput): RlsPreflightAssessment {
  const blockers = new Set<RlsPreflightBlocker>();

  if (!input.rowLevelSecurityEnabled) blockers.add('RLS_DISABLED');
  if (!input.forceRowLevelSecurity) blockers.add('FORCE_RLS_DISABLED');
  if (input.policyCount < 1) blockers.add('NO_POLICIES');

  if (!input.runtimePrincipal) {
    blockers.add('RUNTIME_PRINCIPAL_UNAVAILABLE');
  } else {
    const principal = input.runtimePrincipal;
    if (principal.isSuperuser) blockers.add('RUNTIME_ROLE_IS_SUPERUSER');
    if (principal.bypassesRls) blockers.add('RUNTIME_ROLE_BYPASSES_RLS');
    if (principal.canCreateRoles) blockers.add('RUNTIME_ROLE_CAN_CREATE_ROLES');
    if (principal.canCreateDatabases) blockers.add('RUNTIME_ROLE_CAN_CREATE_DATABASES');
    if (principal.canCreatePublicObjects) blockers.add('RUNTIME_ROLE_CAN_CREATE_PUBLIC_OBJECTS');
    if (principal.canAssumeElevatedRole) blockers.add('RUNTIME_ROLE_CAN_ASSUME_ELEVATED_ROLE');

    const sessionCanRestoreElevatedContext = principal.sessionUser !== principal.currentUser
      && (
        principal.sessionUserIsSuperuser
        || principal.sessionUserBypassesRls
        || principal.sessionUserCanCreateRoles
        || principal.sessionUserCanCreateDatabases
        || principal.sessionUserCanCreatePublicObjects
        || principal.sessionUserCanAssumeElevatedRole
      );
    if (sessionCanRestoreElevatedContext) {
      blockers.add('SESSION_ROLE_CAN_RESTORE_ELEVATED_CONTEXT');
    }

    if (principal.currentUser === input.tableOwner) {
      blockers.add('RUNTIME_ROLE_OWNS_TABLE');
    }
  }

  if (input.runtimeMemberOfTableOwner) {
    blockers.add('RUNTIME_ROLE_CAN_ASSUME_TABLE_OWNER');
  }
  if (input.runtimePrivileges.truncate) {
    blockers.add('RUNTIME_ROLE_CAN_TRUNCATE_TABLE');
  }

  return {
    structuralPreflightPassed: blockers.size === 0,
    blockers: [...blockers].sort(),
    // Catalog metadata cannot establish whether USING/WITH CHECK predicates
    // correctly model all verticals, branch rules, assignments and platform roles.
    policySemanticsReviewed: false,
    // This diagnostic is a preflight only. It is never a release approval.
    releaseApproved: false,
  };
}
