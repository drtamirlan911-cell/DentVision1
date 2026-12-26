-- Many-to-many clinic ↔ partner commercial relationships.
-- This is deliberately separate from Person/PersonRole membership and referrals.
CREATE TABLE IF NOT EXISTS "partner_connections" (
  "id" TEXT NOT NULL,
  "clinic_organization_id" TEXT NOT NULL,
  "partner_organization_id" TEXT NOT NULL,
  "requested_by_organization_id" TEXT NOT NULL,
  "requested_to_organization_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "message" TEXT,
  "requested_by_user_id" TEXT NOT NULL,
  "responded_by_user_id" TEXT,
  "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "responded_at" TIMESTAMP(3),
  "activated_at" TIMESTAMP(3),
  "paused_at" TIMESTAMP(3),
  "terminated_at" TIMESTAMP(3),
  "expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_connections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_connections_clinic_fkey"
    FOREIGN KEY ("clinic_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_connections_partner_fkey"
    FOREIGN KEY ("partner_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_connections_requested_by_fkey"
    FOREIGN KEY ("requested_by_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_connections_requested_to_fkey"
    FOREIGN KEY ("requested_to_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_connections_status_check"
    CHECK ("status" IN ('REQUESTED','ACTIVE','PAUSED','REJECTED','TERMINATED','EXPIRED')),
  CONSTRAINT "partner_connections_endpoints_check"
    CHECK (
      ("requested_by_organization_id" = "clinic_organization_id" AND "requested_to_organization_id" = "partner_organization_id")
      OR
      ("requested_by_organization_id" = "partner_organization_id" AND "requested_to_organization_id" = "clinic_organization_id")
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS "partner_connections_clinic_partner_key"
  ON "partner_connections"("clinic_organization_id","partner_organization_id");
CREATE INDEX IF NOT EXISTS "partner_connections_clinic_status_updated_idx"
  ON "partner_connections"("clinic_organization_id","status","updated_at");
CREATE INDEX IF NOT EXISTS "partner_connections_partner_status_updated_idx"
  ON "partner_connections"("partner_organization_id","status","updated_at");
CREATE INDEX IF NOT EXISTS "partner_connections_requested_to_status_requested_idx"
  ON "partner_connections"("requested_to_organization_id","status","requested_at");

CREATE TABLE IF NOT EXISTS "partner_connection_scopes" (
  "id" TEXT NOT NULL,
  "connection_id" TEXT NOT NULL,
  "clinic_branch_id" TEXT,
  "partner_work_location_id" TEXT,
  "service_categories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_connection_scopes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_connection_scopes_connection_fkey"
    FOREIGN KEY ("connection_id") REFERENCES "partner_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "partner_connection_scopes_clinic_branch_fkey"
    FOREIGN KEY ("clinic_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_connection_scopes_work_location_fkey"
    FOREIGN KEY ("partner_work_location_id") REFERENCES "partner_work_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "partner_connection_scopes_connection_pair_active_key"
  ON "partner_connection_scopes"(
    "connection_id",
    COALESCE("clinic_branch_id",''),
    COALESCE("partner_work_location_id",'')
  ) WHERE "active" = true;
CREATE INDEX IF NOT EXISTS "partner_connection_scopes_connection_active_idx"
  ON "partner_connection_scopes"("connection_id","active");
CREATE INDEX IF NOT EXISTS "partner_connection_scopes_clinic_branch_idx"
  ON "partner_connection_scopes"("clinic_branch_id");
CREATE INDEX IF NOT EXISTS "partner_connection_scopes_partner_location_idx"
  ON "partner_connection_scopes"("partner_work_location_id");

CREATE TABLE IF NOT EXISTS "partner_connection_events" (
  "id" TEXT NOT NULL,
  "connection_id" TEXT NOT NULL,
  "actor_organization_id" TEXT NOT NULL,
  "actor_user_id" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "from_status" TEXT,
  "to_status" TEXT NOT NULL,
  "note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_connection_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_connection_events_connection_fkey"
    FOREIGN KEY ("connection_id") REFERENCES "partner_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "partner_connection_events_actor_fkey"
    FOREIGN KEY ("actor_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "partner_connection_events_connection_created_idx"
  ON "partner_connection_events"("connection_id","created_at");
CREATE INDEX IF NOT EXISTS "partner_connection_events_actor_created_idx"
  ON "partner_connection_events"("actor_organization_id","created_at");

CREATE TABLE IF NOT EXISTS "partner_agreements" (
  "id" TEXT NOT NULL,
  "connection_id" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "terms" JSONB NOT NULL,
  "created_by_organization_id" TEXT NOT NULL,
  "created_by_user_id" TEXT NOT NULL,
  "accepted_by_organization_id" TEXT,
  "accepted_by_user_id" TEXT,
  "effective_at" TIMESTAMP(3),
  "expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_agreements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_agreements_connection_fkey"
    FOREIGN KEY ("connection_id") REFERENCES "partner_connections"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_agreements_created_by_org_fkey"
    FOREIGN KEY ("created_by_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_agreements_accepted_by_org_fkey"
    FOREIGN KEY ("accepted_by_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_agreements_status_check"
    CHECK ("status" IN ('DRAFT','PENDING_COUNTERPART','ACTIVE','SUPERSEDED','CANCELLED','REJECTED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "partner_agreements_connection_version_key"
  ON "partner_agreements"("connection_id","version");
CREATE INDEX IF NOT EXISTS "partner_agreements_connection_status_version_idx"
  ON "partner_agreements"("connection_id","status","version");
