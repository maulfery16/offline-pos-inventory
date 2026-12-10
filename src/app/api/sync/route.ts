export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import type { Prisma } from '@prisma/client';
import { applyFefoDeduction } from '@/features/inventory/fefoDeduction';
// ---------------------------------------------------------------------------
// GET /api/sync?lastPulledAt={timestamp}
// WatermelonDB sync pull — returns created/updated/deleted records
// ---------------------------------------------------------------------------
export async function GET(request: NextRequest) {
  try {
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
    const now = Date.now();
    // Migration sync: tabel baru perlu isi penuh sebagai created; tabel lama cukup di-refill
    const newTables = new Set(
      (searchParams.get('newTables') ?? '').split(',').filter(Boolean),
    );
    const refillTables = new Set(
      (searchParams.get('refillTables') ?? '').split(',').filter(Boolean),
    );
    const sinceUnitConversions = newTables.has('unit_conversions')
      ? new Date(0)
      : lastPulledAt;
    const sincePriceTiers = newTables.has('price_tiers') ? new Date(0) : lastPulledAt;
    // Pull products for this tenant
    const products = await prisma.product.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: lastPulledAt } },
          { updatedAt: { gt: lastPulledAt } },
        ],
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
        (refillTables.has('products') || p.updatedAt > lastPulledAt),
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
          { createdAt: { gt: lastPulledAt } },
          { updatedAt: { gt: lastPulledAt } },
        ],
      },
    });
    const createdBatches = batches.filter(
      (b) => !b.deletedAt && b.createdAt > lastPulledAt
    );
    const updatedBatches = batches.filter(
      (b) => !b.deletedAt && b.updatedAt > lastPulledAt && b.createdAt <= lastPulledAt
    );
    const deletedBatchIds = batches
      .filter((b) => b.deletedAt !== null)
      .map((b) => b.id);
    // Pull units for this tenant (not branch-specific)
    const units = await prisma.unit.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: lastPulledAt } },
          { updatedAt: { gt: lastPulledAt } },
        ],
      },
    });
    const createdUnits = units.filter(
      (u) => !u.deletedAt && u.createdAt > lastPulledAt
    );
    const updatedUnits = units.filter(
      (u) => !u.deletedAt && u.updatedAt > lastPulledAt && u.createdAt <= lastPulledAt
    );
    const deletedUnitIds = units
      .filter((u) => u.deletedAt !== null)
      .map((u) => u.id);

    // Pull categories for this tenant
    const categories = await prisma.category.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: lastPulledAt } },
          { updatedAt: { gt: lastPulledAt } },
        ],
      },
    });
    const createdCategories = categories.filter(
      (c) => !c.deletedAt && c.createdAt > lastPulledAt
    );
    const updatedCategories = categories.filter(
      (c) => !c.deletedAt && c.updatedAt > lastPulledAt && c.createdAt <= lastPulledAt
    );
    const deletedCategoryIds = categories
      .filter((c) => c.deletedAt !== null)
      .map((c) => c.id);

    // Pull brands for this tenant
    const brands = await prisma.brand.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: lastPulledAt } },
          { updatedAt: { gt: lastPulledAt } },
        ],
      },
    });
    const createdBrands = brands.filter(
      (b) => !b.deletedAt && b.createdAt > lastPulledAt
    );
    const updatedBrands = brands.filter(
      (b) => !b.deletedAt && b.updatedAt > lastPulledAt && b.createdAt <= lastPulledAt
    );
    const deletedBrandIds = brands
      .filter((b) => b.deletedAt !== null)
      .map((b) => b.id);

    // Pull customer groups for this tenant
    const customerGroups = await prisma.customerGroup.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: lastPulledAt } },
          { updatedAt: { gt: lastPulledAt } },
          { deletedAt: { gt: lastPulledAt } },
        ],
      },
    });
    const createdCustomerGroups = customerGroups.filter(
      (g) => !g.deletedAt && g.createdAt > lastPulledAt
    );
    const updatedCustomerGroups = customerGroups.filter(
      (g) => !g.deletedAt && g.updatedAt > lastPulledAt && g.createdAt <= lastPulledAt
    );
    const deletedCustomerGroupIds = customerGroups
      .filter((g) => g.deletedAt !== null && g.deletedAt > lastPulledAt)
      .map((g) => g.id);

    // Pull unit conversions (soft delete → tombstone) untuk harga satuan di kasir
    const unitConversions = await prisma.unitConversion.findMany({
      where: {
        tenantId,
        OR: [
          { createdAt: { gt: sinceUnitConversions } },
          { updatedAt: { gt: sinceUnitConversions } },
          { deletedAt: { gt: sinceUnitConversions } },
        ],
      },
    });
    const createdUnitConversions = unitConversions.filter(
      (c) => !c.deletedAt && c.createdAt > sinceUnitConversions,
    );
    const updatedUnitConversions = unitConversions.filter(
      (c) =>
        !c.deletedAt &&
        c.updatedAt > sinceUnitConversions &&
        c.createdAt <= sinceUnitConversions,
    );
    const deletedUnitConversionIds = unitConversions
      .filter((c) => c.deletedAt !== null && c.deletedAt > sinceUnitConversions)
      .map((c) => c.id);

    // Pull price tiers (soft delete → tombstone)
    const priceTiers = await prisma.priceTier.findMany({
      where: {
        product: { tenantId },
        OR: [
          { createdAt: { gt: sincePriceTiers } },
          { updatedAt: { gt: sincePriceTiers } },
          { deletedAt: { gt: sincePriceTiers } },
        ],
      },
    });
    const createdPriceTiers = priceTiers.filter(
      (t) => !t.deletedAt && t.createdAt > sincePriceTiers,
    );
    const updatedPriceTiers = priceTiers.filter(
      (t) =>
        !t.deletedAt &&
        t.updatedAt > sincePriceTiers &&
        t.createdAt <= sincePriceTiers,
    );
    const deletedPriceTierIds = priceTiers
      .filter((t) => t.deletedAt !== null && t.deletedAt > sincePriceTiers)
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
          { createdAt: { gt: lastPulledAt } },
          { updatedAt: { gt: lastPulledAt } },
          { deletedAt: { gt: lastPulledAt } },
        ],
      },
    });
    const createdCustomers = customers.filter(
      (c) => !c.deletedAt && c.createdAt > lastPulledAt
    );
    const updatedCustomers = customers.filter(
      (c) => !c.deletedAt && c.updatedAt > lastPulledAt && c.createdAt <= lastPulledAt
    );
    const deletedCustomerIds = customers
      .filter((c) => c.deletedAt !== null && c.deletedAt > lastPulledAt)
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
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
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
    const anomalies: { transactionId: string; productId: string; shortfall: number }[] = [];
    for (const tx of rawTransactions) {
      // Process each transaction in its own Prisma transaction for row-level safety
      await prisma.$transaction(async (prismaTx: Prisma.TransactionClient) => {
        // Idempotent upsert — skip if UUID already exists
        const existing = await prismaTx.transaction.findUnique({
          where: { id: tx.id },
        });
        if (existing) return;
        // Generate receipt number server-side (WatermelonDB schema has no receiptNumber column)
        const receiptNumber = `RCP-${tx.id.slice(0, 8).toUpperCase()}`;
        const transactionDate = tx.created_at ? new Date(tx.created_at) : new Date();
        // Create the transaction record — tenantId/branchId always from JWT
        await prismaTx.transaction.create({
          data: {
            id: tx.id,
            tenantId,
            branchId,
            receiptNumber,
            totalAmount: Number(tx.total_amount) || 0,
            paymentMethod: tx.payment_method ?? 'tunai',
            cashierPinUsed: undefined,
            transactionDate,
          },
        });
        // transaction_items are pushed as a separate flat array keyed by transaction_id
        const txItems = rawItems.filter(i => i.transaction_id === tx.id);
        for (const item of txItems) {
          // Resolve the product — accept either a UUID or a SKU string (defensive,
          // matches the same pattern used in /api/inbound). itemType drives FEFO.
          const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.product_id);
          const product = await prismaTx.product.findFirst({
            where: isUuid
              ? { id: item.product_id, tenantId, deletedAt: null }
              : { sku: item.product_id, tenantId, deletedAt: null },
            select: { id: true, itemType: true, baseUnitId: true },
          });
          if (!product) {
            throw new Error(`Product not found: ${item.product_id}`);
          }
          const resolvedProductId = product.id;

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
            }>
          >`
            SELECT id, "currentQty", "unitCost"
            FROM inventory_batches
            WHERE "tenantId" = ${tenantId}::uuid
              AND "branchId" = ${branchId}::uuid
              AND "productId" = ${resolvedProductId}::uuid
              AND "deletedAt" IS NULL
              AND "isBlocked" = false
            ORDER BY
              "expiryDate" ASC NULLS LAST,
              "receivedDate" ASC
            FOR UPDATE
          `;
          // SRV/NON-INV produce no deductions (see applyFefoDeduction)
          const currentQtyById = new Map(batches.map(b => [b.id, Number(b.currentQty)]));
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
            applied += d.qtyDeducted;
          }
          // If stock was insufficient, flag the shortfall for admin review
          const remaining = baseQty - applied;
          if (remaining > 0) {
            anomalies.push({
              transactionId: tx.id,
              productId: resolvedProductId,
              shortfall: remaining,
            });
          }
        }
      });
      processedCount++;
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
    // Process deleted units — soft delete only if no active products reference it
    for (const unitId of rawUnitDeleted) {
      const activeProductCount = await prisma.product.count({
        where: { unitId, deletedAt: null },
      });
      if (activeProductCount === 0) {
        await prisma.unit.updateMany({
          where: { id: unitId, tenantId, deletedAt: null },
          data: { deletedAt: new Date() },
        });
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
    return NextResponse.json({ processedCount, anomalies });
  } catch (error) {
    console.error('[POST /api/sync]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
