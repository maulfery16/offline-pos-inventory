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

// POST /api/inventory/stock-count/[id]/void
// Body: { reason }
//
// Reverses a posted count only while the counted batches still hold the qty
// that stock count recorded. Once a sale or another document touched them, the
// document can no longer be undone safely.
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
          SELECT id FROM stock_opnames
          WHERE id = ${id}::uuid AND "tenantId" = ${tenantId}::uuid AND "branchId" = ${branchId}::uuid
          FOR UPDATE
        `;
        const stockCount = await tx.stockCount.findFirst({
          where: { id: id, tenantId, branchId },
          select: {
            id: true,
            documentNumber: true,
            status: true,
            items: {
              select: {
                id: true,
                productId: true,
                productName: true,
                batchId: true,
                batchNumber: true,
                systemQty: true,
                physicalQty: true,
                delta: true,
                createdBatch: true,
              },
            },
          },
        });

        if (!stockCount) {
          throw new VoidError(404, 'Dokumen tidak ditemukan');
        }
        if (stockCount.status === 'void') {
          return { documentNumber: stockCount.documentNumber, status: 'void', replayed: true };
        }
        if (stockCount.status !== 'posted') {
          throw new VoidError(409, 'Status dokumen tidak valid');
        }

        const batchIds = Array.from(
          new Set(stockCount.items.flatMap((item) => (item.batchId ? [item.batchId] : []))),
        );
        const locked = batchIds.length
          ? await tx.$queryRaw<LockedBatch[]>`
              SELECT id, "currentQty", "unitCost"
              FROM inventory_batches
              WHERE "tenantId" = ${tenantId}::uuid
                AND "branchId" = ${branchId}::uuid
                AND id IN (${Prisma.join(batchIds.map((id) => Prisma.sql`${id}::uuid`))})
              ORDER BY id
              FOR UPDATE
            `
          : [];
        const batchById = new Map(locked.map((batch) => [batch.id, batch]));

        const conflicts: Array<{
          productName: string;
          batchNumber: string | null;
          expectedQty: number;
          actualQty: number;
        }> = [];

        for (const item of stockCount.items) {
          if (!item.batchId) continue;
          const batch = batchById.get(item.batchId);
          if (!batch) {
            conflicts.push({
              productName: item.productName,
              batchNumber: item.batchNumber,
              expectedQty: item.physicalQty,
              actualQty: 0,
            });
            continue;
          }
          if (batch.currentQty !== item.physicalQty) {
            conflicts.push({
              productName: item.productName,
              batchNumber: item.batchNumber,
              expectedQty: item.physicalQty,
              actualQty: batch.currentQty,
            });
          }
        }

        if (conflicts.length > 0) {
          throw new VoidError(
            409,
            'Stok sudah berubah sejak opname. Dokumen tidak bisa dibatalkan tanpa koreksi manual.',
            conflicts,
          );
        }

        const now = new Date();
        for (const item of stockCount.items) {
          if (!item.batchId) continue;
          const batch = batchById.get(item.batchId)!;
          const createdByStockCount = item.createdBatch;

          if (createdByStockCount) {
            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: { currentQty: 0, deletedAt: now },
            });
          } else if (item.physicalQty !== item.systemQty) {
            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: { currentQty: item.systemQty },
            });
          }

          if (item.delta !== 0) {
            await recordMovement(tx, {
              tenantId,
              branchId,
              productId: item.productId,
              batchId: batch.id,
              batchNumber: item.batchNumber,
              type: 'opname_void',
              qtyDelta: -item.delta,
              unitCost: Number(batch.unitCost),
              referenceType: 'opname',
              referenceId: stockCount.id,
              referenceNumber: stockCount.documentNumber,
              note: reason,
              userName: auth.payload.userName ?? null,
              createdAt: now,
            });
          }
        }

        await tx.stockCount.update({
          where: { id: stockCount.id },
          data: {
            status: 'void',
            voidedAt: now,
            voidedBy: auth.payload.userName ?? null,
            voidReason: reason,
          },
        });

        return { documentNumber: stockCount.documentNumber, status: 'void' };
      },
      { maxWait: 5_000, timeout: 30_000 },
    );

    await writeAudit({
      tenantId,
      branchId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'stock_opname.void',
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
    logError('[POST /api/inventory/stock-count/:id/void]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
