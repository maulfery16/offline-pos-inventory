ALTER TABLE "users" ADD COLUMN "branchId" UUID;
CREATE INDEX "users_tenantId_branchId_idx" ON "users"("tenantId", "branchId");
