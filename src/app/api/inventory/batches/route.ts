export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { requireActiveDevice } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
import { buildPagination, parsePagination } from '@/shared/utils/pagination';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface BatchRow {
  key: string;
  batchId: string | null;
  productId: string;
  productName: string;
  sku: string;
  unitId: string | null;
  unitCode: string | null;
  categoryId: string | null;
  categoryName: string | null;
  rack: string | null;
  batchNumber: string | null;
  expiryDate: Date | null;
  currentQty: number;
  isBlocked: boolean;
  baseBarcode: string | null;
  barcode: string | null;
}

// GET /api/inventory/batches — paginated branch batches for operational screens.
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    const branchId = request.headers.get('x-branch-id');
    if (!tenantId || !branchId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const { page, limit, skip } = parsePagination(searchParams);
    const search = (searchParams.get('search') ?? '').trim();
    const includeEmpty = searchParams.get('includeEmpty') === '1';
    const positiveOnly = searchParams.get('positiveOnly') === '1';
    const categoryParam = searchParams.get('categoryId');
    const categoryId = categoryParam && UUID_RE.test(categoryParam) ? categoryParam : null;
    const rack = (searchParams.get('rack') ?? '').trim();
    const batchParam = searchParams.get('batchId');
    const batchId = batchParam && UUID_RE.test(batchParam) ? batchParam : null;
    const pattern = `%${search}%`;

    const batchConditions = [
      Prisma.sql`b."tenantId" = ${tenantId}::uuid`,
      Prisma.sql`b."branchId" = ${branchId}::uuid`,
      Prisma.sql`b."deletedAt" IS NULL`,
      Prisma.sql`p."deletedAt" IS NULL`,
      Prisma.sql`p."itemType" NOT IN ('SRV', 'NON-INV')`,
    ];
    if (positiveOnly) batchConditions.push(Prisma.sql`b."currentQty" > 0`);

    const batchRows = Prisma.sql`
      SELECT 'batch:' || b.id AS key, b.id AS "batchId", p.id AS "productId",
        p.name AS "productName", p.sku, p."baseUnitId" AS "unitId", u.code AS "unitCode",
        p."categoryId", c.name AS "categoryName", p.rack, b."batchNumber", b."expiryDate",
        b."currentQty", b."isBlocked", p."baseBarcode", p."barcode"
      FROM inventory_batches b
      JOIN products p ON p.id = b."productId"
      LEFT JOIN units u ON u.id = p."baseUnitId"
      LEFT JOIN categories c ON c.id = p."categoryId" AND c."deletedAt" IS NULL
      WHERE ${Prisma.join(batchConditions, ' AND ')}
    `;

    const emptyConditions = [
      Prisma.sql`p."tenantId" = ${tenantId}::uuid`,
      Prisma.sql`p."deletedAt" IS NULL`,
      Prisma.sql`p."itemType" NOT IN ('SRV', 'NON-INV')`,
      Prisma.sql`EXISTS (
        SELECT 1 FROM product_branches pb
        WHERE pb."tenantId" = ${tenantId}::uuid
          AND pb."branchId" = ${branchId}::uuid
          AND pb."productId" = p.id
      )`,
    ];
    if (categoryId) emptyConditions.push(Prisma.sql`p."categoryId" = ${categoryId}::uuid`);
    if (rack) emptyConditions.push(Prisma.sql`p.rack = ${rack}`);
    if (search) {
      emptyConditions.push(
        Prisma.sql`(
          p.name ILIKE ${pattern}
          OR p.sku ILIKE ${pattern}
          OR p."baseBarcode" ILIKE ${pattern}
          OR p.barcode ILIKE ${pattern}
          OR EXISTS (
            SELECT 1 FROM unit_conversions uc
            WHERE uc."productId" = p.id AND uc."deletedAt" IS NULL AND uc.barcode ILIKE ${pattern}
          )
        )`,
      );
    }

    const emptyRows = includeEmpty
      ? Prisma.sql`
          UNION ALL
          SELECT 'new:' || p.id AS key, NULL AS "batchId", p.id AS "productId",
            p.name AS "productName", p.sku, p."baseUnitId" AS "unitId", u.code AS "unitCode",
            p."categoryId", c.name AS "categoryName", p.rack, NULL AS "batchNumber", NULL AS "expiryDate",
            0 AS "currentQty", false AS "isBlocked", p."baseBarcode", p.barcode
          FROM products p
          LEFT JOIN units u ON u.id = p."baseUnitId"
          LEFT JOIN categories c ON c.id = p."categoryId" AND c."deletedAt" IS NULL
          WHERE ${Prisma.join(emptyConditions, ' AND ')}
            AND NOT EXISTS (
              SELECT 1 FROM inventory_batches b
              WHERE b."productId" = p.id
                AND b."tenantId" = ${tenantId}::uuid
                AND b."branchId" = ${branchId}::uuid
                AND b."deletedAt" IS NULL
            )
        `
      : Prisma.empty;

    const outerConditions: Prisma.Sql[] = [];
    if (search) {
      outerConditions.push(
        Prisma.sql`(
          r."productName" ILIKE ${pattern}
          OR r.sku ILIKE ${pattern}
          OR r."batchNumber" ILIKE ${pattern}
          OR r."baseBarcode" ILIKE ${pattern}
          OR r.barcode ILIKE ${pattern}
          OR EXISTS (
            SELECT 1 FROM unit_conversions uc
            WHERE uc."productId" = r."productId" AND uc."deletedAt" IS NULL AND uc.barcode ILIKE ${pattern}
          )
        )`,
      );
    }
    if (categoryId) outerConditions.push(Prisma.sql`r."categoryId" = ${categoryId}::uuid`);
    if (rack) outerConditions.push(Prisma.sql`r.rack = ${rack}`);
    if (batchId) outerConditions.push(Prisma.sql`r."batchId" = ${batchId}::uuid`);
    const outerWhere = outerConditions.length
      ? Prisma.sql`WHERE ${Prisma.join(outerConditions, ' AND ')}`
      : Prisma.empty;

    const unionQuery = Prisma.sql`${batchRows} ${emptyRows}`;

    const [rows, countRows, rackRows] = await Promise.all([
      prisma.$queryRaw<BatchRow[]>`
        WITH rows AS (${unionQuery})
        SELECT * FROM rows r
        ${outerWhere}
        ORDER BY r."productName" ASC, r."expiryDate" ASC NULLS LAST, r."batchNumber" ASC NULLS LAST, r.key ASC
        LIMIT ${limit} OFFSET ${skip}
      `,
      prisma.$queryRaw<Array<{ total: number }>>`
        WITH rows AS (${unionQuery})
        SELECT COUNT(*)::int AS total FROM rows r ${outerWhere}
      `,
      includeEmpty
        ? prisma.$queryRaw<Array<{ rack: string }>>`
            SELECT DISTINCT p.rack FROM products p
            WHERE p."tenantId" = ${tenantId}::uuid AND p."deletedAt" IS NULL
              AND p."itemType" NOT IN ('SRV', 'NON-INV') AND p.rack IS NOT NULL AND p.rack <> ''
              AND (
                EXISTS (
                  SELECT 1 FROM product_branches pb
                  WHERE pb."tenantId" = ${tenantId}::uuid
                    AND pb."branchId" = ${branchId}::uuid
                    AND pb."productId" = p.id
                )
                OR EXISTS (
                  SELECT 1 FROM inventory_batches b
                  WHERE b."tenantId" = ${tenantId}::uuid
                    AND b."branchId" = ${branchId}::uuid
                    AND b."productId" = p.id
                    AND b."deletedAt" IS NULL
                )
              )
            ORDER BY p.rack ASC
          `
        : Promise.resolve([]),
    ]);

    const total = countRows[0]?.total ?? 0;

    return NextResponse.json({
      data: rows,
      pagination: buildPagination(page, limit, total),
      ...(includeEmpty ? { racks: rackRows.map((row) => row.rack) } : {}),
    });
  } catch (error) {
    logError('[GET /api/inventory/batches]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
