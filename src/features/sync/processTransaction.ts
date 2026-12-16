import type { Prisma, PrismaClient } from '@prisma/client';
import { applyFefoDeduction } from '@/features/inventory/fefoDeduction';
import { recordMovement } from '@/features/inventory/movements';
import { ITEM_TYPE } from '@/shared/constants/itemType';
import { resolveSellingPrice, type PriceTierRule } from '@/features/pos/priceResolver';
import { calculateDiscount } from '@/features/customer-groups/lib/calculateDiscount';
import { verifyJWT } from '@/core/auth';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface WDBTransactionRecord {
  id: string;
  branch_id: string;
  cashier_id?: string;
  customer_id?: string | null;
  payment_method: string;
  total_amount: number;
  discount_amount?: number;
  manual_discount_amount?: number;
  rounding_amount?: number;
  payment_reference?: string | null;
  discount_approval?: string | null;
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

export interface PriceAnomaly {
  transactionId: string;
  productId?: string;
  field: 'unit_price' | 'discount';
  expected: number;
  actual: number;
}

export interface TransactionContext {
  tenantId: string;
  branchId: string;
  deviceId: string;
}

export interface TransactionResult {
  anomalies: SyncAnomaly[];
  priceAnomalies: PriceAnomaly[];
  replayed: boolean;
}

interface ResolvedLine {
  item: WDBTransactionItemRecord;
  productId: string;
  productName?: string;
  itemType: string;
  baseCost: number;
  unitId: string | null;
  unitFactor: number;
  baseQty: number;
  clientPrice: number;
  itemSubtotal: number;
  discountAmount: number;
}

/**
 * Validates and applies one offline transaction with FEFO deduction.
 * Idempotent by transaction UUID; all writes are in one Prisma transaction.
 * Product/unit/price-tier lookups are batched instead of one query per line.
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

  const txAnomalies: SyncAnomaly[] = [];
  const priceAnomalies: PriceAnomaly[] = [];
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

    const customer =
      tx.customer_id && UUID_RE.test(tx.customer_id)
        ? await prismaTx.customer.findFirst({
            where: { id: tx.customer_id, tenantId, deletedAt: null },
            select: {
              id: true,
              discountType: true,
              customerGroup: { select: { id: true, discount: true } },
            },
          })
        : null;

    const cashier =
      tx.cashier_id && UUID_RE.test(tx.cashier_id)
        ? await prismaTx.user.findFirst({
            where: { id: tx.cashier_id, tenantId },
            select: { id: true },
          })
        : null;

    // Preload products for every line (UUID or SKU) in a single query.
    const lookupIds = Array.from(
      new Set(txItems.filter((i) => UUID_RE.test(i.product_id)).map((i) => i.product_id)),
    );
    const lookupSkus = Array.from(
      new Set(txItems.filter((i) => !UUID_RE.test(i.product_id)).map((i) => i.product_id)),
    );
    const products = await prismaTx.product.findMany({
      where: {
        tenantId,
        deletedAt: null,
        OR: [
          ...(lookupIds.length ? [{ id: { in: lookupIds } }] : []),
          ...(lookupSkus.length ? [{ sku: { in: lookupSkus } }] : []),
        ],
      },
      select: {
        id: true,
        sku: true,
        name: true,
        itemType: true,
        baseUnitId: true,
        baseCost: true,
        defaultPrice: true,
        basePrice: true,
        priceScheme: true,
      },
    });
    const productById = new Map(products.map((p) => [p.id, p]));
    const productBySku = new Map(products.map((p) => [p.sku, p]));

    const resolvedProductIds = Array.from(
      new Set(
        txItems
          .map((item) => {
            const product = UUID_RE.test(item.product_id)
              ? productById.get(item.product_id)
              : productBySku.get(item.product_id);
            return product?.id;
          })
          .filter((v): v is string => !!v),
      ),
    );

    const [conversionRows, tierRows] = await Promise.all([
      prismaTx.unitConversion.findMany({
        where: { tenantId, productId: { in: resolvedProductIds }, deletedAt: null },
        select: { productId: true, unitId: true, conversionFactor: true },
      }),
      prismaTx.priceTier.findMany({
        where: { productId: { in: resolvedProductIds }, deletedAt: null },
        select: {
          productId: true,
          unitId: true,
          priceScheme: true,
          qtyFrom: true,
          qtyTo: true,
          customerGroupId: true,
          price: true,
        },
      }),
    ]);
    const conversionByKey = new Map(
      conversionRows.map((c) => [`${c.productId}|${c.unitId}`, c.conversionFactor]),
    );
    const tiersByProduct = new Map<string, PriceTierRule[]>();
    for (const tier of tierRows) {
      const list = tiersByProduct.get(tier.productId) ?? [];
      list.push({
        unitId: tier.unitId,
        priceScheme: tier.priceScheme,
        qtyFrom: tier.qtyFrom,
        qtyTo: tier.qtyTo,
        customerGroupId: tier.customerGroupId,
        price: Number(tier.price),
      });
      tiersByProduct.set(tier.productId, list);
    }

    const customerGroupId = customer?.customerGroup?.id ?? null;
    let hasPriceAnomaly = false;

    const lines: ResolvedLine[] = txItems.map((item) => {
      const product = UUID_RE.test(item.product_id)
        ? productById.get(item.product_id)
        : productBySku.get(item.product_id);
      if (!product) {
        throw new Error(`Product not found: ${item.product_id}`);
      }

      let unitId: string | null = null;
      let unitFactor = 1;
      if (item.unit_id) {
        if (item.unit_id === product.baseUnitId) {
          unitId = item.unit_id;
        } else {
          const factor = conversionByKey.get(`${product.id}|${item.unit_id}`);
          if (factor != null) {
            unitId = item.unit_id;
            unitFactor = factor;
          } else {
            console.warn(
              `[POST /api/sync] unit ${item.unit_id} bukan satuan jual produk ${product.id}`,
            );
          }
        }
      }
      const qty = Number(item.quantity);
      const clientPrice = Number(item.selling_price);
      const expectedPrice = resolveSellingPrice({
        scheme: product.priceScheme ?? 'SINGLE',
        basePrice: Number(product.basePrice ?? 0),
        unitId: unitId ?? product.baseUnitId ?? '',
        quantity: qty,
        customerGroupId,
        tiers: tiersByProduct.get(product.id) ?? [],
      });
      if (Math.abs(clientPrice - expectedPrice) > 0.01) {
        hasPriceAnomaly = true;
        priceAnomalies.push({
          transactionId: tx.id,
          productId: product.id,
          field: 'unit_price',
          expected: expectedPrice,
          actual: clientPrice,
        });
      }
      const itemSubtotal = Math.round(qty * clientPrice * 100) / 100;
      return {
        item,
        productId: product.id,
        productName: product.name,
        itemType: product.itemType,
        baseCost: Number(product.baseCost ?? 0),
        unitId,
        unitFactor,
        baseQty: qty * unitFactor,
        clientPrice,
        itemSubtotal,
        discountAmount: 0,
      };
    });

    const subtotal = Math.round(lines.reduce((sum, line) => sum + line.itemSubtotal, 0) * 100) / 100;
    const discountPercentRaw = Number(customer?.customerGroup?.discount ?? 0);
    const discountPercent = Number.isFinite(discountPercentRaw)
      ? Math.min(100, Math.max(0, discountPercentRaw))
      : 0;
    const expectedDiscount =
      discountPercent > 0 ? calculateDiscount(subtotal, discountPercent).discountAmount : 0;

    const manualDiscountRaw = Number(tx.manual_discount_amount ?? 0);
    const manualDiscount =
      Number.isFinite(manualDiscountRaw) && manualDiscountRaw > 0
        ? Math.round(manualDiscountRaw * 100) / 100
        : 0;
    let approvedBy: string | null = null;
    if (manualDiscount > 0.01) {
      if (!tx.discount_approval) {
        throw new Error('Diskon manual memerlukan otorisasi admin');
      }
      let approval;
      try {
        approval = await verifyJWT(tx.discount_approval);
      } catch {
        throw new Error('Otorisasi diskon manual tidak valid atau kedaluwarsa');
      }
      if (
        approval.role !== 'approval' ||
        approval.action !== 'manual_discount' ||
        approval.tenantId !== tenantId ||
        approval.deviceId !== deviceId ||
        !approval.userId
      ) {
        throw new Error('Otorisasi diskon manual tidak valid');
      }
      const approver = await prismaTx.user.findFirst({
        where: {
          id: approval.userId,
          tenantId,
          role: { in: ['admin', 'owner'] },
          isActive: true,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!approver) throw new Error('Pemberi otorisasi diskon manual tidak aktif');
      approvedBy = approver.id;
    }
    if (manualDiscount > Math.max(0, subtotal - expectedDiscount)) {
      throw new Error('Diskon manual melebihi total transaksi');
    }

    const roundingRaw = Number(tx.rounding_amount ?? 0);
    const rounding = Number.isFinite(roundingRaw) ? Math.round(roundingRaw * 100) / 100 : 0;
    if (Math.abs(rounding) > 100) {
      throw new Error('Pembulatan pembayaran tidak valid');
    }
    const grossAfterDiscount = Math.max(0, subtotal - expectedDiscount - manualDiscount);
    const serverTotal = Math.round((grossAfterDiscount + rounding) * 100) / 100;
    if (serverTotal < 0) throw new Error('Total transaksi tidak valid');

    const totalDiscount = Math.round((expectedDiscount + manualDiscount) * 100) / 100;
    const clientDiscount = Number(tx.discount_amount ?? 0);
    if (Number.isFinite(clientDiscount) && Math.abs(clientDiscount - totalDiscount) > 0.01) {
      hasPriceAnomaly = true;
      priceAnomalies.push({
        transactionId: tx.id,
        field: 'discount',
        expected: totalDiscount,
        actual: Number.isFinite(clientDiscount) ? clientDiscount : 0,
      });
    }

    // Allocate the invoice discount across line items so profit reports show net revenue.
    if (totalDiscount > 0 && subtotal > 0) {
      let allocated = 0;
      lines.forEach((line, index) => {
        if (index === lines.length - 1) {
          line.discountAmount = Math.round((totalDiscount - allocated) * 100) / 100;
        } else {
          const share =
            Math.round(((line.itemSubtotal / subtotal) * totalDiscount) * 100) / 100;
          line.discountAmount = share;
          allocated += share;
        }
      });
    }

    await prismaTx.transaction.create({
      data: {
        id: tx.id,
        tenantId,
        branchId,
        deviceId,
        receiptNumber,
        totalAmount: serverTotal,
        discountAmount: totalDiscount,
        manualDiscountAmount: manualDiscount,
        discountApprovedBy: approvedBy,
        roundingAmount: rounding,
        paymentMethod,
        paymentReference:
          typeof tx.payment_reference === 'string' && tx.payment_reference.trim()
            ? tx.payment_reference.trim().slice(0, 100)
            : null,
        customerId: customer?.id ?? null,
        cashierId: cashier?.id ?? null,
        hasPriceAnomaly,
        transactionDate,
      },
    });

    for (const line of lines) {
      const txItem = await prismaTx.transactionItem.create({
        data: {
          transactionId: tx.id,
          productId: line.productId,
          unitId: line.unitId,
          unitFactor: line.unitFactor,
          quantity: Number(line.item.quantity),
          sellingPrice: line.clientPrice,
          discountAmount: line.discountAmount,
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
          AND "productId" = ${line.productId}::uuid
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
        { itemType: line.itemType },
        line.baseQty,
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
          productId: line.productId,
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
      const remaining = line.baseQty - applied;
      if (
        line.itemType !== ITEM_TYPE.SRV &&
        line.itemType !== ITEM_TYPE.NON_INV &&
        remaining > 0
      ) {
        const lastCost =
          deductions.length > 0
            ? deductions[deductions.length - 1].costApplied
            : line.baseCost;
        const anomalyBatch = await prismaTx.inventoryBatch.create({
          data: {
            tenantId,
            branchId,
            productId: line.productId,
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
          productId: line.productId,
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
          productId: line.productId,
          shortfall: remaining,
        });
      }
    }
  });
  return { anomalies: txAnomalies, priceAnomalies, replayed };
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
