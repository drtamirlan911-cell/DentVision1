-- Public direct medical-lab customers receive a high-entropy access credential.
-- Only the SHA-256 hash is persisted; results remain hidden until independent QC and validation.
ALTER TABLE "medical_lab_direct_intakes"
  ADD COLUMN IF NOT EXISTS "statusTokenHash" CHAR(64);

DO $$ BEGIN
  ALTER TABLE "medical_lab_direct_intakes"
    ADD CONSTRAINT "medical_lab_direct_intakes_statusTokenHash_check"
    CHECK ("statusTokenHash" IS NULL OR "statusTokenHash" ~ '^[a-f0-9]{64}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMENT ON COLUMN "medical_lab_direct_intakes"."statusTokenHash" IS
  'SHA-256 hash of a high-entropy customer credential returned once at PUBLIC_ONLINE intake creation; raw credential is never stored.';
