-- Scoped access changes require acceptance from the other side of the connection.
CREATE TABLE IF NOT EXISTS "partner_connection_scope_proposals" (
  "id" TEXT NOT NULL,
  "connection_id" TEXT NOT NULL,
  "proposed_by_organization_id" TEXT NOT NULL,
  "proposed_by_user_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "scope_snapshot" JSONB NOT NULL,
  "decided_by_organization_id" TEXT,
  "decided_by_user_id" TEXT,
  "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decided_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_connection_scope_proposals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_connection_scope_proposals_connection_fkey"
    FOREIGN KEY ("connection_id") REFERENCES "partner_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "partner_connection_scope_proposals_proposer_fkey"
    FOREIGN KEY ("proposed_by_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_connection_scope_proposals_decider_fkey"
    FOREIGN KEY ("decided_by_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "partner_connection_scope_proposals_status_check"
    CHECK ("status" IN ('PENDING','APPROVED','REJECTED','SUPERSEDED'))
);
CREATE INDEX IF NOT EXISTS "partner_connection_scope_proposals_connection_status_requested_idx"
  ON "partner_connection_scope_proposals"("connection_id","status","requested_at");
CREATE INDEX IF NOT EXISTS "partner_connection_scope_proposals_proposer_status_idx"
  ON "partner_connection_scope_proposals"("proposed_by_organization_id","status");
