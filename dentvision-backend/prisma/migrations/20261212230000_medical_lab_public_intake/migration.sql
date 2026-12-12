-- Allow public medical-laboratory requests to enter the direct enquiry queue
-- without creating a user or a synthetic staff actor.
ALTER TABLE "medical_lab_direct_intakes"
  ALTER COLUMN "createdByUserId" DROP NOT NULL;
ALTER TABLE "medical_lab_direct_intakes"
  DROP CONSTRAINT IF EXISTS "medical_lab_direct_intakes_createdByUserId_fkey";
ALTER TABLE "medical_lab_direct_intakes"
  ADD CONSTRAINT "medical_lab_direct_intakes_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "medical_lab_direct_intake_events"
  ALTER COLUMN "actorUserId" DROP NOT NULL;
ALTER TABLE "medical_lab_direct_intake_events"
  DROP CONSTRAINT IF EXISTS "medical_lab_direct_intake_events_actorUserId_fkey";
ALTER TABLE "medical_lab_direct_intake_events"
  ADD CONSTRAINT "medical_lab_direct_intake_events_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMENT ON COLUMN "medical_lab_direct_intakes"."createdByUserId" IS
  'Null only for unauthenticated PUBLIC_ONLINE customer requests; staff walk-in records retain their creator.';
COMMENT ON COLUMN "medical_lab_direct_intake_events"."actorUserId" IS
  'Null only for a public customer-originated event; authenticated lifecycle changes retain their actor.';
