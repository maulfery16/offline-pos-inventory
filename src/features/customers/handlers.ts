/**
 * Server-side data access and mutation helpers for customers.
 */

import { Prisma } from '@prisma/client';
import type { Customer } from '@prisma/client';
import { nextCodeFromMax } from '@/shared/utils/sequenceCode';

export type SortField = 'code' | 'name';

export { parseCodeSuffix, generateNextCode, nextCodeFromMax } from '@/shared/utils/sequenceCode';

/**
 * Filter rows where deletedAt is null (active records)
 */
export function filterActive<T extends { deletedAt: Date | null }>(
  rows: T[],
): T[] {
  return rows.filter((row) => row.deletedAt === null);
}

/**
 * Build Prisma where clause for customer queries
 * Always includes tenantId and deletedAt: null
 * Optional: search query across code, name, phone, email
 */
export function buildCustomerWhere(
  tenantId: string,
  q?: string,
  _sort?: SortField,
): Prisma.CustomerWhereInput {
  const where: Prisma.CustomerWhereInput = {
    tenantId,
    deletedAt: null,
  };

  if (q && q.trim()) {
    where.OR = [
      { code: { contains: q, mode: 'insensitive' } },
      { name: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
    ];
  }

  return where;
}

/** Feature: master-customers, Task 5.4 */

import { prisma } from '@/core/db/prisma';
import type { CustomerInput } from './schemas';

/** Custom error for code conflict after all retries */
export class CodeConflictError extends Error {
  constructor() {
    super('Gagal generate kode pelanggan unik setelah 3 percobaan');
    this.name = 'CodeConflictError';
  }
}

/** Highest numeric PL suffix for this tenant, including soft-deleted rows. */
async function getMaxCustomerSuffix(tenantId: string): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ max: number | null }>>`
    SELECT COALESCE(MAX(CAST(SUBSTRING(code FROM 3) AS INTEGER)), 0)::int AS max
    FROM customers
    WHERE tenant_id = ${tenantId}::uuid
      AND code ~ '^PL[0-9]{1,9}$'
  `;
  return rows[0]?.max ?? 0;
}

/**
 * Preview the next customer code for a tenant.
 * Considers ALL codes including soft-deleted to prevent reuse.
 */
export async function getNextCodePreview(tenantId: string): Promise<string> {
  return nextCodeFromMax(await getMaxCustomerSuffix(tenantId));
}

/**
 * Atomically create a customer with auto-generated code.
 * Retries up to 3 times on P2002 unique-constraint violation.
 * Throws CodeConflictError after 3 failures.
 */
export async function createCustomer(
  tenantId: string,
  input: CustomerInput,
): Promise<Customer> {
  let attempt = 0;
  while (attempt < 3) {
    const code = nextCodeFromMax(await getMaxCustomerSuffix(tenantId));
    try {
      return await prisma.customer.create({
        data: {
          tenantId,
          code,
          name: input.name,
          address: input.address ?? null,
          phone: input.phone,
          email: input.email ? input.email : null,
          provinceId: input.provinceId ?? null,
          regencyId: input.regencyId ?? null,
          districtId: input.districtId ?? null,
          villageId: input.villageId ?? null,
          customerGroupId: input.customerGroupId as string,
          discountType: input.discountType ?? null,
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
 * Update a customer. Strips `code` (immutable).
 * Throws Error('NOT_FOUND') if no active record matches id+tenantId.
 */
export async function updateCustomer(
  tenantId: string,
  id: string,
  input: Partial<CustomerInput>,
): Promise<Customer> {
  const { ...data } = input;

  const existing = await prisma.customer.findFirst({
    where: { id, tenantId, deletedAt: null },
  });
  if (!existing) {
    throw new Error('NOT_FOUND');
  }

  return prisma.customer.update({
    where: { id },
    data: {
      name: data.name,
      address: data.address ?? null,
      phone: data.phone,
      email: data.email ?? null,
      provinceId: data.provinceId ?? null,
      regencyId: data.regencyId ?? null,
      districtId: data.districtId ?? null,
      villageId: data.villageId ?? null,
      ...(data.customerGroupId != null && data.customerGroupId !== ''
        ? { customerGroupId: data.customerGroupId }
        : {}),
      discountType: data.discountType ?? null,
    },
  });
}

/**
 * Soft-delete a customer. Idempotent: returns null if already deleted or not found.
 */
export async function softDeleteCustomer(
  tenantId: string,
  id: string,
): Promise<Customer | null> {
  const result = await prisma.customer.updateMany({
    where: { id, tenantId, deletedAt: null },
    data: { deletedAt: new Date() },
  });

  if (result.count === 0) {
    return null;
  }

  return prisma.customer.findUnique({ where: { id } });
}
