export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { summarizeShift } from '@/features/reports/shiftSummary';
import { getOpenShiftSummary } from '@/features/reports/getOpenShiftSummary';
import { logError } from '@/core/observability/logger';

// GET /api/reports/shift/open
// Open shift summary for the current device, matching what /close records.
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner', 'kasir']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    const deviceId = request.headers.get('x-device-id');
    if (!tenantId || !branchId || !deviceId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const summary = await getOpenShiftSummary(prisma, tenantId, branchId, deviceId);
    const totals = summarizeShift(summary.transactions);
    return NextResponse.json({
      since: summary.since,
      ...totals,
      cashSales: totals.expectedCash,
      openingCash: summary.openingCash,
      cashIn: summary.cashIn,
      cashOut: summary.cashOut,
      expectedCash: totals.expectedCash + summary.openingCash + summary.cashIn - summary.cashOut,
    });
  } catch (error) {
    logError('[GET /api/reports/shift/open]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
