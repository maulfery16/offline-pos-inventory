/** Feature: master-pelanggan, Task 5.2 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { customerUpdateSchema } from '@/features/customers/schemas';
import {
  updateCustomer,
  softDeleteCustomer,
} from '@/features/customers/handlers';
import { prisma } from '@/core/db/prisma';

import { requireActiveDevice, requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
// GET /api/customers/[id]
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const denied = await requireActiveDevice(request);
  if (denied) return denied;
  const tenantId = request.headers.get('x-tenant-id');
  if (!tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const customer = await prisma.customer.findFirst({
    where: { id, tenantId, deletedAt: null },
    include: {
      customerGroup: { select: { code: true, name: true, discount: true, priceLevel: true } },
    },
  });

  if (!customer) {
    return NextResponse.json(
      { error: 'Pelanggan tidak ditemukan' },
      { status: 404 },
    );
  }

  return NextResponse.json(customer);
}

// PATCH /api/customers/[id]
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const denied = await requireRole(request, ['admin']);
  if (denied) return denied;
  const tenantId = request.headers.get('x-tenant-id');
  if (!tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const existing = await prisma.customer.findFirst({
    where: { id, tenantId, deletedAt: null },
  });
  if (!existing) {
    return NextResponse.json(
      { error: 'Pelanggan tidak ditemukan' },
      { status: 404 },
    );
  }

  const body = await request.json();
  // Strip immutable `code` field
  const { code: _code, tenantId: _tenantId, ...rest } = body;

  const parsed = customerUpdateSchema.safeParse(rest);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((e) => ({
      field: e.path.join('.'),
      message: e.message,
    }));
    return NextResponse.json({ error: 'Validasi gagal', fields }, { status: 400 });
  }

  // A group id from another tenant is a valid FK, so validate ownership here.
  if (parsed.data.customerGroupId) {
    const group = await prisma.customerGroup.findFirst({
      where: { id: parsed.data.customerGroupId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!group) {
      return NextResponse.json(
        {
          error: 'Validasi gagal',
          fields: [{ field: 'customerGroupId', message: 'Grup pelanggan tidak valid' }],
        },
        { status: 400 },
      );
    }
  }

  try {
    const updated = await updateCustomer(tenantId, id, parsed.data);
    return NextResponse.json(updated);
  } catch (e: unknown) {
    if (e instanceof Error && e.message === 'NOT_FOUND') {
      return NextResponse.json(
        { error: 'Pelanggan tidak ditemukan' },
        { status: 404 },
      );
    }
    logError('[PATCH /api/customers/[id]]', e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/customers/[id]
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const denied = await requireRole(request, ['admin']);
  if (denied) return denied;
  const tenantId = request.headers.get('x-tenant-id');
  if (!tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const deleted = await softDeleteCustomer(tenantId, id);

  if (deleted === null) {
    return NextResponse.json(
      { error: 'Pelanggan tidak ditemukan' },
      { status: 404 },
    );
  }

  return NextResponse.json(deleted);
}
