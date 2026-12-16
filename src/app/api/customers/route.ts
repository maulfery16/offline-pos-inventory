/** Feature: master-pelanggan, Task 5.1 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { customerSchema } from '@/features/customers/schemas';
import { requireActiveDevice, requireRole } from '@/core/auth/requireRole';
import {
  createCustomer,
  CodeConflictError,
} from '@/features/customers/handlers';
import { logError } from '@/core/observability/logger';

const VALID_PAGE_SIZES = [10, 25, 50] as const;
const VALID_SORTS = ['code', 'name'] as const;
const VALID_ORDERS = ['asc', 'desc'] as const;

// GET /api/customers
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const q = searchParams.get('q') ?? undefined;
    const customerGroupId = searchParams.get('customerGroupId') ?? undefined;

    const rawPage = parseInt(searchParams.get('page') ?? '1', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

    const rawPageSize = parseInt(searchParams.get('pageSize') ?? '25', 10);
    const pageSize = (VALID_PAGE_SIZES as readonly number[]).includes(rawPageSize)
      ? rawPageSize
      : 25;

    const rawSort = searchParams.get('sort') ?? 'code';
    const sort = (VALID_SORTS as readonly string[]).includes(rawSort)
      ? (rawSort as 'code' | 'name')
      : 'code';

    const rawOrder = searchParams.get('order') ?? 'asc';
    const order = (VALID_ORDERS as readonly string[]).includes(rawOrder)
      ? (rawOrder as 'asc' | 'desc')
      : 'asc';

    const where = {
      tenantId,
      deletedAt: null,
      ...(customerGroupId ? { customerGroupId } : {}),
      ...(q?.trim()
        ? {
            OR: [
              { code: { contains: q, mode: 'insensitive' as const } },
              { name: { contains: q, mode: 'insensitive' as const } },
              { phone: { contains: q, mode: 'insensitive' as const } },
              { email: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        where,
        orderBy: { [sort]: order },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          tenantId: true,
          code: true,
          name: true,
          address: true,
          phone: true,
          email: true,
          provinsiId: true,
          kabupatenId: true,
          kecamatanId: true,
          kelurahanId: true,
          customerGroupId: true,
          discountType: true,
          createdAt: true,
          updatedAt: true,
          deletedAt: true,
          customerGroup: { select: { name: true } },
        },
      }),
    ]);

    const data = rows.map((r) => ({
      ...r,
      customerGroupName: r.customerGroup?.name ?? null,
      customerGroup: undefined,
    }));

    return NextResponse.json({
      data,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    });
  } catch (error) {
    logError('[GET /api/customers]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/customers
export async function POST(request: NextRequest) {
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const body = await request.json();

    // Strip server-only fields before validation
    const { tenantId: _t, code: _c, ...rest } = body;

    const parsed = customerSchema.safeParse(rest);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Validasi gagal',
          fields: parsed.error.issues.map((i) => ({
            field: i.path.join('.'),
            message: i.message,
          })),
        },
        { status: 400 },
      );
    }

    const validatedInput = parsed.data;

    // customerGroupId is required at DB level; return a clear 400 if missing
    if (!validatedInput.customerGroupId) {
      return NextResponse.json(
        { error: 'Validasi gagal', fields: [{ field: 'customerGroupId', message: 'Grup pelanggan wajib dipilih' }] },
        { status: 400 },
      );
    }

    // Validate customerGroupId belongs to tenant and is not soft-deleted
    const group = await prisma.customerGroup.findFirst({
      where: {
        id: validatedInput.customerGroupId,
        tenantId,
        deletedAt: null,
      },
    });
    if (!group) {
      return NextResponse.json(
        { error: 'customerGroupId tidak valid', field: 'customerGroupId' },
        { status: 400 },
      );
    }

    // If group has a discount, discountType must be specified
    const groupDiscount = Number(group.discount);
    if (groupDiscount > 0 && !validatedInput.discountType) {
      return NextResponse.json(
        {
          error: 'Validasi gagal',
          fields: [{ field: 'discountType', message: 'Tipe potongan wajib untuk grup dengan potongan' }],
        },
        { status: 400 },
      );
    }

    const customer = await createCustomer(tenantId, validatedInput);

    return NextResponse.json(customer, { status: 201 });
  } catch (error) {
    if (error instanceof CodeConflictError) {
      return NextResponse.json(
        { error: 'Gagal generate kode unik', field: 'code' },
        { status: 409 },
      );
    }
    logError('[POST /api/customers]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
