export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { requireRole } from '@/core/auth/requireRole';
// GET /api/reports/profit?from=&to=&branchId=
export async function GET(request: NextRequest) {
  try {
    const denied = await requireRole(request, ['admin', 'owner']);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const jwtBranchId = request.headers.get('x-branch-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }
    const { searchParams } = request.nextUrl;
    const from = searchParams.get('from');
    const to = searchParams.get('to');
    const branchIdParam = searchParams.get('branchId') ?? jwtBranchId;
    if (!from || !to) {
      return NextResponse.json(
        { error: 'Missing required params: from, to (ISO date strings)' },
        { status: 400 }
      );
    }
    const fromDate = new Date(from);
    const toDate = new Date(to);
    toDate.setHours(23, 59, 59, 999); // include end of day
    const transactions = await prisma.transaction.findMany({
      where: {
        tenantId,
        ...(branchIdParam ? { branchId: branchIdParam } : {}),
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
      for (const item of tx.items) {
        const revenue = item.quantity * Number(item.sellingPrice) - Number(item.discountAmount);
        const cogs = item.batchesApplied.reduce((sum: number, b: { qtyDeducted: number; inventoryBatch: { unitCost: unknown } }) => {
          return sum + b.qtyDeducted * Number(b.inventoryBatch.unitCost);
        }, 0);
        const grossProfit = revenue - cogs;

        totalRevenue += revenue;
        totalCOGS += cogs;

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
    }

    const itemSummary = Array.from(productMap.values());
    // Payment method breakdown — sum totalAmount per method
    const paymentBreakdown = { tunai: 0, qris: 0, kartu: 0 };
    for (const tx of transactions) {
      const method = tx.paymentMethod.toLowerCase();
      const amount = Number(tx.totalAmount);
      if (method === 'tunai') paymentBreakdown.tunai += amount;
      else if (method === 'qris') paymentBreakdown.qris += amount;
      else if (method === 'kartu') paymentBreakdown.kartu += amount;
    }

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
    });
  } catch (error) {
    console.error('[GET /api/reports/profit]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
