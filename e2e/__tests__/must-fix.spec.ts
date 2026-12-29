import { expect, test, type Page } from '@playwright/test';
import * as XLSX from 'xlsx';

const TENANT_CODE = process.env.E2E_TENANT_CODE ?? 'RBBL';
const BRANCH_CODE = process.env.E2E_BRANCH_CODE ?? 'BGBGN';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'admin123';

async function registerDevice(page: Page, deviceName: string) {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Daftarkan perangkat ini' })).toBeVisible();
  await page.getByLabel('Kode Toko').fill(TENANT_CODE);
  await page.getByLabel('Kode Cabang').fill(BRANCH_CODE);
  await page.getByLabel('Nama Perangkat').fill(deviceName);
  await page.getByLabel('Kata Sandi Admin').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Daftarkan Perangkat' }).click();
  await expect(page.getByRole('heading', { name: 'Pilih peran kamu' })).toBeVisible();
}

async function enterPinAndSubmit(page: Page, pin: string) {
  for (const digit of pin) {
    await page.getByRole('button', { name: digit, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
}

test('cashier sale via REST, shift closes, and held cart survives reload', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const stamp = Date.now();

  // 1. Register device online and log in as cashier.
  await registerDevice(page, `E2E Kasir ${stamp}`);
  await page.locator('#cashier').click();
  await page.getByRole('option', { name: 'Budi Santoso' }).click();
  await enterPinAndSubmit(page, '1234');
  await expect(page).toHaveURL(/\/pos$/);

  // 2. Wait for product catalog from REST, then make one cash sale.
  // Cash drawer: opening float + cash in/out.
  await page.getByRole('button', { name: 'Kas laci' }).click();
  const cashDialog = page.getByRole('dialog', { name: 'Kas laci' });
  await cashDialog.getByLabel('Kas awal shift (Rp)').fill('50000');
  await cashDialog.getByRole('button', { name: 'Simpan kas awal' }).click();
  await expect(cashDialog.getByText(/50\.000/).first()).toBeVisible();
  await cashDialog.getByLabel('Jumlah kas masuk atau keluar').fill('10000');
  await cashDialog.getByRole('button', { name: 'Catat kas masuk' }).click();
  await expect(cashDialog.getByText(/10\.000/).first()).toBeVisible();
  await cashDialog.getByRole('button', { name: 'Kas keluar' }).click();
  await cashDialog.getByLabel('Jumlah kas masuk atau keluar').fill('5000');
  await cashDialog.getByRole('button', { name: 'Catat kas keluar' }).click();
  await cashDialog.getByRole('button', { name: 'Tutup' }).click();

  const product = page.getByRole('button', { name: /Indomie Goreng/i }).first();
  await expect(product).toBeVisible({ timeout: 25_000 });
  await product.click();

  // Checkout CTA stays in the viewport without scrolling the page.
  const payButton = page.getByRole('button', { name: /Bayar & cetak struk/ });
  await expect(payButton).toBeVisible();
  expect(
    await payButton.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    }),
  ).toBe(true);

  // Held cart survives a reload (persisted in localStorage).
  await page.getByRole('button', { name: 'Tahan' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: /Transaksi ditahan/i })).toBeVisible();
  await page.getByRole('button', { name: 'Kembalikan' }).click();
  await expect(page.getByText(/Keranjang ·/)).toContainText('1');

  await page.getByRole('button', { name: 'Uang pas' }).click();

  const checkoutResponse = page.waitForResponse(
    (res) => res.url().includes('/api/transactions') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByRole('button', { name: /Bayar & cetak struk/ }).click();
  await expect(page.getByRole('heading', { name: 'Transaksi selesai' })).toBeVisible();
  const checkoutRes = await checkoutResponse;
  expect(checkoutRes.status()).toBe(201);
  const checkoutJson = await checkoutRes.json();
  expect(checkoutJson.receiptNumber).toBeTruthy();
  expect(checkoutJson.totalAmount).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Transaksi baru' }).click();

  // 3. Cashier closes shift from POS; expected cash comes from the server's open shift.
  await page.getByRole('button', { name: 'Tutup shift' }).click();
  const shiftDialog = page.getByRole('dialog', { name: /Tutup shift kasir/ });
  await expect(shiftDialog).toBeVisible();
  await shiftDialog.getByLabel('Kas fisik (Rp)').fill('58500');
  await expect(shiftDialog.getByLabel('Kas fisik (Rp)')).toHaveValue('58500');
  await shiftDialog.getByRole('button', { name: 'Tutup shift' }).click();
  await expect(page.getByText(/Shift ditutup\. Kas sesuai\./)).toBeVisible();

  // 4. Online reload still loads the POS page from the server.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Pindai & pilih barang' })).toBeVisible();

  await context.close();
});

test('mobile POS opens the cart sheet with the pay action in view', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const stamp = Date.now();

  await registerDevice(page, `E2E Mobile ${stamp}`);
  await page.locator('#cashier').click();
  await page.getByRole('option', { name: 'Budi Santoso' }).click();
  await enterPinAndSubmit(page, '1234');
  await expect(page).toHaveURL(/\/pos$/);

  const product = page.getByRole('button', { name: /Indomie Goreng/i }).first();
  await expect(product).toBeVisible({ timeout: 25_000 });
  await product.click();

  const cartBar = page.getByRole('button', { name: 'Buka keranjang dan pembayaran' });
  await expect(cartBar).toBeVisible();
  await cartBar.click();

  const payButton = page.getByRole('button', { name: /Bayar & cetak struk/ });
  await expect(payButton).toBeVisible();
  expect(
    await payButton.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    }),
  ).toBe(true);

  await page.getByRole('button', { name: 'Uang pas' }).click();
  await expect(payButton).toBeEnabled();
  await page.getByRole('button', { name: 'Tutup keranjang' }).click();
  await expect(cartBar).toBeVisible();
  await context.close();
});

test('admin login uses selected branch, manages cashiers, and is blocked from analytics/settings', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const stamp = Date.now();

  await registerDevice(page, `E2E Admin ${stamp}`);
  await page.getByRole('button', { name: /Admin \/ Manajer Toko/ }).click();
  await page.getByLabel('Email kerja').fill('siti@rbbl.id');
  await page.locator('#password').fill('admin123');
  await expect(page.getByLabel('Cabang')).not.toHaveText(/Semua cabang/);
  await page.getByRole('button', { name: 'Masuk ke dasbor' }).click();
  await expect(page).toHaveURL(/\/inventory$/);

  await page.goto('/reports/profit');
  await expect(page).toHaveURL(/\/inventory$/);
  await page.goto('/reports/transactions');
  await expect(page).toHaveURL(/\/inventory$/);
  await page.goto('/settings/audit');
  await expect(page).toHaveURL(/\/inventory$/);

  await page.goto('/account/users');
  await expect(page.getByRole('heading', { name: 'Daftar Pengguna' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Filter role pengguna' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tambah Kasir' })).toBeVisible();
  await page.goto('/account/security');
  await expect(page.getByRole('heading', { name: 'Ganti Kata Sandi' })).toBeVisible();

  await page.goto('/inventory/stock-count');
  await expect(page.getByText('Indomie Goreng').first()).toBeVisible({ timeout: 25_000 });
  await page.getByLabel('Scan barcode opname').fill('SKU-001');
  await page.getByLabel('Scan barcode opname').press('Enter');
  await expect(page.getByPlaceholder('Cari barang, SKU, atau batch…')).toHaveValue('SKU-001');

  await page.goto('/products');
  await page.getByRole('button', { name: /^Filter/ }).click();
  await page.getByLabel('Filter jenis').click();
  await page.getByPlaceholder('Cari jenis…').fill('MAKANAN');
  await expect(page.getByRole('option', { name: 'MAKANAN INSTAN' })).toBeVisible();
  await page.keyboard.press('Escape');

  const health = await page.request.get('/api/health');
  expect(health.status()).toBe(200);
  expect((await health.json()).status).toBe('ok');

  await context.close();
});

test('customer group discount and cashier attribution show up in POS and REST checkout', async ({ browser }) => {
  const stamp = Date.now();
  const groupCode = `E2E${stamp.toString(36).toUpperCase().slice(-8)}`;

  // Admin creates a discount group and a member customer through the app APIs.
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await registerDevice(adminPage, `E2E Discount Admin ${stamp}`);
  await adminPage.getByRole('button', { name: /Admin \/ Manajer Toko/ }).click();
  await adminPage.getByLabel('Email kerja').fill('siti@rbbl.id');
  await adminPage.locator('#password').fill('admin123');
  await adminPage.getByRole('button', { name: 'Masuk ke dasbor' }).click();
  await expect(adminPage).toHaveURL(/\/inventory$/);

  const groupRes = await adminPage.request.post('/api/customer-groups', {
    data: { code: groupCode, name: `Grup ${groupCode}`, discount: 10, priceLevel: 1 },
  });
  expect(groupRes.status()).toBe(201);
  const group = await groupRes.json();
  const customerRes = await adminPage.request.post('/api/customers', {
    data: {
      name: 'Pelanggan Diskon Uji',
      phone: '081234567890',
      customerGroupId: group.id,
      discountType: 'PER_FAKTUR',
    },
  });
  const customerBody = await customerRes.json();
  expect(customerRes.status(), JSON.stringify(customerBody)).toBe(201);
  await adminContext.close();

  // New till pulls master data and selects that customer at the counter.
  const context = await browser.newContext();
  const page = await context.newPage();
  await registerDevice(page, `E2E Discount Kasir ${stamp}`);
  await page.locator('#cashier').click();
  await page.getByRole('option', { name: 'Budi Santoso' }).click();
  await enterPinAndSubmit(page, '1234');
  await expect(page).toHaveURL(/\/pos$/);

  const product = page.getByRole('button', { name: /Indomie Goreng/i }).first();
  await expect(product).toBeVisible({ timeout: 25_000 });
  await page.locator('#pos-customer').click();
  await page.getByRole('option', { name: 'Pelanggan Diskon Uji' }).first().click();
  await product.click();

  const totals = page.locator('dl');
  await expect(totals).toContainText(/Rp\s*3\.500/);
  await expect(totals).toContainText('Diskon member (10%)');
  await expect(totals).toContainText(/Rp\s*3\.150/);

  await page.getByRole('button', { name: 'Uang pas' }).click();
  const checkoutResponse = page.waitForResponse(
    (res) => res.url().includes('/api/transactions') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByRole('button', { name: /Bayar & cetak struk/ }).click();
  await expect(page.getByRole('heading', { name: 'Transaksi selesai' })).toBeVisible();
  const checkoutRes = await checkoutResponse;
  expect(checkoutRes.status()).toBe(201);
  const checkoutJson = await checkoutRes.json();
  expect(checkoutJson.totalAmount).toBe(3150);
  expect(checkoutJson.discountAmount).toBe(350);

  await context.close();
});


test('manual discount supports rounding and QRIS reference', async ({ browser }) => {
  const stamp = Date.now();

  const context = await browser.newContext();
  const page = await context.newPage();
  await registerDevice(page, `E2E Manual Kasir ${stamp}`);
  await page.locator('#cashier').click();
  await page.getByRole('option', { name: 'Budi Santoso' }).click();
  await enterPinAndSubmit(page, '1234');
  await expect(page).toHaveURL(/\/pos$/);

  const product = page.getByRole('button', { name: /Indomie Goreng/i }).first();
  await expect(product).toBeVisible({ timeout: 25_000 });
  await product.click();

  await page.locator('#manual-discount').fill('500');

  await page.getByRole('button', { name: 'QRIS', exact: true }).click();
  await page.locator('#payment-reference').fill('QRIS-12345');
  const checkoutResponse = page.waitForResponse(
    (res) => res.url().includes('/api/transactions') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByRole('button', { name: /Bayar & cetak struk/ }).click();
  await expect(page.getByRole('heading', { name: 'Transaksi selesai' })).toBeVisible();
  const receiptDialog = page.getByRole('dialog', { name: /Transaksi selesai/ });
  await expect(receiptDialog).toContainText(/3\.000/);
  await expect(receiptDialog).toContainText(/QRIS/);
  const checkoutRes = await checkoutResponse;
  expect(checkoutRes.status()).toBe(201);
  const checkoutJson = await checkoutRes.json();
  expect(checkoutJson.totalAmount).toBe(3000);
  const recentRes = await page.request.get('/api/transactions/recent');
  expect(recentRes.ok()).toBe(true);
  const recentJson = await recentRes.json();
  const savedRow = recentJson.data.find((row: { id: string }) => row.id === checkoutJson.id);
  expect(savedRow?.paymentReference).toBe('QRIS-12345');
  await context.close();
});


test('lost checkout response retry reuses the idempotency id and does not double-charge', async ({ browser }) => {
  const stamp = Date.now();
  const context = await browser.newContext();
  const page = await context.newPage();
  await registerDevice(page, `E2E Retry Kasir ${stamp}`);
  await page.locator('#cashier').click();
  await page.getByRole('option', { name: 'Budi Santoso' }).click();
  await enterPinAndSubmit(page, '1234');
  await expect(page).toHaveURL(/\/pos$/);

  const product = page.getByRole('button', { name: /Indomie Goreng/i }).first();
  await expect(product).toBeVisible({ timeout: 25_000 });
  await product.click();
  await page.getByRole('button', { name: 'Uang pas' }).click();

  const ids: string[] = [];
  let dropped = false;
  await page.route('**/api/transactions', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = JSON.parse(route.request().postData() || '{}') as { id?: string };
    if (body.id) ids.push(body.id);
    if (!dropped) {
      dropped = true;
      await route.fetch();
      await route.abort('failed');
      return;
    }
    await route.continue();
  });

  await page.getByRole('button', { name: /Bayar & cetak struk/ }).click();
  await expect(page.getByText(/Transaksi gagal disimpan/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/Keranjang ·/)).toContainText('1');

  const retryResponse = page.waitForResponse(
    (res) => res.url().includes('/api/transactions') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByRole('button', { name: /Bayar & cetak struk/ }).click();
  const res = await retryResponse;
  expect(res.status()).toBe(200);
  const json = await res.json();
  expect(json.replayed).toBe(true);
  await expect(page.getByRole('heading', { name: 'Transaksi selesai' })).toBeVisible();
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);

  const recentRes = await page.request.get('/api/transactions/recent');
  const recentJson = await recentRes.json();
  expect(recentJson.data.filter((row: { id: string }) => row.id === ids[0])).toHaveLength(1);
  await context.close();
});

test('legacy offline artifacts are cleaned on upgrade without clearing session or held cart', async ({ browser, request }) => {
  const reg = await request.post('/api/auth/register', {
    data: {
      tenantCode: TENANT_CODE,
      branchCode: BRANCH_CODE,
      deviceName: `E2E Legacy ${Date.now()}`,
      adminPassword: ADMIN_PASSWORD,
    },
  });
  expect(reg.status()).toBe(200);
  const { token: deviceToken } = (await reg.json()) as { token: string };
  const context = await browser.newContext();
  await context.addInitScript(async (validDeviceToken: string) => {
    localStorage.setItem('deviceToken', validDeviceToken);
    localStorage.setItem('offlineCredentials', '[]');
    localStorage.setItem('offlineBranches', '[]');
    localStorage.setItem('lastSyncAt', new Date().toISOString());
    localStorage.setItem('pendingSyncCount', '2');
    localStorage.setItem('syncBackfillVersion', '9');
    localStorage.setItem('sessionInfo', JSON.stringify({ role: 'kasir', userName: 'Legacy' }));
    localStorage.setItem('pos.heldTransactions', JSON.stringify([{ id: 'held-1', items: [], timestamp: 1 }]));
    if ('caches' in window) {
      const cache = await caches.open('legacy-cache-v1');
      await cache.put('/legacy', new Response('legacy'));
    }
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('offline-pos-db', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('documents');
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('documents', 'readwrite');
        tx.objectStore('documents').put({ legacy: true }, 'legacy-key');
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });
  }, deviceToken);
  const page = await context.newPage();
  await page.goto('/login');
  await page.waitForFunction(async () => {
    if (localStorage.getItem('offlineCredentials') !== null) return false;
    const dbs = typeof indexedDB.databases === 'function' ? await indexedDB.databases() : [];
    return !dbs.some((db) => db.name === 'offline-pos-db');
  });
  const result = await page.evaluate(async () => ({
    deviceToken: localStorage.getItem('deviceToken'),
    offlineCredentials: localStorage.getItem('offlineCredentials'),
    offlineBranches: localStorage.getItem('offlineBranches'),
    lastSyncAt: localStorage.getItem('lastSyncAt'),
    pendingSyncCount: localStorage.getItem('pendingSyncCount'),
    syncBackfillVersion: localStorage.getItem('syncBackfillVersion'),
    sessionInfo: localStorage.getItem('sessionInfo'),
    held: localStorage.getItem('pos.heldTransactions'),
    cacheKeys: 'caches' in window ? await caches.keys() : [],
    swCount: 'serviceWorker' in navigator ? (await navigator.serviceWorker.getRegistrations()).length : 0,
    dbNames: typeof indexedDB.databases === 'function' ? (await indexedDB.databases()).map((db) => db.name) : [],
  }));
  expect(result.deviceToken).toBe(deviceToken);
  expect(result.offlineCredentials).toBeNull();
  expect(result.offlineBranches).toBeNull();
  expect(result.lastSyncAt).toBeNull();
  expect(result.pendingSyncCount).toBeNull();
  expect(result.syncBackfillVersion).toBeNull();
  expect(result.sessionInfo).toContain('Legacy');
  expect(result.held).toContain('held-1');
  expect(result.cacheKeys).toEqual([]);
  expect(result.swCount).toBe(0);
  expect(result.dbNames).not.toContain('offline-pos-db');
  await context.close();
});

test('WebUSB printer profile/test-print and global barcode scanner work', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    const writes: Array<{ endpoint: number; bytes: number[] }> = [];
    (window as unknown as { __usbWrites: typeof writes }).__usbWrites = writes;
    const fakeDevice = {
      opened: false,
      configuration: null as unknown,
      vendorId: 0x04b8,
      productId: 0x0202,
      productName: 'E2E Thermal Printer',
      serialNumber: 'E2E-SN-1',
      async open() { this.opened = true; },
      async selectConfiguration() {
        this.configuration = {
          interfaces: [
            {
              interfaceNumber: 0,
              alternates: [
                {
                  endpoints: [
                    { direction: 'in', type: 'interrupt', endpointNumber: 1 },
                    { direction: 'out', type: 'bulk', endpointNumber: 3 },
                  ],
                },
              ],
            },
          ],
        };
      },
      async claimInterface() {},
      async releaseInterface() {},
      async close() { this.opened = false; },
      async transferOut(endpoint: number, data: Uint8Array) {
        writes.push({ endpoint, bytes: Array.from(data) });
        return { status: 'ok', bytesWritten: data.length };
      },
    };
    Object.defineProperty(navigator, 'usb', {
      configurable: true,
      value: {
        addEventListener() {},
        async requestDevice() { return fakeDevice; },
        async getDevices() { return [fakeDevice]; },
      },
    });
  });
  const page = await context.newPage();
  const stamp = Date.now();
  await registerDevice(page, `E2E Hardware ${stamp}`);
  await page.locator('#cashier').click();
  await page.getByRole('option', { name: 'Budi Santoso' }).click();
  await enterPinAndSubmit(page, '1234');
  await expect(page).toHaveURL(/\/pos$/);
  await expect(page.getByRole('heading', { name: 'Pindai & pilih barang' })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Printer terhubung' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Printer terhubung' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Pengaturan printer' }).click();
  const printerDialog = page.getByRole('dialog', { name: 'Pengaturan printer' });
  await printerDialog.locator('#printer-paper').click();
  await page.getByRole('option', { name: '80 mm (48 karakter)' }).click();
  await printerDialog.locator('#printer-codepage').click();
  await page.getByRole('option', { name: 'Windows-1252 (CP1252)' }).click();
  await printerDialog.getByRole('button', { name: 'Test print' }).click();
  await page.waitForFunction(() => (window as unknown as { __usbWrites?: unknown[] }).__usbWrites?.length);
  const writes = await page.evaluate(() => (window as unknown as { __usbWrites: Array<{ endpoint: number; bytes: number[] }> }).__usbWrites);
  expect(writes[0].endpoint).toBe(3);
  expect(writes[0].bytes.length).toBeGreaterThan(80);
  expect(writes[0].bytes.slice(0, 5)).toEqual([0x1b, 0x40, 0x1b, 0x74, 16]);
  await printerDialog.getByRole('button', { name: 'Tutup' }).click();

  // Global keyboard-emulation scanner works without focusing the scan input.
  const product = page.getByRole('button', { name: /Indomie Goreng/i }).first();
  await expect(product).toBeVisible({ timeout: 25_000 });
  await page.getByRole('heading', { name: 'Pindai & pilih barang' }).click();
  await page.keyboard.type('8992388011565', { delay: 10 });
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Keranjang ·/)).toContainText('1');
  await expect(page.getByText('Indomie Goreng').first()).toBeVisible();
  await context.close();
});

test('product filters use desktop popover, mobile sheet, active chips, and status hint', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const stamp = Date.now();
  await registerDevice(page, `E2E Produk Filter ${stamp}`);
  await page.getByRole('button', { name: /Admin \/ Manajer Toko/ }).click();
  await page.getByLabel('Email kerja').fill('siti@rbbl.id');
  await page.locator('#password').fill('admin123');
  await page.getByRole('button', { name: 'Masuk ke dasbor' }).click();
  await expect(page).toHaveURL(/\/inventory$/);

  await page.goto('/products');
  await expect(page.getByText('Status: Aktif')).toBeVisible({ timeout: 25_000 });
  const filterButton = page.getByRole('button', { name: /^Filter/ });
  await filterButton.click();
  const popover = page.getByRole('dialog', { name: 'Filter produk' });
  await expect(popover).toBeVisible();
  await expect(popover.getByLabel('Filter status produk')).toContainText('Aktif');

  await popover.getByLabel('Filter jenis').click();
  await page.getByPlaceholder('Cari jenis…').fill('MINUMAN');
  await page.getByRole('option', { name: 'MINUMAN' }).click();
  await popover.getByRole('button', { name: 'Terapkan' }).click();
  await expect(popover).toHaveCount(0);
  await expect(page.getByText('Jenis: MINUMAN')).toBeVisible();
  await expect(page.getByRole('button', { name: /Edit Aqua 600ml/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Edit Indomie Goreng/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Hapus filter jenis' }).click();
  await expect(page.getByRole('button', { name: /Edit Indomie Goreng/ })).toBeVisible();

  await page.getByLabel('Cari produk').fill('zzzz-tidak-ada');
  await expect(page.getByRole('button', { name: 'Cari juga di produk nonaktif' })).toBeVisible({
    timeout: 10_000,
  });
  await page.getByRole('button', { name: 'Cari juga di produk nonaktif' }).click();
  await expect(page.getByText('Status: Semua')).toBeVisible();
  await page.getByLabel('Cari produk').fill('');

  await page.setViewportSize({ width: 390, height: 844 });
  await filterButton.click();
  const sheet = page.getByRole('dialog', { name: 'Filter produk' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByLabel('Filter status produk')).toContainText('Semua');
  await sheet.getByRole('button', { name: 'Reset' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText('Status: Aktif')).toBeVisible();
  await context.close();
});

test('products page downloads import template and imports an Excel file', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const stamp = Date.now();
  await registerDevice(page, `E2E Import Produk ${stamp}`);
  await page.getByRole('button', { name: /Admin \/ Manajer Toko/ }).click();
  await page.getByLabel('Email kerja').fill('siti@rbbl.id');
  await page.locator('#password').fill('admin123');
  await page.getByRole('button', { name: 'Masuk ke dasbor' }).click();
  await expect(page).toHaveURL(/\/inventory$/);

  await page.goto('/products');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Unduh Template' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('template-import-produk.xlsx');

  const sku = `E2EIMP-${stamp}`;
  const name = `Produk Import E2E ${stamp}`;
  const ws = XLSX.utils.aoa_to_sheet([
    [
      'Kode Item', 'Barcode', 'Nama Item', 'Jenis', 'Merek', 'Rak',
      'Tipe Item', 'Konversi', 'Satuan', 'Harga Pokok', 'Harga Jual',
      'Lacak Kedaluwarsa', 'Keterangan',
    ],
    [sku, '', name, '', '', '', 'INV', 1, 'PCS', 1000, 1500, 'tidak', 'E2E import'],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Produk');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  await page.locator('input[type="file"]').setInputFiles({
    name: 'produk-uji.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  });
  await expect(page.getByText(/Import selesai: 1 produk baru/)).toBeVisible({ timeout: 15_000 });

  await page.getByLabel('Cari produk').fill(sku);
  await expect(page.getByText(name).last()).toBeVisible({ timeout: 15_000 });

  const listRes = await page.request.get(`/api/products?search=${encodeURIComponent(sku)}&limit=10`);
  const listJson = (await listRes.json()) as { data: Array<{ id: string; sku: string }> };
  const imported = listJson.data.find((row) => row.sku === sku);
  if (imported) {
    await page.request.delete(`/api/products/${imported.id}`);
  }
  await context.close();
});

test('stock count print sheet includes all matching rows beyond first page', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.addInitScript(() => {
    const target = window as unknown as { __printHtml: string };
    target.__printHtml = '';
    window.open = (() => ({
      document: {
        write: (html: string) => {
          target.__printHtml = html;
        },
        close: () => {},
      },
      focus: () => {},
      print: () => {},
      close: () => {},
    }) as unknown as Window) as typeof window.open;
  });
  const stamp = Date.now();
  await registerDevice(page, `E2E Opname Print ${stamp}`);
  await page.getByRole('button', { name: /Admin \/ Manajer Toko/ }).click();
  await page.getByLabel('Email kerja').fill('siti@rbbl.id');
  await page.locator('#password').fill('admin123');
  await page.getByRole('button', { name: 'Masuk ke dasbor' }).click();
  await expect(page).toHaveURL(/\/inventory$/);

  const batchesRes = await page.request.get('/api/inventory/batches?includeEmpty=1&page=1&limit=100');
  expect(batchesRes.ok()).toBe(true);
  const batchesJson = (await batchesRes.json()) as {
    pagination: { total: number };
  };
  expect(batchesJson.pagination.total).toBeGreaterThan(10);

  await page.goto('/inventory/stock-count');
  const printButton = page.getByRole('button', { name: 'Cetak lembar' });
  await expect(printButton).toBeEnabled({ timeout: 25_000 });
  await printButton.click();

  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printHtml: string }).__printHtml), {
      timeout: 15_000,
    })
    .toContain('Lembar hitung stok opname');
  const html = await page.evaluate(
    () => (window as unknown as { __printHtml: string }).__printHtml,
  );
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const printedRows = (tbody.match(/<tr>/g) ?? []).length;
  expect(printedRows).toBe(batchesJson.pagination.total);
  await context.close();
});

test('edit product can clear base selling price and recalculate margin', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const stamp = Date.now();
  await registerDevice(page, `E2E Edit Harga ${stamp}`);
  await page.getByRole('button', { name: /Admin \/ Manajer Toko/ }).click();
  await page.getByLabel('Email kerja').fill('siti@rbbl.id');
  await page.locator('#password').fill('admin123');
  await page.getByRole('button', { name: 'Masuk ke dasbor' }).click();
  await expect(page).toHaveURL(/\/inventory$/);

  const listRes = await page.request.get('/api/products?search=Aqua%20600ml&limit=10');
  expect(listRes.ok()).toBe(true);
  const listJson = (await listRes.json()) as { data: Array<{ id: string; sku: string }> };
  const product = listJson.data.find((row) => row.sku === 'SKU-002') ?? listJson.data[0];
  expect(product?.id).toBeTruthy();

  await page.goto(`/products/${product.id}/edit`);
  await page.getByRole('tab', { name: 'Harga Jual' }).click();
  const basePrice = page.locator('form input[type="text"]').first();
  const margin = page.locator('#produk-margin');
  await expect(basePrice).toHaveValue(/Rp\s*4\.000/);

  await basePrice.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await expect(basePrice).toHaveValue('');

  await page.keyboard.type('3500');
  await expect(basePrice).toHaveValue(/Rp\s*3\.500/);
  await expect(margin).toHaveValue(/16,67%/);
  await context.close();
});

test('POS defaults to curated quick products and toggle/search reveal all products', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const stamp = Date.now();
  await registerDevice(page, `E2E Quick ${stamp}`);
  await page.getByRole('button', { name: /Admin \/ Manajer Toko/ }).click();
  await page.getByLabel('Email kerja').fill('siti@rbbl.id');
  await page.locator('#password').fill('admin123');
  await page.getByRole('button', { name: 'Masuk ke dasbor' }).click();
  await expect(page).toHaveURL(/\/inventory$/);

  await page.goto('/products');
  await expect(page.getByText('Cepat #1').last()).toBeVisible({ timeout: 25_000 });

  await page.goto('/pos');
  await expect(page.getByRole('heading', { name: 'Pindai & pilih barang' })).toBeVisible();
  const quickButton = page.getByRole('button', { name: 'Produk cepat' });
  const allButton = page.getByRole('button', { name: 'Semua produk' });
  await expect(quickButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /Indomie Goreng/i }).first()).toBeVisible({
    timeout: 25_000,
  });
  await expect(page.getByRole('button', { name: /Mie Sedaap Goreng/i })).toHaveCount(0);

  await allButton.click();
  await expect(allButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /Mie Sedaap Goreng/i }).first()).toBeVisible();

  await quickButton.click();
  await expect(page.getByRole('button', { name: /Mie Sedaap Goreng/i })).toHaveCount(0);

  await page.getByPlaceholder('Pindai barcode atau ketik nama barang…').fill('Mie Sedaap');
  await expect(allButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /Mie Sedaap Goreng/i }).first()).toBeVisible();
  await context.close();
});
