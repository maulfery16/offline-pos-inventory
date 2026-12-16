-- AlterTable
ALTER TABLE "goods_receipts"
  ADD COLUMN "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "freightCost" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "inventory_batches"
  ADD COLUMN "bonusQty" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
