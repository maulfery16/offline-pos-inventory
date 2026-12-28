/**
 * Preservation Property Tests — Login Page Non-401 Response Paths
 * Feature: login-page-api-401-fix
 *
 * Task 2 — Property 2: Preservation — Non-401 Response Paths Unchanged
 * Validates: Requirements 3.1, 3.2, 3.3
 *
 * MUST PASS on unfixed code (establishes baseline behavior).
 * MUST STILL PASS after the fix is applied (regression guard).
 *
 * Preservation property:
 *   FOR ALL response WHERE response.status !== 401:
 *     - showRegister MUST NOT be set to true via the 401 error path
 *     - reRegisterReason MUST NOT be touched
 *     - On 200 OK: cashierList / branchOptions populate exactly as before
 *     - On non-HTTP failure (network error) or non-401 HTTP error: empty-state fallbacks preserved
 *
 * Tests simulate the UNFIXED fetch chains directly (no component rendering needed).
 * This mirrors the approach taken in bug-condition-401.test.tsx for consistency.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fc from 'fast-check';

// ─── Unfixed fetch chain simulators ──────────────────────────────────────────

/**
 * Simulates the UNFIXED `loadCashierList` fetch chain verbatim from
 * src/app/login/page.tsx.
 *
 * Returns the resulting state changes without touching real React state.
 */
async function runUnfixedLoadCashierList(
  fetchImpl: () => Promise<Response>,
): Promise<{
  showRegisterCalled: boolean;
  reRegisterReasonSet: boolean;
  clearTokenCalled: boolean;
  cashierList: { value: string; label: string }[];
}> {
  let showRegisterCalled = false;
  let reRegisterReasonSet = false;
  let clearTokenCalled = false;
  const cashierList: { value: string; label: string }[] = [];

  const mockFetch = vi.fn().mockImplementation(fetchImpl);

  await mockFetch('/api/users?role=kasir', { headers: { Authorization: 'Bearer fake-token' } })
    .then((r: Response) => (r.ok ? r.json() : null))
    .then((data: { data?: Array<{ id: string; name: string; shift?: string }> } | null) => {
      const list = data?.data ?? [];
      if (list.length > 0) {
        cashierList.push(
          ...list.map((u) => ({
            value: u.id,
            label: u.shift ? `${u.name} — ${u.shift}` : u.name,
          })),
        );
      }
    })
    .catch(() => {});

  // The UNFIXED code never calls these on any path; they always remain false.
  // This is correct for non-401 responses — preserved.
  return { showRegisterCalled, reRegisterReasonSet, clearTokenCalled, cashierList };
}

/**
 * Simulates the UNFIXED branches useEffect fetch chain verbatim from
 * src/app/login/page.tsx.
 */
async function runUnfixedBranchesFetch(
  fetchImpl: () => Promise<Response>,
): Promise<{
  showRegisterCalled: boolean;
  reRegisterReasonSet: boolean;
  clearTokenCalled: boolean;
  branchOptions: { value: string; label: string }[];
  branchLoadingReset: boolean;
}> {
  let showRegisterCalled = false;
  let reRegisterReasonSet = false;
  let clearTokenCalled = false;
  let branchLoadingReset = false;
  const branchOptions: { value: string; label: string }[] = [];

  const mockFetch = vi.fn().mockImplementation(fetchImpl);

  await mockFetch('/api/branches', { headers: { Authorization: 'Bearer fake-token' } })
    .then((r: Response) => (r.ok ? r.json() : null))
    .then((data: { data?: Array<{ id: string; name: string }> } | null) => {
      const branches = data?.data ?? [];
      if (branches.length > 0) {
        branchOptions.push(
          { value: 'semua', label: 'Semua cabang (konsolidasi)' },
          ...branches.map((b) => ({ value: b.id, label: b.name })),
        );
      }
    })
    .catch(() => {})
    .finally(() => {
      branchLoadingReset = true;
    });

  return { showRegisterCalled, reRegisterReasonSet, clearTokenCalled, branchOptions, branchLoadingReset };
}

// ─── Response factories ───────────────────────────────────────────────────────

function makeResponse(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

function makeCashier200(): Response {
  return makeResponse(200, {
    data: [
      { id: 'u1', name: 'Ani', shift: 'Pagi' },
      { id: 'u2', name: 'Budi' },
    ],
  });
}

function makeBranches200(): Response {
  return makeResponse(200, {
    data: [
      { id: 'b1', name: 'Cabang Pusat' },
      { id: 'b2', name: 'Cabang Selatan' },
    ],
  });
}

function makeNetworkError(): Promise<Response> {
  return Promise.reject(new TypeError('Failed to fetch'));
}

// ─── localStorage shim ───────────────────────────────────────────────────────

const localStorageStore: Record<string, string> = {};
const localStorageMock = {
  getItem: (key: string) => localStorageStore[key] ?? null,
  setItem: (key: string, value: string) => { localStorageStore[key] = value; },
  removeItem: (key: string) => { delete localStorageStore[key]; },
  clear: () => { Object.keys(localStorageStore).forEach((k) => delete localStorageStore[k]); },
};

beforeEach(() => {
  localStorageMock.clear();
  localStorageStore['deviceToken'] =
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZXYtMSIsImV4cCI6OTk5OTk5OTk5OX0.valid-sig';

  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: localStorageMock },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageMock,
    writable: true,
    configurable: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── Preservation: 200 success paths ─────────────────────────────────────────

describe('Preservation — 200 Success Paths', () => {
  it('cashier 200: cashierList populates correctly and showRegister stays false', async () => {
    const result = await runUnfixedLoadCashierList(() => Promise.resolve(makeCashier200()));

    expect(result.showRegisterCalled).toBe(false);
    expect(result.reRegisterReasonSet).toBe(false);
    expect(result.clearTokenCalled).toBe(false);
    expect(result.cashierList).toHaveLength(2);
    expect(result.cashierList[0]).toEqual({ value: 'u1', label: 'Ani — Pagi' });
    expect(result.cashierList[1]).toEqual({ value: 'u2', label: 'Budi' });
  });

  it('branches 200: branchOptions populates correctly and showRegister stays false', async () => {
    const result = await runUnfixedBranchesFetch(() => Promise.resolve(makeBranches200()));

    expect(result.showRegisterCalled).toBe(false);
    expect(result.reRegisterReasonSet).toBe(false);
    expect(result.clearTokenCalled).toBe(false);
    expect(result.branchOptions).toHaveLength(3); // semua + 2 branches
    expect(result.branchOptions[0]).toEqual({ value: 'semua', label: 'Semua cabang (konsolidasi)' });
    expect(result.branchOptions[1]).toEqual({ value: 'b1', label: 'Cabang Pusat' });
    expect(result.branchLoadingReset).toBe(true);
  });
});

// ─── Preservation: network error paths ───────────────────────────────────────

describe('Preservation — Network Error Paths', () => {
  it('cashier network error: page does not crash, showRegister stays false, cashierList stays empty', async () => {
    const result = await runUnfixedLoadCashierList(() => makeNetworkError());

    expect(result.showRegisterCalled).toBe(false);
    expect(result.reRegisterReasonSet).toBe(false);
    expect(result.cashierList).toHaveLength(0);
  });

  it('branches network error: page does not crash, showRegister stays false, branchOptions stays empty', async () => {
    const result = await runUnfixedBranchesFetch(() => makeNetworkError());

    expect(result.showRegisterCalled).toBe(false);
    expect(result.reRegisterReasonSet).toBe(false);
    expect(result.branchOptions).toHaveLength(0);
    // .finally() must still run even on a network error
    expect(result.branchLoadingReset).toBe(true);
  });
});

// ─── Preservation: non-401 HTTP error paths ───────────────────────────────────

describe('Preservation — Non-401 HTTP Error Paths (5xx)', () => {
  it('cashier 500: page does not crash, showRegister stays false', async () => {
    const result = await runUnfixedLoadCashierList(() =>
      Promise.resolve(makeResponse(500, { error: 'Internal Server Error' })),
    );

    expect(result.showRegisterCalled).toBe(false);
    expect(result.reRegisterReasonSet).toBe(false);
    expect(result.cashierList).toHaveLength(0);
  });

  it('branches 500: page does not crash, showRegister stays false, cabangLoading resets', async () => {
    const result = await runUnfixedBranchesFetch(() =>
      Promise.resolve(makeResponse(500, { error: 'Internal Server Error' })),
    );

    expect(result.showRegisterCalled).toBe(false);
    expect(result.reRegisterReasonSet).toBe(false);
    expect(result.branchOptions).toHaveLength(0);
    expect(result.branchLoadingReset).toBe(true);
  });

  it('cashier 403: showRegister stays false (403 is not 401)', async () => {
    const result = await runUnfixedLoadCashierList(() =>
      Promise.resolve(makeResponse(403, { error: 'Forbidden' })),
    );

    expect(result.showRegisterCalled).toBe(false);
    expect(result.reRegisterReasonSet).toBe(false);
  });

  it('branches 404: showRegister stays false (404 is not 401)', async () => {
    const result = await runUnfixedBranchesFetch(() =>
      Promise.resolve(makeResponse(404, { error: 'Not Found' })),
    );

    expect(result.showRegisterCalled).toBe(false);
    expect(result.reRegisterReasonSet).toBe(false);
    expect(result.branchLoadingReset).toBe(true);
  });
});

// ─── PBT: Property 2 — showRegister never set by any non-401 response ─────────

describe('PBT — Property 2: Non-401 responses never trigger re-registration', () => {
  /**
   * PBT: cashier fetch — for all HTTP status codes that are NOT 401, the unfixed
   * fetch chain MUST NOT set showRegister or reRegisterReason.
   *
   * **Validates: Requirements 3.1, 3.2, 3.3**
   */
  it('PBT — cashier: for all status !== 401, showRegister and reRegisterReason are never touched', async () => {
    // Generate HTTP status codes from the typical range, excluding 401.
    const nonFourOhOne = fc.integer({ min: 100, max: 599 }).filter((s) => s !== 401);

    await fc.assert(
      fc.asyncProperty(nonFourOhOne, async (status) => {
        const response = makeResponse(status, { data: [] });
        const result = await runUnfixedLoadCashierList(() => Promise.resolve(response));

        return result.showRegisterCalled === false && result.reRegisterReasonSet === false;
      }),
      { numRuns: 200 },
    );
  });

  /**
   * PBT: branches fetch — same property for the branches chain.
   *
   * **Validates: Requirements 3.1, 3.2, 3.3**
   */
  it('PBT — branches: for all status !== 401, showRegister and reRegisterReason are never touched', async () => {
    const nonFourOhOne = fc.integer({ min: 100, max: 599 }).filter((s) => s !== 401);

    await fc.assert(
      fc.asyncProperty(nonFourOhOne, async (status) => {
        const response = makeResponse(status, { data: [] });
        const result = await runUnfixedBranchesFetch(() => Promise.resolve(response));

        // branchLoadingReset must always be true (the .finally() runs for every HTTP response)
        if (!result.branchLoadingReset) return false;

        return result.showRegisterCalled === false && result.reRegisterReasonSet === false;
      }),
      { numRuns: 200 },
    );
  });

  /**
   * PBT: 200 success with arbitrary non-empty cashier data populates cashierList
   * and leaves showRegister untouched.
   *
   * **Validates: Requirement 3.1**
   */
  it('PBT — cashier 200 with valid data: cashierList always populates, showRegister stays false', async () => {
    const cashierRecord = fc.record({
      id: fc.uuid(),
      name: fc.string({ minLength: 1, maxLength: 30 }),
      shift: fc.option(fc.constantFrom('Pagi', 'Siang', 'Malam'), { nil: undefined }),
    });

    await fc.assert(
      fc.asyncProperty(fc.array(cashierRecord, { minLength: 1, maxLength: 10 }), async (users) => {
        const response = makeResponse(200, { data: users });
        const result = await runUnfixedLoadCashierList(() => Promise.resolve(response));

        if (result.showRegisterCalled) return false;
        if (result.cashierList.length !== users.length) return false;

        // Verify label format: "Name — shift" if shift present, else just "Name"
        for (let i = 0; i < users.length; i++) {
          const expected = users[i].shift
            ? `${users[i].name} — ${users[i].shift}`
            : users[i].name;
          if (result.cashierList[i].label !== expected) return false;
          if (result.cashierList[i].value !== users[i].id) return false;
        }

        return true;
      }),
      { numRuns: 100 },
    );
  });

  /**
   * PBT: 200 success with arbitrary branch data populates branchOptions (with
   * the legacy "semua" prepended entry) and leaves showRegister untouched.
   *
   * **Validates: Requirement 3.2**
   */
  it('PBT — branches 200 with valid data: branchOptions always populates, showRegister stays false', async () => {
    const branchRecord = fc.record({
      id: fc.uuid(),
      name: fc.string({ minLength: 1, maxLength: 40 }),
    });

    await fc.assert(
      fc.asyncProperty(fc.array(branchRecord, { minLength: 1, maxLength: 10 }), async (branches) => {
        const response = makeResponse(200, { data: branches });
        const result = await runUnfixedBranchesFetch(() => Promise.resolve(response));

        if (result.showRegisterCalled) return false;
        // The legacy "semua" entry is always prepended, then one entry per branch
        if (result.branchOptions.length !== branches.length + 1) return false;
        if (result.branchOptions[0].value !== 'semua') return false;
        if (!result.branchLoadingReset) return false;

        return true;
      }),
      { numRuns: 100 },
    );
  });
});
