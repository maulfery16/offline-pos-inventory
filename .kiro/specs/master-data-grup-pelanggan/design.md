# Design Document: Master Data Grup Pelanggan

## Overview

The Customer Group master data feature extends the POS system with a classification mechanism for customer segments (Silver, Bronze, Gold, etc.). Each customer group defines two key attributes that affect transaction calculations: a discount percentage and a price level tier.

This feature follows the established offline-first architecture pattern used for Units, Categories, and Brands. Data resides in WatermelonDB on the client and synchronizes bidirectionally with PostgreSQL on the backend. The UI implements inline table editing with admin-only access, matching the existing master data UX patterns.

The discount percentage directly integrates with the POS transaction flow: when a customer with a group is selected at `/kasir`, the system applies the group's discount to the subtotal before displaying the final total. The price level attribute prepares the system for future tiered pricing features but is not implemented in transaction logic at this stage.

Customer group codes must remain unique per tenant (case-insensitive), enforced at both database and application layers. Soft deletion prevents data loss while maintaining referential integrity with the future `customers` table.

## Architecture

### Component Hierarchy

```
RetailShell
  └─ /grup-pelanggan page (admin-only)
       ├─ CustomerGroupTable (desktop)
       │    ├─ InlineReadRow (per group)
       │    ├─ InlineEditRow (edit mode)
       │    └─ InlineNewRow (add mode)
       └─ CustomerGroupCardList (mobile)
            └─ CustomerGroupCard (per group)
```

### Data Flow

**Offline-First Read Path:**
1. Component mounts → `useCustomerGroups` hook queries WatermelonDB
2. WatermelonDB returns observable result set (filtered by `deletedAt IS NULL`, ordered by `priceLevel ASC, code ASC`)
3. Hook updates React state → UI renders table/cards within 500ms

**Create/Update Path:**
1. User saves inline edit → Frontend validates with Zod schema
2. POST/PATCH to `/api/customer-groups` → Backend validates tenantId from JWT
3. Backend writes to PostgreSQL → Returns created/updated record
4. Frontend writes same record to WatermelonDB (`db.write`)
5. Observable subscription triggers re-render

**Soft Delete Path:**
1. User confirms deletion → DELETE `/api/customer-groups/[id]`
2. Backend checks for active customers referencing this group
3. If none exist → Update `deletedAt` timestamp in PostgreSQL
4. Frontend calls `record.markAsDeleted()` in WatermelonDB
5. Record disappears from UI (filtered by query)

**Sync Path:**
1. Device reconnects → Sync engine calls `GET /api/sync?lastPulledAt={ts}`
2. Backend returns `customer_groups` changes (created/updated/deleted arrays)
3. Sync engine applies changes to local WatermelonDB
4. Device pushes local changes via `POST /api/sync`
5. Backend processes queued customer group operations

**POS Integration (Future):**
When customer selection is implemented:
1. POS selects customer → Retrieves `customerGroupId`
2. Query local `customer_groups` table for discount percentage
3. Calculate: `discountedSubtotal = subtotal * (1 - discount/100)`
4. Display discount line item in cart summary
5. Store `customerGroupId` and `discountAmount` in transaction record

### Multi-Tenant Isolation

**JWT-Based Tenant Extraction:**
- All `/api/customer-groups/*` routes extract `tenantId` from validated JWT header
- Request bodies NEVER contain `tenantId` (client cannot forge tenant context)
- Prisma queries always include `WHERE tenantId = {jwtTenantId}`

**Row-Level Security:**
- Unique constraint on `(tenantId, code)` prevents cross-tenant collisions
- Composite index on `(tenantId, deletedAt)` accelerates filtered queries
- Foreign key `customers.customerGroupId` uses `ON DELETE SET NULL` to preserve historical data

## Components and Interfaces

### Frontend Components

#### 1. Page Component: `/app/(dashboard)/grup-pelanggan/page.tsx`

**Responsibility:** Orchestrates CRUD operations and UI state machine for customer group management.

**State Shape:**
```typescript
interface InlineRowState {
  editingId: string | null;        // UUID of row in edit mode
  isAddingNew: boolean;             // True when new row is active
  draftCode: string;                // Draft input for code field
  draftName: string;                // Draft input for name field
  draftDiscount: string;            // Draft input for discount (string to allow partial decimals during typing)
  draftPriceLevel: string;          // Draft input for price level (string to allow partial numbers)
  codeError: string | null;         // Validation error for code field
  nameError: string | null;         // Validation error for name field
  discountError: string | null;     // Validation error for discount field
  priceLevelError: string | null;   // Validation error for price level field
}
```

**Key Methods:**
```typescript
handleStartAdd() // Sets isAddingNew=true, clears drafts
handleSaveNew(code, name, discount, priceLevel) // Validates → POST /api/customer-groups → Write to WDB
handleStartEdit(group) // Sets editingId, populates drafts
handleSaveEdit(group, code, name, discount, priceLevel) // Validates → PATCH /api/customer-groups/[id] → Update WDB
handleDelete(group) // Shows confirmation dialog
handleDeleteConfirm() // DELETE /api/customer-groups/[id] → markAsDeleted() in WDB
handleCancel() // Resets state to IDLE
```

**Validation Rules:**
- `code`: Required, 1-20 alphanumeric + underscore, case-insensitive uniqueness per tenant
- `name`: Required, 1-100 characters
- `discount`: Required, Decimal 0.00–100.00 (two decimal places)
- `priceLevel`: Required, Integer 1–999

**Desktop Table Structure:**
| Kode (20ch) | Grup (100ch) | Potongan (Decimal) | Level Harga (Integer) | Actions |

**Mobile Card Structure:**
```
┌─────────────────────────────────┐
│ SILVER_1                        │
│ Pelanggan Silver                │
│ Potongan: 2.50%                 │
│ Level Harga: 1                  │
│ [Edit] [Hapus]                  │
└─────────────────────────────────┘
```

#### 2. Hook: `useCustomerGroups.ts`

**Responsibility:** Provides reactive WatermelonDB query for customer groups.

```typescript
export function useCustomerGroups(): {
  groups: CustomerGroup[];
  isLoading: boolean;
} {
  const db = useDatabase();
  const [groups, setGroups] = useState<CustomerGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!db) return;
    const subscription = db.collections
      .get<CustomerGroup>('customer_groups')
      .query(
        Q.where('deleted_at', Q.eq(null)),
        Q.sortBy('price_level', Q.asc),
        Q.sortBy('code', Q.asc) // Tiebreaker
      )
      .observe()
      .subscribe(result => {
        setGroups(result);
        setIsLoading(false);
      });
    return () => subscription.unsubscribe();
  }, [db]);

  return { groups, isLoading };
}
```

#### 3. WatermelonDB Model: `CustomerGroup.ts`

```typescript
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export default class CustomerGroup extends Model {
  static table = 'customer_groups';

  @field('tenant_id') tenantId!: string;
  @field('code') code!: string;
  @field('name') name!: string;
  @field('discount') discount!: number;        // 0.00–100.00
  @field('price_level') priceLevel!: number;   // 1–999
  @date('created_at') createdAt!: Date;
  @date('updated_at') updatedAt!: Date;
  @date('deleted_at') deletedAt!: Date | null;
}
```

### Backend API Routes

#### 1. `GET /api/customer-groups`

**Purpose:** Returns all active customer groups for the authenticated tenant.

**Request:**
- Headers: JWT containing `tenantId`
- Query params: None

**Response (200):**
```json
{
  "data": [
    {
      "id": "uuid",
      "code": "SILVER_1",
      "name": "Pelanggan Silver",
      "discount": "2.50",
      "priceLevel": 1,
      "createdAt": "2024-01-15T10:30:00Z",
      "updatedAt": "2024-01-15T10:30:00Z"
    }
  ]
}
```

**Implementation:**
```typescript
export async function GET(request: NextRequest) {
  const tenantId = request.headers.get('x-tenant-id');
  if (!tenantId) return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });

  const groups = await prisma.customerGroup.findMany({
    where: { tenantId, deletedAt: null },
    orderBy: [{ priceLevel: 'asc' }, { code: 'asc' }],
    select: {
      id: true,
      code: true,
      name: true,
      discount: true,
      priceLevel: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return NextResponse.json({ data: groups });
}
```

#### 2. `POST /api/customer-groups`

**Purpose:** Creates a new customer group.

**Request:**
```json
{
  "code": "GOLD_2",
  "name": "Pelanggan Gold VIP",
  "discount": 5.00,
  "priceLevel": 2
}
```

**Response (201):**
```json
{
  "id": "uuid",
  "code": "GOLD_2",
  "name": "Pelanggan Gold VIP",
  "discount": "5.00",
  "priceLevel": 2,
  "createdAt": "2024-01-15T10:35:00Z",
  "updatedAt": "2024-01-15T10:35:00Z"
}
```

**Validation:**
- `code`: Required, 1-20 chars, alphanumeric + underscore
- `name`: Required, 1-100 chars
- `discount`: Required, Decimal 0.00–100.00
- `priceLevel`: Required, Integer 1–999
- Uniqueness check: `(tenantId, code)` case-insensitive

**Error Responses:**
- 400: Invalid field format
- 409: Code already exists
- 401: Missing/invalid JWT

#### 3. `PATCH /api/customer-groups/[id]`

**Purpose:** Updates an existing customer group.

**Request:**
```json
{
  "name": "Pelanggan Gold Plus",
  "discount": 7.50,
  "priceLevel": 3
}
```

**Notes:**
- `code` field is **immutable** after creation (cannot be updated)
- Only provided fields are updated (partial update)
- Must verify `tenantId` from JWT matches record owner
- Uniqueness check excludes self by ID

**Error Responses:**
- 404: Group not found or not owned by tenant
- 409: Name conflict (if name uniqueness is enforced)
- 400: Invalid field value

#### 4. `DELETE /api/customer-groups/[id]`

**Purpose:** Soft-deletes a customer group if no active customers reference it.

**Response (204):** No content on success

**Error Responses:**
- 400: Active customers still reference this group
- 404: Group not found

**Implementation:**
```typescript
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const tenantId = request.headers.get('x-tenant-id');
  if (!tenantId) return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });

  const { id } = params;

  const existing = await prisma.customerGroup.findFirst({
    where: { id, tenantId, deletedAt: null },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Grup tidak ditemukan' }, { status: 404 });
  }

  // Check for active customer references (future-proofing for customers table)
  const activeCustomerCount = await prisma.customer.count({
    where: { customerGroupId: id, deletedAt: null },
  });
  if (activeCustomerCount > 0) {
    return NextResponse.json(
      { error: `Grup masih digunakan oleh ${activeCustomerCount} pelanggan aktif` },
      { status: 400 },
    );
  }

  await prisma.customerGroup.update({
    where: { id },
    data: { deletedAt: new Date() },
  });

  return NextResponse.json({ success: true });
}
```

### Database Schema

#### PostgreSQL Migration

**Table: `customer_groups`**

```sql
CREATE TABLE customer_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code VARCHAR(20) NOT NULL,
  name VARCHAR(100) NOT NULL,
  discount DECIMAL(5,2) NOT NULL DEFAULT 0,
  price_level INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  
  CONSTRAINT uq_customer_groups_tenant_code UNIQUE (tenant_id, code),
  CONSTRAINT chk_discount_range CHECK (discount >= 0 AND discount <= 100),
  CONSTRAINT chk_price_level_range CHECK (price_level >= 1 AND price_level <= 999)
);

CREATE INDEX idx_customer_groups_tenant_deleted ON customer_groups(tenant_id, deleted_at);
```

**Future `customers` Table Column:**
```sql
ALTER TABLE customers ADD COLUMN customer_group_id UUID REFERENCES customer_groups(id) ON DELETE SET NULL;
```

**Prisma Schema:**

```prisma
model CustomerGroup {
  id          String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  tenantId    String    @db.Uuid
  code        String    @db.VarChar(20)
  name        String    @db.VarChar(100)
  discount    Decimal   @default(0) @db.Decimal(5,2)
  priceLevel  Int
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt
  deletedAt   DateTime?
  tenant      Tenant    @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  customers   Customer[] @relation("CustomerToCustomerGroup")
  
  @@unique([tenantId, code])
  @@index([tenantId, deletedAt])
  @@map("customer_groups")
}
```

#### WatermelonDB Schema

**Table Definition:**

```typescript
tableSchema({
  name: 'customer_groups',
  columns: [
    { name: 'tenant_id', type: 'string' },
    { name: 'code', type: 'string' },
    { name: 'name', type: 'string' },
    { name: 'discount', type: 'number' },        // 0.00–100.00
    { name: 'price_level', type: 'number' },     // 1–999 integer
    { name: 'created_at', type: 'number' },      // Unix timestamp (ms)
    { name: 'updated_at', type: 'number' },      // Unix timestamp (ms)
    { name: 'deleted_at', type: 'number', isOptional: true },
  ],
})
```

## Data Models

### CustomerGroup Entity

**PostgreSQL Columns:**
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, default gen_random_uuid() | Unique identifier |
| tenant_id | UUID | NOT NULL, FK → tenants | Multi-tenant isolation |
| code | VARCHAR(20) | NOT NULL | Unique code per tenant (case-insensitive) |
| name | VARCHAR(100) | NOT NULL | Display name for the group |
| discount | DECIMAL(5,2) | NOT NULL, DEFAULT 0, CHECK (0–100) | Discount percentage (e.g., 2.50 for 2.5%) |
| price_level | INTEGER | NOT NULL, CHECK (1–999) | Pricing tier (future use) |
| created_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | Last modification timestamp |
| deleted_at | TIMESTAMPTZ | NULL | Soft delete timestamp |

**WatermelonDB Fields:**
| Field | Type | Optional | Description |
|-------|------|----------|-------------|
| tenant_id | string | No | Multi-tenant isolation |
| code | string | No | Unique code |
| name | string | No | Display name |
| discount | number | No | Discount percentage (0–100) |
| price_level | number | No | Pricing tier (1–999) |
| created_at | number | No | Unix timestamp (ms) |
| updated_at | number | No | Unix timestamp (ms) |
| deleted_at | number | Yes | Unix timestamp (ms) or null |

### Validation Schemas

**Zod Schema:**

```typescript
// File: src/features/customer-groups/schemas.ts
import { z } from 'zod';

export const newCustomerGroupSchema = z.object({
  code: z
    .string()
    .min(1, 'Kode wajib diisi')
    .max(20, 'Kode maksimal 20 karakter')
    .regex(/^[A-Z0-9_]+$/, 'Kode hanya boleh huruf besar, angka, dan underscore'),
  name: z
    .string()
    .min(1, 'Nama grup wajib diisi')
    .max(100, 'Nama maksimal 100 karakter'),
  discount: z
    .number()
    .min(0, 'Potongan minimal 0')
    .max(100, 'Potongan maksimal 100')
    .refine(val => Number(val.toFixed(2)) === val, 'Potongan maksimal 2 desimal'),
  priceLevel: z
    .number()
    .int('Level harga harus bilangan bulat')
    .min(1, 'Level harga minimal 1')
    .max(999, 'Level harga maksimal 999'),
});

export const editCustomerGroupSchema = z.object({
  // Note: code is immutable, not included in edit schema
  name: z
    .string()
    .min(1, 'Nama grup wajib diisi')
    .max(100, 'Nama maksimal 100 karakter'),
  discount: z
    .number()
    .min(0, 'Potongan minimal 0')
    .max(100, 'Potongan maksimal 100')
    .refine(val => Number(val.toFixed(2)) === val, 'Potongan maksimal 2 desimal'),
  priceLevel: z
    .number()
    .int('Level harga harus bilangan bulat')
    .min(1, 'Level harga minimal 1')
    .max(999, 'Level harga maksimal 999'),
});

export type NewCustomerGroupInput = z.infer<typeof newCustomerGroupSchema>;
export type EditCustomerGroupInput = z.infer<typeof editCustomerGroupSchema>;
```

## Error Handling

### Client-Side Errors

**Validation Errors (Inline Display):**
- Display error message below the offending input field
- Error persists until user modifies field value
- Multiple errors can display simultaneously
- Focus moves to first invalid field on submit attempt

**Network Errors:**
- Toast notification with retry option
- Keep inline editor open with user's draft data
- Do not clear form on transient failure

**Conflict Errors (409):**
- Display "Kode sudah digunakan" below code input
- Keep row in edit mode
- Clear error when user modifies code field

### Backend Errors

**Missing JWT (401):**
```json
{ "error": "Missing tenant context" }
```

**Record Not Found (404):**
```json
{ "error": "Grup tidak ditemukan" }
```

**Validation Failure (400):**
```json
{
  "error": "Potongan harus antara 0 dan 100",
  "field": "discount"
}
```

**Referential Integrity Violation (400):**
```json
{
  "error": "Grup masih digunakan oleh 5 pelanggan aktif"
}
```

**Uniqueness Violation (409):**
```json
{ "error": "Kode sudah digunakan" }
```

**Database Constraint Violation:**
- Log full error server-side
- Return generic 500 to client: `{ "error": "Internal server error" }`

### Sync Errors

**Offline Queue Accumulation:**
- Changes accumulate in WatermelonDB `_changes` table
- No user-visible error during offline period
- Sync attempts resume automatically on reconnection

**Sync Conflict Resolution:**
- Server-side timestamp wins (last-write-wins strategy)
- Client receives updated record in next pull
- No manual conflict resolution UI required

**Pull Failure:**
- Retry with exponential backoff (1s, 2s, 4s, max 30s)
- Display persistent banner: "Sinkronisasi gagal · Mencoba lagi..."
- Manual retry button available

**Push Failure:**
- Keep changes in local queue
- Display banner: "Ada perubahan belum tersinkron"
- Retry on next sync cycle (30s interval)

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Role-based navigation visibility

*For any* authenticated user role, the "Grup Pelanggan" navigation item SHALL be visible in the sidebar if and only if the user's role is `admin`. For any non-admin role string, the item must not appear in the DOM.

**Validates: Requirements 1.3, 1.4**

### Property 2: Active route highlight

*For any* navigation item, when the current pathname starts with that item's `href`, the item SHALL receive the active CSS class and `aria-current="page"` attribute; otherwise it SHALL not receive either.

**Validates: Requirements 1.5**

### Property 3: Table sort order

*For any* set of customer groups with `deletedAt IS NULL`, the rows rendered in the table SHALL appear in ascending order of `priceLevel`, with `code` as the lexicographic tiebreaker.

**Validates: Requirements 2.5**

### Property 4: Rendered row completeness

*For any* customer group record loaded from WatermelonDB, the rendered table row SHALL display: the `code` value in column 1, the `name` value in column 2, the `discount` formatted to two decimal places with a `%` symbol in column 3, and the `priceLevel` integer in column 4.

**Validates: Requirements 2.1**

### Property 5: Exclusive edit mode

*For any* state in which a row is in edit mode or a new row is being added, the "Tambah Grup" button SHALL be disabled and all Edit/Hapus buttons on other rows SHALL be non-interactive.

**Validates: Requirements 3.12, 4.9**

### Property 6: Validation rejects all invalid inputs

*For any* combination of field values that violates the validation rules (empty code, code with disallowed characters, discount outside 0–100, non-integer price level, price level outside 1–999), attempting to save SHALL be rejected with at least one inline error message, and the editor SHALL remain open with the user's current input preserved.

**Validates: Requirements 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 4.4, 4.5**

### Property 7: Duplicate code rejection

*For any* existing customer group code within a tenant, attempting to create or update a different group with the same code (case-insensitive comparison) SHALL fail: the backend returns HTTP 409, and the inline editor displays "Kode sudah digunakan" beneath the code field without closing the row.

**Validates: Requirements 3.13, 6.1, 6.2, 6.3**

### Property 8: Error clears on field change

*For any* validation error state displayed for a field, modifying the value in that field SHALL immediately remove the error message for that field.

**Validates: Requirements 6.5**

### Property 9: Soft delete prerequisite check

*For any* customer group that has one or more active customers (`deletedAt IS NULL`) referencing it, the DELETE endpoint SHALL return HTTP 400 and the group's `deletedAt` column SHALL remain null. For any group with no active customer references, the DELETE endpoint SHALL succeed, setting `deletedAt` to the current timestamp.

**Validates: Requirements 5.3, 5.4**

### Property 10: Discount calculation formula

*For any* subtotal amount and any valid discount percentage in [0.00, 100.00], the POS service SHALL compute the discounted subtotal as `round(subtotal × (1 − discount/100))`, where rounding is to the nearest integer (rupiah), and the displayed discount amount SHALL equal `subtotal − discountedSubtotal`.

**Validates: Requirements 9.4, 9.6**

### Property 11: Backend range validation

*For any* discount value outside the range [0.00, 100.00] submitted to the POST or PATCH endpoint, the server SHALL return HTTP 400. For any `priceLevel` value that is not an integer in [1, 999], the server SHALL return HTTP 400.

**Validates: Requirements 7.7, 7.8**

---

## Testing Strategy

### Unit Tests

**Component Tests (Vitest + React Testing Library):**

1. **Page Load State**
   - Renders loading spinner while `isLoading === true`
   - Renders table with data when groups load
   - Renders empty state when `groups.length === 0`

2. **Inline Add Flow**
   - Clicking "Tambah Grup" opens new row
   - Saving with valid data closes row and shows success toast
   - Saving with invalid code shows error below input
   - Canceling clears row without API call

3. **Inline Edit Flow**
   - Clicking Edit populates fields with current values
   - Code field is read-only during edit
   - Saving updates WatermelonDB and closes row
   - Canceling restores original values

4. **Delete Flow**
   - Clicking Hapus shows confirmation dialog
   - Confirming calls DELETE endpoint
   - Error displays if customers reference the group
   - Success removes row from table

5. **Validation Display**
   - Invalid code format shows "Kode hanya boleh huruf besar, angka, dan underscore"
   - Discount > 100 shows "Potongan maksimal 100"
   - Price level 0 shows "Level harga minimal 1"
   - Multiple errors display simultaneously

**Hook Tests:**

```typescript
// useCustomerGroups.test.ts
describe('useCustomerGroups', () => {
  it('returns empty array before WDB loads', () => {
    const { result } = renderHook(() => useCustomerGroups());
    expect(result.current.groups).toEqual([]);
    expect(result.current.isLoading).toBe(true);
  });

  it('returns groups sorted by price level then code', async () => {
    // Mock WDB with groups: GOLD_2 (level 2), SILVER_1 (level 1), BRONZE_1 (level 1)
    const { result } = renderHook(() => useCustomerGroups());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.groups.map(g => g.code)).toEqual(['BRONZE_1', 'SILVER_1', 'GOLD_2']);
  });

  it('filters out deleted groups', async () => {
    // Mock WDB with one deleted group (deletedAt !== null)
    const { result } = renderHook(() => useCustomerGroups());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.groups.every(g => g.deletedAt === null)).toBe(true);
  });
});
```

**API Route Tests:**

```typescript
// api/customer-groups/route.test.ts
describe('POST /api/customer-groups', () => {
  it('creates group with valid data', async () => {
    const response = await POST(mockRequest({
      headers: { 'x-tenant-id': 'tenant-uuid' },
      body: { code: 'SILVER_1', name: 'Silver', discount: 2.5, priceLevel: 1 },
    }));
    expect(response.status).toBe(201);
    const data = await response.json();
    expect(data.code).toBe('SILVER_1');
  });

  it('returns 409 when code already exists', async () => {
    // Create group with code 'SILVER_1' first
    const response = await POST(mockRequest({
      headers: { 'x-tenant-id': 'tenant-uuid' },
      body: { code: 'silver_1', name: 'Duplicate', discount: 0, priceLevel: 1 },
    }));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toContain('sudah digunakan');
  });

  it('returns 400 when discount > 100', async () => {
    const response = await POST(mockRequest({
      headers: { 'x-tenant-id': 'tenant-uuid' },
      body: { code: 'INVALID', name: 'Test', discount: 150, priceLevel: 1 },
    }));
    expect(response.status).toBe(400);
  });

  it('returns 401 when tenant header missing', async () => {
    const response = await POST(mockRequest({ body: {} }));
    expect(response.status).toBe(401);
  });
});
```

**Validation Schema Tests:**

```typescript
// schemas.test.ts
describe('newCustomerGroupSchema', () => {
  it('accepts valid input', () => {
    const result = newCustomerGroupSchema.safeParse({
      code: 'GOLD_1',
      name: 'Pelanggan Gold',
      discount: 5.00,
      priceLevel: 2,
    });
    expect(result.success).toBe(true);
  });

  it('rejects code with lowercase letters', () => {
    const result = newCustomerGroupSchema.safeParse({
      code: 'gold_1',
      name: 'Test',
      discount: 0,
      priceLevel: 1,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toContain('huruf besar');
  });

  it('rejects discount with more than 2 decimals', () => {
    const result = newCustomerGroupSchema.safeParse({
      code: 'TEST',
      name: 'Test',
      discount: 2.555,
      priceLevel: 1,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toContain('2 desimal');
  });

  it('rejects price level = 0', () => {
    const result = newCustomerGroupSchema.safeParse({
      code: 'TEST',
      name: 'Test',
      discount: 0,
      priceLevel: 0,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toContain('minimal 1');
  });
});
```

### Integration Tests

**End-to-End Offline Flow:**

1. **Create customer group online**
   - POST succeeds, record appears in table
   - Verify record exists in both PostgreSQL and WatermelonDB

2. **Go offline and edit locally**
   - Disconnect network
   - Edit group discount from 2.5% to 3.0%
   - Change saves to WatermelonDB successfully
   - Change enters sync queue

3. **Reconnect and verify sync**
   - Reconnect network
   - Sync pushes edit to backend
   - Verify PostgreSQL record matches edited value
   - Verify no conflicts or anomalies

4. **Multi-device conflict**
   - Device A edits name to "Gold Plus"
   - Device B edits name to "Gold Premium" (offline)
   - Both push to server
   - Last-write-wins: verify final name matches most recent updatedAt

**POS Discount Integration:**

1. **Select customer with group**
   - Create customer group with 5% discount
   - Assign customer to this group
   - Add items to cart (subtotal = Rp 100,000)
   - Verify discount line shows "Rp 5,000"
   - Verify total = Rp 95,000

2. **Customer without group**
   - Add items to cart
   - No discount line appears
   - Total equals subtotal

3. **Group deleted after selection**
   - Select customer with group A
   - Admin deletes group A (soft delete)
   - POS uses cached discount value for current transaction
   - New transactions cannot select deleted group

**Delete Referential Integrity:**

```typescript
it('prevents deletion when customers reference the group', async () => {
  // Create group
  const group = await createCustomerGroup({ code: 'SILVER', tenantId: 'tenant-1' });
  
  // Create customer referencing group
  await createCustomer({ name: 'John', customerGroupId: group.id, tenantId: 'tenant-1' });
  
  // Attempt deletion
  const response = await DELETE(mockRequest({
    headers: { 'x-tenant-id': 'tenant-1' },
    params: { id: group.id },
  }));
  
  expect(response.status).toBe(400);
  expect((await response.json()).error).toContain('masih digunakan oleh');
  
  // Verify group still exists
  const existing = await prisma.customerGroup.findUnique({ where: { id: group.id } });
  expect(existing?.deletedAt).toBeNull();
});
```

### Manual Testing Checklist

**UI Responsiveness:**
- [ ] Table layout on desktop (1920px, 1440px, 1024px)
- [ ] Card layout on mobile (375px, 428px)
- [ ] Inline edit transitions smoothly
- [ ] Loading spinner displays during fetch
- [ ] Empty state displays correctly

**Keyboard Navigation:**
- [ ] Tab moves between input fields
- [ ] Enter saves current row
- [ ] Escape cancels edit/add
- [ ] Focus outline visible on all interactive elements

**Error States:**
- [ ] Validation errors display inline below field
- [ ] Multiple errors visible simultaneously
- [ ] Network error shows toast with retry
- [ ] 409 conflict shows "Kode sudah digunakan"

**Offline Behavior:**
- [ ] Can create/edit/delete while offline
- [ ] Changes queue in WatermelonDB
- [ ] Banner shows "Ada perubahan belum tersinkron"
- [ ] Sync succeeds after reconnection

**Admin Role Enforcement:**
- [ ] Menu item visible for admin
- [ ] Menu item hidden for kasir
- [ ] Direct URL access redirected for kasir

### Property-Based Tests

Property-based tests validate universal properties across many generated inputs using **fast-check** (already in `package.json`). Each property test must run a minimum of 100 iterations to ensure adequate coverage of the input space.

**Library:** fast-check v4.10.2

**Test Configuration:**
```typescript
// vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
});
```

**Property Test Examples:**

```typescript
// File: src/features/customer-groups/__tests__/properties.test.ts
import { test } from 'vitest';
import * as fc from 'fast-check';

// Generator for valid customer group data
const customerGroupArbitrary = fc.record({
  code: fc.stringMatching(/^[A-Z0-9_]{1,20}$/),
  name: fc.string({ minLength: 1, maxLength: 100 }),
  discount: fc.double({ min: 0, max: 100, noNaN: true }).map(n => Math.round(n * 100) / 100),
  priceLevel: fc.integer({ min: 1, max: 999 }),
});

// Property 3: Table sort order
test('Property 3: Sorted customer groups maintain price level then code order', () => {
  fc.assert(
    fc.property(
      fc.array(customerGroupArbitrary, { minLength: 2, maxLength: 50 }),
      (groups) => {
        const sorted = sortCustomerGroups(groups); // Function under test
        
        for (let i = 0; i < sorted.length - 1; i++) {
          const current = sorted[i];
          const next = sorted[i + 1];
          
          // Price level must be ascending
          if (current.priceLevel !== next.priceLevel) {
            expect(current.priceLevel).toBeLessThan(next.priceLevel);
          } else {
            // If price levels equal, code must be lexicographically ascending
            expect(current.code.localeCompare(next.code)).toBeLessThanOrEqual(0);
          }
        }
      }
    ),
    { numRuns: 100 } // Minimum 100 iterations
  );
  
  /* Feature: master-data-grup-pelanggan, Property 3: Table sort order */
});

// Property 6: Validation rejects all invalid inputs
test('Property 6: Validation rejects invalid inputs', () => {
  // Generator for invalid codes
  const invalidCodeArbitrary = fc.oneof(
    fc.constant(''),                                    // Empty
    fc.string({ minLength: 21 }),                       // Too long
    fc.stringOf(fc.char().filter(c => !/[A-Z0-9_]/.test(c))), // Invalid chars
    fc.stringMatching(/[a-z]+/)                         // Lowercase
  );
  
  fc.assert(
    fc.property(invalidCodeArbitrary, (invalidCode) => {
      const result = newCustomerGroupSchema.safeParse({
        code: invalidCode,
        name: 'Test',
        discount: 5.00,
        priceLevel: 1,
      });
      
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.length).toBeGreaterThan(0);
      }
    }),
    { numRuns: 100 }
  );
  
  /* Feature: master-data-grup-pelanggan, Property 6: Validation rejects all invalid inputs */
});

// Property 7: Duplicate code rejection
test('Property 7: Case-insensitive duplicate code detection', () => {
  fc.assert(
    fc.property(
      fc.stringMatching(/^[A-Z0-9_]{1,20}$/),
      fc.constantFrom('LOWER', 'UPPER', 'MIXED'),
      async (baseCode, caseVariation) => {
        const tenantId = 'test-tenant-1';
        
        // Create first group with original code
        await createCustomerGroup({ code: baseCode, name: 'Original', tenantId });
        
        // Generate case variation
        let duplicateCode: string;
        switch (caseVariation) {
          case 'LOWER': duplicateCode = baseCode.toLowerCase(); break;
          case 'UPPER': duplicateCode = baseCode.toUpperCase(); break;
          case 'MIXED': 
            duplicateCode = baseCode
              .split('')
              .map((c, i) => (i % 2 === 0 ? c.toLowerCase() : c))
              .join('');
            break;
          default: duplicateCode = baseCode;
        }
        
        // Attempt to create duplicate
        const response = await fetch('/api/customer-groups', {
          method: 'POST',
          headers: { 'x-tenant-id': tenantId, 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            code: duplicateCode, 
            name: 'Duplicate', 
            discount: 0, 
            priceLevel: 1 
          }),
        });
        
        expect(response.status).toBe(409);
        const data = await response.json();
        expect(data.error).toContain('sudah digunakan');
      }
    ),
    { numRuns: 100 }
  );
  
  /* Feature: master-data-grup-pelanggan, Property 7: Duplicate code rejection */
});

// Property 10: Discount calculation formula
test('Property 10: Discount calculation produces correct result', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1000, max: 10000000 }), // Subtotal in rupiah
      fc.double({ min: 0, max: 100, noNaN: true }).map(n => Math.round(n * 100) / 100), // Discount %
      (subtotal, discount) => {
        const expectedDiscounted = Math.round(subtotal * (1 - discount / 100));
        const expectedDiscountAmount = subtotal - expectedDiscounted;
        
        const result = calculateDiscount(subtotal, discount); // Function under test
        
        expect(result.discountedSubtotal).toBe(expectedDiscounted);
        expect(result.discountAmount).toBe(expectedDiscountAmount);
        
        // Additional invariants
        expect(result.discountedSubtotal).toBeGreaterThanOrEqual(0);
        expect(result.discountedSubtotal).toBeLessThanOrEqual(subtotal);
        expect(result.discountAmount).toBeGreaterThanOrEqual(0);
        expect(result.discountAmount).toBeLessThanOrEqual(subtotal);
      }
    ),
    { numRuns: 100 }
  );
  
  /* Feature: master-data-grup-pelanggan, Property 10: Discount calculation formula */
});

// Property 11: Backend range validation
test('Property 11: Backend rejects out-of-range values', () => {
  fc.assert(
    fc.property(
      fc.oneof(
        fc.double({ min: -1000, max: -0.01 }), // Negative discount
        fc.double({ min: 100.01, max: 1000 })  // Excessive discount
      ),
      async (invalidDiscount) => {
        const response = await fetch('/api/customer-groups', {
          method: 'POST',
          headers: { 'x-tenant-id': 'test-tenant', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: 'TEST',
            name: 'Test',
            discount: invalidDiscount,
            priceLevel: 1,
          }),
        });
        
        expect(response.status).toBe(400);
      }
    ),
    { numRuns: 100 }
  );
  
  fc.assert(
    fc.property(
      fc.oneof(
        fc.integer({ min: -1000, max: 0 }),      // Too low
        fc.integer({ min: 1000, max: 10000 })    // Too high
      ),
      async (invalidPriceLevel) => {
        const response = await fetch('/api/customer-groups', {
          method: 'POST',
          headers: { 'x-tenant-id': 'test-tenant', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: 'TEST',
            name: 'Test',
            discount: 5.00,
            priceLevel: invalidPriceLevel,
          }),
        });
        
        expect(response.status).toBe(400);
      }
    ),
    { numRuns: 100 }
  );
  
  /* Feature: master-data-grup-pelanggan, Property 11: Backend range validation */
});
```

**Property Testing Guidelines:**
- Each property test MUST run minimum 100 iterations (configured via `numRuns`)
- Each test MUST include a comment tag: `/* Feature: master-data-grup-pelanggan, Property N: [title] */`
- Use `fc.assert()` with explicit `numRuns` configuration
- Create custom arbitraries for domain-specific data (customer groups, valid codes, etc.)
- Test both valid and invalid input spaces to ensure boundaries are correct
- Verify not just success/failure but also error messages and side effects

**When NOT to use property-based testing:**
- Database schema validation (use schema inspection tests)
- Performance benchmarks (use dedicated performance tests)
- External service integration (use integration tests with 1-3 examples)
- UI-only checks without logic (use snapshot or example-based tests)

