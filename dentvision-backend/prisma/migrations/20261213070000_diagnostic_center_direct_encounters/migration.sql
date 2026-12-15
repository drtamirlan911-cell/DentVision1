-- The Prisma schema maps DiagnosticBooking.branchId to branch_id, but older
-- production databases may predate that column. Add the nullable scope before
-- the encounter backfill reads it; this is safe for legacy bookings.
ALTER TABLE "diagnostic_bookings"
  ADD COLUMN IF NOT EXISTS "branch_id" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'diagnostic_bookings_branch_id_fkey'
      AND conrelid = '"diagnostic_bookings"'::regclass
  ) THEN
    ALTER TABLE "diagnostic_bookings"
      ADD CONSTRAINT "diagnostic_bookings_branch_id_fkey"
      FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "diagnostic_bookings_centerId_branchId_source_date_idx"
  ON "diagnostic_bookings"("centerId", "branch_id", "source", "date");

CREATE TABLE IF NOT EXISTS "diagnostic_center_encounters" (
  "id" TEXT NOT NULL,
  "booking_id" TEXT NOT NULL,
  "center_id" TEXT NOT NULL,
  "branch_id" TEXT,
  "study_id" TEXT,
  "operator_user_id" TEXT,
  "radiologist_user_id" TEXT,
  "modality_id" TEXT,
  "source" TEXT NOT NULL,
  "patient_name_snapshot" TEXT NOT NULL,
  "patient_phone_snapshot" TEXT,
  "study_name_snapshot" TEXT NOT NULL,
  "price_minor_snapshot" BIGINT,
  "status" TEXT NOT NULL DEFAULT 'ACCEPTED',
  "accepted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "scheduled_at" TIMESTAMP(3),
  "arrived_at" TIMESTAMP(3),
  "started_at" TIMESTAMP(3),
  "completed_at" TIMESTAMP(3),
  "delivered_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "diagnostic_center_encounters_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "diagnostic_center_encounters_booking_id_key" ON "diagnostic_center_encounters"("booking_id");
CREATE INDEX IF NOT EXISTS "diagnostic_center_encounters_center_branch_status_created_idx" ON "diagnostic_center_encounters"("center_id", "branch_id", "status", "created_at");
CREATE INDEX IF NOT EXISTS "diagnostic_center_encounters_center_radiologist_status_idx" ON "diagnostic_center_encounters"("center_id", "radiologist_user_id", "status");
CREATE INDEX IF NOT EXISTS "diagnostic_center_encounters_operator_status_idx" ON "diagnostic_center_encounters"("operator_user_id", "status");

CREATE TABLE IF NOT EXISTS "diagnostic_center_encounter_results" (
  "id" TEXT NOT NULL,
  "encounter_id" TEXT NOT NULL,
  "report_text" TEXT NOT NULL,
  "conclusion" TEXT NOT NULL,
  "signed_by_user_id" TEXT NOT NULL,
  "signed_at" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "diagnostic_center_encounter_results_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "diagnostic_center_encounter_results_encounter_id_key" ON "diagnostic_center_encounter_results"("encounter_id");
CREATE INDEX IF NOT EXISTS "diagnostic_center_encounter_results_signed_by_signed_at_idx" ON "diagnostic_center_encounter_results"("signed_by_user_id", "signed_at");

CREATE TABLE IF NOT EXISTS "diagnostic_center_encounter_result_versions" (
  "id" TEXT NOT NULL,
  "result_id" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "report_text" TEXT NOT NULL,
  "conclusion" TEXT NOT NULL,
  "signed_by_user_id" TEXT NOT NULL,
  "signed_at" TIMESTAMP(3) NOT NULL,
  "change_reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "diagnostic_center_encounter_result_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "diagnostic_center_encounter_result_versions_result_id_version_key" ON "diagnostic_center_encounter_result_versions"("result_id", "version");
CREATE INDEX IF NOT EXISTS "diagnostic_center_encounter_result_versions_signed_by_signed_at_idx" ON "diagnostic_center_encounter_result_versions"("signed_by_user_id", "signed_at");

CREATE TABLE IF NOT EXISTS "diagnostic_center_encounter_events" (
  "id" TEXT NOT NULL,
  "encounter_id" TEXT NOT NULL,
  "actor_user_id" TEXT,
  "action" TEXT NOT NULL,
  "details" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "diagnostic_center_encounter_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "diagnostic_center_encounter_events_encounter_id_created_at_idx" ON "diagnostic_center_encounter_events"("encounter_id", "created_at");
CREATE INDEX IF NOT EXISTS "diagnostic_center_encounter_events_actor_user_id_created_at_idx" ON "diagnostic_center_encounter_events"("actor_user_id", "created_at");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounters_booking_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounters" ADD CONSTRAINT "diagnostic_center_encounters_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "diagnostic_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounters_center_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounters" ADD CONSTRAINT "diagnostic_center_encounters_center_id_fkey" FOREIGN KEY ("center_id") REFERENCES "diagnostic_centers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounters_branch_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounters" ADD CONSTRAINT "diagnostic_center_encounters_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounters_study_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounters" ADD CONSTRAINT "diagnostic_center_encounters_study_id_fkey" FOREIGN KEY ("study_id") REFERENCES "diagnostic_studies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounters_operator_user_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounters" ADD CONSTRAINT "diagnostic_center_encounters_operator_user_id_fkey" FOREIGN KEY ("operator_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounters_radiologist_user_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounters" ADD CONSTRAINT "diagnostic_center_encounters_radiologist_user_id_fkey" FOREIGN KEY ("radiologist_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounters_modality_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounters" ADD CONSTRAINT "diagnostic_center_encounters_modality_id_fkey" FOREIGN KEY ("modality_id") REFERENCES "diagnostic_modalities"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounter_results_encounter_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounter_results" ADD CONSTRAINT "diagnostic_center_encounter_results_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "diagnostic_center_encounters"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounter_results_signed_by_user_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounter_results" ADD CONSTRAINT "diagnostic_center_encounter_results_signed_by_user_id_fkey" FOREIGN KEY ("signed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounter_result_versions_result_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounter_result_versions" ADD CONSTRAINT "diagnostic_center_encounter_result_versions_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "diagnostic_center_encounter_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounter_events_encounter_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounter_events" ADD CONSTRAINT "diagnostic_center_encounter_events_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "diagnostic_center_encounters"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_center_encounter_events_actor_user_id_fkey') THEN
    ALTER TABLE "diagnostic_center_encounter_events" ADD CONSTRAINT "diagnostic_center_encounter_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "diagnostic_center_encounters"
  ADD COLUMN IF NOT EXISTS "delivery_method" TEXT,
  ADD COLUMN IF NOT EXISTS "delivery_recipient_snapshot" TEXT,
  ADD COLUMN IF NOT EXISTS "delivery_confirmed_at" TIMESTAMP(3);

-- Backfill already accepted direct bookings. Older rows marked completed by
-- the legacy booking-only workflow have no signed RIS result, so reopen them
-- as IN_PROGRESS rather than fabricating a completed/signature state.
INSERT INTO "diagnostic_center_encounters" (
  "id", "booking_id", "center_id", "branch_id", "study_id", "source",
  "patient_name_snapshot", "patient_phone_snapshot", "study_name_snapshot",
  "price_minor_snapshot", "status", "accepted_at", "scheduled_at",
  "arrived_at", "started_at", "created_at", "updated_at"
)
SELECT
  'direct-' || b."id",
  b."id",
  b."centerId",
  b."branch_id",
  b."studyId",
  b."source",
  b."patientName",
  b."patientPhone",
  s."name",
  b."price_minor_snapshot",
  CASE WHEN b."status" IN ('in_progress', 'completed') THEN 'IN_PROGRESS' ELSE 'ACCEPTED' END,
  b."createdAt",
  (b."date"::date + b."time"::time),
  CASE WHEN b."status" IN ('in_progress', 'completed') THEN b."updatedAt" ELSE NULL END,
  CASE WHEN b."status" IN ('in_progress', 'completed') THEN b."updatedAt" ELSE NULL END,
  b."createdAt",
  b."updatedAt"
FROM "diagnostic_bookings" b
JOIN "diagnostic_studies" s ON s."id" = b."studyId" AND s."centerId" = b."centerId"
WHERE b."source" IN ('WALK_IN', 'PUBLIC_ONLINE')
  AND b."status" IN ('confirmed', 'in_progress', 'completed')
  AND b."centerId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "diagnostic_center_encounters" e WHERE e."booking_id" = b."id"
  )
ON CONFLICT ("booking_id") DO NOTHING;

INSERT INTO "diagnostic_center_encounter_events" (
  "id", "encounter_id", "actor_user_id", "action", "details", "created_at"
)
SELECT
  'direct-migrated-' || e."id",
  e."id",
  b."createdByUserId",
  'MIGRATED_FROM_LEGACY_BOOKING',
  jsonb_build_object('source', b."source", 'legacyBookingStatus', b."status"),
  CURRENT_TIMESTAMP
FROM "diagnostic_center_encounters" e
JOIN "diagnostic_bookings" b ON b."id" = e."booking_id"
WHERE e."id" LIKE 'direct-%'
  AND NOT EXISTS (
    SELECT 1 FROM "diagnostic_center_encounter_events" ev
    WHERE ev."encounter_id" = e."id" AND ev."action" = 'MIGRATED_FROM_LEGACY_BOOKING'
  );

UPDATE "diagnostic_bookings" b
SET "status" = 'in_progress'
WHERE b."source" IN ('WALK_IN', 'PUBLIC_ONLINE')
  AND b."status" = 'completed'
  AND EXISTS (
    SELECT 1 FROM "diagnostic_center_encounters" e
    WHERE e."booking_id" = b."id" AND e."status" = 'IN_PROGRESS'
  );

