-- Single-use, expiring capability for patient-account linking.
-- Only the SHA-256 digest is persisted; the raw token is shown once to clinic staff.
CREATE TABLE IF NOT EXISTS "patient_portal_link_tokens" (
  "id" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "createdById" TEXT,
  "tokenHash" VARCHAR(64) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "patient_portal_link_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "patient_portal_link_tokens_tokenHash_key"
  ON "patient_portal_link_tokens"("tokenHash");
CREATE INDEX IF NOT EXISTS "patient_portal_link_tokens_patientId_usedAt_idx"
  ON "patient_portal_link_tokens"("patientId", "usedAt");
CREATE INDEX IF NOT EXISTS "patient_portal_link_tokens_expiresAt_idx"
  ON "patient_portal_link_tokens"("expiresAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'patient_portal_link_tokens'
      AND constraint_name = 'patient_portal_link_tokens_patientId_fkey'
  ) THEN
    ALTER TABLE "patient_portal_link_tokens"
      ADD CONSTRAINT "patient_portal_link_tokens_patientId_fkey"
      FOREIGN KEY ("patientId") REFERENCES "patients"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'patient_portal_link_tokens'
      AND constraint_name = 'patient_portal_link_tokens_createdById_fkey'
  ) THEN
    ALTER TABLE "patient_portal_link_tokens"
      ADD CONSTRAINT "patient_portal_link_tokens_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
