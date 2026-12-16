DROP TABLE IF EXISTS "sync_failures";
ALTER TABLE "inventory_batches" DROP COLUMN IF EXISTS "hasAnomalyFlag";
ALTER TABLE "transactions"
  DROP COLUMN IF EXISTS "hasPriceAnomaly",
  DROP COLUMN IF EXISTS "priceAnomalyResolvedAt",
  DROP COLUMN IF EXISTS "priceAnomalyResolvedBy",
  DROP COLUMN IF EXISTS "priceAnomalyNote";
