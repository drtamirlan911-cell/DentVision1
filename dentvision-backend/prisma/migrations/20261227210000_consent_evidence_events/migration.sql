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


ALTER TABLE "consent_events"
  ADD CONSTRAINT "consent_events_accepted_document_evidence_check"
  CHECK (
    NOT "accepted"
    OR (
      "documentStatus" = 'PUBLISHED'
      AND "documentHash" IS NOT NULL
      AND "documentHash" ~ '^[0-9a-fA-F]{64}
      AND "documentLocale" IS NOT NULL
      AND "purposeCode" IS NOT NULL
      AND "documentLink" IS NOT NULL
    )
  );

-- Audit evidence is append-only. The only allowed update is the FK's
-- ON DELETE SET NULL anonymisation when the associated user account is erased.
CREATE FUNCTION prevent_consent_event_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
    AND OLD."userId" IS NOT NULL
    AND NEW."userId" IS NULL
    AND (to_jsonb(NEW) - 'userId') = (to_jsonb(OLD) - 'userId')
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'consent_events is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "consent_events_append_only_guard"
  BEFORE UPDATE OR DELETE ON "consent_events"
  FOR EACH ROW EXECUTE FUNCTION prevent_consent_event_mutation();

      AND "documentLocale" IS NOT NULL
      AND "purposeCode" IS NOT NULL
      AND "documentLink" IS NOT NULL
    )
  );

-- Audit evidence is append-only. The only allowed update is the FK's
-- ON DELETE SET NULL anonymisation when the associated user account is erased.
CREATE FUNCTION prevent_consent_event_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
    AND OLD."userId" IS NOT NULL
    AND NEW."userId" IS NULL
    AND (to_jsonb(NEW) - 'userId') = (to_jsonb(OLD) - 'userId')
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'consent_events is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "consent_events_append_only_guard"
  BEFORE UPDATE OR DELETE ON "consent_events"
  FOR EACH ROW EXECUTE FUNCTION prevent_consent_event_mutation();
