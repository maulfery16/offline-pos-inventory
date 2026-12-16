export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const blockSchema = z.object({
  blocked: z.boolean(),
  reason: z.string().max(500).optional(),
});

// POST /api/inventory/batches/[id]/block
// Blocking is a server decision: every till and FEFO deduction must see it.
export async function POST(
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
    return NextResponse.json({ error: 'Batch tidak valid' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
  }
  const parsed = blockSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Data blokir tidak valid' }, { status: 400 });
  }

  try {
    const batch = await prisma.inventoryBatch.findFirst({
      where: { id: id, tenantId, branchId, deletedAt: null },
      select: { id: true },
    });
    if (!batch) {
      return NextResponse.json({ error: 'Batch tidak ditemukan' }, { status: 404 });
    }

    const { blocked, reason } = parsed.data;
    await prisma.inventoryBatch.update({
      where: { id: batch.id },
      data: blocked
        ? {
            isBlocked: true,
            blockedAt: new Date(),
            blockedBy: auth.payload.userName ?? null,
            blockedReason: reason?.trim() || 'Diblokir dari halaman kedaluwarsa',
          }
        : {
            isBlocked: false,
            blockedAt: null,
            blockedBy: null,
            blockedReason: null,
          },
    });

    return NextResponse.json({ id: batch.id, isBlocked: blocked });
  } catch (error) {
    logError('[POST /api/inventory/batches/:id/block]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
