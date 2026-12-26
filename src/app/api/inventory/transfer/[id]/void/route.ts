export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { recordMovement } from '@/features/inventory/movements';
import { voidReasonSchema } from '@/features/inventory/documents';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface LockedBatch {
  id: string;
  branchId: string;
  currentQty: number;
  unitCost: string;
}

class VoidError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// POST /api/inventory/transfer/[id]/void
// Reverses a transfer while the destination still holds the moved qty.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const auth = await authenticateRole(request, ['admin']);
  if (!auth.ok) return auth.response;
  const tenantId = request.headers.get('x-tenant-id');
  const branchId = request.headers.get('x-branch-id');
  if (!tenantId || !branchId) {
    return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
  }
  if (auth.payload.role !== 'owner') {
    return NextResponse.json(
      { error: 'Pembatalan transfer hanya dapat dilakukan owner' },
      { status: 403 },
    );
  }
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Dokumen tidak valid' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
  }
  const parsed = voidReasonSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Alasan pembatalan wajib diisi' },
      { status: 400 },
    );
  }
  const reason = parsed.data.reason;

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM stock_transfers
          WHERE id = ${id}::uuid AND "tenantId" = ${tenantId}::uuid
          FOR UPDATE
        `;
        const doc = await tx.stockTransfer.findFirst({
          where: {
            id,
            tenantId,
            OR: [{ branchId }, { toBranchId: branchId }],
          },
          select: {
            id: true,
            documentNumber: true,
            status: true,
            branchId: true,
            toBranchId: true,
            items: {
              select: {
                productId: true,
                productName: true,
                batchNumber: true,
                sourceBatchId: true,
                destinationBatchId: true,
                qty: true,
              },
            },
          },
        });

        if (!doc) throw new VoidError(404, 'Dokumen tidak ditemukan');
        if (doc.status === 'void') {
          return { documentNumber: doc.documentNumber, status: 'void', replayed: true };
        }

        const batchIds = Array.from(
          new Set(doc.items.flatMap((item) => [item.sourceBatchId, item.destinationBatchId])),
        );
        const locked = await tx.$queryRaw<LockedBatch[]>`
          SELECT id, "branchId", "currentQty", "unitCost"
          FROM inventory_batches
          WHERE "tenantId" = ${tenantId}::uuid
            AND "deletedAt" IS NULL
            AND id IN (${Prisma.join(batchIds.map((id) => Prisma.sql`${id}::uuid`))})
          ORDER BY id
          FOR UPDATE
        `;
        const batchById = new Map(locked.map((batch) => [batch.id, batch]));

        const conflicts: Array<{
          productName: string;
          batchNumber: string | null;
          expectedQty: number;
          actualQty: number;
        }> = [];

        for (const item of doc.items) {
          const destination = batchById.get(item.destinationBatchId);
          if (!destination || destination.branchId !== doc.toBranchId) {
            conflicts.push({
              productName: item.productName,
              batchNumber: item.batchNumber,
              expectedQty: item.qty,
              actualQty: 0,
            });
            continue;
          }
          if (destination.currentQty < item.qty) {
            conflicts.push({
              productName: item.productName,
              batchNumber: item.batchNumber,
              expectedQty: item.qty,
              actualQty: destination.currentQty,
            });
          }
        }

        if (conflicts.length > 0) {
          throw new VoidError(
            409,
            'Stok tujuan sudah berkurang. Transfer tidak bisa dibatalkan tanpa koreksi manual.',
            conflicts,
          );
        }

        const now = new Date();
        for (const item of doc.items) {
          const destination = batchById.get(item.destinationBatchId)!;
          const source = batchById.get(item.sourceBatchId);
          if (!source || source.branchId !== doc.branchId) {
            throw new VoidError(409, 'Batch asal sudah tidak ada.');
          }

          await tx.inventoryBatch.update({
            where: { id: destination.id },
            data: { currentQty: destination.currentQty - item.qty },
          });
          await tx.inventoryBatch.update({
            where: { id: source.id },
            data: { currentQty: source.currentQty + item.qty },
          });

          await recordMovement(tx, {
            tenantId,
            branchId: doc.branchId,
            productId: item.productId,
            batchId: source.id,
            batchNumber: item.batchNumber,
            type: 'transfer_void',
            qtyDelta: item.qty,
            unitCost: Number(source.unitCost),
            referenceType: 'transfer',
            referenceId: doc.id,
            referenceNumber: doc.documentNumber,
            note: reason,
            userName: auth.payload.userName ?? null,
            createdAt: now,
          });
          await recordMovement(tx, {
            tenantId,
            branchId: doc.toBranchId,
            productId: item.productId,
            batchId: destination.id,
            batchNumber: item.batchNumber,
            type: 'transfer_void',
            qtyDelta: -item.qty,
            unitCost: Number(destination.unitCost),
            referenceType: 'transfer',
            referenceId: doc.id,
            referenceNumber: doc.documentNumber,
            note: reason,
            userName: auth.payload.userName ?? null,
            createdAt: now,
          });
        }

        await tx.stockTransfer.update({
          where: { id: doc.id },
          data: {
            status: 'void',
            voidedAt: now,
            voidedBy: auth.payload.userName ?? null,
            voidReason: reason,
          },
        });

        return { documentNumber: doc.documentNumber, status: 'void' };
      },
      { maxWait: 5_000, timeout: 30_000 },
    );

    await writeAudit({
      tenantId,
      branchId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'stock_transfer.void',
      entityType: 'document',
      entityId: id,
      metadata: { reason },
      request,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof VoidError) {
      return NextResponse.json(
        { error: error.message, conflicts: error.details },
        { status: error.status },
      );
    }
    logError('[POST /api/inventory/transfer/:id/void]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
