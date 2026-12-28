export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { countUnitReferences } from '@/features/units/lib/unitReferences';

import { requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
type RouteContext = { params: Promise<{ id: string }> };

// PATCH /api/units/[id]
export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const existing = await prisma.unit.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Unit tidak ditemukan' }, { status: 404 });
    }

    const body = await request.json();
    const { code, name } = body;

    if (code !== undefined) {
      if (typeof code !== 'string' || code.trim().length === 0) {
        return NextResponse.json({ error: 'Kode satuan wajib diisi' }, { status: 400 });
      }
      if (code.trim().length > 20) {
        return NextResponse.json({ error: 'Kode satuan maksimal 20 karakter' }, { status: 400 });
      }

      // Uniqueness check — exclude self, case-insensitive (canonical form is UPPERCASE)
      const duplicate = await prisma.unit.findFirst({
        where: {
          tenantId,
          code: { equals: code.trim(), mode: 'insensitive' },
          deletedAt: null,
          id: { not: id },
        },
      });
      if (duplicate) {
        return NextResponse.json(
          { error: 'Kode satuan sudah digunakan dalam tenant ini' },
          { status: 409 },
        );
      }
    }

    await prisma.unit.updateMany({
      where: { id, tenantId },
      data: {
        ...(code !== undefined ? { code: code.trim().toUpperCase() } : {}),
        ...(name !== undefined ? { name: name?.trim() ?? null } : {}),
      },
    });
    const updated = await prisma.unit.findFirst({ where: { id, tenantId } });

    return NextResponse.json(updated);
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code: string }).code === 'P2002'
    ) {
      return NextResponse.json(
        { error: 'Kode satuan sudah digunakan dalam tenant ini' },
        { status: 409 },
      );
    }
    logError('[PATCH /api/units/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/units/[id]
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const existing = await prisma.unit.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Unit tidak ditemukan' }, { status: 404 });
    }

    const references = await countUnitReferences(prisma, tenantId, id);
    if (references > 0) {
      return NextResponse.json(
        { error: `Unit masih digunakan oleh ${references} referensi aktif (produk/konversi/harga)` },
        { status: 409 },
      );
    }

    await prisma.unit.updateMany({
      where: { id, tenantId },
      data: { deletedAt: new Date() },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError('[DELETE /api/units/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
