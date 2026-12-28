/**
 * Helpers to detect Prisma unique-constraint conflicts for idempotent writes.
 */

import { Prisma } from '@prisma/client';

/** True when a create lost the race on a unique index containing `field`. */
export function isUniqueFieldConflict(error: unknown, field: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code !== 'P2002') return false;
  const target = error.meta?.target;
  const fields = Array.isArray(target) ? target.map(String) : [String(target ?? '')];
  return fields.some((name) => name.includes(field));
}

/**
 * True when a create lost the race on a unique index that includes requestId.
 * Some Prisma versions report the target as a string, others as an array.
 */
export function isRequestIdConflict(error: unknown): boolean {
  return isUniqueFieldConflict(error, 'requestId');
}

/**
 * Returns true when a write failed on the invoice-number unique constraint.
 *
 * @param error - Error thrown by Prisma.
 * @returns Whether the error is an invoice duplicate conflict.
 */
export function isDuplicateInvoiceConflict(error: unknown): boolean {
  return isUniqueFieldConflict(error, 'invoiceNumber');
}
