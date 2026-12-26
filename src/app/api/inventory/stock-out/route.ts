export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import {
  STOCK_OUT_REASON_LABELS,
  stockOutPayloadSchema,
} from '@/features/inventory/stockOut';
import { dateFromInput, makeDocNumber, isDocumentBeforeReceipt } from '@/features/inventory/documents';
import { recordMovement } from '@/features/inventory/movements';
import { isRequestIdConflict } from '@/features/inventory/idempotency';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';

interface LockedBatch {
  id: string;
  productId: string;
  currentQty: number;
  unitCost: string;
  batchNumber: string | null;
  expiryDate: Date | null;
  receivedDate: Date;
}

class StockOutError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// GET /api/inventory/stock-out — recent write-offs for this branch.
export async function GET(request: NextRequest) {
  const auth = await authenticateRole(request, ['admin']);
  if (!auth.ok) return auth.response;
  const tenantId = request.headers.get('x-tenant-id');
  const branchId = request.headers.get('x-branch-id');
  if (!tenantId || !branchId) {
    return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
  }

  try {
    const { page, limit, skip } = parsePagination(request.nextUrl.searchParams);
    const where = { tenantId, branchId };
    const [total, docs] = await Promise.all([
      prisma.stockOut.count({ where }),
      prisma.stockOut.findMany({
        where,
        orderBy: { outDate: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          documentNumber: true,
          outDate: true,
          userName: true,
          reason: true,
          notes: true,
          supplierName: true,
          totalCost: true,
          status: true,
          voidedAt: true,
          voidedBy: true,
          voidReason: true,
          items: { select: { qty: true } },
        },
      }),
    ]);

    return NextResponse.json({
      data: docs.map((doc) => ({
        id: doc.id,
        documentNumber: doc.documentNumber,
        outDate: doc.outDate,
        userName: doc.userName,
        reason: doc.reason,
        notes: doc.notes,
        supplierName: doc.supplierName,
        totalCost: Number(doc.totalCost),
        status: doc.status,
        voidedAt: doc.voidedAt,
        voidedBy: doc.voidedBy,
        voidReason: doc.voidReason,
        rows: doc.items.length,
        totalQty: doc.items.reduce((sum, item) => sum + item.qty, 0),
      })),
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/inventory/stock-out]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/inventory/stock-out
// Body: { outDate?, reason, notes?, rows: [{ batchId, qty, note? }] }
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

  const parsed = stockOutPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Data barang keluar tidak valid' },
      { status: 400 },
    );
  }

  const { rows, reason, notes, outDate, supplierId, requestId } = parsed.data;
  const occurredAt = outDate ? dateFromInput(outDate) : new Date();
  const documentNumber = makeDocNumber('OUT', occurredAt, randomUUID().slice(0, 6));
  const batchIds = rows.map((row) => row.batchId);

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const replay = await tx.stockOut.findUnique({
          where: { tenantId_requestId: { tenantId, requestId } },
          select: { documentNumber: true, items: { select: { qty: true } } },
        });
        if (replay) {
          return {
            documentNumber: replay.documentNumber,
            totalQty: replay.items.reduce((sum, item) => sum + item.qty, 0),
            rows: replay.items.length,
            replayed: true,
          };
        }

        const locked = await tx.$queryRaw<LockedBatch[]>`
          SELECT id, "productId", "currentQty", "unitCost", "batchNumber", "expiryDate", "receivedDate"
          FROM inventory_batches
          WHERE "tenantId" = ${tenantId}::uuid
            AND "branchId" = ${branchId}::uuid
            AND "deletedAt" IS NULL
            AND id IN (${Prisma.join(batchIds.map((id) => Prisma.sql`${id}::uuid`))})
          ORDER BY id
          FOR UPDATE
        `;
        const batchById = new Map(locked.map((batch) => [batch.id, batch]));

        const productIds = Array.from(new Set(locked.map((batch) => batch.productId)));
        const products = await tx.product.findMany({
          where: { id: { in: productIds }, tenantId },
          select: { id: true, name: true, sku: true },
        });
        const productById = new Map(products.map((product) => [product.id, product]));

        let supplier: { id: string; name: string } | null = null;
        if (supplierId) {
          supplier = await tx.supplier.findFirst({
            where: { id: supplierId, tenantId, deletedAt: null },
            select: { id: true, name: true },
          });
          if (!supplier) {
            throw new StockOutError(400, 'Supplier tidak ditemukan');
          }
        }
        if (reason === 'return_supplier' && !supplier) {
          throw new StockOutError(400, 'Supplier wajib dipilih untuk retur supplier');
        }

        const conflicts: Array<{
          batchId: string;
          productName: string;
          batchNumber: string | null;
          requestedQty: number;
          availableQty: number;
        }> = [];

        for (const row of rows) {
          const batch = batchById.get(row.batchId);
          if (!batch) {
            throw new StockOutError(400, 'Batch tidak ditemukan di cabang ini');
          }
          if (isDocumentBeforeReceipt(occurredAt, batch.receivedDate)) {
            const product = productById.get(batch.productId);
            throw new StockOutError(
              409,
              `Tanggal barang keluar sebelum batch ${product?.name ?? batch.productId} diterima`,
            );
          }
          if (row.qty > batch.currentQty) {
            conflicts.push({
              batchId: batch.id,
              productName: productById.get(batch.productId)?.name ?? batch.productId,
              batchNumber: batch.batchNumber,
              requestedQty: row.qty,
              availableQty: batch.currentQty,
            });
          }
        }

        if (conflicts.length > 0) {
          throw new StockOutError(
            409,
            'Qty barang keluar melebihi stok batch. Muat ulang data lalu coba lagi.',
            conflicts,
          );
        }

        const totalCost = rows.reduce(
          (sum, row) => sum + row.qty * Number(batchById.get(row.batchId)?.unitCost ?? 0),
          0,
        );
        const doc = await tx.stockOut.create({
          data: {
            tenantId,
            branchId,
            userId: auth.payload.userId ?? null,
            userName: auth.payload.userName ?? null,
            documentNumber,
            requestId,
            outDate: occurredAt,
            reason,
            supplierId: supplier?.id ?? null,
            supplierName: supplier?.name ?? null,
            totalCost,
            notes: notes ?? null,
          },
          select: { id: true },
        });

        if (reason === 'return_supplier' && supplier) {
          await tx.supplierCredit.create({
            data: {
              tenantId,
              branchId,
              supplierId: supplier.id,
              supplierName: supplier.name,
              stockOutId: doc.id,
              documentNumber: `CN-${documentNumber}`,
              creditDate: occurredAt,
              totalCost,
              notes: notes ?? null,
            },
          });
        }

        const reasonLabel = STOCK_OUT_REASON_LABELS[reason];
        let totalQty = 0;

        for (const row of rows) {
          const batch = batchById.get(row.batchId)!;
          const product = productById.get(batch.productId);
          if (!product) {
            throw new StockOutError(400, 'Produk batch tidak ditemukan');
          }

          await tx.inventoryBatch.update({
            where: { id: batch.id },
            data: { currentQty: batch.currentQty - row.qty },
          });

          await tx.stockOutItem.create({
            data: {
              stockOutId: doc.id,
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              batchId: batch.id,
              batchNumber: batch.batchNumber,
              expiryDate: batch.expiryDate,
              qty: row.qty,
              unitCost: batch.unitCost,
              note: row.note ?? null,
            },
          });

          await recordMovement(tx, {
            tenantId,
            branchId,
            productId: product.id,
            batchId: batch.id,
            batchNumber: batch.batchNumber,
            type: 'stock_out',
            qtyDelta: -row.qty,
            unitCost: Number(batch.unitCost),
            referenceType: 'stock_out',
            referenceId: doc.id,
            referenceNumber: documentNumber,
            note: row.note ?? reasonLabel,
            userName: auth.payload.userName ?? null,
            createdAt: occurredAt,
          });

          totalQty += row.qty;
        }

        return { documentNumber, totalQty, rows: rows.length };
      },
      { maxWait: 5_000, timeout: 30_000 },
    );

    return NextResponse.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (isRequestIdConflict(error)) {
      const replay = await prisma.stockOut.findUnique({
        where: { tenantId_requestId: { tenantId, requestId } },
        select: { documentNumber: true, items: { select: { qty: true } } },
      });
      if (replay) {
        return NextResponse.json({
          documentNumber: replay.documentNumber,
          totalQty: replay.items.reduce((sum, item) => sum + item.qty, 0),
          rows: replay.items.length,
          replayed: true,
        });
      }
    }
    if (error instanceof StockOutError) {
      return NextResponse.json(
        { error: error.message, conflicts: error.details },
        { status: error.status },
      );
    }
    logError('[POST /api/inventory/stock-out]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
