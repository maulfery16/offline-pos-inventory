-- Products opt in to batch/expiry tracking. Existing stock products keep the
-- old behaviour (expiry was mandatory for every item) until an admin opts out.
ALTER TABLE "products" ADD COLUMN "trackExpiry" BOOLEAN NOT NULL DEFAULT false;
UPDATE "products" SET "trackExpiry" = true WHERE "itemType" IN ('INV', 'ASM');

-- Blocking a batch is now a server-side decision; keep who/when/why.
ALTER TABLE "inventory_batches" ADD COLUMN "blockedAt" TIMESTAMP(3);
ALTER TABLE "inventory_batches" ADD COLUMN "blockedBy" VARCHAR(255);
ALTER TABLE "inventory_batches" ADD COLUMN "blockedReason" TEXT;
