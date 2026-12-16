import { prisma } from '@/core/db/prisma';

/**
 * DB integration tests need an active device for auth checks. Seeded CI/dev
 * databases may not contain one, so create a fixture device automatically.
 */
export async function getOrCreateTestDevice() {
  const existing = await prisma.device.findFirst({
    where: { isRevoked: false },
    select: { id: true, tenantId: true, branchId: true },
  });
  if (existing) return existing;

  const branch = await prisma.branch.findFirst({
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, tenantId: true },
  });
  if (!branch) {
    throw new Error('test:db needs at least one seeded tenant and branch');
  }
  return prisma.device.create({
    data: {
      tenantId: branch.tenantId,
      branchId: branch.id,
      name: `Test Fixture Device ${Date.now()}`,
      lastSeenAt: new Date(),
    },
    select: { id: true, tenantId: true, branchId: true },
  });
}
