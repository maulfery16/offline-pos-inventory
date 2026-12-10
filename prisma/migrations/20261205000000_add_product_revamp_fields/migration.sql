-- AlterTable: add product revamp fields with safe defaults
ALTER TABLE "products" ADD COLUMN     "baseBarcode" VARCHAR(64),
ADD COLUMN     "baseCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "basePrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "baseUnitId" UUID,
ADD COLUMN     "itemType" VARCHAR(10) NOT NULL DEFAULT 'INV',
ADD COLUMN     "note" TEXT,
ADD COLUMN     "priceScheme" VARCHAR(20) NOT NULL DEFAULT 'SINGLE',
ADD COLUMN     "rack" VARCHAR(100);

-- CreateTable
CREATE TABLE "unit_conversions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "conversionFactor" INTEGER NOT NULL,
    "barcode" VARCHAR(64),
    "unitCost" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "unit_conversions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_tiers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "productId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "priceScheme" VARCHAR(20) NOT NULL,
    "qtyFrom" INTEGER,
    "qtyTo" INTEGER,
    "customerGroupId" UUID,
    "price" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "price_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "unit_conversions_tenantId_barcode_idx" ON "unit_conversions"("tenantId", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "unit_conversions_tenantId_productId_unitId_key" ON "unit_conversions"("tenantId", "productId", "unitId");

-- CreateIndex
CREATE INDEX "price_tiers_productId_priceScheme_idx" ON "price_tiers"("productId", "priceScheme");

-- CreateIndex
CREATE INDEX "products_tenantId_baseBarcode_idx" ON "products"("tenantId", "baseBarcode");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_baseUnitId_fkey" FOREIGN KEY ("baseUnitId") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_tiers" ADD CONSTRAINT "price_tiers_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_tiers" ADD CONSTRAINT "price_tiers_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_tiers" ADD CONSTRAINT "price_tiers_customerGroupId_fkey" FOREIGN KEY ("customerGroupId") REFERENCES "customer_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
