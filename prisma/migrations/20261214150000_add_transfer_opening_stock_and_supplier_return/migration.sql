-- Supplier credit on write-offs / returns.
ALTER TABLE "stock_outs" ADD COLUMN "supplierId" UUID;
ALTER TABLE "stock_outs" ADD COLUMN "supplierName" VARCHAR(255);
ALTER TABLE "stock_outs" ADD COLUMN "totalCost" DECIMAL(12,2) NOT NULL DEFAULT 0;

UPDATE "stock_outs" s
SET "totalCost" = COALESCE((
  SELECT SUM(i."qty" * i."unitCost")
  FROM "stock_out_items" i
  WHERE i."stockOutId" = s."id"
), 0);

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "toBranchId" UUID NOT NULL,
    "userId" UUID,
    "userName" VARCHAR(255),
    "documentNumber" VARCHAR(100) NOT NULL,
    "transferDate" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stock_transfer_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "transferId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "productName" VARCHAR(255) NOT NULL,
    "sku" VARCHAR(100) NOT NULL,
    "sourceBatchId" UUID NOT NULL,
    "destinationBatchId" UUID NOT NULL,
    "batchNumber" VARCHAR(100),
    "expiryDate" TIMESTAMP(3),
    "qty" INTEGER NOT NULL,
    "unitCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transfer_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "opening_stocks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "userId" UUID,
    "userName" VARCHAR(255),
    "documentNumber" VARCHAR(100) NOT NULL,
    "stockDate" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "opening_stocks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "opening_stock_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "openingStockId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "productName" VARCHAR(255) NOT NULL,
    "sku" VARCHAR(100) NOT NULL,
    "batchId" UUID NOT NULL,
    "batchNumber" VARCHAR(100),
    "expiryDate" TIMESTAMP(3),
    "qty" INTEGER NOT NULL,
    "unitCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "opening_stock_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "stock_transfers_tenantId_documentNumber_key" ON "stock_transfers"("tenantId", "documentNumber");
CREATE INDEX "stock_transfers_tenantId_branchId_transferDate_idx" ON "stock_transfers"("tenantId", "branchId", "transferDate" DESC);
CREATE INDEX "stock_transfers_tenantId_toBranchId_transferDate_idx" ON "stock_transfers"("tenantId", "toBranchId", "transferDate" DESC);
CREATE INDEX "stock_transfer_items_transferId_idx" ON "stock_transfer_items"("transferId");

CREATE UNIQUE INDEX "opening_stocks_tenantId_documentNumber_key" ON "opening_stocks"("tenantId", "documentNumber");
CREATE INDEX "opening_stocks_tenantId_branchId_stockDate_idx" ON "opening_stocks"("tenantId", "branchId", "stockDate" DESC);
CREATE INDEX "opening_stock_items_openingStockId_idx" ON "opening_stock_items"("openingStockId");

ALTER TABLE "stock_outs" ADD CONSTRAINT "stock_outs_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_toBranchId_fkey" FOREIGN KEY ("toBranchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "stock_transfers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "opening_stocks" ADD CONSTRAINT "opening_stocks_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "opening_stocks" ADD CONSTRAINT "opening_stocks_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "opening_stocks" ADD CONSTRAINT "opening_stocks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "opening_stock_items" ADD CONSTRAINT "opening_stock_items_openingStockId_fkey" FOREIGN KEY ("openingStockId") REFERENCES "opening_stocks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
