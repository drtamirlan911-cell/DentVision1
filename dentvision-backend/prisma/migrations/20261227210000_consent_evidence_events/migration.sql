CREATE TABLE "consent_events" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "type" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "accepted" BOOLEAN NOT NULL,
  "documentHash" TEXT,
  "documentLocale" TEXT,
  "documentStatus" TEXT NOT NULL,
  "purposeCode" TEXT,
  "documentLink" TEXT,
  "audience" TEXT,
  "role" TEXT,
  "organizationId" TEXT,
  "sessionId" TEXT,
  "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "consent_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "consent_events_userId_type_createdAt_idx"
  ON "consent_events"("userId", "type", "createdAt");
CREATE INDEX "consent_events_type_version_createdAt_idx"
  ON "consent_events"("type", "version", "createdAt");

ALTER TABLE "consent_events"
  ADD CONSTRAINT "consent_events_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
