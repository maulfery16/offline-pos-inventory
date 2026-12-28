/**
 * Zustand store for the POS cart, held transactions, and shift payment state.
 */

'use client'
import { create } from 'zustand'
import { v4 as uuidv4 } from 'uuid'
import { getSessionInfo } from '@/core/auth/client'

export interface CartItem {
  productId: string
  name: string
  sku: string
  /** Selling unit for this line ('' if the product has no base unit) */
  unitId: string
  unitCode: string
  /** Number of base units per selling unit */
  unitFactor: number
  quantity: number
  sellingPrice: number
  expiryStatus: string // 'ok' | 'warning' | 'blocked'
}

/**
 * Builds the stable cart line key from product and selling unit IDs.
 *
 * @param productId - Product ID.
 * @param unitId - Selling unit ID.
 * @returns Composite cart line key.
 */
export const cartKey = (productId: string, unitId: string) => `${productId}|${unitId}`

export interface HeldTransaction {
  id: string
  items: CartItem[]
  timestamp: number
}

const HELD_STORAGE_PREFIX = 'pos.heldTransactions'

function heldStorageKey(): string {
  const info = getSessionInfo()
  return info?.tenantId && info.branchId && info.deviceId
    ? `${HELD_STORAGE_PREFIX}:${info.tenantId}:${info.branchId}:${info.deviceId}`
    : HELD_STORAGE_PREFIX
}

function loadHeldTransactions(): HeldTransaction[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(heldStorageKey())
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed) ? (parsed as HeldTransaction[]) : []
  } catch {
    return []
  }
}

function saveHeldTransactions(list: HeldTransaction[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(heldStorageKey(), JSON.stringify(list))
  } catch {
    // Storage full/private mode: held carts stay in memory for this session.
  }
}

interface CartState {
  items: CartItem[]
  heldTransactions: HeldTransaction[]
  paymentMethod: 'tunai' | 'qris' | 'kartu' | null
  cashReceived: number
  subtotal: () => number
  change: () => number
  addItem: (_product: Omit<CartItem, 'quantity'>) => void
  updateQty: (_key: string, _qty: number) => void
  updatePrice: (_key: string, _price: number) => void
  setUnit: (_key: string, _unit: { unitId: string; unitCode: string; unitFactor: number }) => void
  removeItem: (_key: string) => void
  voidItem: (_key: string) => void
  holdTransaction: () => void
  restoreTransaction: (_id: string) => void
  hydrateHeld: () => void
  clearCart: () => void
  setPaymentMethod: (_method: 'tunai' | 'qris' | 'kartu') => void
  setCashReceived: (_amount: number) => void
}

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

  holdTransaction: () => {
    const state = get()
    if (state.items.length === 0) return
    const held: HeldTransaction = {
      id: uuidv4(),
      items: [...state.items],
      timestamp: Date.now(),
    }
    const heldTransactions = [...state.heldTransactions, held]
    saveHeldTransactions(heldTransactions)
    set({
      items: [],
      heldTransactions,
      paymentMethod: null,
      cashReceived: 0,
    })
  },

  restoreTransaction: (id) => {
    const state = get()
    const held = state.heldTransactions.find((t) => t.id === id)
    if (!held) return
    const heldTransactions = state.heldTransactions.filter((t) => t.id !== id)
    saveHeldTransactions(heldTransactions)
    set({
      items: [...held.items],
      heldTransactions,
      paymentMethod: null,
      cashReceived: 0,
    })
  },

  hydrateHeld: () =>
    set(() => ({ heldTransactions: loadHeldTransactions() })),

  clearCart: () =>
    set({ items: [], paymentMethod: null, cashReceived: 0 }),

  setPaymentMethod: (method) => set({ paymentMethod: method }),

  setCashReceived: (amount) => set({ cashReceived: amount }),
}))
