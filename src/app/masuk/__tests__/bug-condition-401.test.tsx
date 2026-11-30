/**
 * Bug Condition Exploration Test — Login Page 401 Handling
 * Feature: login-page-api-401-fix
 *
 * Task 1 — Property 1: Bug Condition — 401 Response Triggers Re-Registration Prompt
 * Validates: Requirements 1.4, 2.2, 2.3, 2.4
 *
 * CRITICAL: This test is EXPECTED TO FAIL on unfixed code.
 * Failure confirms the silent-discard bug exists.
 * DO NOT fix the code or the test when it fails.
 *
 * Formal bug condition:
 *   isBugCondition(response) := response.status === 401
 *
 * Expected behavior (post-fix):
 *   FOR ALL response WHERE isBugCondition(response):
 *     - clearDeviceToken() is called  → localStorage.deviceToken === null
 *     - showRegister is set to true   → registration form visible in UI
 *     - reRegisterReason is set       → reason text rendered in UI
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fc from 'fast-check';
import * as authClient from '@/core/auth/client';

// ─── helpers ─────────────────────────────────────────────────────────────────

/** Minimal Response-shaped object that simulates a 401 from the API server. */
function make401Response(): Response {
  return {
    status: 401,
    ok: false,
    json: () => Promise.resolve({ error: 'Unauthorized' }),
  } as unknown as Response;
}

/** Minimal Response-shaped object that simulates a 200 OK with a kasir payload. */
function make200KasirResponse(): Response {
  return {
    status: 200,
    ok: true,
    json: () =>
      Promise.resolve({
        data: [{ id: 'u1', name: 'Ani', shift: 'Pagi' }],
      }),
  } as unknown as Response;
}

/** Minimal Response-shaped object that simulates a 200 OK with a branches payload. */
function make200BranchesResponse(): Response {
  return {
    status: 200,
    ok: true,
    json: () =>
      Promise.resolve({
        data: [{ id: 'b1', name: 'Cabang Pusat' }],
      }),
  } as unknown as Response;
}

/**
 * Simulates the UNFIXED `loadKasirList` logic exactly as written in
 * src/app/masuk/page.tsx at the time the bug was filed.
 *
 * The unfixed chain is:
 *   fetch('/api/users?role=kasir', { headers })
 *     .then((r) => r.ok ? r.json() : null)
 *     .then((data) => { if (list.length > 0) setKasirList(...) })
 *     .catch(() => {})
 *
 * Returns the state changes that would occur: { showRegisterCalled, clearTokenCalled, kasirList }
 */
async function runUnfixedLoadKasirList(response: Response): Promise<{
  showRegisterCalled: boolean;
  clearTokenCalled: boolean;
  kasirList: { value: string; label: string }[];
}> {
  let showRegisterCalled = false;
  let clearTokenCalled = false;
  const kasirList: { value: string; label: string }[] = [];

  const mockFetch = vi.fn().mockResolvedValue(response);

  // Replicate the UNFIXED fetch chain verbatim
  await mockFetch('/api/users?role=kasir', { headers: { Authorization: 'Bearer fake-token' } })
    .then((r: Response) => (r.ok ? r.json() : null))
    .then((data: { data?: Array<{ id: string; name: string; shift?: string }> } | null) => {
      const list = data?.data ?? [];
      if (list.length > 0) {
        kasirList.push(
          ...list.map((u) => ({
            value: u.id,
            label: u.shift ? `${u.name} — ${u.shift}` : u.name,
          })),
        );
      }
    })
    .catch(() => {});

  // The UNFIXED code does NOT call clearDeviceToken or setShowRegister on 401.
  // These booleans will always remain false, which is the bug.

  return { showRegisterCalled, clearTokenCalled, kasirList };
}

/**
 * Simulates the UNFIXED branches useEffect fetch chain exactly as written
 * in src/app/masuk/page.tsx at the time the bug was filed.
 *
 * The unfixed chain is:
 *   fetch('/api/branches', { headers })
 *     .then((r) => r.ok ? r.json() : null)
 *     .then((data) => { if (branches.length > 0) setCabangOptions(...) })
 *     .catch(() => {})
 *     .finally(() => setCabangLoading(false))
 */
async function runUnfixedBranchesFetch(response: Response): Promise<{
  showRegisterCalled: boolean;
  clearTokenCalled: boolean;
  cabangOptions: { value: string; label: string }[];
  cabangLoadingReset: boolean;
}> {
  let showRegisterCalled = false;
  let clearTokenCalled = false;
  let cabangLoadingReset = false;
  const cabangOptions: { value: string; label: string }[] = [];

  const mockFetch = vi.fn().mockResolvedValue(response);

  await mockFetch('/api/branches', { headers: { Authorization: 'Bearer fake-token' } })
    .then((r: Response) => (r.ok ? r.json() : null))
    .then((data: { data?: Array<{ id: string; name: string }> } | null) => {
      const branches = data?.data ?? [];
      if (branches.length > 0) {
        cabangOptions.push(
          { value: 'semua', label: 'Semua cabang (konsolidasi)' },
          ...branches.map((b) => ({ value: b.id, label: b.name })),
        );
      }
    })
    .catch(() => {})
    .finally(() => {
      cabangLoadingReset = true;
    });

  return { showRegisterCalled, clearTokenCalled, cabangOptions, cabangLoadingReset };
}

// ─── localStorage setup ──────────────────────────────────────────────────────

// Vitest runs in node environment. Provide a minimal localStorage shim.
const localStorageStore: Record<string, string> = {};
const localStorageMock = {
  getItem: (key: string) => localStorageStore[key] ?? null,
  setItem: (key: string, value: string) => { localStorageStore[key] = value; },
  removeItem: (key: string) => { delete localStorageStore[key]; },
  clear: () => { Object.keys(localStorageStore).forEach((k) => delete localStorageStore[k]); },
};

beforeEach(() => {
  localStorageMock.clear();
  // Set a plausible (but fake) device token to simulate a registered device.
  // The token looks valid structurally — header.payload.signature — but the
  // server rejects it with 401 (expired or malformed).
  localStorageStore['deviceToken'] = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZXYtMSIsImV4cCI6MTcwMDAwMDAwMH0.fake-sig';

  // Patch globalThis.localStorage for authClient functions that read it.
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

// ─── Bug Condition Tests ──────────────────────────────────────────────────────

describe('Bug Condition — Property 1: 401 Response Triggers Re-Registration Prompt', () => {
  /**
   * Case (a): fetch('/api/users?role=kasir') returns 401
   *
   * EXPECTED TO FAIL on unfixed code:
   * - showRegisterCalled stays false (bug: form never shown)
   * - clearTokenCalled stays false (bug: stale token never cleared)
   * - kasirList stays empty with no explanation
   *
   * Counterexample: { status: 401, ok: false } → showRegister stays false
   */
  it('Case (a): kasir fetch returning 401 MUST set showRegister=true and clear the device token', async () => {
    const response401 = make401Response();

    const result = await runUnfixedLoadKasirList(response401);

    // These assertions will FAIL on unfixed code — that is the expected outcome.
    // The bug is that the unfixed code silently discards the 401 and never calls
    // clearDeviceToken() or setShowRegister(true).
    expect(result.showRegisterCalled).toBe(true); // BUG: stays false
    expect(result.clearTokenCalled).toBe(true);   // BUG: stays false
    expect(localStorageMock.getItem('deviceToken')).toBeNull(); // BUG: token not cleared
  });

  /**
   * Case (b): fetch('/api/branches') returns 401
   *
   * EXPECTED TO FAIL on unfixed code:
   * - showRegisterCalled stays false (bug: form never shown)
   * - clearTokenCalled stays false (bug: stale token never cleared)
   *
   * Counterexample: { status: 401, ok: false } → showRegister stays false
   */
  it('Case (b): branches fetch returning 401 MUST set showRegister=true and clear the device token', async () => {
    const response401 = make401Response();

    const result = await runUnfixedBranchesFetch(response401);

    // These assertions will FAIL on unfixed code — that is the expected outcome.
    expect(result.showRegisterCalled).toBe(true); // BUG: stays false
    expect(result.clearTokenCalled).toBe(true);   // BUG: stays false
    expect(localStorageMock.getItem('deviceToken')).toBeNull(); // BUG: token not cleared
  });

  /**
   * PBT: 401 is the only status code that MUST trigger re-registration.
   *
   * Generates the concrete 401 case as a property (scoped per design spec).
   * The property states: for ANY response with status === 401, the unfixed
   * code should (but does not) call clearDeviceToken and setShowRegister.
   *
   * EXPECTED TO FAIL: the unfixed code never satisfies this property.
   *
   * **Validates: Requirements 1.4, 2.2, 2.3, 2.4**
   */
  it('PBT — kasir 401: for responses where status===401, showRegister must become true', async () => {
    // Scoped to the two concrete failing cases per design spec.
    // We use fast-check to encode this as a verifiable property.
    await fc.assert(
      fc.asyncProperty(
        // The only input that triggers the bug condition is status=401.
        fc.constant({ status: 401, ok: false }),
        async (responseShape) => {
          const response = {
            ...responseShape,
            json: () => Promise.resolve({ error: 'Unauthorized' }),
          } as unknown as Response;

          const result = await runUnfixedLoadKasirList(response);

          // Property: when status===401, showRegister MUST be called with true.
          // On unfixed code this will FAIL — counterexample: { status: 401, ok: false }
          return result.showRegisterCalled === true;
        },
      ),
    );
  });

  /**
   * PBT — branches 401: same property for the branches fetch.
   *
   * **Validates: Requirements 1.4, 2.2, 2.3, 2.4**
   */
  it('PBT — branches 401: for responses where status===401, showRegister must become true', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constant({ status: 401, ok: false }),
        async (responseShape) => {
          const response = {
            ...responseShape,
            json: () => Promise.resolve({ error: 'Unauthorized' }),
          } as unknown as Response;

          const result = await runUnfixedBranchesFetch(response);

          // Property: when status===401, showRegister MUST be called with true.
          // On unfixed code this will FAIL.
          return result.showRegisterCalled === true;
        },
      ),
    );
  });
});
