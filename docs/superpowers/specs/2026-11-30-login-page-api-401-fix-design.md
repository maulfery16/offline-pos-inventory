# Login Page API 401 Bugfix — design

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> Migrated from Kiro `.kiro/specs/login-page-api-401-fix` on 2026-12-12. Text below is verbatim; only headings were demoted one level. Implementation plan: [2026-11-30-login-page-api-401-fix.md](../plans/2026-11-30-login-page-api-401-fix.md).

**Status:** 12 of 12 tasks complete.

## Requirements

### Introduction

The login page (`/masuk`) makes two bootstrap API calls — `GET /api/users?role=kasir` and `GET /api/branches` — to populate the cashier dropdown and branch selector before any user has authenticated. Both calls rely on a device token stored in `localStorage` as their credential. When the device token is missing (device never registered), expired (30-day TTL elapsed), or corrupted, the middleware rejects the requests with HTTP 401. The login page currently swallows these errors silently via `.catch(() => {})`, leaving the cashier list empty with no feedback to the operator. This breaks the login flow completely on any device that needs re-registration.

### Bug Analysis

#### Current Behavior (Defect)

1.1 WHEN the device token is absent from `localStorage` THEN the system sends `GET /api/users?role=kasir` and `GET /api/branches` with no `Authorization` header and receives HTTP 401 from the middleware

1.2 WHEN the device token has expired THEN the system sends both bootstrap requests with an expired JWT and the middleware rejects them with HTTP 401

1.3 WHEN the device token is present but malformed or corrupted THEN the system sends the malformed token and the middleware rejects the requests with HTTP 401

1.4 WHEN any of the bootstrap calls return HTTP 401 THEN the system silently swallows the error, the cashier dropdown renders empty, and the operator has no indication that re-registration is required

#### Expected Behavior (Correct)

2.1 WHEN the device token is absent from `localStorage` THEN the system SHALL detect the missing token before making the bootstrap calls and display a "device not registered" prompt that guides the operator to register the device

2.2 WHEN the device token has expired THEN the system SHALL detect the 401 response from the bootstrap calls, classify it as a token-expiry condition, and display a "re-register device" prompt instead of an empty form

2.3 WHEN the device token is present but malformed or corrupted THEN the system SHALL treat the resulting 401 response identically to an expired token and display the "re-register device" prompt

2.4 WHEN the bootstrap calls return HTTP 401 for any device-credential reason THEN the system SHALL surface a visible, actionable error state on the login page — not an empty dropdown — so the operator knows to re-register the device

#### Unchanged Behavior (Regression Prevention)

3.1 WHEN the device token is valid and not expired THEN the system SHALL CONTINUE TO load the cashier list from `GET /api/users?role=kasir` and populate the dropdown correctly

3.2 WHEN the device token is valid and not expired THEN the system SHALL CONTINUE TO load the branch list from `GET /api/branches` and populate the branch selector correctly

3.3 WHEN a cashier authenticates with a valid PIN after the bootstrap data loads THEN the system SHALL CONTINUE TO create a session token and redirect to the POS dashboard

3.4 WHEN the middleware receives a valid device-token-authenticated request to any protected endpoint outside the login page THEN the system SHALL CONTINUE TO inject `x-tenant-id`, `x-branch-id`, and `x-device-id` headers and allow the request to proceed

3.5 WHEN the `/api/auth/*` routes are accessed THEN the system SHALL CONTINUE TO bypass JWT verification as before

## Design

### Overview

The login page at `/masuk` makes two bootstrap API calls — `GET /api/users?role=kasir` and `GET /api/branches` — to populate the cashier dropdown and branch selector. Both calls authenticate with a device JWT stored in `localStorage`. When the token is missing, expired, or malformed, the middleware returns HTTP 401. The current code silently swallows these errors, leaving the cashier list empty with no feedback. The fix adds structured 401 handling that clears the stale token and reveals the device registration form with a contextual re-registration message. No middleware, API route, or network-call logic is changed.

### Glossary

- **Bug_Condition (C)**: A bootstrap API call returns HTTP 401 because the device token is missing, expired, or malformed
- **Property (P)**: The login page clears the stale token, shows the registration form, and displays a re-registration prompt when a 401 is received
- **Preservation**: All behavior in the absence of a 401 response — successful data loading, PIN login flow, admin login flow — must remain unchanged
- **`loadKasirList`**: The function in `src/app/masuk/page.tsx` that fetches `GET /api/users?role=kasir` and populates `kasirList` state
- **`deviceToken` useEffect**: The `useEffect` in `src/app/masuk/page.tsx` that fetches `GET /api/branches` when `deviceToken` state is set
- **`clearDeviceToken()`**: The function in `src/core/auth/client.ts` that removes the device JWT from `localStorage`
- **`isDeviceTokenLikelyValid()`**: New helper to be added to `src/core/auth/client.ts`; decodes the token client-side (no signature check) and returns `false` if it is absent or its `exp` claim is in the past
- **`showRegister`**: Boolean state in `src/app/masuk/page.tsx` that gates whether the registration form or the login form is rendered
- **`reRegisterReason`**: New optional string state that, when set, renders a contextual message above the registration form explaining why re-registration is required

### Bug Details

#### Bug Condition

The bug manifests when either `loadKasirList` or the branches `useEffect` receives an HTTP 401 response and the existing `.catch(() => {})` or `r.ok ? r.json() : null` path silently discards it. The page renders with an empty dropdown and no actionable message.

**Formal Specification:**
```
FUNCTION isBugCondition(response)
  INPUT: response — the fetch Response from /api/users?role=kasir or /api/branches
  OUTPUT: boolean

  RETURN response.status === 401
END FUNCTION
```

#### Examples

- **Missing token**: Device was never registered; `localStorage` has no `deviceToken`. Both calls send no `Authorization` header. Middleware returns 401. Cashier dropdown shows "— Tidak ada kasir terdaftar —" with no explanation.
- **Expired token**: Device was registered 31 days ago; the 30-day JWT TTL has elapsed. Both calls send the expired token. Middleware returns 401. Same empty-dropdown outcome.
- **Corrupted token**: `deviceToken` in `localStorage` is a truncated or base64-corrupted string. Middleware JWT verification fails. Returns 401. Same empty-dropdown outcome.
- **Valid token (non-bug)**: Token is present and within TTL. Both calls return 200 with data. Dropdown populates correctly — this input must be fully preserved.

### Expected Behavior

#### Preservation Requirements

**Unchanged Behaviors:**
- When the device token is valid, `loadKasirList` MUST continue to fetch, parse, and populate `kasirList` state exactly as before
- When the device token is valid, the branches `useEffect` MUST continue to fetch, parse, and populate `cabangOptions` state exactly as before
- Cashier PIN login via `onKasirSubmit` MUST continue to work and redirect to `/kasir`
- Admin/owner email+password login via `onAdminSubmit` MUST continue to work and redirect to the appropriate dashboard
- The existing registration form shown when no token is present (`!token` → `setShowRegister(true)`) MUST continue to work
- `clearDeviceToken()`, `setDeviceToken()`, `getAuthHeaders()`, and all other exports in `src/core/auth/client.ts` MUST retain their existing behavior

**Scope:**
All fetch paths that do NOT return HTTP 401 must be completely unaffected by this fix. This includes:
- Successful `GET /api/users?role=kasir` (200 response)
- Successful `GET /api/branches` (200 response)
- Network errors (non-HTTP failures, offline) — these stay in the existing `.catch` paths
- Any other status codes (e.g., 500) — not reclassified by this fix

### Hypothesized Root Cause

1. **Silent error discard in `loadKasirList`**: The chain `.then((r) => r.ok ? r.json() : null).catch(() => {})` converts a 401 response to `null` data and silently falls through without setting any error state or showing the registration form.

2. **Silent error discard in the branches `useEffect`**: The same `r.ok ? r.json() : null` pattern converts the 401 to `null`, and `.catch(() => {})` absorbs any thrown error. No error state is set.

3. **No pre-flight token validation**: There is no check whether the token is likely expired before making the calls. `isDeviceRegistered()` only checks token presence, not expiry. A helper that also checks the `exp` claim would let the page handle expiry before the round-trip, but the primary fix is correct 401 response handling because a corrupted token cannot be detected client-side before the round-trip.

4. **Missing `reRegisterReason` state**: The registration form has no mechanism to display a contextual message explaining why it appeared (e.g., expired session vs. first-time setup), causing operator confusion.

### Correctness Properties

Property 1: Bug Condition — 401 Triggers Re-Registration Prompt

_For any_ fetch response where `isBugCondition` returns true (status is 401), the fixed login page SHALL call `clearDeviceToken()`, set `showRegister(true)`, and set `reRegisterReason` to `"Sesi perangkat telah berakhir. Daftarkan ulang perangkat ini."`, causing the registration form to appear with the contextual message visible.

**Validates: Requirements 2.2, 2.3, 2.4**

Property 2: Preservation — Valid Token Path Unchanged

_For any_ fetch response where `isBugCondition` returns false (status is not 401), the fixed login page SHALL produce exactly the same state changes as the original code — populating `kasirList` or `cabangOptions` on success, leaving them at defaults on network error — without touching `showRegister` or `reRegisterReason`.

**Validates: Requirements 3.1, 3.2, 3.3**

### Fix Implementation

#### Changes Required

**File**: `src/core/auth/client.ts`

**Function**: new export `isDeviceTokenLikelyValid`

**Specific Changes**:
1. **Add `isDeviceTokenLikelyValid()` helper**: Retrieve the device token with `getDeviceToken()`. Return `false` if it is null. Split on `.`, decode the payload with `atob` (same approach as `decodeSessionToken`), parse JSON, and check that `payload.exp * 1000 > Date.now()`. Return `false` on any parse error. Return `true` only when the token is present and not yet expired. This function is for UI pre-flight only; it does not replace server-side verification.

---

**File**: `src/app/masuk/page.tsx`

**Changes**:
2. **Add `reRegisterReason` state**: Add `const [reRegisterReason, setReRegisterReason] = useState<string | null>(null)` alongside the existing `showRegister` state.

3. **Fix `loadKasirList`**: Replace the silent discard with a structured check. After `fetch`, inspect `r.ok` and `r.status`. If `r.status === 401`, call `clearDeviceToken()`, call `setReRegisterReason('Sesi perangkat telah berakhir. Daftarkan ulang perangkat ini.')`, and call `setShowRegister(true)`. Otherwise if `!r.ok`, return early without crashing. Keep the success path unchanged.

4. **Fix branches `useEffect`**: Apply the identical 401 guard to the `fetch('/api/branches', ...)` chain. On `r.status === 401`, call `clearDeviceToken()`, `setReRegisterReason(...)`, and `setShowRegister(true)`.

5. **Render `reRegisterReason` in the registration form section**: When `showRegister` is true and `reRegisterReason` is non-null, render an amber/warning banner above the registration form with the message text so the operator understands why re-registration is required.

6. **Clear `reRegisterReason` on successful registration**: In `handleRegisterDevice`, after `setShowRegister(false)`, call `setReRegisterReason(null)` so the banner does not persist on a future appearance of the form.

### Testing Strategy

#### Validation Approach

The testing strategy follows a two-phase approach: first, surface counterexamples that demonstrate the bug on unfixed code by simulating 401 responses, then verify the fix works correctly and preserves existing behavior for all non-401 paths.

#### Exploratory Bug Condition Checking

**Goal**: Surface counterexamples that demonstrate the bug BEFORE implementing the fix. Confirm or refute the root cause analysis. If we refute, we will need to re-hypothesize.

**Test Plan**: Write tests that mock `fetch` to return a 401 response for `/api/users?role=kasir` and `/api/branches`, then assert that the registration form is shown with the contextual message. Run these tests on the UNFIXED code to observe failures and understand the root cause.

**Test Cases**:
1. **Kasir 401 Test**: Mock `fetch('/api/users?role=kasir')` to return `{ status: 401, ok: false }`. Assert `showRegister` is set to `true` and the re-registration reason message is visible (will fail on unfixed code)
2. **Branches 401 Test**: Mock `fetch('/api/branches')` to return `{ status: 401, ok: false }`. Assert `showRegister` is set to `true` and the re-registration reason message is visible (will fail on unfixed code)
3. **Both 401 Test**: Mock both fetches to return 401. Assert only one re-registration prompt is shown — not duplicate state flips (will fail on unfixed code)
4. **Corrupted Token 401 Test**: Set `deviceToken` to a malformed string. Mock both fetches to return 401. Assert form shows with reason message (will fail on unfixed code)

**Expected Counterexamples**:
- `showRegister` remains `false` after a 401 response — the form never appears
- `kasirList` stays empty with no user-visible explanation

#### Fix Checking

**Goal**: Verify that for all inputs where the bug condition holds, the fixed function produces the expected behavior.

**Pseudocode:**
```
FOR ALL response WHERE isBugCondition(response) DO
  result := loginPage_fixed.handleBootstrapResponse(response)
  ASSERT showRegister === true
  ASSERT reRegisterReason === "Sesi perangkat telah berakhir. Daftarkan ulang perangkat ini."
  ASSERT deviceToken === null  // clearDeviceToken() was called
END FOR
```

#### Preservation Checking

**Goal**: Verify that for all inputs where the bug condition does NOT hold, the fixed login page produces the same state changes as the original code.

**Pseudocode:**
```
FOR ALL response WHERE NOT isBugCondition(response) DO
  ASSERT loginPage_original.state === loginPage_fixed.state
END FOR
```

**Testing Approach**: Property-based testing is recommended for preservation checking because:
- It generates many test cases automatically across the response space (various 2xx codes, 5xx codes, network errors)
- It catches edge cases that manual unit tests might miss
- It provides strong guarantees that behavior is unchanged for all non-401 responses

**Test Plan**: Observe behavior on UNFIXED code first for successful responses and non-401 errors, then write property-based tests capturing that behavior.

**Test Cases**:
1. **200 Success Preservation**: Mock both fetches to return 200 with valid data. Assert `kasirList` and `cabangOptions` populate correctly and `showRegister` stays `false`
2. **Network Error Preservation**: Mock both fetches to throw a network error. Assert the existing empty-state fallbacks are preserved and `showRegister` stays `false`
3. **500 Error Preservation**: Mock both fetches to return 500. Assert the page does not crash and `showRegister` is not changed (500 is not a 401)
4. **Post-Registration Flow Preservation**: After successful registration, assert `reRegisterReason` is `null` and the login form renders normally

#### Unit Tests

- Test `isDeviceTokenLikelyValid()` with a valid token (returns `true`), an expired token (returns `false`), a missing token (returns `false`), and a malformed token (returns `false`)
- Test `loadKasirList` mock: 401 response triggers `clearDeviceToken` and `setShowRegister(true)`
- Test branches `useEffect` mock: 401 response triggers `clearDeviceToken` and `setShowRegister(true)`
- Test that `reRegisterReason` is cleared after successful device registration

#### Property-Based Tests

- Generate random HTTP status codes ≠ 401 for the bootstrap fetches and verify `showRegister` is not set to `true` by the error path
- Generate random valid JWT payloads with varying `exp` values and verify `isDeviceTokenLikelyValid()` returns `true` iff `exp * 1000 > Date.now()`
- Generate random token strings (empty, null, non-JWT format) and verify `isDeviceTokenLikelyValid()` safely returns `false` without throwing

#### Integration Tests

- Full registration flow: start with no token → see registration form → submit valid credentials → token stored → kasir list loads → PIN login succeeds
- Token expiry flow: start with expired token → kasir fetch returns 401 → registration form appears with re-registration message → re-register → kasir list loads
- Happy path unchanged: start with valid token → kasir and branches load → PIN login → redirect to `/kasir`
