export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/core/db/prisma';
import { authenticateRequest, authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/users?role=kasir&page=&limit=
// tenantId is injected by middleware from the verified JWT — never read from body.
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const role = searchParams.get('role') ?? undefined;
    const search = searchParams.get('search')?.trim() ?? '';
    const isOwner = auth.payload.role === 'owner';
    const { page, limit, skip } = parsePagination(searchParams, 10, 200);
    const where = {
      tenantId,
      deletedAt: null,
      ...(role ? { role } : {}),
      ...(!isOwner && branchId ? { branchId } : {}),
      ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}),
    };

    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        select: {
          id: true,
          name: true,
          role: true,
          branchId: true,
          isActive: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return NextResponse.json({
      data: users,
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/users]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/users
// Creates a cashier. PIN is validated and hashed on the server.
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const jwtBranchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body: { name?: unknown; pin?: unknown; branchId?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const pin = typeof body.pin === 'string' ? body.pin : '';

    if (!name) {
      return NextResponse.json({ error: 'Nama kasir wajib diisi' }, { status: 400 });
    }
    if (!/^\d{4,6}$/.test(pin)) {
      return NextResponse.json({ error: 'PIN harus berupa angka 4–6 digit' }, { status: 400 });
    }

    const requestedBranch = typeof body.branchId === 'string' ? body.branchId : null;
    if (requestedBranch && requestedBranch !== jwtBranchId && auth.payload.role !== 'owner') {
      return NextResponse.json(
        { error: 'Hanya owner yang dapat membuat kasir untuk cabang lain' },
        { status: 403 },
      );
    }
    const branchId = requestedBranch || jwtBranchId;
    if (!branchId || !UUID_RE.test(branchId)) {
      return NextResponse.json({ error: 'Cabang tidak valid' }, { status: 400 });
    }
    const branch = await prisma.branch.findFirst({
      where: { id: branchId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!branch) {
      return NextResponse.json({ error: 'Branch not found or unauthorized' }, { status: 403 });
    }

    const pinHash = await bcrypt.hash(pin, 10);
    const user = await prisma.user.create({
      data: {
        tenantId,
        branchId,
        name,
        pinHash,
        role: 'kasir',
        isActive: true,
      },
      select: { id: true, name: true, role: true, branchId: true, isActive: true, createdAt: true },
    });

    await writeAudit({
      tenantId,
      branchId: user.branchId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'user.create',
      entityType: 'user',
      entityId: user.id,
      metadata: { role: user.role, name: user.name },
      request,
    });

    return NextResponse.json({ data: user }, { status: 201 });
  } catch (error) {
    logError('[POST /api/users]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
