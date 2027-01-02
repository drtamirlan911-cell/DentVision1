-- Retry-safe payout request identity. NULL preserves compatibility for
-- legacy clients while requests carrying Idempotency-Key are unique.
ALTER TABLE "payouts"
  ADD COLUMN IF NOT EXISTS "requestKey" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "payouts_requestKey_key"
  ON "payouts" ("requestKey");
