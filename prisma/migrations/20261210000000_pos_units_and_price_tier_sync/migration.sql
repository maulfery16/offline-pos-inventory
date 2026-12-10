-- Price tier tombstones agar penghapusan ikut tersinkron ke WatermelonDB
ALTER TABLE "price_tiers" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- Satuan jual pada transaksi; quantity tetap dalam satuan ini, unitFactor ke satuan dasar
ALTER TABLE "transaction_items" ADD COLUMN "unitId" UUID;
ALTER TABLE "transaction_items" ADD COLUMN "unitFactor" INTEGER NOT NULL DEFAULT 1;
