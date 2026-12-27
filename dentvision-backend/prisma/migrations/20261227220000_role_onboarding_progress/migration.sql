CREATE TABLE "onboarding_progress" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "context_key" VARCHAR(240) NOT NULL,
  "organization_id" TEXT,
  "branch_id" TEXT,
  "role_key" VARCHAR(120) NOT NULL,
  "current_step" VARCHAR(32) NOT NULL DEFAULT 'welcome',
  "wizard_step" INTEGER NOT NULL DEFAULT 0,
  "tour_step" INTEGER NOT NULL DEFAULT 0,
  "completed_steps" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "welcome_dismissed" BOOLEAN NOT NULL DEFAULT false,
  "tour_completed" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "onboarding_progress_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "onboarding_progress_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "onboarding_progress_user_id_context_key_key"
  ON "onboarding_progress"("user_id", "context_key");

CREATE INDEX "onboarding_progress_organization_id_branch_id_idx"
  ON "onboarding_progress"("organization_id", "branch_id");
