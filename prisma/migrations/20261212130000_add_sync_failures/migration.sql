-- A failed push is quarantined so one bad sale does not block the device's
-- whole sync queue. The raw transaction + items are kept for manual replay.
CREATE TABLE "sync_failures" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "deviceId" UUID,
  "transactionId" VARCHAR(100),
  "payload" JSONB NOT NULL,
  "error" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "sync_failures_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sync_failures_tenantId_createdAt_idx"
  ON "sync_failures"("tenantId", "createdAt");
