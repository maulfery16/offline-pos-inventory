CREATE TABLE "supplier_credits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "supplierName" VARCHAR(255) NOT NULL,
    "stockOutId" UUID NOT NULL,
    "documentNumber" VARCHAR(100) NOT NULL,
    "creditDate" TIMESTAMP(3) NOT NULL,
    "totalCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'posted',
    "voidedAt" TIMESTAMP(3),
    "voidedBy" VARCHAR(255),
    "voidReason" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_credits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "supplier_credits_stockOutId_key" ON "supplier_credits"("stockOutId");
CREATE UNIQUE INDEX "supplier_credits_tenantId_documentNumber_key" ON "supplier_credits"("tenantId", "documentNumber");
CREATE INDEX "supplier_credits_tenantId_branchId_creditDate_idx" ON "supplier_credits"("tenantId", "branchId", "creditDate" DESC);
CREATE INDEX "supplier_credits_supplierId_idx" ON "supplier_credits"("supplierId");

ALTER TABLE "supplier_credits" ADD CONSTRAINT "supplier_credits_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_credits" ADD CONSTRAINT "supplier_credits_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_credits" ADD CONSTRAINT "supplier_credits_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_credits" ADD CONSTRAINT "supplier_credits_stockOutId_fkey" FOREIGN KEY ("stockOutId") REFERENCES "stock_outs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill credit notes for existing supplier returns that already carry a supplier.
INSERT INTO "supplier_credits" (
    "tenantId", "branchId", "supplierId", "supplierName", "stockOutId",
    "documentNumber", "creditDate", "totalCost", "status", "voidedAt", "voidedBy", "voidReason", "notes"
)
SELECT
    s."tenantId", s."branchId", s."supplierId", COALESCE(s."supplierName", sup."name"),
    s."id", 'CN-' || s."documentNumber", s."outDate", s."totalCost",
    s."status", s."voidedAt", s."voidedBy", s."voidReason", s."notes"
FROM "stock_outs" s
JOIN "suppliers" sup ON sup."id" = s."supplierId"
WHERE s."reason" = 'return_supplier'
  AND s."supplierId" IS NOT NULL;
