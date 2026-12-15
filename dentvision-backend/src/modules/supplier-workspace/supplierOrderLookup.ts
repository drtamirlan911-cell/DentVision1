import { Prisma } from '@prisma/client';

/**
 * Select a supplier's newest orders before applying the dashboard limit.
 *
 * The JSON order-line seller snapshot is authoritative. Legacy lines without
 * a seller snapshot belong to Order.supplierId when present; only older orders
 * without an order-level supplier fall back to current product ownership.
 */
export function buildSupplierOrderCandidatesQuery(
  supplierId: string,
  productIds: readonly string[],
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

  return Prisma.sql`
    SELECT o."id"
    FROM "orders" AS o
    WHERE EXISTS (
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
    ORDER BY o."createdAt" DESC
    LIMIT 200
  `;
}
