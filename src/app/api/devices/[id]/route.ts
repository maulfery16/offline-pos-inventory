export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { requireRole } from '@/core/auth/requireRole';
// DELETE /api/devices/[id]  — revoke a device
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const denied = await requireRole(request, ['admin', 'owner']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    // Ensure device belongs to this tenant before revoking
    const device = await prisma.device.findFirst({
      where: { id, tenantId },
    });

    if (!device) {
      return NextResponse.json({ error: 'Device not found' }, { status: 404 });
    }

    if (device.isRevoked) {
      return NextResponse.json({ error: 'Device already revoked' }, { status: 409 });
    }

    const updated = await prisma.device.update({
      where: { id },
      data: { isRevoked: true },
    });

    return NextResponse.json({ device: updated });
  } catch (error) {
    console.error('[DELETE /api/devices/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
