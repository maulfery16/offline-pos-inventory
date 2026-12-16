export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { countUnitReferences } from '@/features/units/lib/unitReferences';
import {
  applyTransaction,
  isTransientSyncError,
  type PriceAnomaly,
  type WDBTransactionRecord,
  type WDBTransactionItemRecord,
} from '@/features/sync/processTransaction';

// A pull and a concurrent write can cross: the row's timestamp is taken before
// the read but it commits after it. Re-read a short window so the write is
// visible on the next pull. Prisma interactive transactions time out at 5s.
const SYNC_OVERLAP_MS = 60_000;
import { requireActiveDevice } from '@/core/auth/requireRole';
import { logError, reportError, requestMeta } from '@/core/observability/logger';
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
    const deviceId = request.headers.get('x-device-id');
    if (deviceId) {
      void prisma.device
        .updateMany({
          where: {
            id: deviceId,
            OR: [
              { lastSeenAt: null },
              { lastSeenAt: { lt: new Date(Date.now() - 5 * 60 * 1000) } },
            ],
          },
          data: { lastSeenAt: new Date() },
        })
        .catch(() => {});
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

    // Pull independent tables in parallel to keep initial/changed sync fast.
    const [
      products,
      batches,
      units,
      categories,
      brands,
      customerGroups,
      unitConversions,
      priceTiers,
      customers,
    ] = await Promise.all([
      prisma.product.findMany({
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
      }),
      prisma.inventoryBatch.findMany({
        where: {
          tenantId,
          branchId,
          OR: [
            { createdAt: { gt: pullSince } },
            { updatedAt: { gt: pullSince } },
          ],
        },
      }),
      prisma.unit.findMany({
        where: {
          tenantId,
          OR: [
            { createdAt: { gt: pullSince } },
            { updatedAt: { gt: pullSince } },
          ],
        },
      }),
      prisma.category.findMany({
        where: {
          tenantId,
          OR: [
            { createdAt: { gt: pullSince } },
            { updatedAt: { gt: pullSince } },
          ],
        },
      }),
      prisma.brand.findMany({
        where: {
          tenantId,
          OR: [
            { createdAt: { gt: pullSince } },
            { updatedAt: { gt: pullSince } },
          ],
        },
      }),
      prisma.customerGroup.findMany({
        where: {
          tenantId,
          OR: [
            { createdAt: { gt: pullSince } },
            { updatedAt: { gt: pullSince } },
            { deletedAt: { gt: pullSince } },
          ],
        },
      }),
      prisma.unitConversion.findMany({
        where: {
          tenantId,
          OR: [
            { createdAt: { gt: conversionsSince } },
            { updatedAt: { gt: conversionsSince } },
            { deletedAt: { gt: conversionsSince } },
          ],
        },
      }),
      prisma.priceTier.findMany({
        where: {
          product: { tenantId },
          OR: [
            { createdAt: { gt: priceTiersSince } },
            { updatedAt: { gt: priceTiersSince } },
            { deletedAt: { gt: priceTiersSince } },
          ],
        },
      }),
      prisma.customer.findMany({
        where: {
          tenantId,
          OR: [
            { createdAt: { gt: pullSince } },
            { updatedAt: { gt: pullSince } },
            { deletedAt: { gt: pullSince } },
          ],
        },
      }),
    ]);
    // Pull products for this tenant. A refill (new local columns) must send
    // every product, not only rows touched since the last pull.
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
    await reportError('[GET /api/sync]', error, requestMeta(request));
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
// ---------------------------------------------------------------------------
// POST /api/sync
// WatermelonDB sync push — processes offline transactions with FEFO deduction
// ---------------------------------------------------------------------------
// WatermelonDB pushes records with snake_case column names matching the local schema.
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
    void prisma.device
      .updateMany({
        where: {
          id: deviceId,
          OR: [
            { lastSeenAt: null },
            { lastSeenAt: { lt: new Date(Date.now() - 5 * 60 * 1000) } },
          ],
        },
        data: { lastSeenAt: new Date() },
      })
      .catch(() => {});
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
    const priceAnomalies: PriceAnomaly[] = [];

    const itemsByTransaction = new Map<string, WDBTransactionItemRecord[]>();
    for (const item of rawItems) {
      const key = String(item?.transaction_id ?? '');
      const list = itemsByTransaction.get(key) ?? [];
      list.push(item);
      itemsByTransaction.set(key, list);
    }

    for (const tx of rawTransactions) {
      const txItems = itemsByTransaction.get(String(tx?.id ?? '')) ?? [];
      try {
        const result = await applyTransaction(prisma, tx, txItems, {
          tenantId,
          branchId,
          deviceId,
        });
        anomalies.push(...result.anomalies);
        priceAnomalies.push(...result.priceAnomalies);
        processedCount++;
      } catch (error) {
        if (isTransientSyncError(error)) throw error;
        // Permanent failure: quarantine the sale and let the rest of the queue
        // through. Admins can review and replay it from Pengaturan → Sinkronisasi.
        failedCount++;
        const message = error instanceof Error ? error.message : String(error);
        logError('[POST /api/sync] transaction failed', message, { transactionId: tx?.id });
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
    return NextResponse.json({ processedCount, failedCount, anomalies, priceAnomalies });
  } catch (error) {
    await reportError('[POST /api/sync]', error, requestMeta(request));
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
