/**
 * Validates that product foreign-key references belong to the same tenant.
 */

export interface ProductRefsInput {
  categoryId?: string | null;
  brandId?: string | null;
  baseUnitId?: string | null;
  conversions: Array<{ unitId: string }>;
  priceTiers: Array<{ unitId: string; customerGroupId?: string | null }>;
}

interface RefClient {
  category: { count: (_args: any) => Promise<number> };
  brand: { count: (_args: any) => Promise<number> };
  unit: { count: (_args: any) => Promise<number> };
  customerGroup: { count: (_args: any) => Promise<number> };
}

function uniq(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.filter((v): v is string => typeof v === 'string' && v.length > 0)));
}

/** Every FK on a product must belong to the same tenant as the product. */
export async function validateProductReferences(
  client: RefClient,
  tenantId: string,
  data: ProductRefsInput,
): Promise<string | null> {
  const unitIds = uniq([
    data.baseUnitId,
    ...data.conversions.map((c) => c.unitId),
    ...data.priceTiers.map((t) => t.unitId),
  ]);
  const groupIds = uniq(data.priceTiers.map((t) => t.customerGroupId));
  const activeWhere = { tenantId, deletedAt: null };

  if (data.categoryId) {
    const ok = await client.category.count({
      where: { ...activeWhere, id: data.categoryId },
    });
    if (ok !== 1) return 'Kategori tidak ditemukan di tenant ini';
  }
  if (data.brandId) {
    const ok = await client.brand.count({
      where: { ...activeWhere, id: data.brandId },
    });
    if (ok !== 1) return 'Merek tidak ditemukan di tenant ini';
  }
  if (unitIds.length > 0) {
    const ok = await client.unit.count({
      where: { ...activeWhere, id: { in: unitIds } },
    });
    if (ok !== unitIds.length) return 'Satuan tidak ditemukan di tenant ini';
  }
  if (groupIds.length > 0) {
    const ok = await client.customerGroup.count({
      where: { ...activeWhere, id: { in: groupIds } },
    });
    if (ok !== groupIds.length) return 'Grup pelanggan tidak ditemukan di tenant ini';
  }
  return null;
}
