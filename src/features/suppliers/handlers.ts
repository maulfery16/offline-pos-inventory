/**
 * Server-side data access and mutation helpers for suppliers.
 */

import { Prisma } from '@prisma/client';
import type { Supplier } from '@prisma/client';

import { prisma } from '@/core/db/prisma';
import { nextCodeFromMax } from '@/shared/utils/sequenceCode';
import type { SupplierInput } from './schemas';

export type SortField = 'code' | 'name';

const CODE_PREFIX = 'SP';

/** Highest numeric SP suffix for this tenant, including soft-deleted rows. */
async function getMaxSupplierSuffix(tenantId: string): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ max: number | null }>>`
    SELECT COALESCE(MAX(CAST(SUBSTRING(code FROM 3) AS INTEGER)), 0)::int AS max
    FROM suppliers
    WHERE tenant_id = ${tenantId}::uuid
      AND code ~ '^SP[0-9]{1,9}$'
  `;
  return rows[0]?.max ?? 0;
}

/** Custom error for code conflict after all retries */
export class CodeConflictError extends Error {
  constructor() {
    super('Gagal generate kode supplier unik setelah 3 percobaan');
    this.name = 'CodeConflictError';
  }
}

/**
 * Preview the next supplier code for a tenant.
 * Considers ALL codes including soft-deleted to prevent reuse.
 */
export async function getNextCodePreview(tenantId: string): Promise<string> {
  return nextCodeFromMax(await getMaxSupplierSuffix(tenantId), CODE_PREFIX);
}

/**
 * Atomically create a supplier with auto-generated code.
 * Retries up to 3 times on P2002 unique-constraint violation.
 * Throws CodeConflictError after 3 failures.
 */
export async function createSupplier(
  tenantId: string,
  input: SupplierInput,
): Promise<Supplier> {
  let attempt = 0;
  while (attempt < 3) {
    const code = nextCodeFromMax(await getMaxSupplierSuffix(tenantId), CODE_PREFIX);
    try {
      return await prisma.supplier.create({
        data: {
          tenantId,
          code,
          name: input.name,
          address: input.address ?? null,
          phone: input.phone ? input.phone : null,
          email: input.email ? input.email : null,
          provinceId: input.provinceId ?? null,
          regencyId: input.regencyId ?? null,
          districtId: input.districtId ?? null,
          villageId: input.villageId ?? null,
        },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        attempt++;
        continue;
      }
      throw e;
    }
  }
  throw new CodeConflictError();
}

/**
 * Update a supplier. Strips `code` (immutable).
 * Throws Error('NOT_FOUND') if no active record matches id+tenantId.
 */
export async function updateSupplier(
  tenantId: string,
  id: string,
  input: Partial<SupplierInput>,
): Promise<Supplier> {
  const existing = await prisma.supplier.findFirst({
    where: { id, tenantId, deletedAt: null },
  });
  if (!existing) {
    throw new Error('NOT_FOUND');
  }

  return prisma.supplier.update({
    where: { id },
    data: {
      name: input.name,
      address: input.address ?? null,
      phone: input.phone ? input.phone : null,
      email: input.email ? input.email : null,
      provinceId: input.provinceId ?? null,
      regencyId: input.regencyId ?? null,
      districtId: input.districtId ?? null,
      villageId: input.villageId ?? null,
    },
  });
}

/**
 * Soft-delete a supplier. Idempotent: returns null if already deleted or not found.
 */
export async function softDeleteSupplier(
  tenantId: string,
  id: string,
): Promise<Supplier | null> {
  const result = await prisma.supplier.updateMany({
    where: { id, tenantId, deletedAt: null },
    data: { deletedAt: new Date() },
  });

  if (result.count === 0) {
    return null;
  }

  return prisma.supplier.findUnique({ where: { id } });
}
