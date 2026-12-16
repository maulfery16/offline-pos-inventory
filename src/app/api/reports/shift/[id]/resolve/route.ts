export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PATCH /api/reports/shift/[id]/resolve — manager acknowledges a variance.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    if (!UUID_RE.test(id)) {
      return NextResponse.json({ error: 'ID shift tidak valid' }, { status: 400 });
    }
    let body: { note?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';

    const shift = await prisma.shiftReport.findFirst({
      where: {
        id,
        tenantId,
        ...(auth.payload.role === 'owner' ? {} : { branchId }),
      },
      select: { id: true, branchId: true, status: true },
    });
    if (!shift) {
      return NextResponse.json({ error: 'Shift tidak ditemukan' }, { status: 404 });
    }
    const updated = await prisma.shiftReport.update({
      where: { id: shift.id },
      data: {
        resolvedAt: new Date(),
        resolvedBy: auth.payload.userName ?? 'Admin',
        resolutionNote: note || null,
      },
      select: {
        id: true,
        resolvedAt: true,
        resolvedBy: true,
        resolutionNote: true,
      },
    });

    await writeAudit({
      tenantId,
      branchId: shift.branchId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'shift.resolve',
      entityType: 'shift_report',
      entityId: shift.id,
      metadata: { status: shift.status, note: note || null },
      request,
    });

    return NextResponse.json(updated);
  } catch (error) {
    logError('[PATCH /api/reports/shift/[id]/resolve]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
