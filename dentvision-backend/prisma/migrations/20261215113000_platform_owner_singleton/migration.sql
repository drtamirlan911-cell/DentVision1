-- There must be exactly one platform-owner identity at most.
-- Operational SUPERADMIN accounts remain separate and can be managed by the owner.
CREATE UNIQUE INDEX "users_single_platform_owner_role_idx"
  ON "users" ("role")
  WHERE "role" = 'PLATFORM_OWNER';
