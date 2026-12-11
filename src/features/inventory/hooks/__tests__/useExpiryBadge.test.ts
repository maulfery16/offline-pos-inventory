import { describe, it, expect } from 'vitest'
import { EXPIRY_WINDOW_DAYS, expiryBadgeConditions } from '../useExpiryBadge'

// The hook only counts what this query returns, so the operators and the window
// are the logic worth pinning: a flipped comparison or the wrong window length
// silently changes the number on the Kedaluwarsa nav item.

const NOW = new Date('2026-12-11T10:00:00+07:00').getTime()
const DAY_MS = 24 * 60 * 60 * 1000

describe('expiryBadgeConditions', () => {
  it('filters by branch, remaining stock, and expiry up to the window end', () => {
    expect(expiryBadgeConditions('branch-1', NOW)).toEqual([
      { type: 'where', left: 'branch_id', comparison: { operator: 'eq', right: { value: 'branch-1' } } },
      { type: 'where', left: 'current_qty', comparison: { operator: 'gt', right: { value: 0 } } },
      { type: 'where', left: 'expiry_date', comparison: { operator: 'lte', right: { value: NOW + 30 * DAY_MS } } },
    ])
  })

  it('uses a 30-day window into the future', () => {
    expect(EXPIRY_WINDOW_DAYS).toBe(30)
    const clauses = expiryBadgeConditions('branch-1', NOW)
    const deadline = (clauses[2] as { comparison: { right: { value: number } } }).comparison.right.value
    expect(deadline - NOW).toBe(EXPIRY_WINDOW_DAYS * DAY_MS)
  })
})
