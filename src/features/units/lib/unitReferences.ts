/**
 * Counts active product/price references that block unit deletion.
 */

import type { PrismaClient } from '@prisma/client';

/**
 * Number of active records that point at a unit. A unit used as a product's
 * base unit, a conversion, or a price tier must not be soft-deleted: the
 * product or price row would keep a reference to a deleted unit.
 */
export async function countUnitReferences(
  prisma: PrismaClient,
  tenantId: string,
  unitId: string,
): Promise<number> {
  const [products, conversions, priceTiers] = await Promise.all([
    prisma.product.count({
      where: {
        tenantId,
        deletedAt: null,
        OR: [{ unitId }, { baseUnitId: unitId }],
      },
    }),
    prisma.unitConversion.count({
      where: { tenantId, unitId, deletedAt: null },
    }),
    prisma.priceTier.count({
      where: { unitId, deletedAt: null, product: { tenantId } },
    }),
  ]);
  return products + conversions + priceTiers;
}
