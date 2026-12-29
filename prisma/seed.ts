/**
 * Seed script for end-to-end development/testing.
 *
 * Creates:
 *   - 1 Tenant  : Rumah Beku Bu Lilim  (code: RBBL)
 *   - 1 Branch  : Rumah Beku Bu Lilim  (code: BGBGN)
 *   - 1 TenantAdmin (device registration password: admin123)
 *   - 3 Users:
 *       cashier (role: kasir) → Budi Santoso  PIN: 1234
 *       admin   → Siti Rahayu      email: siti@rbbl.id   password: admin123
 *       owner   → Ahmad Wijaya     email: ahmad@rbbl.id  password: owner123
 *   - 7 Units
 *   - 7 Categories
 *   - 10 Brands
 *   - 15 Products with InventoryBatches (linked to unit, category, brand)
 *
 * Run:
 *   npx tsx prisma/seed.ts
 * Or:
 *   npx prisma db seed
 */

import { existsSync, readFileSync } from 'fs';
import { randomUUID } from 'crypto';
import path from 'path';
import { parse } from 'csv-parse/sync';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// ── CSV types (regions) ──────────────────────────────────────────────────────
interface ProvinceRow { id: string; name: string }
interface RegencyRow  { id: string; province_id: string; name: string }
interface DistrictRow { id: string; regency_id: string;  name: string }
interface VillageRow  { id: string; district_id: string; name: string }

// ── CSV parser (prisma/regions) ──────────────────────────────────────────────
function parseCsv<T>(filename: string): T[] {
  const filePath = path.join(process.cwd(), 'prisma', 'regions', filename);
  if (!existsSync(filePath)) {
    throw new Error(`File CSV wilayah tidak ditemukan: ${filePath}`);
  }
  const content = readFileSync(filePath, 'utf-8');
  return parse(content, {
    columns: true,
    skip_empty_lines: true,
    cast: (value, context) => {
      // Keep id / parent-id fields as strings (avoid numeric coercion)
      if (context.column === 'id' || (typeof context.column === 'string' && context.column.endsWith('_id'))) return value as string;
      return value;
    },
  }) as T[];
}

// ── seedRegions (regions) ────────────────────────────────────────────────────
async function seedRegions(prisma: PrismaClient): Promise<void> {
  // Idempotency guard
  const count = await prisma.province.count();
  if (count > 0) {
    console.log('  –  Wilayah sudah ada, dilewati');
    return;
  }

  // Provinces
  const provinces = parseCsv<ProvinceRow>('provinces.csv');
  await prisma.province.createMany({
    data: provinces.map((p) => ({ id: p.id, name: p.name })),
    skipDuplicates: true,
  });

  // Guard: regencies need provinces
  if ((await prisma.province.count()) === 0) {
    throw new Error('Tabel provinsis kosong, jalankan seed provinces dulu');
  }

  // Regencies
  const regencies = parseCsv<RegencyRow>('regencies.csv');
  await prisma.regency.createMany({
    data: regencies.map((r) => ({ id: r.id, provinceId: r.province_id, name: r.name })),
    skipDuplicates: true,
  });

  // Guard: districts need regencies
  if ((await prisma.regency.count()) === 0) {
    throw new Error('Tabel kabupatens kosong, jalankan seed regencies dulu');
  }

  // Districts
  const districts = parseCsv<DistrictRow>('districts.csv');
  await prisma.district.createMany({
    data: districts.map((d) => ({ id: d.id, regencyId: d.regency_id, name: d.name })),
    skipDuplicates: true,
  });

  // Guard: villages need districts
  if ((await prisma.district.count()) === 0) {
    throw new Error('Tabel kecamatans kosong, jalankan seed districts dulu');
  }

  // Villages (batched)
  const villages = parseCsv<VillageRow>('villages.csv');
  const BATCH_SIZE = 500;
  const LOG_INTERVAL = 5_000;
  let sent = 0;

  for (let i = 0; i < villages.length; i += BATCH_SIZE) {
    const chunk = villages.slice(i, i + BATCH_SIZE);
    await prisma.village.createMany({
      data: chunk.map((v) => ({
        id: v.id,
        districtId: v.district_id,
        name: v.name,
      })),
      skipDuplicates: true,
    });
    sent += chunk.length;
    if (sent % LOG_INTERVAL < BATCH_SIZE || sent >= villages.length) {
      console.log(`  ⏳  Villages: ${sent.toLocaleString()} / ${villages.length.toLocaleString()} dikirim`);
    }
  }

  console.log(`  ✔  Wilayah selesai:`);
  console.log(`       Provinsi : ${provinces.length}`);
  console.log(`       Kabupaten: ${regencies.length}`);
  console.log(`       Kecamatan: ${districts.length}`);
  console.log(`       Kelurahan: ${villages.length}`);
}

// ── Units ─────────────────────────────────────────────────────────────────────
const SEED_UNITS = [
  { code: 'PCS',    name: 'Pieces'   },
  { code: 'BOTOL',  name: 'Botol'    },
  { code: 'PAK',    name: 'Pak'      },
  { code: 'KARTON', name: 'Karton'   },
  { code: 'KG',     name: 'Kilogram' },
  { code: 'LITER',  name: 'Liter'    },
  { code: 'GRAM',   name: 'Gram'     },
] as const;

// ── Categories ────────────────────────────────────────────────────────────────
const SEED_CATEGORIES = [
  { name: 'MAKANAN INSTAN',    note: 'Mie, bihun, dan produk instan lainnya' },
  { name: 'MINUMAN',           note: 'Air mineral, jus, minuman isotonic' },
  { name: 'BAHAN POKOK',       note: 'Beras, gula, minyak goreng' },
  { name: 'SUSU & DAIRY',      note: 'Susu cair, susu bubuk, produk olahan susu' },
  { name: 'PERAWATAN TUBUH',   note: 'Sabun, shampo, pasta gigi, deodoran' },
  { name: 'PEMBERSIH RUMAH',   note: 'Deterjen, sabun cuci piring, pembersih lantai' },
  { name: 'CAMILAN',           note: 'Keripik, biskuit, permen, cokelat' },
] as const;

// ── Brands ────────────────────────────────────────────────────────────────────
const SEED_BRANDS = [
  { name: 'INDOFOOD',   note: 'PT Indofood Sukses Makmur Tbk' },
  { name: 'AQUA',       note: 'PT Tirta Investama (Danone)' },
  { name: 'SOSRO',      note: 'PT Sinar Sosro' },
  { name: 'WINGS',      note: 'Wings Group' },
  { name: 'KAPAL API',  note: 'PT Santos Jaya Abadi' },
  { name: 'ULTRA MILK', note: 'PT Ultra Jaya Milk Industry' },
  { name: 'UNILEVER',   note: 'PT Unilever Indonesia Tbk' },
  { name: 'BIMOLI',     note: 'PT Salim Ivomas Pratama Tbk' },
  { name: 'GULAKU',     note: 'PT Sugar Group Companies' },
  { name: 'POCARI',     note: 'Otsuka Pharmaceutical' },
] as const;

// ── Products ──────────────────────────────────────────────────────────────────
const PRODUCTS = [
  {
    sku: 'SKU-001',
    name: 'Indomie Goreng',
    barcode: '8992388011565',
    unitCode: 'PCS',
    categoryName: 'MAKANAN INSTAN',
    brandName: 'INDOFOOD',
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
    unitCode: 'BOTOL',
    categoryName: 'MINUMAN',
    brandName: 'AQUA',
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
    unitCode: 'BOTOL',
    categoryName: 'MINUMAN',
    brandName: 'SOSRO',
    defaultPrice: 5000,
    reorderPoint: 15,
    batches: [
      { batchNumber: 'BATCH-C1', unitCost: 3800, qty: 80, expiryDays: 60 },
      { batchNumber: 'BATCH-C2', unitCost: 3900, qty: 40, expiryDays: 7  },
    ],
  },
  {
    sku: 'SKU-004',
    name: 'Mie Sedaap Goreng',
    barcode: '8993001810012',
    unitCode: 'PCS',
    categoryName: 'MAKANAN INSTAN',
    brandName: 'WINGS',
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
    unitCode: 'PAK',
    categoryName: 'MINUMAN',
    brandName: 'KAPAL API',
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
    unitCode: 'PAK',
    categoryName: 'SUSU & DAIRY',
    brandName: 'ULTRA MILK',
    defaultPrice: 6000,
    reorderPoint: 20,
    batches: [
      { batchNumber: 'BATCH-F1', unitCost: 4500, qty: 120, expiryDays: 45 },
      { batchNumber: 'BATCH-F2', unitCost: 4600, qty: 60,  expiryDays: 14 },
    ],
  },
  {
    sku: 'SKU-007',
    name: 'Rinso Anti Noda 900g',
    barcode: '8999999175002',
    unitCode: 'PAK',
    categoryName: 'PEMBERSIH RUMAH',
    brandName: 'UNILEVER',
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
    unitCode: 'BOTOL',
    categoryName: 'BAHAN POKOK',
    brandName: 'BIMOLI',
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
    unitCode: 'PAK',
    categoryName: 'BAHAN POKOK',
    brandName: 'GULAKU',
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
    unitCode: 'PAK',
    categoryName: 'BAHAN POKOK',
    brandName: 'INDOFOOD',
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
    unitCode: 'PCS',
    categoryName: 'PERAWATAN TUBUH',
    brandName: 'UNILEVER',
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
    unitCode: 'BOTOL',
    categoryName: 'MINUMAN',
    brandName: 'POCARI',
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
    unitCode: 'PCS',
    categoryName: 'CAMILAN',
    brandName: 'INDOFOOD',
    defaultPrice: 10000,
    reorderPoint: 10,
    batches: [
      { batchNumber: 'BATCH-M1', unitCost: 7500, qty: 48, expiryDays: 60 },
      { batchNumber: 'BATCH-M2', unitCost: 7800, qty: 24, expiryDays: 30 },
    ],
  },
  {
    sku: 'SKU-014',
    name: 'Pepsodent Pasta Gigi 190g',
    barcode: '8999999001008',
    unitCode: 'PCS',
    categoryName: 'PERAWATAN TUBUH',
    brandName: 'UNILEVER',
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
    unitCode: 'KG',
    categoryName: 'BAHAN POKOK',
    brandName: null,
    defaultPrice: 28000,
    reorderPoint: 10,
    batches: [
      { batchNumber: 'BATCH-O1', unitCost: 24000, qty: 30, expiryDays: 7 },
    ],
  },
] as const;

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  console.log('🌱  Seeding database…\n');

  // ── Regions (static reference data) ─────────────────────────────────────────
  console.log('  Seeding wilayah…');
  await seedRegions(prisma);

  // ── Tenant ─────────────────────────────────────────────────────────────────
  let tenant = await prisma.tenant.findUnique({ where: { code: 'RBBL' } });
  if (!tenant) {
    tenant = await prisma.tenant.create({
      data: {
        name: 'Rumah Beku Bu Lilim',
        code: 'RBBL',
        address: 'Jalan Bagbagan, Palabuhanratu',
        phone: '08156267498',
        email: 'info_rbbl@gmail.com',
      },
    });
    console.log(`  ✔  Tenant dibuat: ${tenant.name} (${tenant.id})`);
  } else {
    console.log(`  –  Tenant sudah ada, dilewati: ${tenant.name} (${tenant.id})`);
  }

  // ── Branch ─────────────────────────────────────────────────────────────────
  let branch = await prisma.branch.findUnique({
    where: { tenantId_code: { tenantId: tenant.id, code: 'BGBGN' } },
  });
  if (!branch) {
    branch = await prisma.branch.create({
      data: {
        tenantId: tenant.id,
        name: 'Rumah Beku Bu Lilim',
        code: 'BGBGN',
        address: 'Jalan Bagbagan, Palabuhanratu',
      },
    });
    console.log(`  ✔  Branch dibuat: ${branch.name} (${branch.id})`);
  } else {
    console.log(`  –  Branch sudah ada, dilewati: ${branch.name} (${branch.id})`);
  }

  // ── TenantAdmin ────────────────────────────────────────────────────────────
  const existingTenantAdmin = await prisma.tenantAdmin.findUnique({ where: { tenantId: tenant.id } });
  if (!existingTenantAdmin) {
    const adminPasswordHash = await bcrypt.hash('admin123', 12);
    await prisma.tenantAdmin.create({
      data: { tenantId: tenant.id, passwordHash: adminPasswordHash },
    });
    console.log('  ✔  TenantAdmin dibuat, password: admin123');
  } else {
    console.log('  –  TenantAdmin sudah ada, dilewati');
  }

  // ── Users ──────────────────────────────────────────────────────────────────
  // Unusable PIN for email-only accounts; never share a known default PIN.
  const dummyHash = await bcrypt.hash(`unused-${randomUUID()}-${Math.random()}`, 12);

  const existingCashier = await prisma.user.findUnique({
    where: { tenantId_email: { tenantId: tenant.id, email: 'budi@rbbl.id' } },
  });
  if (!existingCashier) {
    const cashierPinHash = await bcrypt.hash('1234', 12);
    await prisma.user.create({
      data: { tenantId: tenant.id, branchId: branch.id, name: 'Budi Santoso', email: 'budi@rbbl.id', pinHash: cashierPinHash, role: 'kasir', isActive: true },
    });
    console.log('  ✔  Kasir dibuat: Budi Santoso — PIN: 1234');
  } else {
    console.log('  –  Kasir sudah ada, dilewati');
  }

  const existingAdmin = await prisma.user.findUnique({
    where: { tenantId_email: { tenantId: tenant.id, email: 'siti@rbbl.id' } },
  });
  if (!existingAdmin) {
    const adminUserHash = await bcrypt.hash('admin123', 12);
    await prisma.user.create({
      data: { tenantId: tenant.id, branchId: branch.id, name: 'Siti Rahayu', email: 'siti@rbbl.id', pinHash: dummyHash, passwordHash: adminUserHash, role: 'admin', isActive: true },
    });
    console.log('  ✔  Admin dibuat: Siti Rahayu — email: siti@rbbl.id  password: admin123');
  } else {
    console.log('  –  Admin sudah ada, dilewati');
  }

  const existingOwner = await prisma.user.findUnique({
    where: { tenantId_email: { tenantId: tenant.id, email: 'ahmad@rbbl.id' } },
  });
  if (!existingOwner) {
    const ownerUserHash = await bcrypt.hash('owner123', 12);
    await prisma.user.create({
      data: { tenantId: tenant.id, name: 'Ahmad Wijaya', email: 'ahmad@rbbl.id', pinHash: dummyHash, passwordHash: ownerUserHash, role: 'owner', isActive: true },
    });
    console.log('  ✔  Owner dibuat: Ahmad Wijaya — email: ahmad@rbbl.id  password: owner123');
  } else {
    console.log('  –  Owner sudah ada, dilewati');
  }

  // ── Units ──────────────────────────────────────────────────────────────────
  console.log('\n  Seeding units…');
  await prisma.unit.createMany({
    data: SEED_UNITS.map((u) => ({ tenantId: tenant.id, code: u.code, name: u.name })),
    skipDuplicates: true,
  });
  const units = await prisma.unit.findMany({
    where: { tenantId: tenant.id, deletedAt: null },
    select: { id: true, code: true },
  });
  const unitMap = new Map(units.map((u) => [u.code, u.id]));
  console.log(`  ✔  Units ready (${unitMap.size} codes)`);

  // ── Categories ─────────────────────────────────────────────────────────────
  console.log('\n  Seeding categories…');
  await prisma.category.createMany({
    data: SEED_CATEGORIES.map((c) => ({ tenantId: tenant.id, name: c.name, note: c.note })),
    skipDuplicates: true,
  });
  const categories = await prisma.category.findMany({
    where: { tenantId: tenant.id, deletedAt: null },
    select: { id: true, name: true },
  });
  const categoryMap = new Map(categories.map((c) => [c.name, c.id]));
  console.log(`  ✔  Categories ready (${categoryMap.size})`);

  // ── Brands ─────────────────────────────────────────────────────────────────
  console.log('\n  Seeding brands…');
  await prisma.brand.createMany({
    data: SEED_BRANDS.map((b) => ({ tenantId: tenant.id, name: b.name, note: b.note })),
    skipDuplicates: true,
  });
  const brands = await prisma.brand.findMany({
    where: { tenantId: tenant.id, deletedAt: null },
    select: { id: true, name: true },
  });
  const brandMap = new Map(brands.map((b) => [b.name, b.id]));
  console.log(`  ✔  Brands ready (${brandMap.size})`);

  // ── Products + Batches ─────────────────────────────────────────────────────
  console.log('\n  Seeding products…');
  const now = new Date();
  let productCount = 0;
  let batchCreated = 0;
  let batchSkipped = 0;

  for (const p of PRODUCTS) {
    const unitId     = unitMap.get(p.unitCode) ?? null;
    const categoryId = categoryMap.get(p.categoryName) ?? null;
    const brandId    = p.brandName ? (brandMap.get(p.brandName) ?? null) : null;

    const product = await prisma.product.upsert({
      where: { tenantId_sku: { tenantId: tenant.id, sku: p.sku } },
      update: {
        name: p.name,
        defaultPrice: p.defaultPrice,
        basePrice: p.defaultPrice,
        barcode: p.barcode ?? undefined,
        baseBarcode: p.barcode ?? null,
        unitId,
        baseUnitId: unitId,
        itemType: 'INV',
        reorderPoint: p.reorderPoint,
        categoryId,
        brandId,
      },
      create: {
        tenantId: tenant.id,
        sku: p.sku,
        name: p.name,
        barcode: p.barcode ?? undefined,
        defaultPrice: p.defaultPrice,
        reorderPoint: p.reorderPoint,
        unitId,
        categoryId,
        brandId,
        itemType: 'INV',
        baseBarcode: p.barcode ?? null,
        baseUnitId: unitId,
        basePrice: p.defaultPrice,
      },
    });

    productCount++;

    const batchQty = p.batches.reduce((sum, b) => sum + b.qty, 0);
    const weightedCost = batchQty > 0
      ? Math.round(
          (p.batches.reduce((sum, b) => sum + b.unitCost * b.qty, 0) / batchQty) * 100,
        ) / 100
      : 0;
    const quickOrder = ({ 'SKU-001': 1, 'SKU-002': 2, 'SKU-003': 3 } as Record<string, number>)[p.sku] ?? null;
    await prisma.productBranch.upsert({
      where: {
        tenantId_branchId_productId: {
          tenantId: tenant.id,
          branchId: branch.id,
          productId: product.id,
        },
      },
      update: {
        baseCost: weightedCost,
        basePrice: p.defaultPrice,
        ...(quickOrder !== null ? { quickOrder } : {}),
      },
      create: {
        tenantId: tenant.id,
        branchId: branch.id,
        productId: product.id,
        baseCost: weightedCost,
        basePrice: p.defaultPrice,
        quickOrder,
      },
    });

    for (const b of p.batches) {
      const existing = await prisma.inventoryBatch.findFirst({
        where: { productId: product.id, branchId: branch.id, batchNumber: b.batchNumber },
        select: { id: true },
      });

      if (existing) { batchSkipped++; continue; }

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

    const catLabel   = p.categoryName;
    const brandLabel = p.brandName ?? '—';
    console.log(`  ✔  ${p.sku}  ${p.name.padEnd(35)} jenis: ${catLabel.padEnd(20)} merek: ${brandLabel}`);
  }

  // ── Summary ────────────────────────────────────────────────────────────────
  console.log('\n─────────────────────────────────────────────────────────');
  console.log('✅  Seed complete!');
  console.log(`    Products upserted  : ${productCount}`);
  console.log(`    Batches created    : ${batchCreated}`);
  console.log(`    Batches skipped    : ${batchSkipped} (already exist)`);
  console.log('─────────────────────────────────────────────────────────\n');
  console.log('Device Registration (POST /api/auth/register):');
  console.log('   tenantCode:    RBBL');
  console.log('   branchCode:    BGBGN');
  console.log('   adminPassword: admin123\n');
  console.log('Admin login (POST /api/auth/login):');
  console.log('   email:    siti@rbbl.id');
  console.log('   password: admin123\n');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
