'use client'

import { appSchema, tableSchema } from '@nozbe/watermelondb/Schema'

const schema = appSchema({
  version: 5,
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
  ],
})

export default schema
