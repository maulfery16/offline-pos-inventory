export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PATCH /api/sync/price-anomalies/[id]/resolve — acknowledge a price anomaly.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    if (!UUID_RE.test(id)) {
      return NextResponse.json({ error: 'ID transaksi tidak valid' }, { status: 400 });
    }
    let body: { note?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';
    const existing = await prisma.transaction.findFirst({
      where: { id, tenantId, hasPriceAnomaly: true },
      select: { id: true, branchId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Anomali harga tidak ditemukan' }, { status: 404 });
    }
    await prisma.transaction.update({
      where: { id },
      data: {
        priceAnomalyResolvedAt: new Date(),
        priceAnomalyResolvedBy: auth.payload.userName ?? 'Admin',
        priceAnomalyNote: note || null,
      },
    });
    await writeAudit({
      tenantId,
      branchId: existing.branchId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'price_anomaly.resolve',
      entityType: 'transaction',
      entityId: id,
      metadata: { note: note || null },
      request,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError('[PATCH /api/sync/price-anomalies/[id]/resolve]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
