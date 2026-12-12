-- Independent medical-laboratory reception intake.
-- This is a customer enquiry, not a clinical order: no clinic, patient, doctor or referral FK.
CREATE TABLE IF NOT EXISTS "medical_lab_direct_intakes" (
  "id" TEXT NOT NULL,
  "labId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "testId" TEXT NOT NULL,
  "testNameSnapshot" TEXT NOT NULL,
  "priceMinorSnapshot" BIGINT,
  "customerName" TEXT NOT NULL,
  "customerPhone" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'WALK_IN',
  "status" TEXT NOT NULL DEFAULT 'pending',
  "privacyNoticeAcceptedAt" TIMESTAMP(3) NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "medical_lab_direct_intakes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "medical_lab_direct_intakes_source_check" CHECK ("source" IN ('WALK_IN', 'PUBLIC_ONLINE')),
  CONSTRAINT "medical_lab_direct_intakes_status_check" CHECK ("status" IN ('pending', 'contacted', 'rejected', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS "medical_lab_direct_intakes_lab_status_created_idx"
  ON "medical_lab_direct_intakes"("labId", "status", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "medical_lab_direct_intakes_branch_status_created_idx"
  ON "medical_lab_direct_intakes"("branchId", "status", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "medical_lab_direct_intakes_testId_idx"
  ON "medical_lab_direct_intakes"("testId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_direct_intakes_labId_fkey') THEN
    ALTER TABLE "medical_lab_direct_intakes"
      ADD CONSTRAINT "medical_lab_direct_intakes_labId_fkey"
      FOREIGN KEY ("labId") REFERENCES "laboratories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_direct_intakes_branchId_fkey') THEN
    ALTER TABLE "medical_lab_direct_intakes"
      ADD CONSTRAINT "medical_lab_direct_intakes_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_direct_intakes_testId_fkey') THEN
    ALTER TABLE "medical_lab_direct_intakes"
      ADD CONSTRAINT "medical_lab_direct_intakes_testId_fkey"
      FOREIGN KEY ("testId") REFERENCES "laboratory_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_direct_intakes_createdByUserId_fkey') THEN
    ALTER TABLE "medical_lab_direct_intakes"
      ADD CONSTRAINT "medical_lab_direct_intakes_createdByUserId_fkey"
      FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_direct_intakes_updatedByUserId_fkey') THEN
    ALTER TABLE "medical_lab_direct_intakes"
      ADD CONSTRAINT "medical_lab_direct_intakes_updatedByUserId_fkey"
      FOREIGN KEY ("updatedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

COMMENT ON TABLE "medical_lab_direct_intakes" IS
  'Partner-owned walk-in enquiries; never a substitute for a clinic-originated or clinician-authorized medical laboratory order.';

CREATE TABLE IF NOT EXISTS "medical_lab_direct_intake_events" (
  "id" TEXT NOT NULL,
  "intakeId" TEXT NOT NULL,
  "labId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "medical_lab_direct_intake_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "medical_lab_direct_intake_events_intake_created_idx"
  ON "medical_lab_direct_intake_events"("intakeId", "createdAt");
CREATE INDEX IF NOT EXISTS "medical_lab_direct_intake_events_lab_created_idx"
  ON "medical_lab_direct_intake_events"("labId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_direct_intake_events_intakeId_fkey') THEN
    ALTER TABLE "medical_lab_direct_intake_events"
      ADD CONSTRAINT "medical_lab_direct_intake_events_intakeId_fkey"
      FOREIGN KEY ("intakeId") REFERENCES "medical_lab_direct_intakes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_direct_intake_events_labId_fkey') THEN
    ALTER TABLE "medical_lab_direct_intake_events"
      ADD CONSTRAINT "medical_lab_direct_intake_events_labId_fkey"
      FOREIGN KEY ("labId") REFERENCES "laboratories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_direct_intake_events_branchId_fkey') THEN
    ALTER TABLE "medical_lab_direct_intake_events"
      ADD CONSTRAINT "medical_lab_direct_intake_events_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_direct_intake_events_actorUserId_fkey') THEN
    ALTER TABLE "medical_lab_direct_intake_events"
      ADD CONSTRAINT "medical_lab_direct_intake_events_actorUserId_fkey"
      FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
