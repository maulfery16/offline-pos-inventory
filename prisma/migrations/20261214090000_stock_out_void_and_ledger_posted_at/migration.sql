-- Opname rows now state explicitly whether they created the batch.
ALTER TABLE "stock_opname_items" ADD COLUMN "createdBatch" BOOLEAN NOT NULL DEFAULT false;

-- Existing opname-created batches always started at initialQty 0; mark those
-- rows so void no longer has to guess.
UPDATE "stock_opname_items" oi
SET "createdBatch" = true
FROM "inventory_batches" b
WHERE oi."batchId" = b."id"
  AND oi."systemQty" = 0
  AND b."initialQty" = 0;

-- Stock-out documents can be reversed.
ALTER TABLE "stock_outs" ADD COLUMN "status" VARCHAR(20) NOT NULL DEFAULT 'posted';
ALTER TABLE "stock_outs" ADD COLUMN "voidedAt" TIMESTAMP(3);
ALTER TABLE "stock_outs" ADD COLUMN "voidedBy" VARCHAR(255);
ALTER TABLE "stock_outs" ADD COLUMN "voidReason" TEXT;

-- Ledger rows carry both the document date and the posting time. Ordering by
-- postedAt keeps same-day or backdated documents in a stable running balance.
ALTER TABLE "stock_movements" ADD COLUMN "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "stock_movements" SET "postedAt" = "createdAt";

DROP INDEX IF EXISTS "stock_movements_tenantId_branchId_productId_createdAt_idx";
CREATE INDEX "stock_movements_tenantId_branchId_productId_postedAt_idx"
  ON "stock_movements"("tenantId", "branchId", "productId", "postedAt");
