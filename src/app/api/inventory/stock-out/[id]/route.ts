export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/inventory/stock-out/[id] — header, items, supplier and void audit.
export async function GET(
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

  try {
    const doc = await prisma.stockOut.findFirst({
      where: { id: id, tenantId, branchId },
      select: {
        id: true,
        documentNumber: true,
        outDate: true,
        reason: true,
        notes: true,
        supplierName: true,
        totalCost: true,
        status: true,
        voidedAt: true,
        voidedBy: true,
        voidReason: true,
        userName: true,
        items: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            productName: true,
            sku: true,
            batchNumber: true,
            expiryDate: true,
            qty: true,
            unitCost: true,
            note: true,
          },
        },
      },
    });

    if (!doc) {
      return NextResponse.json({ error: 'Dokumen tidak ditemukan' }, { status: 404 });
    }

    return NextResponse.json({
      ...doc,
      totalCost: Number(doc.totalCost),
      items: doc.items.map((item) => ({ ...item, unitCost: Number(item.unitCost) })),
    });
  } catch (error) {
    logError('[GET /api/inventory/stock-out/:id]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
