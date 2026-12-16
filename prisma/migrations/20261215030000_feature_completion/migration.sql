ALTER TABLE "transactions"
  ADD COLUMN "manualDiscountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "discountApprovedBy" UUID,
  ADD COLUMN "roundingAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "paymentReference" VARCHAR(100),
  ADD COLUMN "priceAnomalyResolvedAt" TIMESTAMP(3),
  ADD COLUMN "priceAnomalyResolvedBy" VARCHAR(255),
  ADD COLUMN "priceAnomalyNote" TEXT,
  ADD COLUMN "status" VARCHAR(20) NOT NULL DEFAULT 'posted',
  ADD COLUMN "voidedAt" TIMESTAMP(3),
  ADD COLUMN "voidedBy" VARCHAR(255),
  ADD COLUMN "voidReason" TEXT;

ALTER TABLE "shift_reports"
  ADD COLUMN "openingCash" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "cashIn" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "cashOut" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "resolvedAt" TIMESTAMP(3),
  ADD COLUMN "resolvedBy" VARCHAR(255),
  ADD COLUMN "resolutionNote" TEXT;

CREATE TABLE "cash_drawer_entries" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "deviceId" UUID NOT NULL,
  "userId" UUID,
  "userName" VARCHAR(255),
  "type" VARCHAR(20) NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cash_drawer_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "cash_drawer_entries_tenantId_branchId_deviceId_createdAt_idx"
  ON "cash_drawer_entries"("tenantId", "branchId", "deviceId", "createdAt");
