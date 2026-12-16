export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';

// POST /api/reports/shift/cash
// Body: { type: 'opening' | 'in' | 'out', amount: number, note?: string }
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner', 'kasir']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    const deviceId = request.headers.get('x-device-id');
    if (!tenantId || !branchId || !deviceId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    let body: { type?: unknown; amount?: unknown; note?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const type = body.type;
    const amount = body.amount;
    if (type !== 'opening' && type !== 'in' && type !== 'out') {
      return NextResponse.json({ error: 'Tipe kas tidak valid' }, { status: 400 });
    }
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
      return NextResponse.json({ error: 'Jumlah kas harus lebih dari 0' }, { status: 400 });
    }

    let openingExists = false;
    if (type === 'opening') {
      const lastShift = await prisma.shiftReport.findFirst({
        where: { tenantId, branchId, closedByDeviceId: deviceId },
        orderBy: { closedAt: 'desc' },
        select: { closedAt: true },
      });
      const since = lastShift?.closedAt ?? new Date(0);
      openingExists = (await prisma.cashDrawerEntry.count({
        where: { tenantId, branchId, deviceId, type: 'opening', createdAt: { gt: since } },
      })) > 0;
    }
    if (openingExists) {
      return NextResponse.json(
        { error: 'Kas awal sudah dicatat untuk shift ini. Tutup shift dulu untuk membuka shift baru.' },
        { status: 409 },
      );
    }

    const entry = await prisma.cashDrawerEntry.create({
      data: {
        tenantId,
        branchId,
        deviceId,
        userId: auth.payload.userId ?? null,
        userName: auth.payload.userName ?? null,
        type,
        amount,
        note: typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null,
      },
    });

    await writeAudit({
      tenantId,
      branchId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'shift.cash_movement',
      entityType: 'cash_drawer_entry',
      entityId: entry.id,
      metadata: { type, amount },
      request,
    });

    return NextResponse.json(
      {
        id: entry.id,
        type: entry.type,
        amount: Number(entry.amount),
        note: entry.note,
        createdAt: entry.createdAt,
      },
      { status: 201 },
    );
  } catch (error) {
    logError('[POST /api/reports/shift/cash]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
