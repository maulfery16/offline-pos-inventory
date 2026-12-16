export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/core/db/prisma';
import { authenticateSession } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';

// POST /api/auth/change-password — admin/owner changes own login password.
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateSession(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = auth.payload.tenantId;
    const userId = auth.payload.userId;
    if (!userId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    let body: { currentPassword?: unknown; newPassword?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!currentPassword || newPassword.length < 8) {
      return NextResponse.json(
        { error: 'Kata sandi saat ini wajib diisi dan kata sandi baru minimal 8 karakter' },
        { status: 400 },
      );
    }
    const user = await prisma.user.findFirst({
      where: { id: userId, tenantId, isActive: true, deletedAt: null },
      select: { id: true, name: true, role: true, branchId: true, passwordHash: true },
    });
    if (!user || !user.passwordHash) {
      return NextResponse.json({ error: 'Akun tidak ditemukan' }, { status: 404 });
    }
    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: 'Kata sandi saat ini salah' }, { status: 401 });
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
    await writeAudit({
      tenantId,
      branchId: user.branchId,
      userId: user.id,
      userName: user.name,
      role: user.role,
      action: 'user.change_password',
      entityType: 'user',
      entityId: user.id,
      request,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError('[POST /api/auth/change-password]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
