export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';
import { recordMovement } from '@/features/inventory/movements';
import { z } from 'zod';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const voidSchema = z.object({ reason: z.string().trim().min(1).max(500) });

// POST /api/transactions/[id]/void — reverse a posted sale online (restores batch stock).
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const auth = await authenticateRole(request, ['owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    if (!UUID_RE.test(id)) {
      return NextResponse.json({ error: 'ID transaksi tidak valid' }, { status: 400 });
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const parsed = voidSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Alasan void wajib diisi' }, { status: 400 });
    }
    const reason = parsed.data.reason;

    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          status: string;
          branchId: string;
          deviceId: string | null;
          createdAt: Date;
        }>
      >`
        SELECT id, status, "branchId", "deviceId", "createdAt"
        FROM transactions
        WHERE id = ${id}::uuid AND "tenantId" = ${tenantId}::uuid
        FOR UPDATE
      `;
      const existing = locked[0];
      if (!existing) return { kind: 'not_found' as const };
      if (auth.payload.role !== 'owner' && existing.branchId !== branchId) {
        return { kind: 'forbidden' as const };
      }
      if (existing.status === 'void') return { kind: 'replayed' as const };

      const txRow = await tx.transaction.findUnique({
        where: { id },
        include: {
          items: { include: { batchesApplied: true } },
        },
      });
      if (!txRow) return { kind: 'not_found' as const };

      if (existing.deviceId) {
        // Same lock as checkout/shift close so a void cannot land in a shift
        // that is being closed, and a closed shift cannot be changed after the fact.
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(hashtext(${`shift:${tenantId}:${existing.branchId}:${existing.deviceId}`}))
        `;
        const closedShift = await tx.shiftReport.findFirst({
          where: {
            tenantId,
            branchId: existing.branchId,
            closedByDeviceId: existing.deviceId,
            closedAt: { gte: existing.createdAt },
          },
          orderBy: { closedAt: 'desc' },
          select: { id: true },
        });
        if (closedShift) return { kind: 'shift_closed' as const };
      }

      for (const item of txRow.items) {
        for (const applied of item.batchesApplied) {
          const updated = await tx.inventoryBatch.updateMany({
            where: { id: applied.inventoryBatchId, tenantId, deletedAt: null },
            data: { currentQty: { increment: applied.qtyDeducted } },
          });
          if (updated.count === 0) {
            return { kind: 'batch_gone' as const };
          }
          await recordMovement(tx, {
            tenantId,
            branchId: txRow.branchId,
            productId: item.productId,
            batchId: applied.inventoryBatchId,
            type: 'sale_void',
            qtyDelta: applied.qtyDeducted,
            unitCost: Number(applied.costApplied),
            referenceType: 'transaction',
            referenceId: txRow.id,
            referenceNumber: txRow.receiptNumber,
            note: reason,
            userName: auth.payload.userName ?? null,
          });
        }
      }
      await tx.transaction.update({
        where: { id },
        data: {
          status: 'void',
          voidedAt: new Date(),
          voidedBy: auth.payload.userName ?? 'Admin',
          voidReason: reason,
        },
      });
      return { kind: 'ok' as const, branchId: txRow.branchId, status: 'void' };
    });

    if (result.kind === 'not_found') {
      return NextResponse.json({ error: 'Transaksi tidak ditemukan' }, { status: 404 });
    }
    if (result.kind === 'forbidden') {
      return NextResponse.json({ error: 'Tidak boleh void transaksi cabang lain' }, { status: 403 });
    }
    if (result.kind === 'replayed') {
      return NextResponse.json({ success: true, replayed: true });
    }
    if (result.kind === 'shift_closed') {
      return NextResponse.json(
        {
          error: 'Transaksi sudah masuk shift yang ditutup. Void tidak dapat dilakukan.',
          code: 'SHIFT_CLOSED',
        },
        { status: 409 },
      );
    }
    if (result.kind === 'batch_gone') {
      return NextResponse.json(
        { error: 'Stok batch tidak lagi tersedia untuk dibatalkan' },
        { status: 409 },
      );
    }

    await writeAudit({
      tenantId,
      branchId: result.branchId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'transaction.void',
      entityType: 'transaction',
      entityId: id,
      metadata: { reason },
      request,
    });

    return NextResponse.json({ success: true, status: 'void' });
  } catch (error) {
    logError('[POST /api/transactions/[id]/void]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
