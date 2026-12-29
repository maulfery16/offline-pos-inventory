export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import type { Prisma } from '@prisma/client';
import { allocateReceiptCosts, roundMoney } from '@/features/inventory/receiving';
import { recordMovement } from '@/features/inventory/movements';
import { sellingPriceFromMargin } from '@/shared/utils/pricing';
import { resolveBranchPricing } from '@/features/products/branchPricing';
import { recordPriceChange } from '@/features/products/priceHistory';
import { authenticateRole } from '@/core/auth/requireRole';
import {
  isDuplicateInvoiceConflict,
  isRequestIdConflict,
} from '@/features/inventory/idempotency';
import { logError } from '@/core/observability/logger';

interface InboundItem {
  productId: string;
  unitId: string;
  qty: number;
  bonusQty?: number;
  unitCost: number;
  discount?: number;
  batchNumber?: string;
  expiryDate?: string;
}

interface InboundBody {
  /** Client-generated idempotency key; a retry returns the same receipt. */
  requestId: string;
  supplierId: string;
  invoiceNumber: string;
  discountAmount?: number;
  freightCost?: number;
  items: InboundItem[];
  /** Branch receiving the goods. Defaults to the device's branch. */
  branchId?: string;
  /** Receipt date (YYYY-MM-DD or ISO). Defaults to now. */
  receivedDate?: string;
}

interface ResolvedLine {
  item: InboundItem;
  productId: string;
  baseUnitId: string;
  factor: number;
  qty: number;
  bonusQty: number;
  unitCost: number;
  discount: number;
  autoUpdatePrice: boolean;
  margin: number;
  fallbackPrice: number;
  fallbackScheme: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_INBOUND_ITEMS = 500;

interface ReceiptSummaryInput {
  id: string;
  invoiceNumber: string;
  batches: Array<{ id: string; initialQty: number; unitCost: unknown }>;
}

function summarizeReceipt(receipt: ReceiptSummaryInput, replayed = false) {
  return {
    success: true,
    receiptId: receipt.id,
    invoiceNumber: receipt.invoiceNumber,
    batchesCreated: receipt.batches.length,
    batchIds: receipt.batches.map((batch) => batch.id),
    totalCogs: roundMoney(
      receipt.batches.reduce(
        (sum, batch) => sum + batch.initialQty * Number(batch.unitCost),
        0,
      ),
    ),
    ...(replayed ? { replayed: true } : {}),
  };
}

// POST /api/inbound
export async function POST(request: NextRequest) {
  let replayContext: {
    tenantId: string;
    requestId: string;
    branchId: string;
    supplierId: string;
    invoiceNumber: string;
  } | null = null;

  try {
    const auth = await authenticateRole(request, ['admin']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const jwtBranchId = request.headers.get('x-branch-id');

    if (!tenantId || !jwtBranchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const body: InboundBody = await request.json();
    const {
      requestId,
      invoiceNumber: rawInvoiceNumber,
      items,
      branchId: requestedBranchId,
      receivedDate: receivedDateRaw,
      supplierId,
    } = body;
    const invoiceNumber = rawInvoiceNumber?.trim();

    if (!requestId || !UUID_RE.test(requestId)) {
      return NextResponse.json({ error: 'Permintaan tidak valid' }, { status: 400 });
    }

    if (!invoiceNumber || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: 'Missing required fields: invoiceNumber, items' },
        { status: 400 }
      );
    }
    if (items.length > MAX_INBOUND_ITEMS) {
      return NextResponse.json(
        { error: `Maksimal ${MAX_INBOUND_ITEMS} baris per penerimaan` },
        { status: 400 },
      );
    }

    if (!supplierId || !UUID_RE.test(supplierId)) {
      return NextResponse.json({ error: 'Supplier wajib dipilih' }, { status: 400 });
    }

    const supplier = await prisma.supplier.findFirst({
      where: { id: supplierId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!supplier) {
      return NextResponse.json({ error: 'Supplier tidak ditemukan' }, { status: 400 });
    }

    let receiptBranchId = jwtBranchId;
    if (requestedBranchId) {
      if (!UUID_RE.test(requestedBranchId)) {
        return NextResponse.json({ error: 'Cabang tidak valid' }, { status: 400 });
      }
      if (auth.payload.role !== 'owner' && requestedBranchId !== jwtBranchId) {
        return NextResponse.json(
          { error: 'Hanya owner yang dapat menerima barang ke cabang lain' },
          { status: 403 },
        );
      }
      const branch = await prisma.branch.findFirst({
        where: { id: requestedBranchId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) {
        return NextResponse.json({ error: 'Cabang tidak ditemukan' }, { status: 400 });
      }
      receiptBranchId = requestedBranchId;
    }

    const receivedDate = receivedDateRaw ? new Date(receivedDateRaw) : new Date();
    if (Number.isNaN(receivedDate.getTime())) {
      return NextResponse.json({ error: 'Tanggal terima tidak valid' }, { status: 400 });
    }

    replayContext = {
      tenantId,
      requestId,
      branchId: receiptBranchId,
      supplierId,
      invoiceNumber,
    };

    const replay = await prisma.goodsReceipt.findUnique({
      where: { tenantId_requestId: { tenantId, requestId } },
      select: {
        id: true,
        invoiceNumber: true,
        batches: { select: { id: true, initialQty: true, unitCost: true } },
      },
    });
    if (replay) {
      return NextResponse.json(summarizeReceipt(replay, true), { status: 200 });
    }

    const duplicateInvoice = await prisma.goodsReceipt.findFirst({
      where: { tenantId, branchId: receiptBranchId, supplierId, invoiceNumber },
      select: { id: true },
    });
    if (duplicateInvoice) {
      return NextResponse.json(
        {
          error: `Faktur ${invoiceNumber} sudah pernah diterima di cabang ini`,
          code: 'DUPLICATE_INVOICE',
        },
        { status: 409 },
      );
    }

    const headerDiscount = Number(body.discountAmount ?? 0);
    const freight = Number(body.freightCost ?? 0);
    if (
      !Number.isFinite(headerDiscount) ||
      headerDiscount < 0 ||
      !Number.isFinite(freight) ||
      freight < 0
    ) {
      return NextResponse.json(
        { error: 'Diskon dan ongkos kirim tidak boleh negatif' },
        { status: 400 }
      );
    }

    // Preload product and conversion references once instead of querying per line.
    const productIdKeys = new Set<string>();
    const productSkuKeys = new Set<string>();
    const unitIdKeys = new Set<string>();
    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const key = rawItem as Partial<InboundItem>;
      if (typeof key.productId === 'string' && key.productId) {
        if (UUID_RE.test(key.productId)) productIdKeys.add(key.productId);
        else productSkuKeys.add(key.productId);
      }
      if (typeof key.unitId === 'string' && key.unitId) unitIdKeys.add(key.unitId);
    }
    const productOr: Prisma.ProductWhereInput[] = [];
    if (productIdKeys.size > 0) productOr.push({ id: { in: Array.from(productIdKeys) } });
    if (productSkuKeys.size > 0) productOr.push({ sku: { in: Array.from(productSkuKeys) } });
    const products = productOr.length > 0
      ? await prisma.product.findMany({
          where: { tenantId, deletedAt: null, OR: productOr },
          select: {
            id: true,
            sku: true,
            baseUnitId: true,
            unitId: true,
            baseCost: true,
            basePrice: true,
            defaultPrice: true,
            priceScheme: true,
            autoUpdatePrice: true,
            margin: true,
            trackExpiry: true,
            branchProducts: {
              where: { branchId: receiptBranchId },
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
        })
      : [];
    const productById = new Map(products.map((product) => [product.id, product]));
    const productBySku = new Map(products.map((product) => [product.sku, product]));
    const conversionRows =
      products.length > 0 && unitIdKeys.size > 0
        ? await prisma.unitConversion.findMany({
            where: {
              tenantId,
              deletedAt: null,
              productId: { in: products.map((product) => product.id) },
              unitId: { in: Array.from(unitIdKeys) },
            },
            select: { productId: true, unitId: true, conversionFactor: true },
          })
        : [];
    const conversionFactorByKey = new Map(
      conversionRows.map((conversion) => [
        `${conversion.productId}|${conversion.unitId}`,
        conversion.conversionFactor,
      ]),
    );

    // Resolve products and units before costing the whole receipt.
    const resolved: ResolvedLine[] = [];
    for (const item of items) {
      if (!item || typeof item !== 'object') {
        return NextResponse.json({ error: 'Data baris tidak valid' }, { status: 400 });
      }
      const { productId, unitId } = item;
      const qty = Number(item.qty);
      const bonusQty = Number(item.bonusQty ?? 0);
      const unitCost = Number(item.unitCost);
      const discount = Number(item.discount ?? 0);

      if (
        typeof productId !== 'string' ||
        !productId ||
        typeof unitId !== 'string' ||
        !unitId ||
        !Number.isInteger(qty) ||
        qty <= 0 ||
        !Number.isInteger(bonusQty) ||
        bonusQty < 0 ||
        !Number.isFinite(unitCost) ||
        unitCost < 0 ||
        !Number.isFinite(discount) ||
        discount < 0
      ) {
        return NextResponse.json(
          { error: `Data baris tidak valid untuk produk: ${String(productId ?? '')}` },
          { status: 400 }
        );
      }
      if (discount > qty * unitCost) {
        return NextResponse.json(
          { error: `Diskon item melebihi subtotal untuk produk: ${productId}` },
          { status: 400 }
        );
      }

      // Accept either a UUID (id) or a SKU string as productId.
      const product = UUID_RE.test(productId)
        ? productById.get(productId)
        : productBySku.get(productId);
      if (!product) {
        return NextResponse.json({ error: `Product not found: ${productId}` }, { status: 400 });
      }

      if (product.trackExpiry) {
        if (!item.expiryDate) {
          return NextResponse.json(
            { error: `Tanggal kedaluwarsa wajib untuk produk: ${productId}` },
            { status: 400 }
          );
        }
        if (!item.batchNumber?.trim()) {
          return NextResponse.json(
            { error: `Nomor batch wajib untuk produk: ${productId}` },
            { status: 400 }
          );
        }
      }
      if (item.expiryDate && Number.isNaN(new Date(item.expiryDate).getTime())) {
        return NextResponse.json(
          { error: `Tanggal kedaluwarsa tidak valid untuk produk: ${productId}` },
          { status: 400 }
        );
      }

      const baseUnitId = product.baseUnitId ?? product.unitId;
      if (!baseUnitId) {
        return NextResponse.json(
          { error: `Satuan dasar produk belum diatur: ${productId}` },
          { status: 400 }
        );
      }

      let factor = 1;
      if (unitId !== baseUnitId) {
        const conversionFactor = conversionFactorByKey.get(`${product.id}|${unitId}`);
        if (conversionFactor == null) {
          return NextResponse.json(
            { error: `Satuan tidak valid untuk produk: ${productId}` },
            { status: 400 }
          );
        }
        factor = conversionFactor;
      }

      const pricing = resolveBranchPricing(product, product.branchProducts?.[0]);
      resolved.push({
        item,
        productId: product.id,
        baseUnitId,
        factor,
        qty,
        bonusQty,
        unitCost,
        discount,
        autoUpdatePrice: pricing.autoUpdatePrice,
        margin: pricing.margin,
        fallbackPrice: pricing.basePrice,
        fallbackScheme: pricing.priceScheme,
      });
    }

    const costing = allocateReceiptCosts(
      resolved.map((line) => ({
        qty: line.qty,
        bonusQty: line.bonusQty,
        unitCost: line.unitCost,
        discount: line.discount,
        factor: line.factor,
      })),
      headerDiscount,
      freight,
    );

    if (headerDiscount > costing.grossNet) {
      return NextResponse.json(
        { error: 'Diskon faktur melebihi nilai pembelian' },
        { status: 400 }
      );
    }

    const createdBatches: string[] = [];
    let receiptId = '';
    let totalCogs = 0;

    await prisma.$transaction(async (prismaTx: Prisma.TransactionClient) => {
      const receipt = await prismaTx.goodsReceipt.create({
        data: {
          tenantId,
          branchId: receiptBranchId,
          supplierId,
          invoiceNumber,
          requestId,
          userId: auth.payload.userId ?? null,
          userName: auth.payload.userName ?? null,
          receivedDate,
          discountAmount: headerDiscount,
          freightCost: freight,
        },
      });
      receiptId = receipt.id;
      const pendingPriceChanges = new Map<string, { oldPrice: number; newPrice: number }>();

      for (let i = 0; i < resolved.length; i++) {
        const line = resolved[i];
        const cost = costing.lines[i];

        const batch = await prismaTx.inventoryBatch.create({
          data: {
            tenantId,
            branchId: receiptBranchId,
            productId: line.productId,
            receiptId: receipt.id,
            batchNumber: line.item.batchNumber ?? null,
            receivedDate,
            expiryDate: line.item.expiryDate ? new Date(line.item.expiryDate) : null,
            unitCost: cost.baseUnitCost,
            initialQty: cost.baseQty,
            currentQty: cost.baseQty,
            bonusQty: line.bonusQty * line.factor,
            discountAmount: line.discount,
          },
        });

        createdBatches.push(batch.id);
        totalCogs += cost.baseQty * cost.baseUnitCost;

        await recordMovement(prismaTx, {
          tenantId,
          branchId: receiptBranchId,
          productId: line.productId,
          batchId: batch.id,
          batchNumber: line.item.batchNumber ?? null,
          type: 'in',
          qtyDelta: cost.baseQty,
          unitCost: cost.baseUnitCost,
          referenceType: 'inbound',
          referenceId: receipt.id,
          referenceNumber: invoiceNumber,
          createdAt: receivedDate,
        });

        // iPos-style: purchasing updates COGS for this branch only. When the item
        // opts in, its branch selling price is recalculated from the branch margin.
        const updatedPrice = line.autoUpdatePrice
          ? sellingPriceFromMargin(cost.baseUnitCost, line.margin)
          : undefined;
        let currentBranchPrice: number | null = null;
        if (updatedPrice !== undefined) {
          const currentBranch = await prismaTx.productBranch.findUnique({
            where: {
              tenantId_branchId_productId: {
                tenantId,
                branchId: receiptBranchId,
                productId: line.productId,
              },
            },
            select: { basePrice: true },
          });
          const firstTracked = pendingPriceChanges.get(line.productId);
          currentBranchPrice = currentBranch
            ? Number(currentBranch.basePrice)
            : Number(line.fallbackPrice);
          pendingPriceChanges.set(line.productId, {
            oldPrice: firstTracked ? firstTracked.oldPrice : currentBranchPrice,
            newPrice: updatedPrice,
          });
        }
        await prismaTx.productBranch.upsert({
          where: {
            tenantId_branchId_productId: {
              tenantId,
              branchId: receiptBranchId,
              productId: line.productId,
            },
          },
          update: {
            baseCost: cost.baseUnitCost,
            ...(updatedPrice !== undefined ? { basePrice: updatedPrice } : {}),
          },
          create: {
            tenantId,
            branchId: receiptBranchId,
            productId: line.productId,
            baseCost: cost.baseUnitCost,
            basePrice: updatedPrice ?? line.fallbackPrice,
            priceScheme: line.fallbackScheme,
            margin: line.margin,
            autoUpdatePrice: line.autoUpdatePrice,
          },
        });
      }
      for (const [productId, change] of pendingPriceChanges) {
        await recordPriceChange(prismaTx, {
          tenantId,
          branchId: receiptBranchId,
          productId,
          oldPrice: change.oldPrice,
          newPrice: change.newPrice,
          source: 'inbound',
          referenceId: receiptId,
          referenceLabel: invoiceNumber,
          changedBy: auth.payload.userName ?? null,
        });
      }
    });

    return NextResponse.json(
      {
        success: true,
        receiptId,
        invoiceNumber,
        batchesCreated: createdBatches.length,
        batchIds: createdBatches,
        totalCogs: roundMoney(totalCogs),
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    if (replayContext) {
      const existing = await prisma.goodsReceipt.findUnique({
        where: { tenantId_requestId: { tenantId: replayContext.tenantId, requestId: replayContext.requestId } },
        select: {
          id: true,
          invoiceNumber: true,
          batches: { select: { id: true, initialQty: true, unitCost: true } },
        },
      });
      if (existing) {
        return NextResponse.json(summarizeReceipt(existing, true), { status: 200 });
      }
    }
    if (isDuplicateInvoiceConflict(error)) {
      return NextResponse.json(
        {
          error: `Faktur ${replayContext?.invoiceNumber ?? ''} sudah pernah diterima di cabang ini`,
          code: 'DUPLICATE_INVOICE',
        },
        { status: 409 },
      );
    }
    if (isRequestIdConflict(error)) {
      return NextResponse.json(
        { error: 'Permintaan duplikat sedang diproses. Coba lagi.' },
        { status: 409 },
      );
    }
    logError('[POST /api/inbound]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
