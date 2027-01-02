-- New referrals retain the exact commercial relationship, operating point,
-- and published service mapping selected by the clinic. Existing referrals stay
-- NULL and remain historically compatible.
ALTER TABLE "referrals"
  ADD COLUMN IF NOT EXISTS "partner_connection_id" TEXT,
  ADD COLUMN IF NOT EXISTS "partner_work_location_id" TEXT,
  ADD COLUMN IF NOT EXISTS "partner_service_mapping_id" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'referrals_partner_connection_fkey'
  ) THEN
    ALTER TABLE "referrals"
      ADD CONSTRAINT "referrals_partner_connection_fkey"
      FOREIGN KEY ("partner_connection_id") REFERENCES "partner_connections"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'referrals_partner_work_location_fkey'
  ) THEN
    ALTER TABLE "referrals"
      ADD CONSTRAINT "referrals_partner_work_location_fkey"
      FOREIGN KEY ("partner_work_location_id") REFERENCES "partner_work_locations"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'referrals_partner_service_mapping_fkey'
  ) THEN
    ALTER TABLE "referrals"
      ADD CONSTRAINT "referrals_partner_service_mapping_fkey"
      FOREIGN KEY ("partner_service_mapping_id") REFERENCES "partner_work_location_services"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "referrals_partner_connection_id_idx"
  ON "referrals"("partner_connection_id");
CREATE INDEX IF NOT EXISTS "referrals_partner_work_location_id_idx"
  ON "referrals"("partner_work_location_id");
CREATE INDEX IF NOT EXISTS "referrals_partner_service_mapping_id_idx"
  ON "referrals"("partner_service_mapping_id");

ALTER TABLE "referrals"
  DROP CONSTRAINT IF EXISTS "referrals_partner_network_assignment_check";
ALTER TABLE "referrals"
  ADD CONSTRAINT "referrals_partner_network_assignment_check"
  CHECK (
    (
      "partner_connection_id" IS NULL
      AND "partner_work_location_id" IS NULL
      AND "partner_service_mapping_id" IS NULL
    )
    OR
    (
      "partner_connection_id" IS NOT NULL
      AND "partner_work_location_id" IS NOT NULL
      AND "partner_service_mapping_id" IS NOT NULL
    )
  );
