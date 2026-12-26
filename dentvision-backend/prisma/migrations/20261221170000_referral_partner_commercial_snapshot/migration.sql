-- Preserve the exact commercial terms used when a clinic referral is created.
-- Later catalogue/agreement changes never rewrite these historical snapshots.
ALTER TABLE "referrals"
  ADD COLUMN IF NOT EXISTS "partner_agreement_id" TEXT,
  ADD COLUMN IF NOT EXISTS "partner_agreement_version" INTEGER,
  ADD COLUMN IF NOT EXISTS "partner_price_minor_snapshot" BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'referrals_partner_agreement_fkey'
  ) THEN
    ALTER TABLE "referrals"
      ADD CONSTRAINT "referrals_partner_agreement_fkey"
      FOREIGN KEY ("partner_agreement_id") REFERENCES "partner_agreements"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "referrals_partner_agreement_id_idx"
  ON "referrals"("partner_agreement_id");

ALTER TABLE "referrals"
  DROP CONSTRAINT IF EXISTS "referrals_partner_agreement_snapshot_check";
ALTER TABLE "referrals"
  ADD CONSTRAINT "referrals_partner_agreement_snapshot_check"
  CHECK (
    ("partner_agreement_id" IS NULL AND "partner_agreement_version" IS NULL)
    OR
    ("partner_agreement_id" IS NOT NULL AND "partner_agreement_version" IS NOT NULL AND "partner_agreement_version" > 0)
  );

ALTER TABLE "referrals"
  DROP CONSTRAINT IF EXISTS "referrals_partner_price_snapshot_check";
ALTER TABLE "referrals"
  ADD CONSTRAINT "referrals_partner_price_snapshot_check"
  CHECK ("partner_price_minor_snapshot" IS NULL OR "partner_price_minor_snapshot" >= 0);
