/** Feature: master-supplier */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { supplierUpdateSchema } from '@/features/suppliers/schemas';
import {
  updateSupplier,
  softDeleteSupplier,
} from '@/features/suppliers/handlers';
import { requireActiveDevice, requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';

// GET /api/suppliers/[id]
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

  const supplier = await prisma.supplier.findFirst({
    where: { id: id, tenantId, deletedAt: null },
  });

  if (!supplier) {
    return NextResponse.json({ error: 'Supplier tidak ditemukan' }, { status: 404 });
  }

  return NextResponse.json(supplier);
}

// PATCH /api/suppliers/[id]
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

  const existing = await prisma.supplier.findFirst({
    where: { id: id, tenantId, deletedAt: null },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Supplier tidak ditemukan' }, { status: 404 });
  }

  const body = await request.json();
  // Strip immutable `code` field
  const { code: _code, tenantId: _tenantId, ...rest } = body;

  const parsed = supplierUpdateSchema.safeParse(rest);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((e) => ({
      field: e.path.join('.'),
      message: e.message,
    }));
    return NextResponse.json({ error: 'Validasi gagal', fields }, { status: 400 });
  }

  try {
    const updated = await updateSupplier(tenantId, id, parsed.data);
    return NextResponse.json(updated);
  } catch (e: unknown) {
    if (e instanceof Error && e.message === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Supplier tidak ditemukan' }, { status: 404 });
    }
    logError('[PATCH /api/suppliers/[id]]', e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/suppliers/[id]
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

  const deleted = await softDeleteSupplier(tenantId, id);

  if (deleted === null) {
    return NextResponse.json({ error: 'Supplier tidak ditemukan' }, { status: 404 });
  }

  return NextResponse.json(deleted);
}
