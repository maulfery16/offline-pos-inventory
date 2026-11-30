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
    // WatermelonDB requires snake_case column names matching the local schema
    const mapProduct = (p: typeof products[number]) => ({
      id: p.id,
      tenant_id: p.tenantId,
      name: p.name,
      sku: p.sku,
      unit: p.unit,
      selling_price: Number(p.defaultPrice),
      reorder_point: p.reorderPoint,
      deleted_at: p.deletedAt ? p.deletedAt.getTime() : null,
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

    // No transactions to process — return success immediately so the pull phase runs
    if (rawTransactions.length === 0) {
      return NextResponse.json({ processedCount: 0, anomalies: [] });
    }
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
    return NextResponse.json({ processedCount, anomalies });
  } catch (error) {
    console.error('[POST /api/sync]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
