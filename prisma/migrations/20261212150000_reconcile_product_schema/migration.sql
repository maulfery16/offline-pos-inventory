-- AlterTable
ALTER TABLE "products" ALTER COLUMN "itemType" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "unit_conversions_tenantId_productId_unitId_idx" ON "unit_conversions"("tenantId", "productId", "unitId");
