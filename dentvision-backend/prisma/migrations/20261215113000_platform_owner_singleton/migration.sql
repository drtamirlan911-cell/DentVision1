-- Keep a single partial unique index for the singleton owner identity.
-- The preceding migration used the older index name; remove it before creating
-- the canonical name so repeated deployment history does not leave two indexes.
DROP INDEX IF EXISTS "users_single_platform_owner_idx";
CREATE UNIQUE INDEX IF NOT EXISTS "users_single_platform_owner_role_idx"
  ON "users" ("role")
  WHERE "role" = 'PLATFORM_OWNER';
