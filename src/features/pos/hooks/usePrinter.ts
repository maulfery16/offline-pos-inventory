'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  getPrinterState,
  requestPrinterDevice,
  connectPrinter,
  reconnectPrinter,
  subscribePrinter,
  sendBuffer,
  type PrinterState,
} from '@/features/pos/hardware/webusb';
import {
  buildReceipt,
  buildReceiptHtml,
  normalizePrinterProfile,
  type PrinterProfile,
  type ReceiptData,
} from '@/features/pos/hardware/receipt';

const PROFILE_KEY = 'printerProfile';

function loadProfile(): PrinterProfile {
  if (typeof window === 'undefined') return normalizePrinterProfile(null);
  try {
    return normalizePrinterProfile(JSON.parse(localStorage.getItem(PROFILE_KEY) ?? '{}'));
  } catch {
    return normalizePrinterProfile(null);
  }
}

export interface UsePrinterReturn {
  isConnected: boolean;
  isSupported: boolean;
  deviceName: string | null;
  profile: PrinterProfile;
  setProfile: (_profile: PrinterProfile) => void;
  connect: () => Promise<void>;
  reconnect: () => Promise<void>;
  testPrint: (_storeName?: string, _branchName?: string) => Promise<void>;
  print: (_data: ReceiptData) => Promise<void>;
}

/** Prints via a hidden iframe — used when WebUSB is unavailable or printer disconnected. */
function iframePrint(data: ReceiptData, profile: PrinterProfile): void {
  if (typeof document === 'undefined') return;
  const iframe = document.createElement('iframe');
  iframe.style.display = 'none';
  iframe.srcdoc = buildReceiptHtml(data, profile);
  iframe.onload = () => {
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) document.body.removeChild(iframe);
    }, 1000);
  };
  document.body.appendChild(iframe);
}

/**
 * Manages printer profile persistence, connection state, and receipt printing with WebUSB/iframe fallback.
 *
 * @returns Printer state and print/connect actions.
 */
export function usePrinter(): UsePrinterReturn {
  const [printerState, setPrinterState] = useState<PrinterState>(getPrinterState);
  const [profile, setProfileState] = useState<PrinterProfile>(() => loadProfile());

  useEffect(() => {
    const unsubscribe = subscribePrinter((next) => setPrinterState(next));
    void reconnectPrinter().then((connected) => {
      if (connected) setPrinterState(getPrinterState());
    });
    return unsubscribe;
  }, []);

  const setProfile = useCallback((next: PrinterProfile) => {
    const normalized = normalizePrinterProfile(next);
    setProfileState(normalized);
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage errors
    }
  }, []);

  const connect = async (): Promise<void> => {
    try {
      const device = await requestPrinterDevice();
      await connectPrinter(device);
      setPrinterState(getPrinterState());
      toast.success('Printer terhubung.');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') return;
      toast.error('Gagal menghubungkan printer. Periksa kabel/USB dan izin browser.');
    }
  };

  const reconnect = async (): Promise<void> => {
    const ok = await reconnectPrinter();
    setPrinterState(getPrinterState());
    if (!ok) toast.info('Printer belum terhubung. Klik Hubungkan Printer untuk memilih ulang.');
  };

  const print = async (data: ReceiptData): Promise<void> => {
    const { isConnected, isSupported } = getPrinterState();
    const currentProfile = loadProfile();

    if (!isConnected || !isSupported) {
      iframePrint(data, currentProfile);
      return;
    }

    try {
      const buffer = buildReceipt(data, currentProfile);
      await sendBuffer(buffer);
      setPrinterState(getPrinterState());
    } catch {
      toast.warning('Printer gagal mencetak — membuka dialog cetak browser sebagai cadangan.');
      setPrinterState(getPrinterState());
      iframePrint(data, currentProfile);
    }
  };

  const testPrint = async (storeName = 'Toko', branchName = 'Cabang'): Promise<void> => {
    const now = new Date();
    await print({
      storeName,
      branchName,
      receiptRef: 'TEST-PRINT',
      transactionDate: now,
      items: [
        { name: 'Contoh Produk Uji Cetak', quantity: 2, unitCode: 'PCS', sellingPrice: 15000 },
      ],
      subtotal: 30000,
      discount: 3000,
      rounding: 0,
      total: 27000,
      paymentMethod: 'Tunai',
      paymentReference: null,
      cashReceived: 50000,
      change: 23000,
    });
  };

  return {
    isConnected: printerState.isConnected,
    isSupported: printerState.isSupported,
    deviceName: printerState.deviceName,
    profile,
    setProfile,
    connect,
    reconnect,
    testPrint,
    print,
  };
}
