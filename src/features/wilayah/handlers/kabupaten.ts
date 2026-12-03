import { prisma } from '@/core/db/prisma';
import type { KabupatenItem } from '../types';

export async function queryKabupatenByProvinsi(
  provinsiId: string
): Promise<{ found: false } | { found: true; data: KabupatenItem[] }> {
  const parent = await prisma.provinsi.findUnique({
    where: { id: provinsiId },
    select: { id: true },
  });
  if (!parent) return { found: false };

  const data = await prisma.kabupaten.findMany({
    where: { provinsiId },
    orderBy: { name: 'asc' },
    select: { id: true, provinsiId: true, name: true },
  });
  return { found: true, data };
}
