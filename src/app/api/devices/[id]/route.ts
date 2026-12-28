export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';
// DELETE /api/devices/[id]  — revoke a device
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const auth = await authenticateRole(request, ['owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    // Ensure device belongs to this tenant before revoking
    const device = await prisma.device.findFirst({
      where: {
        id,
        tenantId,
        ...(auth.payload.role !== 'owner' && branchId ? { branchId } : {}),
      },
    });

    if (!device) {
      return NextResponse.json({ error: 'Device not found' }, { status: 404 });
    }

    if (device.isRevoked) {
      return NextResponse.json({ error: 'Device already revoked' }, { status: 409 });
    }

    await prisma.device.updateMany({
      where: { id, tenantId },
      data: { isRevoked: true },
    });
    const updated = await prisma.device.findFirst({ where: { id, tenantId } });

    await writeAudit({
      tenantId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'device.revoke',
      entityType: 'device',
      entityId: id,
      request,
    });

    return NextResponse.json({ device: updated });
  } catch (error) {
    logError('[DELETE /api/devices/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
