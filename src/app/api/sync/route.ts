export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import type { Prisma } from '@prisma/client';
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
    const updatedProducts = products.filter(
      (p) => !p.deletedAt && p.updatedAt > lastPulledAt && p.createdAt <= lastPulledAt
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

    // WatermelonDB requires snake_case column names matching the local schema
    const mapProduct = (p: typeof products[number]) => ({
      id: p.id,
      tenant_id: p.tenantId,
      name: p.name,
      sku: p.sku,
      selling_price: Number(p.defaultPrice),
      reorder_point: p.reorderPoint,
      deleted_at: p.deletedAt ? p.deletedAt.getTime() : null,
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
          // Resolve product UUID — accept either a UUID or a SKU string (defensive,
          // matches the same pattern used in /api/inbound)
          const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.product_id);
          let resolvedProductId = item.product_id;
          if (!isUuid) {
            const product = await prismaTx.product.findFirst({
              where: { sku: item.product_id, tenantId, deletedAt: null },
              select: { id: true },
            });
            if (!product) {
              throw new Error(`Product not found for SKU: ${item.product_id}`);
            }
            resolvedProductId = product.id;
          }
          // Create transaction item
          const txItem = await prismaTx.transactionItem.create({
            data: {
              transactionId: tx.id,
              productId: resolvedProductId,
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
          let remaining = Number(item.quantity);
          for (const batch of batches) {
            if (remaining <= 0) break;
            const available = Number(batch.currentQty);
            const toDeduct = Math.min(available, remaining);
            // Insert FEFO ledger entry
            await prismaTx.transactionItemBatch.create({
              data: {
                transactionItemId: txItem.id,
                inventoryBatchId: batch.id,
                qtyDeducted: toDeduct,
                costApplied: parseFloat(batch.unitCost),
              },
            });
            const newQty = available - toDeduct;
            // Update batch qty — allow negative (offline tolerance)
            await prismaTx.$executeRaw`
              UPDATE inventory_batches
              SET "currentQty" = ${newQty},
                  "hasAnomalyFlag" = CASE WHEN ${newQty} < 0 THEN true ELSE "hasAnomalyFlag" END,
                  "updatedAt" = NOW()
              WHERE id = ${batch.id}::uuid
            `;
            if (newQty < 0) {
              anomalies.push({
                transactionId: tx.id,
                productId: resolvedProductId,
                shortfall: Math.abs(newQty),
              });
            }
            remaining -= toDeduct;
          }
          // If still remaining after all batches exhausted, create an anomaly entry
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
