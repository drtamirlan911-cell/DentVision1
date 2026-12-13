CREATE TABLE "person_permission_overrides" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,
    "scopeType" TEXT NOT NULL DEFAULT 'organization',
    "scopeId" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "effect" TEXT NOT NULL,
    "reason" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "person_permission_overrides_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "person_permission_overrides_effect_check" CHECK ("effect" IN ('ALLOW', 'DENY')),
    CONSTRAINT "person_permission_overrides_personId_fkey"
      FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "person_permission_overrides_permissionId_fkey"
      FOREIGN KEY ("permissionId") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "person_permission_overrides_personId_permissionId_scopeKey_key"
  ON "person_permission_overrides"("personId", "permissionId", "scopeKey");
CREATE INDEX "person_permission_overrides_scopeKey_effect_idx"
  ON "person_permission_overrides"("scopeKey", "effect");
CREATE INDEX "person_permission_overrides_expiresAt_idx"
  ON "person_permission_overrides"("expiresAt");
