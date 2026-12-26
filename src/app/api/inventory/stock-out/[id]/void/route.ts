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

// POST /api/inventory/stock-out/[id]/void
// Body: { reason }
//
// Reverses a posted write-off: the qty is added back to its batch and a
// stock_out_void movement records the correction.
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
          SELECT id FROM stock_outs
          WHERE id = ${id}::uuid AND "tenantId" = ${tenantId}::uuid AND "branchId" = ${branchId}::uuid
          FOR UPDATE
        `;
        const doc = await tx.stockOut.findFirst({
          where: { id: id, tenantId, branchId },
          select: {
            id: true,
            documentNumber: true,
            status: true,
            reason: true,
            items: {
              select: {
                productId: true,
                productName: true,
                batchId: true,
                batchNumber: true,
                qty: true,
              },
            },
          },
        });

        if (!doc) throw new VoidError(404, 'Dokumen tidak ditemukan');
        if (doc.status === 'void') {
          return { documentNumber: doc.documentNumber, status: 'void', replayed: true };
        }
        if (doc.status !== 'posted') throw new VoidError(409, 'Status dokumen tidak valid');

        const batchIds = Array.from(new Set(doc.items.map((item) => item.batchId)));
        const locked = await tx.$queryRaw<LockedBatch[]>`
          SELECT id, "currentQty", "unitCost"
          FROM inventory_batches
          WHERE "tenantId" = ${tenantId}::uuid
            AND "branchId" = ${branchId}::uuid
            AND "deletedAt" IS NULL
            AND id IN (${Prisma.join(batchIds.map((id) => Prisma.sql`${id}::uuid`))})
          ORDER BY id
          FOR UPDATE
        `;
        const batchById = new Map(locked.map((batch) => [batch.id, batch]));

        const missing = doc.items.filter((item) => !batchById.has(item.batchId));
        if (missing.length > 0) {
          throw new VoidError(
            409,
            'Batch sudah tidak ada. Dokumen tidak bisa dibatalkan.',
            missing.map((item) => ({
              productName: item.productName,
              batchNumber: item.batchNumber,
            })),
          );
        }

        const now = new Date();
        for (const item of doc.items) {
          const batch = batchById.get(item.batchId)!;
          await tx.inventoryBatch.update({
            where: { id: batch.id },
            data: { currentQty: Number(batch.currentQty) + item.qty },
          });

          await recordMovement(tx, {
            tenantId,
            branchId,
            productId: item.productId,
            batchId: batch.id,
            batchNumber: item.batchNumber,
            type: 'stock_out_void',
            qtyDelta: item.qty,
            unitCost: Number(batch.unitCost),
            referenceType: 'stock_out',
            referenceId: doc.id,
            referenceNumber: doc.documentNumber,
            note: reason,
            userName: auth.payload.userName ?? null,
            createdAt: now,
            postedAt: now,
          });
        }

        await tx.stockOut.update({
          where: { id: doc.id },
          data: {
            status: 'void',
            voidedAt: now,
            voidedBy: auth.payload.userName ?? null,
            voidReason: reason,
          },
        });

        if (doc.reason === 'return_supplier') {
          await tx.supplierCredit.updateMany({
            where: { stockOutId: doc.id, status: 'posted' },
            data: {
              status: 'void',
              voidedAt: now,
              voidedBy: auth.payload.userName ?? null,
              voidReason: reason,
            },
          });
        }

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
      action: 'stock_out.void',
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
    logError('[POST /api/inventory/stock-out/:id/void]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
