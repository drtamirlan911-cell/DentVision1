import { Prisma } from '@prisma/client';

/**
 * Select a supplier's newest orders before applying the dashboard limit.
 *
 * The JSON order-line seller snapshot is authoritative. Legacy lines without
 * a seller snapshot belong to Order.supplierId when present; only older orders
 * without an order-level supplier fall back to current product ownership.
 */
export interface SupplierOrderCandidateOptions {
  /** Inclusive lower bound. Used by bounded seller-only analytics. */
  createdAtFrom?: Date;
  /** Exclusive upper bound. Used by bounded seller-only analytics. */
  createdAtBefore?: Date;
  /** Defaults to the dashboard page limit; null deliberately removes the limit. */
  limit?: number | null;
}

export function buildSupplierOrderCandidatesQuery(
  supplierId: string,
  productIds: readonly string[],
  options: SupplierOrderCandidateOptions = {},
): Prisma.Sql {
  const lineRows = Prisma.sql`jsonb_array_elements(
    CASE
      WHEN jsonb_typeof(o."items") = 'array' THEN o."items"
      ELSE '[]'::jsonb
    END
  ) AS line(value)`;
  const lineSupplierId = Prisma.sql`NULLIF(BTRIM(COALESCE(
    line.value->>'supplier_id',
    line.value->>'supplierId',
    ''
  )), '')`;
  // The dashboard's existing itemProductId helper prefers camelCase.
  const lineProductId = Prisma.sql`COALESCE(
    NULLIF(line.value->>'productId', ''),
    NULLIF(line.value->>'product_id', '')
  )`;

  const currentProductFallback = productIds.length > 0
    ? Prisma.sql`
        OR (
          NULLIF(BTRIM(o."supplierId"), '') IS NULL
          AND ${lineProductId} IN (${Prisma.join([...productIds])})
        )
      `
    : Prisma.empty;

  const ownershipPredicate = Prisma.sql`(
    EXISTS (
      SELECT 1
      FROM ${lineRows}
      WHERE ${lineSupplierId} = ${supplierId}
        AND ${lineProductId} IS NOT NULL
    )
    OR EXISTS (
      SELECT 1
      FROM ${lineRows}
      WHERE ${lineSupplierId} IS NULL
        AND ${lineProductId} IS NOT NULL
        AND (
          NULLIF(BTRIM(o."supplierId"), '') = ${supplierId}
          ${currentProductFallback}
        )
    )
  )`;
  const predicates: Prisma.Sql[] = [ownershipPredicate];
  if (options.createdAtFrom) {
    predicates.unshift(Prisma.sql`o."createdAt" >= ${options.createdAtFrom}`);
  }
  if (options.createdAtBefore) {
    predicates.unshift(Prisma.sql`o."createdAt" < ${options.createdAtBefore}`);
  }
  const limit = options.limit === null
    ? Prisma.empty
    : Prisma.sql`LIMIT ${options.limit ?? 200}`;

  return Prisma.sql`
    SELECT o."id"
    FROM "orders" AS o
    WHERE ${Prisma.join(predicates, ' AND ')}
    ORDER BY o."createdAt" DESC
    ${limit}
  `;
}
