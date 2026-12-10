'use client'

import { Model } from '@nozbe/watermelondb'
// @ts-ignore
import { field } from '@nozbe/watermelondb/decorators'

export default class PriceTier extends Model {
  static table = 'price_tiers'

  // @ts-ignore
  @field('product_id') productId!: string
  // @ts-ignore
  @field('unit_id') unitId!: string
  // @ts-ignore
  @field('price_scheme') priceScheme!: string
  // @ts-ignore
  @field('qty_from') qtyFrom!: number | null
  // @ts-ignore
  @field('qty_to') qtyTo!: number | null
  // @ts-ignore
  @field('customer_group_id') customerGroupId!: string | null
  // @ts-ignore
  @field('price') price!: number
}
