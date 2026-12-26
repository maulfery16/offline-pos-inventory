import type { Prisma, PrismaClient } from '@prisma/client';
import { applyFefoDeduction } from '@/features/inventory/fefoDeduction';
import { recordMovement } from '@/features/inventory/movements';
import { ITEM_TYPE } from '@/shared/constants/itemType';
import { resolveSellingPrice, type PriceTierRule } from '@/features/pos/priceResolver';
import { resolveBranchPricing, selectPriceTiers } from '@/features/produk/branchPricing';
import { isValidRoundingAmount } from '@/features/transactions/rounding';
import { calculateDiscount } from '@/features/customer-groups/lib/calculateDiscount';
import { verifyJWT } from '@/core/auth';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYMENT_METHODS = new Set(['tunai', 'qris', 'kartu']);

export interface TransactionContext {
  tenantId: string;
  branchId: string;
  deviceId: string;
  cashierId: string | null;
}

export interface OnlineTransactionItemInput {
  productId: string;
  unitId?: string | null;
  quantity: number;
  sellingPrice: number;
}

export interface OnlineTransactionInput {
  id: string;
  customerId?: string | null;
  paymentMethod: string;
  paymentReference?: string | null;
  manualDiscountAmount?: number;
  roundingAmount?: number;
  discountApproval?: string | null;
  cashReceived?: number;
  expectedTotal: number;
  items: OnlineTransactionItemInput[];
}

export interface OnlineTransactionResult {
  id: string;
  receiptNumber: string;
  totalAmount: number;
  discountAmount: number;
  roundingAmount: number;
  paymentMethod: string;
  cashReceived: number;
  change: number;
  transactionDate: Date;
  status: 'posted';
  replayed: boolean;
}

export class TransactionServiceError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'TransactionServiceError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const roundMoney = (value: number) => Math.round(value * 100) / 100;

interface ExistingTransactionRow {
  id: string;
  tenantId: string;
  branchId: string;
  receiptNumber: string;
  totalAmount: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  roundingAmount: Prisma.Decimal;
  paymentMethod: string;
  cashReceived: Prisma.Decimal | null;
  transactionDate: Date;
  status: string;
}

function existingResultFor(
  existing: ExistingTransactionRow,
  tenantId: string,
  branchId: string,
): OnlineTransactionResult {
  if (existing.tenantId !== tenantId || existing.branchId !== branchId) {
    throw new TransactionServiceError(409, 'TRANSACTION_CONFLICT', 'ID transaksi sudah digunakan');
  }
  if (existing.status !== 'posted') {
    throw new TransactionServiceError(409, 'TRANSACTION_NOT_POSTED', 'Transaksi sudah dibatalkan');
  }
  return existingResult(existing);
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function existingResult(
  existing: {
    id: string;
    receiptNumber: string;
    totalAmount: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    roundingAmount: Prisma.Decimal;
    paymentMethod: string;
    cashReceived: Prisma.Decimal | null;
    transactionDate: Date;
  },
): OnlineTransactionResult {
  const totalAmount = Number(existing.totalAmount);
  const cashReceived = existing.cashReceived != null ? Number(existing.cashReceived) : totalAmount;
  return {
    id: existing.id,
    receiptNumber: existing.receiptNumber,
    totalAmount,
    discountAmount: Number(existing.discountAmount),
    roundingAmount: Number(existing.roundingAmount),
    paymentMethod: existing.paymentMethod,
    cashReceived,
    change: existing.paymentMethod === 'tunai' ? roundMoney(cashReceived - totalAmount) : 0,
    transactionDate: existing.transactionDate,
    status: 'posted',
    replayed: true,
  };
}

/**
 * Validates and applies one online checkout with FEFO deduction.
 * Idempotent by transaction UUID; all writes are in one Prisma transaction.
 */
export async function applyOnlineTransaction(
  prisma: PrismaClient,
  input: OnlineTransactionInput,
  context: TransactionContext,
): Promise<OnlineTransactionResult> {
  const { tenantId, branchId, deviceId, cashierId } = context;

  if (!input || typeof input !== 'object' || !UUID_RE.test(String(input.id ?? ''))) {
    throw new TransactionServiceError(400, 'INVALID_TRANSACTION_ID', 'ID transaksi tidak valid');
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new TransactionServiceError(400, 'INVALID_ITEMS', 'Transaksi harus berisi minimal satu item');
  }
  const paymentMethod = String(input.paymentMethod ?? '').toLowerCase();
  if (!PAYMENT_METHODS.has(paymentMethod)) {
    throw new TransactionServiceError(400, 'INVALID_PAYMENT_METHOD', 'Metode pembayaran tidak valid');
  }
  if (
    input.expectedTotal === undefined ||
    typeof input.expectedTotal !== 'number' ||
    !Number.isFinite(input.expectedTotal) ||
    input.expectedTotal < 0
  ) {
    throw new TransactionServiceError(400, 'INVALID_EXPECTED_TOTAL', 'Total yang diharapkan tidak valid');
  }
  if (
    input.paymentReference !== undefined &&
    input.paymentReference !== null &&
    typeof input.paymentReference !== 'string'
  ) {
    throw new TransactionServiceError(400, 'INVALID_PAYMENT_REFERENCE', 'Referensi pembayaran tidak valid');
  }
  if (
    input.manualDiscountAmount !== undefined &&
    (typeof input.manualDiscountAmount !== 'number' ||
      !Number.isFinite(input.manualDiscountAmount) ||
      input.manualDiscountAmount < 0)
  ) {
    throw new TransactionServiceError(400, 'INVALID_DISCOUNT', 'Diskon manual tidak valid');
  }
  const rawRounding = input.roundingAmount ?? 0;
  if (typeof rawRounding !== 'number' || !Number.isFinite(rawRounding)) {
    throw new TransactionServiceError(400, 'INVALID_ROUNDING', 'Pembulatan tidak valid');
  }
  if (
    input.cashReceived !== undefined &&
    input.cashReceived !== null &&
    (typeof input.cashReceived !== 'number' ||
      !Number.isFinite(input.cashReceived) ||
      input.cashReceived < 0)
  ) {
    throw new TransactionServiceError(400, 'INVALID_CASH_RECEIVED', 'Uang diterima tidak valid');
  }
  if (paymentMethod === 'tunai' && (input.cashReceived === undefined || input.cashReceived === null)) {
    throw new TransactionServiceError(400, 'INVALID_CASH_RECEIVED', 'Uang diterima wajib diisi untuk tunai');
  }
  if (
    input.customerId !== undefined &&
    input.customerId !== null &&
    (typeof input.customerId !== 'string' || !UUID_RE.test(input.customerId))
  ) {
    throw new TransactionServiceError(400, 'INVALID_CUSTOMER', 'Pelanggan tidak valid');
  }

  const itemProductIds: string[] = [];
  for (const item of input.items) {
    if (!item || typeof item.productId !== 'string' || !UUID_RE.test(item.productId)) {
      throw new TransactionServiceError(400, 'INVALID_PRODUCT', 'Produk tidak valid');
    }
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      throw new TransactionServiceError(400, 'INVALID_QUANTITY', `Jumlah tidak valid: ${item.quantity}`);
    }
    const price = Number(item.sellingPrice);
    if (!Number.isFinite(price) || price < 0) {
      throw new TransactionServiceError(400, 'INVALID_PRICE', `Harga tidak valid: ${item.sellingPrice}`);
    }
    if (
      item.unitId !== undefined &&
      item.unitId !== null &&
      typeof item.unitId !== 'string'
    ) {
      throw new TransactionServiceError(400, 'INVALID_UNIT', 'Satuan tidak valid');
    }
    itemProductIds.push(item.productId);
  }

  const uniqueProductIds = Array.from(new Set(itemProductIds));
  let result: OnlineTransactionResult | null = null;

  try {
    await prisma.$transaction(async (prismaTx: Prisma.TransactionClient) => {
    await prismaTx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtext(${`shift:${tenantId}:${branchId}:${deviceId}`}))
    `;
    const transactionDate = new Date();
    const existing = await prismaTx.transaction.findUnique({ where: { id: input.id } });
    if (existing) {
      result = existingResultFor(existing, tenantId, branchId);
      return;
    }

    const customer =
      input.customerId != null
        ? await prismaTx.customer.findFirst({
            where: { id: input.customerId, tenantId, deletedAt: null },
            select: {
              id: true,
              customerGroup: { select: { id: true, discount: true, deletedAt: true } },
            },
          })
        : null;
    if (input.customerId != null && !customer) {
      throw new TransactionServiceError(404, 'CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan');
    }

    const products = await prismaTx.product.findMany({
      where: { tenantId, deletedAt: null, id: { in: uniqueProductIds } },
      select: {
        id: true,
        name: true,
        itemType: true,
        baseUnitId: true,
        baseCost: true,
        basePrice: true,
        defaultPrice: true,
        priceScheme: true,
        margin: true,
        autoUpdatePrice: true,
        branchProducts: {
          where: { branchId },
          take: 1,
          select: {
            baseCost: true,
            basePrice: true,
            priceScheme: true,
            margin: true,
            autoUpdatePrice: true,
          },
        },
      },
    });
    const productById = new Map(products.map((p) => [p.id, p]));
    for (const productId of uniqueProductIds) {
      if (!productById.has(productId)) {
        throw new TransactionServiceError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan', { productId });
      }
    }

    const [conversionRows, tierRows] = await Promise.all([
      prismaTx.unitConversion.findMany({
        where: { tenantId, productId: { in: uniqueProductIds }, deletedAt: null },
        select: { productId: true, unitId: true, conversionFactor: true },
      }),
      prismaTx.priceTier.findMany({
        where: { productId: { in: uniqueProductIds }, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          productId: true,
          unitId: true,
          branchId: true,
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
    const tiersByProductBranch = new Map<string, typeof tierRows>();
    for (const tier of tierRows) {
      const pKey = tier.productId;
      const list = tiersByProductBranch.get(pKey) ?? [];
      list.push(tier);
      tiersByProductBranch.set(pKey, list);
    }
    for (const [productId, allTiers] of tiersByProductBranch) {
      tiersByProduct.set(
        productId,
        selectPriceTiers(allTiers, branchId).map((tier) => ({
          unitId: tier.unitId,
          priceScheme: tier.priceScheme,
          qtyFrom: tier.qtyFrom,
          qtyTo: tier.qtyTo,
          customerGroupId: tier.customerGroupId,
          price: Number(tier.price),
        })),
      );
    }

    const customerGroupId = customer?.customerGroup?.id ?? null;
    const lines = input.items.map((item) => {
      const product = productById.get(item.productId)!;
      const requestedUnitId = item.unitId || null;
      let unitId: string | null = null;
      let unitFactor = 1;
      if (requestedUnitId) {
        if (requestedUnitId === product.baseUnitId) {
          unitId = requestedUnitId;
        } else {
          const factor = conversionByKey.get(`${product.id}|${requestedUnitId}`);
          if (factor == null) {
            throw new TransactionServiceError(400, 'INVALID_UNIT', 'Satuan tidak dikenal untuk produk', {
              productId: product.id,
              unitId: requestedUnitId,
            });
          }
          unitId = requestedUnitId;
          unitFactor = factor;
        }
      }

      const quantity = Number(item.quantity);
      const clientPrice = Number(item.sellingPrice);
      const pricing = resolveBranchPricing(product, product.branchProducts?.[0]);
      const expectedPrice = resolveSellingPrice({
        scheme: pricing.priceScheme,
        basePrice: pricing.basePrice,
        unitId: unitId ?? product.baseUnitId ?? '',
        quantity,
        customerGroupId,
        tiers: tiersByProduct.get(product.id) ?? [],
      });
      if (Math.abs(clientPrice - expectedPrice) > 0.01) {
        throw new TransactionServiceError(409, 'PRICE_CHANGED', 'Harga produk berubah', {
          productId: product.id,
          expected: expectedPrice,
          actual: clientPrice,
        });
      }
      const itemSubtotal = roundMoney(quantity * expectedPrice);
      return {
        productId: product.id,
        productName: product.name,
        itemType: product.itemType,
        unitId,
        unitFactor,
        quantity,
        unitPrice: expectedPrice,
        baseQty: quantity * unitFactor,
        itemSubtotal,
        discountAmount: 0,
      };
    });

    const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.itemSubtotal, 0));
    const activeCustomerGroup =
      customer?.customerGroup && customer.customerGroup.deletedAt === null
        ? customer.customerGroup
        : null;
    const discountPercentRaw = Number(activeCustomerGroup?.discount ?? 0);
    const discountPercent = Number.isFinite(discountPercentRaw)
      ? Math.min(100, Math.max(0, discountPercentRaw))
      : 0;
    const groupDiscount =
      discountPercent > 0 ? calculateDiscount(subtotal, discountPercent).discountAmount : 0;

    const manualDiscount = roundMoney(input.manualDiscountAmount ?? 0);
    let approvedBy: string | null = null;
    if (manualDiscount > 0.01) {
      if (typeof input.discountApproval !== 'string' || !input.discountApproval.trim()) {
        throw new TransactionServiceError(
          400,
          'DISCOUNT_APPROVAL_REQUIRED',
          'Diskon manual memerlukan otorisasi admin',
        );
      }
      let approval;
      try {
        approval = await verifyJWT(input.discountApproval);
      } catch {
        throw new TransactionServiceError(
          400,
          'INVALID_DISCOUNT_APPROVAL',
          'Otorisasi diskon manual tidak valid atau kedaluwarsa',
        );
      }
      if (
        approval.role !== 'approval' ||
        approval.action !== 'manual_discount' ||
        approval.tenantId !== tenantId ||
        approval.branchId !== branchId ||
        approval.deviceId !== deviceId ||
        !approval.userId
      ) {
        throw new TransactionServiceError(400, 'INVALID_DISCOUNT_APPROVAL', 'Otorisasi diskon manual tidak valid');
      }
      const approver = await prismaTx.user.findFirst({
        where: {
          id: approval.userId,
          tenantId,
          isActive: true,
          deletedAt: null,
          OR: [{ role: 'owner' }, { role: 'admin', branchId }],
        },
        select: { id: true },
      });
      if (!approver) {
        throw new TransactionServiceError(400, 'INVALID_DISCOUNT_APPROVAL', 'Pemberi otorisasi diskon manual tidak aktif');
      }
      approvedBy = approver.id;
    }
    if (manualDiscount > Math.max(0, subtotal - groupDiscount)) {
      throw new TransactionServiceError(400, 'INVALID_DISCOUNT', 'Diskon manual melebihi total transaksi');
    }

    const grossAfterDiscount = Math.max(0, subtotal - groupDiscount - manualDiscount);
    const rounding = roundMoney(rawRounding);
    if (!isValidRoundingAmount(grossAfterDiscount, rounding)) {
      throw new TransactionServiceError(400, 'INVALID_ROUNDING', 'Pembulatan pembayaran tidak valid');
    }
    const serverTotal = roundMoney(grossAfterDiscount + rounding);
    if (serverTotal < 0) {
      throw new TransactionServiceError(400, 'INVALID_TOTAL', 'Total transaksi tidak valid');
    }
    if (Math.abs(input.expectedTotal - serverTotal) > 0.01) {
      throw new TransactionServiceError(409, 'TOTAL_MISMATCH', 'Total transaksi berubah', {
        expected: serverTotal,
      });
    }

    let storedCash: number;
    if (paymentMethod === 'tunai') {
      if (Number(input.cashReceived) < serverTotal) {
        throw new TransactionServiceError(400, 'INSUFFICIENT_CASH', 'Uang tunai kurang', {
          expected: serverTotal,
        });
      }
      storedCash = Number(input.cashReceived);
    } else {
      storedCash = serverTotal;
    }

    const totalDiscount = roundMoney(groupDiscount + manualDiscount);
    if (totalDiscount > 0 && subtotal > 0) {
      let allocated = 0;
      lines.forEach((line, index) => {
        if (index === lines.length - 1) {
          line.discountAmount = roundMoney(totalDiscount - allocated);
        } else {
          const share = roundMoney((line.itemSubtotal / subtotal) * totalDiscount);
          line.discountAmount = share;
          allocated += share;
        }
      });
    }

    const receiptNumber = `RCP-${input.id.slice(0, 8).toUpperCase()}`;
    const paymentReference =
      typeof input.paymentReference === 'string' && input.paymentReference.trim()
        ? input.paymentReference.trim().slice(0, 100)
        : null;

    await prismaTx.transaction.create({
      data: {
        id: input.id,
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
        paymentReference,
        cashierId,
        customerId: customer?.id ?? null,
        cashReceived: storedCash,
        transactionDate,
        status: 'posted',
      },
    });

    for (const line of lines) {
      const txItem = await prismaTx.transactionItem.create({
        data: {
          transactionId: input.id,
          productId: line.productId,
          unitId: line.unitId,
          unitFactor: line.unitFactor,
          quantity: line.quantity,
          sellingPrice: line.unitPrice,
          discountAmount: line.discountAmount,
        },
      });

      const isStockItem =
        line.itemType !== ITEM_TYPE.SRV && line.itemType !== ITEM_TYPE.NON_INV;
      if (!isStockItem) continue;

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
          AND "currentQty" > 0
          AND (
            "expiryDate" IS NULL
            OR "expiryDate"::date >= (NOW() AT TIME ZONE 'Asia/Jakarta')::date
          )
        ORDER BY
          "expiryDate" ASC NULLS LAST,
          "receivedDate" ASC,
          "id" ASC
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
          referenceId: input.id,
          referenceNumber: receiptNumber,
          createdAt: transactionDate,
        });
        applied += d.qtyDeducted;
      }
      const remaining = line.baseQty - applied;
      if (remaining > 0) {
        throw new TransactionServiceError(
          409,
          'INSUFFICIENT_STOCK',
          'Stok produk tidak cukup',
          { productId: line.productId, shortfall: remaining },
        );
      }
    }

    result = {
      id: input.id,
      receiptNumber,
      totalAmount: serverTotal,
      discountAmount: totalDiscount,
      roundingAmount: rounding,
      paymentMethod,
      cashReceived: storedCash,
      change: paymentMethod === 'tunai' ? roundMoney(storedCash - serverTotal) : 0,
      transactionDate,
      status: 'posted',
      replayed: false,
    };
    });
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const existing = await prisma.transaction.findUnique({ where: { id: input.id } });
    if (!existing) throw error;
    result = existingResultFor(existing, tenantId, branchId);
  }

  if (!result) {
    throw new TransactionServiceError(500, 'TRANSACTION_FAILED', 'Transaksi gagal diproses');
  }
  return result;
}
