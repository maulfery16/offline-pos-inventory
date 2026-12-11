'use client'

import { Model } from '@nozbe/watermelondb'
// @ts-ignore
import { field } from '@nozbe/watermelondb/decorators'

export default class UnitConversion extends Model {
  static table = 'unit_conversions'

  // @ts-ignore
  @field('tenant_id') tenantId!: string
  // @ts-ignore
  @field('product_id') productId!: string
  // @ts-ignore
  @field('unit_id') unitId!: string
  // @ts-ignore
  @field('conversion_factor') conversionFactor!: number
  // @ts-ignore
  @field('barcode') barcode!: string | null
  // @ts-ignore
  @field('unit_cost') unitCost!: number
}
