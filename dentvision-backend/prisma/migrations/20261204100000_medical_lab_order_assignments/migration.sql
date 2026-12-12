-- Enforce the role scopes declared by the partner IAM registry:
-- organization roles see the laboratory, branch roles see one active laboratory
-- branch, and assigned clinical roles see only their own work items.

ALTER TABLE "medical_lab_orders"
  ADD COLUMN IF NOT EXISTS "laboratoryBranchId" TEXT;

-- Existing clinic-originated orders are assigned to the active default branch
-- of their receiving laboratory where that canonical organization exists.
UPDATE "medical_lab_orders" AS orders
SET "laboratoryBranchId" = default_branch."id"
FROM "organizations" AS organization
JOIN LATERAL (
  SELECT branch."id"
  FROM "branches" AS branch
  WHERE branch."organization_id" = organization."id"
    AND branch."active" = true
  ORDER BY branch."isDefault" DESC, branch."created_at" ASC
  LIMIT 1
) AS default_branch ON true
WHERE orders."labId" = organization."originalId"
  AND organization."type" = 'LABORATORY'
  AND organization."archivedAt" IS NULL
  AND orders."laboratoryBranchId" IS NULL;

CREATE INDEX IF NOT EXISTS "medical_lab_orders_laboratoryBranchId_status_idx"
  ON "medical_lab_orders"("laboratoryBranchId","status","createdAt");

DO $$ BEGIN
  ALTER TABLE "medical_lab_orders"
    ADD CONSTRAINT "medical_lab_orders_laboratoryBranchId_fkey"
    FOREIGN KEY ("laboratoryBranchId") REFERENCES "branches"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "medical_lab_order_assignments" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "labId" TEXT NOT NULL,
  "assignmentRole" TEXT NOT NULL,
  "assigneeUserId" TEXT NOT NULL,
  "assignedByUserId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "note" TEXT,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revokedByUserId" TEXT,
  "completedAt" TIMESTAMP(3),
  "completedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3),
  CONSTRAINT "medical_lab_order_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "medical_lab_order_assignments_role_check"
    CHECK ("assignmentRole" IN ('validator','doctor')),
  CONSTRAINT "medical_lab_order_assignments_status_check"
    CHECK ("status" IN ('active','revoked','completed'))
);

CREATE INDEX IF NOT EXISTS "medical_lab_order_assignments_assignee_status_idx"
  ON "medical_lab_order_assignments"("assigneeUserId","assignmentRole","status","assignedAt");
CREATE INDEX IF NOT EXISTS "medical_lab_order_assignments_lab_status_idx"
  ON "medical_lab_order_assignments"("labId","status","assignedAt");
CREATE INDEX IF NOT EXISTS "medical_lab_order_assignments_order_role_idx"
  ON "medical_lab_order_assignments"("orderId","assignmentRole","assignedAt");

-- At most one current assignee per workflow role; historical assignments stay
-- immutable and are retained with status=revoked.
CREATE UNIQUE INDEX IF NOT EXISTS "medical_lab_order_assignments_one_active_role_idx"
  ON "medical_lab_order_assignments"("orderId","assignmentRole")
  WHERE "status" = 'active';

DO $$ BEGIN
  ALTER TABLE "medical_lab_order_assignments"
    ADD CONSTRAINT "medical_lab_order_assignments_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "medical_lab_orders"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "medical_lab_order_assignments"
    ADD CONSTRAINT "medical_lab_order_assignments_labId_fkey"
    FOREIGN KEY ("labId") REFERENCES "laboratories"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "medical_lab_order_assignments"
    ADD CONSTRAINT "medical_lab_order_assignments_assigneeUserId_fkey"
    FOREIGN KEY ("assigneeUserId") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "medical_lab_order_assignments"
    ADD CONSTRAINT "medical_lab_order_assignments_assignedByUserId_fkey"
    FOREIGN KEY ("assignedByUserId") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "medical_lab_order_assignments"
    ADD CONSTRAINT "medical_lab_order_assignments_revokedByUserId_fkey"
    FOREIGN KEY ("revokedByUserId") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "medical_lab_order_assignments"
    ADD CONSTRAINT "medical_lab_order_assignments_completedByUserId_fkey"
    FOREIGN KEY ("completedByUserId") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
