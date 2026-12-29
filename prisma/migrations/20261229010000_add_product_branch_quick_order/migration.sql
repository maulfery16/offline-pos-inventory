-- Per-branch order for curated POS "Produk cepat" grid.
-- NULL means the product is not shown in the quick grid for that branch.
ALTER TABLE "product_branches" ADD COLUMN "quickOrder" INTEGER;

CREATE INDEX "product_branches_tenantId_branchId_quickOrder_idx"
  ON "product_branches"("tenantId", "branchId", "quickOrder");

-- Unique only for non-null orders; multiple NULLs are allowed per branch.
CREATE UNIQUE INDEX "product_branches_tenantId_branchId_quickOrder_key"
  ON "product_branches"("tenantId", "branchId", "quickOrder")
  WHERE "quickOrder" IS NOT NULL;
