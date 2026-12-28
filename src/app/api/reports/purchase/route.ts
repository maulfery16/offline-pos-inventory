export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { parseProfitRange } from '@/features/reports/profitRange';
import { wibDate } from '@/features/reports/reportRange';
import { summarizePurchases } from '@/features/reports/purchaseSummary';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/reports/purchase?from=&to=&branchId=
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const jwtBranchId = request.headers.get('x-branch-id');
    if (!tenantId || !jwtBranchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const range = parseProfitRange(searchParams.get('from'), searchParams.get('to'));
    if (!range) {
      return NextResponse.json(
        { error: 'Rentang tanggal tidak valid (YYYY-MM-DD atau ISO)' },
        { status: 400 },
      );
    }
    const { fromDate, toDate } = range;

    const requestedBranch = searchParams.get('branchId');
    let branchIdParam: string | null = jwtBranchId;
    if (requestedBranch === 'all') {
      branchIdParam = null;
    } else if (requestedBranch && requestedBranch !== jwtBranchId) {
      if (!UUID_RE.test(requestedBranch)) {
        return NextResponse.json({ error: 'Cabang tidak valid' }, { status: 400 });
      }
      const branch = await prisma.branch.findFirst({
        where: { id: requestedBranch, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) {
        return NextResponse.json({ error: 'Cabang tidak ditemukan' }, { status: 404 });
      }
      branchIdParam = requestedBranch;
    }

    const branchFilter = branchIdParam ? { branchId: branchIdParam } : {};
    const [receipts, credits] = await Promise.all([
      prisma.goodsReceipt.findMany({
        where: {
          tenantId,
          ...branchFilter,
          receivedDate: { gte: fromDate, lte: toDate },
        },
        include: {
          supplier: { select: { name: true } },
          batches: {
            select: {
              productId: true,
              initialQty: true,
              unitCost: true,
              product: { select: { sku: true, name: true } },
            },
          },
        },
      }),
      prisma.supplierCredit.findMany({
        where: {
          tenantId,
          ...branchFilter,
          status: 'posted',
          creditDate: { gte: fromDate, lte: toDate },
        },
        select: {
          id: true,
          documentNumber: true,
          supplierName: true,
          creditDate: true,
          totalCost: true,
        },
      }),
    ]);

    return NextResponse.json({
      from: wibDate(fromDate.getTime()),
      to: wibDate(toDate.getTime()),
      branchId: branchIdParam,
      ...summarizePurchases(receipts, credits),
    });
  } catch (error) {
    logError('[GET /api/reports/purchase]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
