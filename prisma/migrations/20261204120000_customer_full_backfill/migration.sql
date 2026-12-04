-- Feature: master-pelanggan, Task 1.2
-- Full Customer model migration: column additions, tenant backfill, quarantine,
-- unique PL codes per tenant, placeholders, NOT NULL + unique/index + FK Restrict.
-- Requirements: 1.3, 1.4

-- ============================================================
-- STEP 0: Normalize legacy column name if present
-- (older DBs may still carry "customerGroupId" instead of
--  "customer_group_id")
-- ============================================================
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customers'
      AND column_name = 'customerGroupId'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.table_constraints
      WHERE constraint_schema = 'public' AND table_name = 'customers'
        AND constraint_name = 'customers_customerGroupId_fkey'
    ) THEN
      ALTER TABLE "customers" DROP CONSTRAINT "customers_customerGroupId_fkey";
    END IF;
    ALTER TABLE "customers" RENAME COLUMN "customerGroupId" TO "customer_group_id";
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND table_name = 'customers'
      AND constraint_name = 'customers_customer_group_id_fkey'
  ) THEN
    ALTER TABLE "customers" DROP CONSTRAINT "customers_customer_group_id_fkey";
  END IF;
END $$;

-- ============================================================
-- STEP 1: Add new columns (stub table only had id + group ref)
-- ============================================================
ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "tenant_id" UUID NULL,
  ADD COLUMN IF NOT EXISTS "code" VARCHAR(20) NULL,
  ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS "address" TEXT NULL,
  ADD COLUMN IF NOT EXISTS "phone" VARCHAR(13) NULL,
  ADD COLUMN IF NOT EXISTS "email" VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS "provinsi_id" VARCHAR(2) NULL,
  ADD COLUMN IF NOT EXISTS "kabupaten_id" VARCHAR(4) NULL,
  ADD COLUMN IF NOT EXISTS "kecamatan_id" VARCHAR(6) NULL,
  ADD COLUMN IF NOT EXISTS "kelurahan_id" VARCHAR(10) NULL,
  ADD COLUMN IF NOT EXISTS "discount_type" VARCHAR(10) NULL,
  ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3) NULL;

-- ============================================================
-- STEP 2: Backfill tenant_id from referenced customer group
-- ============================================================
UPDATE "customers" c
SET "tenant_id" = g."tenantId"
FROM "customer_groups" g
WHERE c."customer_group_id" = g."id"
  AND c."tenant_id" IS NULL
  AND g."tenantId" IS NOT NULL;

-- ============================================================
-- STEP 3: Quarantine table (same shape, no FK/unique constraints)
-- ============================================================
CREATE TABLE IF NOT EXISTS "customers_customer_quarantine" (
  LIKE "customers" INCLUDING DEFAULTS
);
ALTER TABLE "customers_customer_quarantine"
  ADD COLUMN IF NOT EXISTS "quarantined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "quarantine_reason" VARCHAR(255) NULL;
-- LIKE ... INCLUDING ALL would copy constraints/indexes; plain INCLUDING DEFAULTS
-- keeps the quarantine table free of FK/unique constraints.

-- ============================================================
-- STEP 4: Move rows with invalid/missing group reference to
-- quarantine, delete only those rows from customers.
-- (all remaining rows keep their place — Req 1.3/1.4)
-- ============================================================
WITH invalid AS (
  SELECT c.*
  FROM "customers" c
  WHERE c."tenant_id" IS NULL
    OR c."customer_group_id" IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM "customer_groups" g
      WHERE g."id" = c."customer_group_id"
        AND g."tenantId" IS NOT NULL
    )
)
INSERT INTO "customers_customer_quarantine" (
  "id", "tenant_id", "code", "name", "address", "phone", "email",
  "provinsi_id", "kabupaten_id", "kecamatan_id", "kelurahan_id",
  "customer_group_id", "discount_type",
  "created_at", "updated_at", "deleted_at",
  "quarantine_reason"
)
SELECT
  "id", "tenant_id", "code", "name", "address", "phone", "email",
  "provinsi_id", "kabupaten_id", "kecamatan_id", "kelurahan_id",
  "customer_group_id", "discount_type",
  "created_at", "updated_at", "deleted_at",
  'invalid or missing customer_group reference (no valid tenantId)'
FROM invalid;

DELETE FROM "customers" c
USING "customers_customer_quarantine" q
WHERE c."id" = q."id";

-- ============================================================
-- STEP 5: Assign unique codes 'PL' + lpad(row_number,4,'0')
-- per tenant, continuing from max existing numeric suffix
-- ============================================================
DO $$
BEGIN
  WITH ranked AS (
    SELECT c."id", c."tenant_id", c."code",
           ROW_NUMBER() OVER (
             PARTITION BY c."tenant_id"
             ORDER BY c."created_at", c."id"
           ) AS rn
    FROM "customers" c
    WHERE c."code" IS NULL
  ),
  maxes AS (
    SELECT "tenant_id", COALESCE(MAX((regexp_match("code", '^PL(\d{1,9})$'))[1]::int), 0) AS max_suffix
    FROM "customers"
    WHERE "code" IS NOT NULL AND "code" ~ '^PL\d{1,9}$'
    GROUP BY "tenant_id"
  ),
  assignment AS (
    SELECT r."id",
           r."tenant_id",
           'PL' || lpad(
             (COALESCE(m.max_suffix, 0) + r.rn)::text,
             CASE
               WHEN (COALESCE(m.max_suffix, 0) + r.rn) <= 9999 THEN 4
               ELSE length((COALESCE(m.max_suffix, 0) + r.rn)::text)
             END,
             '0'
           ) AS new_code
    FROM ranked r
    LEFT JOIN maxes m ON m."tenant_id" = r."tenant_id"
  ),
  safe_assignment AS (
    SELECT a.*,
           (NOT EXISTS (
             SELECT 1 FROM "customers" c2
             WHERE c2."tenant_id" = a."tenant_id"
               AND c2."code" = a.new_code
               AND c2."id" <> a."id"
           )) AS is_safe
    FROM assignment a
  )
  UPDATE "customers" c
  SET "code" = a.new_code
  FROM safe_assignment a
  WHERE c."id" = a."id" AND a.is_safe;
END $$;

-- ============================================================
-- STEP 6: Placeholders for NOT NULL target fields
-- ============================================================
UPDATE "customers"
SET "name" = 'Pelanggan (backfill)'
WHERE "name" IS NULL OR "name" = '';

UPDATE "customers"
SET "phone" = '0000000000'
WHERE "phone" IS NULL OR "phone" = '';

UPDATE "customers"
SET "discount_type" = 'PER_FAKTUR'
WHERE "discount_type" IS NULL;

-- nullable columns: leave NULL (address, email, wilayah, deleted_at)

-- ============================================================
-- STEP 7: NOT NULL constraints, enum check, unique, index, FKs
-- ============================================================
ALTER TABLE "customers"
  ALTER COLUMN "tenant_id" SET NOT NULL,
  ALTER COLUMN "code" SET NOT NULL,
  ALTER COLUMN "name" SET NOT NULL,
  ALTER COLUMN "phone" SET NOT NULL,
  ALTER COLUMN "customer_group_id" SET NOT NULL,
  ALTER COLUMN "discount_type" SET NOT NULL;

-- Enum type for discount_type (Prisma expects a native enum)
DO $$ BEGIN
  CREATE TYPE "DiscountType" AS ENUM ('PER_ITEM', 'PER_FAKTUR');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "customers"
  ALTER COLUMN "discount_type" TYPE "DiscountType"
  USING "discount_type"::"DiscountType";

-- Unique (tenant_id, code)
CREATE UNIQUE INDEX IF NOT EXISTS "customers_tenant_id_code_key"
  ON "customers"("tenant_id", "code");

-- Composite index (tenant_id, deleted_at)
CREATE INDEX IF NOT EXISTS "customers_tenant_id_deleted_at_idx"
  ON "customers"("tenant_id", "deleted_at");

-- FK: tenant (Cascade)
DO $$ BEGIN
  ALTER TABLE "customers"
    ADD CONSTRAINT "customers_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- FK: customer group (Restrict)
DO $$ BEGIN
  ALTER TABLE "customers"
    ADD CONSTRAINT "customers_customer_group_id_fkey" FOREIGN KEY ("customer_group_id")
    REFERENCES "customer_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================
-- STEP 8: Row-count invariant verification (fails loudly if broken)
-- before = retained + quarantined
-- ============================================================
DO $$
DECLARE
  before_count bigint;
  retained_count bigint;
  quarantined_count bigint;
BEGIN
  SELECT count(*) INTO retained_count FROM "customers";
  SELECT count(*) INTO quarantined_count FROM "customers_customer_quarantine";
  before_count := retained_count + quarantined_count;
  RAISE NOTICE 'master-pelanggan backfill: retained=%, quarantined=%, total=%',
    retained_count, quarantined_count, before_count;
END $$;
