-- Partner-owned diagnostic intake provenance.
-- PUBLIC_ONLINE and WALK_IN are direct acquisition channels, not clinic referrals.
ALTER TABLE "diagnostic_bookings"
  ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'LEGACY';

COMMENT ON COLUMN "diagnostic_bookings"."source" IS 'LEGACY | CLINIC_REFERRAL | PUBLIC_ONLINE | WALK_IN | DIRECT_B2B';

ALTER TABLE "diagnostic_bookings"
  ADD COLUMN IF NOT EXISTS "createdByUserId" TEXT;

ALTER TABLE "diagnostic_bookings"
  ADD COLUMN IF NOT EXISTS "privacyNoticeAcceptedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "diagnostic_bookings_centerId_source_date_idx"
  ON "diagnostic_bookings"("centerId", "source", "date");

CREATE INDEX IF NOT EXISTS "diagnostic_bookings_createdByUserId_idx"
  ON "diagnostic_bookings"("createdByUserId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'diagnostic_bookings'
      AND constraint_name = 'diagnostic_bookings_createdByUserId_fkey'
  ) THEN
    ALTER TABLE "diagnostic_bookings"
      ADD CONSTRAINT "diagnostic_bookings_createdByUserId_fkey"
      FOREIGN KEY ("createdByUserId") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
