export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { authenticateRole, requireActiveDevice } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';
interface RouteContext {
  params: Promise<{ id: string }>;
}

// GET /api/tenants/[id]
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    // Extract tenantId from validated request header (set by auth middleware / JWT)
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    // Ensure the route param matches the authenticated tenant (multi-tenant safety)
    if (id !== tenantId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        code: true,
        address: true,
        phone: true,
        email: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    return NextResponse.json(tenant);
  } catch (error) {
    logError('[GET /api/tenants/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PATCH /api/tenants/[id]
export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    // Extract tenantId from validated request header (set by auth middleware / JWT)
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    // Ensure the route param matches the authenticated tenant (multi-tenant safety)
    if (id !== tenantId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();
    const { name, address, phone, email } = body as {
      name?: string;
      address?: string;
      phone?: string;
      email?: string;
    };

    const updated = await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        ...(name !== undefined && { name }),
        ...(address !== undefined && { address }),
        ...(phone !== undefined && { phone }),
        ...(email !== undefined && { email }),
      },
      select: {
        id: true,
        name: true,
        code: true,
        address: true,
        phone: true,
        email: true,
        updatedAt: true,
      },
    });

    await writeAudit({
      tenantId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'tenant.update',
      entityType: 'tenant',
      entityId: tenantId,
      metadata: { fields: Object.keys(body) },
      request,
    });

    return NextResponse.json(updated);
  } catch (error) {
    logError('[PATCH /api/tenants/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
