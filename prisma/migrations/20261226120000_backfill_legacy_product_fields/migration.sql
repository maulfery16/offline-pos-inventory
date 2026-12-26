-- Backfill product revamp fields from legacy columns (products created before the revamp).
UPDATE "products"
SET "basePrice" = "defaultPrice"
WHERE "basePrice" = 0 AND "defaultPrice" > 0;

UPDATE "products"
SET "baseUnitId" = "unitId"
WHERE "baseUnitId" IS NULL AND "unitId" IS NOT NULL;

UPDATE "products"
SET "baseBarcode" = "barcode"
WHERE "baseBarcode" IS NULL AND "barcode" IS NOT NULL;
