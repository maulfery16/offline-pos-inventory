import type { Prisma, PrismaClient } from '@prisma/client';
import { applyFefoDeduction } from '@/features/inventory/fefoDeduction';
import { recordMovement } from '@/features/inventory/movements';
import { ITEM_TYPE } from '@/shared/constants/itemType';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface WDBTransactionRecord {
  id: string;
  branch_id: string;
  cashier_id?: string;
  payment_method: string;
  total_amount: number;
  cash_received?: number;
  status?: string;
  created_at?: number;
  synced_at?: number | null;
}

export interface WDBTransactionItemRecord {
  id: string;
  transaction_id: string;
  product_id: string;
  product_name?: string;
  quantity: number;
  selling_price: number;
  unit_id?: string | null;
  unit_factor?: number | null;
}

export interface SyncAnomaly {
  transactionId: string;
  productId: string;
  shortfall: number;
}

export interface TransactionContext {
  tenantId: string;
  branchId: string;
  deviceId: string;
}

export interface TransactionResult {
  anomalies: SyncAnomaly[];
  replayed: boolean;
}

/**
 * Validates and applies one offline transaction with FEFO deduction.
 * Idempotent by transaction UUID; all writes are in one Prisma transaction.
 */
export async function applyTransaction(
  prisma: PrismaClient,
  tx: WDBTransactionRecord,
  txItems: WDBTransactionItemRecord[],
  context: TransactionContext,
): Promise<TransactionResult> {
  const { tenantId, branchId, deviceId } = context;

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

  const computedTotal =
    Math.round(
      txItems.reduce(
        (sum, item) => sum + Number(item.quantity) * Number(item.selling_price),
        0,
      ) * 100,
    ) / 100;
  const txAnomalies: SyncAnomaly[] = [];
  let replayed = false;

  await prisma.$transaction(async (prismaTx: Prisma.TransactionClient) => {
    const existing = await prismaTx.transaction.findUnique({ where: { id: tx.id } });
    if (existing) {
      replayed = true;
      return;
    }
    const receiptNumber = `RCP-${tx.id.slice(0, 8).toUpperCase()}`;
    const createdMs = Number(tx.created_at);
    const transactionDate =
      Number.isFinite(createdMs) && createdMs > 0 ? new Date(createdMs) : new Date();
    const paymentMethod = String(tx.payment_method ?? 'tunai').toLowerCase();

    await prismaTx.transaction.create({
      data: {
        id: tx.id,
        tenantId,
        branchId,
        deviceId,
        receiptNumber,
        totalAmount: computedTotal,
        paymentMethod,
        transactionDate,
      },
    });

    for (const item of txItems) {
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
            console.warn(
              `[POST /api/sync] unit ${item.unit_id} bukan satuan jual produk ${resolvedProductId}`,
            );
          }
        }
      }
      const baseQty = Number(item.quantity) * unitFactor;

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
      const currentQtyById = new Map(batches.map((b) => [b.id, Number(b.currentQty)]));
      const batchNumberById = new Map(batches.map((b) => [b.id, b.batchNumber]));
      const deductions = applyFefoDeduction(
        product,
        baseQty,
        batches.map((b) => ({
          id: b.id,
          currentQty: Number(b.currentQty),
          unitCost: parseFloat(b.unitCost),
        })),
      );
      let applied = 0;
      for (const d of deductions) {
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
      const remaining = baseQty - applied;
      if (isStockItem && remaining > 0) {
        const lastCost =
          deductions.length > 0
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
  return { anomalies: txAnomalies, replayed };
}

/** DB connectivity/timeout errors must fail the request so WatermelonDB retries. */
export function isTransientSyncError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  const message = String(e?.message ?? '');
  if (e?.code && /^P1\d{3}$/.test(e.code)) return true;
  return /can't reach database|connection terminated|timed out|timeout|ECONNREFUSED|ECONNRESET|too many connections/i.test(
    message,
  );
}
