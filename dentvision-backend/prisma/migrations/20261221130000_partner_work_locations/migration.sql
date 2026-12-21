-- Partner work locations are a public/service geography layer, not a second branch or tenant registry.
-- OWN_BRANCH points at the existing operational Branch. Hosted/mobile/delivery points
-- do not create billable branches or staff workspaces.
CREATE TABLE IF NOT EXISTS "partner_work_locations" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "branch_id" TEXT,
  "location_type" TEXT NOT NULL DEFAULT 'OWN_BRANCH',
  "name" TEXT NOT NULL,
  "city" TEXT,
  "address" TEXT,
  "latitude" DECIMAL(9,6),
  "longitude" DECIMAL(9,6),
  "contact_phone" TEXT,
  "service_categories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "service_modes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "service_area" JSONB,
  "working_hours" JSONB,
  "host_organization_id" TEXT,
  "host_branch_id" TEXT,
  "host_approval_status" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  "publication_status" TEXT NOT NULL DEFAULT 'DRAFT',
  "is_address_public" BOOLEAN NOT NULL DEFAULT false,
  "is_contact_public" BOOLEAN NOT NULL DEFAULT false,
  "created_by_user_id" TEXT NOT NULL,
  "reviewed_by_user_id" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archived_at" TIMESTAMP(3),
  CONSTRAINT "partner_work_locations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_work_locations_organization_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "partner_work_locations_branch_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "partner_work_locations_host_organization_fkey"
    FOREIGN KEY ("host_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_work_locations_host_branch_fkey"
    FOREIGN KEY ("host_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_work_locations_location_type_check"
    CHECK ("location_type" IN ('OWN_BRANCH','HOSTED_AT_CLINIC','MOBILE_SERVICE','DELIVERY_AREA','PICKUP_POINT')),
  CONSTRAINT "partner_work_locations_host_status_check"
    CHECK ("host_approval_status" IN ('NOT_REQUIRED','PENDING','APPROVED','REJECTED')),
  CONSTRAINT "partner_work_locations_publication_status_check"
    CHECK ("publication_status" IN ('DRAFT','PENDING_REVIEW','VERIFIED','REJECTED','SUSPENDED')),
  CONSTRAINT "partner_work_locations_coordinates_pair_check"
    CHECK (("latitude" IS NULL AND "longitude" IS NULL) OR ("latitude" IS NOT NULL AND "longitude" IS NOT NULL)),
  CONSTRAINT "partner_work_locations_latitude_range_check"
    CHECK ("latitude" IS NULL OR ("latitude" >= -90 AND "latitude" <= 90)),
  CONSTRAINT "partner_work_locations_longitude_range_check"
    CHECK ("longitude" IS NULL OR ("longitude" >= -180 AND "longitude" <= 180)),
  CONSTRAINT "partner_work_locations_host_branch_pair_check"
    CHECK ("host_branch_id" IS NULL OR "host_organization_id" IS NOT NULL),
  CONSTRAINT "partner_work_locations_owner_branch_check"
    CHECK (
      ("location_type" = 'OWN_BRANCH' AND "branch_id" IS NOT NULL AND "host_organization_id" IS NULL AND "host_approval_status" = 'NOT_REQUIRED')
      OR
      ("location_type" = 'HOSTED_AT_CLINIC' AND "branch_id" IS NULL AND "host_organization_id" IS NOT NULL AND "host_approval_status" <> 'NOT_REQUIRED')
      OR
      ("location_type" IN ('MOBILE_SERVICE','DELIVERY_AREA','PICKUP_POINT') AND "branch_id" IS NULL AND "host_organization_id" IS NULL AND "host_branch_id" IS NULL AND "host_approval_status" = 'NOT_REQUIRED')
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS "partner_work_locations_branch_id_key"
  ON "partner_work_locations"("branch_id");
CREATE INDEX IF NOT EXISTS "partner_work_locations_org_publication_archived_idx"
  ON "partner_work_locations"("organization_id","publication_status","archived_at");
CREATE INDEX IF NOT EXISTS "partner_work_locations_org_type_idx"
  ON "partner_work_locations"("organization_id","location_type");
CREATE INDEX IF NOT EXISTS "partner_work_locations_city_publication_idx"
  ON "partner_work_locations"("city","publication_status");
CREATE INDEX IF NOT EXISTS "partner_work_locations_host_approval_idx"
  ON "partner_work_locations"("host_organization_id","host_approval_status");
CREATE INDEX IF NOT EXISTS "partner_work_locations_host_branch_idx"
  ON "partner_work_locations"("host_branch_id");
CREATE INDEX IF NOT EXISTS "partner_work_locations_geo_idx"
  ON "partner_work_locations"("latitude","longitude");
