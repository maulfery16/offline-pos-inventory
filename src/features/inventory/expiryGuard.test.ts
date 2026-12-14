/**
 * Property-based tests for expiryGuard.ts
 *
 * Property 1: Expiry guard blocks fully-expired products
 * Validates: Requirements 6.2
 *
 * Property 2: Expiry guard allows products with at least one valid batch
 * Validates: Requirements 6.3
 *
 * Property 3: Expiry guard blocks products with no batches
 * Validates: Requirements 6.4
 */

import { describe, it, expect, vi } from 'vitest'
import * as fc from 'fast-check'
import { checkProductExpiry } from './expiryGuard'
import type { Database } from '@nozbe/watermelondb'

// ---------------------------------------------------------------------------
// Mock factory helpers
// ---------------------------------------------------------------------------

/**
 * Creates a minimal mock WatermelonDB Database that returns the given batch array
 * for any query on 'inventory_batches'.
 */
function makeMockDb(batches: Array<{
  expiryDate: Date | null
  isBlocked: boolean
}>): Database {
  const mockFetch = vi.fn().mockResolvedValue(batches)
  const mockQuery = vi.fn().mockReturnValue({ fetch: mockFetch })
  const mockGet = vi.fn().mockReturnValue({ query: mockQuery })

  return { get: mockGet } as unknown as Database
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const now = new Date()

/** A batch that is definitively expired (past date, not blocked) */
const expiredByDateBatch = fc.record({
  expiryDate: fc.date({ min: new Date('2000-01-01'), max: new Date(now.getTime() - 24 * 60 * 60 * 1000), noInvalidDate: true }),
  isBlocked: fc.constant(false),
})

/** A batch that is blocked (regardless of date) */
const blockedBatch = fc.record({
  expiryDate: fc.option(fc.date({ noInvalidDate: true }), { nil: null }),
  isBlocked: fc.constant(true),
})

/** Any expired-or-blocked batch */
const expiredOrBlockedBatch = fc.oneof(expiredByDateBatch, blockedBatch)

/**
 * A batch that is clearly valid: future expiry, not blocked.
 * The margin is an hour, not a second: checkProductExpiry() compares against
 * the real clock at call time, so a date generated 1s ahead of `now` can fall
 * into the past before the property body runs.
 */
const validBatch = fc.record({
  expiryDate: fc.date({ min: new Date(now.getTime() + 60 * 60 * 1000), max: new Date('2099-12-31'), noInvalidDate: true }),
  isBlocked: fc.constant(false),
})

/** A batch with null expiryDate (non-perishable) and not blocked — always valid */
const nullExpiryBatch = fc.record({
  expiryDate: fc.constant(null as Date | null),
  isBlocked: fc.constant(false),
})

// ---------------------------------------------------------------------------
// Property 1: Fully-expired/blocked products are blocked
// Validates: Requirements 6.2
// ---------------------------------------------------------------------------

describe('Property 1: Expiry guard blocks fully-expired products', () => {
  it('returns blocked when ALL batches are expired or isBlocked=true', () => {
    fc.assert(
      fc.asyncProperty(
        fc.array(expiredOrBlockedBatch, { minLength: 1, maxLength: 10 }),
        async (batches) => {
          const db = makeMockDb(batches)
          const result = await checkProductExpiry('any-product-id', db)
          expect(result.status).toBe('blocked')
        },
      ),
      { numRuns: 100 },
    )
  })
})

// ---------------------------------------------------------------------------
// Property 2: At least one valid batch → result is 'ok' or 'warning', never 'blocked'
// Validates: Requirements 6.3
// ---------------------------------------------------------------------------

describe('Property 2: Expiry guard allows products with at least one valid batch', () => {
  it('never returns blocked when at least one batch is valid (future expiry, not blocked)', () => {
    fc.assert(
      fc.asyncProperty(
        // Generate: 1+ valid batches + 0+ expired batches, shuffled
        fc.array(validBatch, { minLength: 1, maxLength: 5 }),
        fc.array(expiredOrBlockedBatch, { minLength: 0, maxLength: 5 }),
        async (validBatches, expiredBatches) => {
          const combined = [...validBatches, ...expiredBatches]
          // Shuffle to ensure order doesn't matter
          combined.sort(() => Math.random() - 0.5)

          const db = makeMockDb(combined)
          const result = await checkProductExpiry('any-product-id', db)

          expect(result.status).not.toBe('blocked')
          expect(['ok', 'warning']).toContain(result.status)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('returns ok when ALL batches are valid', () => {
    fc.assert(
      fc.asyncProperty(
        fc.array(validBatch, { minLength: 1, maxLength: 10 }),
        async (batches) => {
          const db = makeMockDb(batches)
          const result = await checkProductExpiry('any-product-id', db)
          expect(result.status).toBe('ok')
        },
      ),
      { numRuns: 50 },
    )
  })

  it('treats null expiryDate batches as valid (non-perishable)', () => {
    fc.assert(
      fc.asyncProperty(
        fc.array(nullExpiryBatch, { minLength: 1, maxLength: 5 }),
        async (batches) => {
          const db = makeMockDb(batches)
          const result = await checkProductExpiry('any-product-id', db)
          expect(result.status).not.toBe('blocked')
        },
      ),
      { numRuns: 50 },
    )
  })
})

// ---------------------------------------------------------------------------
// Property 3: No batches → allowed (out of stock, not expired)
// Offline overselling is allowed; the server flags the shortfall.
// ---------------------------------------------------------------------------

describe('Property 3: Expiry guard allows products with no batches', () => {
  it('returns ok when the batch array is empty', async () => {
    const db = makeMockDb([])
    const result = await checkProductExpiry('any-product-id', db)
    expect(result.status).toBe('ok')
  })

  it('always returns ok for empty batch arrays (property form)', () => {
    fc.assert(
      fc.asyncProperty(
        fc.constant([] as Array<{ expiryDate: Date | null; isBlocked: boolean }>),
        async (batches) => {
          const db = makeMockDb(batches)
          const result = await checkProductExpiry('any-product-id', db)
          expect(result.status).toBe('ok')
        },
      ),
      { numRuns: 10 },
    )
  })

  it('skips the check for services and non-inventory items', async () => {
    const db = makeMockDb([{ expiryDate: new Date('2000-01-01'), isBlocked: true }])
    expect((await checkProductExpiry('any-product-id', db, 'SRV')).status).toBe('ok')
    expect((await checkProductExpiry('any-product-id', db, 'NON-INV')).status).toBe('ok')
  })
})

describe('Invalid expiry date', () => {
  it('fails safe by treating an unreadable date as expired', async () => {
    const db = makeMockDb([{ expiryDate: new Date(Number.NaN), isBlocked: false }])
    const result = await checkProductExpiry('any-product-id', db)
    expect(result.status).toBe('blocked')
  })
})

describe('Expiry day boundary', () => {
  it('still sells a batch whose expiry day is today', async () => {
    const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const db = makeMockDb([
      { expiryDate: new Date(`${today}T00:00:00+07:00`), isBlocked: false },
    ])
    const result = await checkProductExpiry('any-product-id', db)
    expect(result.status).toBe('ok')
  })

  it('does not crash on a max-date batch', async () => {
    const db = makeMockDb([
      { expiryDate: new Date('2026-12-20T00:00:00.000Z'), isBlocked: false },
      { expiryDate: new Date('+275760-09-12T17:00:00.001Z'), isBlocked: true },
    ])
    const result = await checkProductExpiry('any-product-id', db)
    expect(result.status).not.toBe('blocked')
  })
})

// ---------------------------------------------------------------------------
// Additional: warning status
// ---------------------------------------------------------------------------

describe('Warning status: some expired, some valid', () => {
  it('returns warning when mix of expired and valid batches exist', () => {
    fc.assert(
      fc.asyncProperty(
        fc.array(expiredByDateBatch, { minLength: 1, maxLength: 5 }),
        fc.array(validBatch, { minLength: 1, maxLength: 5 }),
        async (expired, valid) => {
          const db = makeMockDb([...expired, ...valid])
          const result = await checkProductExpiry('any-product-id', db)
          expect(result.status).toBe('warning')
        },
      ),
      { numRuns: 100 },
    )
  })
})
