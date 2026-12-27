export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
type RouteContext = { params: Promise<{ id: string }> };

// PATCH /api/brands/[id]
export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const existing = await prisma.brand.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Merek tidak ditemukan' }, { status: 404 });
    }

    const body = await request.json();
    const { name, note } = body;

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length === 0) {
        return NextResponse.json({ error: 'Nama merek wajib diisi' }, { status: 400 });
      }
      if (name.trim().length > 100) {
        return NextResponse.json({ error: 'Nama merek maksimal 100 karakter' }, { status: 400 });
      }

      // Uniqueness check — exclude self
      const duplicate = await prisma.brand.findFirst({
        where: {
          tenantId,
          name: { equals: name.trim(), mode: 'insensitive' },
          deletedAt: null,
          id: { not: id },
        },
      });
      if (duplicate) {
        return NextResponse.json(
          { error: 'Nama merek sudah digunakan' },
          { status: 409 },
        );
      }
    }

    await prisma.brand.updateMany({
      where: { id, tenantId },
      data: {
        ...(name !== undefined ? { name: name.trim() } : {}),
        ...(note !== undefined ? { note: note?.trim() ?? null } : {}),
      },
    });
    const updated = await prisma.brand.findFirst({ where: { id, tenantId } });

    return NextResponse.json(updated);
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code: string }).code === 'P2002'
    ) {
      return NextResponse.json(
        { error: 'Nama merek sudah digunakan' },
        { status: 409 },
      );
    }
    logError('[PATCH /api/brands/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/brands/[id]
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const existing = await prisma.brand.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Merek tidak ditemukan' }, { status: 404 });
    }

    const activeProductCount = await prisma.product.count({
      where: { tenantId, brandId: id, deletedAt: null },
    });
    if (activeProductCount > 0) {
      return NextResponse.json(
        { error: `Merek masih digunakan oleh ${activeProductCount} produk aktif` },
        { status: 409 },
      );
    }

    await prisma.brand.updateMany({
      where: { id, tenantId },
      data: { deletedAt: new Date() },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError('[DELETE /api/brands/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
