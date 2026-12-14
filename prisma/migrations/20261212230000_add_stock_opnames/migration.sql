-- CreateTable
CREATE TABLE "stock_opnames" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "userId" UUID,
    "userName" VARCHAR(255),
    "documentNumber" VARCHAR(100) NOT NULL,
    "countedAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_opnames_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_opname_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "opnameId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "productName" VARCHAR(255) NOT NULL,
    "sku" VARCHAR(100) NOT NULL,
    "batchId" UUID,
    "batchNumber" VARCHAR(100),
    "expiryDate" TIMESTAMP(3),
    "systemQty" INTEGER NOT NULL,
    "physicalQty" INTEGER NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" VARCHAR(50),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_opname_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_opnames_tenantId_documentNumber_key" ON "stock_opnames"("tenantId", "documentNumber");

-- CreateIndex
CREATE INDEX "stock_opnames_tenantId_branchId_countedAt_idx" ON "stock_opnames"("tenantId", "branchId", "countedAt" DESC);

-- CreateIndex
CREATE INDEX "stock_opname_items_opnameId_idx" ON "stock_opname_items"("opnameId");

-- AddForeignKey
ALTER TABLE "stock_opnames" ADD CONSTRAINT "stock_opnames_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opnames" ADD CONSTRAINT "stock_opnames_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opnames" ADD CONSTRAINT "stock_opnames_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opname_items" ADD CONSTRAINT "stock_opname_items_opnameId_fkey" FOREIGN KEY ("opnameId") REFERENCES "stock_opnames"("id") ON DELETE CASCADE ON UPDATE CASCADE;
