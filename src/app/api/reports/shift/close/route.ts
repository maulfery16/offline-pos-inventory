export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

import { requireRole } from '@/core/auth/requireRole';
// POST /api/reports/shift/close
// Body: { cashAmount: number, note?: string }
// The shift window is per device (one till), and the status is derived from
// the counted variance. A late-synced sale belongs to the shift that is open
// when it reaches the server, so the window uses the server-side createdAt.
export async function POST(request: NextRequest) {
  try {
    const denied = await requireRole(request, ['admin', 'owner']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    const deviceId = request.headers.get('x-device-id');

    if (!tenantId || !branchId || !deviceId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const body = await request.json();
    const { cashAmount, note } = body;

    if (cashAmount === undefined || cashAmount === null || typeof cashAmount !== 'number') {
      return NextResponse.json(
        { error: 'Missing required field: cashAmount (number)' },
        { status: 400 }
      );
    }

    // Query all transactions since this device's last shift close.
    const lastShift = await prisma.shiftReport.findFirst({
      where: { tenantId, branchId, closedByDeviceId: deviceId },
      orderBy: { closedAt: 'desc' },
    });

    const since = lastShift?.closedAt ?? new Date(0); // beginning of time if no prior shift

    const transactions = await prisma.transaction.findMany({
      where: {
        tenantId,
        branchId,
        deviceId,
        createdAt: { gt: since },
      },
    });

    const cashTransactions = transactions.filter(
      (tx) => tx.paymentMethod.toLowerCase() === 'tunai'
    );

    const expectedCash = cashTransactions.reduce(
      (sum, tx) => sum + Number(tx.totalAmount),
      0
    );

    const totalRevenue = transactions.reduce(
      (sum, tx) => sum + Number(tx.totalAmount),
      0
    );

    const variance = cashAmount - expectedCash;
    const resolvedStatus = Math.abs(variance) < 0.005 ? 'ok' : 'review';

    const shiftReport = await prisma.shiftReport.create({
      data: {
        tenantId,
        branchId,
        expectedCash,
        physicalCash: cashAmount,
        variance,
        status: resolvedStatus,
        note: note ?? null,
        closedByDeviceId: deviceId,
        transactionCount: transactions.length,
        totalRevenue,
      },
    });

    return NextResponse.json({
      success: true,
      shiftReportId: shiftReport.id,
      closedAt: shiftReport.closedAt,
      expectedCash,
      physicalCash: cashAmount,
      variance,
      transactionCount: transactions.length,
      totalRevenue,
      status: resolvedStatus,
    });
  } catch (error) {
    console.error('[POST /api/reports/shift/close]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
