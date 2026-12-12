export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import type { Prisma } from '@prisma/client';


import { requireRole } from '@/core/auth/requireRole';
interface InboundItem {
  productId: string;
  qty: number;
  unitCost: number;
  batchNumber?: string;
  expiryDate?: string;
  sellingPrice: number;
}

interface InboundBody {
  supplierId: string;
  invoiceNumber: string;
  items: InboundItem[];
  /** Branch receiving the goods. Defaults to the device's branch. */
  branchId?: string;
  /** Receipt date (YYYY-MM-DD or ISO). Defaults to now. */
  receivedDate?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /api/inbound
export async function POST(request: NextRequest) {
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const jwtBranchId = request.headers.get('x-branch-id');

    if (!tenantId || !jwtBranchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const body: InboundBody = await request.json();
    const {
      invoiceNumber,
      items,
      branchId: requestedBranchId,
      receivedDate: receivedDateRaw,
      supplierId,
    } = body;

    if (!invoiceNumber || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: 'Missing required fields: invoiceNumber, items' },
        { status: 400 }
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

    let totalHPP = 0;
    const createdBatches: string[] = [];
    let receiptId = '';

    await prisma.$transaction(async (prismaTx: Prisma.TransactionClient) => {
      const receipt = await prismaTx.goodsReceipt.create({
        data: {
          tenantId,
          branchId: receiptBranchId,
          supplierId,
          invoiceNumber,
          receivedDate,
        },
      });
      receiptId = receipt.id;

      for (const item of items) {
        const {
          productId,
          batchNumber,
          expiryDate,
        } = item;
        const qty = Number(item.qty);
        const unitCost = Number(item.unitCost);
        const sellingPrice = Number(item.sellingPrice);

        if (!productId || qty <= 0 || unitCost < 0 || sellingPrice < 0) {
          throw new Error(`Invalid item data for productId: ${productId}`);
        }

        // Accept either a UUID (id) or a SKU string as productId
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId);
        const product = await prismaTx.product.findFirst({
          where: isUuid
            ? { id: productId, tenantId, deletedAt: null }
            : { sku: productId, tenantId, deletedAt: null },
        });
        if (!product) {
          throw new Error(`Product not found: ${productId}`);
        }

        const resolvedProductId = product.id;

        // Create inventory batch
        const batch = await prismaTx.inventoryBatch.create({
          data: {
            tenantId,
            branchId: receiptBranchId,
            productId: resolvedProductId,
            receiptId: receipt.id,
            batchNumber: batchNumber ?? null,
            receivedDate,
            expiryDate: expiryDate ? new Date(expiryDate) : null,
            unitCost,
            initialQty: qty,
            currentQty: qty,
          },
        });

        createdBatches.push(batch.id);
        totalHPP += qty * unitCost;

        // Update product's selling price if changed — basePrice adalah sumber harga kasir
        if (
          Number(product.defaultPrice) !== sellingPrice ||
          Number(product.basePrice) !== sellingPrice
        ) {
          await prismaTx.product.update({
            where: { id: resolvedProductId },
            data: { defaultPrice: sellingPrice, basePrice: sellingPrice },
          });
        }
      }
    });

    return NextResponse.json(
      {
        success: true,
        receiptId,
        invoiceNumber,
        batchesCreated: createdBatches.length,
        batchIds: createdBatches,
        totalHPP,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal server error';
    console.error('[POST /api/inbound]', error);
    const isClientError = message.includes('not found') || message.includes('Invalid item');
    return NextResponse.json(
      { error: message },
      { status: isClientError ? 400 : 500 }
    );
  }
}
