ALTER TABLE "legal_partners"
ADD COLUMN IF NOT EXISTS "legalDetails" JSONB;
