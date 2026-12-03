import { prisma } from '@/core/db/prisma';
import type { KecamatanItem } from '../types';

export async function queryKecamatanByKabupaten(
  kabupatenId: string
): Promise<{ found: false } | { found: true; data: KecamatanItem[] }> {
  const parent = await prisma.kabupaten.findUnique({
    where: { id: kabupatenId },
    select: { id: true },
  });
  if (!parent) return { found: false };

  const data = await prisma.kecamatan.findMany({
    where: { kabupatenId },
    orderBy: { name: 'asc' },
    select: { id: true, kabupatenId: true, name: true },
  });
  return { found: true, data };
}
