-- A dedicated platform-owner principal is distinct from operational SUPERADMIN accounts.
-- The partial unique index guarantees that no more than one owner identity can exist.
ALTER TABLE "users"
  ADD COLUMN "is_platform_owner" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "users_single_platform_owner_idx"
  ON "users" ("is_platform_owner")
  WHERE "is_platform_owner" = true;
