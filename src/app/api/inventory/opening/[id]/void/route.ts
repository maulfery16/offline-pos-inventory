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

// POST /api/inventory/opening/[id]/void
// Reverses an opening-stock document only while its batches are untouched.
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
          SELECT id FROM opening_stocks
          WHERE id = ${id}::uuid AND "tenantId" = ${tenantId}::uuid AND "branchId" = ${branchId}::uuid
          FOR UPDATE
        `;
        const doc = await tx.openingStock.findFirst({
          where: { id: id, tenantId, branchId },
          select: {
            id: true,
            documentNumber: true,
            status: true,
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

        const conflicts: Array<{
          productName: string;
          batchNumber: string | null;
          expectedQty: number;
          actualQty: number;
        }> = [];

        for (const item of doc.items) {
          const batch = batchById.get(item.batchId);
          if (!batch) {
            conflicts.push({
              productName: item.productName,
              batchNumber: item.batchNumber,
              expectedQty: item.qty,
              actualQty: 0,
            });
            continue;
          }
          if (batch.currentQty !== item.qty) {
            conflicts.push({
              productName: item.productName,
              batchNumber: item.batchNumber,
              expectedQty: item.qty,
              actualQty: batch.currentQty,
            });
          }
        }

        if (conflicts.length > 0) {
          throw new VoidError(
            409,
            'Batch saldo awal sudah bergerak. Dokumen tidak bisa dibatalkan tanpa koreksi manual.',
            conflicts,
          );
        }

        const now = new Date();
        for (const item of doc.items) {
          const batch = batchById.get(item.batchId)!;
          await tx.inventoryBatch.update({
            where: { id: batch.id },
            data: { currentQty: 0, deletedAt: now },
          });
          await recordMovement(tx, {
            tenantId,
            branchId,
            productId: item.productId,
            batchId: batch.id,
            batchNumber: item.batchNumber,
            type: 'opening_void',
            qtyDelta: -item.qty,
            unitCost: Number(batch.unitCost),
            referenceType: 'opening',
            referenceId: doc.id,
            referenceNumber: doc.documentNumber,
            note: reason,
            userName: auth.payload.userName ?? null,
            createdAt: now,
          });
        }

        await tx.openingStock.update({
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
      action: 'opening_stock.void',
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
    logError('[POST /api/inventory/opening/:id/void]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
