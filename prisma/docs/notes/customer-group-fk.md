# Customer Group Foreign Key — Migration Note

## Context

When migration `20261203151750_add_customer_groups_check_constraints` was created for the Customer Groups master-data feature, the `customers` table did not exist in the database schema yet.

## Reminder for Developers

**IF the `customers` table is created in the future**, make sure to add the following column:

```sql
ALTER TABLE "customers"
  ADD COLUMN "customer_group_id" UUID NULL
    REFERENCES "customer_groups"("id") ON DELETE SET NULL;
```

### Column Specification

- **Column Name**: `customer_group_id`
- **Data Type**: UUID
- **Nullable**: YES (NULL is allowed because not every customer must belong to a group)
- **Foreign Key**: References `customer_groups(id)`
- **On Delete**: SET NULL (when a group is deleted, the customer reference is set to NULL; it is not cascade-deleted)

### Requirement Reference

- Requirement 7.4: IF the `customers` table already exists when the migration runs, THEN THE Migration SHALL add the `customerGroupId` column (UUID, nullable, FK to `customer_groups.id` with ON DELETE SET NULL) to the `customers` table.
- Requirement 7.5: IF the `customers` table does not exist when the migration runs, THEN THE Migration SHALL create a migration note file documenting that the `customerGroupId` column (UUID, nullable, FK to `customer_groups.id` with ON DELETE SET NULL) must be added to the `customers` table when that table is created.

### Why Nullable

The column is nullable because:
1. Not every customer has to belong to a specific group.
2. Customer groups are an optional classification and discount feature.
3. A customer can exist without a group (retail walk-in customer).

### Why ON DELETE SET NULL

When a group is deleted (soft delete with `deletedAt`):
- Customers are not deleted along with it.
- The `customer_group_id` reference is set to NULL.
- Customer transaction history is preserved.
- Customers can still transact without group discounts.

## Status

✅ Conditional SQL has been added to migration `20261203151750_add_customer_groups_check_constraints/migration.sql`, which adds this column automatically if the `customers` table already exists when the migration runs.

If the `customers` table is created after this migration, developers must **manually** add this column or create a new migration that references this documentation.

---

**Created**: 2024-12-03  
**Feature**: master-data-customer-groups  
**Task**: 2.2
