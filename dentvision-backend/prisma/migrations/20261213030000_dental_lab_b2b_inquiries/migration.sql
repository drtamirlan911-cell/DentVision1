CREATE TABLE "dental_lab_inquiries" (
  "id" TEXT NOT NULL,
  "labId" TEXT NOT NULL,
  "branch_id" TEXT,
  "serviceId" TEXT,
  "source" TEXT NOT NULL DEFAULT 'PUBLIC_B2B',
  "practiceName" TEXT NOT NULL,
  "contactName" TEXT NOT NULL,
  "contactPhone" TEXT NOT NULL,
  "contactEmail" TEXT,
  "doctorName" TEXT,
  "serviceNameSnapshot" TEXT,
  "requestedMaterial" TEXT,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "requestedDueDate" TIMESTAMP(3),
  "specification" TEXT NOT NULL,
  "privacyNoticeAcceptedAt" TIMESTAMP(3) NOT NULL,
  "privacyNoticeVersion" TEXT NOT NULL DEFAULT 'dental-lab-b2b-v1',
  "status" TEXT NOT NULL DEFAULT 'new',
  "quotedAmountMinor" BIGINT,
  "quotedTurnaroundDays" INTEGER,
  "quoteNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "dental_lab_inquiries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dental_lab_inquiries_labId_fkey"
    FOREIGN KEY ("labId") REFERENCES "laboratories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "dental_lab_inquiries_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "dental_lab_inquiries_serviceId_fkey"
    FOREIGN KEY ("serviceId") REFERENCES "dental_lab_services"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "dental_lab_inquiries_labId_status_createdAt_idx"
  ON "dental_lab_inquiries"("labId", "status", "createdAt" DESC);
CREATE INDEX "dental_lab_inquiries_branch_id_createdAt_idx"
  ON "dental_lab_inquiries"("branch_id", "createdAt" DESC);
