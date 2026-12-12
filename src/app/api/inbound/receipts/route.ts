/** Feature: master-supplier — barang masuk receipt history */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';

const VALID_PAGE_SIZES = [10, 25, 50] as const;

// GET /api/inbound/receipts
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const q = searchParams.get('q')?.trim() ?? '';

    const rawPage = parseInt(searchParams.get('page') ?? '1', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

    const rawPageSize = parseInt(searchParams.get('pageSize') ?? '10', 10);
    const pageSize = (VALID_PAGE_SIZES as readonly number[]).includes(rawPageSize)
      ? rawPageSize
      : 10;

    const where: Prisma.GoodsReceiptWhereInput = {
      tenantId,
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
    console.error('[GET /api/inbound/receipts]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
