-- CreateTable: units
CREATE TABLE "units" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "units_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey: units.tenantId → tenants.id
ALTER TABLE "units" ADD CONSTRAINT "units_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateUniqueConstraint: (tenantId, code)
ALTER TABLE "units" ADD CONSTRAINT "units_tenantId_code_key"
    UNIQUE ("tenantId", "code");

-- CreateIndex: (tenantId, deletedAt)
CREATE INDEX "units_tenantId_deletedAt_idx" ON "units"("tenantId", "deletedAt");

-- AlterTable: add unitId (nullable FK) to products
ALTER TABLE "products" ADD COLUMN "unitId" UUID;

-- AddForeignKey: products.unitId → units.id
ALTER TABLE "products" ADD CONSTRAINT "products_unitId_fkey"
    FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE;
