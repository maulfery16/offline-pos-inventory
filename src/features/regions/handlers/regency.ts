import { prisma } from '@/core/db/prisma';
import type { RegencyItem } from '../types';

/**
 * Returns regencies for a province, or reports that the parent province does not exist.
 *
 * @param provinceId - Province identifier.
 * @returns Regency list or not-found result.
 */
export async function queryRegenciesByProvince(
  provinceId: string
): Promise<{ found: false } | { found: true; data: RegencyItem[] }> {
  const parent = await prisma.province.findUnique({
    where: { id: provinceId },
    select: { id: true },
  });
  if (!parent) return { found: false };

  const data = await prisma.regency.findMany({
    where: { provinceId },
    orderBy: { name: 'asc' },
    select: { id: true, provinceId: true, name: true },
  });
  return { found: true, data };
}
