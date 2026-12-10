'use client'
import { create } from 'zustand'
import { v4 as uuidv4 } from 'uuid'

export interface CartItem {
  productId: string
  name: string
  sku: string
  /** Satuan jual baris ini ('' jika produk belum punya satuan dasar) */
  unitId: string
  unitCode: string
  /** Jumlah satuan dasar per satuan jual */
  unitFactor: number
  quantity: number
  sellingPrice: number
  expiryStatus: string // 'ok' | 'warning' | 'blocked'
}

export const cartKey = (productId: string, unitId: string) => `${productId}|${unitId}`

export interface HeldTransaction {
  id: string
  items: CartItem[]
  timestamp: number
}

// eslint-disable-next-line no-unused-vars -- interface parameter names are documentation only
/* eslint-disable no-unused-vars */
interface CartState {
  items: CartItem[]
  heldTransactions: HeldTransaction[]
  paymentMethod: 'tunai' | 'qris' | 'kartu' | null
  cashReceived: number
  // computed (use get() pattern)
  subtotal: () => number
  change: () => number
  // actions
  addItem: (product: Omit<CartItem, 'quantity'>) => void
  updateQty: (key: string, qty: number) => void
  updatePrice: (key: string, price: number) => void
  setUnit: (key: string, unit: { unitId: string; unitCode: string; unitFactor: number }) => void
  removeItem: (key: string) => void
  voidItem: (key: string) => void
  holdTransaction: () => void
  restoreTransaction: (id: string) => void
  clearCart: () => void
  setPaymentMethod: (method: 'tunai' | 'qris' | 'kartu') => void
  setCashReceived: (amount: number) => void
}
/* eslint-enable no-unused-vars */

const keyOf = (item: CartItem) => cartKey(item.productId, item.unitId)

export const useCartStore = create<CartState>()((set, get) => ({
  items: [],
  heldTransactions: [],
  paymentMethod: null,
  cashReceived: 0,

  subtotal: () =>
    get().items.reduce((sum, item) => sum + item.quantity * item.sellingPrice, 0),

  change: () => Math.max(0, get().cashReceived - get().subtotal()),

  addItem: (product) =>
    set((state) => {
      const key = cartKey(product.productId, product.unitId)
      const existing = state.items.find((i) => keyOf(i) === key)
      if (existing) {
        return {
          items: state.items.map((i) =>
            keyOf(i) === key
              ? { ...i, quantity: i.quantity + 1, sellingPrice: product.sellingPrice }
              : i
          ),
        }
      }
      return { items: [...state.items, { ...product, quantity: 1 }] }
    }),

  updateQty: (key, qty) =>
    set((state) => ({
      items:
        qty <= 0
          ? state.items.filter((i) => keyOf(i) !== key)
          : state.items.map((i) => (keyOf(i) === key ? { ...i, quantity: qty } : i)),
    })),

  updatePrice: (key, price) =>
    set((state) => ({
      items: state.items.map((i) => (keyOf(i) === key ? { ...i, sellingPrice: price } : i)),
    })),

  setUnit: (key, unit) =>
    set((state) => {
      const source = state.items.find((i) => keyOf(i) === key)
      if (!source || source.unitId === unit.unitId) return state
      const targetKey = cartKey(source.productId, unit.unitId)
      const target = state.items.find((i) => keyOf(i) === targetKey)
      if (target) {
        return {
          items: state.items
            .filter((i) => keyOf(i) !== key)
            .map((i) =>
              keyOf(i) === targetKey ? { ...i, quantity: i.quantity + source.quantity } : i
            ),
        }
      }
      return {
        items: state.items.map((i) => (keyOf(i) === key ? { ...i, ...unit } : i)),
      }
    }),

  removeItem: (key) =>
    set((state) => ({
      items: state.items.filter((i) => keyOf(i) !== key),
    })),

  voidItem: (key) =>
    set((state) => ({
      items: state.items.filter((i) => keyOf(i) !== key),
    })),

  holdTransaction: () =>
    set((state) => {
      if (state.items.length === 0) return state
      const held: HeldTransaction = {
        id: uuidv4(),
        items: [...state.items],
        timestamp: Date.now(),
      }
      return {
        items: [],
        heldTransactions: [...state.heldTransactions, held],
        paymentMethod: null,
        cashReceived: 0,
      }
    }),

  restoreTransaction: (id) =>
    set((state) => {
      const held = state.heldTransactions.find((t) => t.id === id)
      if (!held) return state
      return {
        items: [...held.items],
        heldTransactions: state.heldTransactions.filter((t) => t.id !== id),
        paymentMethod: null,
        cashReceived: 0,
      }
    }),

  clearCart: () =>
    set({ items: [], paymentMethod: null, cashReceived: 0 }),

  setPaymentMethod: (method) => set({ paymentMethod: method }),

  setCashReceived: (amount) => set({ cashReceived: amount }),
}))
