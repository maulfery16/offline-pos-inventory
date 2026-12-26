-- Branch-scoped selling price, HPP, margin, and price tiers.
CREATE TABLE "product_branches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "baseCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "basePrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "priceScheme" VARCHAR(20) NOT NULL DEFAULT 'SINGLE',
    "margin" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "autoUpdatePrice" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "product_branches_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "product_branches_tenantId_branchId_productId_key"
  ON "product_branches"("tenantId", "branchId", "productId");
CREATE INDEX "product_branches_tenantId_productId_idx"
  ON "product_branches"("tenantId", "productId");

ALTER TABLE "product_branches"
  ADD CONSTRAINT "product_branches_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_branches"
  ADD CONSTRAINT "product_branches_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_branches"
  ADD CONSTRAINT "product_branches_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "price_tiers" ADD COLUMN "branchId" UUID;
CREATE INDEX "price_tiers_productId_branchId_priceScheme_idx"
  ON "price_tiers"("productId", "branchId", "priceScheme");
ALTER TABLE "price_tiers"
  ADD CONSTRAINT "price_tiers_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed each active branch from the product's legacy/default pricing.
INSERT INTO "product_branches" (
  "id", "tenantId", "branchId", "productId", "baseCost", "basePrice",
  "priceScheme", "margin", "autoUpdatePrice", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(), p."tenantId", b."id", p."id", p."baseCost",
  CASE WHEN p."basePrice" > 0 THEN p."basePrice" ELSE p."defaultPrice" END,
  p."priceScheme", p."margin", p."autoUpdatePrice", NOW(), NOW()
FROM "products" p
JOIN "branches" b ON b."tenantId" = p."tenantId" AND b."deletedAt" IS NULL
ON CONFLICT ("tenantId", "branchId", "productId") DO NOTHING;

-- Non-owner legacy users without a branch cannot stay tenant-wide/unassigned.
WITH first_branch AS (
  SELECT DISTINCT ON ("tenantId") "tenantId", "id"
  FROM "branches"
  WHERE "deletedAt" IS NULL
  ORDER BY "tenantId", "createdAt", "id"
)
UPDATE "users" u
SET "branchId" = fb."id"
FROM first_branch fb
WHERE u."branchId" IS NULL
  AND u."tenantId" = fb."tenantId"
  AND u."role" <> 'owner';
