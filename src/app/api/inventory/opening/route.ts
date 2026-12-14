export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { openingStockPayloadSchema } from '@/features/inventory/openingStock';
import { dateFromInput, makeDocNumber } from '@/features/inventory/documents';
import { recordMovement } from '@/features/inventory/movements';
import { ITEM_TYPE } from '@/shared/constants/itemType';

class OpeningError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// GET /api/inventory/opening — recent opening-stock documents.
export async function GET(request: NextRequest) {
  const auth = await authenticateRole(request, ['admin']);
  if (!auth.ok) return auth.response;
  const tenantId = request.headers.get('x-tenant-id');
  const branchId = request.headers.get('x-branch-id');
  if (!tenantId || !branchId) {
    return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
  }

  try {
    const docs = await prisma.openingStock.findMany({
      where: { tenantId, branchId },
      orderBy: { stockDate: 'desc' },
      take: 20,
      select: {
        id: true,
        documentNumber: true,
        stockDate: true,
        userName: true,
        notes: true,
        items: { select: { qty: true, unitCost: true } },
      },
    });

    return NextResponse.json(
      docs.map((doc) => ({
        id: doc.id,
        documentNumber: doc.documentNumber,
        stockDate: doc.stockDate,
        userName: doc.userName,
        notes: doc.notes,
        rows: doc.items.length,
        totalQty: doc.items.reduce((sum, item) => sum + item.qty, 0),
        totalCost: doc.items.reduce((sum, item) => sum + item.qty * Number(item.unitCost), 0),
      })),
    );
  } catch (error) {
    console.error('[GET /api/inventory/opening]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/inventory/opening
// Body: { stockDate?, notes?, rows: [{ productId, qty, unitCost, batchNumber?, expiryDate?, note? }] }
export async function POST(request: NextRequest) {
  const auth = await authenticateRole(request, ['admin']);
  if (!auth.ok) return auth.response;
  const tenantId = request.headers.get('x-tenant-id');
  const branchId = request.headers.get('x-branch-id');
  if (!tenantId || !branchId) {
    return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
  }
  const parsed = openingStockPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Data saldo awal tidak valid' },
      { status: 400 },
    );
  }

  const { stockDate, notes, rows } = parsed.data;
  const occurredAt = stockDate ? dateFromInput(stockDate) : new Date();
  const documentNumber = makeDocNumber('SA', occurredAt, randomUUID().slice(0, 6));

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const productIds = Array.from(new Set(rows.map((row) => row.productId)));
        const products = await tx.product.findMany({
          where: { id: { in: productIds }, tenantId, deletedAt: null },
          select: { id: true, name: true, sku: true, itemType: true, trackExpiry: true },
        });
        const productById = new Map(products.map((product) => [product.id, product]));

        for (const row of rows) {
          const product = productById.get(row.productId);
          if (!product) throw new OpeningError(400, 'Produk tidak ditemukan');
          if (product.itemType === ITEM_TYPE.SRV || product.itemType === ITEM_TYPE.NON_INV) {
            throw new OpeningError(400, `Produk ${product.name} bukan barang berstok`);
          }
          if (product.trackExpiry && (!row.batchNumber?.trim() || !row.expiryDate)) {
            throw new OpeningError(400, `Batch dan kedaluwarsa wajib untuk ${product.name}`);
          }
        }

        const doc = await tx.openingStock.create({
          data: {
            tenantId,
            branchId,
            userId: auth.payload.userId ?? null,
            userName: auth.payload.userName ?? null,
            documentNumber,
            stockDate: occurredAt,
            notes: notes ?? null,
          },
          select: { id: true },
        });

        let totalQty = 0;
        let totalCost = 0;
        for (const row of rows) {
          const product = productById.get(row.productId)!;
          const batchNumber = row.batchNumber?.trim() || `SA-${documentNumber}`;
          const expiryDate = row.expiryDate ? new Date(`${row.expiryDate}T00:00:00.000Z`) : null;

          const batch = await tx.inventoryBatch.create({
            data: {
              tenantId,
              branchId,
              productId: product.id,
              batchNumber,
              receivedDate: occurredAt,
              expiryDate,
              unitCost: row.unitCost,
              initialQty: row.qty,
              currentQty: row.qty,
            },
            select: { id: true },
          });

          await tx.openingStockItem.create({
            data: {
              openingStockId: doc.id,
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              batchId: batch.id,
              batchNumber,
              expiryDate,
              qty: row.qty,
              unitCost: row.unitCost,
              note: row.note ?? null,
            },
          });

          await recordMovement(tx, {
            tenantId,
            branchId,
            productId: product.id,
            batchId: batch.id,
            batchNumber,
            type: 'opening',
            qtyDelta: row.qty,
            unitCost: row.unitCost,
            referenceType: 'opening',
            referenceId: doc.id,
            referenceNumber: documentNumber,
            note: row.note ?? 'Saldo awal',
            userName: auth.payload.userName ?? null,
            createdAt: occurredAt,
          });

          totalQty += row.qty;
          totalCost += row.qty * row.unitCost;
        }

        return { documentNumber, totalQty, totalCost, rows: rows.length };
      },
      { maxWait: 5_000, timeout: 30_000 },
    );

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof OpeningError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[POST /api/inventory/opening]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
