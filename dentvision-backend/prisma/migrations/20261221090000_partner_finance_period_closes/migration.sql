-- Hash-sealed partner finance period snapshots. Rows are append-only:
-- application code creates a close once and never rewrites a closed period.
CREATE TABLE IF NOT EXISTS "partner_finance_period_closes" (
  "id" TEXT NOT NULL,
  "vertical" TEXT NOT NULL,
  "partnerId" TEXT NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "branchId" TEXT,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "grossMinor" BIGINT NOT NULL DEFAULT 0,
  "refundMinor" BIGINT NOT NULL DEFAULT 0,
  "commissionMinor" BIGINT NOT NULL DEFAULT 0,
  "partnerNetMinor" BIGINT NOT NULL DEFAULT 0,
  "payoutMinor" BIGINT NOT NULL DEFAULT 0,
  "reservedPayoutMinor" BIGINT NOT NULL DEFAULT 0,
  "reservedPayoutCount" INTEGER NOT NULL DEFAULT 0,
  "transactionCount" INTEGER NOT NULL DEFAULT 0,
  "refundCount" INTEGER NOT NULL DEFAULT 0,
  "payoutCount" INTEGER NOT NULL DEFAULT 0,
  "discrepancyCount" INTEGER NOT NULL DEFAULT 0,
  "snapshot" JSONB NOT NULL,
  "snapshotHash" TEXT NOT NULL,
  "closedByUserId" TEXT,
  "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_finance_period_closes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "partner_finance_period_closes_vertical_partnerId_scopeKey_periodStart_periodEnd_key"
  ON "partner_finance_period_closes" ("vertical", "partnerId", "scopeKey", "periodStart", "periodEnd");
CREATE INDEX IF NOT EXISTS "partner_finance_period_closes_partnerId_periodStart_periodEnd_idx"
  ON "partner_finance_period_closes" ("partnerId", "periodStart", "periodEnd");
CREATE INDEX IF NOT EXISTS "partner_finance_period_closes_vertical_scopeKey_periodStart_periodEnd_idx"
  ON "partner_finance_period_closes" ("vertical", "scopeKey", "periodStart", "periodEnd");

-- Closed periods are accounting evidence. Prevent application code (and
-- accidental admin UPDATEs) from rewriting a signed snapshot in place.
CREATE OR REPLACE FUNCTION prevent_partner_finance_period_close_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'partner finance period close snapshots are immutable';
END;
$$;

DROP TRIGGER IF EXISTS partner_finance_period_closes_immutable
  ON "partner_finance_period_closes";
CREATE TRIGGER partner_finance_period_closes_immutable
  BEFORE UPDATE OR DELETE ON "partner_finance_period_closes"
  FOR EACH ROW EXECUTE FUNCTION prevent_partner_finance_period_close_mutation();
