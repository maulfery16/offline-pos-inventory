'use client'

import { Database } from '@nozbe/watermelondb'
import { Q } from '@nozbe/watermelondb'
import InventoryBatch from '@/core/db/models/InventoryBatch'
import { ITEM_TYPE } from '@/shared/constants/itemType'

/**
 * Result of an expiry check for a product.
 * - 'ok': all batches are valid (or the product has no batches yet)
 * - 'warning': some batches expired, but at least one is still valid (FEFO applies)
 * - 'blocked': every batch is expired or blocked — product cannot be sold
 */
export type ExpiryCheckResult =
  | { status: 'ok' }
  | { status: 'warning'; message: string }
  | { status: 'blocked'; message: string }

/**
 * Checks the expiry status of all inventory batches for a given product.
 * Queries WatermelonDB locally — no network requests.
 *
 * No batches means the product has not been stocked locally (or is out of
 * stock). That is not an expiry problem: offline sales are allowed and the
 * server flags any shortfall. Services never have batches.
 */
export async function checkProductExpiry(
  productId: string,
  db: Database,
  itemType?: string,
): Promise<ExpiryCheckResult> {
  if (itemType === ITEM_TYPE.SRV || itemType === ITEM_TYPE.NON_INV) {
    return { status: 'ok' }
  }

  try {
    const batches = await db
      .get<InventoryBatch>('inventory_batches')
      .query(Q.where('product_id', productId))
      .fetch()

    if (batches.length === 0) {
      return { status: 'ok' }
    }

    const now = new Date()
    const wibDay = (date: Date) => {
      const ms = date.getTime()
      if (!Number.isFinite(ms)) return ''
      // +07:00 can overflow JS's maximum Date; saturate to a far-future day.
      const shifted = ms + 7 * 60 * 60 * 1000
      return shifted > 8.64e15 ? '9999-12-31' : new Date(shifted).toISOString().slice(0, 10)
    }
    const today = wibDay(now)

    // 6.2 — A batch is expired when its Jakarta expiry day is before today, OR
    //        it is explicitly blocked. Expiry day itself is still sellable.
    //        Null expiryDate means non-perishable → treated as non-expired.
    const expiredBatches = batches.filter((batch) => {
      // An unreadable expiry date fails safe: the batch is treated as expired
      // rather than silently selling stock with corrupt expiry data.
      const expiryDate = batch.expiryDate
      const isExpiredByDate =
        expiryDate != null &&
        (Number.isNaN(expiryDate.getTime()) || wibDay(expiryDate) < today)
      return isExpiredByDate || batch.isBlocked === true
    })

    // 6.3 — All batches expired/blocked: product cannot be sold
    if (expiredBatches.length === batches.length) {
      return {
        status: 'blocked',
        message:
          'Produk tidak dapat dijual — semua batch telah kedaluwarsa atau diblokir',
      }
    }

    // 6.4 — Some (but not all) batches expired: warn, FEFO will skip bad batches
    if (expiredBatches.length > 0) {
      return {
        status: 'warning',
        message: 'Beberapa batch telah kedaluwarsa. FEFO otomatis diterapkan.',
      }
    }

    // 6.5 — All batches valid
    return { status: 'ok' }
  } catch (error) {
    // 6.6 — Fail-safe: block the sale if the check cannot be completed
    console.error('[expiryGuard] Failed to check product expiry:', error)
    return {
      status: 'blocked',
      message: 'Gagal memeriksa status kedaluwarsa produk. Silakan coba lagi.',
    }
  }
}
