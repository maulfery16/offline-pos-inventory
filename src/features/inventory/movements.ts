/**
 * Stock movement ledger writer and movement-type labels.
 */

import type { Prisma } from '@prisma/client';

export const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  in: 'Barang masuk',
  sale: 'Penjualan',
  sale_void: 'Penjualan dibatalkan',
  opname: 'Stok opname',
  opname_void: 'Opname dibatalkan',
  stock_out: 'Barang keluar',
  stock_out_void: 'Barang keluar dibatalkan',
  transfer_out: 'Transfer keluar',
  transfer_in: 'Transfer masuk',
  transfer_void: 'Transfer dibatalkan',
  opening: 'Saldo awal',
  opening_void: 'Saldo awal dibatalkan',
  anomaly: 'Koreksi anomali',
  adjustment: 'Penyesuaian',
};

export interface MovementInput {
  tenantId: string;
  branchId: string;
  productId: string;
  batchId?: string | null;
  batchNumber?: string | null;
  type: keyof typeof MOVEMENT_TYPE_LABELS;
  qtyDelta: number;
  unitCost: number;
  referenceType?: string | null;
  referenceId?: string | null;
  referenceNumber?: string | null;
  note?: string | null;
  userName?: string | null;
  createdAt?: Date;
  /** Stable ledger order; defaults to now. */
  postedAt?: Date;
}

/**
 * Append to the stock ledger inside the same transaction that moves the batch.
 * The ledger is the source of truth for the product card; it must never be
 * written after the stock update commits.
 */
export async function recordMovement(
  tx: Prisma.TransactionClient,
  input: MovementInput,
): Promise<void> {
  await tx.stockMovement.create({
    data: {
      tenantId: input.tenantId,
      branchId: input.branchId,
      productId: input.productId,
      batchId: input.batchId ?? null,
      batchNumber: input.batchNumber ?? null,
      type: input.type,
      qtyDelta: input.qtyDelta,
      unitCost: input.unitCost,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      referenceNumber: input.referenceNumber ?? null,
      note: input.note ?? null,
      userName: input.userName ?? null,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      ...(input.postedAt ? { postedAt: input.postedAt } : {}),
    },
  });
}
