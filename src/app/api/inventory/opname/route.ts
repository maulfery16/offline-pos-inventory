export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { requireRole } from '@/core/auth/requireRole';

interface OpnameAdjustment {
  productId: string;
  physicalQty: number;
}

const MAX_ADJUSTMENTS = 2000;

// POST /api/inventory/opname
// Body: { adjustments: [{ productId, physicalQty }] }
//
// Records the difference between the counted physical stock and the system
// stock as one adjustment batch. A batch keeps the FEFO ledger intact instead
// of rewriting historical batch quantities.
export async function POST(request: NextRequest) {
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const body = await request.json();
    const raw = body?.adjustments;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ADJUSTMENTS) {
      return NextResponse.json(
        { error: `adjustments harus berisi 1-${MAX_ADJUSTMENTS} baris` },
        { status: 400 },
      );
    }

    // Last value wins if the client sends the same product twice.
    const byProduct = new Map<string, number>();
    for (const row of raw as OpnameAdjustment[]) {
      if (
        !row ||
        typeof row.productId !== 'string' ||
        !row.productId ||
        !Number.isInteger(row.physicalQty) ||
        row.physicalQty < 0
      ) {
        return NextResponse.json({ error: 'Data opname tidak valid' }, { status: 400 });
      }
      byProduct.set(row.productId, row.physicalQty);
    }

    const batchDate = new Date().toISOString().slice(0, 10);
    let adjusted = 0;
    let totalDelta = 0;

    await prisma.$transaction(async (tx) => {
      for (const [productId, physicalQty] of Array.from(byProduct.entries())) {
        const product = await tx.product.findFirst({
          where: { id: productId, tenantId, deletedAt: null },
          select: { id: true, baseCost: true },
        });
        if (!product) {
          throw new Error(`Produk tidak ditemukan: ${productId}`);
        }

        const sum = await tx.inventoryBatch.aggregate({
          where: { productId, tenantId, branchId, deletedAt: null, isBlocked: false },
          _sum: { currentQty: true },
        });
        const delta = physicalQty - (sum._sum.currentQty ?? 0);
        if (delta === 0) continue;

        await tx.inventoryBatch.create({
          data: {
            tenantId,
            branchId,
            productId,
            batchNumber: `OPNAME-${batchDate}`,
            receivedDate: new Date(),
            expiryDate: null,
            unitCost: Number(product.baseCost ?? 0),
            initialQty: 0,
            currentQty: delta,
          },
        });
        adjusted++;
        totalDelta += delta;
      }
    }, { maxWait: 5_000, timeout: 30_000 });

    return NextResponse.json({ adjusted, totalDelta });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal server error';
    console.error('[POST /api/inventory/opname]', error);
    const isClientError = message.startsWith('Produk tidak ditemukan');
    return NextResponse.json(
      { error: isClientError ? message : 'Internal server error' },
      { status: isClientError ? 400 : 500 },
    );
  }
}
