export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { stockTransferPayloadSchema } from '@/features/inventory/transfer';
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

class TransferError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// GET /api/inventory/transfer — recent transfers touching this branch.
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
    const where = { tenantId, OR: [{ branchId }, { toBranchId: branchId }] };
    const [total, docs] = await Promise.all([
      prisma.stockTransfer.count({ where }),
      prisma.stockTransfer.findMany({
        where,
        orderBy: { transferDate: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          documentNumber: true,
          transferDate: true,
          branchId: true,
          toBranchId: true,
          userName: true,
          notes: true,
          status: true,
          voidedAt: true,
          voidedBy: true,
          voidReason: true,
          branch: { select: { name: true } },
          toBranch: { select: { name: true } },
          items: { select: { qty: true } },
        },
      }),
    ]);

    return NextResponse.json({
      data: docs.map((doc) => ({
        id: doc.id,
        documentNumber: doc.documentNumber,
        transferDate: doc.transferDate,
        fromName: doc.branch.name,
        toName: doc.toBranch.name,
        direction: doc.branchId === branchId ? 'out' : 'in',
        userName: doc.userName,
        notes: doc.notes,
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
    logError('[GET /api/inventory/transfer]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/inventory/transfer
// Body: { toBranchId, transferDate?, notes?, rows: [{ batchId, qty }] }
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
  const parsed = stockTransferPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Data transfer tidak valid' },
      { status: 400 },
    );
  }

  const { toBranchId, transferDate, notes, rows, requestId } = parsed.data;
  if (auth.payload.role !== 'owner') {
    return NextResponse.json(
      { error: 'Transfer antar cabang hanya dapat dilakukan owner' },
      { status: 403 },
    );
  }
  if (toBranchId === branchId) {
    return NextResponse.json({ error: 'Cabang tujuan harus berbeda' }, { status: 400 });
  }

  const occurredAt = transferDate ? dateFromInput(transferDate) : new Date();
  const documentNumber = makeDocNumber('TRF', occurredAt, randomUUID().slice(0, 6));
  const batchIds = rows.map((row) => row.batchId);

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const replay = await tx.stockTransfer.findUnique({
          where: { tenantId_requestId: { tenantId, requestId } },
          select: {
            documentNumber: true,
            toBranch: { select: { name: true } },
            items: { select: { qty: true } },
          },
        });
        if (replay) {
          return {
            documentNumber: replay.documentNumber,
            totalQty: replay.items.reduce((sum, item) => sum + item.qty, 0),
            rows: replay.items.length,
            toBranch: replay.toBranch.name,
            replayed: true,
          };
        }

        const destination = await tx.branch.findFirst({
          where: { id: toBranchId, tenantId, deletedAt: null },
          select: { id: true, name: true },
        });
        if (!destination) {
          throw new TransferError(400, 'Cabang tujuan tidak ditemukan');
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

        const conflicts: Array<{
          batchId: string;
          productName: string;
          batchNumber: string | null;
          requestedQty: number;
          availableQty: number;
        }> = [];

        for (const row of rows) {
          const batch = batchById.get(row.batchId);
          if (!batch) throw new TransferError(400, 'Batch tidak ditemukan di cabang ini');
          if (isDocumentBeforeReceipt(occurredAt, batch.receivedDate)) {
            const product = productById.get(batch.productId);
            throw new TransferError(
              409,
              `Tanggal transfer sebelum batch ${product?.name ?? batch.productId} diterima`,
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
          throw new TransferError(
            409,
            'Qty transfer melebihi stok batch. Muat ulang data lalu coba lagi.',
            conflicts,
          );
        }

        const doc = await tx.stockTransfer.create({
          data: {
            tenantId,
            branchId,
            toBranchId,
            userId: auth.payload.userId ?? null,
            userName: auth.payload.userName ?? null,
            documentNumber,
            requestId,
            transferDate: occurredAt,
            notes: notes ?? null,
          },
          select: { id: true },
        });

        let totalQty = 0;
        for (const row of rows) {
          const batch = batchById.get(row.batchId)!;
          const product = productById.get(batch.productId);
          if (!product) throw new TransferError(400, 'Produk batch tidak ditemukan');

          await tx.inventoryBatch.update({
            where: { id: batch.id },
            data: { currentQty: batch.currentQty - row.qty },
          });

          const destinationBatch = await tx.inventoryBatch.create({
            data: {
              tenantId,
              branchId: toBranchId,
              productId: product.id,
              batchNumber: batch.batchNumber,
              receivedDate: occurredAt,
              expiryDate: batch.expiryDate,
              unitCost: batch.unitCost,
              initialQty: row.qty,
              currentQty: row.qty,
            },
            select: { id: true },
          });

          await tx.stockTransferItem.create({
            data: {
              transferId: doc.id,
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              sourceBatchId: batch.id,
              destinationBatchId: destinationBatch.id,
              batchNumber: batch.batchNumber,
              expiryDate: batch.expiryDate,
              qty: row.qty,
              unitCost: batch.unitCost,
            },
          });

          await recordMovement(tx, {
            tenantId,
            branchId,
            productId: product.id,
            batchId: batch.id,
            batchNumber: batch.batchNumber,
            type: 'transfer_out',
            qtyDelta: -row.qty,
            unitCost: Number(batch.unitCost),
            referenceType: 'transfer',
            referenceId: doc.id,
            referenceNumber: documentNumber,
            note: `Transfer ke ${destination.name}`,
            userName: auth.payload.userName ?? null,
            createdAt: occurredAt,
          });
          await recordMovement(tx, {
            tenantId,
            branchId: toBranchId,
            productId: product.id,
            batchId: destinationBatch.id,
            batchNumber: batch.batchNumber,
            type: 'transfer_in',
            qtyDelta: row.qty,
            unitCost: Number(batch.unitCost),
            referenceType: 'transfer',
            referenceId: doc.id,
            referenceNumber: documentNumber,
            note: `Transfer dari cabang asal`,
            userName: auth.payload.userName ?? null,
            createdAt: occurredAt,
          });

          totalQty += row.qty;
        }

        return { documentNumber, totalQty, rows: rows.length, toBranch: destination.name };
      },
      { maxWait: 5_000, timeout: 30_000 },
    );

    return NextResponse.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (isRequestIdConflict(error)) {
      const replay = await prisma.stockTransfer.findUnique({
        where: { tenantId_requestId: { tenantId, requestId } },
        select: {
          documentNumber: true,
          toBranch: { select: { name: true } },
          items: { select: { qty: true } },
        },
      });
      if (replay) {
        return NextResponse.json({
          documentNumber: replay.documentNumber,
          totalQty: replay.items.reduce((sum, item) => sum + item.qty, 0),
          rows: replay.items.length,
          toBranch: replay.toBranch.name,
          replayed: true,
        });
      }
    }
    if (error instanceof TransferError) {
      return NextResponse.json(
        { error: error.message, conflicts: error.details },
        { status: error.status },
      );
    }
    logError('[POST /api/inventory/transfer]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
