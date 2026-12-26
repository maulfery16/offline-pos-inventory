export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { requireActiveDevice, requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
// GET /api/brands?page=&limit=&search=
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const { page, limit, skip } = parsePagination(searchParams, 10, 200);
    const search = searchParams.get('search')?.trim() ?? '';
    const where = {
      tenantId,
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { note: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, brands] = await Promise.all([
      prisma.brand.count({ where }),
      prisma.brand.findMany({
        where,
        orderBy: { name: 'asc' },
        skip,
        take: limit,
        select: { id: true, name: true, note: true, createdAt: true, updatedAt: true },
      }),
    ]);

    return NextResponse.json({
      data: brands,
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/brands]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/brands
export async function POST(request: NextRequest) {
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const body = await request.json();
    const { name, note } = body;

    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return NextResponse.json({ error: 'Field wajib: name' }, { status: 400 });
    }
    if (name.trim().length > 100) {
      return NextResponse.json({ error: 'Nama merek maksimal 100 karakter' }, { status: 400 });
    }

    const brand = await prisma.brand.create({
      data: {
        tenantId,
        name: name.trim(),
        note: note?.trim() ?? null,
      },
    });

    return NextResponse.json(brand, { status: 201 });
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
    logError('[POST /api/brands]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
