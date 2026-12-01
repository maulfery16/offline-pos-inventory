/**
 * migrate-unit-fk.ts
 *
 * Stages 0, 3, 4, 5 of the Master Data Satuan migration:
 *
 *   Stage 0 — Seed default units for every existing tenant (idempotent).
 *   Stage 3 — Populate products.unitId by matching products.unit (free-text)
 *             against units.code (case-insensitive) in the same tenant.
 *             Creates a new units record if no match exists.
 *             Skips products where unit is NULL or empty string.
 *   Stage 4 — Add FK constraint products.unitId → units.id (skips if exists).
 *   Stage 5 — Verify all products have a non-NULL unitId, then drop the
 *             legacy products.unit column.  Aborts if any NULL remains.
 *
 * Run (pick whichever TypeScript runner is available):
 *   DATABASE_URL=... npx tsx prisma/scripts/migrate-unit-fk.ts
 *   DATABASE_URL=... npx ts-node --compiler-options '{"module":"CommonJS"}' prisma/scripts/migrate-unit-fk.ts
 */

import { PrismaClient, Prisma } from '@prisma/client';

const prisma = new PrismaClient();

// ---------------------------------------------------------------------------
// Seed data — mirrors src/features/units/seed.ts but without the @/ alias
// ---------------------------------------------------------------------------

const SEED_UNITS: Array<{ code: string; name: string }> = [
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
];

async function createSeedUnits(tenantId: string): Promise<void> {
  await prisma.unit.createMany({
    data: SEED_UNITS.map((u) => ({ tenantId, code: u.code, name: u.name })),
    skipDuplicates: true,
  });
}

// ---------------------------------------------------------------------------
// Stage 0: Seed default units for all existing tenants
// ---------------------------------------------------------------------------

async function stage0_seedAllTenants(): Promise<void> {
  console.log('\n── Stage 0: Seeding default units for all tenants ──');

  const tenants = await prisma.tenant.findMany({
    select: { id: true, name: true },
    where: { deletedAt: null },
  });

  for (const tenant of tenants) {
    await createSeedUnits(tenant.id);
    console.log(`  ✔  Seeded units for tenant: ${tenant.name} (${tenant.id})`);
  }

  console.log(`  Total tenants seeded: ${tenants.length}`);
}

// ---------------------------------------------------------------------------
// Stage 3: Populate products.unitId from products.unit free-text
// ---------------------------------------------------------------------------

async function stage3_migrateUnitStrings(): Promise<void> {
  console.log('\n── Stage 3: Migrating products.unit → products.unitId ──');

  // Load all products that still need migration (unitId IS NULL)
  // We read the raw `unit` column via queryRaw because Prisma's generated client
  // may not expose it after the schema started transitioning.
  const unmigrated = await prisma.$queryRaw<
    Array<{ id: string; tenantId: string; unit: string | null }>
  >`
    SELECT id, "tenantId", unit
    FROM   products
    WHERE  "unitId" IS NULL
  `;

  console.log(`  Products awaiting migration: ${unmigrated.length}`);

  let skipped = 0;
  let matched = 0;
  let created = 0;

  for (const product of unmigrated) {
    // Requirement 7.7 — skip NULL or empty unit string
    const rawUnit = product.unit?.trim() ?? '';
    if (!rawUnit) {
      skipped++;
      continue;
    }

    const normalizedCode = rawUnit.toLowerCase();

    // Try to find an existing unit (case-insensitive) for this tenant
    const existingUnit = await prisma.unit.findFirst({
      where: {
        tenantId: product.tenantId,
        code: { equals: normalizedCode, mode: 'insensitive' },
        deletedAt: null,
      },
    });

    let unitId: string;

    if (existingUnit) {
      unitId = existingUnit.id;
      matched++;
    } else {
      // Requirement 7.6 — create a new unit using the normalized (lowercase) code
      const newUnit = await prisma.unit.create({
        data: {
          tenantId: product.tenantId,
          code: normalizedCode,
          name: null,
        },
      });
      unitId = newUnit.id;
      created++;
      console.log(`    Created unit "${normalizedCode}" for tenant ${product.tenantId}`);
    }

    // Assign the resolved unitId to the product
    await prisma.$executeRaw`
      UPDATE products SET "unitId" = ${unitId}::uuid WHERE id = ${product.id}::uuid
    `;
  }

  console.log(`  ✔  Matched : ${matched}`);
  console.log(`  ✔  Created : ${created}`);
  console.log(`  ✔  Skipped : ${skipped} (NULL/empty unit string)`);
}

// ---------------------------------------------------------------------------
// Stage 4: Add FK constraint (skips gracefully if already present)
// ---------------------------------------------------------------------------

async function stage4_addFkConstraint(): Promise<void> {
  console.log('\n── Stage 4: Adding FK constraint products.unitId → units.id ──');

  // Check if the constraint already exists in pg_constraint
  const existing = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*) AS count
    FROM   pg_constraint
    WHERE  conname = 'products_unitId_fkey'
      AND  conrelid = 'products'::regclass
  `;

  if (Number(existing[0].count) > 0) {
    console.log('  ⚡  FK constraint already exists — skipping.');
    return;
  }

  await prisma.$executeRaw`
    ALTER TABLE products
    ADD CONSTRAINT "products_unitId_fkey"
    FOREIGN KEY ("unitId") REFERENCES units(id) ON DELETE SET NULL
  `;

  console.log('  ✔  FK constraint added.');
}

// ---------------------------------------------------------------------------
// Stage 5: Verify all products are migrated, then drop legacy column
// ---------------------------------------------------------------------------

async function stage5_verifyAndDropColumn(): Promise<void> {
  console.log('\n── Stage 5: Verifying migration and dropping products.unit column ──');

  // Requirement 8.2 — count products still missing unitId
  const result = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*) AS count FROM products WHERE "unitId" IS NULL
  `;
  const nullCount = Number(result[0].count);

  if (nullCount > 0) {
    throw new Error(
      `Stage 5 aborted: ${nullCount} product(s) still have unitId = NULL. ` +
      `Fix the data before dropping the legacy column.`
    );
  }

  // Check if the legacy column still exists before attempting to drop it
  const colExists = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*) AS count
    FROM   information_schema.columns
    WHERE  table_name  = 'products'
      AND  column_name = 'unit'
  `;

  if (Number(colExists[0].count) === 0) {
    console.log('  ⚡  Column products.unit already dropped — skipping.');
    return;
  }

  // Requirement 8.3 — drop the free-text unit column
  await prisma.$executeRaw`ALTER TABLE products DROP COLUMN unit`;

  console.log('  ✔  Column products.unit dropped.');
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log('🚀  migrate-unit-fk.ts — starting migration');

  try {
    await stage0_seedAllTenants();
    await stage3_migrateUnitStrings();
    await stage4_addFkConstraint();
    await stage5_verifyAndDropColumn();

    console.log('\n✅  Migration complete!\n');
  } catch (err) {
    console.error('\n❌  Migration failed:', err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
