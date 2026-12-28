import { prisma } from '@/core/db/prisma';
import type { VillageItem } from '../types';

export async function queryVillagesByDistrict(
  districtId: string
): Promise<{ found: false } | { found: true; data: VillageItem[] }> {
  const parent = await prisma.district.findUnique({
    where: { id: districtId },
    select: { id: true },
  });
  if (!parent) return { found: false };

  const data = await prisma.village.findMany({
    where: { districtId },
    orderBy: { name: 'asc' },
    select: { id: true, districtId: true, name: true },
  });
  return { found: true, data };
}
