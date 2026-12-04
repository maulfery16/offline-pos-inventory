/** Feature: master-pelanggan, Task 4.1 */
import type { CustomerInput } from './schemas';

export type SortField = 'code' | 'name';

export interface CustomerRow {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  address: string | null;
  phone: string;
  email: string | null;
  provinsiId: string | null;
  kabupatenId: string | null;
  kecamatanId: string | null;
  kelurahanId: string | null;
  customerGroupId: string | null;
  customerGroupName?: string | null;
  discountType: 'PER_ITEM' | 'PER_FAKTUR' | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type CustomerUpdateInput = Partial<CustomerInput>;
