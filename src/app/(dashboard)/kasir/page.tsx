'use client';

import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { ScanBarcode, Pause, Trash2, Check, Banknote, QrCode, CreditCard, Printer, AlertCircle, X } from 'lucide-react';
import { NumericFormat } from 'react-number-format';
import { cn } from '@/shared/utils';
import { useRequireAuth } from '@/core/auth/useRequireAuth';
import { apiFetch, getSessionInfo, getTenantInfo } from '@/core/auth/client';
import { notifyInventoryChanged } from '@/features/inventory/hooks/useInventoryStock';
import { formatIDR } from '@/shared/utils';
import { useCartStore, cartKey, type CartItem } from '@/features/pos/store';
import { calculateDiscount } from '@/features/customer-groups/lib/calculateDiscount';
import { v4 as uuidv4 } from 'uuid';
import { checkProductExpiry } from '@/features/inventory/expiryGuard';
import { usePosCatalog } from '@/features/pos/hooks/usePosCatalog';
import { usePosTransactions } from '@/features/pos/hooks/usePosTransactions';
import type { RecentSale } from '@/features/pos/types';
import { ITEM_TYPE } from '@/shared/constants/itemType';
import { toast } from 'sonner';
import { usePrinter } from '@/features/pos/hooks/usePrinter';
import { scanFeedback } from '@/features/pos/hardware/feedback';
import { useKeyboardScanner } from '@/features/pos/hardware/useKeyboardScanner';
import { resolveBarcode } from '@/features/pos/barcodeResolver';
import { effectiveBasePrice, resolveSellingPrice } from '@/features/pos/priceResolver';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/shared/components/ui/select';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';

type PaymentMethod = 'Tunai' | 'QRIS' | 'Kartu';

// Radix Select forbids empty-string item values; maps back to "no customer".
const WALK_IN_CUSTOMER = '__walk_in__';

interface Product {
  id: string;    // product UUID — used as productId for FEFO deduction
  sku: string;
  name: string;
  price: number;
  basePrice: number;
  priceScheme: string;
  baseUnitId: string | null;
  baseBarcode: string | null;
  barcode: string | null;
  itemType: string;
  batch: string;
  days: number;
  stock: number;
  blocked?: boolean;
}

interface SellUnit {
  unitId: string;
  unitCode: string;
  unitFactor: number;
}

// CartSnapshot is used only for the receipt dialog display
interface CartSnapshot {
  sku: string;
  name: string;
  price: number;
  unitCode: string;
  batch: string;
  days: number;
  stock: number;
  qty: number;
}

interface CheckoutResponse {
  id: string;
  receiptNumber: string;
  totalAmount: number;
  discountAmount: number;
  roundingAmount: number;
  paymentMethod: string;
  cashReceived: number;
  change: number;
  transactionDate: string;
}




export default function KasirPage() {
  useRequireAuth(['kasir']);

  const sessionInfo = getSessionInfo();
  const userName = sessionInfo?.userName ?? 'Kasir';
  const storeName = getTenantInfo()?.tenantName ?? 'Kasir POS';
  const branchName = getTenantInfo()?.branchName ?? 'Cabang';

  const [shiftStart] = useState(() => new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));

  const [scanInput, setScanInput] = useState('');
  const [scanError, setScanError] = useState('');
  const [shaking, setShaking] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Tunai');
  const [cashReceived, setCashReceived] = useState(0);
  // heldTransactions now from Zustand store (see storeHeldTransactions above)
  const [showVoidDialog, setShowVoidDialog] = useState(false);
  const [voidTargetKey, setVoidTargetKey] = useState<string | null>(null);
  const [voidPin, setVoidPin] = useState('');
  const [voidError, setVoidError] = useState(false);
  const [isVoidVerifying, setIsVoidVerifying] = useState(false);
  const [showReceiptDialog, setShowReceiptDialog] = useState(false);
  const [lastTransaction, setLastTransaction] = useState<{ total: number; method: PaymentMethod; cash: number; change: number; ref: string; receiptNumber: string } | null>(null);
  const [cartSnapshot, setCartSnapshot] = useState<CartSnapshot[]>([]);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [pendingRestoreId, setPendingRestoreId] = useState<string | null>(null);
  const [expiryBlockedMessage, setExpiryBlockedMessage] = useState<string | null>(null);
  const [isPaying, setIsPaying] = useState(false);
  const payingRef = useRef(false);
  const pendingCheckoutRef = useRef<{ id: string; payloadKey: string } | null>(null);
  const [showShiftDialog, setShowShiftDialog] = useState(false);
  const [shiftCash, setShiftCash] = useState('');
  const [shiftNote, setShiftNote] = useState('');
  const [isClosingShift, setIsClosingShift] = useState(false);
  const [manualDiscountInput, setManualDiscountInput] = useState('');
  const [discountApproval, setDiscountApproval] = useState<string | null>(null);
  const [discountApprover, setDiscountApprover] = useState('');
  const [showDiscountDialog, setShowDiscountDialog] = useState(false);
  const [discountPin, setDiscountPin] = useState('');
  const [discountError, setDiscountError] = useState('');
  const [isApprovingDiscount, setIsApprovingDiscount] = useState(false);
  const [paymentReference, setPaymentReference] = useState('');
  const [roundingEnabled, setRoundingEnabled] = useState(false);
  const [showReceiptHistory, setShowReceiptHistory] = useState(false);
  const [showPrinterDialog, setShowPrinterDialog] = useState(false);
  const [showCashDialog, setShowCashDialog] = useState(false);
  const [cashSummary, setCashSummary] = useState<{
    cashSales: number; openingCash: number; cashIn: number; cashOut: number; expectedCash: number;
    transactionCount: number;
    paymentBreakdown?: { tunai: number; qris: number; kartu: number; other: number };
  } | null>(null);
  const [openingCashInput, setOpeningCashInput] = useState('');
  const [cashMoveType, setCashMoveType] = useState<'in' | 'out'>('in');
  const [cashMoveAmount, setCashMoveAmount] = useState('');
  const [cashMoveNote, setCashMoveNote] = useState('');
  const [savingCash, setSavingCash] = useState(false);

  const scanInputRef = useRef<HTMLInputElement>(null);
  const clearConfirmBtnRef = useRef<HTMLButtonElement>(null);
  const restoreConfirmBtnRef = useRef<HTMLButtonElement>(null);
  const modalOpen = () =>
    !!document.querySelector(
      '[role="dialog"][aria-modal="true"]:not(#nav-drawer), [role="alertdialog"][aria-modal="true"]',
    );
  const scheduleScanFocus = useCallback((delay = 0) => {
    const focus = () => {
      if (!modalOpen()) scanInputRef.current?.focus();
    };
    if (delay > 0) setTimeout(focus, delay);
    else focus();
  }, []);

  const { catalog, isLoading: catalogLoading, error: catalogError, refetch: refetchCatalog } = usePosCatalog();
  const { data: recentSales, todayCount, refetch: refetchTransactions } = usePosTransactions();
  const {
    isConnected: printerConnected,
    isSupported: printerSupported,
    deviceName: printerDeviceName,
    profile: printerProfile,
    setProfile: setPrinterProfile,
    connect: connectPrinter,
    reconnect: reconnectPrinter,
    testPrint,
    print: printReceipt,
  } = usePrinter();

  // Master data untuk resolusi harga kasir berasal dari katalog REST.
  const rawProducts = useMemo(() => catalog?.products ?? [], [catalog]);
  const allBatches = useMemo(() => catalog?.batches ?? [], [catalog]);
  const units = useMemo(() => catalog?.units ?? [], [catalog]);
  const customers = useMemo(() => catalog?.customers ?? [], [catalog]);
  const customerGroups = useMemo(() => catalog?.customerGroups ?? [], [catalog]);
  const unitConversions = useMemo(
    () => rawProducts.flatMap((p) => p.unitConversions.map((c) => ({ productId: p.id, ...c }))),
    [rawProducts],
  );
  const priceTiers = useMemo(
    () => rawProducts.flatMap((p) => p.priceTiers.map((t) => ({ productId: p.id, ...t }))),
    [rawProducts],
  );
  const [customerId, setCustomerId] = useState('');
  const unitsById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const conversionsByProduct = useMemo(() => {
    const map = new Map<string, typeof unitConversions>();
    for (const c of unitConversions) {
      const list = map.get(c.productId) ?? [];
      list.push(c);
      map.set(c.productId, list);
    }
    return map;
  }, [unitConversions]);
  const tiersByProduct = useMemo(() => {
    const map = new Map<string, typeof priceTiers>();
    for (const t of priceTiers) {
      const list = map.get(t.productId) ?? [];
      list.push(t);
      map.set(t.productId, list);
    }
    return map;
  }, [priceTiers]);
  const selectedCustomer = customers.find((c) => c.id === customerId) ?? null;
  const customerGroupId = selectedCustomer?.customerGroupId || null;
  const selectedGroup = customerGroups.find((g) => g.id === customerGroupId) ?? null;

  const unitOptionsFor = useCallback(
    (productId: string, baseUnitId: string | null): SellUnit[] => {
      if (!baseUnitId) return [{ unitId: '', unitCode: '', unitFactor: 1 }];
      const base = unitsById.get(baseUnitId);
      const options: SellUnit[] = [
        { unitId: baseUnitId, unitCode: base?.code ?? '', unitFactor: 1 },
      ];
      for (const c of conversionsByProduct.get(productId) ?? []) {
        const unit = unitsById.get(c.unitId);
        if (unit) {
          options.push({ unitId: c.unitId, unitCode: unit.code, unitFactor: c.conversionFactor });
        }
      }
      return options;
    },
    [unitsById, conversionsByProduct],
  );

  const priceFor = useCallback(
    (
      product: Pick<Product, 'id' | 'priceScheme' | 'basePrice'>,
      unitId: string,
      qty: number,
      groupId: string | null = customerGroupId,
    ) =>
      resolveSellingPrice({
        scheme: product.priceScheme,
        basePrice: product.basePrice,
        unitId,
        quantity: qty,
        customerGroupId: groupId,
        tiers: tiersByProduct.get(product.id) ?? [],
      }),
    [tiersByProduct, customerGroupId],
  );

  // Map REST catalog products to the Product interface used by the UI
  const now = Date.now();
  const wibDay = (ms: number) => {
    if (!Number.isFinite(ms)) return ''
    const shifted = ms + 7 * 60 * 60 * 1000
    return shifted > 8.64e15 ? '9999-12-31' : new Date(shifted).toISOString().slice(0, 10)
  };
  const todayWib = wibDay(now);
  const products: Product[] = rawProducts.map(p => {
    const allProductBatches = allBatches.filter(b => b.productId === p.id);
    const productBatches = allProductBatches.filter(b => !b.isBlocked);
    const totalStock = productBatches.reduce((sum, b) => sum + b.currentQty, 0);
    const nearestBatch = productBatches
      .filter(b => b.expiryDate)
      .sort((a, b) => {
        const aT = a.expiryDate ? Date.parse(a.expiryDate) : Number.NaN;
        const bT = b.expiryDate ? Date.parse(b.expiryDate) : Number.NaN;
        return aT - bT;
      })[0];
    const daysToExpiry = nearestBatch?.expiryDate
      ? Math.ceil((Date.parse(nearestBatch.expiryDate) - now) / 86400000)
      : 999;
    const allExpired = productBatches.length > 0 && productBatches.every(b => {
      const expT = b.expiryDate ? Date.parse(b.expiryDate) : Number.NaN;
      return wibDay(expT) < todayWib;
    });
    const allBlocked = allProductBatches.length > 0 && productBatches.length === 0;
    const itemType = p.itemType ?? ITEM_TYPE.INV;
    const isNonStock = itemType === ITEM_TYPE.SRV || itemType === ITEM_TYPE.NON_INV;
    const basePrice = effectiveBasePrice(p.basePrice, p.defaultPrice);
    const priceScheme = p.priceScheme ?? 'SINGLE';
    const baseUnitId = p.baseUnitId ?? null;
    const displayUnitId = unitOptionsFor(p.id, baseUnitId)[0].unitId;
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      price: priceFor({ id: p.id, priceScheme, basePrice }, displayUnitId, 1),
      basePrice,
      priceScheme,
      baseUnitId,
      baseBarcode: p.baseBarcode ?? null,
      barcode: p.barcode ?? null,
      itemType,
      batch: nearestBatch?.batchNumber || '—',
      days: daysToExpiry,
      stock: Math.max(0, totalStock),
      // No batches = out of stock, not expired; checkout enforces stock server-side.
      blocked: !isNonStock && (allExpired || allBlocked),
    };
  });

  // Zustand cart store (5.2)
  const cartItems = useCartStore(state => state.items);
  const storeAddItem = useCartStore(state => state.addItem);
  const storeUpdateQty = useCartStore(state => state.updateQty);
  const storeUpdatePrice = useCartStore(state => state.updatePrice);
  const storeSetUnit = useCartStore(state => state.setUnit);
  const storeRemoveItem = useCartStore(state => state.removeItem);
  const storeHoldTransaction = useCartStore(state => state.holdTransaction);
  const storeRestoreTransaction = useCartStore(state => state.restoreTransaction);
  const storeClearCart = useCartStore(state => state.clearCart);
  const storeSubtotal = useCartStore(state => state.subtotal);
  const storeHeldTransactions = useCartStore(state => state.heldTransactions);
  const hydrateHeld = useCartStore(state => state.hydrateHeld);
  const cart = cartItems; // alias for existing UI code

  // Restore held carts saved before a reload/crash.
  useEffect(() => {
    hydrateHeld();
  }, [hydrateHeld]);

  // Recalculate cart prices after a catalog refresh (e.g. stale price/stock conflict).
  useEffect(() => {
    if (!catalog) return;
    for (const item of cartItems) {
      const product = catalog.products.find((p) => p.id === item.productId);
      if (!product) continue;
      const freshPrice = priceFor(
        {
          id: product.id,
          priceScheme: product.priceScheme,
          basePrice: effectiveBasePrice(product.basePrice, product.defaultPrice),
        },
        item.unitId,
        item.quantity,
      );
      if (Math.abs(freshPrice - item.sellingPrice) > 0.001) {
        storeUpdatePrice(cartKey(item.productId, item.unitId), freshPrice);
      }
    }
    // Only refresh prices when a new catalog snapshot arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog]);

  // P1-A: Auto-focus on mount
  useEffect(() => {
    scanInputRef.current?.focus();
  }, []);

  const subtotal = storeSubtotal();
  const discountPercent = selectedCustomer && selectedGroup ? Number(selectedGroup.discount) : 0;
  const groupDiscount =
    discountPercent > 0 ? calculateDiscount(subtotal, discountPercent).discountAmount : 0;
  const discount = groupDiscount;
  const manualDiscount = Math.max(
    0,
    Math.min(Number(manualDiscountInput) || 0, Math.max(0, subtotal - groupDiscount)),
  );
  const afterManualDiscount = Math.max(0, subtotal - groupDiscount - manualDiscount);
  const roundingAmount =
    roundingEnabled && afterManualDiscount > 0
      ? Math.round(afterManualDiscount / 100) * 100 - afterManualDiscount
      : 0;
  const total = Math.max(0, afterManualDiscount + roundingAmount);
  const change = Math.max(0, cashReceived - total);

  const addToCart = useCallback((product: Product, unitId?: string) => {
    if (product.blocked) return;
    setScanError('');
    const options = unitOptionsFor(product.id, product.baseUnitId);
    const unit = options.find((u) => u.unitId === unitId) ?? options[0];
    const key = cartKey(product.id, unit.unitId);
    const existing = cartItems.find((i) => cartKey(i.productId, i.unitId) === key);
    const nextQty = (existing?.quantity ?? 0) + 1;
    storeAddItem({
      productId: product.id,   // UUID for backend FEFO deduction
      name: product.name,
      sku: product.sku,
      unitId: unit.unitId,
      unitCode: unit.unitCode,
      unitFactor: unit.unitFactor,
      // Harga mengikuti skema untuk qty baris setelah penambahan (BY_QTY)
      sellingPrice: priceFor(product, unit.unitId, nextQty),
      expiryStatus: product.days <= 0 ? 'blocked' : product.days <= 7 ? 'warning' : 'ok',
    });
    scheduleScanFocus(0);
  }, [cartItems, storeAddItem, unitOptionsFor, priceFor, scheduleScanFocus]);

  // One gate for every way of adding to the cart: scan, suggestion, or card.
  const addWithExpiryCheck = useCallback((product: Product, unitId?: string): boolean => {
    if (product.blocked) {
      setExpiryBlockedMessage('Produk tidak dapat dijual — semua batch telah kedaluwarsa atau diblokir');
      return false;
    }
    const result = checkProductExpiry(product.id, allBatches, product.itemType);
    if (result.status === 'blocked') {
      setExpiryBlockedMessage(result.message);
      return false;
    }
    if (result.status === 'warning') {
      toast.warning(result.message);
    }
    addToCart(product, unitId);
    return true;
  }, [addToCart, allBatches]);

  const scanCode = scanInput.trim();
  const visibleProducts = scanInput.length >= 2
    ? products.filter((p) =>
        p.name.toLowerCase().includes(scanInput.toLowerCase()) ||
        p.sku.toLowerCase().includes(scanCode.toLowerCase()) ||
        (p.baseBarcode ?? '') === scanCode ||
        (p.barcode ?? '') === scanCode
      )
    : products;
  const suggestions = scanInput.length >= 2 ? visibleProducts.slice(0, 5) : [];

  const processScanCode = useCallback((rawCode: string): boolean => {
    const match = resolveBarcode(rawCode, products, unitConversions);
    if (match) {
      const added = addWithExpiryCheck(match.product, match.unitId ?? undefined);
      setScanInput('');
      if (added) {
        setScanError('');
        scanFeedback(true);
      } else {
        scanFeedback(false);
      }
      return added;
    }
    setScanError('Barcode tidak ditemukan. Cari manual atau tambah produk baru.');
    scanFeedback(false);
    setShaking(false);
    setTimeout(() => setShaking(true), 10);
    setTimeout(() => setShaking(false), 500);
    return false;
  }, [products, unitConversions, addWithExpiryCheck]);

  useKeyboardScanner(processScanCode);

  const handleScanKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      processScanCode(scanInput);
    }
  };

  const setLineQty = useCallback((key: string, qty: number) => {
    const item = cartItems.find((i) => cartKey(i.productId, i.unitId) === key);
    if (!item) return;
    storeUpdateQty(key, qty);
    if (qty <= 0) return;
    const product = products.find((p) => p.id === item.productId);
    if (product) storeUpdatePrice(key, priceFor(product, item.unitId, qty));
  }, [cartItems, products, storeUpdateQty, storeUpdatePrice, priceFor]);

  const updateQty = useCallback((key: string, delta: number) => {
    const item = cartItems.find((i) => cartKey(i.productId, i.unitId) === key);
    if (item) setLineQty(key, Math.max(0, item.quantity + delta));
  }, [cartItems, setLineQty]);

  const changeLineUnit = useCallback((item: CartItem, unitId: string) => {
    if (item.unitId === unitId) return;
    const product = products.find((p) => p.id === item.productId);
    const unit = product
      ? unitOptionsFor(item.productId, product.baseUnitId).find((u) => u.unitId === unitId)
      : undefined;
    if (!product || !unit) return;
    const oldKey = cartKey(item.productId, item.unitId);
    const targetKey = cartKey(item.productId, unit.unitId);
    const existingTarget = cartItems.find((i) => cartKey(i.productId, i.unitId) === targetKey);
    const mergedQty = existingTarget ? existingTarget.quantity + item.quantity : item.quantity;
    storeSetUnit(oldKey, unit);
    storeUpdatePrice(targetKey, priceFor(product, unit.unitId, mergedQty));
  }, [products, cartItems, unitOptionsFor, storeSetUnit, storeUpdatePrice, priceFor]);

  const changeCustomer = useCallback((id: string) => {
    setCustomerId(id);
    const groupId = customers.find((c) => c.id === id)?.customerGroupId || null;
    for (const item of cartItems) {
      const product = products.find((p) => p.id === item.productId);
      if (!product) continue;
      storeUpdatePrice(
        cartKey(item.productId, item.unitId),
        priceFor(product, item.unitId, item.quantity, groupId),
      );
    }
  }, [customers, cartItems, products, storeUpdatePrice, priceFor]);

  const removeFromCart = useCallback((key: string) => {
    storeRemoveItem(key);
    setShowVoidDialog(false);
    setVoidTargetKey(null);
    setVoidPin('');
    setVoidError(false);
  }, [storeRemoveItem]);

  const handleVoidRequest = (key: string) => {
    setVoidTargetKey(key);
    setShowVoidDialog(true);
  };

  const confirmVoid = async () => {
    const session = getSessionInfo();
    if (!session?.userId) {
      setVoidError(true);
      return;
    }
    setIsVoidVerifying(true);
    try {
      const res = await apiFetch('/api/auth/verify-admin-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: voidPin }),
      });
      if (res.ok) {
        removeFromCart(voidTargetKey!);
        setVoidPin('');
      } else {
        setVoidError(true);
      }
    } catch {
      setVoidError(true);
    } finally {
      setIsVoidVerifying(false);
    }
  };

  const holdTransaction = useCallback(() => {
    if (cartItems.length === 0) return;
    storeHoldTransaction();
    setCashReceived(0);
  }, [cartItems, storeHoldTransaction]);

  // P1-C: restoreHeld with guard
  const restoreHeld = (held: { id: string }) => {
    if (cartItems.length > 0) {
      setPendingRestoreId(held.id);
    } else {
      storeRestoreTransaction(held.id);
    }
  };

  // P1-B: clearCart called only after confirmation
  const clearCart = () => {
    storeClearCart();
    setCashReceived(0);
  };

  // processPayment — checkout melalui REST; server memvalidasi stok, harga, dan total.
  const processPayment = useCallback(async () => {
    if (payingRef.current) return;
    if (cartItems.length === 0) return;
    if (paymentMethod === 'Tunai' && cashReceived < total) return;
    const actualCash = paymentMethod === 'Tunai' ? cashReceived : total;
    const payload = {
      customerId: selectedCustomer?.id ?? null,
      paymentMethod: paymentMethod.toLowerCase(),
      paymentReference: paymentMethod === 'Tunai' ? null : paymentReference.trim() || null,
      manualDiscountAmount: manualDiscount,
      roundingAmount,
      discountApproval: manualDiscount > 0 ? discountApproval : null,
      cashReceived: actualCash,
      expectedTotal: total,
      items: cartItems.map((item) => ({
        productId: item.productId,
        unitId: item.unitId || null,
        quantity: item.quantity,
        sellingPrice: item.sellingPrice,
      })),
    };
    const payloadKey = JSON.stringify(payload);
    if (pendingCheckoutRef.current?.payloadKey !== payloadKey) {
      pendingCheckoutRef.current = { id: uuidv4(), payloadKey };
    }
    const txRef = pendingCheckoutRef.current.id;

    payingRef.current = true;
    setIsPaying(true);
    let saved: CheckoutResponse | null = null;
    try {
      const res = await apiFetch('/api/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: txRef, ...payload }),
      });
      const json = await res.json().catch(() => ({})) as Partial<CheckoutResponse> & { error?: string; code?: string };
      if (!res.ok || !json.receiptNumber || typeof json.totalAmount !== 'number') {
        if (res.status >= 400 && res.status < 500) pendingCheckoutRef.current = null;
        if (json.code === 'PRICE_CHANGED' || json.code === 'TOTAL_MISMATCH' || json.code === 'INSUFFICIENT_STOCK') {
          await refetchCatalog();
          toast.error(`${json.error ?? 'Data transaksi berubah'} Katalog sudah dimuat ulang — periksa keranjang.`);
        } else {
          toast.error(json.error || 'Transaksi gagal disimpan. Keranjang tidak diubah — coba lagi.');
        }
        return;
      }
      pendingCheckoutRef.current = null;
      saved = json as CheckoutResponse;
    } catch (err) {
      console.error('Failed to submit transaction:', err);
      toast.error('Transaksi gagal disimpan. Keranjang tidak diubah — coba lagi.');
      return;
    } finally {
      payingRef.current = false;
      setIsPaying(false);
    }

    const savedTotal = saved.totalAmount;
    const savedCash = saved.cashReceived;
    const savedChange = saved.change;
    const savedDate = saved.transactionDate ? new Date(saved.transactionDate) : new Date();
    const receiptData = {
      storeName,
      branchName,
      receiptRef: saved.receiptNumber,
      transactionDate: savedDate,
      items: cartItems.map(i => ({
        name: i.name,
        quantity: i.quantity,
        unitCode: i.unitCode,
        sellingPrice: i.sellingPrice,
      })),
      subtotal,
      discount: saved.discountAmount,
      rounding: saved.roundingAmount,
      total: savedTotal,
      paymentMethod,
      paymentReference: paymentMethod === 'Tunai' ? null : paymentReference.trim() || null,
      cashReceived: savedCash,
      change: savedChange,
    };
    printReceipt(receiptData).catch(() => {
      toast.warning('Struk gagal dicetak — gunakan Riwayat struk untuk cetak ulang.');
    });

    setCartSnapshot([...cartItems.map(i => ({
      sku: i.sku, name: i.name, price: i.sellingPrice, unitCode: i.unitCode, batch: '—', days: 0, stock: 0, qty: i.quantity
    }))]);
    setLastTransaction({ total: savedTotal, method: paymentMethod, cash: savedCash, change: savedChange, ref: saved.id, receiptNumber: saved.receiptNumber });
    setShowReceiptDialog(true);
    storeClearCart();
    setCustomerId('');
    setCashReceived(0);
    setManualDiscountInput('');
    setDiscountApproval(null);
    setDiscountApprover('');
    setPaymentReference('');
    setRoundingEnabled(false);
    void refetchCatalog();
    void refetchTransactions();
    notifyInventoryChanged();
  }, [cartItems, paymentMethod, cashReceived, subtotal, discountApproval, manualDiscount, roundingAmount, total, storeClearCart, selectedCustomer?.id, branchName, storeName, printReceipt, paymentReference, refetchCatalog, refetchTransactions]);

  const fetchCashSummary = useCallback(async () => {
    try {
      const res = await apiFetch('/api/reports/shift/open');
      if (!res.ok) return;
      const json = await res.json();
      setCashSummary(json);
    } catch {
      // ignore — dialog remains usable for manual close
    }
  }, []);

  const approveManualDiscount = async () => {
    if (!/^\d{4,6}$/.test(discountPin)) {
      setDiscountError('PIN harus 4–6 digit angka.');
      return;
    }
    setIsApprovingDiscount(true);
    setDiscountError('');
    try {
      const res = await apiFetch('/api/auth/verify-admin-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: discountPin }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.approvalToken) {
        setDiscountError(json.error || 'PIN admin salah.');
        return;
      }
      setDiscountApproval(json.approvalToken);
      setDiscountApprover(json.approverName || 'Admin');
      setShowDiscountDialog(false);
      setDiscountPin('');
      toast.success(`Diskon manual disetujui ${json.approverName || 'admin'}.`);
    } catch {
      setDiscountError('Gagal memverifikasi PIN admin.');
    } finally {
      setIsApprovingDiscount(false);
    }
  };

  const submitCashEntry = async (type: 'opening' | 'in' | 'out', amount: number, note?: string) => {
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Jumlah kas harus lebih dari 0.');
      return;
    }
    setSavingCash(true);
    try {
      const res = await apiFetch('/api/reports/shift/cash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, amount, note }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan kas laci');
      toast.success(type === 'opening' ? 'Kas awal disimpan.' : type === 'in' ? 'Kas masuk dicatat.' : 'Kas keluar dicatat.');
      if (type === 'opening') setOpeningCashInput('');
      else { setCashMoveAmount(''); setCashMoveNote(''); }
      await fetchCashSummary();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan kas laci');
    } finally {
      setSavingCash(false);
    }
  };

  const openReceiptHistory = async () => {
    await refetchTransactions();
    setShowReceiptHistory(true);
  };

  const reprintReceipt = (row: RecentSale) => {
    const subtotalValue = row.items.reduce((sum, item) => sum + item.quantity * item.sellingPrice, 0);
    printReceipt({
      storeName,
      branchName,
      receiptRef: row.receiptNumber,
      transactionDate: new Date(row.transactionDate),
      items: row.items,
      subtotal: subtotalValue,
      discount: row.discountAmount,
      rounding: row.roundingAmount,
      total: row.totalAmount,
      paymentMethod: row.paymentMethod,
      paymentReference: row.paymentReference,
      cashReceived: row.cashReceived,
      change: Math.max(0, row.cashReceived - row.totalAmount),
    }).then(() => toast.success('Struk dicetak ulang.')).catch(() => toast.error('Gagal mencetak struk.'));
  };

  const shiftVariance = cashSummary
    ? (Number(shiftCash) || 0) - cashSummary.expectedCash
    : 0;

  const handleCloseShift = async () => {
    const cash = Number(shiftCash);
    if (!Number.isFinite(cash) || cash < 0 || shiftCash === '') {
      toast.error('Masukkan jumlah kas fisik.');
      return;
    }
    setIsClosingShift(true);
    try {
      const res = await apiFetch('/api/reports/shift/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cashAmount: cash, note: shiftNote }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Gagal menutup shift');
      toast.success(
        json.status === 'ok'
          ? 'Shift ditutup. Kas sesuai.'
          : `Shift ditutup. Selisih ${formatIDR(json.variance)} perlu ditinjau.`,
      );
      setShowShiftDialog(false);
      setShiftCash('');
      setShiftNote('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menutup shift');
    } finally {
      setIsClosingShift(false);
    }
  };

  // Keyboard shortcuts: F4 = Hold, F9 = Pay
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        document.querySelector(
          '[role="dialog"][aria-modal="true"]:not(#nav-drawer), [role="alertdialog"][aria-modal="true"]',
        )
      ) {
        return;
      }
      const tag = (e.target as HTMLElement).tagName;
      if (e.key === 'F4') {
        e.preventDefault();
        holdTransaction();
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        processPayment();
        return;
      }
      // Don't fire shortcuts while typing in inputs/textarea/select.
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [holdTransaction, processPayment]);

  // Focus management: clear-confirm dialog
  useEffect(() => {
    if (showClearConfirm) clearConfirmBtnRef.current?.focus();
  }, [showClearConfirm]);

  // Focus management: restore-confirm dialog
  useEffect(() => {
    if (pendingRestoreId) restoreConfirmBtnRef.current?.focus();
  }, [pendingRestoreId]);

  const setQuickCash = (amount: number | 'exact') => {
    if (amount === 'exact') {
      setCashReceived(total);
    } else {
      setCashReceived(amount);
    }
  };

  const getStockChip = (product: Product) => {
    if (product.blocked) {
      return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-[#fbe8e5] text-[#a52b22]">Batch kedaluwarsa</span>;
    }
    if (product.stock <= 10) {
      return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-[#fdf0da] text-[#8a5300]">Stok {product.stock}</span>;
    }
    return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-[#e3f4e9] text-[#136b3f]">Stok {product.stock}</span>;
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_minmax(360px,420px)] gap-6 items-start">
      {/* Status Bar */}
      <div role="region" aria-label="Status shift kasir" className="col-span-full bg-white border border-[#e2e6ec] rounded-[14px] p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="m-0 text-[15px] font-semibold">Shift kasir · {userName}</h2>
            <p className="m-0 mt-1 text-xs text-[#5a6675]">{userName} · {branchName} · Buka {shiftStart} · {todayCount} transaksi</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => { setShowShiftDialog(true); void fetchCashSummary(); }}
              className="px-3 py-1.5 text-xs font-semibold rounded-[8px] border border-[#cbd2dc] bg-white text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] cursor-pointer"
            >
              Tutup shift
            </button>
            <button
              type="button"
              onClick={() => { setShowCashDialog(true); void fetchCashSummary(); }}
              className="px-3 py-1.5 text-xs font-semibold rounded-[8px] border border-[#cbd2dc] bg-white text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] cursor-pointer"
            >
              Kas laci
            </button>
            <button
              type="button"
              onClick={() => void openReceiptHistory()}
              className="px-3 py-1.5 text-xs font-semibold rounded-[8px] border border-[#cbd2dc] bg-white text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] cursor-pointer"
            >
              Riwayat struk
            </button>
            {/* Printer connect button — hidden if WebUSB not supported */}
            {printerSupported ? (
              <>
                {printerConnected ? (
                  <span
                    role="status"
                    aria-label="Printer terhubung"
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[8px] border border-[#7cc49b] bg-[#e3f4e9] text-[#136b3f]"
                  >
                    <span className="w-2 h-2 rounded-full bg-[#136b3f]" aria-hidden="true" />
                    <Printer className="w-3.5 h-3.5" />
                    Printer terhubung
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void connectPrinter()}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[8px] border transition-colors cursor-pointer bg-white border-[#cbd2dc] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f]"
                    aria-label="Hubungkan printer"
                  >
                    <span className="w-2 h-2 rounded-full bg-[#8a94a3]" aria-hidden="true" />
                    <Printer className="w-3.5 h-3.5" />
                    Hubungkan Printer
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPrinterDialog(true)}
                  className="px-2 py-1.5 text-xs font-semibold rounded-[8px] border border-[#cbd2dc] bg-white text-[#5a6675] hover:border-[#0f6d5f] cursor-pointer"
                  aria-label="Pengaturan printer"
                >
                  ⚙
                </button>
              </>
            ) : (
              /* Fallback icon when WebUSB not supported */
              <span title="Cetak via dialog browser" className="flex items-center gap-1 px-2 py-1 text-xs text-[#5a6675]">
                <Printer className="w-3.5 h-3.5" />
                Cetak browser
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Catalog Panel */}
      <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
        <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
          <h2 className="m-0 text-[15px] font-semibold">Pindai & pilih barang</h2>
          <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#e3f4e9] text-[#136b3f]">Scanner siap</span>
        </div>
        <div className="p-4 lg:p-5 space-y-4">
          {catalogError && (
            <div role="alert" className="flex items-center justify-between gap-3 p-3 rounded-[10px] bg-[#fbe8e5] text-[#a52b22] text-sm">
              <span>{catalogError}</span>
              <button
                type="button"
                onClick={() => void refetchCatalog()}
                className="flex-none px-3 py-1.5 text-xs font-semibold rounded-[8px] border border-[#a52b22] hover:bg-white/60 cursor-pointer"
              >
                Coba lagi
              </button>
            </div>
          )}
          {catalogLoading && products.length === 0 && (
            <p className="m-0 text-sm text-[#5a6675]">Memuat katalog…</p>
          )}
          {/* Scan Input */}
          <div>
            {/* P0-B: scan-shake wrapper */}
            <div
              className={cn('relative', shaking && 'scan-shake')}
              onAnimationEnd={() => setShaking(false)}
            >
              <ScanBarcode className="absolute left-3 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[#8a94a3]" />
              <input
                ref={scanInputRef}
                type="search"
                data-scan-input="true"
                value={scanInput}
                onChange={(e) => { setScanInput(e.target.value); setScanError(''); }}
                onKeyDown={handleScanKeyDown}
                placeholder="Pindai barcode atau ketik nama barang…"
                className="w-full min-h-[48px] pl-10 pr-3 text-[15px] border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]"
              />
            </div>
          </div>
          <p className="text-xs text-[#5a6675]">Scanner fisik otomatis mengisi kolom ini. Tekan Enter untuk menambah barang.</p>
          {/* P0-B: Scan error alert */}
          {scanError && (
            <div role="alert" className="flex gap-2 items-start p-3 rounded-[10px] bg-[#fbe8e5] text-[#a52b22] text-sm">
              <AlertCircle className="w-4 h-4 flex-none mt-0.5" />
              <span className="flex-1">{scanError}</span>
              <button
                type="button"
                onClick={() => setScanError('')}
                className="flex-none text-[#a52b22] hover:opacity-70 cursor-pointer"
                aria-label="Tutup pesan error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {/* Suggestions */}
          {suggestions.length > 0 && (
            <ul className="mt-3 grid gap-1 list-none m-0 p-0">
              {suggestions.map((item) => (
                <li key={item.sku}>
                  <button
                    type="button"
                    disabled={item.blocked}
                    onClick={() => {
                      if (item.blocked) {
                        setExpiryBlockedMessage('Produk tidak dapat dijual — batch kedaluwarsa atau diblokir.');
                        return;
                      }
                      void addWithExpiryCheck(item);
                      setScanInput('');                      scheduleScanFocus(0);
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 border border-transparent rounded-[10px] bg-[#f7f8fa] text-left cursor-pointer hover:border-[#0f6d5f] hover:bg-[#e2f2ee] disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <span>
                      {/* D-C: text-sm for name, text-xs for SKU */}
                      <span className="text-sm font-medium">{item.name}</span>
                      {' '}
                      <span className="font-mono text-xs text-[#5a6675]">{item.sku}</span>
                    </span>
                    <span className="text-sm tabular-nums">{formatIDR(item.price)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {scanInput.length >= 2 && suggestions.length === 0 && !scanError && (
            <div className="mt-3 flex gap-2 p-3 rounded-[10px] bg-[#e8eef7] text-[#12507f] text-xs">
              <span>Barcode belum terdaftar. Tekan Enter untuk menambah barang cepat dengan harga manual.</span>
            </div>
          )}

          {/* Product Grid */}
          <div>
            <h3 className="m-0 mb-3 text-xs uppercase tracking-wider text-[#5a6675]">Produk cepat</h3>
            <ul className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 list-none m-0 p-0">
              {visibleProducts.map((product) => (
                <li key={product.sku}>
                  <button
                    type="button"
                    onClick={() => { void addWithExpiryCheck(product); scheduleScanFocus(0); }}
                    disabled={product.blocked}
                    className={cn(
                      'w-full h-full grid gap-2 content-start p-3 text-left border rounded-[10px] transition-all cursor-pointer',
                      product.blocked
                        ? 'bg-[#fbe8e5] border-[#e8b4ae] cursor-not-allowed' /* danger-soft border */
                        : product.days <= 7
                          ? 'bg-[#fdf9ec] border-[#f3d88a] hover:border-[#8a5300] hover:-translate-y-0.5'
                          : 'bg-white border-[#e2e6ec] hover:border-[#0f6d5f] hover:-translate-y-0.5'
                    )}
                  >
                    {/* D-C: text-sm for product name */}
                    <span className="text-sm font-semibold leading-snug">{product.name}</span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-[#5a6675]">
                      {getStockChip(product)}
                      {!product.blocked && (
                        <span className={cn(
                          'text-xs',
                          product.days <= 7 ? 'text-[#8a5300] font-medium' : 'text-[#5a6675]'
                        )}>
                          {product.days <= 7 ? `⚠ Exp ${product.days} hari` : `Batch ${product.batch} · ${product.days} hari`}
                        </span>
                      )}
                    </span>
                    <span className="text-[15px] font-bold tabular-nums">{formatIDR(product.price)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Cart Panel */}
      <aside className="sticky top-[96px] grid gap-3 max-h-[calc(100dvh-120px)] overflow-y-auto">
        {/* Cart Items */}
        <div className="bg-white border border-[#e2e6ec] rounded-[14px] overflow-hidden">
          <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
            <h2 className="m-0 text-[15px] font-semibold">
              {/* D-B: tabular-nums on cart item count */}
              Keranjang · <span className="tabular-nums">{cart.length}</span> baris
            </h2>
            <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#e8eef7] text-[#12507f]">FEFO otomatis</span>
          </div>
          <div className="px-4 lg:px-5 py-3 border-b border-[#e2e6ec] grid gap-1">
            <label htmlFor="pos-customer" className="text-xs font-medium text-[#5a6675]">Pelanggan</label>
            <AsyncSearchableSelect<{ id: string; name: string }>
              id="pos-customer"
              endpoint="/api/customers"
              searchParam="q"
              pageSizeParam="pageSize"
              extraQuery="sort=name"
              value={customerId || WALK_IN_CUSTOMER}
              onValueChange={(value) => changeCustomer(value === WALK_IN_CUSTOMER ? '' : value)}
              leadingOptions={[{ value: WALK_IN_CUSTOMER, label: 'Umum (tanpa pelanggan)' }]}
              mapOption={(c) => ({ value: c.id, label: c.name })}
              searchPlaceholder="Cari nama pelanggan…"
              emptyMessage="Pelanggan tidak ditemukan."
            />
            {selectedGroup && (
              <p className="m-0 text-[11px] text-[#5a6675]">
                Level harga {selectedGroup.priceLevel} · {selectedGroup.name}
              </p>
            )}
          </div>
          <div className="p-4 lg:p-5 pb-3">
            {cart.length === 0 ? (
              <p className="p-5 text-center text-sm text-[#5a6675] border border-dashed border-[#cbd2dc] rounded-[10px]">
                Keranjang kosong. Pindai barcode atau pilih produk cepat.
              </p>
            ) : (
              <ul className="grid gap-2 list-none m-0 p-0 max-h-[300px] overflow-y-auto">
                {cart.map((item) => {
                  const key = cartKey(item.productId, item.unitId);
                  const product = products.find((p) => p.id === item.productId);
                  const unitOptions = product
                    ? unitOptionsFor(item.productId, product.baseUnitId)
                    : [];
                  return (
                  <li key={key} className="grid grid-cols-[1fr_auto] gap-2 p-3 border border-[#e2e6ec] rounded-[10px] bg-[#f7f8fa]">
                    <div>
                      {/* D-C: text-sm for cart item name */}
                      <p className="m-0 text-sm font-semibold">{item.name}</p>
                      <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                        FEFO{item.unitCode ? ` · ${item.unitCode}` : ''} · @ {formatIDR(item.sellingPrice)}
                      </p>
                    </div>
                    <p className="m-0 text-sm tabular-nums whitespace-nowrap">{formatIDR(item.sellingPrice * item.quantity)}</p>
                    <div className="col-span-2 flex items-center flex-wrap gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateQty(key, -1)}
                          aria-label={`Kurangi jumlah ${item.name}`}
                          className="w-8 h-8 grid place-items-center border border-[#cbd2dc] rounded-[6px] bg-white cursor-pointer hover:border-[#0f6d5f] transition-colors"
                        >
                          −
                        </button>

                        {/* key resets the uncontrolled input when stepper buttons change qty */}
                        <input
                          key={item.quantity}
                          type="number"
                          inputMode="numeric"
                          min={1}
                          defaultValue={item.quantity}
                          onFocus={(e) => e.target.select()}
                          onBlur={(e) => {
                            const v = parseInt(e.target.value, 10);
                            setLineQty(key, v > 0 ? v : 1);
                            scheduleScanFocus(0);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const v = parseInt((e.target as HTMLInputElement).value, 10);
                              setLineQty(key, v > 0 ? v : 1);
                              scheduleScanFocus(0);
                            }
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              scheduleScanFocus(0);
                            }
                          }}
                          aria-label={`Jumlah ${item.name}`}
                          className="w-14 h-8 text-center text-sm tabular-nums border border-[#cbd2dc] rounded-[6px] bg-white focus:outline-none focus:border-[#0f6d5f] focus:ring-2 focus:ring-[#0f6d5f]/20"
                        />

                        <button
                          type="button"
                          onClick={() => updateQty(key, 1)}
                          aria-label={`Tambah jumlah ${item.name}`}
                          className="w-8 h-8 grid place-items-center border border-[#cbd2dc] rounded-[6px] bg-white cursor-pointer hover:border-[#0f6d5f] transition-colors"
                        >
                          +
                        </button>
                      </div>
                      {unitOptions.length > 1 && (
                        <Select
                          value={item.unitId}
                          onValueChange={(value) => changeLineUnit(item, value)}
                        >
                          <SelectTrigger
                            aria-label={`Satuan ${item.name}`}
                            className="h-8 min-h-0 w-auto gap-1 rounded-[6px] px-2 text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {unitOptions.map((u) => (
                              <SelectItem key={u.unitId} value={u.unitId}>
                                {u.unitCode || 'Satuan'}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      <button
                        type="button"
                        onClick={() => handleVoidRequest(key)}
                        className="ml-auto px-2 py-1 text-xs font-medium text-[#a52b22] hover:bg-[#fbe8e5] rounded-[6px] cursor-pointer"
                      >
                        Hapus
                      </button>
                    </div>
                  </li>
                  );
                })}
              </ul>
            )}
          </div>
          {/* Totals */}
          <dl className="grid gap-2 p-4 lg:p-5 border-t border-[#e2e6ec]">
            <div className="flex items-baseline justify-between text-sm text-[#5a6675]">
              <dt>Subtotal</dt>
              <dd className="tabular-nums">{formatIDR(subtotal)}</dd>
            </div>
            {/* P2-D: hide discount row when zero */}
            {discount > 0 && (
              <div className="flex items-baseline justify-between text-sm text-[#5a6675]">
                <dt>Diskon member{discountPercent > 0 ? ` (${discountPercent}%)` : ''}</dt>
                <dd className="tabular-nums">−{formatIDR(discount)}</dd>
              </div>
            )}
            <div className="grid gap-1.5">
              <label htmlFor="manual-discount" className="text-xs font-medium text-[#5a6675]">Diskon manual (Rp)</label>
              <div className="flex items-center gap-2">
                <NumericFormat
                  id="manual-discount"
                  value={manualDiscountInput}
                  onValueChange={({ value }) => {
                    setManualDiscountInput(value);
                    setDiscountApproval(null);
                    setDiscountApprover('');
                  }}
                  thousandSeparator="."
                  decimalSeparator=","
                  prefix="Rp"
                  allowNegative={false}
                  placeholder="Rp0"
                  inputMode="numeric"
                  className="min-h-[40px] w-full px-3 text-sm tabular-nums border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]"
                />
                {manualDiscount > 0 && (
                  discountApproval ? (
                    <span className="text-xs font-medium text-[#136b3f] whitespace-nowrap">✓ {discountApprover}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { setShowDiscountDialog(true); setDiscountPin(''); setDiscountError(''); }}
                      className="min-h-[40px] px-3 text-xs font-semibold rounded-[10px] border border-[#0f6d5f] text-[#0f6d5f] hover:bg-[#e2f2ee] cursor-pointer whitespace-nowrap"
                    >
                      Otorisasi
                    </button>
                  )
                )}
              </div>
              {manualDiscount > 0 && !discountApproval && (
                <span className="text-[11px] text-[#8a5300]">Diskon manual butuh PIN admin sebelum pembayaran.</span>
              )}
            </div>
            {manualDiscount > 0 && (
              <div className="flex items-baseline justify-between text-sm text-[#5a6675]">
                <dt>Diskon manual</dt>
                <dd className="tabular-nums">−{formatIDR(manualDiscount)}</dd>
              </div>
            )}
            <label className="flex items-center gap-2 text-xs text-[#5a6675] cursor-pointer">
              <input
                type="checkbox"
                checked={roundingEnabled}
                onChange={(e) => setRoundingEnabled(e.target.checked)}
                className="h-4 w-4 accent-[#0f6d5f]"
              />
              Bulatkan total ke Rp100 terdekat
            </label>
            {roundingEnabled && roundingAmount !== 0 && (
              <div className="flex items-baseline justify-between text-sm text-[#5a6675]">
                <dt>Pembulatan</dt>
                <dd className="tabular-nums">{roundingAmount > 0 ? '+' : '−'}{formatIDR(Math.abs(roundingAmount))}</dd>
              </div>
            )}
            {/* P3: 20px/700, A11y-B: aria-live on total */}
            <div className="flex items-baseline justify-between text-[20px] font-bold text-[#182230]">
              <dt>Total</dt>
              <dd className="tabular-nums" aria-live="polite" aria-atomic="true">{formatIDR(total)}</dd>
            </div>
          </dl>
        </div>

        {/* Payment */}
        <div className="bg-white border border-[#e2e6ec] rounded-[14px]">
          <div className="p-4 lg:p-5 grid gap-3">
            <h2 className="m-0 text-[15px] font-semibold">Pembayaran</h2>
            {/* Payment Methods */}
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Metode pembayaran">
              {(['Tunai', 'QRIS', 'Kartu'] as PaymentMethod[]).map((method) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentMethod(method)}
                  aria-pressed={paymentMethod === method}
                  className={cn(
                    'grid gap-0.5 justify-items-center min-h-[60px] p-2 border rounded-[10px] text-xs cursor-pointer',
                    paymentMethod === method
                      ? 'border-[#0f6d5f] bg-[#e2f2ee] text-[#0b564a] font-semibold'
                      : 'border-[#cbd2dc] bg-white text-inherit'
                  )}
                >
                  {method === 'Tunai' && <Banknote className="w-5 h-5" />}
                  {method === 'QRIS' && <QrCode className="w-5 h-5" />}
                  {method === 'Kartu' && <CreditCard className="w-5 h-5" />}
                  {method}
                </button>
              ))}
            </div>

            {paymentMethod !== 'Tunai' && (
              <div className="grid gap-1">
                <label htmlFor="payment-reference" className="text-xs font-medium text-[#5a6675]">
                  Nomor referensi {paymentMethod}
                </label>
                <input
                  id="payment-reference"
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value.slice(0, 100))}
                  placeholder="mis. nomor approval / referensi"
                  className="min-h-[44px] w-full px-3 text-[15px] border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]"
                />
              </div>
            )}

            {/* Cash Input */}
            {paymentMethod === 'Tunai' && (
              <>
                <div className="grid gap-1">
                  <label htmlFor="cash" className="text-xs font-medium text-[#5a6675]">Uang diterima</label>
                  {/* P2-B: NumericFormat with Rp prefix + Indonesian thousand separator */}
                  <NumericFormat
                    id="cash"
                    value={cashReceived || ''}
                    onValueChange={({ floatValue }) => setCashReceived(floatValue ?? 0)}
                    thousandSeparator="."
                    decimalSeparator=","
                    prefix="Rp"
                    allowNegative={false}
                    placeholder="Rp0"
                    inputMode="numeric"
                    className="min-h-[44px] w-full px-3 text-[15px] tabular-nums border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]"
                  />
                </div>
                {/* P0-A: shortfall warning */}
                {paymentMethod === 'Tunai' && cashReceived > 0 && cashReceived < total && (
                  <div className="text-sm text-[#a52b22] bg-[#fbe8e5] px-3 py-2 rounded-[10px]">
                    Uang kurang {formatIDR(total - cashReceived)}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {[50000, 100000].map((amount) => (
                    <button
                      key={amount}
                      type="button"
                      onClick={() => setQuickCash(amount)}
                      className="min-h-9 px-2.5 text-xs border border-[#cbd2dc] rounded-full bg-white hover:border-[#0f6d5f] cursor-pointer"
                    >
                      {formatIDR(amount)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setQuickCash('exact')}
                    className="min-h-9 px-2.5 text-xs border border-[#cbd2dc] rounded-full bg-white hover:border-[#0f6d5f] cursor-pointer"
                  >
                    Uang pas
                  </button>
                </div>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-[#5a6675]">Kembalian</span>
                  {/* A11y-C: aria-live on kembalian */}
                  <strong className="tabular-nums text-[#182230] font-semibold" aria-live="polite" aria-atomic="true">{formatIDR(change)}</strong>
                </div>
              </>
            )}

            {/* Actions */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={holdTransaction}
                className="flex items-center justify-center gap-2 min-h-[48px] px-4 text-[15px] font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] cursor-pointer"
              >
                <Pause className="w-4 h-4" />
                Tahan
              </button>
              {/* P1-B: Kosongkan triggers confirmation */}
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                className="flex items-center justify-center gap-2 min-h-[48px] px-4 text-[15px] font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#a52b22] hover:text-[#a52b22] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Kosongkan
              </button>
            </div>
            {/* P1-A: Keyboard hints */}
            <div className="flex justify-between text-xs text-[#8a94a3] px-1">
              <span>F4 · Tahan</span>
              <span>F9 · Bayar</span>
            </div>
            {/* P0-A: disabled when underpayment */}
            <button
              type="button"
              onClick={processPayment}
              disabled={isPaying || cart.length === 0 || (manualDiscount > 0 && !discountApproval) || (paymentMethod === 'Tunai' && cashReceived < total)}
              className="flex items-center justify-center gap-2 min-h-[48px] w-full px-4 text-[15px] font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:bg-[#0b564a] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
            >
              <Check className="w-4 h-4" />
              Bayar & cetak struk
            </button>
          </div>
        </div>

        {/* P2-C: Held Transactions — only shown when non-empty */}
        {storeHeldTransactions.length > 0 && (
          <div className="bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
              <h2 className="m-0 text-[15px] font-semibold">Transaksi ditahan</h2>
              {/* D-B: tabular-nums on held count */}
              <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#e8eef7] text-[#12507f]"><span className="tabular-nums">{storeHeldTransactions.length}</span></span>
            </div>
            <div className="p-4 lg:p-5">
              <ul className="grid gap-2 list-none m-0 p-0">
                {storeHeldTransactions.map((held) => (
                  <li key={held.id} className="flex items-center justify-between gap-3 p-3 border border-[#e2e6ec] rounded-[10px] text-sm">
                    <div>
                      {/* D-B: tabular-nums on held total; D-C: text-sm for item count */}
                      <strong className="text-sm">{held.items.length} item</strong>
                      <span className="block text-xs text-[#5a6675]">
                        {new Date(held.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                        {' · '}
                        <span className="tabular-nums">{formatIDR(held.items.reduce((s, i) => s + i.quantity * i.sellingPrice, 0))}</span>
                      </span>
                    </div>
                    {/* P1-C: guard against active cart */}
                    <button
                      type="button"
                      onClick={() => restoreHeld(held)}
                      className="px-3 py-1.5 text-xs font-medium text-[#0f6d5f] border border-[#0f6d5f] rounded-[6px] hover:bg-[#e2f2ee] cursor-pointer"
                    >
                      Kembalikan
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </aside>

      {/* Void Dialog */}
      {showVoidDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          {/* A11y-E: role/aria on void dialog */}
          <div role="dialog" aria-modal="true" aria-labelledby="void-dialog-title" className="w-[min(440px,92vw)] bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-5 grid gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="void-dialog-title" className="m-0 text-lg font-bold">Otorisasi admin</h2>
                  <p className="m-0 mt-1 text-xs text-[#5a6675]">
                    Hapus <strong>item</strong> dari keranjang? Masukkan PIN admin 4–6 digit.
                  </p>
                </div>
              </div>
              <div className="grid gap-1">
                <label htmlFor="void-pin" className="text-xs font-medium text-[#5a6675]">PIN admin</label>
                <input
                  id="void-pin"
                  type="password"
                  value={voidPin}
                  onChange={(e) => { setVoidPin(e.target.value); setVoidError(false); }}
                  maxLength={6}
                  className="min-h-[44px] px-3 text-[22px] tabular-nums tracking-widest text-center border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]"
                />
              </div>
              {voidError && (
                <p className="text-xs font-medium text-[#a52b22]">PIN salah. Coba lagi atau minta admin memasukkan PIN.</p>
              )}
            </div>
            <div className="flex justify-end gap-2 p-4 lg:p-5 border-t border-[#e2e6ec] bg-[#f7f8fa]">
              <button
                type="button"
                onClick={() => { setShowVoidDialog(false); setVoidPin(''); setVoidError(false); }}
                className="min-h-[42px] px-4 text-sm font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] cursor-pointer"
              >
                Batal
              </button>
              {/* D-A: hover:opacity-90 instead of hardcoded hover bg; D-C: text-sm */}
              <button
                type="button"
                onClick={confirmVoid}
                disabled={isVoidVerifying}
                className="min-h-[42px] px-4 text-sm font-semibold text-white bg-[#a52b22] border border-[#a52b22] rounded-[10px] hover:opacity-90 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
              >
                {isVoidVerifying ? 'Memverifikasi…' : 'Hapus item'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Receipt Dialog */}
      {showReceiptDialog && lastTransaction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          {/* A11y-E: role/aria on receipt dialog */}
          <div role="dialog" aria-modal="true" aria-labelledby="receipt-dialog-title" className="w-[min(440px,92vw)] bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-5 grid gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="receipt-dialog-title" className="m-0 text-lg font-bold">Transaksi selesai</h2>
                  <p className="m-0 mt-1 text-xs text-[#5a6675]">Struk {lastTransaction.receiptNumber} · {userName}</p>
                </div>
                <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-[#e3f4e9] text-[#136b3f]">Tersimpan</span>
              </div>
              <ul className="grid gap-2 list-none m-0 p-0 text-sm">
                <li className="flex justify-between"><span>Total</span><strong className="tabular-nums">{formatIDR(lastTransaction.total)}</strong></li>
                <li className="flex justify-between"><span>{lastTransaction.method}</span><span className="tabular-nums">{formatIDR(lastTransaction.cash)}</span></li>
                {lastTransaction.method === 'Tunai' && (
                  <li className="flex justify-between"><span>Kembalian</span><span className="tabular-nums">{formatIDR(lastTransaction.change)}</span></li>
                )}
              </ul>
              {/* P1-D: itemized cart snapshot */}
              {cartSnapshot.length > 0 && (
                <ul className="max-h-[180px] overflow-y-auto border border-[#e2e6ec] rounded-[10px] divide-y divide-[#e2e6ec] list-none m-0 p-0">
                  {cartSnapshot.map((item, index) => (
                    <li key={`${item.sku}-${index}`} className="flex justify-between gap-3 px-3 py-2 text-sm">
                      <span>{item.name} ×{item.qty}{item.unitCode ? ` ${item.unitCode}` : ''}</span>
                      <span className="tabular-nums whitespace-nowrap" aria-label={`Harga: ${formatIDR(item.price * item.qty)}`}>
                        {formatIDR(item.price * item.qty)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex gap-2 p-3 rounded-[10px] bg-[#e8eef7] text-[#12507f] text-xs">
                <Printer className="w-4 h-4 flex-none" />
                <span>Struk diproses ke printer. Jika dialog cetak browser muncul, selesaikan pencetakan.</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 p-4 lg:p-5 border-t border-[#e2e6ec] bg-[#f7f8fa]">
              <button
                type="button"
                onClick={() => {
                  setShowReceiptDialog(false);
                  setLastTransaction(null);
                  // P1-A: refocus scan input on new transaction
                  scheduleScanFocus(50);
                }}
                className="min-h-[42px] px-4 text-sm font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:opacity-90 cursor-pointer"
              >
                Transaksi baru
              </button>
            </div>
          </div>
        </div>
      )}

      {/* P1-B: Clear cart confirmation dialog */}
      {showClearConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="dialog" aria-modal="true" aria-labelledby="clear-dialog-title" className="w-[min(400px,92vw)] bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-5 grid gap-2">
              <h2 id="clear-dialog-title" className="m-0 text-lg font-bold">Kosongkan keranjang?</h2>
              <p className="m-0 text-sm text-[#5a6675]">{cart.length} item akan dihapus. Tindakan ini tidak dapat dibatalkan.</p>
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-[#e2e6ec] bg-[#f7f8fa]">
              <button ref={clearConfirmBtnRef} onClick={() => setShowClearConfirm(false)} className="min-h-[42px] px-4 text-sm font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] cursor-pointer">Batal</button>
              <button onClick={() => { clearCart(); setShowClearConfirm(false); }} className="min-h-[42px] px-4 text-sm font-semibold text-white bg-[#a52b22] border border-[#a52b22] rounded-[10px] hover:opacity-90 cursor-pointer">Kosongkan</button>
            </div>
          </div>
        </div>
      )}

      {/* P1-C: Restore held transaction confirmation dialog */}
      {pendingRestoreId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="dialog" aria-modal="true" aria-labelledby="restore-dialog-title" className="w-[min(400px,92vw)] bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-5 grid gap-2">
              <h2 id="restore-dialog-title" className="m-0 text-lg font-bold">Ganti keranjang aktif?</h2>
              <p className="m-0 text-sm text-[#5a6675]">Keranjang aktif berisi {cart.length} item. Item ini akan digantikan dengan transaksi yang ditahan.</p>
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-[#e2e6ec] bg-[#f7f8fa]">
              <button ref={restoreConfirmBtnRef} onClick={() => setPendingRestoreId(null)} className="min-h-[42px] px-4 text-sm font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] cursor-pointer">Batal</button>
              <button
                onClick={() => {
                  storeRestoreTransaction(pendingRestoreId!);
                  setPendingRestoreId(null);
                }}
                className="min-h-[42px] px-4 text-sm font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:opacity-90 cursor-pointer"
              >
                Ganti keranjang
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Close shift dialog */}
      {showShiftDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="dialog" aria-modal="true" aria-labelledby="shift-dialog-title" className="w-[min(440px,92vw)] bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-5 grid gap-3">
              <h2 id="shift-dialog-title" className="m-0 text-lg font-bold">Tutup shift kasir</h2>
              <p className="m-0 text-xs text-[#5a6675]">
                Hitung uang tunai di laci, lalu masukkan jumlahnya. Sistem menghitung kas seharusnya dari transaksi tunai sejak tutup shift terakhir di perangkat ini.
              </p>
              {cashSummary && (
                <div className="rounded-[10px] bg-[#f7f8fa] border border-[#e2e6ec] p-3 text-xs text-[#5a6675] grid gap-1">
                  <div className="flex justify-between"><span>Kas awal</span><span className="tabular-nums">{formatIDR(cashSummary.openingCash)}</span></div>
                  <div className="flex justify-between"><span>Penjualan tunai</span><span className="tabular-nums">{formatIDR(cashSummary.cashSales)}</span></div>
                  {(cashSummary.paymentBreakdown?.qris ?? 0) > 0 && (
                    <div className="flex justify-between"><span>Pembayaran QRIS</span><span className="tabular-nums">{formatIDR(cashSummary.paymentBreakdown!.qris)}</span></div>
                  )}
                  {(cashSummary.paymentBreakdown?.kartu ?? 0) > 0 && (
                    <div className="flex justify-between"><span>Kartu debit/kredit</span><span className="tabular-nums">{formatIDR(cashSummary.paymentBreakdown!.kartu)}</span></div>
                  )}
                  <div className="flex justify-between"><span>Kas masuk / keluar</span><span className="tabular-nums">+{formatIDR(cashSummary.cashIn)} / −{formatIDR(cashSummary.cashOut)}</span></div>
                  <div className="flex justify-between font-semibold text-[#182230]"><span>Kas seharusnya</span><span className="tabular-nums">{formatIDR(cashSummary.expectedCash)}</span></div>
                </div>
              )}
              <div className="grid gap-1">
                <label htmlFor="shift-cash-pos" className="text-xs font-medium text-[#5a6675]">Kas fisik (Rp)</label>
                <input
                  id="shift-cash-pos"
                  type="number"
                  min={0}
                  step={1000}
                  value={shiftCash}
                  onChange={(e) => setShiftCash(e.target.value)}
                  placeholder="0"
                  className="min-h-[44px] px-3 text-[15px] tabular-nums border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]"
                />
              </div>
              <div className="grid gap-1">
                <label htmlFor="shift-note-pos" className="text-xs font-medium text-[#5a6675]">Catatan (opsional)</label>
                <textarea
                  id="shift-note-pos"
                  value={shiftNote}
                  onChange={(e) => setShiftNote(e.target.value)}
                  className="min-h-[70px] px-3 py-2 text-sm border border-[#cbd2dc] rounded-[10px] resize-y focus:outline-none focus:border-[#0f6d5f]"
                />
              </div>
              {cashSummary && shiftCash !== '' && (
                <div className="rounded-[10px] bg-[#f7f8fa] border border-[#e2e6ec] p-3 grid gap-1.5">
                  <div className="flex items-baseline justify-between text-sm font-semibold">
                    <span>Selisih</span>
                    <strong className={cn(
                      'tabular-nums',
                      shiftVariance === 0 ? 'text-[#136b3f]' : shiftVariance > 0 ? 'text-[#12507f]' : 'text-[#a52b22]',
                    )}>
                      {formatIDR(shiftVariance)}
                    </strong>
                  </div>
                  <p className={cn(
                    'm-0 text-xs font-medium',
                    shiftVariance === 0 ? 'text-[#136b3f]' :
                    Math.abs(shiftVariance) <= 10000 ? 'text-[#8a5300]' : 'text-[#a52b22]',
                  )}>
                    {shiftVariance === 0
                      ? 'Kas fisik sama dengan catatan sistem. Aman untuk ditutup.'
                      : Math.abs(shiftVariance) <= 10000
                        ? 'Selisih dalam batas toleransi Rp10.000. Tetap beri catatan bila perlu.'
                        : 'Selisih melebihi toleransi Rp10.000. Shift ditandai perlu ditinjau.'}
                  </p>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-[#e2e6ec] bg-[#f7f8fa]">
              <button
                type="button"
                onClick={() => setShowShiftDialog(false)}
                className="min-h-[42px] px-4 text-sm font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleCloseShift}
                disabled={isClosingShift || shiftCash === ''}
                className="min-h-[42px] px-4 text-sm font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:opacity-90 cursor-pointer disabled:opacity-55"
              >
                {isClosingShift ? 'Menutup…' : 'Tutup shift'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printer settings dialog */}
      {showPrinterDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="dialog" aria-modal="true" aria-labelledby="printer-dialog-title" className="w-[min(440px,92vw)] bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-5 grid gap-3">
              <h2 id="printer-dialog-title" className="m-0 text-lg font-bold">Pengaturan printer</h2>
              <p className="m-0 text-xs text-[#5a6675]">
                {printerSupported
                  ? printerConnected
                    ? `Terhubung: ${printerDeviceName ?? 'Printer USB'}`
                    : 'Printer belum terhubung. Gunakan browser Chromium dengan dukungan WebUSB; browser lain memakai dialog cetak.'
                  : 'Browser ini tidak mendukung WebUSB. Struk dicetak lewat dialog cetak browser.'}
              </p>
              <div className="grid gap-1">
                <label htmlFor="printer-paper" className="text-xs font-medium text-[#5a6675]">Lebar kertas</label>
                <Select
                  value={String(printerProfile.paperWidth)}
                  onValueChange={(value) =>
                    setPrinterProfile({ ...printerProfile, paperWidth: Number(value) === 80 ? 80 : 58 })
                  }
                >
                  <SelectTrigger id="printer-paper" className="min-h-[42px] text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="58">58 mm (32 karakter)</SelectItem>
                    <SelectItem value="80">80 mm (48 karakter)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1">
                <label htmlFor="printer-codepage" className="text-xs font-medium text-[#5a6675]">Code page</label>
                <Select
                  value={printerProfile.codepage}
                  onValueChange={(value) =>
                    setPrinterProfile({
                      ...printerProfile,
                      codepage: value === 'CP1252' ? 'CP1252' : 'CP437',
                    })
                  }
                >
                  <SelectTrigger id="printer-codepage" className="min-h-[42px] text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CP437">CP437 (default ESC/POS)</SelectItem>
                    <SelectItem value="CP1252">Windows-1252 (CP1252)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void testPrint(storeName, branchName)}
                  className="min-h-[40px] px-3 text-sm font-semibold rounded-[10px] border border-[#0f6d5f] text-[#0f6d5f] hover:bg-[#e2f2ee] cursor-pointer"
                >
                  Test print
                </button>
                {printerSupported && (
                  <button
                    type="button"
                    onClick={() => { setShowPrinterDialog(false); void connectPrinter(); }}
                    className="min-h-[40px] px-3 text-sm font-semibold rounded-[10px] border border-[#cbd2dc] text-[#5a6675] hover:border-[#0f6d5f] cursor-pointer"
                  >
                    {printerConnected ? 'Ganti printer' : 'Hubungkan printer'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void reconnectPrinter()}
                  className="min-h-[40px] px-3 text-sm font-semibold rounded-[10px] border border-[#cbd2dc] text-[#5a6675] hover:border-[#0f6d5f] cursor-pointer"
                >
                  Reconnect
                </button>
              </div>
            </div>
            <div className="flex justify-end p-4 border-t border-[#e2e6ec] bg-[#f7f8fa]">
              <button type="button" onClick={() => setShowPrinterDialog(false)} className="min-h-[42px] px-4 text-sm font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:opacity-90 cursor-pointer">Tutup</button>
            </div>
          </div>
        </div>
      )}

      {/* Manual discount admin approval dialog */}
      {showDiscountDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="dialog" aria-modal="true" aria-labelledby="discount-dialog-title" className="w-[min(440px,92vw)] bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-5 grid gap-3">
              <h2 id="discount-dialog-title" className="m-0 text-lg font-bold">Otorisasi diskon manual</h2>
              <p className="m-0 text-xs text-[#5a6675]">
                Diskon manual {formatIDR(manualDiscount)} memerlukan PIN admin/owner. Otorisasi berlaku 12 jam untuk perangkat ini.
              </p>
              <div className="grid gap-1">
                <label htmlFor="discount-pin" className="text-xs font-medium text-[#5a6675]">PIN admin</label>
                <input
                  id="discount-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={discountPin}
                  onChange={(e) => { setDiscountPin(e.target.value.replace(/\D/g, '').slice(0, 6)); setDiscountError(''); }}
                  className="min-h-[44px] px-3 text-center text-[22px] tabular-nums tracking-widest border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]"
                />
              </div>
              {discountError && <p className="m-0 text-xs font-medium text-[#a52b22]">{discountError}</p>}
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-[#e2e6ec] bg-[#f7f8fa]">
              <button type="button" onClick={() => setShowDiscountDialog(false)} className="min-h-[42px] px-4 text-sm font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] cursor-pointer">Batal</button>
              <button type="button" onClick={() => void approveManualDiscount()} disabled={isApprovingDiscount} className="min-h-[42px] px-4 text-sm font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:opacity-90 cursor-pointer disabled:opacity-55">
                {isApprovingDiscount ? 'Memverifikasi…' : 'Setujui diskon'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Receipt history */}
      {showReceiptHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="dialog" aria-modal="true" aria-labelledby="receipt-history-title" className="w-[min(520px,92vw)] max-h-[85vh] overflow-y-auto bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-5 grid gap-3">
              <h2 id="receipt-history-title" className="m-0 text-lg font-bold">Riwayat struk</h2>
              <p className="m-0 text-xs text-[#5a6675]">20 transaksi terakhir dari perangkat ini.</p>
              {recentSales.length === 0 ? (
                <p className="m-0 text-sm text-[#5a6675]">Belum ada transaksi.</p>
              ) : (
                <ul className="grid gap-2 list-none m-0 p-0">
                  {recentSales.map((row) => (
                    <li key={row.id} className="flex items-center justify-between gap-3 p-3 border border-[#e2e6ec] rounded-[10px]">
                      <div className="min-w-0">
                        <p className="m-0 text-sm font-semibold tabular-nums">{row.receiptNumber}</p>
                        <p className="m-0 text-xs text-[#5a6675]">
                          {new Date(row.transactionDate).toLocaleString('id-ID')} · {row.paymentMethod} · {row.items.length} item
                        </p>
                      </div>
                      <div className="flex items-center gap-2 flex-none">
                        <strong className="text-sm tabular-nums">{formatIDR(row.totalAmount)}</strong>
                        <button type="button" onClick={() => reprintReceipt(row)} className="px-3 py-1.5 text-xs font-medium text-[#0f6d5f] border border-[#0f6d5f] rounded-[6px] hover:bg-[#e2f2ee] cursor-pointer">Cetak ulang</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex justify-end p-4 border-t border-[#e2e6ec] bg-[#f7f8fa]">
              <button type="button" onClick={() => setShowReceiptHistory(false)} className="min-h-[42px] px-4 text-sm font-semibold text-white bg-[#0f6d5f] border border-[#0f6d5f] rounded-[10px] hover:opacity-90 cursor-pointer">Tutup</button>
            </div>
          </div>
        </div>
      )}

      {/* Cash drawer dialog */}
      {showCashDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="dialog" aria-modal="true" aria-labelledby="cash-dialog-title" className="w-[min(460px,92vw)] bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-5 grid gap-3">
              <h2 id="cash-dialog-title" className="m-0 text-lg font-bold">Kas laci</h2>
              {cashSummary ? (
                <div className="rounded-[10px] bg-[#f7f8fa] border border-[#e2e6ec] p-3 text-xs text-[#5a6675] grid gap-1">
                  <div className="flex justify-between"><span>Kas awal</span><span className="tabular-nums">{formatIDR(cashSummary.openingCash)}</span></div>
                  <div className="flex justify-between"><span>Penjualan tunai</span><span className="tabular-nums">{formatIDR(cashSummary.cashSales)}</span></div>
                  <div className="flex justify-between"><span>Kas masuk</span><span className="tabular-nums">{formatIDR(cashSummary.cashIn)}</span></div>
                  <div className="flex justify-between"><span>Kas keluar</span><span className="tabular-nums">{formatIDR(cashSummary.cashOut)}</span></div>
                  <div className="flex justify-between font-semibold text-[#182230]"><span>Kas seharusnya</span><span className="tabular-nums">{formatIDR(cashSummary.expectedCash)}</span></div>
                </div>
              ) : (
                <p className="m-0 text-xs text-[#5a6675]">Memuat ringkasan kas…</p>
              )}
              {(!cashSummary || cashSummary.openingCash === 0) && (
                <div className="grid gap-2 border-t border-[#e2e6ec] pt-3">
                  <label htmlFor="opening-cash" className="text-xs font-medium text-[#5a6675]">Kas awal shift (Rp)</label>
                  <div className="flex gap-2">
                    <input id="opening-cash" type="number" min={0} step={1000} value={openingCashInput} onChange={(e) => setOpeningCashInput(e.target.value)} placeholder="0" className="min-h-[42px] w-full px-3 text-sm tabular-nums border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]" />
                    <button type="button" disabled={savingCash} onClick={() => void submitCashEntry('opening', Number(openingCashInput))} className="min-h-[42px] px-3 text-sm font-semibold text-white bg-[#0f6d5f] rounded-[10px] hover:opacity-90 disabled:opacity-55 cursor-pointer whitespace-nowrap">Simpan kas awal</button>
                  </div>
                </div>
              )}
              <div className="grid gap-2 border-t border-[#e2e6ec] pt-3">
                <div className="flex gap-2">
                  <button type="button" onClick={() => setCashMoveType('in')} className={cn('flex-1 min-h-[36px] rounded-[8px] border text-xs font-semibold cursor-pointer', cashMoveType === 'in' ? 'border-[#0f6d5f] bg-[#e2f2ee] text-[#0b564a]' : 'border-[#cbd2dc] bg-white text-[#5a6675]')}>Kas masuk</button>
                  <button type="button" onClick={() => setCashMoveType('out')} className={cn('flex-1 min-h-[36px] rounded-[8px] border text-xs font-semibold cursor-pointer', cashMoveType === 'out' ? 'border-[#0f6d5f] bg-[#e2f2ee] text-[#0b564a]' : 'border-[#cbd2dc] bg-white text-[#5a6675]')}>Kas keluar</button>
                </div>
                <input type="number" min={0} step={1000} value={cashMoveAmount} onChange={(e) => setCashMoveAmount(e.target.value)} placeholder="Jumlah (Rp)" aria-label="Jumlah kas masuk atau keluar" className="min-h-[42px] px-3 text-sm tabular-nums border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]" />
                <input type="text" value={cashMoveNote} onChange={(e) => setCashMoveNote(e.target.value)} placeholder="Catatan (opsional)" aria-label="Catatan kas laci" className="min-h-[42px] px-3 text-sm border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]" />
                <button type="button" disabled={savingCash} onClick={() => void submitCashEntry(cashMoveType, Number(cashMoveAmount), cashMoveNote)} className="min-h-[42px] px-3 text-sm font-semibold text-white bg-[#0f6d5f] rounded-[10px] hover:opacity-90 disabled:opacity-55 cursor-pointer">Catat {cashMoveType === 'in' ? 'kas masuk' : 'kas keluar'}</button>
              </div>
            </div>
            <div className="flex justify-end p-4 border-t border-[#e2e6ec] bg-[#f7f8fa]">
              <button type="button" onClick={() => setShowCashDialog(false)} className="min-h-[42px] px-4 text-sm font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] cursor-pointer">Tutup</button>
            </div>
          </div>
        </div>
      )}

      {/* Req 6.3: Expiry blocked dialog — shown when all batches are expired/blocked */}
      {expiryBlockedMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,22,33,0.5)]">
          <div role="alertdialog" aria-modal="true" aria-labelledby="expiry-blocked-title" className="w-[min(440px,92vw)] bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="p-5 grid gap-3">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 flex-none text-[#a52b22] mt-0.5" />
                <div>
                  <h2 id="expiry-blocked-title" className="m-0 text-lg font-bold text-[#a52b22]">Produk tidak dapat dijual</h2>
                  <p className="m-0 mt-1 text-sm text-[#5a6675]">{expiryBlockedMessage}</p>
                </div>
              </div>
            </div>
            <div className="flex justify-end p-4 border-t border-[#e2e6ec] bg-[#f7f8fa]">
              <button
                type="button"
                onClick={() => { setExpiryBlockedMessage(null); scheduleScanFocus(50); }}
                className="min-h-[42px] px-4 text-sm font-semibold text-white bg-[#a52b22] border border-[#a52b22] rounded-[10px] hover:opacity-90 cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
