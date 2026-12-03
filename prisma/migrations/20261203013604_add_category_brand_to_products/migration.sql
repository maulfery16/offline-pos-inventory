/*
  Warnings:

  - You are about to drop the column `unit` on the `products` table. All the data in the column will be lost.

*/
-- AlterTable: drop unit if exists, add columns idempotently
ALTER TABLE "products" DROP COLUMN IF EXISTS "unit";
ALTER TABLE "products"
ADD COLUMN IF NOT EXISTS "brandId" UUID,
ADD COLUMN IF NOT EXISTS "categoryId" UUID;

-- CreateTable IF NOT EXISTS
CREATE TABLE IF NOT EXISTS "categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "note" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "brands" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "note" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "brands_pkey" PRIMARY KEY ("id")
);

-- CreateIndex IF NOT EXISTS
CREATE INDEX IF NOT EXISTS "categories_tenantId_deletedAt_idx" ON "categories"("tenantId", "deletedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "categories_tenantId_name_key" ON "categories"("tenantId", "name");
CREATE INDEX IF NOT EXISTS "brands_tenantId_deletedAt_idx" ON "brands"("tenantId", "deletedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "brands_tenantId_name_key" ON "brands"("tenantId", "name");

-- AddForeignKey idempotently
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'categories_tenantId_fkey') THEN
    ALTER TABLE "categories" ADD CONSTRAINT "categories_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brands_tenantId_fkey') THEN
    ALTER TABLE "brands" ADD CONSTRAINT "brands_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_categoryId_fkey') THEN
    ALTER TABLE "products" ADD CONSTRAINT "products_categoryId_fkey"
      FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_brandId_fkey') THEN
    ALTER TABLE "products" ADD CONSTRAINT "products_brandId_fkey"
      FOREIGN KEY ("brandId") REFERENCES "brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
