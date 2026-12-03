import { prisma } from '@/core/db/prisma';
import type { KelurahanItem } from '../types';

export async function queryKelurahanByKecamatan(
  kecamatanId: string
): Promise<{ found: false } | { found: true; data: KelurahanItem[] }> {
  const parent = await prisma.kecamatan.findUnique({
    where: { id: kecamatanId },
    select: { id: true },
  });
  if (!parent) return { found: false };

  const data = await prisma.kelurahan.findMany({
    where: { kecamatanId },
    orderBy: { name: 'asc' },
    select: { id: true, kecamatanId: true, name: true },
  });
  return { found: true, data };
}
