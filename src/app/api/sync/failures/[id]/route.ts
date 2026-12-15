export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PATCH /api/sync/failures/[id] — repair quarantined payload before replay.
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
      return NextResponse.json({ error: 'ID kegagalan tidak valid' }, { status: 400 });
    }
    let body: { payload?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const payload = body.payload as { transaction?: unknown; items?: unknown } | undefined;
    if (!payload || typeof payload !== 'object' || !payload.transaction || !Array.isArray(payload.items)) {
      return NextResponse.json(
        { error: 'Payload harus berisi transaction (object) dan items (array)' },
        { status: 400 },
      );
    }
    const existing = await prisma.syncFailure.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: 'Data kegagalan tidak ditemukan' }, { status: 404 });
    }
    await prisma.syncFailure.update({
      where: { id },
      data: { payload: payload as object },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError('[PATCH /api/sync/failures/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
