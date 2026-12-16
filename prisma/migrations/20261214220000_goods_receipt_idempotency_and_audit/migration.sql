ALTER TABLE "goods_receipts" ADD COLUMN "requestId" UUID;
ALTER TABLE "goods_receipts" ADD COLUMN "userId" UUID;
ALTER TABLE "goods_receipts" ADD COLUMN "userName" VARCHAR(255);

CREATE UNIQUE INDEX "goods_receipts_tenantId_requestId_key"
  ON "goods_receipts"("tenantId", "requestId");

CREATE UNIQUE INDEX "goods_receipts_tenantId_branchId_supplierId_invoiceNumber_key"
  ON "goods_receipts"("tenantId", "branchId", "supplierId", "invoiceNumber");
