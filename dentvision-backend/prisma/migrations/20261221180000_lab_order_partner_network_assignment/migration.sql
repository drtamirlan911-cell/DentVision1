-- Add immutable partner-network assignment and price snapshots to clinic LabOrders.
-- Existing orders are historical/unassigned; do not infer a partner for them.
ALTER TABLE "lab_orders"
  ADD COLUMN IF NOT EXISTS "partner_connection_id" TEXT,
  ADD COLUMN IF NOT EXISTS "partner_work_location_id" TEXT,
  ADD COLUMN IF NOT EXISTS "partner_service_mapping_id" TEXT,
  ADD COLUMN IF NOT EXISTS "partner_agreement_id" TEXT,
  ADD COLUMN IF NOT EXISTS "partner_agreement_version" INTEGER,
  ADD COLUMN IF NOT EXISTS "partner_price_minor_snapshot" BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_orders_partner_connection_fkey') THEN
    ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_partner_connection_fkey"
      FOREIGN KEY ("partner_connection_id") REFERENCES "partner_connections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_orders_partner_work_location_fkey') THEN
    ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_partner_work_location_fkey"
      FOREIGN KEY ("partner_work_location_id") REFERENCES "partner_work_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_orders_partner_service_mapping_fkey') THEN
    ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_partner_service_mapping_fkey"
      FOREIGN KEY ("partner_service_mapping_id") REFERENCES "partner_work_location_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_orders_partner_agreement_fkey') THEN
    ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_partner_agreement_fkey"
      FOREIGN KEY ("partner_agreement_id") REFERENCES "partner_agreements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "lab_orders" DROP CONSTRAINT IF EXISTS "lab_orders_partner_assignment_complete_check";
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_partner_assignment_complete_check"
  CHECK (
    ("partner_connection_id" IS NULL AND "partner_work_location_id" IS NULL AND "partner_service_mapping_id" IS NULL)
    OR
    ("partner_connection_id" IS NOT NULL AND "partner_work_location_id" IS NOT NULL AND "partner_service_mapping_id" IS NOT NULL)
  );

ALTER TABLE "lab_orders" DROP CONSTRAINT IF EXISTS "lab_orders_partner_agreement_snapshot_check";
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_partner_agreement_snapshot_check"
  CHECK (
    ("partner_agreement_id" IS NULL AND "partner_agreement_version" IS NULL)
    OR
    ("partner_agreement_id" IS NOT NULL AND "partner_agreement_version" IS NOT NULL AND "partner_agreement_version" > 0)
  );

ALTER TABLE "lab_orders" DROP CONSTRAINT IF EXISTS "lab_orders_partner_price_snapshot_check";
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_partner_price_snapshot_check"
  CHECK ("partner_price_minor_snapshot" IS NULL OR "partner_price_minor_snapshot" >= 0);

CREATE INDEX IF NOT EXISTS "lab_orders_partner_connection_id_idx" ON "lab_orders"("partner_connection_id");
CREATE INDEX IF NOT EXISTS "lab_orders_partner_work_location_id_idx" ON "lab_orders"("partner_work_location_id");
CREATE INDEX IF NOT EXISTS "lab_orders_partner_service_mapping_id_idx" ON "lab_orders"("partner_service_mapping_id");
CREATE INDEX IF NOT EXISTS "lab_orders_partner_agreement_id_idx" ON "lab_orders"("partner_agreement_id");
