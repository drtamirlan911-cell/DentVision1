import { PrismaClient } from '@prisma/client';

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
};

export type RuntimePrincipalSnapshot = {
  currentUser: string;
  sessionUser: string;
  isSuperuser: boolean;
  bypassesRls: boolean;
  canCreateRoles: boolean;
  canCreateDatabases: boolean;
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
  table_row.relrowsecurity AS "rowLevelSecurityEnabled",
  table_row.relforcerowsecurity AS "forceRowLevelSecurity",
  (
    SELECT count(*)::int
    FROM pg_policies policy_row
    WHERE policy_row.schemaname = 'public'
      AND policy_row.tablename = table_row.relname
  ) AS "policyCount",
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
  }>>(INVENTORY_SQL);

  return rows.map((row) => ({
    tableName: row.tableName,
    ownerRole: row.ownerRole,
    rowLevelSecurityEnabled: row.rowLevelSecurityEnabled,
    forceRowLevelSecurity: row.forceRowLevelSecurity,
    policyCount: Number(row.policyCount),
    columns: row.columns || [],
    foreignKeys: row.foreignKeys || [],
  }));
}

export async function readRuntimePrincipal(client: PrismaClient): Promise<RuntimePrincipalSnapshot> {
  const [principal] = await client.$queryRaw<Array<{
    currentUser: string;
    sessionUser: string;
    isSuperuser: boolean;
    bypassesRls: boolean;
    canCreateRoles: boolean;
    canCreateDatabases: boolean;
  }>>`SELECT
    current_user AS "currentUser",
    session_user AS "sessionUser",
    role_row.rolsuper AS "isSuperuser",
    role_row.rolbypassrls AS "bypassesRls",
    role_row.rolcreaterole AS "canCreateRoles",
    role_row.rolcreatedb AS "canCreateDatabases"
  FROM pg_roles role_row
  WHERE role_row.rolname = current_user`;

  if (!principal) throw new Error('Unable to resolve current PostgreSQL principal from pg_roles.');
  return principal;
}

export function buildRlsInventoryReport(rows: RlsInventoryRow[], runtimePrincipal: RuntimePrincipalSnapshot | null = null) {
  const classes = rows.map((row) => {
    const scope = classifyScope(row);
    return {
      tableName: row.tableName,
      ownerRole: row.ownerRole,
      rowLevelSecurityEnabled: row.rowLevelSecurityEnabled,
      forceRowLevelSecurity: row.forceRowLevelSecurity,
      policyCount: row.policyCount,
      classification: scope.classification,
      candidateColumns: scope.candidateColumns,
      foreignKeys: row.foreignKeys,
      reviewRequired: scope.reviewRequired,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    source: 'PostgreSQL system catalogs only; no business-table rows queried.',
    safety: 'Candidate classifications are inventory hints, not approved RLS predicates or migration instructions.',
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
    process.stdout.write(JSON.stringify(buildRlsInventoryReport(rows, runtimePrincipal), null, 2) + '\\n');
  } finally {
    await client.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((error) => {
    process.stderr.write((error instanceof Error ? error.stack || error.message : String(error)) + '\\n');
    process.exitCode = 1;
  });
}
