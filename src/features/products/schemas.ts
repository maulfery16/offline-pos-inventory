import { z } from 'zod';

// Tab 1 — General
export const productGeneralSchema = z.object({
  itemType: z.enum(['INV', 'ASM', 'NON-INV', 'SRV'], { error: 'Tipe item tidak valid' }),
  trackExpiry: z.boolean().default(false),
  sku: z.string().min(1, 'Kode item wajib diisi').max(50, 'Kode item maksimal 50 karakter'),
  name: z.string().min(1, 'Nama item wajib diisi').max(200, 'Nama item maksimal 200 karakter'),
  categoryId: z.string().uuid().optional().nullable(),
  brandId: z.string().uuid().optional().nullable(),
  rack: z.string().max(100, 'Nomor rak maksimal 100 karakter').optional().nullable(),
  reorderPoint: z.coerce.number().int('Stok minimum harus bilangan bulat').min(0, 'Stok minimum tidak boleh negatif').max(1_000_000).default(0),
  note: z.string().max(1000, 'Keterangan maksimal 1000 karakter').optional().nullable(),
});

// Tab 2 — Units: conversion row
export const unitConversionRowSchema = z.object({
  id: z.string().uuid().optional(), // existing record id for edit
  unitId: z.string().uuid({ message: 'Satuan wajib dipilih' }),
  conversionFactor: z.coerce
    .number()
    .int('Konversi harus bilangan bulat')
    .min(2, 'Konversi minimal 2')
    .max(10000, 'Konversi maksimal 10.000'),
  barcode: z.string().max(64, 'Barcode maksimal 64 karakter').optional().nullable(),
  unitCost: z.coerce
    .number()
    .min(0, 'Harga pokok tidak boleh negatif')
    .max(999_999_999.99, 'Harga pokok terlalu besar'),
});

export type UnitConversionRow = z.infer<typeof unitConversionRowSchema>;

// Tab 2 — Units
export const productUnitsSchema = z.object({
  baseUnitId: z.string().uuid({ message: 'Satuan dasar wajib dipilih' }),
  baseCost: z.coerce
    .number()
    .min(0, 'Harga pokok tidak boleh negatif')
    .max(999_999_999.99, 'Harga pokok terlalu besar'),
  baseBarcode: z.string().max(64, 'Barcode maksimal 64 karakter').optional().nullable(),
  conversions: z.array(unitConversionRowSchema).max(20, 'Maksimal 20 satuan konversi'),
});

// Tab 3 — Selling Price: price tier row
export const priceTierRowSchema = z.object({
  id: z.string().uuid().optional(), // existing record id for edit
  unitId: z.string().uuid({ message: 'Satuan wajib dipilih' }),
  qtyFrom: z.coerce.number().int().min(1).optional().nullable(),
  qtyTo: z.coerce.number().int().min(1).optional().nullable(),
  customerGroupId: z.string().uuid().optional().nullable(),
  price: z.coerce
    .number()
    .min(0.01, 'Harga jual minimal Rp 1')
    .max(999_999_999.99, 'Harga jual terlalu besar'),
});

export type PriceTierRow = z.infer<typeof priceTierRowSchema>;

// Tab 3 — Selling Price
export const quickOrderSchema = z
  .union([
    z.coerce
      .number()
      .int('Urutan produk cepat harus bilangan bulat')
      .min(1, 'Urutan produk cepat minimal 1')
      .max(9999, 'Urutan produk cepat maksimal 9999'),
    z.null(),
  ])
  .optional();

export const productPricingSchema = z.object({
  priceScheme: z.enum(['SINGLE', 'BY_QTY', 'BY_LEVEL', 'BY_UNIT'], { error: 'Skema harga wajib dipilih' }),
  basePrice: z.coerce
    .number()
    .min(0.01, 'Harga jual minimal Rp 1')
    .max(999_999_999.99, 'Harga jual terlalu besar'),
  margin: z.coerce
    .number()
    .min(0, 'Margin tidak boleh negatif')
    .max(999.99, 'Margin maksimal 999,99%')
    .default(0),
  autoUpdatePrice: z.boolean().default(false),
  quickOrder: quickOrderSchema,
  priceTiers: z.array(priceTierRowSchema),
});

// Merged form schema (all three tabs)
export const productFormSchema = productGeneralSchema
  .merge(productUnitsSchema)
  .merge(productPricingSchema)
  .superRefine((data, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });

    // A conversion unit cannot equal the base unit — block submit
    const seenBarcodes = new Set<string>();
    const baseBarcode = data.baseBarcode?.trim();
    data.conversions.forEach((c, i) => {
      if (c.unitId === data.baseUnitId) {
        issue(['conversions', i, 'unitId'], 'Satuan tidak boleh sama dengan satuan dasar');
      }
      const barcode = c.barcode?.trim();
      if (!barcode) return;
      if (seenBarcodes.has(barcode)) {
        issue(['conversions', i, 'barcode'], 'Barcode tidak boleh sama dengan barcode lain pada produk ini');
      }
      if (baseBarcode && barcode === baseBarcode) {
        issue(['conversions', i, 'barcode'], 'Barcode tidak boleh sama dengan barcode satuan dasar');
      }
      seenBarcodes.add(barcode);
    });

    // Prices only apply to units this product can actually sell
    const productUnitIds = new Set([data.baseUnitId, ...data.conversions.map((c) => c.unitId)]);
    data.priceTiers.forEach((tier, i) => {
      if (!productUnitIds.has(tier.unitId)) {
        issue(['priceTiers', i, 'unitId'], 'Satuan harus satuan dasar atau satuan konversi produk');
      }
    });

    if (data.priceScheme === 'BY_QTY') {
      data.priceTiers.forEach((tier, i) => {
        if (tier.qtyFrom == null) {
          issue(['priceTiers', i, 'qtyFrom'], 'Jumlah dari wajib diisi');
        } else if (tier.qtyTo != null && tier.qtyTo <= tier.qtyFrom) {
          issue(['priceTiers', i, 'qtyTo'], 'Jumlah sampai harus lebih besar dari jumlah dari');
        }
      });

      // Ranges per unit cannot overlap
      const rangesByUnit = new Map<string, { index: number; from: number; to: number }[]>();
      data.priceTiers.forEach((tier, index) => {
        if (tier.qtyFrom == null) return;
        const list = rangesByUnit.get(tier.unitId) ?? [];
        list.push({ index, from: tier.qtyFrom, to: tier.qtyTo ?? Number.POSITIVE_INFINITY });
        rangesByUnit.set(tier.unitId, list);
      });
      rangesByUnit.forEach((list) => {
        const sorted = [...list].sort((a, b) => a.from - b.from);
        for (let i = 1; i < sorted.length; i++) {
          if (sorted[i].from <= sorted[i - 1].to) {
            issue(
              ['priceTiers', sorted[i].index, 'qtyFrom'],
              'Rentang jumlah tumpang tindih dengan baris lain',
            );
          }
        }
      });
    }

    if (data.priceScheme === 'BY_LEVEL') {
      const seen = new Set<string>();
      data.priceTiers.forEach((tier, i) => {
        if (!tier.customerGroupId) {
          issue(['priceTiers', i, 'customerGroupId'], 'Level harga wajib dipilih');
          return;
        }
        const key = `${tier.unitId}|${tier.customerGroupId}`;
        if (seen.has(key)) {
          issue(
            ['priceTiers', i, 'customerGroupId'],
            'Level ini sudah dipakai untuk satuan yang sama',
          );
        }
        seen.add(key);
      });
    }

    if (data.priceScheme === 'BY_UNIT') {
      const seen = new Set<string>();
      data.priceTiers.forEach((tier, i) => {
        if (seen.has(tier.unitId)) {
          issue(['priceTiers', i, 'unitId'], 'Satuan ini sudah punya harga');
        }
        seen.add(tier.unitId);
      });
    }
  });

export type ProductFormValues = z.infer<typeof productFormSchema>;

// API request payload type (identical shape, exported for API routes)
export type ProductUpsertPayload = ProductFormValues;
