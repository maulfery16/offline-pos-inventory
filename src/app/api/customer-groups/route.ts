export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { Prisma } from '@prisma/client';

import { requireActiveDevice, requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';
// GET /api/customer-groups?page=&limit=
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
    const [total, groups] = await Promise.all([
      prisma.customerGroup.count({ where }),
      prisma.customerGroup.findMany({
        where,
        orderBy: [{ priceLevel: 'asc' }, { code: 'asc' }],
        skip,
        take: limit,
        select: {
          id: true,
          code: true,
          name: true,
          discount: true,
          priceLevel: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    return NextResponse.json({
      data: groups,
      pagination: buildPagination(page, limit, total),
    });
  } catch (error) {
    logError('[GET /api/customer-groups]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/customer-groups
export async function POST(request: NextRequest) {
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const body = await request.json();
    const { code, name, discount, priceLevel } = body;

    // Validate code
    if (!code || typeof code !== 'string') {
      return NextResponse.json({ error: 'Field wajib: code' }, { status: 400 });
    }
    const trimmedCode = code.trim().toUpperCase();
    if (trimmedCode.length === 0 || trimmedCode.length > 20) {
      return NextResponse.json(
        { error: 'Kode harus 1-20 karakter' },
        { status: 400 }
      );
    }
    if (!/^[A-Z0-9_]{1,20}$/.test(trimmedCode)) {
      return NextResponse.json(
        { error: 'Kode hanya boleh huruf besar, angka, dan underscore' },
        { status: 400 }
      );
    }

    // Validate name
    if (!name || typeof name !== 'string') {
      return NextResponse.json({ error: 'Field wajib: name' }, { status: 400 });
    }
    const trimmedName = name.trim();
    if (trimmedName.length === 0 || trimmedName.length > 100) {
      return NextResponse.json(
        { error: 'Nama grup harus 1-100 karakter' },
        { status: 400 }
      );
    }

    // Validate discount
    if (typeof discount !== 'number') {
      return NextResponse.json({ error: 'Field wajib: discount' }, { status: 400 });
    }
    if (discount < 0 || discount > 100) {
      return NextResponse.json(
        { error: 'Potongan harus antara 0 dan 100' },
        { status: 400 }
      );
    }
    // Check max 2 decimals
    const discountStr = discount.toString();
    const decimalPart = discountStr.split('.')[1];
    if (decimalPart && decimalPart.length > 2) {
      return NextResponse.json(
        { error: 'Potongan maksimal 2 desimal' },
        { status: 400 }
      );
    }

    // Validate priceLevel
    if (typeof priceLevel !== 'number') {
      return NextResponse.json({ error: 'Field wajib: priceLevel' }, { status: 400 });
    }
    if (!Number.isInteger(priceLevel) || priceLevel < 1 || priceLevel > 999) {
      return NextResponse.json(
        { error: 'Level harga harus bilangan bulat 1-999' },
        { status: 400 }
      );
    }

    const group = await prisma.customerGroup.create({
      data: {
        tenantId,
        code: trimmedCode,
        name: trimmedName,
        discount: new Prisma.Decimal(discount),
        priceLevel,
      },
    });

    return NextResponse.json(group, { status: 201 });
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code: string }).code === 'P2002'
    ) {
      return NextResponse.json(
        { error: 'Kode sudah digunakan' },
        { status: 409 }
      );
    }
    logError('[POST /api/customer-groups]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
