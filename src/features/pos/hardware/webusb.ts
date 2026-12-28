/**
 * WebUSB thermal printer singleton service.
 * All navigator.usb calls are guarded by isSupported.
 */

export interface PrinterState {
  isConnected: boolean;
  isSupported: boolean;
  device: USBDevice | null;
  deviceName: string | null;
  interfaceNumber: number | null;
  endpointNumber: number | null;
}

const listeners = new Set<(_state: PrinterState) => void>();
const DEVICE_KEY = 'printerDeviceKey';

const state: PrinterState = {
  isConnected: false,
  isSupported: typeof navigator !== 'undefined' && 'usb' in navigator,
  device: null,
  deviceName: null,
  interfaceNumber: null,
  endpointNumber: null,
};

function notify() {
  const snapshot = getPrinterState();
  for (const listener of listeners) listener(snapshot);
}

/**
 * Subscribes to printer connection state changes.
 *
 * @param listener - Callback invoked with the latest printer state.
 * @returns Unsubscribe function.
 */
export function subscribePrinter(listener: (_state: PrinterState) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

interface PrinterEndpoint {
  interfaceNumber: number;
  endpointNumber: number;
}

/** Finds the first interface that exposes a writable bulk-out endpoint. */
function findPrinterEndpoint(device: USBDevice): PrinterEndpoint | null {
  const interfaces = device.configuration?.interfaces ?? [];
  for (const iface of interfaces) {
    for (const alternate of iface.alternates ?? []) {
      const bulkOut = alternate.endpoints.find(
        (ep) => ep.direction === 'out' && ep.type === 'bulk',
      );
      if (bulkOut) {
        return {
          interfaceNumber: iface.interfaceNumber ?? 0,
          endpointNumber: bulkOut.endpointNumber,
        };
      }
    }
  }
  return null;
}

function rememberDevice(device: USBDevice) {
  try {
    localStorage.setItem(
      DEVICE_KEY,
      JSON.stringify({
        vendorId: device.vendorId,
        productId: device.productId,
        serialNumber: device.serialNumber ?? null,
        productName: device.productName ?? null,
      }),
    );
  } catch {
    // storage unavailable — reconnect will simply require the picker again
  }
}

function savedDeviceMatches(device: USBDevice): boolean {
  try {
    const raw = localStorage.getItem(DEVICE_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw) as {
      vendorId?: number;
      productId?: number;
      serialNumber?: string | null;
    };
    if (saved.vendorId !== device.vendorId || saved.productId !== device.productId) return false;
    if (saved.serialNumber && device.serialNumber && saved.serialNumber !== device.serialNumber) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

let disconnectListenerAttached = false;

/**
 * Prompts the browser device picker for USB printers (class 7 or vendor-specific).
 */
export async function requestPrinterDevice(): Promise<USBDevice> {
  if (!state.isSupported) {
    throw new Error('WebUSB tidak didukung di browser ini');
  }
  return navigator.usb.requestDevice({
    filters: [{ classCode: 7 }, { classCode: 255 }],
  });
}

/**
 * Opens the device, chooses an interface with a bulk-out endpoint, claims it,
 * and registers a single disconnect listener.
 */
export async function connectPrinter(device: USBDevice): Promise<void> {
  if (!state.isSupported) {
    throw new Error('WebUSB tidak didukung di browser ini');
  }
  if (state.device && state.device !== device) disconnectPrinter();

  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(1);

  const endpoint = findPrinterEndpoint(device);
  if (!endpoint) {
    throw new Error('Bulk-out endpoint tidak ditemukan pada printer');
  }
  // Alternate setting is used for interface selection in WebUSB; fall back to 0.
  const interfaceNumber = endpoint.interfaceNumber;
  try {
    await device.claimInterface(interfaceNumber);
  } catch {
    await device.claimInterface(0);
  }

  state.device = device;
  state.deviceName = device.productName ?? `USB ${device.vendorId.toString(16)}:${device.productId.toString(16)}`;
  state.interfaceNumber = interfaceNumber;
  state.endpointNumber = endpoint.endpointNumber;
  state.isConnected = true;
  rememberDevice(device);

  if (!disconnectListenerAttached) {
    disconnectListenerAttached = true;
    navigator.usb.addEventListener('disconnect', (event: USBConnectionEvent) => {
      if (event.device === state.device) disconnectPrinter();
    });
  }
  notify();
}

/**
 * Reconnects a previously granted printer after a page reload without a picker
 * (WebUSB keeps permission per origin via navigator.usb.getDevices()).
 */
export async function reconnectPrinter(): Promise<boolean> {
  if (!state.isSupported || state.isConnected) return state.isConnected;
  try {
    const devices = await navigator.usb.getDevices();
    const match = devices.find(savedDeviceMatches) ?? (devices.length === 1 ? devices[0] : null);
    if (!match) return false;
    await connectPrinter(match);
    return true;
  } catch {
    return false;
  }
}

/**
 * Releases the current WebUSB printer interface, closes the device, and clears connection state.
 *
 * @returns Resolves after cleanup attempts finish.
 */
export async function disconnectPrinter(): Promise<void> {
  if (!state.device) return;
  const device = state.device;
  const interfaceNumber = state.interfaceNumber ?? 0;

  state.device = null;
  state.deviceName = null;
  state.interfaceNumber = null;
  state.endpointNumber = null;
  state.isConnected = false;
  notify();

  try {
    await device.releaseInterface(interfaceNumber);
  } catch {
    // ignore: device may already be unplugged
  }
  try {
    await device.close();
  } catch {
    // ignore
  }
}

/**
 * Sends a raw ESC/POS buffer to the printer via the stored bulk-out endpoint.
 */
export async function sendBuffer(buffer: Uint8Array): Promise<void> {
  if (!state.isSupported) {
    throw new Error('WebUSB tidak didukung di browser ini');
  }
  if (!state.isConnected || !state.device) {
    throw new Error('Printer tidak terhubung');
  }
  const device = state.device;
  let endpointNumber = state.endpointNumber;
  let interfaceNumber = state.interfaceNumber;
  if (endpointNumber == null) {
    const endpoint = findPrinterEndpoint(device);
    if (!endpoint) throw new Error('Bulk-out endpoint tidak ditemukan pada printer');
    endpointNumber = endpoint.endpointNumber;
    interfaceNumber = endpoint.interfaceNumber;
    state.endpointNumber = endpointNumber;
    state.interfaceNumber = interfaceNumber;
  }
  void interfaceNumber;
  await device.transferOut(endpointNumber, buffer);
}

/**
 * Returns a snapshot of the current WebUSB printer state.
 *
 * @returns Copied printer state.
 */
export function getPrinterState(): PrinterState {
  return { ...state };
}
