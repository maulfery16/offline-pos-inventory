/*
  Warnings:

  - You are about to drop the column `customer_group_id` on the `customers` table. All the data in the column will be lost.

*/
-- DropForeignKey
-- This table carried the group reference under two names across the early
-- migrations ("customerGroupId", then "customer_group_id"). Drop whichever
-- exists so a fresh shadow-database replay never references a missing
-- constraint. The customer group column is re-added by the next migration.
ALTER TABLE "customers" DROP CONSTRAINT IF EXISTS "customers_customerGroupId_fkey";
ALTER TABLE "customers" DROP CONSTRAINT IF EXISTS "customers_customer_group_id_fkey";

-- AlterTable
ALTER TABLE "customers" DROP COLUMN IF EXISTS "customerGroupId";
ALTER TABLE "customers" DROP COLUMN IF EXISTS "customer_group_id";

-- CreateTable
CREATE TABLE "provinsis" (
    "id" VARCHAR(2) NOT NULL,
    "name" VARCHAR(100) NOT NULL,

    CONSTRAINT "provinsis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kabupatens" (
    "id" VARCHAR(4) NOT NULL,
    "provinsiId" VARCHAR(2) NOT NULL,
    "name" VARCHAR(100) NOT NULL,

    CONSTRAINT "kabupatens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kecamatans" (
    "id" VARCHAR(6) NOT NULL,
    "kabupatenId" VARCHAR(4) NOT NULL,
    "name" VARCHAR(100) NOT NULL,

    CONSTRAINT "kecamatans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kelurahans" (
    "id" VARCHAR(10) NOT NULL,
    "kecamatanId" VARCHAR(6) NOT NULL,
    "name" VARCHAR(100) NOT NULL,

    CONSTRAINT "kelurahans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "kabupatens_provinsiId_idx" ON "kabupatens"("provinsiId");

-- CreateIndex
CREATE INDEX "kecamatans_kabupatenId_idx" ON "kecamatans"("kabupatenId");

-- CreateIndex
CREATE INDEX "kelurahans_kecamatanId_idx" ON "kelurahans"("kecamatanId");

-- AddForeignKey
ALTER TABLE "kabupatens" ADD CONSTRAINT "kabupatens_provinsiId_fkey" FOREIGN KEY ("provinsiId") REFERENCES "provinsis"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kecamatans" ADD CONSTRAINT "kecamatans_kabupatenId_fkey" FOREIGN KEY ("kabupatenId") REFERENCES "kabupatens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kelurahans" ADD CONSTRAINT "kelurahans_kecamatanId_fkey" FOREIGN KEY ("kecamatanId") REFERENCES "kecamatans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
