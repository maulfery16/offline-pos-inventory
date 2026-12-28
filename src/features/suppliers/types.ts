/** Feature: master-supplier */
import type { SupplierInput } from './schemas';

export type SortField = 'code' | 'name';

export interface SupplierRow {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  provinceId: string | null;
  regencyId: string | null;
  districtId: string | null;
  villageId: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type SupplierUpdateInput = Partial<SupplierInput>;
