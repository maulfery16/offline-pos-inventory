'use client'

import { Database, Q } from '@nozbe/watermelondb'
import Product from '@/core/db/models/Product'
import InventoryBatch from '@/core/db/models/InventoryBatch'

export interface LowStockSummary {
  count: number
  productNames: string[]
}

export async function getLowStockSummary(
  db: Database,
  branchId: string
): Promise<LowStockSummary> {
  try {
    const productsCollection = db.get<Product>('products')
    const batchesCollection = db.get<InventoryBatch>('inventory_batches')

    // Fetch all non-deleted products
    const products = await productsCollection
      .query(Q.where('deleted_at', null))
      .fetch()

    // One query for the branch's batches, then group in memory. Querying per
    // product made a 1,000-SKU catalog do 1,000 queries on every stock change.
    const batches = await batchesCollection
      .query(Q.where('branch_id', branchId))
      .fetch()

    const qtyByProduct = new Map<string, number>()
    for (const batch of batches) {
      qtyByProduct.set(
        batch.productId,
        (qtyByProduct.get(batch.productId) ?? 0) + (batch.currentQty ?? 0),
      )
    }

    const lowStockProducts: Product[] = []
    for (const product of products) {
      if ((qtyByProduct.get(product.id) ?? 0) <= product.reorderPoint) {
        lowStockProducts.push(product)
      }
    }

    return {
      count: lowStockProducts.length,
      productNames: lowStockProducts.slice(0, 3).map((p) => p.name),
    }
  } catch {
    return { count: 0, productNames: [] }
  }
}
