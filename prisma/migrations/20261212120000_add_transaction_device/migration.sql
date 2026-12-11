-- Shift reconciliation is per device (till), so each synced sale needs the
-- device that created it. Existing rows stay NULL and are excluded from
-- per-device shift windows.
ALTER TABLE "transactions" ADD COLUMN "deviceId" UUID;

CREATE INDEX "transactions_tenantId_branchId_deviceId_createdAt_idx"
  ON "transactions"("tenantId", "branchId", "deviceId", "createdAt");
