ALTER TABLE "legal_documents"
  ADD COLUMN "ecpVerificationStatus" TEXT,
  ADD COLUMN "ecpVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "ecpCertificateFingerprint" TEXT,
  ADD COLUMN "ecpSignedPayloadHash" TEXT;

CREATE INDEX "legal_documents_ecpVerificationStatus_idx"
  ON "legal_documents"("ecpVerificationStatus");
