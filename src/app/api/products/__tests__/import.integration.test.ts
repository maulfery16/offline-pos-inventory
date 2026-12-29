/**
 * DB-backed tests for the product Excel import endpoint.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import * as XLSX from 'xlsx';
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '@/core/db/prisma';
import { POST as importProducts } from '../import/route';

const run = process.env.RUN_DB_TESTS === '1';
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? '');
const suffix = Date.now().toString(36).toUpperCase();

const HEADERS = [
  'Kode Item',
  'Barcode',
  'Nama Item',
  'Jenis',
  'Merek',
  'Rak',
  'Tipe Item',
  'Konversi',
  'Satuan',
  'Harga Pokok',
  'Harga Jual',
  'Lacak Kedaluwarsa',
  'Keterangan',
];

function workbook(rows: unknown[][]): Buffer {
  const ws = XLSX.utils.aoa_to_sheet([HEADERS, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Produk');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe.skipIf(!run)('POST /api/products/import integration', () => {
  let tenantId = '';
  let branchId = '';
  let deviceId = '';
  let token = '';

  const uploadBuffer = async (buffer: Buffer) => {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(buffer)], 'produk.xlsx'));
    return importProducts(
      new NextRequest('http://localhost/api/products/import', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-tenant-id': tenantId,
          'x-branch-id': branchId,
          'x-device-id': deviceId,
        },
        body: form,
      }),
    );
  };

  const upload = async (rows: unknown[][]) => uploadBuffer(workbook(rows));

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `Import Test ${suffix}`, code: `IT${suffix.slice(-10)}` },
    });
    tenantId = tenant.id;
    const branch = await prisma.branch.create({
      data: { tenantId, code: `IB${suffix.slice(-8)}`, name: 'Import Branch' },
    });
    branchId = branch.id;
    const device = await prisma.device.create({
      data: { tenantId, branchId, name: 'Import Device' },
    });
    deviceId = device.id;
    token = await new SignJWT({
      tenantId,
      branchId,
      deviceId,
      role: 'admin',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(secret);
  });

  afterAll(async () => {
    if (!tenantId) return;
    await prisma.priceTier.deleteMany({ where: { product: { tenantId } } });
    await prisma.unitConversion.deleteMany({ where: { tenantId } });
    await prisma.productBranch.deleteMany({ where: { tenantId } });
    await prisma.product.deleteMany({ where: { tenantId } });
    await prisma.category.deleteMany({ where: { tenantId } });
    await prisma.brand.deleteMany({ where: { tenantId } });
    await prisma.unit.deleteMany({ where: { tenantId } });
    await prisma.device.deleteMany({ where: { tenantId } });
    await prisma.branch.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } }).catch(() => {});
  });

  it('creates a product with base unit, conversion, auto references, and upserts on re-import', async () => {
    const sku = `IMP-${suffix}`;
    const res = await upload([
      [sku, `899${suffix}`, 'Produk Import', `Kategori ${suffix}`, `Merek ${suffix}`, 'Z9', 'INV', 1, 'PCS', 1000, 1500, 'ya', 'dasar'],
      [sku, '', 'Produk Import', '', '', '', '', 12, 'BOX', 12000, 18000, '', 'konversi'],
    ]);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ created: 1, updated: 0, skipped: 0, errors: [] });

    const product = await prisma.product.findFirst({
      where: { tenantId, sku },
      include: {
        categoryRef: true,
        brandRef: true,
        baseUnit: true,
        unitConversions: { where: { deletedAt: null }, include: { unit: true } },
        priceTiers: { where: { deletedAt: null, branchId } },
      },
    });
    expect(product).not.toBeNull();
    expect(product?.name).toBe('Produk Import');
    expect(product?.trackExpiry).toBe(true);
    expect(product?.categoryRef?.name).toBe(`Kategori ${suffix}`);
    expect(product?.brandRef?.name).toBe(`Merek ${suffix}`);
    expect(product?.baseUnit?.code).toBe('PCS');
    expect(product?.unitConversions).toHaveLength(1);
    expect(product?.unitConversions[0]).toMatchObject({
      conversionFactor: 12,
      unit: { code: 'BOX' },
    });
    expect(product?.priceTiers).toHaveLength(2);

    const reimport = await upload([
      [sku, `899${suffix}`, 'Produk Import Baru', `Kategori ${suffix}`, `Merek ${suffix}`, 'Z10', 'INV', 1, 'PCS', 1100, 1600, 'tidak', 'update'],
    ]);
    expect(reimport.status).toBe(200);
    expect(await reimport.json()).toMatchObject({ created: 0, updated: 1, skipped: 0 });
    const updated = await prisma.product.findFirst({
      where: { tenantId, sku },
      include: {
        unitConversions: { where: { deletedAt: null } },
        priceTiers: { where: { deletedAt: null, branchId } },
      },
    });
    expect(updated?.name).toBe('Produk Import Baru');
    expect(updated?.trackExpiry).toBe(false);
    expect(updated?.unitConversions).toHaveLength(0);
    expect(updated?.priceTiers).toHaveLength(1);
  });

  it('rejects the unfilled template without importing sample rows', async () => {
    const template = fs.readFileSync(
      path.join(process.cwd(), 'public', 'templates', 'template-import-produk.xlsx'),
    );
    const res = await uploadBuffer(template);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'File tidak memiliki data' });
    expect(
      await prisma.product.findFirst({ where: { tenantId, sku: 'CONTOH-001' } }),
    ).toBeNull();
  });

  it('accepts Rupiah-formatted prices and rejects invalid prices with INVALID_PRICE', async () => {
    const sku = `PRICE-${suffix}`;
    const badSku = `BADPRICE-${suffix}`;
    const res = await upload([
      [sku, '', 'Produk Harga Format', '', '', '', 'INV', 1, 'PCS', 'Rp 2.500', '3.500,50', '', ''],
      [sku, '', '', '', '', '', '', 12, 'DUS', 'Rp 30.000', '36.000', '', ''],
      [badSku, '', 'Produk Harga Salah', '', '', '', 'INV', 1, 'PCS', '1000', 'abc', '', ''],
    ]);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ created: 1, updated: 0, skipped: 1 });
    expect(json.errors).toEqual([{ row: 4, itemCode: badSku, reason: 'INVALID_PRICE' }]);

    const product = await prisma.product.findFirst({
      where: { tenantId, sku },
      include: {
        unitConversions: { where: { deletedAt: null } },
        priceTiers: { where: { deletedAt: null, branchId } },
      },
    });
    expect(Number(product?.baseCost)).toBe(2500);
    expect(Number(product?.basePrice)).toBe(3500.5);
    expect(Number(product?.unitConversions[0]?.unitCost)).toBe(30000);
    expect(
      product?.priceTiers.some((tier) => Number(tier.price) === 36000),
    ).toBe(true);
    expect(
      await prisma.product.findFirst({ where: { tenantId, sku: badSku } }),
    ).toBeNull();
  });

  it('rejects files over the import limits and corrupt workbooks', async () => {
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1);
    const tooBig = await uploadBuffer(oversized);
    expect(tooBig.status).toBe(413);
    expect(await tooBig.json()).toMatchObject({ error: 'Ukuran file maksimal 5 MB' });

    const corrupt = await uploadBuffer(Buffer.from('not an xlsx file'));
    expect(corrupt.status).toBe(400);
    expect(await corrupt.json()).toMatchObject({ error: 'File Excel tidak dapat dibaca' });

    const tooManyRows = Array.from({ length: 5001 }, (_, i) => [
      `ROW-${suffix}-${i}`, '', 'Produk', '', '', '', 'INV', 1, 'PCS', 1000, 1500, '', '',
    ]);
    const rowRes = await upload(tooManyRows);
    expect(rowRes.status).toBe(413);
    expect(await rowRes.json()).toMatchObject({
      error: 'Maksimal 5000 baris per import',
    });

    const tooManyProducts = Array.from({ length: 1001 }, (_, i) => [
      `PROD-${suffix}-${i}`, '', 'Produk', '', '', '', 'INV', 1, 'PCS', 1000, 1500, '', '',
    ]);
    const productRes = await upload(tooManyProducts);
    expect(productRes.status).toBe(400);
    expect(await productRes.json()).toMatchObject({
      error: expect.stringContaining('Maksimal 1000 produk per import'),
    });

    const zipBomb = Buffer.alloc(100);
    // Minimal EOCD + one central-directory entry claiming >10 MB uncompressed.
    zipBomb.writeUInt32LE(0x04034b50, 0);
    const cdOffset = 0;
    zipBomb.writeUInt32LE(0x02014b50, cdOffset);
    zipBomb.writeUInt32LE(11 * 1024 * 1024, cdOffset + 24);
    const eocdOffset = 54;
    zipBomb.writeUInt32LE(0x06054b50, eocdOffset);
    zipBomb.writeUInt16LE(1, eocdOffset + 10);
    zipBomb.writeUInt32LE(cdOffset, eocdOffset + 16);
    const bombRes = await uploadBuffer(zipBomb);
    expect(bombRes.status).toBe(413);
    expect(await bombRes.json()).toMatchObject({
      error: 'Ukuran file setelah diekstrak terlalu besar',
    });
  });

  it('skips groups without a base row and reports the row number', async () => {
    const sku = `BAD-${suffix}`;
    const res = await upload([
      [sku, '', 'Produk Tanpa Dasar', '', '', '', 'INV', 12, 'BOX', 1000, 1500, '', ''],
    ]);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.created).toBe(0);
    expect(json.skipped).toBe(1);
    expect(json.errors[0]).toMatchObject({
      itemCode: sku,
      reason: 'MISSING_BASE_ROW',
    });
  });
});
