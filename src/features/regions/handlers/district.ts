import { prisma } from '@/core/db/prisma';
import type { DistrictItem } from '../types';

/**
 * Returns districts for a regency, or reports that the parent regency does not exist.
 *
 * @param regencyId - Regency identifier.
 * @returns District list or not-found result.
 */
export async function queryDistrictsByRegency(
  regencyId: string
): Promise<{ found: false } | { found: true; data: DistrictItem[] }> {
  const parent = await prisma.regency.findUnique({
    where: { id: regencyId },
    select: { id: true },
  });
  if (!parent) return { found: false };

  const data = await prisma.district.findMany({
    where: { regencyId },
    orderBy: { name: 'asc' },
    select: { id: true, regencyId: true, name: true },
  });
  return { found: true, data };
}
