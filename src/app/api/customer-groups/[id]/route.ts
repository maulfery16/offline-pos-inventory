export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { Prisma } from '@prisma/client';

import { requireRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
// PATCH /api/customer-groups/[id]
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    // Verify ownership and existence
    const existing = await prisma.customerGroup.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Grup tidak ditemukan' }, { status: 404 });
    }

    const body = await request.json();
    const { name, discount, priceLevel } = body;

    const updateData: Prisma.CustomerGroupUpdateInput = {};

    // Validate name if provided
    if (name !== undefined) {
      if (typeof name !== 'string') {
        return NextResponse.json({ error: 'Nama harus string' }, { status: 400 });
      }
      const trimmedName = name.trim();
      if (trimmedName.length === 0 || trimmedName.length > 100) {
        return NextResponse.json(
          { error: 'Nama grup harus 1-100 karakter' },
          { status: 400 }
        );
      }
      updateData.name = trimmedName;
    }

    // Validate discount if provided
    if (discount !== undefined) {
      if (typeof discount !== 'number') {
        return NextResponse.json({ error: 'Potongan harus number' }, { status: 400 });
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
      updateData.discount = new Prisma.Decimal(discount);
    }

    // Validate priceLevel if provided
    if (priceLevel !== undefined) {
      if (typeof priceLevel !== 'number') {
        return NextResponse.json({ error: 'Level harga harus number' }, { status: 400 });
      }
      if (!Number.isInteger(priceLevel) || priceLevel < 1 || priceLevel > 999) {
        return NextResponse.json(
          { error: 'Level harga harus bilangan bulat 1-999' },
          { status: 400 }
        );
      }
      updateData.priceLevel = priceLevel;
    }

    // Note: code is NOT updatable per Requirement 10.3

    await prisma.customerGroup.updateMany({
      where: { id, tenantId },
      data: updateData,
    });
    const updated = await prisma.customerGroup.findFirst({ where: { id, tenantId } });

    return NextResponse.json(updated);
  } catch (error) {
    logError('[PATCH /api/customer-groups/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/customer-groups/[id]
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const denied = await requireRole(request, ['admin']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    // Verify ownership and existence
    const existing = await prisma.customerGroup.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Grup tidak ditemukan' }, { status: 404 });
    }

    // Check for customers referencing this group.
    // The Customer model does not yet have a deletedAt column; count all references.
    // When Customer gains soft-delete support, add `deletedAt: null` to the filter.
    const activeCustomerCount = await prisma.customer.count({
      where: { tenantId, customerGroupId: id },
    });
    if (activeCustomerCount > 0) {
      return NextResponse.json(
        { error: `Grup masih digunakan oleh ${activeCustomerCount} pelanggan aktif` },
        { status: 400 }
      );
    }

    // Soft delete
    await prisma.customerGroup.updateMany({
      where: { id, tenantId },
      data: { deletedAt: new Date() },
    });

    return new NextResponse(null, { status: 204 });
  } catch (error) {
    logError('[DELETE /api/customer-groups/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
