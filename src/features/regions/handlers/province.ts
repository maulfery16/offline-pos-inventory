import { prisma } from '@/core/db/prisma';
import type { ProvinceItem } from '../types';

/**
 * Returns all Indonesian provinces ordered by name.
 *
 * @returns Province list.
 */
export async function queryAllProvinces(): Promise<ProvinceItem[]> {
  return prisma.province.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });
}
