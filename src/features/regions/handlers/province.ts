import { prisma } from '@/core/db/prisma';
import type { ProvinceItem } from '../types';

export async function queryAllProvinces(): Promise<ProvinceItem[]> {
  return prisma.province.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });
}
