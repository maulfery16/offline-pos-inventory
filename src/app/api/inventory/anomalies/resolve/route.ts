export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { recordMovement } from '@/features/inventory/movements';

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

  if (typeof correctedQty !== 'number' || !Number.isInteger(correctedQty) || correctedQty < 0) {
    return NextResponse.json(
      { error: 'Jumlah koreksi harus bilangan bulat 0 atau lebih' },
      { status: 400 },
    );
  }

  // Only an unresolved anomaly in this branch may be closed here. Normal batch
  // corrections belong to stock opname, which keeps a document trail.
  const existing = await prisma.inventoryBatch.findFirst({
    where: {
      id: batchId,
      tenantId,
      branchId,
      hasAnomalyFlag: true,
      deletedAt: null,
      product: { deletedAt: null },
    },
    select: {
      id: true,
      productId: true,
      currentQty: true,
      unitCost: true,
      batchNumber: true,
    },
  });

  if (!existing) {
    return NextResponse.json({ error: 'Batch not found' }, { status: 404 });
  }

  const delta = correctedQty - existing.currentQty;

  await prisma.$transaction(async (tx) => {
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
  });

  return NextResponse.json({ success: true }, { status: 200 });
}
