# Bugfix Requirements Document

## Introduction

The login page (`/masuk`) makes two bootstrap API calls — `GET /api/users?role=kasir` and `GET /api/branches` — to populate the cashier dropdown and branch selector before any user has authenticated. Both calls rely on a device token stored in `localStorage` as their credential. When the device token is missing (device never registered), expired (30-day TTL elapsed), or corrupted, the middleware rejects the requests with HTTP 401. The login page currently swallows these errors silently via `.catch(() => {})`, leaving the cashier list empty with no feedback to the operator. This breaks the login flow completely on any device that needs re-registration.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN the device token is absent from `localStorage` THEN the system sends `GET /api/users?role=kasir` and `GET /api/branches` with no `Authorization` header and receives HTTP 401 from the middleware

1.2 WHEN the device token has expired THEN the system sends both bootstrap requests with an expired JWT and the middleware rejects them with HTTP 401

1.3 WHEN the device token is present but malformed or corrupted THEN the system sends the malformed token and the middleware rejects the requests with HTTP 401

1.4 WHEN any of the bootstrap calls return HTTP 401 THEN the system silently swallows the error, the cashier dropdown renders empty, and the operator has no indication that re-registration is required

### Expected Behavior (Correct)

2.1 WHEN the device token is absent from `localStorage` THEN the system SHALL detect the missing token before making the bootstrap calls and display a "device not registered" prompt that guides the operator to register the device

2.2 WHEN the device token has expired THEN the system SHALL detect the 401 response from the bootstrap calls, classify it as a token-expiry condition, and display a "re-register device" prompt instead of an empty form

2.3 WHEN the device token is present but malformed or corrupted THEN the system SHALL treat the resulting 401 response identically to an expired token and display the "re-register device" prompt

2.4 WHEN the bootstrap calls return HTTP 401 for any device-credential reason THEN the system SHALL surface a visible, actionable error state on the login page — not an empty dropdown — so the operator knows to re-register the device

### Unchanged Behavior (Regression Prevention)

3.1 WHEN the device token is valid and not expired THEN the system SHALL CONTINUE TO load the cashier list from `GET /api/users?role=kasir` and populate the dropdown correctly

3.2 WHEN the device token is valid and not expired THEN the system SHALL CONTINUE TO load the branch list from `GET /api/branches` and populate the branch selector correctly

3.3 WHEN a cashier authenticates with a valid PIN after the bootstrap data loads THEN the system SHALL CONTINUE TO create a session token and redirect to the POS dashboard

3.4 WHEN the middleware receives a valid device-token-authenticated request to any protected endpoint outside the login page THEN the system SHALL CONTINUE TO inject `x-tenant-id`, `x-branch-id`, and `x-device-id` headers and allow the request to proceed

3.5 WHEN the `/api/auth/*` routes are accessed THEN the system SHALL CONTINUE TO bypass JWT verification as before
