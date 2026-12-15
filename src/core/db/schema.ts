'use client'

import { appSchema, tableSchema } from '@nozbe/watermelondb/Schema'

const schema = appSchema({
  version: 11,
  tables: [
    tableSchema({
      name: 'products',
      columns: [
        { name: 'tenant_id', type: 'string' },
        { name: 'name', type: 'string' },
        { name: 'sku', type: 'string' },
        { name: 'selling_price', type: 'number' },
        { name: 'reorder_point', type: 'number' },
        { name: 'deleted_at', type: 'number', isOptional: true },
        // v6 — master-data-produk-revamp
        { name: 'item_type', type: 'string' },
        { name: 'note', type: 'string', isOptional: true },
        { name: 'price_scheme', type: 'string' },
        { name: 'base_price', type: 'number' },
        { name: 'base_unit_id', type: 'string', isOptional: true },
        // v7 — barcode satuan dasar untuk pemindaian di kasir
        { name: 'base_barcode', type: 'string', isOptional: true },
        // v8 — kategori & rak untuk opname dan daftar stok
        { name: 'category_id', type: 'string', isOptional: true },
        { name: 'rack', type: 'string', isOptional: true },
        // v9 — produk yang wajib batch/expiry saat barang masuk
        { name: 'track_expiry', type: 'boolean', isOptional: true },
      ],
    }),
    tableSchema({
      name: 'inventory_batches',
      columns: [
        { name: 'product_id', type: 'string' },
        { name: 'tenant_id', type: 'string' },
        { name: 'branch_id', type: 'string' },
        { name: 'batch_number', type: 'string' },
        { name: 'expiry_date', type: 'number' },
        { name: 'received_date', type: 'number' },
        { name: 'current_qty', type: 'number' },
        { name: 'unit_cost', type: 'number' },
        { name: 'selling_price', type: 'number' },
        { name: 'is_blocked', type: 'boolean' },
        { name: 'has_anomaly_flag', type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'transactions',
      columns: [
        { name: 'branch_id', type: 'string' },
        { name: 'cashier_id', type: 'string' },
        { name: 'payment_method', type: 'string' },
        { name: 'total_amount', type: 'number' },
        /* v10 — diskon faktur + pelanggan untuk atribusi laporan */
        { name: 'discount_amount', type: 'number' },
        { name: 'manual_discount_amount', type: 'number' },
        { name: 'rounding_amount', type: 'number' },
        { name: 'payment_reference', type: 'string', isOptional: true },
        { name: 'discount_approval', type: 'string', isOptional: true },
        { name: 'customer_id', type: 'string', isOptional: true },
        { name: 'cash_received', type: 'number' },
        { name: 'status', type: 'string' },
        { name: 'synced_at', type: 'number', isOptional: true },
        { name: 'created_at', type: 'number' },
      ],
    }),
    tableSchema({
      name: 'transaction_items',
      columns: [
        { name: 'transaction_id', type: 'string' },
        { name: 'product_id', type: 'string' },
        { name: 'product_name', type: 'string' },
        { name: 'quantity', type: 'number' },
        { name: 'selling_price', type: 'number' },
        // v7 — satuan jual (opsional agar migrasi aman untuk baris lama)
        { name: 'unit_id', type: 'string', isOptional: true },
        { name: 'unit_factor', type: 'number', isOptional: true },
      ],
    }),
    tableSchema({
      name: 'units',
      columns: [
        { name: 'tenant_id',  type: 'string' },
        { name: 'code',       type: 'string' },
        { name: 'name',       type: 'string', isOptional: true },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'deleted_at', type: 'number', isOptional: true },
      ],
    }),
    tableSchema({
      name: 'categories',
      columns: [
        { name: 'tenant_id',  type: 'string' },
        { name: 'name',       type: 'string' },
        { name: 'note',       type: 'string', isOptional: true },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'deleted_at', type: 'number', isOptional: true },
      ],
    }),
    tableSchema({
      name: 'brands',
      columns: [
        { name: 'tenant_id',  type: 'string' },
        { name: 'name',       type: 'string' },
        { name: 'note',       type: 'string', isOptional: true },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'deleted_at', type: 'number', isOptional: true },
      ],
    }),
    tableSchema({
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
    tableSchema({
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
    // v7 — konversi satuan & harga tier untuk kasir offline
    tableSchema({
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
    tableSchema({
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
  ],
})

export default schema
