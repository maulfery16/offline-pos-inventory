export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { recordMovement } from '@/features/inventory/movements';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';

interface LockedBatch {
  id: string;
  productId: string;
  currentQty: number;
  unitCost: string;
  batchNumber: string | null;
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRole(request, ['admin']);
  if (!auth.ok) return auth.response;
  const tenantId = request.headers.get('x-tenant-id');
  const branchId = request.headers.get('x-branch-id');

  if (!tenantId || !branchId) {
    return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
  }

  let batchId: string;
  let correctedQty: number;

  try {
    const body = await request.json();
    batchId = body.batchId;
    correctedQty = body.correctedQty;
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  if (!batchId || correctedQty === undefined || correctedQty === null) {
    return NextResponse.json({ error: 'batchId and correctedQty are required' }, { status: 400 });
  }
  if (typeof batchId !== 'string') {
    return NextResponse.json({ error: 'batchId tidak valid' }, { status: 400 });
  }
  if (typeof correctedQty !== 'number' || !Number.isInteger(correctedQty) || correctedQty < 0) {
    return NextResponse.json(
      { error: 'Jumlah koreksi harus bilangan bulat 0 atau lebih' },
      { status: 400 },
    );
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Lock the anomaly row so two concurrent corrections cannot both post a delta.
      const locked = await tx.$queryRaw<LockedBatch[]>`
        SELECT b.id, b."productId", b."currentQty", b."unitCost", b."batchNumber"
        FROM inventory_batches b
        JOIN products p ON p.id = b."productId"
        WHERE b.id = ${batchId}::uuid
          AND b."tenantId" = ${tenantId}::uuid
          AND b."branchId" = ${branchId}::uuid
          AND b."hasAnomalyFlag" = true
          AND b."deletedAt" IS NULL
          AND p."deletedAt" IS NULL
        FOR UPDATE OF b
      `;
      const existing = locked[0];
      if (!existing) return null;

      const delta = correctedQty - Number(existing.currentQty);
      await tx.inventoryBatch.update({
        where: { id: batchId },
        data: { currentQty: correctedQty, hasAnomalyFlag: false },
      });

      if (delta !== 0) {
        await recordMovement(tx, {
          tenantId,
          branchId,
          productId: existing.productId,
          batchId,
          batchNumber: existing.batchNumber,
          type: 'anomaly',
          qtyDelta: delta,
          unitCost: Number(existing.unitCost),
          referenceType: 'batch',
          referenceId: batchId,
          note: 'Koreksi anomali stok',
          userName: auth.payload.userName ?? null,
        });
      }
      return { success: true };
    });

    if (!result) {
      return NextResponse.json({ error: 'Batch not found' }, { status: 404 });
    }
    await writeAudit({
      tenantId,
      branchId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'inventory.anomaly_resolve',
      entityType: 'batch',
      entityId: batchId,
      metadata: { correctedQty },
      request,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    logError('[POST /api/inventory/anomalies/resolve]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
