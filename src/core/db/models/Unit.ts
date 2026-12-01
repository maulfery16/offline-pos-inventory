'use client'

import { Model } from '@nozbe/watermelondb'
// @ts-ignore
import { field, date } from '@nozbe/watermelondb/decorators'

export default class Unit extends Model {
  static table = 'units'

  // @ts-ignore
  @field('tenant_id')  tenantId!: string
  // @ts-ignore
  @field('code')       code!: string
  // @ts-ignore
  @field('name')       name!: string | null
  // @ts-ignore
  @date('created_at')  createdAt!: Date
  // @ts-ignore
  @date('updated_at')  updatedAt!: Date
  // @ts-ignore
  @date('deleted_at')  deletedAt!: Date | null
}
