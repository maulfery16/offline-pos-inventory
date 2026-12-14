-- AlterTable
ALTER TABLE "stock_opnames" ADD COLUMN "status" VARCHAR(20) NOT NULL DEFAULT 'posted';
ALTER TABLE "stock_opnames" ADD COLUMN "voidedAt" TIMESTAMP(3);
ALTER TABLE "stock_opnames" ADD COLUMN "voidedBy" VARCHAR(255);
ALTER TABLE "stock_opnames" ADD COLUMN "voidReason" TEXT;

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "batchId" UUID,
    "batchNumber" VARCHAR(100),
    "type" VARCHAR(30) NOT NULL,
    "qtyDelta" INTEGER NOT NULL,
    "unitCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "referenceType" VARCHAR(30),
    "referenceId" UUID,
    "referenceNumber" VARCHAR(100),
    "note" TEXT,
    "userName" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_outs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "userId" UUID,
    "userName" VARCHAR(255),
    "documentNumber" VARCHAR(100) NOT NULL,
    "outDate" TIMESTAMP(3) NOT NULL,
    "reason" VARCHAR(30) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_outs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_out_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "stockOutId" UUID NOT NULL,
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

    CONSTRAINT "stock_out_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_movements_tenantId_branchId_productId_createdAt_idx" ON "stock_movements"("tenantId", "branchId", "productId", "createdAt");

-- CreateIndex
CREATE INDEX "stock_movements_batchId_idx" ON "stock_movements"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_outs_tenantId_documentNumber_key" ON "stock_outs"("tenantId", "documentNumber");

-- CreateIndex
CREATE INDEX "stock_outs_tenantId_branchId_outDate_idx" ON "stock_outs"("tenantId", "branchId", "outDate" DESC);

-- CreateIndex
CREATE INDEX "stock_out_items_stockOutId_idx" ON "stock_out_items"("stockOutId");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_outs" ADD CONSTRAINT "stock_outs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_outs" ADD CONSTRAINT "stock_outs_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_outs" ADD CONSTRAINT "stock_outs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_out_items" ADD CONSTRAINT "stock_out_items_stockOutId_fkey" FOREIGN KEY ("stockOutId") REFERENCES "stock_outs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill ledger: goods received
INSERT INTO "stock_movements" (
    "tenantId", "branchId", "productId", "batchId", "batchNumber", "type",
    "qtyDelta", "unitCost", "referenceType", "referenceId", "referenceNumber", "createdAt"
)
SELECT
    b."tenantId", b."branchId", b."productId", b."id", b."batchNumber", 'in',
    b."initialQty", b."unitCost", 'batch', b."id", gr."invoiceNumber", b."receivedDate"
FROM "inventory_batches" b
LEFT JOIN "goods_receipts" gr ON gr."id" = b."receiptId"
WHERE b."initialQty" <> 0;

-- Backfill ledger: sales deducted by FEFO
INSERT INTO "stock_movements" (
    "tenantId", "branchId", "productId", "batchId", "batchNumber", "type",
    "qtyDelta", "unitCost", "referenceType", "referenceId", "referenceNumber", "createdAt"
)
SELECT
    t."tenantId", t."branchId", ti."productId", tib."inventoryBatchId", b."batchNumber", 'sale',
    -tib."qtyDeducted", tib."costApplied", 'transaction', t."id", t."receiptNumber", t."transactionDate"
FROM "transaction_item_batches" tib
JOIN "transaction_items" ti ON ti."id" = tib."transactionItemId"
JOIN "transactions" t ON t."id" = ti."transactionId"
LEFT JOIN "inventory_batches" b ON b."id" = tib."inventoryBatchId";

-- Backfill ledger: posted stock counts
INSERT INTO "stock_movements" (
    "tenantId", "branchId", "productId", "batchId", "batchNumber", "type",
    "qtyDelta", "unitCost", "referenceType", "referenceId", "referenceNumber", "userName", "createdAt"
)
SELECT
    o."tenantId", o."branchId", oi."productId", oi."batchId", oi."batchNumber", 'opname',
    oi."delta", COALESCE(b."unitCost", 0), 'opname', o."id", o."documentNumber", o."userName", o."countedAt"
FROM "stock_opname_items" oi
JOIN "stock_opnames" o ON o."id" = oi."opnameId"
LEFT JOIN "inventory_batches" b ON b."id" = oi."batchId"
WHERE oi."delta" <> 0 AND o."status" = 'posted';

-- Backfill ledger: whatever the three sources above cannot explain is a stock
-- anomaly or a historical adjustment. Without this a batch would not balance.
WITH ledger AS (
    SELECT
        b."id",
        b."tenantId",
        b."branchId",
        b."productId",
        b."batchNumber",
        b."unitCost",
        b."createdAt",
        b."updatedAt",
        b."hasAnomalyFlag",
        b."currentQty",
        b."initialQty"
            + COALESCE((
                SELECT SUM(oi."delta")
                FROM "stock_opname_items" oi
                JOIN "stock_opnames" o ON o."id" = oi."opnameId"
                WHERE oi."batchId" = b."id" AND o."status" = 'posted'
            ), 0)
            - COALESCE((
                SELECT SUM(tib."qtyDeducted")
                FROM "transaction_item_batches" tib
                WHERE tib."inventoryBatchId" = b."id"
            ), 0) AS expected
    FROM "inventory_batches" b
)
INSERT INTO "stock_movements" (
    "tenantId", "branchId", "productId", "batchId", "batchNumber", "type",
    "qtyDelta", "unitCost", "referenceType", "referenceId", "createdAt"
)
SELECT
    "tenantId", "branchId", "productId", "id", "batchNumber",
    CASE WHEN "hasAnomalyFlag" OR "currentQty" < 0 THEN 'anomaly' ELSE 'adjustment' END,
    "currentQty" - "expected", "unitCost", 'batch', "id", "updatedAt"
FROM ledger
WHERE "currentQty" <> "expected";
