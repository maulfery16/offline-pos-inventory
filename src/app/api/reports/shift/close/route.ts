export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { summarizeShift } from '@/features/reports/shiftSummary';
import { getOpenShiftSummary } from '@/features/reports/getOpenShiftSummary';
import { logError } from '@/core/observability/logger';
import { writeAudit } from '@/core/audit/logAudit';

// POST /api/reports/shift/close
// Body: { cashAmount: number, note?: string }
// The shift window is per device (one till). Expected cash and status are
// computed from the same transaction set as GET /api/reports/shift/open.
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner', 'kasir']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    const deviceId = request.headers.get('x-device-id');

    if (!tenantId || !branchId || !deviceId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    let body: { cashAmount?: unknown; note?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Format permintaan tidak valid' }, { status: 400 });
    }
    const { cashAmount, note } = body;

    if (typeof cashAmount !== 'number' || !Number.isFinite(cashAmount) || cashAmount < 0) {
      return NextResponse.json(
        { error: 'Missing required field: cashAmount (number >= 0)' },
        { status: 400 }
      );
    }

    const summary = await getOpenShiftSummary(prisma, tenantId, branchId, deviceId);
    const totals = summarizeShift(summary.transactions);
    const cashSales = totals.expectedCash;
    const expectedCash =
      Math.round((cashSales + summary.openingCash + summary.cashIn - summary.cashOut) * 100) / 100;
    const variance = Math.round((cashAmount - expectedCash) * 100) / 100;
    const resolvedStatus = Math.abs(variance) < 0.005 ? 'ok' : 'review';

    const shiftReport = await prisma.shiftReport.create({
      data: {
        tenantId,
        branchId,
        expectedCash,
        physicalCash: cashAmount,
        variance,
        openingCash: summary.openingCash,
        cashIn: summary.cashIn,
        cashOut: summary.cashOut,
        status: resolvedStatus,
        note: typeof note === 'string' && note.trim() ? note.trim() : null,
        closedByDeviceId: deviceId,
        transactionCount: totals.transactionCount,
        totalRevenue: totals.totalRevenue,
      },
    });

    await writeAudit({
      tenantId,
      branchId,
      userId: auth.payload.userId,
      userName: auth.payload.userName,
      role: auth.payload.role,
      action: 'shift.close',
      entityType: 'shift_report',
      entityId: shiftReport.id,
      metadata: { expectedCash, physicalCash: cashAmount, variance, status: resolvedStatus },
      request,
    });

    return NextResponse.json({
      success: true,
      shiftReportId: shiftReport.id,
      closedAt: shiftReport.closedAt,
      expectedCash,
      physicalCash: cashAmount,
      variance,
      openingCash: summary.openingCash,
      cashIn: summary.cashIn,
      cashOut: summary.cashOut,
      transactionCount: totals.transactionCount,
      totalRevenue: totals.totalRevenue,
      paymentBreakdown: totals.paymentBreakdown,
      status: resolvedStatus,
    });
  } catch (error) {
    logError('[POST /api/reports/shift/close]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
