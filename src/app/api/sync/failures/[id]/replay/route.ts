export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import {
  applyTransaction,
  isTransientSyncError,
  type WDBTransactionItemRecord,
  type WDBTransactionRecord,
} from '@/features/sync/processTransaction';
import { reportError, requestMeta } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /api/sync/failures/[id]/replay — retry a quarantined sale.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const jwtDeviceId = request.headers.get('x-device-id');
    if (!tenantId || !jwtDeviceId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    if (!UUID_RE.test(id)) {
      return NextResponse.json({ error: 'ID kegagalan tidak valid' }, { status: 400 });
    }

    const failure = await prisma.syncFailure.findFirst({
      where: { id: id, tenantId },
    });
    if (!failure) {
      return NextResponse.json({ error: 'Data kegagalan tidak ditemukan' }, { status: 404 });
    }

    const payload = failure.payload as {
      transaction?: WDBTransactionRecord;
      items?: WDBTransactionItemRecord[];
    };
    if (!payload?.transaction || !Array.isArray(payload.items)) {
      return NextResponse.json({ error: 'Payload kegagalan rusak' }, { status: 400 });
    }

    try {
      const result = await applyTransaction(prisma, payload.transaction, payload.items, {
        tenantId,
        branchId: failure.branchId,
        deviceId: failure.deviceId ?? jwtDeviceId,
      });
      await prisma.syncFailure.delete({ where: { id: failure.id } });
      return NextResponse.json({ success: true, ...result });
    } catch (error) {
      if (isTransientSyncError(error)) throw error;
      const message = error instanceof Error ? error.message : String(error);
      await prisma.syncFailure.update({
        where: { id: failure.id },
        data: { error: message.slice(0, 2000) },
      });
      return NextResponse.json(
        { error: `Masih gagal: ${message}` },
        { status: 422 },
      );
    }
  } catch (error) {
    await reportError('[POST /api/sync/failures/[id]/replay]', error, requestMeta(request));
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
