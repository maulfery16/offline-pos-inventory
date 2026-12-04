/** Feature: master-pelanggan, Task 3.1 */

import { Prisma } from '@prisma/client';
import type { Customer } from '@prisma/client';

export type SortField = 'code' | 'name';

/**
 * Parse numeric suffix from customer code format "PL####"
 * @returns numeric suffix or null if pattern doesn't match
 * @example parseCodeSuffix("PL0042") → 42
 * @example parseCodeSuffix("PL10000") → 10000
 * @example parseCodeSuffix("INVALID") → null
 */
export function parseCodeSuffix(code: string): number | null {
  const match = /^PL(\d{1,9})$/.exec(code);
  if (!match) return null;
  return parseInt(match[1], 10);
}

/**
 * Generate next customer code from existing codes
 * Finds max numeric suffix, increments, zero-pads to 4 digits if ≤9999
 * @example generateNextCode([]) → "PL0001"
 * @example generateNextCode(["PL0001", "PL0002"]) → "PL0003"
 * @example generateNextCode(["PL9999"]) → "PL10000"
 */
export function generateNextCode(existingCodes: string[]): string {
  let max = 0;
  for (const code of existingCodes) {
    const n = parseCodeSuffix(code);
    if (n !== null && n > max) {
      max = n;
    }
  }
  const next = max + 1;
  const digits = next <= 9999 ? String(next).padStart(4, '0') : String(next);
  return 'PL' + digits;
}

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
  sort?: SortField,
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

/** Feature: master-pelanggan, Task 5.4 */

import { prisma } from '@/core/db/prisma';
import type { CustomerInput } from './schemas';

/** Custom error for code conflict after all retries */
export class CodeConflictError extends Error {
  constructor() {
    super('Gagal generate kode pelanggan unik setelah 3 percobaan');
    this.name = 'CodeConflictError';
  }
}

/**
 * Preview the next customer code for a tenant.
 * Considers ALL codes including soft-deleted to prevent reuse.
 */
export async function getNextCodePreview(tenantId: string): Promise<string> {
  const rows = await prisma.customer.findMany({
    where: { tenantId },
    select: { code: true },
  });
  return generateNextCode(rows.map((r) => r.code));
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
    const allCodes = await prisma.customer
      .findMany({ where: { tenantId }, select: { code: true } })
      .then((rows) => rows.map((r) => r.code));
    const code = generateNextCode(allCodes);
    try {
      return await prisma.customer.create({
        data: {
          ...input,
          tenantId,
          code,
          address: input.address ?? null,
          email: input.email ?? null,
          provinsiId: input.provinsiId ?? null,
          kabupatenId: input.kabupatenId ?? null,
          kecamatanId: input.kecamatanId ?? null,
          kelurahanId: input.kelurahanId ?? null,
          // customerGroupId and discountType validated by route before this call
          customerGroupId: input.customerGroupId as string,
          discountType: input.discountType as 'PER_ITEM' | 'PER_FAKTUR',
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
      provinsiId: data.provinsiId ?? null,
      kabupatenId: data.kabupatenId ?? null,
      kecamatanId: data.kecamatanId ?? null,
      kelurahanId: data.kelurahanId ?? null,
      // Only update if explicitly provided; skip undefined/null to keep existing values
      ...(data.customerGroupId != null && data.customerGroupId !== ''
        ? { customerGroupId: data.customerGroupId }
        : {}),
      ...(data.discountType != null
        ? { discountType: data.discountType }
        : {}),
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
