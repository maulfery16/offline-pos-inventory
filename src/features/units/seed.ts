import { prisma } from '@/core/db';

const SEED_UNITS = [
  { code: 'pcs',    name: 'Pieces / Satuan' },
  { code: 'lusin',  name: 'Lusin (12 pcs)' },
  { code: 'karton', name: 'Karton' },
  { code: 'kg',     name: 'Kilogram' },
  { code: 'gram',   name: 'Gram' },
  { code: 'liter',  name: 'Liter' },
  { code: 'ml',     name: 'Mililiter' },
  { code: 'botol',  name: 'Botol' },
  { code: 'pak',    name: 'Pak / Paket' },
  { code: 'kodi',   name: 'Kodi (20 pcs)' },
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
