-- Audit rows need an explicit workspace scope. A NULL clinicId is not proof
-- that an event belongs to the platform: independent partner organizations
-- also operate without a clinic.
ALTER TABLE "audit_logs"
  ADD COLUMN IF NOT EXISTS "scopeType" TEXT NOT NULL DEFAULT 'UNSCOPED',
  ADD COLUMN IF NOT EXISTS "scopeId" TEXT;

-- Existing clinic-linked events can be attributed safely.
UPDATE "audit_logs"
SET "scopeType" = 'CLINIC',
    "scopeId" = "clinicId"
WHERE "clinicId" IS NOT NULL;

-- Only unambiguous platform governance actions are backfilled as platform.
-- Other historical NULL-clinic rows remain UNSCOPED and are not exposed to
-- the platform owner until their origin can be established.
UPDATE "audit_logs"
SET "scopeType" = 'PLATFORM',
    "scopeId" = 'platform'
WHERE "clinicId" IS NULL
  AND "action" LIKE 'admin.%';

-- Authentication events are platform-scoped only when their actor's global
-- account role is a platform operator; tenant and partner logins remain
-- unscoped unless a future request-context audit records their scope.
UPDATE "audit_logs" a
SET "scopeType" = 'PLATFORM',
    "scopeId" = 'platform'
FROM "users" u
WHERE a."userId" = u."id"
  AND a."clinicId" IS NULL
  AND a."action" IN ('auth.login', 'auth.google_login', 'auth.google_signup')
  AND u."role"::text IN ('SUPERADMIN', 'PLATFORM_OWNER');

CREATE INDEX IF NOT EXISTS "audit_logs_scopeType_scopeId_createdAt_idx"
  ON "audit_logs" ("scopeType", "scopeId", "createdAt");
