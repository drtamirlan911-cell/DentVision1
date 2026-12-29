-- Immutable partner-network assignment and commercial snapshots for clinical medical-lab orders.
-- Historical orders stay untouched; only new partner-linked orders receive these references.
ALTER TABLE "medical_lab_orders"
  ADD COLUMN IF NOT EXISTS "clinicBranchId" TEXT,
  ADD COLUMN IF NOT EXISTS "partnerConnectionId" TEXT,
  ADD COLUMN IF NOT EXISTS "partnerWorkLocationId" TEXT,
  ADD COLUMN IF NOT EXISTS "partnerServiceMappingId" TEXT,
  ADD COLUMN IF NOT EXISTS "partnerAgreementId" TEXT,
  ADD COLUMN IF NOT EXISTS "partnerAgreementVersion" INTEGER,
  ADD COLUMN IF NOT EXISTS "partnerPriceMinorSnapshot" BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_orders_clinic_branch_fkey') THEN
    ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_clinic_branch_fkey"
      FOREIGN KEY ("clinicBranchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_orders_partner_connection_fkey') THEN
    ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_partner_connection_fkey"
      FOREIGN KEY ("partnerConnectionId") REFERENCES "partner_connections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_orders_partner_location_fkey') THEN
    ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_partner_location_fkey"
      FOREIGN KEY ("partnerWorkLocationId") REFERENCES "partner_work_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_orders_partner_service_fkey') THEN
    ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_partner_service_fkey"
      FOREIGN KEY ("partnerServiceMappingId") REFERENCES "partner_work_location_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medical_lab_orders_partner_agreement_fkey') THEN
    ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_partner_agreement_fkey"
      FOREIGN KEY ("partnerAgreementId") REFERENCES "partner_agreements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "medical_lab_orders" DROP CONSTRAINT IF EXISTS "medical_lab_orders_partner_assignment_complete_check";
ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_partner_assignment_complete_check"
  CHECK (
    ("partnerConnectionId" IS NULL AND "partnerWorkLocationId" IS NULL AND "partnerServiceMappingId" IS NULL)
    OR
    ("partnerConnectionId" IS NOT NULL AND "partnerWorkLocationId" IS NOT NULL
      AND "partnerServiceMappingId" IS NOT NULL AND "clinicBranchId" IS NOT NULL)
  );

ALTER TABLE "medical_lab_orders" DROP CONSTRAINT IF EXISTS "medical_lab_orders_partner_agreement_snapshot_check";
ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_partner_agreement_snapshot_check"
  CHECK (
    ("partnerAgreementId" IS NULL AND "partnerAgreementVersion" IS NULL)
    OR
    ("partnerAgreementId" IS NOT NULL AND "partnerAgreementVersion" IS NOT NULL AND "partnerAgreementVersion" > 0)
  );

ALTER TABLE "medical_lab_orders" DROP CONSTRAINT IF EXISTS "medical_lab_orders_partner_price_snapshot_check";
ALTER TABLE "medical_lab_orders" ADD CONSTRAINT "medical_lab_orders_partner_price_snapshot_check"
  CHECK ("partnerPriceMinorSnapshot" IS NULL OR "partnerPriceMinorSnapshot" >= 0);

CREATE INDEX IF NOT EXISTS "medical_lab_orders_clinic_branch_created_idx"
  ON "medical_lab_orders"("clinicBranchId","createdAt");
CREATE INDEX IF NOT EXISTS "medical_lab_orders_partner_connection_idx"
  ON "medical_lab_orders"("partnerConnectionId");
CREATE INDEX IF NOT EXISTS "medical_lab_orders_partner_location_idx"
  ON "medical_lab_orders"("partnerWorkLocationId");
CREATE INDEX IF NOT EXISTS "medical_lab_orders_partner_service_idx"
  ON "medical_lab_orders"("partnerServiceMappingId");
CREATE INDEX IF NOT EXISTS "medical_lab_orders_partner_agreement_idx"
  ON "medical_lab_orders"("partnerAgreementId");
