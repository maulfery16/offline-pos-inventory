import { prisma } from '@/core/db/prisma';
import type { ProvinsiItem } from '../types';

export async function queryAllProvinsi(): Promise<ProvinsiItem[]> {
  return prisma.provinsi.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });
}
