export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { requireActiveDevice, requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
// GET /api/units?page=&limit=&search=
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
              { code: { contains: search, mode: 'insensitive' as const } },
              { name: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, units] = await Promise.all([
      prisma.unit.count({ where }),
      prisma.unit.findMany({
        where,
        orderBy: { code: 'asc' },
        skip,
        take: limit,
        select: { id: true, code: true, name: true, createdAt: true, updatedAt: true },
      }),
    ]);

    return NextResponse.json({
      data: units,
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/units]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/units
export async function POST(request: NextRequest) {
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const body = await request.json();
    const { code, name } = body;

    if (!code || typeof code !== 'string' || code.trim().length === 0) {
      return NextResponse.json({ error: 'Field wajib: code' }, { status: 400 });
    }
    if (code.trim().length > 50) {
      return NextResponse.json({ error: 'Kode satuan maksimal 50 karakter' }, { status: 400 });
    }

    // Canonical form is UPPERCASE; the DB unique index is case-sensitive, so
    // check duplicates case-insensitively ourselves.
    const normalizedCode = code.trim().toUpperCase();
    const duplicate = await prisma.unit.findFirst({
      where: { tenantId, code: { equals: normalizedCode, mode: 'insensitive' } },
    });
    if (duplicate) {
      return NextResponse.json(
        { error: 'Kode satuan sudah digunakan dalam tenant ini' },
        { status: 409 },
      );
    }

    const unit = await prisma.unit.create({
      data: {
        tenantId,
        code: normalizedCode,
        name: name?.trim() ?? null,
      },
    });

    return NextResponse.json(unit, { status: 201 });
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
    logError('[POST /api/units]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
