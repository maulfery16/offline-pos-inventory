-- Uniqueness satuan konversi hanya berlaku untuk baris aktif.
-- PATCH/import meng-soft-delete lalu membuat ulang baris dengan unitId yang sama,
-- sehingga unique index lama (tanpa filter deletedAt) menabrak baris yang dihapus.
DROP INDEX IF EXISTS "unit_conversions_tenantId_productId_unitId_key";

CREATE UNIQUE INDEX "unit_conversions_tenantId_productId_unitId_active_key"
  ON "unit_conversions" ("tenantId", "productId", "unitId")
  WHERE "deletedAt" IS NULL;
