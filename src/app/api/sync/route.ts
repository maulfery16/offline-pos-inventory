export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import type { Prisma } from '@prisma/client';
import { applyFefoDeduction } from '@/features/inventory/fefoDeduction';
import { recordMovement } from '@/features/inventory/movements';
import { ITEM_TYPE } from '@/shared/constants/itemType';
import { countUnitReferences } from '@/features/units/lib/unitReferences';

// A pull and a concurrent write can cross: the row's timestamp is taken before
// the read but it commits after it. Re-read a short window so the write is
// visible on the next pull. Prisma interactive transactions time out at 5s.
const SYNC_OVERLAP_MS = 60_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import { requireActiveDevice } from '@/core/auth/requireRole';
// ---------------------------------------------------------------------------
// GET /api/sync?lastPulledAt={timestamp}
// WatermelonDB sync pull — returns created/updated/deleted records
// ---------------------------------------------------------------------------
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    const { searchParams } = request.nextUrl;
    const lastPulledAtParam = searchParams.get('lastPulledAt');
    const lastPulledAt = lastPulledAtParam
      ? new Date(Number(lastPulledAtParam))
      : new Date(0);
    // Migration sync: tabel baru perlu isi penuh sebagai created; tabel lama cukup di-refill
    const newTables = new Set(
      (searchParams.get('newTables') ?? '').split(',').filter(Boolean),
    );
    const refillTables = new Set(
      (searchParams.get('refillTables') ?? '').split(',').filter(Boolean),
    );
    const pullSince = new Date(lastPulledAt.getTime() - SYNC_OVERLAP_MS);
    const conversionsSince = newTables.has('unit_conversions') ? new Date(0) : pullSince;
    const conversionsWatermark = newTables.has('unit_conversions') ? new Date(0) : lastPulledAt;
    const priceTiersSince = newTables.has('price_tiers') ? new Date(0) : pullSince;
    const priceTiersWatermark = newTables.has('price_tiers') ? new Date(0) : lastPulledAt;
    // Pull products for this tenant. A refill (new local columns) must send
    // every product, not only rows touched since the last pull.
    const products = await prisma.product.findMany({
      where: {
        tenantId,
        ...(refillTables.has('products')
          ? {}
          : {
              OR: [
                { createdAt: { gt: pullSince } },
                { updatedAt: { gt: pullSince } },
              ],
            }),
      },
    });
    const createdProducts = products.filter(
      (p) => !p.deletedAt && p.createdAt > lastPulledAt
    );
    // Refill setelah migrasi kolom: kirim semua produk aktif sebagai updated
    // (yang baru dibuat tetap created agar tidak dianggap update record tak dikenal)
    const createdProductIds = new Set(createdProducts.map((p) => p.id));
    const updatedProducts = products.filter(
      (p) =>
        !p.deletedAt &&
        !createdProductIds.has(p.id) &&
        (refillTables.has('products') || p.updatedAt > pullSince),
    );
    const deletedProductIds = products
      .filter((p) => p.deletedAt !== null)
      .map((p) => p.id);
    // Pull inventory batches for this tenant+branch
    const batches = await prisma.inventoryBatch.findMany({
      where: {
        tenantId,
        branchId,
        OR: [
          { createdAt: { gt: pullSince } },
          { updatedAt: { gt: pullSince } },
        ],
      },
    });
    const createdBatches = batches.filter(
      (b) => !b.deletedAt && b.createdAt > lastPulledAt
    );
    const updatedBatches = batches.filter(
      (b) => !b.deletedAt && b.updatedAt > pullSince && b.createdAt <= lastPulledAt
    );
    const deletedBatchIds = batches
      .filter((b) => b.deletedAt !== null)
      .map((b) => b.id);
    // Pull units for this tenant (not branch-specific)
    const units = await prisma.unit.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: pullSince } },
          { updatedAt: { gt: pullSince } },
        ],
      },
    });
    const createdUnits = units.filter(
      (u) => !u.deletedAt && u.createdAt > lastPulledAt
    );
    const updatedUnits = units.filter(
      (u) => !u.deletedAt && u.updatedAt > pullSince && u.createdAt <= lastPulledAt
    );
    const deletedUnitIds = units
      .filter((u) => u.deletedAt !== null)
      .map((u) => u.id);

    // Pull categories for this tenant
    const categories = await prisma.category.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: pullSince } },
          { updatedAt: { gt: pullSince } },
        ],
      },
    });
    const createdCategories = categories.filter(
      (c) => !c.deletedAt && c.createdAt > lastPulledAt
    );
    const updatedCategories = categories.filter(
      (c) => !c.deletedAt && c.updatedAt > pullSince && c.createdAt <= lastPulledAt
    );
    const deletedCategoryIds = categories
      .filter((c) => c.deletedAt !== null)
      .map((c) => c.id);

    // Pull brands for this tenant
    const brands = await prisma.brand.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: pullSince } },
          { updatedAt: { gt: pullSince } },
        ],
      },
    });
    const createdBrands = brands.filter(
      (b) => !b.deletedAt && b.createdAt > lastPulledAt
    );
    const updatedBrands = brands.filter(
      (b) => !b.deletedAt && b.updatedAt > pullSince && b.createdAt <= lastPulledAt
    );
    const deletedBrandIds = brands
      .filter((b) => b.deletedAt !== null)
      .map((b) => b.id);

    // Pull customer groups for this tenant
    const customerGroups = await prisma.customerGroup.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: pullSince } },
          { updatedAt: { gt: pullSince } },
          { deletedAt: { gt: pullSince } },
        ],
      },
    });
    const createdCustomerGroups = customerGroups.filter(
      (g) => !g.deletedAt && g.createdAt > lastPulledAt
    );
    const updatedCustomerGroups = customerGroups.filter(
      (g) => !g.deletedAt && g.updatedAt > pullSince && g.createdAt <= lastPulledAt
    );
    const deletedCustomerGroupIds = customerGroups
      .filter((g) => g.deletedAt !== null && g.deletedAt > pullSince)
      .map((g) => g.id);

    // Pull unit conversions (soft delete → tombstone) untuk harga satuan di kasir
    const unitConversions = await prisma.unitConversion.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: conversionsSince } },
          { updatedAt: { gt: conversionsSince } },
          { deletedAt: { gt: conversionsSince } },
        ],
      },
    });
    const createdUnitConversions = unitConversions.filter(
      (c) => !c.deletedAt && c.createdAt > conversionsWatermark,
    );
    const updatedUnitConversions = unitConversions.filter(
      (c) =>
        !c.deletedAt &&
        c.updatedAt > conversionsSince &&
        c.createdAt <= conversionsWatermark,
    );
    const deletedUnitConversionIds = unitConversions
      .filter((c) => c.deletedAt !== null && c.deletedAt > conversionsSince)
      .map((c) => c.id);

    // Pull price tiers (soft delete → tombstone)
    const priceTiers = await prisma.priceTier.findMany({
      where: {
        product: { tenantId },
        OR: [
          { createdAt: { gt: priceTiersSince } },
          { updatedAt: { gt: priceTiersSince } },
          { deletedAt: { gt: priceTiersSince } },
        ],
      },
    });
    const createdPriceTiers = priceTiers.filter(
      (t) => !t.deletedAt && t.createdAt > priceTiersWatermark,
    );
    const updatedPriceTiers = priceTiers.filter(
      (t) =>
        !t.deletedAt &&
        t.updatedAt > priceTiersSince &&
        t.createdAt <= priceTiersWatermark,
    );
    const deletedPriceTierIds = priceTiers
      .filter((t) => t.deletedAt !== null && t.deletedAt > priceTiersSince)
      .map((t) => t.id);

    // WatermelonDB requires snake_case column names matching the local schema
    const mapProduct = (p: typeof products[number]) => ({
      id: p.id,
      tenant_id: p.tenantId,
      name: p.name,
      sku: p.sku,
      selling_price: Number(p.defaultPrice),
      reorder_point: p.reorderPoint,
      deleted_at: p.deletedAt ? p.deletedAt.getTime() : null,
      item_type: p.itemType ?? 'INV',
      note: p.note ?? null,
      price_scheme: p.priceScheme ?? 'SINGLE',
      base_price: Number(p.basePrice ?? 0),
      base_unit_id: p.baseUnitId ?? null,
      base_barcode: p.baseBarcode ?? null,
      category_id: p.categoryId ?? null,
      rack: p.rack ?? null,
      track_expiry: p.trackExpiry ?? false,
    });
    const mapUnit = (u: typeof units[number]) => ({
      id: u.id,
      tenant_id: u.tenantId,
      code: u.code,
      name: u.name ?? '',
      created_at: u.createdAt.getTime(),
      updated_at: u.updatedAt.getTime(),
      deleted_at: u.deletedAt ? u.deletedAt.getTime() : null,
    });
    const mapBatch = (b: typeof batches[number]) => ({
      id: b.id,
      product_id: b.productId,
      tenant_id: b.tenantId,
      branch_id: b.branchId,
      batch_number: b.batchNumber ?? '',
      expiry_date: b.expiryDate ? b.expiryDate.getTime() : null,
      received_date: b.receivedDate.getTime(),
      current_qty: b.currentQty,
      unit_cost: Number(b.unitCost),
      selling_price: 0, // set via inbound sellingPrice if stored; fallback 0
      is_blocked: b.isBlocked,
      has_anomaly_flag: b.hasAnomalyFlag,
    });
    const mapCategory = (c: typeof categories[number]) => ({
      id: c.id,
      tenant_id: c.tenantId,
      name: c.name,
      note: c.note ?? null,
      created_at: c.createdAt.getTime(),
      updated_at: c.updatedAt.getTime(),
      deleted_at: c.deletedAt ? c.deletedAt.getTime() : null,
    });
    const mapBrand = (b: typeof brands[number]) => ({
      id: b.id,
      tenant_id: b.tenantId,
      name: b.name,
      note: b.note ?? null,
      created_at: b.createdAt.getTime(),
      updated_at: b.updatedAt.getTime(),
      deleted_at: b.deletedAt ? b.deletedAt.getTime() : null,
    });
    const mapCustomerGroup = (g: typeof customerGroups[number]) => ({
      id: g.id,
      tenant_id: g.tenantId,
      code: g.code,
      name: g.name,
      discount: Number(g.discount),
      price_level: g.priceLevel,
      created_at: g.createdAt.getTime(),
      updated_at: g.updatedAt.getTime(),
      deleted_at: g.deletedAt ? g.deletedAt.getTime() : null,
    });
    const mapUnitConversion = (c: typeof unitConversions[number]) => ({
      id: c.id,
      tenant_id: c.tenantId,
      product_id: c.productId,
      unit_id: c.unitId,
      conversion_factor: c.conversionFactor,
      barcode: c.barcode ?? null,
      unit_cost: Number(c.unitCost),
    });
    const mapPriceTier = (t: typeof priceTiers[number]) => ({
      id: t.id,
      product_id: t.productId,
      unit_id: t.unitId,
      price_scheme: t.priceScheme,
      qty_from: t.qtyFrom ?? null,
      qty_to: t.qtyTo ?? null,
      customer_group_id: t.customerGroupId ?? null,
      price: Number(t.price),
    });

    /** Feature: master-pelanggan, Task 6.1 */
    // Pull customers for this tenant (Feature: master-pelanggan, Task 6.1)
    const customers = await prisma.customer.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: pullSince } },
          { updatedAt: { gt: pullSince } },
          { deletedAt: { gt: pullSince } },
        ],
      },
    });
    const createdCustomers = customers.filter(
      (c) => !c.deletedAt && c.createdAt > lastPulledAt
    );
    const updatedCustomers = customers.filter(
      (c) => !c.deletedAt && c.updatedAt > pullSince && c.createdAt <= lastPulledAt
    );
    const deletedCustomerIds = customers
      .filter((c) => c.deletedAt !== null && c.deletedAt > pullSince)
      .map((c) => c.id);

    const mapCustomer = (c: typeof customers[number]) => ({
      id: c.id,
      tenant_id: c.tenantId,
      code: c.code,
      name: c.name,
      address: c.address ?? null,
      phone: c.phone,
      email: c.email ?? null,
      provinsi_id: c.provinsiId ?? null,
      kabupaten_id: c.kabupatenId ?? null,
      kecamatan_id: c.kecamatanId ?? null,
      kelurahan_id: c.kelurahanId ?? null,
      customer_group_id: c.customerGroupId,
      discount_type: c.discountType,
      created_at: c.createdAt.getTime(),
      updated_at: c.updatedAt.getTime(),
      deleted_at: c.deletedAt?.getTime() ?? null,
    });

    // Watermark after every read. With the overlap window, a write committed
    // just after a read is re-sent on the next pull instead of being lost.
    const now = Date.now();

    return NextResponse.json({
      changes: {
        products: {
          created: createdProducts.map(mapProduct),
          updated: updatedProducts.map(mapProduct),
          deleted: deletedProductIds,
        },
        inventory_batches: {
          created: createdBatches.map(mapBatch),
          updated: updatedBatches.map(mapBatch),
          deleted: deletedBatchIds,
        },
        units: {
          created: createdUnits.map(mapUnit),
          updated: updatedUnits.map(mapUnit),
          deleted: deletedUnitIds,
        },
        categories: {
          created: createdCategories.map(mapCategory),
          updated: updatedCategories.map(mapCategory),
          deleted: deletedCategoryIds,
        },
        brands: {
          created: createdBrands.map(mapBrand),
          updated: updatedBrands.map(mapBrand),
          deleted: deletedBrandIds,
        },
        customer_groups: {
          created: createdCustomerGroups.map(mapCustomerGroup),
          updated: updatedCustomerGroups.map(mapCustomerGroup),
          deleted: deletedCustomerGroupIds,
        },
        unit_conversions: {
          created: createdUnitConversions.map(mapUnitConversion),
          updated: updatedUnitConversions.map(mapUnitConversion),
          deleted: deletedUnitConversionIds,
        },
        price_tiers: {
          created: createdPriceTiers.map(mapPriceTier),
          updated: updatedPriceTiers.map(mapPriceTier),
          deleted: deletedPriceTierIds,
        },
        customers: {
          created: createdCustomers.map(mapCustomer),
          updated: updatedCustomers.map(mapCustomer),
          deleted: deletedCustomerIds,
        },
      },
      timestamp: now,
    });
  } catch (error) {
    console.error('[GET /api/sync]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
// ---------------------------------------------------------------------------
// POST /api/sync
// WatermelonDB sync push — processes offline transactions with FEFO deduction
// ---------------------------------------------------------------------------
// WatermelonDB pushes records with snake_case column names matching the local schema.
// These interfaces reflect what actually arrives in the push payload.
interface WDBTransactionRecord {
  id: string;
  branch_id: string;
  cashier_id?: string;
  payment_method: string;
  total_amount: number;
  cash_received?: number;
  status?: string;
  created_at?: number;  // ms timestamp from WatermelonDB
  synced_at?: number | null;
}
interface WDBTransactionItemRecord {
  id: string;
  transaction_id: string;
  product_id: string;
  product_name?: string;
  quantity: number;
  selling_price: number;
  unit_id?: string | null;
  unit_factor?: number | null;
}
interface WDBUnitRecord {
  id: string;
  tenant_id: string;
  code: string;
  name?: string;
  created_at?: number;
  updated_at?: number;
}
interface WDBCustomerGroupRecord {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  discount: number;
  price_level: number;
  created_at?: number;
  updated_at?: number;
  deleted_at?: number | null;
}
export async function POST(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    const deviceId = request.headers.get('x-device-id');
    if (!tenantId || !branchId || !deviceId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    const body = await request.json();
    // WatermelonDB pushChanges body shape:
    // { changes: { transactions: { created, updated, deleted }, transaction_items: { created, ... }, ... }, lastPulledAt }
    const rawTransactions: WDBTransactionRecord[] =
      body?.changes?.transactions?.created ?? [];
    const rawItems: WDBTransactionItemRecord[] =
      body?.changes?.transaction_items?.created ?? [];
    let processedCount = 0;
    let failedCount = 0;
    const anomalies: { transactionId: string; productId: string; shortfall: number }[] = [];

    for (const tx of rawTransactions) {
      // transaction_items are pushed as a separate flat array keyed by transaction_id
      const txItems = rawItems.filter((i) => i.transaction_id === tx?.id);
      const txAnomalies: { transactionId: string; productId: string; shortfall: number }[] = [];

      try {
        // Validate before touching the DB. A malformed transaction is
        // quarantined below instead of blocking every later sale on the device.
        if (!tx || typeof tx.id !== 'string' || !UUID_RE.test(tx.id)) {
          throw new Error('Invalid transaction id');
        }
        if (txItems.length === 0) {
          throw new Error('Transaction has no items');
        }
        for (const item of txItems) {
          if (typeof item.product_id !== 'string' || !item.product_id) {
            throw new Error('Invalid product_id');
          }
          const qty = Number(item.quantity);
          if (!Number.isInteger(qty) || qty <= 0) {
            throw new Error(`Invalid quantity: ${item.quantity}`);
          }
          const price = Number(item.selling_price);
          if (!Number.isFinite(price) || price < 0) {
            throw new Error(`Invalid selling_price: ${item.selling_price}`);
          }
          if (item.unit_id != null && typeof item.unit_id !== 'string') {
            throw new Error('Invalid unit_id');
          }
        }

        // The client sends the line items; the server owns the bill total.
        const computedTotal = Math.round(
          txItems.reduce(
            (sum, item) => sum + Number(item.quantity) * Number(item.selling_price),
            0,
          ) * 100,
        ) / 100;

        // Process each transaction in its own Prisma transaction for row-level safety
        await prisma.$transaction(async (prismaTx: Prisma.TransactionClient) => {
          // Idempotent upsert — skip if UUID already exists
          const existing = await prismaTx.transaction.findUnique({
            where: { id: tx.id },
          });
          if (existing) return;
          // Generate receipt number server-side (WatermelonDB schema has no receiptNumber column)
          const receiptNumber = `RCP-${tx.id.slice(0, 8).toUpperCase()}`;
          const createdMs = Number(tx.created_at);
          const transactionDate =
            Number.isFinite(createdMs) && createdMs > 0 ? new Date(createdMs) : new Date();
          const paymentMethod = String(tx.payment_method ?? 'tunai').toLowerCase();

          // Create the transaction record — tenantId/branchId always from JWT
          await prismaTx.transaction.create({
            data: {
              id: tx.id,
              tenantId,
              branchId,
              deviceId,
              receiptNumber,
              totalAmount: computedTotal,
              paymentMethod,
              cashierPinUsed: undefined,
              transactionDate,
            },
          });

          for (const item of txItems) {
            // Resolve the product — accept either a UUID or a SKU string (defensive,
            // matches the same pattern used in /api/inbound). itemType drives FEFO.
            const isUuid = UUID_RE.test(item.product_id);
            const product = await prismaTx.product.findFirst({
              where: isUuid
                ? { id: item.product_id, tenantId, deletedAt: null }
                : { sku: item.product_id, tenantId, deletedAt: null },
              select: { id: true, itemType: true, baseUnitId: true, baseCost: true },
            });
            if (!product) {
              throw new Error(`Product not found: ${item.product_id}`);
            }
            const resolvedProductId = product.id;
            const isStockItem =
              product.itemType !== ITEM_TYPE.SRV && product.itemType !== ITEM_TYPE.NON_INV;

            // Satuan jual divalidasi di server — faktor dari DB, bukan dari payload klien
            let unitId: string | null = null;
            let unitFactor = 1;
            if (item.unit_id) {
              if (item.unit_id === product.baseUnitId) {
                unitId = item.unit_id;
              } else {
                const conversion = await prismaTx.unitConversion.findFirst({
                  where: {
                    productId: resolvedProductId,
                    unitId: item.unit_id,
                    deletedAt: null,
                  },
                  select: { conversionFactor: true },
                });
                if (conversion) {
                  unitId = item.unit_id;
                  unitFactor = conversion.conversionFactor;
                } else {
                  // Satuan tidak dikenal untuk produk ini → jangan simpan referensi palsu
                  console.warn(
                    `[POST /api/sync] unit ${item.unit_id} bukan satuan jual produk ${resolvedProductId}`,
                  );
                }
              }
            }
            // Stok & FEFO selalu dalam satuan dasar
            const baseQty = Number(item.quantity) * unitFactor;

            // Create transaction item
            const txItem = await prismaTx.transactionItem.create({
              data: {
                transactionId: tx.id,
                productId: resolvedProductId,
                unitId,
                unitFactor,
                quantity: Number(item.quantity),
                sellingPrice: Number(item.selling_price),
                discountAmount: 0,
              },
            });
            // FEFO deduction: lock batches with SELECT FOR UPDATE
            // Sort by expiryDate ASC NULLS LAST, receivedDate ASC
            const batches = await prismaTx.$queryRaw<
              Array<{
                id: string;
                currentQty: number;
                unitCost: string;
                batchNumber: string | null;
              }>
            >`
              SELECT id, "currentQty", "unitCost", "batchNumber"
              FROM inventory_batches
              WHERE "tenantId" = ${tenantId}::uuid
                AND "branchId" = ${branchId}::uuid
                AND "productId" = ${resolvedProductId}::uuid
                AND "deletedAt" IS NULL
                AND "isBlocked" = false
                AND (
                  "expiryDate" IS NULL
                  OR "expiryDate"::date >= (NOW() AT TIME ZONE 'Asia/Jakarta')::date
                )
              ORDER BY
                "expiryDate" ASC NULLS LAST,
                "receivedDate" ASC
              FOR UPDATE
            `;
            // SRV/NON-INV produce no deductions (see applyFefoDeduction)
            const currentQtyById = new Map(batches.map(b => [b.id, Number(b.currentQty)]));
            const batchNumberById = new Map(batches.map(b => [b.id, b.batchNumber]));
            const deductions = applyFefoDeduction(
              product,
              baseQty,
              batches.map(b => ({
                id: b.id,
                currentQty: Number(b.currentQty),
                unitCost: parseFloat(b.unitCost),
              })),
            );
            let applied = 0;
            for (const d of deductions) {
              // Insert FEFO ledger entry
              await prismaTx.transactionItemBatch.create({
                data: {
                  transactionItemId: txItem.id,
                  inventoryBatchId: d.batchId,
                  qtyDeducted: d.qtyDeducted,
                  costApplied: d.costApplied,
                },
              });
              const newQty = (currentQtyById.get(d.batchId) ?? 0) - d.qtyDeducted;
              await prismaTx.$executeRaw`
                UPDATE inventory_batches
                SET "currentQty" = ${newQty},
                    "updatedAt" = NOW()
                WHERE id = ${d.batchId}::uuid
              `;
              await recordMovement(prismaTx, {
                tenantId,
                branchId,
                productId: resolvedProductId,
                batchId: d.batchId,
                batchNumber: batchNumberById.get(d.batchId) ?? null,
                type: 'sale',
                qtyDelta: -d.qtyDeducted,
                unitCost: d.costApplied,
                referenceType: 'transaction',
                referenceId: tx.id,
                referenceNumber: receiptNumber,
                createdAt: transactionDate,
              });
              applied += d.qtyDeducted;
            }
            // If stock was insufficient, record the missing units as a negative
            // anomaly batch. It is the quantity the admin has to review/correct.
            const remaining = baseQty - applied;
            if (isStockItem && remaining > 0) {
              const lastCost = deductions.length > 0
                ? deductions[deductions.length - 1].costApplied
                : Number(product.baseCost ?? 0);
              const anomalyBatch = await prismaTx.inventoryBatch.create({
                data: {
                  tenantId,
                  branchId,
                  productId: resolvedProductId,
                  batchNumber: `ANOMALI-${tx.id.slice(0, 8)}`,
                  receivedDate: new Date(),
                  expiryDate: null,
                  unitCost: lastCost,
                  initialQty: 0,
                  currentQty: -remaining,
                  hasAnomalyFlag: true,
                },
              });
              await recordMovement(prismaTx, {
                tenantId,
                branchId,
                productId: resolvedProductId,
                batchId: anomalyBatch.id,
                batchNumber: anomalyBatch.batchNumber,
                type: 'anomaly',
                qtyDelta: -remaining,
                unitCost: lastCost,
                referenceType: 'transaction',
                referenceId: tx.id,
                referenceNumber: receiptNumber,
                note: 'Stok kurang saat sinkronisasi',
                createdAt: transactionDate,
              });
              txAnomalies.push({
                transactionId: tx.id,
                productId: resolvedProductId,
                shortfall: remaining,
              });
            }
          }
        });
        anomalies.push(...txAnomalies);
        processedCount++;
      } catch (error) {
        // Quarantine the sale and let the rest of the queue through. WatermelonDB
        // marks the whole push as synced on a 2xx, so the raw payload is kept
        // here for manual repair/replay.
        failedCount++;
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[POST /api/sync] transaction ${tx?.id} failed:`, message);
        await prisma.syncFailure.create({
          data: {
            tenantId,
            branchId,
            deviceId,
            transactionId: typeof tx?.id === 'string' ? tx.id.slice(0, 100) : null,
            payload: JSON.parse(JSON.stringify({ transaction: tx, items: txItems })),
            error: message.slice(0, 2000),
          },
        });
      }
    }
    // ---------------------------------------------------------------------------
    // Unit changes — processed outside FEFO $transaction loop
    // ---------------------------------------------------------------------------
    const rawUnitCreated: WDBUnitRecord[] = body?.changes?.units?.created ?? [];
    const rawUnitUpdated: WDBUnitRecord[] = body?.changes?.units?.updated ?? [];
    const rawUnitDeleted: string[] = body?.changes?.units?.deleted ?? [];
    // Process created units — idempotent upsert via id
    for (const u of rawUnitCreated) {
      const existing = await prisma.unit.findUnique({ where: { id: u.id } });
      if (!existing) {
        await prisma.unit.create({
          data: {
            id: u.id,
            tenantId,       // always from JWT, not from record body
            code: u.code,
            name: u.name ?? null,
          },
        });
      }
    }
    // Process updated units — only if tenantId matches
    for (const u of rawUnitUpdated) {
      await prisma.unit.updateMany({
        where: { id: u.id, tenantId, deletedAt: null },
        data: {
          code: u.code,
          name: u.name ?? null,
        },
      });
    }
    // Process deleted units — soft delete only if nothing active references it
    for (const unitId of rawUnitDeleted) {
      const references = await countUnitReferences(prisma, tenantId, unitId);
      if (references === 0) {
        await prisma.unit.updateMany({
          where: { id: unitId, tenantId, deletedAt: null },
          data: { deletedAt: new Date() },
        });
      } else {
        console.warn(
          `[POST /api/sync] units ${unitId}: skipped delete, ${references} active reference(s)`,
        );
      }
    }
    // ---------------------------------------------------------------------------
    // Customer group changes — processed outside the main $transaction
    // ---------------------------------------------------------------------------
    const rawGroupCreated: WDBCustomerGroupRecord[] =
      body?.changes?.customer_groups?.created ?? [];
    const rawGroupUpdated: WDBCustomerGroupRecord[] =
      body?.changes?.customer_groups?.updated ?? [];
    const rawGroupDeleted: string[] =
      body?.changes?.customer_groups?.deleted ?? [];
    // Process created groups — idempotent upsert via id
    for (const g of rawGroupCreated) {
      const existing = await prisma.customerGroup.findUnique({
        where: { id: g.id },
      });
      if (!existing) {
        await prisma.customerGroup.create({
          data: {
            id: g.id,
            tenantId, // always from JWT, not from record body
            code: g.code,
            name: g.name,
            discount: Number(g.discount) || 0,
            priceLevel: Number(g.price_level) || 1,
          },
        });
      }
    }
    // Process updated groups — only if tenantId matches
    for (const g of rawGroupUpdated) {
      await prisma.customerGroup.updateMany({
        where: { id: g.id, tenantId, deletedAt: null },
        data: {
          code: g.code,
          name: g.name,
          discount: Number(g.discount) || 0,
          priceLevel: Number(g.price_level) || 1,
        },
      });
    }
    // Process deleted groups — soft delete only if no active customers reference it
    for (const groupId of rawGroupDeleted) {
      let activeCustomerCount = 0;
      try {
        // Customer model may not have deletedAt in the current schema (placeholder table).
        // Attempt a full count — if the model lacks deletedAt, any reference blocks deletion.
        activeCustomerCount = await prisma.customer.count({
          where: { customerGroupId: groupId },
        });
      } catch {
        // If Customer table does not exist yet, treat as 0 references
        activeCustomerCount = 0;
      }
      if (activeCustomerCount === 0) {
        await prisma.customerGroup.updateMany({
          where: { id: groupId, tenantId, deletedAt: null },
          data: { deletedAt: new Date() },
        });
      } else {
        console.warn(
          `[POST /api/sync] customer_groups ${groupId}: skipped delete, ` +
            `${activeCustomerCount} active customer(s) still reference it`
        );
      }
    }
    return NextResponse.json({ processedCount, failedCount, anomalies });
  } catch (error) {
    console.error('[POST /api/sync]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
