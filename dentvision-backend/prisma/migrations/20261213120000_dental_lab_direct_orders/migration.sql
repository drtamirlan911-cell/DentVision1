ALTER TABLE "dental_lab_inquiries"
  ADD COLUMN IF NOT EXISTS "customerId" TEXT,
  ADD COLUMN IF NOT EXISTS "quoteAccessTokenHash" CHAR(64),
  ADD COLUMN IF NOT EXISTS "quoteAcceptedAt" TIMESTAMP(3);

DO $$ BEGIN
  ALTER TABLE "dental_lab_inquiries"
    ADD CONSTRAINT "dental_lab_inquiries_quoteAccessTokenHash_check"
    CHECK ("quoteAccessTokenHash" IS NULL OR "quoteAccessTokenHash" ~ '^[a-f0-9]{64}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "dental_lab_business_customers" (
  "id" TEXT NOT NULL, "labId" TEXT NOT NULL, "practiceName" TEXT NOT NULL,
  "contactName" TEXT NOT NULL, "contactPhone" TEXT NOT NULL, "normalizedPhone" TEXT NOT NULL,
  "contactEmail" TEXT, "firstRequestAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastRequestAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "totalInquiries" INTEGER NOT NULL DEFAULT 1, "totalOrders" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dental_lab_business_customers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dental_lab_business_customers_labId_fkey" FOREIGN KEY ("labId") REFERENCES "laboratories"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "dental_lab_business_customers_labId_normalizedPhone_key" ON "dental_lab_business_customers"("labId","normalizedPhone");
CREATE INDEX IF NOT EXISTS "dental_lab_business_customers_labId_practiceName_idx" ON "dental_lab_business_customers"("labId","practiceName");
CREATE INDEX IF NOT EXISTS "dental_lab_business_customers_labId_lastRequestAt_idx" ON "dental_lab_business_customers"("labId","lastRequestAt" DESC);

DO $$ BEGIN
  ALTER TABLE "dental_lab_inquiries" ADD CONSTRAINT "dental_lab_inquiries_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "dental_lab_business_customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "dental_lab_direct_orders" (
  "id" TEXT NOT NULL, "labId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "inquiryId" TEXT NOT NULL,
  "branch_id" TEXT, "serviceId" TEXT, "source" TEXT NOT NULL DEFAULT 'DIRECT_B2B',
  "practiceNameSnapshot" TEXT NOT NULL, "contactNameSnapshot" TEXT NOT NULL,
  "contactPhoneSnapshot" TEXT NOT NULL, "contactEmailSnapshot" TEXT, "doctorNameSnapshot" TEXT,
  "serviceNameSnapshot" TEXT, "requestedMaterial" TEXT, "quantity" INTEGER NOT NULL,
  "requestedDueDate" TIMESTAMP(3), "specification" TEXT NOT NULL,
  "acceptedAmountMinor" BIGINT NOT NULL, "quotedTurnaroundDays" INTEGER NOT NULL,
  "quoteNoteSnapshot" TEXT, "status" TEXT NOT NULL DEFAULT 'accepted',
  "paymentStatus" TEXT NOT NULL DEFAULT 'unpaid', "assignedTechnicianId" TEXT,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "targetCompletionAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dental_lab_direct_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dental_lab_direct_orders_source_check" CHECK ("source"='DIRECT_B2B'),
  CONSTRAINT "dental_lab_direct_orders_quantity_check" CHECK ("quantity">0 AND "quantity"<=500),
  CONSTRAINT "dental_lab_direct_orders_amount_check" CHECK ("acceptedAmountMinor">0),
  CONSTRAINT "dental_lab_direct_orders_turnaround_check" CHECK ("quotedTurnaroundDays">0 AND "quotedTurnaroundDays"<=365),
  CONSTRAINT "dental_lab_direct_orders_status_check" CHECK ("status" IN ('accepted','in_progress','qc','ready','remake','delayed','cancelled','completed')),
  CONSTRAINT "dental_lab_direct_orders_payment_status_check" CHECK ("paymentStatus" IN ('unpaid','pending','paid','partially_refunded','refunded')),
  CONSTRAINT "dental_lab_direct_orders_labId_fkey" FOREIGN KEY ("labId") REFERENCES "laboratories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "dental_lab_direct_orders_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "dental_lab_business_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "dental_lab_direct_orders_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "dental_lab_inquiries"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "dental_lab_direct_orders_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "dental_lab_direct_orders_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "dental_lab_services"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "dental_lab_direct_orders_inquiryId_key" ON "dental_lab_direct_orders"("inquiryId");
CREATE INDEX IF NOT EXISTS "dental_lab_direct_orders_labId_status_createdAt_idx" ON "dental_lab_direct_orders"("labId","status","createdAt" DESC);
CREATE INDEX IF NOT EXISTS "dental_lab_direct_orders_branch_status_createdAt_idx" ON "dental_lab_direct_orders"("branch_id","status","createdAt" DESC);
CREATE INDEX IF NOT EXISTS "dental_lab_direct_orders_customer_createdAt_idx" ON "dental_lab_direct_orders"("customerId","createdAt" DESC);
CREATE INDEX IF NOT EXISTS "dental_lab_direct_orders_lab_phone_createdAt_idx" ON "dental_lab_direct_orders"("labId","contactPhoneSnapshot","createdAt" DESC);
CREATE INDEX IF NOT EXISTS "dental_lab_direct_orders_assignedTechnician_status_idx" ON "dental_lab_direct_orders"("assignedTechnicianId","status");

CREATE TABLE IF NOT EXISTS "dental_lab_direct_order_events" (
  "id" TEXT NOT NULL, "directOrderId" TEXT NOT NULL, "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL, "actorType" TEXT NOT NULL, "actorUserId" TEXT,
  "note" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dental_lab_direct_order_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dental_lab_direct_order_events_directOrderId_fkey" FOREIGN KEY ("directOrderId") REFERENCES "dental_lab_direct_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "dental_lab_direct_order_events_order_created_idx" ON "dental_lab_direct_order_events"("directOrderId","createdAt");

COMMENT ON TABLE "dental_lab_business_customers" IS 'External dental practices that buy directly from a laboratory; commercial contacts only, no patient data.';
COMMENT ON TABLE "dental_lab_direct_orders" IS 'Standalone DIRECT_B2B manufacturing orders; intentionally no clinic, patient or doctor foreign keys.';
