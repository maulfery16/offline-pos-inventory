ALTER TABLE "transactions"
  ADD COLUMN "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "cashierId" UUID,
  ADD COLUMN "customerId" UUID,
  ADD COLUMN "hasPriceAnomaly" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "transactions_tenantId_cashierId_idx" ON "transactions"("tenantId", "cashierId");
