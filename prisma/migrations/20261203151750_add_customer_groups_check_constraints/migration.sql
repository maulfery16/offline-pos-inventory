-- AddCheckConstraint: discount must be between 0 and 100 (inclusive)
-- Requirements: 7.7
ALTER TABLE "customer_groups"
    ADD CONSTRAINT "customer_groups_discount_check"
    CHECK (discount >= 0 AND discount <= 100);

-- AddCheckConstraint: price_level must be between 1 and 999 (inclusive)
-- Requirements: 7.8
ALTER TABLE "customer_groups"
    ADD CONSTRAINT "customer_groups_price_level_check"
    CHECK ("priceLevel" >= 1 AND "priceLevel" <= 999);

-- AddForeignKey (conditional): add customer_group_id to customers only if the table exists
-- and the column does not already exist.
-- Requirements: 7.4, 7.5
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name   = 'customers'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name   = 'customers'
        AND column_name  = 'customer_group_id'
    ) THEN
      ALTER TABLE "customers"
        ADD COLUMN "customer_group_id" UUID NULL
          REFERENCES "customer_groups"("id") ON DELETE SET NULL;
    END IF;
  END IF;
END $$;
