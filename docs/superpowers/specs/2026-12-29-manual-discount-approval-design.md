# Manual Discount Approval — Future Work Note

**Status:** Not implemented — backlog note created 2026-12-29.

## Why this note exists

Checkout currently accepts any `manualDiscountAmount` from a cashier and stores
`discountApprovedBy = null` (`src/features/transactions/processTransaction.ts`).
The original design (`docs/superpowers/specs/2026-12-16-remove-offline-first-rest-design.md`)
and `AGENTS.md` say manual discounts require admin/owner approval, and the
database already has `Transaction.discountApprovedBy`. The approval flow and POS
approval UI were dropped during the offline-first removal.

## Required behavior

- Any manual discount above the allowed threshold (default: any amount > 0)
  needs an approval from an active `admin`/`owner` in the same tenant.
- Approval must be verified on the server. Never trust a client role, header, or
  approver ID from the request body.
- Approval must be bound to the tenant, device, and preferably the current cart
  total/discount amount, and expire quickly (for example 2 minutes).
- Checkout must reject an unapproved manual discount with a clear error
  (403/409) and leave stock/cart unchanged.
- Successful checkout stores the approver's user ID in
  `Transaction.discountApprovedBy` and logs an audit entry for the approval.
- POS must ask for admin/owner approval before submitting a discounted sale.

## Suggested minimal design

1. Add an approval endpoint (for example `POST /api/transactions/discount-approval`)
   that verifies the approver's admin/owner PIN or password with the existing
   auth helpers and rate limiting.
2. Issue a short-lived JWT signed with `JWT_SECRET` containing at least
   `tenantId`, `branchId`, `deviceId`, `approverUserId`, `approverRole`,
   `action: 'manual_discount'`, `discountAmount`, and `expiresIn` (~2 min).
   The existing spec calls this the `discountApproval` token.
3. Extend `OnlineTransactionInput` with `discountApproval?: string | null`.
   In `processTransaction.ts`, if `manualDiscountAmount > 0`, verify the token,
   check tenant/branch/device/action match, approver is still active and
   admin/owner, and discount amount matches. Store `approverUserId` in
   `discountApprovedBy`.
4. In `src/app/(dashboard)/pos/page.tsx`, when manual discount > 0, open an
   approval dialog (admin/owner selector + PIN) before calling checkout, and
   send the token in the checkout payload.
5. Add an audit log entry `transaction.discount_approved`.

## Tests to add or update

- Update `src/app/api/inventory/__tests__/must-fix.integration.test.ts`
  ("stores manual discount, rounding, and reference without approval") so it
  asserts: without approval -> 4xx and no transaction; with admin/owner
  approval -> 201, `discountApprovedBy` set, discount stored.
- Invalid/expired token, wrong tenant/device, cashier-as-approver, mismatched
  discount amount -> rejected.
- Amount 0 manual discount still works without approval.
- Unit tests for token verification helper.

## Files likely touched

- `src/features/transactions/processTransaction.ts`
- `src/app/api/transactions/route.ts`
- new approval route under `src/app/api/transactions/`
- `src/app/(dashboard)/pos/page.tsx`
- `src/features/transactions/__tests__/` and existing integration test above

## Risks if skipped

A cashier can discount a sale to any amount without admin/owner knowledge, and
existing transactions give no way to tell who approved a manual discount.
