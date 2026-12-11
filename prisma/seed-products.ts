/**
 * Seed script: products + inventory batches (idempotent)
 *
 * Adds 15 realistic Indonesian retail products with batches to the RBBL tenant.
 * Safe to run multiple times — uses upsert for products and skips existing batches.
 *
 * Run (local):
 *   DATABASE_URL=... npx tsx prisma/seed-products.ts
 *
 * Run (against Vercel/production DB from local machine):
 *   DATABASE_URL="postgresql://prod-url..." npx tsx prisma/seed-products.ts
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// ── Seed units (mirrors units master data) ────────────────────────────────────
const SEED_UNITS = [
  { code: 'PCS',    name: 'Pieces'  },
  { code: 'BOTOL',  name: 'Botol'   },
  { code: 'PAK',    name: 'Pak'     },
  { code: 'KARTON', name: 'Karton'  },
  { code: 'KG',     name: 'Kilogram'},
  { code: 'LITER',  name: 'Liter'   },
  { code: 'GRAM',   name: 'Gram'    },
] as const;

async function ensureUnits(tenantId: string): Promise<Map<string, string>> {
  // Match existing units case-insensitively so seeding never adds case variants.
  const existing = await prisma.unit.findMany({
    where: { tenantId, deletedAt: null },
    select: { id: true, code: true },
  });
  const units = new Map(existing.map((u) => [u.code.toLowerCase(), u.id]));

  for (const seed of SEED_UNITS) {
    if (units.has(seed.code.toLowerCase())) continue;
    const created = await prisma.unit.create({
      data: { tenantId, code: seed.code, name: seed.name },
    });
    units.set(seed.code.toLowerCase(), created.id);
  }

  return units;
}

// ── Product catalogue ─────────────────────────────────────────────────────────
const PRODUCTS = [
  {
    sku: 'SKU-001',
    name: 'Indomie Goreng',
    barcode: '8992388011565',
    unitCode: 'pcs',
    defaultPrice: 3500,
    reorderPoint: 20,
    batches: [
      { batchNumber: 'BATCH-A1', unitCost: 2800, qty: 100, expiryDays: 180 },
      { batchNumber: 'BATCH-A2', unitCost: 2900, qty: 50,  expiryDays: 90  },
    ],
  },
  {
    sku: 'SKU-002',
    name: 'Aqua 600ml',
    barcode: '8999999025356',
    unitCode: 'botol',
    defaultPrice: 4000,
    reorderPoint: 30,
    batches: [
      { batchNumber: 'BATCH-B1', unitCost: 3000, qty: 200, expiryDays: 365 },
    ],
  },
  {
    sku: 'SKU-003',
    name: 'Teh Botol Sosro 250ml',
    barcode: '8997002050308',
    unitCode: 'botol',
    defaultPrice: 5000,
    reorderPoint: 15,
    batches: [
      { batchNumber: 'BATCH-C1', unitCost: 3800, qty: 80, expiryDays: 60 },
      { batchNumber: 'BATCH-C2', unitCost: 3900, qty: 40, expiryDays: 7  }, // near expiry
    ],
  },
  {
    sku: 'SKU-004',
    name: 'Mie Sedaap Goreng',
    barcode: '8993001810012',
    unitCode: 'pcs',
    defaultPrice: 3200,
    reorderPoint: 25,
    batches: [
      { batchNumber: 'BATCH-D1', unitCost: 2500, qty: 150, expiryDays: 180 },
    ],
  },
  {
    sku: 'SKU-005',
    name: 'Kopi Kapal Api Special',
    barcode: '8992775200016',
    unitCode: 'pak',
    defaultPrice: 8500,
    reorderPoint: 10,
    batches: [
      { batchNumber: 'BATCH-E1', unitCost: 6500, qty: 60, expiryDays: 365 },
    ],
  },
  {
    sku: 'SKU-006',
    name: 'Susu Ultra Milk Full Cream 250ml',
    barcode: '8992780200018',
    unitCode: 'pak',
    defaultPrice: 6000,
    reorderPoint: 20,
    batches: [
      { batchNumber: 'BATCH-F1', unitCost: 4500, qty: 120, expiryDays: 45 },
      { batchNumber: 'BATCH-F2', unitCost: 4600, qty: 60,  expiryDays: 14 }, // near expiry
    ],
  },
  {
    sku: 'SKU-007',
    name: 'Rinso Anti Noda 900g',
    barcode: '8999999175002',
    unitCode: 'pak',
    defaultPrice: 22000,
    reorderPoint: 8,
    batches: [
      { batchNumber: 'BATCH-G1', unitCost: 17000, qty: 40, expiryDays: 730 },
    ],
  },
  {
    sku: 'SKU-008',
    name: 'Minyak Goreng Bimoli 1L',
    barcode: '8992735101001',
    unitCode: 'botol',
    defaultPrice: 18000,
    reorderPoint: 12,
    batches: [
      { batchNumber: 'BATCH-H1', unitCost: 14000, qty: 50, expiryDays: 365 },
    ],
  },
  {
    sku: 'SKU-009',
    name: 'Gula Pasir Gulaku 1kg',
    barcode: '8992735103012',
    unitCode: 'pak',
    defaultPrice: 15000,
    reorderPoint: 15,
    batches: [
      { batchNumber: 'BATCH-I1', unitCost: 12000, qty: 80, expiryDays: 730 },
    ],
  },
  {
    sku: 'SKU-010',
    name: 'Beras Ramos 5kg',
    barcode: '8993001830016',
    unitCode: 'pak',
    defaultPrice: 65000,
    reorderPoint: 5,
    batches: [
      { batchNumber: 'BATCH-J1', unitCost: 52000, qty: 20, expiryDays: 180 },
    ],
  },
  {
    sku: 'SKU-011',
    name: 'Sabun Lifebuoy 90g',
    barcode: '8999999002002',
    unitCode: 'pcs',
    defaultPrice: 5500,
    reorderPoint: 20,
    batches: [
      { batchNumber: 'BATCH-K1', unitCost: 4000, qty: 100, expiryDays: 730 },
    ],
  },
  {
    sku: 'SKU-012',
    name: 'Pocari Sweat 500ml',
    barcode: '8999999180006',
    unitCode: 'botol',
    defaultPrice: 8000,
    reorderPoint: 15,
    batches: [
      { batchNumber: 'BATCH-L1', unitCost: 6000, qty: 72, expiryDays: 90 },
    ],
  },
  {
    sku: 'SKU-013',
    name: 'Chitato Sapi Panggang 68g',
    barcode: '8992775120010',
    unitCode: 'pcs',
    defaultPrice: 10000,
    reorderPoint: 10,
    batches: [
      { batchNumber: 'BATCH-M1', unitCost: 7500, qty: 48, expiryDays: 60 },
      { batchNumber: 'BATCH-M2', unitCost: 7800, qty: 24, expiryDays: 30 }, // near expiry
    ],
  },
  {
    sku: 'SKU-014',
    name: 'Pepsodent Pasta Gigi 190g',
    barcode: '8999999001008',
    unitCode: 'pcs',
    defaultPrice: 14000,
    reorderPoint: 8,
    batches: [
      { batchNumber: 'BATCH-N1', unitCost: 10500, qty: 36, expiryDays: 730 },
    ],
  },
  {
    sku: 'SKU-015',
    name: 'Telur Ayam Negeri 1kg',
    barcode: null,
    unitCode: 'kg',
    defaultPrice: 28000,
    reorderPoint: 10,
    batches: [
      { batchNumber: 'BATCH-O1', unitCost: 24000, qty: 30, expiryDays: 7 }, // perishable
    ],
  },
] as const;

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  console.log('🌱  Seeding products + batches…\n');

  // 1. Find tenant RBBL
  const tenant = await prisma.tenant.findUnique({ where: { code: 'RBBL' } });
  if (!tenant) {
    console.error('❌  Tenant RBBL not found. Run prisma/seed.ts first.');
    process.exit(1);
  }
  console.log(`  ✔  Tenant: ${tenant.name} (${tenant.id})`);

  // 2. Find branch BGBGN
  const branch = await prisma.branch.findUnique({
    where: { tenantId_code: { tenantId: tenant.id, code: 'BGBGN' } },
  });
  if (!branch) {
    console.error('❌  Branch BGBGN not found. Run prisma/seed.ts first.');
    process.exit(1);
  }
  console.log(`  ✔  Branch: ${branch.name} (${branch.id})\n`);

  // 3. Ensure units exist and build code → id map
  const unitMap = await ensureUnits(tenant.id);
  console.log(`  ✔  Units ready (${unitMap.size} codes mapped)\n`);

  // 4. Upsert products + create missing batches
  const now = new Date();
  let productCount = 0;
  let batchCreated = 0;
  let batchSkipped = 0;

  for (const p of PRODUCTS) {
    const unitId = unitMap.get(p.unitCode) ?? null;

    const product = await prisma.product.upsert({
      where: { tenantId_sku: { tenantId: tenant.id, sku: p.sku } },
      update: {
        name: p.name,
        defaultPrice: p.defaultPrice,
        reorderPoint: p.reorderPoint,
        unitId,
      },
      create: {
        tenantId: tenant.id,
        sku: p.sku,
        name: p.name,
        barcode: p.barcode ?? undefined,
        defaultPrice: p.defaultPrice,
        reorderPoint: p.reorderPoint,
        unitId,
        itemType: 'INV',
        baseBarcode: p.barcode ?? null,
        baseUnitId: unitId,
        basePrice: p.defaultPrice,
      },
    });

    productCount++;

    for (const b of p.batches) {
      const existing = await prisma.inventoryBatch.findFirst({
        where: {
          productId: product.id,
          branchId: branch.id,
          batchNumber: b.batchNumber,
        },
        select: { id: true },
      });

      if (existing) {
        batchSkipped++;
        continue;
      }

      const expiryDate = new Date(now);
      expiryDate.setDate(expiryDate.getDate() + b.expiryDays);

      await prisma.inventoryBatch.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          productId: product.id,
          batchNumber: b.batchNumber,
          receivedDate: now,
          expiryDate,
          unitCost: b.unitCost,
          initialQty: b.qty,
          currentQty: b.qty,
        },
      });

      batchCreated++;
    }

    const batchLabel = `${p.batches.length} batch`;
    const unitLabel  = unitId ? p.unitCode : `${p.unitCode} (unit not found — null)`;
    console.log(`  ✔  ${p.sku}  ${p.name.padEnd(35)} unit: ${unitLabel}  batches: ${batchLabel}`);
  }

  // 5. Summary
  console.log('\n─────────────────────────────────────────');
  console.log(`✅  Done!`);
  console.log(`    Products upserted : ${productCount}`);
  console.log(`    Batches created   : ${batchCreated}`);
  console.log(`    Batches skipped   : ${batchSkipped} (already exist)`);
  console.log('─────────────────────────────────────────\n');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
