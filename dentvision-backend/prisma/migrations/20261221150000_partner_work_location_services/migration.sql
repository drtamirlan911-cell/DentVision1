-- A location exposes only selected services from the existing vertical catalogue.
-- The three explicit foreign keys keep service ownership anchored in the legacy
-- DiagnosticCenter/Laboratory entities linked by Organization.originalType/originalId.
CREATE TABLE IF NOT EXISTS "partner_work_location_services" (
  "id" TEXT NOT NULL,
  "location_id" TEXT NOT NULL,
  "vertical" TEXT NOT NULL,
  "diagnostic_study_id" TEXT,
  "laboratory_test_id" TEXT,
  "dental_lab_service_id" TEXT,
  "price_minor_override" BIGINT,
  "turnaround_value" INTEGER,
  "turnaround_unit" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by_user_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_work_location_services_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_work_location_services_location_fkey"
    FOREIGN KEY ("location_id") REFERENCES "partner_work_locations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "partner_work_location_services_diagnostic_study_fkey"
    FOREIGN KEY ("diagnostic_study_id") REFERENCES "diagnostic_studies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "partner_work_location_services_laboratory_test_fkey"
    FOREIGN KEY ("laboratory_test_id") REFERENCES "laboratory_tests"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "partner_work_location_services_dental_lab_service_fkey"
    FOREIGN KEY ("dental_lab_service_id") REFERENCES "dental_lab_services"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "partner_work_location_services_vertical_check"
    CHECK (
      ("vertical" = 'DIAGNOSTIC_STUDY' AND "diagnostic_study_id" IS NOT NULL AND "laboratory_test_id" IS NULL AND "dental_lab_service_id" IS NULL)
      OR
      ("vertical" = 'MEDICAL_LAB_TEST' AND "diagnostic_study_id" IS NULL AND "laboratory_test_id" IS NOT NULL AND "dental_lab_service_id" IS NULL)
      OR
      ("vertical" = 'DENTAL_LAB_SERVICE' AND "diagnostic_study_id" IS NULL AND "laboratory_test_id" IS NULL AND "dental_lab_service_id" IS NOT NULL)
    ),
  CONSTRAINT "partner_work_location_services_price_override_check"
    CHECK ("price_minor_override" IS NULL OR "price_minor_override" >= 0),
  CONSTRAINT "partner_work_location_services_turnaround_check"
    CHECK ("turnaround_value" IS NULL OR "turnaround_value" >= 0),
  CONSTRAINT "partner_work_location_services_turnaround_unit_check"
    CHECK ("turnaround_unit" IS NULL OR "turnaround_unit" IN ('MINUTES','HOURS','DAYS'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "partner_work_location_services_location_diagnostic_active_key"
  ON "partner_work_location_services"("location_id","diagnostic_study_id")
  WHERE "is_active" = true AND "diagnostic_study_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "partner_work_location_services_location_medical_test_active_key"
  ON "partner_work_location_services"("location_id","laboratory_test_id")
  WHERE "is_active" = true AND "laboratory_test_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "partner_work_location_services_location_dental_active_key"
  ON "partner_work_location_services"("location_id","dental_lab_service_id")
  WHERE "is_active" = true AND "dental_lab_service_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "partner_work_location_services_location_active_idx"
  ON "partner_work_location_services"("location_id","is_active");
