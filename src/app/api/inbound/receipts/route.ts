/** Feature: master-supplier — barang masuk receipt history */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { authenticateRole } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';

const VALID_PAGE_SIZES = [10, 25, 50] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/inbound/receipts
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRole(request, ['admin', 'owner']);
    if (!auth.ok) return auth.response;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const q = searchParams.get('q')?.trim() ?? '';
    const requestedBranch = searchParams.get('branchId');

    let scopeBranch: string | null = branchId;
    if (requestedBranch && requestedBranch !== branchId) {
      if (auth.payload.role !== 'owner') {
        return NextResponse.json({ error: 'Tidak boleh melihat cabang lain' }, { status: 403 });
      }
      if (requestedBranch === 'all') {
        scopeBranch = null;
      } else {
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
        scopeBranch = requestedBranch;
      }
    }

    const rawPage = parseInt(searchParams.get('page') ?? '1', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

    const rawPageSize = parseInt(searchParams.get('pageSize') ?? '10', 10);
    const pageSize = (VALID_PAGE_SIZES as readonly number[]).includes(rawPageSize)
      ? rawPageSize
      : 10;

    const where: Prisma.GoodsReceiptWhereInput = {
      tenantId,
      ...(scopeBranch ? { branchId: scopeBranch } : {}),
      ...(q
        ? {
            OR: [
              { invoiceNumber: { contains: q, mode: 'insensitive' } },
              { supplier: { name: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.goodsReceipt.count({ where }),
      prisma.goodsReceipt.findMany({
        where,
        orderBy: [{ receivedDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          supplier: { select: { code: true, name: true } },
          branch: { select: { name: true } },
          batches: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              batchNumber: true,
              initialQty: true,
              unitCost: true,
              bonusQty: true,
              discountAmount: true,
              expiryDate: true,
              product: { select: { sku: true, name: true } },
            },
          },
        },
      }),
    ]);

    const data = rows.map((receipt) => {
      const lines = receipt.batches.map((batch) => {
        const unitCost = Number(batch.unitCost);
        return {
          id: batch.id,
          productSku: batch.product.sku,
          productName: batch.product.name,
          batchNumber: batch.batchNumber,
          expiryDate: batch.expiryDate,
          qty: batch.initialQty,
          unitCost,
          subtotal: batch.initialQty * unitCost,
          bonusQty: batch.bonusQty,
          discountAmount: Number(batch.discountAmount),
        };
      });

      return {
        id: receipt.id,
        invoiceNumber: receipt.invoiceNumber,
        receivedDate: receipt.receivedDate,
        createdAt: receipt.createdAt,
        discountAmount: Number(receipt.discountAmount),
        freightCost: Number(receipt.freightCost),
        supplier: receipt.supplier,
        branch: receipt.branch,
        userName: receipt.userName,
        lineCount: lines.length,
        totalQty: lines.reduce((sum, line) => sum + line.qty, 0),
        totalHpp: lines.reduce((sum, line) => sum + line.subtotal, 0),
        lines,
      };
    });

    return NextResponse.json({
      data,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    });
  } catch (error) {
    logError('[GET /api/inbound/receipts]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
