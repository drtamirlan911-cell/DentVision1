import { PrismaClient } from '@prisma/client';
import {
  assessRlsPreflight,
  type EffectiveTablePrivileges,
  type RlsPolicyMetadata,
  type RuntimePrincipalSnapshot,
} from './rlsReadiness.js';
export type { RuntimePrincipalSnapshot } from './rlsReadiness.js';

type CatalogColumn = { name: string; dataType: string };
type CatalogForeignKey = { name: string; columns: string[]; referencedTable: string; referencedColumns: string[] };
export type RlsInventoryRow = {
  tableName: string;
  ownerRole: string;
  rowLevelSecurityEnabled: boolean;
  forceRowLevelSecurity: boolean;
  policyCount: number;
  columns: CatalogColumn[];
  foreignKeys: CatalogForeignKey[];
  ownerRoleIsSuperuser?: boolean;
  ownerRoleBypassesRls?: boolean;
  isPartition?: boolean;
  runtimeMemberOfOwnerRole?: boolean;
  runtimePrivileges?: EffectiveTablePrivileges;
  policies?: RlsPolicyMetadata[];
};

export type ScopeClassification =
  | 'DIRECT_TENANT_KEY_CANDIDATE'
  | 'POLYMORPHIC_SCOPE_CANDIDATE'
  | 'USER_OWNED_REVIEW'
  | 'PATIENT_CHILD_REVIEW'
  | 'INHERITED_SCOPE_REVIEW'
  | 'NO_SCOPE_METADATA_REVIEW';

const DIRECT_TENANT_KEYS = new Set([
  'clinicid', 'clinic_id',
  'organizationid', 'organization_id',
  'supplierid', 'supplier_id',
  'centerid', 'center_id',
  'labid', 'lab_id',
  'laboratoryid', 'laboratory_id',
  'branchid', 'branch_id',
  'tenantid', 'tenant_id',
  'academyid', 'academy_id',
  'partnerid', 'partner_id',
  'employerorganizationid', 'employer_organization_id',
  'companyid', 'company_id',
]);

const normalized = (value: string) => value.toLowerCase();

export function classifyScope(row: Pick<RlsInventoryRow, 'columns' | 'foreignKeys'>): {
  classification: ScopeClassification;
  candidateColumns: string[];
  reviewRequired: true;
} {
  const names = row.columns.map((column) => column.name);
  const normalizedNames = new Set(names.map(normalized));
  const candidateColumns = names.filter((name) => DIRECT_TENANT_KEYS.has(normalized(name)));

  if (candidateColumns.length > 0) {
    return { classification: 'DIRECT_TENANT_KEY_CANDIDATE', candidateColumns, reviewRequired: true };
  }

  if (
    (normalizedNames.has('scopetype') && normalizedNames.has('scopeid'))
    || (normalizedNames.has('ownertype') && normalizedNames.has('ownerid'))
  ) {
    return {
      classification: 'POLYMORPHIC_SCOPE_CANDIDATE',
      candidateColumns: names.filter((name) => ['scopetype', 'scopeid', 'ownertype', 'ownerid'].includes(normalized(name))),
      reviewRequired: true,
    };
  }

  if (normalizedNames.has('patientid') || normalizedNames.has('patient_id')) {
    return {
      classification: 'PATIENT_CHILD_REVIEW',
      candidateColumns: names.filter((name) => ['patientid', 'patient_id'].includes(normalized(name))),
      reviewRequired: true,
    };
  }

  if (normalizedNames.has('userid') || normalizedNames.has('user_id')) {
    return {
      classification: 'USER_OWNED_REVIEW',
      candidateColumns: names.filter((name) => ['userid', 'user_id'].includes(normalized(name))),
      reviewRequired: true,
    };
  }

  if (row.foreignKeys.length > 0) {
    return { classification: 'INHERITED_SCOPE_REVIEW', candidateColumns: [], reviewRequired: true };
  }

  return { classification: 'NO_SCOPE_METADATA_REVIEW', candidateColumns: [], reviewRequired: true };
}

const INVENTORY_SQL = `
SELECT
  table_row.relname AS "tableName",
  pg_get_userbyid(table_row.relowner) AS "ownerRole",
  owner_role.rolsuper AS "ownerRoleIsSuperuser",
  owner_role.rolbypassrls AS "ownerRoleBypassesRls",
  table_row.relispartition AS "isPartition",
  pg_has_role(current_user, table_row.relowner, 'MEMBER') AS "runtimeMemberOfOwnerRole",
  jsonb_build_object(
    'select', has_table_privilege(current_user, table_row.oid, 'SELECT'),
    'insert', has_table_privilege(current_user, table_row.oid, 'INSERT'),
    'update', has_table_privilege(current_user, table_row.oid, 'UPDATE'),
    'delete', has_table_privilege(current_user, table_row.oid, 'DELETE'),
    'truncate', has_table_privilege(current_user, table_row.oid, 'TRUNCATE')
  ) AS "runtimePrivileges",
  table_row.relrowsecurity AS "rowLevelSecurityEnabled",
  table_row.relforcerowsecurity AS "forceRowLevelSecurity",
  (
    SELECT count(*)::int
    FROM pg_policy policy_row
    WHERE policy_row.polrelid = table_row.oid
  ) AS "policyCount",
  COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'name', policy_row.polname,
        'command', CASE policy_row.polcmd
          WHEN 'r' THEN 'SELECT'
          WHEN 'a' THEN 'INSERT'
          WHEN 'w' THEN 'UPDATE'
          WHEN 'd' THEN 'DELETE'
          WHEN '*' THEN 'ALL'
          ELSE 'UNKNOWN'
        END,
        'permissive', policy_row.polpermissive,
        'roles', ARRAY(
          SELECT CASE WHEN role_entry.role_oid = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(role_entry.role_oid) END
          FROM unnest(policy_row.polroles) AS role_entry(role_oid)
          ORDER BY role_entry.role_oid
        ),
        'usingExpression', pg_get_expr(policy_row.polqual, policy_row.polrelid),
        'checkExpression', pg_get_expr(policy_row.polwithcheck, policy_row.polrelid)
      )
      ORDER BY policy_row.polname
    )
    FROM pg_policy policy_row
    WHERE policy_row.polrelid = table_row.oid
  ), '[]'::jsonb) AS policies,
  COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object('name', attribute.attname, 'dataType', format_type(attribute.atttypid, attribute.atttypmod))
      ORDER BY attribute.attnum
    )
    FROM pg_attribute attribute
    WHERE attribute.attrelid = table_row.oid
      AND attribute.attnum > 0
      AND NOT attribute.attisdropped
  ), '[]'::jsonb) AS columns,
  COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'name', constraint_row.conname,
        'columns', (SELECT jsonb_agg(source_attribute.attname ORDER BY key_row.position)
                    FROM unnest(constraint_row.conkey) WITH ORDINALITY AS key_row(attnum, position)
                    JOIN pg_attribute source_attribute
                      ON source_attribute.attrelid = table_row.oid AND source_attribute.attnum = key_row.attnum),
        'referencedTable', referenced_table.relname,
        'referencedColumns', (SELECT jsonb_agg(target_attribute.attname ORDER BY key_row.position)
                              FROM unnest(constraint_row.confkey) WITH ORDINALITY AS key_row(attnum, position)
                              JOIN pg_attribute target_attribute
                                ON target_attribute.attrelid = referenced_table.oid AND target_attribute.attnum = key_row.attnum)
      )
      ORDER BY constraint_row.conname
    )
    FROM pg_constraint constraint_row
    JOIN pg_class referenced_table ON referenced_table.oid = constraint_row.confrelid
    WHERE constraint_row.conrelid = table_row.oid
      AND constraint_row.contype = 'f'
  ), '[]'::jsonb) AS "foreignKeys"
FROM pg_class table_row
JOIN pg_roles owner_role ON owner_role.oid = table_row.relowner
JOIN pg_namespace table_schema ON table_schema.oid = table_row.relnamespace
WHERE table_schema.nspname = 'public'
  AND table_row.relkind IN ('r', 'p')
ORDER BY table_row.relname
`;

export async function readRlsInventory(client: PrismaClient): Promise<RlsInventoryRow[]> {
  const rows = await client.$queryRawUnsafe<Array<{
    tableName: string;
    ownerRole: string;
    rowLevelSecurityEnabled: boolean;
    forceRowLevelSecurity: boolean;
    policyCount: number;
    columns: CatalogColumn[];
    foreignKeys: CatalogForeignKey[];
    ownerRoleIsSuperuser: boolean;
    ownerRoleBypassesRls: boolean;
    isPartition: boolean;
    runtimeMemberOfOwnerRole: boolean;
    runtimePrivileges: EffectiveTablePrivileges;
    policies: RlsPolicyMetadata[];
  }>>(INVENTORY_SQL);

  return rows.map((row) => ({
    tableName: row.tableName,
    ownerRole: row.ownerRole,
    rowLevelSecurityEnabled: row.rowLevelSecurityEnabled,
    forceRowLevelSecurity: row.forceRowLevelSecurity,
    policyCount: Number(row.policyCount),
    columns: row.columns || [],
    foreignKeys: row.foreignKeys || [],
    ownerRoleIsSuperuser: row.ownerRoleIsSuperuser,
    ownerRoleBypassesRls: row.ownerRoleBypassesRls,
    isPartition: row.isPartition,
    runtimeMemberOfOwnerRole: row.runtimeMemberOfOwnerRole,
    runtimePrivileges: row.runtimePrivileges,
    policies: row.policies || [],
  }));
}

export async function readRuntimePrincipal(client: PrismaClient): Promise<RuntimePrincipalSnapshot> {
  const [principal] = await client.$queryRaw<RuntimePrincipalSnapshot[]>`SELECT
    current_user AS "currentUser",
    session_user AS "sessionUser",
    current_role_row.rolsuper AS "isSuperuser",
    current_role_row.rolbypassrls AS "bypassesRls",
    current_role_row.rolcreaterole AS "canCreateRoles",
    current_role_row.rolcreatedb AS "canCreateDatabases",
    current_role_row.rolinherit AS "inheritsRoles",
    EXISTS (
      SELECT 1
      FROM pg_roles elevated_role
      WHERE elevated_role.rolname <> current_user
        AND (elevated_role.rolsuper OR elevated_role.rolbypassrls OR elevated_role.rolcreaterole OR elevated_role.rolcreatedb)
        AND pg_has_role(current_user, elevated_role.oid, 'MEMBER')
    ) AS "canAssumeElevatedRole",
    has_schema_privilege(current_user, 'public', 'CREATE') AS "canCreatePublicObjects",
    session_role_row.rolsuper AS "sessionUserIsSuperuser",
    session_role_row.rolbypassrls AS "sessionUserBypassesRls",
    session_role_row.rolcreaterole AS "sessionUserCanCreateRoles",
    session_role_row.rolcreatedb AS "sessionUserCanCreateDatabases",
    has_schema_privilege(session_user, 'public', 'CREATE') AS "sessionUserCanCreatePublicObjects",
    EXISTS (
      SELECT 1
      FROM pg_roles elevated_session_role
      WHERE elevated_session_role.rolname <> session_user
        AND (elevated_session_role.rolsuper OR elevated_session_role.rolbypassrls OR elevated_session_role.rolcreaterole OR elevated_session_role.rolcreatedb)
        AND pg_has_role(session_user, elevated_session_role.oid, 'MEMBER')
    ) AS "sessionUserCanAssumeElevatedRole"
  FROM pg_roles current_role_row
  JOIN pg_roles session_role_row ON session_role_row.rolname = session_user
  WHERE current_role_row.rolname = current_user`;

  if (!principal) throw new Error('Unable to resolve current PostgreSQL principal from pg_roles.');
  return principal;
}

export function buildRlsInventoryReport(rows: RlsInventoryRow[], runtimePrincipal: RuntimePrincipalSnapshot | null = null) {
  const classes = rows.map((row) => {
    const scope = classifyScope(row);
    const readiness = assessRlsPreflight({
      tableOwner: row.ownerRole,
      rowLevelSecurityEnabled: row.rowLevelSecurityEnabled,
      forceRowLevelSecurity: row.forceRowLevelSecurity,
      policyCount: row.policyCount,
      runtimeMemberOfTableOwner: row.runtimeMemberOfOwnerRole ?? false,
      runtimePrivileges: row.runtimePrivileges ?? {
        select: false, insert: false, update: false, delete: false, truncate: false,
      },
      runtimePrincipal,
    });
    return {
      tableName: row.tableName,
      ownerRole: row.ownerRole,
      ownerRoleIsSuperuser: row.ownerRoleIsSuperuser ?? false,
      ownerRoleBypassesRls: row.ownerRoleBypassesRls ?? false,
      isPartition: row.isPartition ?? false,
      rowLevelSecurityEnabled: row.rowLevelSecurityEnabled,
      forceRowLevelSecurity: row.forceRowLevelSecurity,
      policyCount: row.policyCount,
      policies: row.policies ?? [],
      runtimeMemberOfOwnerRole: row.runtimeMemberOfOwnerRole ?? false,
      runtimePrivileges: row.runtimePrivileges ?? {
        select: false, insert: false, update: false, delete: false, truncate: false,
      },
      classification: scope.classification,
      candidateColumns: scope.candidateColumns,
      foreignKeys: row.foreignKeys,
      reviewRequired: scope.reviewRequired,
      preflight: readiness,
    };
  });

  const uniqueBlockers = [...new Set(classes.flatMap((row) => row.preflight.blockers))].sort();

  return {
    generatedAt: new Date().toISOString(),
    source: 'PostgreSQL system catalogs and effective privilege checks only; no business-table rows queried.',
    safety: 'Candidate classifications and policies are not approved RLS predicates; this is a structural preflight, not an approved ownership manifest. Policy semantics remain unreviewed and releaseApproved is always false.',
    summary: {
      tableCount: rows.length,
      rlsEnabledCount: rows.filter((row) => row.rowLevelSecurityEnabled).length,
      forceRlsCount: rows.filter((row) => row.forceRowLevelSecurity).length,
      policyCount: rows.reduce((sum, row) => sum + row.policyCount, 0),
      distinctOwnerRoles: new Set(rows.map((row) => row.ownerRole)).size,
      tablesRequiringManualReview: classes.filter((row) => row.reviewRequired).length,
      tablesWithDirectScopeKeyCandidates: classes.filter((row) =>
        row.classification === 'DIRECT_TENANT_KEY_CANDIDATE'
        || row.classification === 'POLYMORPHIC_SCOPE_CANDIDATE'
      ).length,
      tablesWithoutForeignKeys: rows.filter((row) => row.foreignKeys.length === 0 && row.tableName !== '_prisma_migrations').length,
      tablesPassingStructuralPreflight: classes.filter((row) => row.preflight.structuralPreflightPassed).length,
      tablesWithTruncatePrivilege: rows.filter((row) => row.runtimePrivileges?.truncate).length,
      tablesRequiringPolicySemanticsReview: classes.filter((row) => row.preflight.policySemanticsReviewed === false).length,
      globalPreflightBlockers: uniqueBlockers,
    },
    runtimePrincipal,
    tables: classes,
  };
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required. The inventory performs catalog-only SELECT statements.');
  }

  const client = new PrismaClient({ log: ['error'] });
  try {
    const [rows, runtimePrincipal] = await Promise.all([
      readRlsInventory(client),
      readRuntimePrincipal(client),
    ]);
    process.stdout.write(JSON.stringify(buildRlsInventoryReport(rows, runtimePrincipal), null, 2) + '\n');
  } finally {
    await client.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((error) => {
    process.stderr.write((error instanceof Error ? error.stack || error.message : String(error)) + '\n');
    process.exitCode = 1;
  });
}
