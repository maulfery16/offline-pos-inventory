export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
// GET /api/devices
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const devices = await prisma.device.findMany({
      where: {
        tenantId,
        ...(auth.payload.role !== 'owner' && branchId ? { branchId } : {}),
      },
      include: {
        branch: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ devices });
  } catch (error) {
    logError('[GET /api/devices]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
