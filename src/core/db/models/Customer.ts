/** Feature: master-pelanggan, Task 2.2 */

'use client'

import { Model } from '@nozbe/watermelondb'
// @ts-ignore
import { field, date } from '@nozbe/watermelondb/decorators'

export default class Customer extends Model {
  static table = 'customers'

  // @ts-ignore
  @field('tenant_id')         tenantId!: string
  // @ts-ignore
  @field('code')              code!: string
  // @ts-ignore
  @field('name')              name!: string
  // @ts-ignore
  @field('address')           address!: string | null
  // @ts-ignore
  @field('phone')             phone!: string
  // @ts-ignore
  @field('email')             email!: string | null
  // @ts-ignore
  @field('provinsi_id')       provinsiId!: string | null
  // @ts-ignore
  @field('kabupaten_id')      kabupatenId!: string | null
  // @ts-ignore
  @field('kecamatan_id')      kecamatanId!: string | null
  // @ts-ignore
  @field('kelurahan_id')      kelurahanId!: string | null
  // @ts-ignore
  @field('customer_group_id') customerGroupId!: string
  // @ts-ignore
  @field('discount_type')     discountType!: 'PER_ITEM' | 'PER_FAKTUR'
  // @ts-ignore
  @date('created_at')         createdAt!: Date
  // @ts-ignore
  @date('updated_at')         updatedAt!: Date
  // @ts-ignore
  @date('deleted_at')         deletedAt!: Date | null
}
