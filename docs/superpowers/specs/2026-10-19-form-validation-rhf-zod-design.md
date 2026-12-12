# Form Validation Migration (RHF + Zod) — design

> Migrated from Kiro `.kiro/specs/form-validation-rhf-zod` on 2026-12-12. Text below is verbatim; only headings were demoted one level. Implementation plan: [2026-10-19-form-validation-rhf-zod.md](../plans/2026-10-19-form-validation-rhf-zod.md).

**Status:** 39 of 39 tasks complete.

## Requirements

### Introduction

Migrate all project forms from uncontrolled `useState` patterns to **react-hook-form (RHF) + zod**. The migration covers six form surfaces across four feature areas: device registration, cashier/admin login, store settings, branch creation, product add/edit dialog, and inbound goods receipt. All Zod schemas are co-located per feature. Inline field-level error messages replace silent validation. Server/API errors continue to use sonner toast. No existing Tailwind className patterns, UI structure, or non-form behaviors are changed.

### Glossary

- **RHF**: react-hook-form — React library for form state management and validation hooks.
- **Zod Schema**: A TypeScript-first runtime validation schema defined using the `zod` library.
- **useFieldArray**: RHF hook for managing dynamic arrays of form rows (line items).
- **Inline Error**: A `<p>` element rendered directly below a field showing the field's first validation error message.
- **PIN Keypad**: The custom on-screen numeric keypad and dot-indicator UI in `masuk/page.tsx`. Manages its own state via `useState` and is excluded from RHF registration.
- **PIN State Ref**: A `useRef` that bridges the `useState`-managed PIN string into RHF's `handleSubmit` callback for validation.
- **Diff Logic**: The pattern in `StoreTab` that computes a partial PATCH payload containing only fields whose value changed from the server-fetched original.
- **Device Registration Form**: The form in `masuk/page.tsx` shown when no device JWT is present (`showRegister === true`), with fields: Kode Toko, Kode Cabang, Nama Perangkat, Kata Sandi Admin.
- **Kasir Login Form**: The role-specific form section in `masuk/page.tsx` for the `kasir` role, with fields: Kasir dropdown and PIN dot indicator (PIN managed outside RHF).
- **Admin/Owner Login Form**: The role-specific form section in `masuk/page.tsx` for `admin` and `owner` roles, with fields: Email, Kata Sandi, Cabang dropdown, Ingat Perangkat checkbox.
- **BranchForm**: The inline add-branch form in `BranchTab.tsx` with fields: Nama Cabang, Kode Cabang, Alamat.
- **StoreForm**: The tenant info form in `StoreTab.tsx` with fields: Nama Toko, Alamat (textarea), Telepon, Email.
- **ProductDialog**: The add/edit product dialog in `ProductTab.tsx` with fields: Nama, SKU, Satuan, Harga Jual.
- **InboundHeaderForm**: The document-details section in `barang-masuk/page.tsx` with fields: Supplier (select), Nomor Faktur (text), Tanggal Terima (date), Gudang Tujuan (select).
- **InboundLineForm**: The per-row fields managed by `useFieldArray` in `barang-masuk/page.tsx`: Qty, HPP/unit, Margin %, No. Batch, Kedaluwarsa.
- **FEFO**: First Expired, First Out — batch deduction order enforced on the backend.

### Requirements

#### Requirement 1: Dependency Installation

**User Story:** As a developer, I want react-hook-form and zod added to the project dependencies, so that RHF and zod are available for import throughout the codebase.

##### Acceptance Criteria

1. THE System SHALL add `react-hook-form` at version `^7.53.0` to `dependencies` in `package.json`.
2. THE System SHALL add `zod` at version `^3.23.0` to `dependencies` in `package.json`.
3. THE System SHALL add `@hookform/resolvers` at version `^3.9.0` to `dependencies` in `package.json`.

---

#### Requirement 2: Zod Schema Co-location

**User Story:** As a developer, I want each feature's Zod schemas in a `schemas.ts` file co-located with the feature, so that validation rules are easy to find and reuse.

##### Acceptance Criteria

1. THE System SHALL create `src/core/auth/schemas.ts` containing a `deviceRegistrationSchema` Zod object and a `kasirLoginSchema` Zod object and an `adminLoginSchema` Zod object.
2. THE System SHALL create `src/features/tenants/schemas.ts` containing a `storeFormSchema` Zod object and a `branchFormSchema` Zod object.
3. THE System SHALL create `src/features/inventory/schemas.ts` containing a `productFormSchema` Zod object and an `inboundHeaderSchema` Zod object and an `inboundLineSchema` Zod object.
4. THE `deviceRegistrationSchema` SHALL require `tenantCode` (non-empty string, min 2 chars), `branchCode` (non-empty string, min 2 chars), `deviceName` (non-empty string, min 1 char), and `adminPassword` (non-empty string, min 1 char).
5. THE `kasirLoginSchema` SHALL require `kasirId` (non-empty string) and accept `pin` as a string validated only at submit time by a manual RHF rule (min 4, max 6 numeric digits).
6. THE `adminLoginSchema` SHALL require `email` (valid email format), `password` (non-empty string, min 1 char), `cabang` (non-empty string), and `rememberDevice` (boolean).
7. THE `branchFormSchema` SHALL require `name` (non-empty string, min 1 char) and `code` (non-empty string, min 2 chars) and accept an optional `address` (string or empty string).
8. THE `storeFormSchema` SHALL require `name` (non-empty string, min 1 char) and accept optional `address`, `phone`, and `email` fields as strings; `email` WHEN non-empty SHALL be validated as a valid email format.
9. THE `productFormSchema` SHALL require `name` (non-empty string), `sku` (non-empty string), `unit` (non-empty string, defaulting to `"pcs"`), and `defaultPrice` (number, minimum value 0).
10. THE `inboundHeaderSchema` SHALL require `supplier` (non-empty string), `invoice` (non-empty string, min 1 char), `date` (valid date string in YYYY-MM-DD format), and `warehouse` (non-empty string).
11. THE `inboundLineSchema` SHALL require `qty` (integer, min 1), `cost` (number, min 0), `margin` (number, min 0, max 100), `batch` (non-empty string, min 1 char), and `expiry` (string that is either empty or a valid YYYY-MM-DD date).

---

#### Requirement 3: Device Registration Form Migration

**User Story:** As an admin setting up a new device, I want inline validation errors on each field of the device registration form, so that I know exactly which field is wrong without needing a toast message.

##### Acceptance Criteria

1. WHEN the Device Registration Form is rendered, THE System SHALL initialize it with `useForm` using `zodResolver(deviceRegistrationSchema)`.
2. WHEN the user submits the Device Registration Form with any required field empty, THE System SHALL display an inline error message below that field before the API call is attempted.
3. WHEN a field in the Device Registration Form has a validation error, THE System SHALL apply a red border style (`border-red-500`) to that field's input element.
4. WHEN the server returns an error response from `/api/auth/register`, THE System SHALL display the error using `sonner toast.error` and SHALL NOT replace inline field errors.
5. THE System SHALL preserve the existing `toUpperCase()` transform on `tenantCode` and `branchCode` fields using RHF's `onChange` handler or a Zod transform.

---

#### Requirement 4: Kasir Login Form Migration

**User Story:** As a cashier, I want the cashier selection dropdown managed by RHF so that its validation integrates with form submission, while my PIN entry stays with the custom keypad.

##### Acceptance Criteria

1. WHEN the Kasir Login Form is rendered, THE System SHALL register the `kasirId` select field with `useForm` using `zodResolver(kasirLoginSchema)`.
2. THE System SHALL maintain the PIN value in `useState` and read it inside RHF's `handleSubmit` callback via a `useRef` (PIN state ref pattern).
3. WHEN `handleSubmit` is called and `pin.length < 4`, THE System SHALL set a RHF field error on the `pin` field using `setError` and display the error inline below the PIN dot-indicator.
4. WHEN `handleSubmit` is called and `kasirId` is empty, THE System SHALL display an inline error below the kasir dropdown.
5. THE System SHALL NOT register the on-screen PIN keypad buttons or the dot-indicator display with RHF.
6. WHEN the server returns an error from `/api/auth/pin-verify`, THE System SHALL display the error via `sonner toast.error`.

---

#### Requirement 5: Admin/Owner Login Form Migration

**User Story:** As an admin or owner, I want the login form fields validated by RHF+Zod so that I see inline errors before the API call is made.

##### Acceptance Criteria

1. WHEN the Admin/Owner Login Form is rendered, THE System SHALL initialize it with `useForm` using `zodResolver(adminLoginSchema)`.
2. WHEN the user submits with an invalid email format, THE System SHALL display an inline error below the email field.
3. WHEN the user submits with an empty password field, THE System SHALL display an inline error below the password field.
4. WHEN the server returns an error from `/api/auth/login`, THE System SHALL display the error via `sonner toast.error`.
5. THE System SHALL register the `cabang` select field and the `rememberDevice` checkbox with RHF.

---

#### Requirement 6: BranchForm Migration

**User Story:** As an admin, I want the add-branch form validated inline so that I see which fields are missing without submitting to the API.

##### Acceptance Criteria

1. WHEN BranchForm is rendered, THE System SHALL initialize it with `useForm` using `zodResolver(branchFormSchema)`.
2. WHEN the user submits with an empty Nama Cabang field, THE System SHALL display an inline error below that field.
3. WHEN the user submits with an empty Kode Cabang field, THE System SHALL display an inline error below that field.
4. THE `address` field SHALL render as a `<textarea>` element (replacing the current `<input type="text">`).
5. WHEN RHF `reset()` is called, THE System SHALL clear all field values and all inline errors.
6. WHEN the server returns an error from `POST /api/branches`, THE System SHALL display the error via `sonner toast.error`.

---

#### Requirement 7: StoreForm Migration

**User Story:** As an admin, I want the store settings form validated by RHF+Zod with inline errors, while preserving the diff-only PATCH behavior.

##### Acceptance Criteria

1. WHEN StoreForm is rendered and tenant data is loaded, THE System SHALL initialize RHF with `reset(loadedValues)` to populate all fields from the server response.
2. THE System SHALL preserve the diff logic: WHEN `handleSubmit` is called, THE System SHALL compute a partial payload containing only keys whose current value differs from the server-fetched `original` snapshot, and SHALL NOT send unchanged fields.
3. WHEN the user submits with an empty Nama Toko field, THE System SHALL display an inline error below that field.
4. WHEN the `email` field is non-empty and contains an invalid email format, THE System SHALL display an inline error below the email field.
5. WHEN the server returns an error from `PATCH /api/tenants/[id]`, THE System SHALL display the error via `sonner toast.error`.
6. THE `address` field SHALL render as a `<textarea>` element (the existing implementation already uses a textarea; THE System SHALL preserve this).
7. WHEN the cancel button is clicked, THE System SHALL call RHF `reset(original)` to restore field values to the last-saved state.

---

#### Requirement 8: ProductDialog Form Migration

**User Story:** As an admin, I want the product add/edit dialog form to show inline validation errors so that I know which field is invalid before the API call.

##### Acceptance Criteria

1. WHEN ProductDialog is opened, THE System SHALL initialize it with `useForm` using `zodResolver(productFormSchema)`.
2. WHEN ProductDialog is opened in edit mode, THE System SHALL populate fields with `reset(existingProductValues)`.
3. WHEN the user submits with an empty Nama field, THE System SHALL display an inline error below that field.
4. WHEN the user submits with an empty SKU field, THE System SHALL display an inline error below that field.
5. WHEN the user submits with a Harga Jual value below 0, THE System SHALL display an inline error below that field.
6. WHEN the dialog closes, THE System SHALL call RHF `reset(EMPTY_FORM)` to clear all field values and errors.
7. WHEN the server returns an error from the products API, THE System SHALL display the error via `sonner toast.error`.

---

#### Requirement 9: InboundHeaderForm Migration

**User Story:** As an admin receiving goods, I want the document-details header form (supplier, invoice, date, warehouse) validated by RHF+Zod so that inline errors surface before the save is attempted.

##### Acceptance Criteria

1. THE System SHALL manage `supplier`, `invoice`, `date`, and `warehouse` fields with `useForm` using `zodResolver(inboundHeaderSchema)`.
2. WHEN the user clicks "Simpan penerimaan" and the `invoice` field is empty, THE System SHALL display an inline error below the invoice input and SHALL NOT open the confirmation dialog.
3. WHEN the `date` field value is not a valid date string, THE System SHALL display an inline error below the date input.
4. WHEN the server returns an error from `POST /api/inbound`, THE System SHALL display the error via `sonner toast.error`.

---

#### Requirement 10: InboundLineForm Migration with useFieldArray

**User Story:** As an admin, I want each receiving line row's fields (qty, cost, margin, batch, expiry) managed by useFieldArray so that per-row validation is tracked by RHF.

##### Acceptance Criteria

1. THE System SHALL replace the `useState<ReceivingLine[]>` array with `useFieldArray` registered under the key `"lines"` on the same `useForm` instance as InboundHeaderForm.
2. WHEN `useFieldArray.append` is called (via barcode scan or manual add), THE System SHALL add a new row with default values `{ qty: 1, cost: 0, margin: 20, batch: '', expiry: '' }`.
3. WHEN a line row's `perishable` flag is true and `expiry` is empty at submit, THE System SHALL display an inline error below that row's expiry field.
4. WHEN a line row's `qty` value is less than 1 at submit, THE System SHALL display an inline error below that row's qty field.
5. WHEN a line row's `cost` value is less than 0 at submit, THE System SHALL display an inline error below that row's cost field.
6. WHEN `useFieldArray.remove` is called, THE System SHALL remove the corresponding row's RHF state and clear its errors.
7. THE System SHALL preserve the existing per-row derived display values (sell price = `cost * (1 + margin/100)`, subtotal HPP = `qty * cost`) as computed values read from RHF's `watch` output, NOT as separate state.

---

#### Requirement 11: Inline Error Display Pattern

**User Story:** As a user, I want inline error messages displayed consistently below each invalid field in all migrated forms, so that I can identify and fix validation errors without reading toast notifications.

##### Acceptance Criteria

1. WHEN a field has a RHF validation error, THE System SHALL render a `<p>` element with class `text-xs text-red-500 mt-1` directly below the field's input element.
2. THE System SHALL display only the first error message per field.
3. WHEN a field's value becomes valid, THE System SHALL remove the inline error element from the DOM.
4. WHEN a field has a validation error, THE System SHALL apply `border-red-500` to the field's input border class (replacing the default `border-[#cbd2dc]` or `border-[#d1d5db]`).
5. THE System SHALL NOT use sonner toast for client-side field validation errors.

## Design

### Overview

This design migrates six form surfaces from ad-hoc `useState` validation to **react-hook-form (RHF) + zod**. The goal is per-field inline errors, co-located per-feature schemas, and preserved existing Tailwind styling and non-form behavior. Server/API errors continue to use sonner toast; client-side field validation never uses toast.

Three shared pieces are introduced to keep the six migrations consistent and DRY:
1. **Per-feature Zod schemas** in three `schemas.ts` files (auth, tenants, inventory).
2. A tiny **`<FieldError>`** shared component + a `fieldBorder()` helper for the inline-error display pattern (Requirement 11).
3. A pure **`computeDiff()`** helper extracted from StoreTab so the diff-only PATCH logic is testable in isolation.

No existing Tailwind `className` strings, UI structure, or non-form behaviors are altered. The PIN keypad remains `useState`-driven and is bridged into RHF via a ref.

### Architecture

```
src/
├── core/
│   └── auth/
│       └── schemas.ts            # deviceRegistrationSchema, kasirLoginSchema, adminLoginSchema
├── features/
│   ├── tenants/
│   │   └── schemas.ts            # storeFormSchema, branchFormSchema
│   └── inventory/
│       └── schemas.ts            # productFormSchema, inboundHeaderSchema, inboundLineSchema
└── shared/
    └── components/
        └── forms/
            ├── FieldError.tsx    # <p> inline error element
            └── fieldBorder.ts     # border class helper
src/shared/utils/
└── diff.ts                       # computeDiff() pure helper for StoreForm PATCH
```

#### Data flow

Each migrated form follows the same shape:

1. `useForm({ resolver: zodResolver(schema), defaultValues })` initializes RHF state.
2. `register()` / `Controller` binds inputs. The PIN keypad is exempt (see Kasir section).
3. On submit, RHF runs Zod validation. Invalid fields get `errors[fieldName]`.
4. Invalid submission stops before the API call; inline `<FieldError>` renders below each bad field.
5. Valid submission runs the existing API call (unchanged endpoint, unchanged payload shape). Server errors go to `sonner toast.error`.

#### Scope boundary — what does NOT change

- Endpoint URLs, request methods, and payload key names.
- Tailwind `className` strings on inputs, selects, labels, and layout wrappers.
- Non-form UI: role selector, keypad buttons, dot indicator, tables, status badges, dialogs.
- The `getAuthHeaders()` / `getDeviceToken()` / `setSessionToken()` auth helpers.

### Components and Interfaces

#### Shared: `<FieldError>` (Requirement 11)

A minimal presentational component so every form renders inline errors identically.

```tsx
// src/shared/components/forms/FieldError.tsx
import { ReactNode } from 'react';

interface FieldErrorProps {
  children?: ReactNode;
}

/** Renders the single inline error below a field. Renders nothing when no error. */
export function FieldError({ children }: FieldErrorProps) {
  if (!children) return null;
  return <p className="text-xs text-red-500 mt-1">{children}</p>;
}
```

Only the first error message per field is shown (RHF already surfaces one message per field by default). When the field becomes valid, `errors[field]` is `undefined`, so `<FieldError>` returns `null` and is removed from the DOM — satisfying Requirement 11.3.

#### Shared: `fieldBorder()` helper (Requirement 11.4)

Inputs across the forms use two default border tokens: `border-[#cbd2dc]` (auth/store/inbound) and `border-[#d1d5db]` (branch/product). A helper swaps in `border-red-500` on error and preserves the original otherwise.

```ts
// src/shared/components/forms/fieldBorder.ts

/**
 * Returns the input border className.
 * When the field has an error, replaces the default border with `border-red-500`.
 * `defaultBorder` is the form's normal border token (e.g. 'border-[#cbd2dc]').
 */
export function fieldBorder(
  hasError: boolean,
  defaultBorder: string,
): string {
  return hasError ? 'border-red-500' : defaultBorder;
}
```

Usage in a registered field:

```tsx
<input
  {...register('tenantCode')}
  className={cn(
    'w-full min-h-[46px] px-3 text-base rounded-[10px] focus:outline-none focus:ring-[3px] focus:ring-[#e2f2ee]',
    fieldBorder(!!errors.tenantCode, 'border-[#cbd2dc]'),
    !errors.tenantCode && 'focus:border-[#0f6d5f]',
  )}
/>
<FieldError>{errors.tenantCode?.message}</FieldError>
```

#### Shared: `computeDiff()` (Requirement 7.2)

Extracted from StoreTab so the diff logic is a pure, testable function.

```ts
// src/shared/utils/diff.ts

/**
 * Returns a partial object containing only keys where `current` differs from `original`.
 * Used by StoreForm to build a PATCH payload of changed fields only.
 */
export function computeDiff<T extends Record<string, unknown>>(
  original: T,
  current: T,
): Partial<T> {
  const changed: Partial<T> = {};
  (Object.keys(current) as (keyof T)[]).forEach((key) => {
    if (current[key] !== original[key]) {
      changed[key] = current[key];
    }
  });
  return changed;
}
```

### Data Models

All schemas live per-feature. Each uses `z.object(...)` with `required_error` / `min` messages in Indonesian to match the UI language.

#### `src/core/auth/schemas.ts` (Requirements 2.1, 2.4, 2.5, 2.6)

```ts
import { z } from 'zod';

export const deviceRegistrationSchema = z.object({
  tenantCode: z.string().min(2, 'Kode Toko minimal 2 karakter'),
  branchCode: z.string().min(2, 'Kode Cabang minimal 2 karakter'),
  deviceName: z.string().min(1, 'Nama perangkat wajib diisi'),
  adminPassword: z.string().min(1, 'Kata sandi admin wajib diisi'),
});

export const kasirLoginSchema = z.object({
  kasirId: z.string().min(1, 'Pilih kasir aktif terlebih dahulu'),
  // pin is validated manually at submit time (see Kasir section)
  pin: z.string().optional(),
});

export const adminLoginSchema = z.object({
  email: z.string().email('Format email tidak valid'),
  password: z.string().min(1, 'Kata sandi wajib diisi'),
  cabang: z.string().min(1, 'Pilih cabang'),
  rememberDevice: z.boolean(),
});
```

#### `src/features/tenants/schemas.ts` (Requirements 2.2, 2.7, 2.8)

```ts
import { z } from 'zod';

export const branchFormSchema = z.object({
  name: z.string().min(1, 'Nama cabang wajib diisi'),
  code: z.string().min(2, 'Kode cabang minimal 2 karakter'),
  address: z.string().optional().default(''),
});

export const storeFormSchema = z.object({
  name: z.string().min(1, 'Nama toko wajib diisi'),
  address: z.string().optional().default(''),
  phone: z.string().optional().default(''),
  email: z
    .string()
    .optional()
    .refine((v) => !v || z.string().email().safeParse(v).success, {
      message: 'Format email tidak valid',
    }),
});
```

#### `src/features/inventory/schemas.ts` (Requirements 2.3, 2.9, 2.10, 2.11)

```ts
import { z } from 'zod';

const dateStr = z
  .string()
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), {
    message: 'Tanggal tidak valid',
  })
  .refine((v) => !Number.isNaN(Date.parse(v)), {
    message: 'Tanggal tidak valid',
  });

export const productFormSchema = z.object({
  name: z.string().min(1, 'Nama wajib diisi'),
  sku: z.string().min(1, 'SKU wajib diisi'),
  unit: z.string().min(1, 'Satuan wajib diisi').default('pcs'),
  defaultPrice: z.coerce.number().min(0, 'Harga jual tidak boleh negatif'),
});

export const inboundHeaderSchema = z.object({
  supplier: z.string().min(1, 'Supplier wajib diisi'),
  invoice: z.string().min(1, 'Nomor faktur wajib diisi'),
  date: dateStr,
  warehouse: z.string().min(1, 'Gudang tujuan wajib diisi'),
});

export const inboundLineSchema = z.object({
  qty: z.coerce.number().int().min(1, 'Qty minimal 1'),
  cost: z.coerce.number().min(0, 'HPP tidak boleh negatif'),
  margin: z.coerce.number().min(0, 'Margin minimal 0').max(100, 'Margin maksimal 100'),
  batch: z.string().min(1, 'No. batch wajib diisi'),
  expiry: z
    .string()
    .refine((v) => v === '' || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))), {
      message: 'Tanggal kedaluwarsa tidak valid',
    }),
});
```

Note: `z.coerce.number()` lets number inputs (which are `string` in the DOM) validate cleanly while keeping the `number` type in the parsed output.

### Form Migration Details

#### Device Registration Form (Requirement 3)

- `useForm({ resolver: zodResolver(deviceRegistrationSchema) })`.
- Each input uses `register()`. The `toUpperCase()` transform is preserved via `onChange` in `register`:
  ```ts
  register('tenantCode', {
    onChange: (e) => e.target.value.toUpperCase(),
  })
  ```
  Actually `register`'s `onChange` must return the value; the cleaner approach is a Zod `transform` or a `setValue` inside `onChange`. Using `setValue` keeps the DOM controlled:
  ```ts
  <input
    {...register('tenantCode')}
    onChange={(e) => setValue('tenantCode', e.target.value.toUpperCase(), { shouldValidate: true })}
  />
  ```
- The existing manual `if (!regTenantCode || ...)` guard is removed; RHF handles it.
- On `/api/auth/register` error, `toast.error(data.error)` is kept; inline errors are untouched.

#### Kasir Login Form (Requirement 4)

The PIN keypad stays `useState`-driven. A `useRef` bridges it into RHF.

```ts
const pinRef = useRef('');
// keep ref in sync with the keypad state
useEffect(() => { pinRef.current = pin; }, [pin]);

const { register, handleSubmit, setError, formState: { errors } } = useForm({
  resolver: zodResolver(kasirLoginSchema),
});

const onSubmit = handleSubmit(async (data) => {
  const pin = pinRef.current;
  if (pin.length < 4) {
    setError('pin', { type: 'manual', message: 'PIN harus 4–6 digit angka.' });
    return;
  }
  if (!data.kasirId) {
    setError('kasirId', { type: 'manual', message: 'Pilih kasir aktif terlebih dahulu.' });
    return;
  }
  // existing fetch to /api/auth/pin-verify unchanged
});
```

- `kasirId` select is registered with RHF. PIN keypad buttons, dot indicator, and hidden PIN `<input>` are NOT registered (Requirement 4.5).
- The inline error for `pin` renders below the dot-indicator via `<FieldError>{errors.pin?.message}</FieldError>`.
- `formRef.current?.requestSubmit()` from the physical-key handler now triggers `onSubmit` (RHF's `handleSubmit`).

#### Admin/Owner Login Form (Requirement 5)

- `useForm({ resolver: zodResolver(adminLoginSchema) })`.
- `email`, `password`, `cabang` (select), and `rememberDevice` (checkbox) are all registered.
- The `showPassword` toggle remains `useState` (it is UI-only, not form data).
- The `selectedCabang` filtering by role remains outside RHF — RHF holds the chosen value, the visible options list is computed as today.
- On `/api/auth/login` error: `toast.error`.

#### BranchForm (Requirement 6)

- `useForm({ resolver: zodResolver(branchFormSchema) })`.
- `address` becomes a `<textarea>` (replacing the current `<input type="text">`). Existing Tailwind classes are preserved.
- `handleCancel` calls `reset()` (clears values + errors).
- After successful `POST /api/branches`, call `reset()` to clear the form for the next entry.
- The `toUpperCase()` on `code` is preserved via `setValue('code', e.target.value.toUpperCase(), { shouldValidate: true })`.

#### StoreForm (Requirement 7)

- `useForm({ resolver: zodResolver(storeFormSchema) })`.
- After tenant data loads, call `reset(loadedValues)` to populate fields (Requirement 7.1). Keep `original` snapshot in a `ref` for diff.
- On submit, `handleSubmit` calls `computeDiff(original, currentValues)` to build the partial PATCH payload. If empty, show `toast.info('Tidak ada perubahan...')` and return (preserves current behavior).
- Cancel button calls `reset(original)` (Requirement 7.7).
- `address` stays a `<textarea>` (already is).

#### ProductDialog (Requirement 8)

- `useForm({ resolver: zodResolver(productFormSchema) })`.
- On open in edit mode: `reset(existingProductValues)`. Note `defaultPrice` must be coerced to string for the input then parsed back by `z.coerce.number()`.
- On close: `reset(EMPTY_FORM)` where `EMPTY_FORM = { name: '', sku: '', unit: 'pcs', defaultPrice: '' }`.
- The dialog `onOpenChange` callback triggers `reset(EMPTY_FORM)` when closing.

#### InboundHeaderForm (Requirement 9)

- `supplier`, `invoice`, `date`, `warehouse` managed by the same `useForm` instance as the lines (Requirement 10.1 uses one form).
- On "Simpan penerimaan" click, call `handleSubmit(onSave)`. If validation fails, inline errors appear and the confirmation dialog does NOT open (Requirement 9.2).

#### InboundLineForm with useFieldArray (Requirement 10)

- Replace `useState<ReceivingLine[]>` with `useFieldArray({ control, name: 'lines' })` on the same form instance as the header.
- Default new row: `{ qty: 1, cost: 0, margin: 20, batch: '', expiry: '' }`.
- Per-row derived values (sell price, subtotal) are computed from `watch()` output, not stored as separate state:
  ```ts
  const watchedLines = watch('lines');
  const sellPrice = (row: typeof watchedLines[number]) => row.cost * (1 + row.margin / 100);
  const subtotal = (row: typeof watchedLines[number]) => row.qty * row.cost;
  ```
- `append` (barcode scan / manual add) and `remove` use the `useFieldArray` methods, which keep RHF state and errors in sync automatically (Requirement 10.6).
- Perishable expiry validation: at submit, a custom `validate` or a manual `setError` per row when `perishable && !expiry`.

### Error Handling

- **Client-side field errors** (Zod/RHF): rendered inline via `<FieldError>`. Never toast. `border-red-500` on the input.
- **Server errors** (non-ok response): `sonner toast.error(data.error || fallback)`. Inline field errors are left intact (Requirement 3.4).
- **Network errors** (catch block): `toast.error('Koneksi gagal. Periksa jaringan internet.')` — preserved from existing code.

### Correctness Properties


*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*


#### Property 1: Device registration schema accepts valid and rejects invalid inputs

For any strings `tenantCode` (length >= 2), `branchCode` (length >= 2), `deviceName` (length >= 1), and `adminPassword` (length >= 1), `deviceRegistrationSchema.parse()` SHALL succeed; for any input where any required field is shorter than its minimum, `safeParse()` SHALL return a failed result naming that field.

**Validates: Requirements 2.4**

#### Property 2: Admin login schema validates email format

For any string containing a valid email address, `adminLoginSchema` SHALL parse the `email` field successfully; for any string without an `@` symbol, `adminLoginSchema.safeParse()` SHALL fail with an error on the `email` field. For any empty `password`, `cabang`, or non-boolean `rememberDevice`, the parse SHALL fail on that field.

**Validates: Requirements 2.6**

#### Property 3: Branch form schema accepts required fields and optional address

For any non-empty `name` and `code` of length >= 2, `branchFormSchema.parse()` SHALL succeed regardless of whether `address` is provided, empty, or omitted. For any `name` shorter than 1 or `code` shorter than 2, `safeParse()` SHALL fail naming that field.

**Validates: Requirements 2.7**

#### Property 4: Store form schema conditionally validates email

For any non-empty `name`, `storeFormSchema` SHALL parse successfully when `email` is empty or a valid email, and SHALL fail on the `email` field when `email` is non-empty and not a valid email format.

**Validates: Requirements 2.8**

#### Property 5: Product form schema enforces non-negative price

For any non-empty `name`, `sku`, `unit`, and `defaultPrice` >= 0, `productFormSchema.parse()` SHALL succeed and `defaultPrice` SHALL be a number. For any negative `defaultPrice`, `safeParse()` SHALL fail on `defaultPrice`.

**Validates: Requirements 2.9**

#### Property 6: Inbound header schema validates date format

For any `supplier`, `invoice`, and `warehouse` non-empty, and `date` matching `YYYY-MM-DD` that is a real calendar date, `inboundHeaderSchema.parse()` SHALL succeed. For any `date` not matching `YYYY-MM-DD` or not a real date, `safeParse()` SHALL fail on `date`.

**Validates: Requirements 2.10**

#### Property 7: Inbound line schema enforces ranges and optional expiry

For any integer `qty` >= 1, `cost` >= 0, `margin` in [0, 100], non-empty `batch`, and `expiry` either empty or a valid `YYYY-MM-DD`, `inboundLineSchema.parse()` SHALL succeed. For any `qty` < 1, `cost` < 0, `margin` outside [0, 100], empty `batch`, or invalid `expiry`, `safeParse()` SHALL fail naming that field.

**Validates: Requirements 2.11**

#### Property 8: Diff helper returns only changed keys

For any two form-state objects `original` and `current` of the same shape, `computeDiff(original, current)` SHALL return an object containing exactly the keys where `current[key] !== original[key]`, each mapped to `current[key]`. When `original` and `current` are deeply equal, the result SHALL be an empty object.

**Validates: Requirements 7.2**

#### Property 9: Inbound line derived calculations are correct

For any `qty` >= 1, `cost` >= 0, and `margin` in [0, 100], the sell price SHALL equal `cost * (1 + margin / 100)` and the subtotal HPP SHALL equal `qty * cost`, computed from the `watch()` output without separate state.

**Validates: Requirements 10.7**

#### Property 10: Inline error element is absent when field is valid

For any registered form field, when `formState.errors[fieldName]` is undefined, `<FieldError>` SHALL render nothing (null), so no error element appears in the DOM for that field.

**Validates: Requirements 11.3**

### Testing Strategy

- **Property tests** (fast-check, >= 100 iterations): Properties 1–9 cover the pure Zod schemas, `computeDiff`, and the derived-calculation helpers. These run fast and in-memory.
- **Example tests**: Each form's specific UI behaviors (error border, toast on server error, reset on close/cancel, PIN state ref bridge) are covered by example-based component tests with representative inputs.
- **Smoke check**: `package.json` dependency presence (Requirements 1.1–1.3) is a single assertion, not a property test.

Property tests must be tagged: **Feature: form-validation-rhf-zod, Property N: {property_text}**.
