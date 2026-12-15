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

    // Migration version 4 → 5: tambah tabel customers
    {
      toVersion: 5,
      steps: [
        createTable({
          name: 'customers',
          columns: [
            { name: 'tenant_id',         type: 'string' },
            { name: 'code',              type: 'string' },
            { name: 'name',              type: 'string' },
            { name: 'address',           type: 'string', isOptional: true },
            { name: 'phone',             type: 'string' },
            { name: 'email',             type: 'string', isOptional: true },
            { name: 'provinsi_id',       type: 'string', isOptional: true },
            { name: 'kabupaten_id',      type: 'string', isOptional: true },
            { name: 'kecamatan_id',      type: 'string', isOptional: true },
            { name: 'kelurahan_id',      type: 'string', isOptional: true },
            { name: 'customer_group_id', type: 'string' },
            { name: 'discount_type',     type: 'string' },
            { name: 'created_at',        type: 'number' },
            { name: 'updated_at',        type: 'number' },
            { name: 'deleted_at',        type: 'number', isOptional: true },
          ],
        }),
      ],
    },

    // Migration version 5 → 6: kolom baru pada products (master-data-produk-revamp)
    {
      toVersion: 6,
      steps: [
        addColumns({
          table: 'products',
          columns: [
            { name: 'item_type', type: 'string' },
            { name: 'note', type: 'string', isOptional: true },
            { name: 'price_scheme', type: 'string' },
            { name: 'base_price', type: 'number' },
            { name: 'base_unit_id', type: 'string', isOptional: true },
          ],
        }),
      ],
    },

    // Migration version 6 → 7: satuan konversi + harga tier untuk kasir offline
    {
      toVersion: 7,
      steps: [
        createTable({
          name: 'unit_conversions',
          columns: [
            { name: 'tenant_id',         type: 'string' },
            { name: 'product_id',        type: 'string' },
            { name: 'unit_id',           type: 'string' },
            { name: 'conversion_factor', type: 'number' },
            { name: 'barcode',           type: 'string', isOptional: true },
            { name: 'unit_cost',         type: 'number' },
          ],
        }),
        createTable({
          name: 'price_tiers',
          columns: [
            { name: 'product_id',        type: 'string' },
            { name: 'unit_id',           type: 'string' },
            { name: 'price_scheme',      type: 'string' },
            { name: 'qty_from',          type: 'number', isOptional: true },
            { name: 'qty_to',            type: 'number', isOptional: true },
            { name: 'customer_group_id', type: 'string', isOptional: true },
            { name: 'price',             type: 'number' },
          ],
        }),
        addColumns({
          table: 'transaction_items',
          columns: [
            { name: 'unit_id', type: 'string', isOptional: true },
            { name: 'unit_factor', type: 'number', isOptional: true },
          ],
        }),
        addColumns({
          table: 'products',
          columns: [{ name: 'base_barcode', type: 'string', isOptional: true }],
        }),
      ],
    },
    // Migration version 7 → 8: kategori & rak untuk opname dan daftar stok
    {
      toVersion: 8,
      steps: [
        addColumns({
          table: 'products',
          columns: [
            { name: 'category_id', type: 'string', isOptional: true },
            { name: 'rack', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    // Migration version 8 → 9: produk yang wajib batch/expiry
    {
      toVersion: 9,
      steps: [
        addColumns({
          table: 'products',
          columns: [{ name: 'track_expiry', type: 'boolean', isOptional: true }],
        }),
      ],
    },
    // Migration version 9 → 10: diskon faktur & pelanggan di transaksi lokal
    {
      toVersion: 10,
      steps: [
        addColumns({
          table: 'transactions',
          columns: [
            { name: 'discount_amount', type: 'number' },
            { name: 'customer_id', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    // Migration version 10 → 11: diskon manual, pembulatan, referensi bayar
    {
      toVersion: 11,
      steps: [
        addColumns({
          table: 'transactions',
          columns: [
            { name: 'manual_discount_amount', type: 'number' },
            { name: 'rounding_amount', type: 'number' },
            { name: 'payment_reference', type: 'string', isOptional: true },
            { name: 'discount_approval', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
  ],
})

export default migrations
