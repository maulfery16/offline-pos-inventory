-- The customer backfill left behind a temporary quarantine table and two
-- column rules that the current Prisma schema does not have:
--   * customers_customer_quarantine is a one-time backfill artifact
--   * discountType is optional in the schema
--   * updatedAt is managed by Prisma, not by a DB default
--
-- Keep quarantined rows if the table still holds any (production may have
-- them); drop it only when it is empty (fresh/shadow databases).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'customers_customer_quarantine'
  ) THEN
    IF NOT EXISTS (SELECT 1 FROM "customers_customer_quarantine") THEN
      DROP TABLE "customers_customer_quarantine";
    END IF;
  END IF;
END $$;

ALTER TABLE "customers" ALTER COLUMN "discount_type" DROP NOT NULL;
ALTER TABLE "customers" ALTER COLUMN "updated_at" DROP DEFAULT;
