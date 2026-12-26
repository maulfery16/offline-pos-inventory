export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { authenticateRequest, requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
// GET /api/branches?page=&limit= — list active branches for the authenticated tenant
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    const ownBranchOnly =
      auth.payload.role !== 'owner' &&
      auth.payload.role !== 'device' &&
      Boolean(branchId);
    const { page, limit, skip } = parsePagination(request.nextUrl.searchParams, 10, 200);
    const search = request.nextUrl.searchParams.get('search')?.trim() ?? '';
    const where = {
      tenantId,
      deletedAt: null,
      ...(ownBranchOnly ? { id: branchId! } : {}),
      ...(search
        ? {
            OR: [
              { code: { contains: search, mode: 'insensitive' as const } },
              { name: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, branches] = await Promise.all([
      prisma.branch.count({ where }),
      prisma.branch.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        skip,
        take: limit,
        select: { id: true, name: true, code: true, address: true, createdAt: true },
      }),
    ]);

    return NextResponse.json({
      data: branches,
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/branches]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/branches — create a new branch for the authenticated tenant
export async function POST(request: NextRequest) {
  try {
    const denied = await requireRole(request, ['owner']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const body = await request.json();
    const { name, code, address } = body as { name?: string; code?: string; address?: string };

    if (!name?.trim()) {
      return NextResponse.json({ error: 'Field "name" wajib diisi' }, { status: 400 });
    }
    if (!code?.trim()) {
      return NextResponse.json({ error: 'Field "code" wajib diisi' }, { status: 400 });
    }

    const branch = await prisma.branch.create({
      data: {
        tenantId,
        name: name.trim(),
        code: code.trim().toUpperCase(),
        address: address?.trim() ?? null,
      },
      select: { id: true, name: true, code: true, address: true, createdAt: true },
    });

    return NextResponse.json(branch, { status: 201 });
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code: string }).code === 'P2002'
    ) {
      return NextResponse.json(
        { error: 'Cabang dengan kode ini sudah ada' },
        { status: 409 },
      );
    }
    logError('[POST /api/branches]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
