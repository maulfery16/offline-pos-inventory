export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { parseProfitRange } from '@/features/reports/profitRange';
import { logError } from '@/core/observability/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/reports/profit?from=&to=&branchId=
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const jwtBranchId = request.headers.get('x-branch-id');
    if (!tenantId || !jwtBranchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    const { searchParams } = request.nextUrl;
    const from = searchParams.get('from');
    const to = searchParams.get('to');
    const range = parseProfitRange(from, to);
    if (!range) {
      return NextResponse.json(
        { error: 'Rentang tanggal tidak valid (YYYY-MM-DD atau ISO)' },
        { status: 400 }
      );
    }
    const { fromDate, toDate } = range;

    const requestedBranch = searchParams.get('branchId');
    let branchIdParam: string | null = jwtBranchId;
    if (requestedBranch === 'all') {
      if (auth.payload.role !== 'owner') {
        return NextResponse.json({ error: 'Hanya owner dapat melihat semua cabang' }, { status: 403 });
      }
      branchIdParam = null;
    } else if (requestedBranch && requestedBranch !== jwtBranchId) {
      if (auth.payload.role !== 'owner') {
        return NextResponse.json({ error: 'Tidak boleh melihat cabang lain' }, { status: 403 });
      }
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

    const transactions = await prisma.transaction.findMany({
      where: {
        tenantId,
        ...(branchIdParam ? { branchId: branchIdParam } : {}),
        status: { not: 'void' },
        transactionDate: { gte: fromDate, lte: toDate },
      },
      include: {
        items: {
          include: {
            product: {
              select: { name: true, sku: true },
            },
            batchesApplied: {
              include: {
                inventoryBatch: {
                  select: { unitCost: true },
                },
              },
            },
          },
        },
      },
    });
    let totalRevenue = 0;
    let totalCOGS = 0;
    const dailyMap = new Map<string, { date: string; revenue: number; grossProfit: number; transactionCount: number }>();
    const branchMap = new Map<string, { branchId: string; transactionCount: number; totalRevenue: number; grossProfit: number }>();

    // Aggregate by productId so each product appears once in the summary
    const productMap = new Map<string, {
      productId: string;
      productName: string;
      sku: string;
      quantity: number;
      revenue: number;
      cogs: number;
      grossProfit: number;
    }>();

    for (const tx of transactions) {
      let txRevenue = 0;
      let txCogs = 0;
      for (const item of tx.items) {
        const revenue = item.quantity * Number(item.sellingPrice) - Number(item.discountAmount);
        const cogs = item.batchesApplied.reduce((sum: number, b: { qtyDeducted: number; inventoryBatch: { unitCost: unknown } }) => {
          return sum + b.qtyDeducted * Number(b.inventoryBatch.unitCost);
        }, 0);
        const grossProfit = revenue - cogs;

        totalRevenue += revenue;
        totalCOGS += cogs;
        txRevenue += revenue;
        txCogs += cogs;

        const existing = productMap.get(item.productId);
        if (existing) {
          existing.quantity += item.quantity;
          existing.revenue += revenue;
          existing.cogs += cogs;
          existing.grossProfit += grossProfit;
        } else {
          productMap.set(item.productId, {
            productId: item.productId,
            productName: item.product?.name ?? '—',
            sku: item.product?.sku ?? item.productId,
            quantity: item.quantity,
            revenue,
            cogs,
            grossProfit,
          });
        }
      }
      const dayKey = new Date(tx.transactionDate.getTime() + 7 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const day = dailyMap.get(dayKey) ?? {
        date: dayKey,
        revenue: 0,
        grossProfit: 0,
        transactionCount: 0,
      };
      day.revenue += txRevenue;
      day.grossProfit += txRevenue - txCogs;
      day.transactionCount += 1;
      dailyMap.set(dayKey, day);

      const branch = branchMap.get(tx.branchId) ?? {
        branchId: tx.branchId,
        transactionCount: 0,
        totalRevenue: 0,
        grossProfit: 0,
      };
      branch.transactionCount += 1;
      branch.totalRevenue += txRevenue;
      branch.grossProfit += txRevenue - txCogs;
      branchMap.set(tx.branchId, branch);
    }

    const itemSummary = Array.from(productMap.values());
    const branchIds = Array.from(branchMap.keys());
    const branches = branchIds.length
      ? await prisma.branch.findMany({
          where: { id: { in: branchIds }, tenantId },
          select: { id: true, name: true },
        })
      : [];
    const branchNameById = new Map(branches.map((b) => [b.id, b.name]));
    const daily = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const branchBreakdown = Array.from(branchMap.values())
      .map((row) => ({
        ...row,
        branchName: branchNameById.get(row.branchId) ?? row.branchId,
      }))
      .sort((a, b) => b.totalRevenue - a.totalRevenue);
    // Payment method breakdown — sum totalAmount per method
    const paymentBreakdown = { tunai: 0, qris: 0, kartu: 0 };
    const cashierMap = new Map<string, { transactionCount: number; totalRevenue: number }>();
    const customerMap = new Map<string, { transactionCount: number; totalRevenue: number }>();
    for (const tx of transactions) {
      const method = tx.paymentMethod.toLowerCase();
      const amount = Number(tx.totalAmount);
      if (method === 'tunai') paymentBreakdown.tunai += amount;
      else if (method === 'qris') paymentBreakdown.qris += amount;
      else if (method === 'kartu') paymentBreakdown.kartu += amount;

      const cashierKey = tx.cashierId ?? 'unknown';
      const cashier = cashierMap.get(cashierKey) ?? { transactionCount: 0, totalRevenue: 0 };
      cashier.transactionCount += 1;
      cashier.totalRevenue += amount;
      cashierMap.set(cashierKey, cashier);

      const customerKey = tx.customerId ?? 'walk-in';
      const customer = customerMap.get(customerKey) ?? { transactionCount: 0, totalRevenue: 0 };
      customer.transactionCount += 1;
      customer.totalRevenue += amount;
      customerMap.set(customerKey, customer);
    }

    const cashierIds = Array.from(cashierMap.keys()).filter((id) => id !== 'unknown');
    const customerIds = Array.from(customerMap.keys()).filter((id) => id !== 'walk-in');
    const [cashiers, customers] = await Promise.all([
      cashierIds.length
        ? prisma.user.findMany({
            where: { id: { in: cashierIds }, tenantId },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      customerIds.length
        ? prisma.customer.findMany({
            where: { id: { in: customerIds }, tenantId },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
    ]);
    const cashierNameById = new Map(cashiers.map((c) => [c.id, c.name]));
    const customerNameById = new Map(customers.map((c) => [c.id, c.name]));
    const cashierBreakdown = Array.from(cashierMap.entries())
      .map(([cashierId, row]) => ({
        cashierId: cashierId === 'unknown' ? null : cashierId,
        cashierName: cashierNameById.get(cashierId) ?? 'Tidak diketahui',
        ...row,
      }))
      .sort((a, b) => b.totalRevenue - a.totalRevenue);
    const customerBreakdown = Array.from(customerMap.entries())
      .map(([customerId, row]) => ({
        customerId: customerId === 'walk-in' ? null : customerId,
        customerName: customerNameById.get(customerId) ?? 'Umum',
        ...row,
      }))
      .sort((a, b) => b.totalRevenue - a.totalRevenue);

    return NextResponse.json({
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      branchId: branchIdParam,
      totalRevenue,
      totalCOGS,
      grossProfit: totalRevenue - totalCOGS,
      grossMarginPct:
        totalRevenue > 0
          ? (((totalRevenue - totalCOGS) / totalRevenue) * 100).toFixed(2)
          : '0.00',
      transactionCount: transactions.length,
      paymentBreakdown,
      items: itemSummary,
      daily,
      branchBreakdown,
      cashierBreakdown,
      customerBreakdown,
    });
  } catch (error) {
    logError('[GET /api/reports/profit]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
