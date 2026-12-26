export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';

// PATCH /api/users/[id]
// Allows updating isActive, name, and resetting PIN. tenantId always from JWT.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const existing = await prisma.user.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    if (auth.payload.role !== 'owner' && existing.branchId !== branchId) {
      return NextResponse.json(
        { error: 'Tidak boleh mengubah user cabang lain' },
        { status: 403 },
      );
    }

    let body: { isActive?: unknown; name?: unknown; pin?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const { isActive, name, pin } = body;

    if (existing.role === 'owner' && auth.payload.role !== 'owner') {
      return NextResponse.json({ error: 'Hanya owner yang dapat mengubah akun owner' }, { status: 403 });
    }
    if (isActive === false && auth.payload.userId === existing.id) {
      return NextResponse.json({ error: 'Tidak dapat menonaktifkan akun sendiri' }, { status: 400 });
    }
    if (isActive === false && existing.role === 'owner') {
      // Prevent locking the tenant out of owner access.
      const otherOwners = await prisma.user.count({
        where: {
          tenantId,
          role: 'owner',
          isActive: true,
          deletedAt: null,
          NOT: { id: existing.id },
        },
      });
      if (otherOwners === 0) {
        return NextResponse.json({ error: 'Owner aktif terakhir tidak dapat dinonaktifkan' }, { status: 400 });
      }
    }

    const data: { isActive?: boolean; name?: string; pinHash?: string } = {};
    if (typeof isActive === 'boolean') data.isActive = isActive;
    if (typeof name === 'string' && name.trim()) data.name = name.trim();
    if (pin !== undefined) {
      if (typeof pin !== 'string' || !/^\d{4,6}$/.test(pin)) {
        return NextResponse.json({ error: 'PIN harus berupa angka 4–6 digit' }, { status: 400 });
      }
      data.pinHash = await bcrypt.hash(pin, 10);
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Tidak ada perubahan' }, { status: 400 });
    }

    const updated = await prisma.user.update({
      where: { id },
      data,
      select: { id: true, name: true, role: true, branchId: true, isActive: true, createdAt: true },
    });

    await writeAudit({
      tenantId,
      branchId: updated.branchId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: pin !== undefined ? 'user.reset_pin' : 'user.update',
      entityType: 'user',
      entityId: id,
      metadata: {
        fields: Object.keys(data),
        isActive: updated.isActive,
      },
      request,
    });

    return NextResponse.json({ data: updated });
  } catch (error) {
    logError('[PATCH /api/users/[id]]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
