# Login Page API 401 Bugfix Implementation Plan

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> **For agentic workers:** This plan was migrated from a Kiro spec as a historical record. Completed tasks are kept for traceability; to finish any open task, use superpowers:executing-plans (native) or superpowers:subagent-driven-development. Track progress with `- [ ]`.

**Goal:** Login Page API 401 Bugfix

**Architecture:** Not recorded in the Kiro spec.

**Tech Stack:** Next.js 14 (App Router), TypeScript, Tailwind CSS, Shadcn/Radix UI, Zustand, WatermelonDB, PostgreSQL + Prisma, jose JWT

**Spec:** [2026-11-30-login-page-api-401-fix-design.md](../specs/2026-11-30-login-page-api-401-fix-design.md)

**Status:** Migrated from Kiro on 2026-12-12 — 12 of 12 tasks complete.

---

- [x] 1. Write bug condition exploration test
  - **Property 1: Bug Condition** - 401 Response Triggers Re-Registration Prompt
  - **CRITICAL**: This test MUST FAIL on unfixed code — failure confirms the bug exists
  - **DO NOT attempt to fix the test or the code when it fails**
  - **NOTE**: This test encodes the expected behavior — it will validate the fix when it passes after implementation
  - **GOAL**: Surface counterexamples that demonstrate the bug exists
  - **Scoped PBT Approach**: Scope the property to two concrete failing cases: (a) `fetch('/api/users?role=kasir')` returns `{ status: 401, ok: false }` and (b) `fetch('/api/branches')` returns `{ status: 401, ok: false }`
  - For each case, mock `fetch` to return the 401 response, render `MasukPage` with a valid `deviceToken` in `localStorage`, and assert:
    - `showRegister` is `true` (registration form is visible)
    - The re-registration reason text `"Sesi perangkat telah berakhir. Daftarkan ulang perangkat ini."` is rendered in the UI
    - `localStorage.getItem('deviceToken')` is `null` (token was cleared)
  - Run test on UNFIXED code
  - **EXPECTED OUTCOME**: Test FAILS — `showRegister` stays `false`, the reason message is never rendered. This proves the silent-discard bug exists.
  - Document counterexamples found (e.g., `kasirList` empty, `showRegister` still `false` after 401)
  - Mark task complete when test is written, run, and failure is documented
  - _Requirements: 1.4, 2.2, 2.3, 2.4_

- [x] 2. Write preservation property tests (BEFORE implementing fix)
  - **Property 2: Preservation** - Non-401 Response Paths Unchanged
  - **IMPORTANT**: Follow observation-first methodology
  - Observe on UNFIXED code:
    - `fetch('/api/users?role=kasir')` returns 200 with valid data → `kasirList` populates, `showRegister` stays `false`
    - `fetch('/api/branches')` returns 200 with valid data → `cabangOptions` populates, `showRegister` stays `false`
    - Both fetches throw a network error → page does not crash, `showRegister` stays `false`, empty-state fallbacks are preserved
    - Both fetches return 500 → page does not crash, `showRegister` is not changed
  - Write property-based tests: for all fetch responses where `response.status !== 401` (covering 200 success, 5xx errors, and network errors), the page MUST NOT set `showRegister` to `true` via the 401 error path, and MUST NOT touch `reRegisterReason`
  - Verify tests PASS on UNFIXED code before implementing the fix
  - _Requirements: 3.1, 3.2, 3.3_

- [x] 3. Fix 401 handling on the login page bootstrap calls

  - [x] 3.1 Add `isDeviceTokenLikelyValid()` to `src/core/auth/client.ts`
    - Read `src/core/auth/client.ts` to confirm the exact location after `isDeviceRegistered()`
    - Add the following exported function after `isDeviceRegistered()`:
      ```typescript
      export function isDeviceTokenLikelyValid(): boolean {
        const token = getDeviceToken();
        if (!token) return false;
        try {
          const parts = token.split('.');
          if (parts.length !== 3) return false;
          const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
          return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now();
        } catch {
          return false;
        }
      }
      ```
    - This function is for UI pre-flight only; it does not replace server-side verification
    - _Bug_Condition: isBugCondition(response) where response.status === 401_
    - _Expected_Behavior: Returns false for missing/expired/malformed tokens; true only when token is present and within exp TTL_
    - _Preservation: getDeviceToken(), setDeviceToken(), clearDeviceToken(), getAuthHeaders(), isDeviceRegistered() and all other exports retain exact existing behavior_
    - _Requirements: 2.1, 2.2, 2.3_

  - [x] 3.2 Add `reRegisterReason` state and import `clearDeviceToken` in `src/app/masuk/page.tsx`
    - Read `src/app/masuk/page.tsx` to confirm current imports and state declarations
    - Ensure `clearDeviceToken` is imported from `@/core/auth/client` (verify it is not already imported)
    - Add `const [reRegisterReason, setReRegisterReason] = useState<string | null>(null)` immediately after the `showRegister` state declaration
    - _Requirements: 2.4_

  - [x] 3.3 Fix 401 handling in `loadKasirList` in `src/app/masuk/page.tsx`
    - Read the current `loadKasirList` function to get exact text
    - Replace the fetch chain so that after `fetch('/api/users?role=kasir', ...)` the response is inspected before calling `.json()`:
      - If `r.status === 401`: call `clearDeviceToken()`, call `setReRegisterReason('Sesi perangkat telah berakhir. Daftarkan ulang perangkat ini.')`, call `setShowRegister(true)`, and return without further processing
      - If `!r.ok` (non-401 non-200): return `null` and fall through (existing behavior)
      - If `r.ok`: continue to `.json()` and populate `kasirList` exactly as before
    - Keep the `.catch(() => {})` handler for network errors (non-HTTP failures)
    - _Bug_Condition: isBugCondition(r) where r.status === 401_
    - _Expected_Behavior: clearDeviceToken() called; showRegister set to true; reRegisterReason set to "Sesi perangkat telah berakhir. Daftarkan ulang perangkat ini."_
    - _Preservation: 200 success path populates kasirList exactly as before; non-401 errors leave showRegister untouched_
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 2.2, 2.3, 2.4, 3.1_

  - [x] 3.4 Fix 401 handling in the branches `useEffect` in `src/app/masuk/page.tsx`
    - Read the current branches `useEffect` to get exact text
    - Apply the identical 401 guard to `fetch('/api/branches', ...)`:
      - If `r.status === 401`: call `clearDeviceToken()`, call `setReRegisterReason('Sesi perangkat telah berakhir. Daftarkan ulang perangkat ini.')`, call `setShowRegister(true)`, and return without further processing
      - If `!r.ok` (non-401): fall through (keep default `cabangOptions` fallback as before)
      - If `r.ok`: continue to `.json()` and populate `cabangOptions` exactly as before
    - The `.finally(() => setCabangLoading(false))` call MUST remain in place
    - _Bug_Condition: isBugCondition(r) where r.status === 401_
    - _Expected_Behavior: clearDeviceToken() called; showRegister set to true; reRegisterReason set to reason string_
    - _Preservation: 200 success path populates cabangOptions exactly as before; network errors preserve existing fallback; cabangLoading is always reset via .finally_
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 2.2, 2.3, 2.4, 3.2_

  - [x] 3.5 Render `reRegisterReason` banner in the registration form section of `src/app/masuk/page.tsx`
    - Read the registration form JSX to find the correct insertion point (inside the `showRegister` branch, above the form fields)
    - When `showRegister` is `true` AND `reRegisterReason` is non-null, render an amber warning banner using existing Tailwind classes and the `AlertCircle` icon (already imported from `lucide-react`):
      ```tsx
      {reRegisterReason && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{reRegisterReason}</span>
        </div>
      )}
      ```
    - _Requirements: 2.4_

  - [x] 3.6 Clear `reRegisterReason` after successful device registration
    - In `handleRegisterDevice`, after `setShowRegister(false)`, add `setReRegisterReason(null)`
    - This ensures the banner does not persist if the registration form is shown again (e.g., re-opened)
    - _Preservation: Existing registration flow for first-time setup (no reRegisterReason set) is completely unaffected_
    - _Requirements: 3.3_

  - [x] 3.7 Verify bug condition exploration test now passes
    - **Property 1: Expected Behavior** - 401 Response Triggers Re-Registration Prompt
    - **IMPORTANT**: Re-run the SAME test from task 1 — do NOT write a new test
    - The test from task 1 encodes the expected behavior
    - When this test passes, it confirms the expected behavior is satisfied
    - Run bug condition exploration test from step 1
    - **EXPECTED OUTCOME**: Test PASSES (confirms bug is fixed for kasir 401 and branches 401 cases)
    - _Requirements: Expected Behavior Properties from design — 2.2, 2.3, 2.4_

  - [x] 3.8 Verify preservation tests still pass
    - **Property 2: Preservation** - Non-401 Response Paths Unchanged
    - **IMPORTANT**: Re-run the SAME tests from task 2 — do NOT write new tests
    - Run preservation property tests from step 2
    - **EXPECTED OUTCOME**: Tests PASS (confirms no regressions on 200, 5xx, and network-error paths)
    - Confirm all tests still pass after fix

- [x] 4. Checkpoint — Ensure all tests pass
  - Run the full test suite for `src/app/masuk/page.tsx` and `src/core/auth/client.ts`
  - Confirm Property 1 (Bug Condition) test passes — 401 responses now trigger the re-registration prompt
  - Confirm Property 2 (Preservation) tests pass — all non-401 paths are unchanged
  - Confirm `isDeviceTokenLikelyValid()` unit tests pass (valid token → `true`; expired → `false`; missing → `false`; malformed → `false`)
  - Ask the user if any questions arise before closing the spec
