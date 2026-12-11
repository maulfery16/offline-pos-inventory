import { prisma } from '@/core/db';

const SEED_UNITS = [
  { code: 'PCS',    name: 'Pieces / Satuan' },
  { code: 'LUSIN',  name: 'Lusin (12 pcs)' },
  { code: 'KARTON', name: 'Karton' },
  { code: 'KG',     name: 'Kilogram' },
  { code: 'GRAM',   name: 'Gram' },
  { code: 'LITER',  name: 'Liter' },
  { code: 'ML',     name: 'Mililiter' },
  { code: 'BOTOL',  name: 'Botol' },
  { code: 'PAK',    name: 'Pak / Paket' },
  { code: 'KODI',   name: 'Kodi (20 pcs)' },
] as const;

/**
 * Creates the 10 default units for a tenant.
 * Safe to call multiple times — idempotent via skipDuplicates.
 */
export async function createSeedUnits(tenantId: string): Promise<void> {
  await prisma.unit.createMany({
    data: SEED_UNITS.map((u) => ({
      tenantId,
      code: u.code,
      name: u.name,
    })),
    skipDuplicates: true,
  });
}
