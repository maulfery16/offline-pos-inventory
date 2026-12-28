export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { ITEM_TYPE } from '@/shared/constants/itemType';
import {
  countedAtFromDate,
  makeDocumentNumber,
  stockCountPayloadSchema,
  STOCK_COUNT_REASON_LABELS,
} from '@/features/inventory/stockCount';
import { isDocumentBeforeReceipt } from '@/features/inventory/documents';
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

class StockCountError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// GET /api/inventory/stock-count — recent posted counts for this branch.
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
    const [total, stockCounts] = await Promise.all([
      prisma.stockCount.count({ where: { tenantId, branchId } }),
      prisma.stockCount.findMany({
        where: { tenantId, branchId },
        orderBy: { countedAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          documentNumber: true,
          countedAt: true,
          userName: true,
          notes: true,
          status: true,
          voidedAt: true,
          voidedBy: true,
          voidReason: true,
          items: { select: { delta: true } },
        },
      }),
    ]);

    return NextResponse.json({
      data: stockCounts.map((stockCount) => ({
        id: stockCount.id,
        documentNumber: stockCount.documentNumber,
        countedAt: stockCount.countedAt,
        userName: stockCount.userName,
        notes: stockCount.notes,
        status: stockCount.status,
        voidedAt: stockCount.voidedAt,
        voidedBy: stockCount.voidedBy,
        voidReason: stockCount.voidReason,
        countedRows: stockCount.items.length,
        adjustedRows: stockCount.items.filter((item) => item.delta !== 0).length,
        totalDelta: stockCount.items.reduce((sum, item) => sum + item.delta, 0),
      })),
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/inventory/stock-count]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/inventory/stock-count
// Body: { countedDate?, notes?, rows: [{ productId, batchId, systemQty, physicalQty, reason?, note? }] }
//
// Posts a per-batch physical count. Existing batches are locked and checked
// against the qty the counter saw, so a sale that happened mid-count cannot be
// swallowed by a stale stock count. A batch found without a system record is added
// only when the counter enters a positive qty.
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

  const parsed = stockCountPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Data opname tidak valid' },
      { status: 400 },
    );
  }

  const { rows, notes, countedDate, requestId } = parsed.data;
  const countedAt = countedDate ? countedAtFromDate(countedDate) : new Date();
  const documentNumber = makeDocumentNumber(countedAt, randomUUID().slice(0, 6));

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const replay = await tx.stockCount.findUnique({
          where: { tenantId_requestId: { tenantId, requestId } },
          select: { documentNumber: true, items: { select: { delta: true } } },
        });
        if (replay) {
          return {
            documentNumber: replay.documentNumber,
            adjusted: replay.items.filter((item) => item.delta !== 0).length,
            totalDelta: replay.items.reduce((sum, item) => sum + item.delta, 0),
            replayed: true,
          };
        }

        const productIds = Array.from(new Set(rows.map((row) => row.productId)));
        const products = await tx.product.findMany({
          where: { id: { in: productIds }, tenantId, deletedAt: null },
          select: {
            id: true,
            name: true,
            sku: true,
            baseCost: true,
            itemType: true,
            branchProducts: {
              where: { branchId },
              take: 1,
              select: { baseCost: true },
            },
          },
        });
        const productById = new Map(products.map((product) => [product.id, product]));

        for (const row of rows) {
          const product = productById.get(row.productId);
          if (!product) {
            throw new StockCountError(400, 'Produk tidak ditemukan');
          }
          if (product.itemType === ITEM_TYPE.SRV || product.itemType === ITEM_TYPE.NON_INV) {
            throw new StockCountError(400, `Produk ${product.name} bukan barang berstok`);
          }
        }

        const batchIds = Array.from(
          new Set(rows.flatMap((row) => (row.batchId ? [row.batchId] : []))),
        );
        const lockedBatches = batchIds.length
          ? await tx.$queryRaw<LockedBatch[]>`
              SELECT id, "productId", "currentQty", "unitCost", "batchNumber", "expiryDate", "receivedDate"
              FROM inventory_batches
              WHERE "tenantId" = ${tenantId}::uuid
                AND "branchId" = ${branchId}::uuid
                AND "deletedAt" IS NULL
                AND id IN (${Prisma.join(batchIds.map((id) => Prisma.sql`${id}::uuid`))})
              ORDER BY id
              FOR UPDATE
            `
          : [];
        const batchById = new Map(lockedBatches.map((batch) => [batch.id, batch]));

        const conflicts: Array<{
          batchId: string;
          productName: string;
          sku: string;
          batchNumber: string | null;
          expectedQty: number;
          actualQty: number;
        }> = [];

        for (const row of rows) {
          if (!row.batchId) continue;
          const batch = batchById.get(row.batchId);
          if (!batch) {
            throw new StockCountError(400, 'Batch tidak ditemukan di cabang ini');
          }
          if (batch.productId !== row.productId) {
            throw new StockCountError(400, 'Batch tidak cocok dengan produk yang dihitung');
          }
          if (isDocumentBeforeReceipt(countedAt, batch.receivedDate)) {
            const product = productById.get(row.productId);
            throw new StockCountError(
              409,
              `Tanggal hitung sebelum batch ${product?.name ?? row.productId} diterima`,
            );
          }
          const actualQty = Number(batch.currentQty);
          if (actualQty !== row.systemQty) {
            const product = productById.get(row.productId);
            conflicts.push({
              batchId: batch.id,
              productName: product?.name ?? row.productId,
              sku: product?.sku ?? '',
              batchNumber: batch.batchNumber,
              expectedQty: row.systemQty,
              actualQty,
            });
          }
        }

        if (conflicts.length > 0) {
          throw new StockCountError(
            409,
            'Stok berubah sejak dihitung. Muat ulang data lalu hitung ulang.',
            conflicts,
          );
        }

        const stockCount = await tx.stockCount.create({
          data: {
            tenantId,
            branchId,
            userId: auth.payload.userId ?? null,
            userName: auth.payload.userName ?? null,
            documentNumber,
            requestId,
            countedAt: countedAt,
            notes: notes ?? null,
          },
          select: { id: true },
        });

        const itemData: Prisma.StockCountItemCreateManyInput[] = [];

        for (const row of rows) {
          const product = productById.get(row.productId)!;
          const batch = row.batchId ? batchById.get(row.batchId) : null;
          const delta = row.physicalQty - row.systemQty;

          if (batch) {
            if (delta !== 0) {
              await tx.inventoryBatch.update({
                where: { id: batch.id },
                data: { currentQty: row.physicalQty },
              });
              await recordMovement(tx, {
                tenantId,
                branchId,
                productId: product.id,
                batchId: batch.id,
                batchNumber: batch.batchNumber,
                type: 'opname',
                qtyDelta: delta,
                unitCost: Number(batch.unitCost),
                referenceType: 'opname',
                referenceId: stockCount.id,
                referenceNumber: documentNumber,
                note: row.note ?? (row.reason ? STOCK_COUNT_REASON_LABELS[row.reason] : null),
                userName: auth.payload.userName ?? null,
                createdAt: countedAt,
              });
            }
            itemData.push({
              stockCountId: stockCount.id,
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              batchId: batch.id,
              batchNumber: batch.batchNumber,
              expiryDate: batch.expiryDate,
              systemQty: row.systemQty,
              physicalQty: row.physicalQty,
              delta,
              reason: delta !== 0 ? (row.reason ?? null) : null,
              note: row.note ?? null,
              createdBatch: false,
            });
            continue;
          }

          // No system batch: only a positive find creates stock. A zero find is
          // not a batch, so it is not written.
          if (row.physicalQty === 0) continue;
          const branchBaseCost = Number(
            product.branchProducts?.[0]?.baseCost ?? product.baseCost,
          );

          const created = await tx.inventoryBatch.create({
            data: {
              tenantId,
              branchId,
              productId: product.id,
              batchNumber: row.batchNumber?.trim() || `OPN-${documentNumber}`,
              receivedDate: countedAt,
              expiryDate: row.expiryDate ? new Date(`${row.expiryDate}T00:00:00.000Z`) : null,
              unitCost: branchBaseCost,
              initialQty: 0,
              currentQty: row.physicalQty,
            },
            select: { id: true, batchNumber: true, expiryDate: true },
          });

          await recordMovement(tx, {
            tenantId,
            branchId,
            productId: product.id,
            batchId: created.id,
            batchNumber: created.batchNumber,
            type: 'opname',
            qtyDelta: row.physicalQty,
            unitCost: branchBaseCost,
            referenceType: 'opname',
            referenceId: stockCount.id,
            referenceNumber: documentNumber,
            note: row.note ?? (row.reason ? STOCK_COUNT_REASON_LABELS[row.reason] : null),
            userName: auth.payload.userName ?? null,
            createdAt: countedAt,
          });

          itemData.push({
            stockCountId: stockCount.id,
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            batchId: created.id,
            batchNumber: created.batchNumber,
            expiryDate: created.expiryDate,
            systemQty: 0,
            physicalQty: row.physicalQty,
            delta: row.physicalQty,
            reason: row.reason ?? null,
            note: row.note ?? null,
            createdBatch: true,
          });
        }

        await tx.stockCountItem.createMany({ data: itemData });

        return {
          documentNumber,
          adjusted: itemData.filter((item) => item.delta !== 0).length,
          totalDelta: itemData.reduce((sum, item) => sum + item.delta, 0),
        };
      },
      { maxWait: 5_000, timeout: 60_000 },
    );

    return NextResponse.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (isRequestIdConflict(error)) {
      const replay = await prisma.stockCount.findUnique({
        where: { tenantId_requestId: { tenantId, requestId } },
        select: { documentNumber: true, items: { select: { delta: true } } },
      });
      if (replay) {
        return NextResponse.json({
          documentNumber: replay.documentNumber,
          adjusted: replay.items.filter((item) => item.delta !== 0).length,
          totalDelta: replay.items.reduce((sum, item) => sum + item.delta, 0),
          replayed: true,
        });
      }
    }
    if (error instanceof StockCountError) {
      return NextResponse.json(
        { error: error.message, conflicts: error.details },
        { status: error.status },
      );
    }
    logError('[POST /api/inventory/stock-count]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
