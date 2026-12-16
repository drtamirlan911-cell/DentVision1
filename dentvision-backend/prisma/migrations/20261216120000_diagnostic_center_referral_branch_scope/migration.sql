-- Keep the referring clinic branch and the receiving diagnostic-center
-- branch as separate data scopes. Referral.branch_id remains clinic-owned.
ALTER TABLE "referrals"
  ADD COLUMN IF NOT EXISTS "center_branch_id" TEXT;

-- Backfill only when an existing centre has one unambiguous active branch:
-- its unique active default branch, or its only active branch. Never guess
-- between several active branches with no unique default.
WITH active_branch_counts AS (
  SELECT
    "organization_id",
    COUNT(*) FILTER (WHERE "active" = true) AS active_count,
    COUNT(*) FILTER (WHERE "active" = true AND "isDefault" = true) AS active_default_count
  FROM "branches"
  WHERE "organization_id" IS NOT NULL
  GROUP BY "organization_id"
),
resolved_center_branch AS (
  SELECT
    b."organization_id",
    CASE
      WHEN c.active_default_count = 1
        THEN MAX(b."id") FILTER (WHERE b."active" = true AND b."isDefault" = true)
      WHEN c.active_count = 1
        THEN MAX(b."id") FILTER (WHERE b."active" = true)
      ELSE NULL
    END AS center_branch_id
  FROM "branches" b
  JOIN active_branch_counts c ON c."organization_id" = b."organization_id"
  GROUP BY b."organization_id", c.active_count, c.active_default_count
)
UPDATE "referrals" r
SET "center_branch_id" = resolved.center_branch_id
FROM "organizations" o
JOIN resolved_center_branch resolved ON resolved."organization_id" = o."id"
WHERE r."centerId" = o."originalId"
  AND o."type" = 'DIAGNOSTIC_CENTER'
  AND o."originalType" = 'DiagnosticCenter'
  AND o."archivedAt" IS NULL
  AND r."centerId" IS NOT NULL
  AND r."center_branch_id" IS NULL
  AND resolved.center_branch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS "referrals_centerId_center_branch_id_status_createdAt_idx"
  ON "referrals" ("centerId", "center_branch_id", "status", "createdAt" DESC);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'referrals_center_branch_id_fkey'
  ) THEN
    ALTER TABLE "referrals"
      ADD CONSTRAINT "referrals_center_branch_id_fkey"
      FOREIGN KEY ("center_branch_id") REFERENCES "branches"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- The foreign key only proves that a branch exists. This trigger additionally
-- proves that it belongs to this referral's receiving diagnostic center and
-- remains active at the time the center branch is assigned.
CREATE OR REPLACE FUNCTION enforce_referral_center_branch_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  center_organization_id TEXT;
  branch_organization_id TEXT;
  branch_is_active BOOLEAN;
BEGIN
  IF NEW."center_branch_id" IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW."centerId" IS NULL THEN
    RAISE EXCEPTION 'referral center branch requires a diagnostic center';
  END IF;

  SELECT o."id"
    INTO center_organization_id
  FROM "organizations" o
  WHERE o."type" = 'DIAGNOSTIC_CENTER'
    AND o."originalType" = 'DiagnosticCenter'
    AND o."originalId" = NEW."centerId"
    AND o."archivedAt" IS NULL
  LIMIT 1;

  SELECT b."organization_id", b."active"
    INTO branch_organization_id, branch_is_active
  FROM "branches" b
  WHERE b."id" = NEW."center_branch_id"
  LIMIT 1;

  IF center_organization_id IS NULL
    OR branch_organization_id IS DISTINCT FROM center_organization_id
    OR branch_is_active IS DISTINCT FROM TRUE
  THEN
    RAISE EXCEPTION 'referral center branch does not belong to an active branch of the receiving center';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS referrals_center_branch_consistency ON "referrals";

CREATE TRIGGER referrals_center_branch_consistency
BEFORE INSERT OR UPDATE OF "centerId", "center_branch_id"
ON "referrals"
FOR EACH ROW
EXECUTE FUNCTION enforce_referral_center_branch_consistency();
