'use client'

import { schemaMigrations, createTable, addColumns } from '@nozbe/watermelondb/Schema/migrations'

const migrations = schemaMigrations({
  migrations: [
    // Migration version 1 → 2: tambah tabel units
    {
      toVersion: 2,
      steps: [
        createTable({
          name: 'units',
          columns: [
            { name: 'tenant_id', type: 'string' },
            { name: 'code', type: 'string' },
            { name: 'name', type: 'string', isOptional: true },
            { name: 'created_at', type: 'number' },
            { name: 'updated_at', type: 'number' },
            { name: 'deleted_at', type: 'number', isOptional: true },
          ],
        }),
      ],
    },
    // Migration version 2 → 3: tambah tabel categories dan brands
    {
      toVersion: 3,
      steps: [
        createTable({
          name: 'categories',
          columns: [
            { name: 'tenant_id', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'note', type: 'string', isOptional: true },
            { name: 'created_at', type: 'number' },
            { name: 'updated_at', type: 'number' },
            { name: 'deleted_at', type: 'number', isOptional: true },
          ],
        }),
        createTable({
          name: 'brands',
          columns: [
            { name: 'tenant_id', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'note', type: 'string', isOptional: true },
            { name: 'created_at', type: 'number' },
            { name: 'updated_at', type: 'number' },
            { name: 'deleted_at', type: 'number', isOptional: true },
          ],
        }),
      ],
    },

    // Migration version 3 → 4: tambah tabel customer_groups
    {
      toVersion: 4,
      steps: [
        createTable({
          name: 'customer_groups',
          columns: [
            { name: 'tenant_id',   type: 'string' },
            { name: 'code',        type: 'string' },
            { name: 'name',        type: 'string' },
            { name: 'discount',    type: 'number' },
            { name: 'price_level', type: 'number' },
            { name: 'created_at',  type: 'number' },
            { name: 'updated_at',  type: 'number' },
            { name: 'deleted_at',  type: 'number', isOptional: true },
          ],
        }),
      ],
    },
  ],
})

export default migrations
