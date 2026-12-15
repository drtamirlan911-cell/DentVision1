CREATE UNIQUE INDEX IF NOT EXISTS "users_single_platform_owner_idx"
  ON "users" ("role")
  WHERE "role" = 'PLATFORM_OWNER';
