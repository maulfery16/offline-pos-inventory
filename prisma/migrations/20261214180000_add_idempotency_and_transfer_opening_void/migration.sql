-- Idempotency keys for stock documents.
ALTER TABLE "stock_outs" ADD COLUMN "requestId" UUID;
ALTER TABLE "stock_opnames" ADD COLUMN "requestId" UUID;
ALTER TABLE "stock_transfers" ADD COLUMN "requestId" UUID;
ALTER TABLE "opening_stocks" ADD COLUMN "requestId" UUID;

CREATE UNIQUE INDEX "stock_outs_tenantId_requestId_key" ON "stock_outs"("tenantId", "requestId");
CREATE UNIQUE INDEX "stock_opnames_tenantId_requestId_key" ON "stock_opnames"("tenantId", "requestId");
CREATE UNIQUE INDEX "stock_transfers_tenantId_requestId_key" ON "stock_transfers"("tenantId", "requestId");
CREATE UNIQUE INDEX "opening_stocks_tenantId_requestId_key" ON "opening_stocks"("tenantId", "requestId");

-- Transfer and opening stock can be reversed.
ALTER TABLE "stock_transfers" ADD COLUMN "status" VARCHAR(20) NOT NULL DEFAULT 'posted';
ALTER TABLE "stock_transfers" ADD COLUMN "voidedAt" TIMESTAMP(3);
ALTER TABLE "stock_transfers" ADD COLUMN "voidedBy" VARCHAR(255);
ALTER TABLE "stock_transfers" ADD COLUMN "voidReason" TEXT;

ALTER TABLE "opening_stocks" ADD COLUMN "status" VARCHAR(20) NOT NULL DEFAULT 'posted';
ALTER TABLE "opening_stocks" ADD COLUMN "voidedAt" TIMESTAMP(3);
ALTER TABLE "opening_stocks" ADD COLUMN "voidedBy" VARCHAR(255);
ALTER TABLE "opening_stocks" ADD COLUMN "voidReason" TEXT;
