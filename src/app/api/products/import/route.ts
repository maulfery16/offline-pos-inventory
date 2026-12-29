export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { readSheet } from 'read-excel-file/node';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';
import { xlsxUncompressedSize } from '@/features/products/xlsxSize';
import { parseImportPrice } from '@/features/products/importPrice';

const MAX_PRODUCTS = 1000;
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 5000;
const MAX_UNCOMPRESSED_BYTES = 10 * 1024 * 1024;

interface ImportError {
  row: number;
  itemCode: string;
  reason: string;
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    if (!branchId) {
      return NextResponse.json({ error: 'Missing branch context' }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get('file');
    if (!file || typeof file === 'string') {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    }

    const fileName = (file as File).name ?? '';
    if (!fileName.toLowerCase().endsWith('.xlsx')) {
      return NextResponse.json(
        { error: 'Format file tidak valid. Gunakan file .xlsx' },
        { status: 400 },
      );
    }

    const size = typeof (file as File).size === 'number' ? (file as File).size : 0;
    if (size > MAX_IMPORT_BYTES) {
      return NextResponse.json(
        { error: 'Ukuran file maksimal 5 MB' },
        { status: 413 },
      );
    }

    const buffer = Buffer.from(await (file as Blob).arrayBuffer());
    const uncompressed = xlsxUncompressedSize(buffer);
    if (uncompressed > MAX_UNCOMPRESSED_BYTES) {
      return NextResponse.json(
        { error: 'Ukuran file setelah diekstrak terlalu besar' },
        { status: 413 },
      );
    }
    let matrix: unknown[][];
    try {
      matrix = (await readSheet(buffer)) as unknown as unknown[][];
    } catch {
      return NextResponse.json({ error: 'File Excel tidak dapat dibaca' }, { status: 400 });
    }
    if (matrix.length > MAX_IMPORT_ROWS + 1) {
      return NextResponse.json(
        { error: `Maksimal ${MAX_IMPORT_ROWS} baris per import` },
        { status: 413 },
      );
    }
    const headers = (matrix[0] ?? []).map((h) => String(h ?? '').trim());
    const rows: Record<string, unknown>[] = matrix.slice(1).map((cells) => {
      const row: Record<string, unknown> = {};
      headers.forEach((header, index) => {
        if (header) row[header] = cells[index] ?? '';
      });
      return row;
    }).filter((row) => Object.values(row).some((v) => String(v ?? '').trim() !== ''));

    if (rows.length === 0) {
      return NextResponse.json({ error: 'File tidak memiliki data' }, { status: 400 });
    }

    // Helper to get cell value case-insensitively
    const getCol = (row: Record<string, unknown>, ...keys: string[]): string => {
      for (const key of keys) {
        // Try exact match first
        if (key in row) return String(row[key] ?? '').trim();
        // Try case-insensitive
        const found = Object.keys(row).find(k => k.toLowerCase() === key.toLowerCase());
        if (found) return String(row[found] ?? '').trim();
      }
      return '';
    };

    // Group rows by item code
    const groups = new Map<string, { row: Record<string, unknown>; rowNum: number }[]>();
    rows.forEach((row, idx) => {
      const itemCode = getCol(row, 'Kode Item', 'kode item', 'kodeitem');
      if (!itemCode) return;
      if (!groups.has(itemCode)) groups.set(itemCode, []);
      groups.get(itemCode)!.push({ row, rowNum: idx + 2 }); // +2: 1-based, header is row 1
    });

    // Check product limit
    if (groups.size > MAX_PRODUCTS) {
      return NextResponse.json(
        { error: `Maksimal ${MAX_PRODUCTS} produk per import. File memiliki ${groups.size} produk.` },
        { status: 400 },
      );
    }

    // Valid item types
    const validItemTypes = ['INV', 'ASM', 'NON-INV', 'SRV'];

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: ImportError[] = [];

    // Collect all barcodes in import to check for intra-import duplicates
    const importBarcodes = new Set<string>();

    await prisma.$transaction(async (tx) => {
      const categoryCache = new Map<string, string>();
      const brandCache = new Map<string, string>();
      const unitCache = new Map<string, string>();
      const ensureUnit = async (codeRaw: string, nameRaw: string) => {
        const code = codeRaw.toUpperCase();
        const cached = unitCache.get(code);
        if (cached) return cached;
        const unit = await tx.unit.upsert({
          where: { tenantId_code: { tenantId, code } },
          update: {},
          create: { tenantId, code, name: nameRaw || code },
        });
        unitCache.set(code, unit.id);
        return unit.id;
      };
      for (const [itemCode, groupRows] of Array.from(groups.entries())) {
        // Find the base row (conversion = 1)
        const baseRows = groupRows.filter((r: { row: Record<string, unknown>; rowNum: number }) => {
          const conversion = parseFloat(getCol(r.row, 'Konversi'));
          return conversion === 1;
        });

        if (baseRows.length !== 1) {
          baseRows.length === 0
            ? errors.push({ row: groupRows[0].rowNum, itemCode, reason: 'MISSING_BASE_ROW' })
            : errors.push({ row: groupRows[0].rowNum, itemCode, reason: 'INVALID_BASE_ROW' });
          skipped++;
          continue;
        }

        const baseRowData = baseRows[0].row;
        const conversionRows = groupRows.filter((r: { row: Record<string, unknown>; rowNum: number }) => {
          const conversion = parseFloat(getCol(r.row, 'Konversi'));
          return conversion >= 2;
        });

        // Parse base row fields
        const itemName = getCol(baseRowData, 'Nama Item', 'nama item');
        const categoryName = getCol(baseRowData, 'Jenis');
        const brandName = getCol(baseRowData, 'Merek');
        const rack = getCol(baseRowData, 'Rak');
        const rawItemType = getCol(baseRowData, 'Tipe Item', 'tipe item');
        const itemType = validItemTypes.includes(rawItemType.toUpperCase()) ? rawItemType.toUpperCase() : 'INV';
        const baseUnit = getCol(baseRowData, 'Satuan');
        const baseCostParsed = parseImportPrice(getCol(baseRowData, 'Harga Pokok', 'harga pokok'));
        const basePriceParsed = parseImportPrice(getCol(baseRowData, 'Harga Jual', 'harga jual'));
        const note = getCol(baseRowData, 'Keterangan');
        const baseBarcode = getCol(baseRowData, 'Barcode') || null;
        const rawTrackExpiry = getCol(
          baseRowData,
          'Lacak Kedaluwarsa',
          'Track Expiry',
          'track_expiry',
          'Perishable',
        );
        const trackExpiry = rawTrackExpiry
          ? ['true', '1', 'ya', 'yes', 'y'].includes(rawTrackExpiry.toLowerCase())
          : undefined;

        if (!itemName) {
          errors.push({ row: baseRows[0].rowNum, itemCode, reason: 'MISSING_ITEM_NAME' });
          skipped++;
          continue;
        }
        if (!baseCostParsed.ok || !basePriceParsed.ok) {
          errors.push({ row: baseRows[0].rowNum, itemCode, reason: 'INVALID_PRICE' });
          skipped++;
          continue;
        }
        const baseCost = baseCostParsed.value;
        const basePrice = basePriceParsed.value;

        // Look this up before the barcode checks: a re-import must ignore the
        // product's own existing conversions, otherwise it deletes them and
        // then skips recreating them.
        const existingBySku = await tx.product.findFirst({
          where: { tenantId, sku: itemCode },
          select: { id: true, deletedAt: true, autoUpdatePrice: true, margin: true },
        });
        if (existingBySku?.deletedAt) {
          errors.push({ row: baseRows[0].rowNum, itemCode, reason: 'SKU_INACTIVE' });
          skipped++;
          continue;
        }
        const existing = existingBySku
          ? { id: existingBySku.id, deletedAt: null }
          : null;

        // Barcode uniqueness check for base barcode
        const productBarcodes = new Set<string>();
        if (baseBarcode) {
          if (importBarcodes.has(baseBarcode)) {
            errors.push({ row: baseRows[0].rowNum, itemCode, reason: 'DUPLICATE_BARCODE' });
            skipped++;
            continue;
          }
          const existingBarcode = await tx.product.findFirst({
            where: { tenantId, baseBarcode: baseBarcode, deletedAt: null, NOT: { sku: itemCode } },
          });
          const existingConvBarcode = await tx.unitConversion.findFirst({
            where: {
              tenantId,
              barcode: baseBarcode,
              deletedAt: null,
              ...(existing ? { NOT: { productId: existing.id } } : {}),
            },
          });
          if (existingBarcode || existingConvBarcode) {
            errors.push({ row: baseRows[0].rowNum, itemCode, reason: 'DUPLICATE_BARCODE' });
            skipped++;
            continue;
          }
          productBarcodes.add(baseBarcode);
        }

        // Validate every conversion row before changing the product or its old rows.
        const parsedConversions: Array<{
          unit: string;
          factor: number;
          barcode: string | null;
          unitCost: number;
          price: number;
        }> = [];
        let hasConversionError = false;
        for (const convRow of conversionRows) {
          const conversionUnit = getCol(convRow.row, 'Satuan');
          const conversion = parseInt(getCol(convRow.row, 'Konversi')) || 2;
          const conversionBarcode = getCol(convRow.row, 'Barcode') || null;
          const conversionCostParsed = parseImportPrice(getCol(convRow.row, 'Harga Pokok', 'harga pokok'));
          const conversionPriceParsed = parseImportPrice(getCol(convRow.row, 'Harga Jual', 'harga jual'));
          if (!conversionCostParsed.ok || !conversionPriceParsed.ok) {
            errors.push({ row: convRow.rowNum, itemCode, reason: 'INVALID_PRICE' });
            hasConversionError = true;
            continue;
          }

          if (!conversionUnit) {
            errors.push({ row: convRow.rowNum, itemCode, reason: 'MISSING_UNIT' });
            hasConversionError = true;
            continue;
          }
          if (conversionBarcode) {
            if (productBarcodes.has(conversionBarcode) || importBarcodes.has(conversionBarcode)) {
              errors.push({ row: convRow.rowNum, itemCode, reason: 'DUPLICATE_BARCODE' });
              hasConversionError = true;
              continue;
            }
            const existingConvBarcode = await tx.unitConversion.findFirst({
              where: {
                tenantId,
                barcode: conversionBarcode,
                deletedAt: null,
                ...(existing ? { NOT: { productId: existing.id } } : {}),
              },
            });
            const existingProductBarcode = await tx.product.findFirst({
              where: {
                tenantId,
                deletedAt: null,
                ...(existing ? { NOT: { id: existing.id } } : {}),
                OR: [{ baseBarcode: conversionBarcode }, { barcode: conversionBarcode }],
              },
            });
            if (existingConvBarcode || existingProductBarcode) {
              errors.push({ row: convRow.rowNum, itemCode, reason: 'DUPLICATE_BARCODE' });
              hasConversionError = true;
              continue;
            }
            productBarcodes.add(conversionBarcode);
          }
          parsedConversions.push({
            unit: conversionUnit,
            factor: conversion,
            barcode: conversionBarcode,
            unitCost: conversionCostParsed.value,
            price: conversionPriceParsed.value,
          });
        }
        if (hasConversionError) {
          skipped++;
          continue;
        }

        // Auto-create Category
        let categoryId: string | null = null;
        if (categoryName) {
          let id = categoryCache.get(categoryName);
          if (!id) {
            const categoryRecord = await tx.category.upsert({
              where: { tenantId_name: { tenantId, name: categoryName } },
              update: {},
              create: { tenantId, name: categoryName },
            });
            id = categoryRecord.id;
            categoryCache.set(categoryName, id);
          }
          categoryId = id;
        }

        // Auto-create Brand
        let brandId: string | null = null;
        if (brandName) {
          let id = brandCache.get(brandName);
          if (!id) {
            const brandRecord = await tx.brand.upsert({
              where: { tenantId_name: { tenantId, name: brandName } },
              update: {},
              create: { tenantId, name: brandName },
            });
            id = brandRecord.id;
            brandCache.set(brandName, id);
          }
          brandId = id;
        }

        // Auto-create the base unit
        let baseUnitId: string | null = null;
        if (baseUnit) {
          baseUnitId = await ensureUnit(baseUnit, baseUnit);
        }

        // If any conversion unit has a price, use BY_UNIT so that price applies at POS
        const hasConversionPrice = parsedConversions.some((conv) => conv.price > 0);
        const importedPriceScheme = hasConversionPrice ? 'BY_UNIT' : 'SINGLE';

        let productId: string;
        if (existing) {
          await tx.product.update({
            where: { id: existing.id },
            data: {
              name: itemName,
              itemType: itemType,
              note: note || null,
              baseBarcode: baseBarcode,
              rack: rack || null,
              baseUnitId,
              categoryId,
              brandId,
              unitId: baseUnitId,
              ...(trackExpiry !== undefined ? { trackExpiry } : {}),
            },
          });
          productId = existing.id;
          // Master conversions are tenant-wide; refresh them on re-import.
          await tx.unitConversion.updateMany({
            where: { productId, deletedAt: null },
            data: { deletedAt: new Date() },
          });
          // Soft-delete only this branch's price tiers
          await tx.priceTier.updateMany({
            where: { productId, branchId, deletedAt: null },
            data: { deletedAt: new Date() },
          });
          updated++;
        } else {
          const product = await tx.product.create({
            data: {
              tenantId,
              sku: itemCode,
              name: itemName,
              itemType: itemType,
              note: note || null,
              baseCost: baseCost,
              baseBarcode: baseBarcode,
              rack: rack || null,
              priceScheme: importedPriceScheme,
              basePrice: basePrice,
              baseUnitId,
              categoryId,
              brandId,
              defaultPrice: basePrice,
              unitId: baseUnitId,
              reorderPoint: 0,
              trackExpiry: trackExpiry ?? false,
            },
          });
          productId = product.id;
          created++;
        }

        await tx.productBranch.upsert({
          where: { tenantId_branchId_productId: { tenantId, branchId, productId } },
          update: {
            baseCost: baseCost,
            basePrice: basePrice,
            priceScheme: importedPriceScheme,
          },
          create: {
            tenantId,
            branchId,
            productId,
            baseCost: baseCost,
            basePrice: basePrice,
            priceScheme: importedPriceScheme,
            margin: Number(existingBySku?.margin ?? 0),
            autoUpdatePrice: existingBySku?.autoUpdatePrice ?? false,
          },
        });

        // Add a base price tier if basePrice > 0 and baseUnitId exists
        if (basePrice > 0 && baseUnitId) {
          await tx.priceTier.create({
            data: {
              productId,
              branchId,
              unitId: baseUnitId,
              priceScheme: importedPriceScheme,
              price: basePrice,
            },
          });
        }

        // Process validated conversion rows
        for (const conv of parsedConversions) {
          // Auto-create conversion unit (cached across rows)
          const convUnitId = await ensureUnit(conv.unit, conv.unit);

          await tx.unitConversion.create({
            data: {
              tenantId,
              productId,
              unitId: convUnitId,
              conversionFactor: conv.factor,
              barcode: conv.barcode,
              unitCost: conv.unitCost,
            },
          });

          // Add a price tier for the conversion unit if conversionPrice > 0
          if (conv.price > 0) {
            await tx.priceTier.create({
              data: {
                productId,
                branchId,
                unitId: convUnitId,
                priceScheme: 'BY_UNIT',
                price: conv.price,
              },
            });
          }
        }
        for (const code of productBarcodes) importBarcodes.add(code);
      }
    }, { maxWait: 10_000, timeout: 120_000 });

    await writeAudit({
      tenantId,
      userId: auth.payload?.userId,
      userName: auth.payload?.userName,
      role: auth.payload?.role,
      action: 'product.import',
      entityType: 'product',
      metadata: { created, updated, skipped, errorCount: errors.length },
      request,
    });

    return NextResponse.json({ created, updated, skipped, errors });
  } catch (error) {
    logError('[POST /api/products/import]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
