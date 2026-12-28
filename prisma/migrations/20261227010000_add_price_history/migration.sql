-- Selling-price change history per product/branch.
CREATE TABLE "price_histories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "branchId" UUID,
    "productId" UUID NOT NULL,
    "oldPrice" DECIMAL(12,2) NOT NULL,
    "newPrice" DECIMAL(12,2) NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "referenceId" UUID,
    "referenceLabel" VARCHAR(100),
    "changedBy" VARCHAR(255),
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "price_histories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "price_histories_tenantId_productId_changedAt_idx"
  ON "price_histories"("tenantId", "productId", "changedAt" DESC);
CREATE INDEX "price_histories_tenantId_branchId_changedAt_idx"
  ON "price_histories"("tenantId", "branchId", "changedAt" DESC);
CREATE INDEX "price_histories_tenantId_changedAt_idx"
  ON "price_histories"("tenantId", "changedAt" DESC);

ALTER TABLE "price_histories"
  ADD CONSTRAINT "price_histories_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "price_histories"
  ADD CONSTRAINT "price_histories_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "price_histories"
  ADD CONSTRAINT "price_histories_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
