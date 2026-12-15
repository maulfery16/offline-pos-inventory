export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { requireActiveDevice, requireRole } from '@/core/auth/requireRole';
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
    console.error('[GET /api/tenants/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PATCH /api/tenants/[id]
export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    // Extract tenantId from validated request header (set by auth middleware / JWT)
    const denied = await requireRole(request, ['admin', 'owner']);
    if (denied) return denied;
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

    return NextResponse.json(updated);
  } catch (error) {
    console.error('[PATCH /api/tenants/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
