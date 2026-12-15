-- Enable independently acquired medical-lab walk-in customers to enter the same audited
-- specimen/result/QC workflow, without fabricating a clinic or patient.
ALTER TABLE "laboratory_tests"
  ADD COLUMN IF NOT EXISTS "directOrderingEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "prescriptionRequired" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "preparationInstructions" TEXT;

ALTER TABLE "medical_lab_orders" ALTER COLUMN "clinicId" DROP NOT NULL;
ALTER TABLE "medical_lab_orders" DROP CONSTRAINT IF EXISTS "medical_lab_orders_clinicId_fkey";
ALTER TABLE "medical_lab_orders"
  ADD CONSTRAINT "medical_lab_orders_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "clinics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "medical_lab_orders"
  ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'CLINIC_REFERRAL',
  ADD COLUMN IF NOT EXISTS "directCustomerName" TEXT,
  ADD COLUMN IF NOT EXISTS "directCustomerPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "privacyNoticeAcceptedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "identityVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "identityVerifiedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceIntakeId" TEXT;

DO $$ BEGIN
  ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_source_check"
    CHECK ("source" IN ('CLINIC_REFERRAL', 'WALK_IN', 'PUBLIC_ONLINE'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_identityVerifiedByUserId_fkey"
    FOREIGN KEY ("identityVerifiedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_sourceIntakeId_fkey"
    FOREIGN KEY ("sourceIntakeId") REFERENCES "medical_lab_direct_intakes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "medical_lab_orders_sourceIntakeId_key" ON "medical_lab_orders"("sourceIntakeId");
CREATE INDEX IF NOT EXISTS "medical_lab_orders_lab_branch_status_created_idx"
  ON "medical_lab_orders"("labId","laboratoryBranchId","status","createdAt" DESC);
CREATE INDEX IF NOT EXISTS "laboratory_tests_directOrderingEnabled_idx"
  ON "laboratory_tests"("labId","directOrderingEnabled","active");

ALTER TABLE "medical_lab_events" ALTER COLUMN "clinicId" DROP NOT NULL;
ALTER TABLE "medical_lab_events" DROP CONSTRAINT IF EXISTS "medical_lab_events_clinicId_fkey";
ALTER TABLE "medical_lab_events"
  ADD CONSTRAINT "medical_lab_events_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "clinics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "medical_lab_direct_intakes" DROP CONSTRAINT IF EXISTS "medical_lab_direct_intakes_status_check";
ALTER TABLE "medical_lab_direct_intakes"
  ADD CONSTRAINT "medical_lab_direct_intakes_status_check"
  CHECK ("status" IN ('pending', 'contacted', 'rejected', 'cancelled', 'converted'));

COMMENT ON COLUMN "laboratory_tests"."directOrderingEnabled" IS
  'Explicit opt-in by the laboratory owner/admin; false by default. Does not override legal or clinical requirements.';
COMMENT ON COLUMN "medical_lab_orders"."clinicId" IS
  'Nullable only for partner-owned direct orders. A null clinicId never authorizes clinic access.';
COMMENT ON COLUMN "medical_lab_orders"."sourceIntakeId" IS
  'Unique source walk-in intake converted to this order; used for idempotency and provenance.';
