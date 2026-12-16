'use client'

import { Model } from '@nozbe/watermelondb'
// @ts-ignore
import { field, date, children } from '@nozbe/watermelondb/decorators'

export default class Product extends Model {
  static table = 'products'

  // @ts-ignore
  @field('tenant_id') tenantId!: string
  // @ts-ignore
  @field('name') name!: string
  // @ts-ignore
  @field('sku') sku!: string
  // @ts-ignore
  @field('selling_price') sellingPrice!: number
  // @ts-ignore
  @field('reorder_point') reorderPoint!: number
  // @ts-ignore
  @date('deleted_at') deletedAt!: Date | null
  // v6 — master-data-produk-revamp
  // @ts-ignore
  @field('item_type') itemType!: string
  // @ts-ignore
  @field('note') note!: string | null
  // @ts-ignore
  @field('price_scheme') priceScheme!: string
  // @ts-ignore
  @field('base_price') basePrice!: number
  // @ts-ignore
  @field('base_unit_id') baseUnitId!: string | null
  // @ts-ignore
  @field('base_barcode') baseBarcode!: string | null
  // @ts-ignore
  @field('category_id') categoryId!: string | null
  // @ts-ignore
  @field('rack') rack!: string | null
  // @ts-ignore
  @field('track_expiry') trackExpiry!: boolean | null
  // @ts-ignore
  @children('inventory_batches') batches!: any
}
