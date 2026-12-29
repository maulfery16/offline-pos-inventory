import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import * as XLSX from 'xlsx';

const TENANT_CODE = process.env.E2E_TENANT_CODE ?? 'RBBL';
const BRANCH_CODE = process.env.E2E_BRANCH_CODE ?? 'BGBGN';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'admin123';

async function registerAndLoginOwner(page: Page, deviceName: string) {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Daftarkan perangkat ini' })).toBeVisible();
  await page.getByLabel('Kode Toko').fill(TENANT_CODE);
  await page.getByLabel('Kode Cabang').fill(BRANCH_CODE);
  await page.getByLabel('Nama Perangkat').fill(deviceName);
  await page.getByLabel('Kata Sandi Admin').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Daftarkan Perangkat' }).click();
  await expect(page.getByRole('heading', { name: 'Pilih peran kamu' })).toBeVisible();
  await page.getByRole('button', { name: /Owner \/ Pemilik Usaha/ }).click();
  await page.getByLabel('Email kerja').fill('ahmad@rbbl.id');
  await page.locator('#password').fill('owner123');
  await page.getByRole('button', { name: 'Masuk ke dasbor' }).click();
  await expect(page).toHaveURL(/\/reports\/profit$/);
}

async function installPrintMock(page: Page) {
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
    })) as unknown as typeof window.open;
  });
}

async function downloadWithMenu(
  page: Page,
  menuLabel: RegExp,
): Promise<{ filename: string; path: string }> {
  const trigger = page.getByRole('button', { name: 'Ekspor' });
  await expect(trigger).toBeEnabled({ timeout: 25_000 });
  await trigger.click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: menuLabel }).click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).toBeTruthy();
  return { filename: download.suggestedFilename(), path: path! };
}

test('owner downloads transaction history as CSV and XLSX and prints/PDF view', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await installPrintMock(page);
  await registerAndLoginOwner(page, `E2E Export Trx ${Date.now()}`);

  await page.goto('/reports/transactions');
  await expect(
    page.getByRole('heading', { name: 'Riwayat transaksi', exact: true }),
  ).toBeVisible();

  const csv = await downloadWithMenu(page, /CSV \(\.csv\)/);
  expect(csv.filename).toMatch(/^riwayat-transaksi-.*\.csv$/);
  const csvText = await readFile(csv.path, 'utf8');
  expect(csvText.startsWith('\uFEFF')).toBe(true);
  expect(csvText).toContain('Tanggal;Semua tanggal');
  expect(csvText).toContain(
    'Struk;Tanggal;Kasir;Pelanggan;Metode Bayar;Referensi;Baris;Qty;Total;Diskon;Pembulatan;Status;Alasan Void',
  );

  const xlsx = await downloadWithMenu(page, /Excel \(\.xlsx\)/);
  expect(xlsx.filename).toMatch(/^riwayat-transaksi-.*\.xlsx$/);
  const workbook = XLSX.read(await readFile(xlsx.path), { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });
  expect(rows[0]).toEqual(['Tanggal', 'Semua tanggal']);
  expect(rows.some((row) => row.includes('Struk'))).toBe(true);

  await page.getByRole('button', { name: 'Ekspor' }).click();
  await page.getByRole('menuitem', { name: /Cetak \/ PDF/ }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printHtml: string }).__printHtml), {
      timeout: 15_000,
    })
    .toContain('Riwayat transaksi');
  const html = await page.evaluate(
    () => (window as unknown as { __printHtml: string }).__printHtml,
  );
  expect(html).toContain('<h1>Riwayat transaksi');
  expect(html).toContain('<th>Struk</th>');
  expect(html).toContain('window.print()');

  await context.close();
});

test('owner downloads cash report CSV/XLSX and prints one titled sheet', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await installPrintMock(page);
  await registerAndLoginOwner(page, `E2E Export Kas ${Date.now()}`);

  await page.goto('/reports/cash');
  const csv = await downloadWithMenu(page, /CSV \(\.csv\)/);
  expect(csv.filename).toMatch(/^laporan-kas-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv$/);
  const csvText = await readFile(csv.path, 'utf8');
  expect(csvText.startsWith('\uFEFF')).toBe(true);
  expect(csvText).toContain('Kas awal;');
  expect(csvText).toContain('Tanggal;Tipe;Keterangan;Petugas;Cabang;Jumlah');

  const xlsx = await downloadWithMenu(page, /Excel \(\.xlsx\)/);
  expect(xlsx.filename).toMatch(/^laporan-kas-.*\.xlsx$/);
  const workbook = XLSX.read(await readFile(xlsx.path), { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });
  const openingRow = rows.find((row) => row[0] === 'Kas awal');
  expect(typeof openingRow?.[1]).toBe('number');
  expect(rows.some((row) => row.includes('Jumlah'))).toBe(true);

  await page.getByRole('button', { name: 'Ekspor' }).click();
  await page.getByRole('menuitem', { name: /Cetak \/ PDF/ }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printHtml: string }).__printHtml), {
      timeout: 15_000,
    })
    .toContain('Laporan kas');
  const html = await page.evaluate(
    () => (window as unknown as { __printHtml: string }).__printHtml,
  );
  expect(html).toContain('<h1>Laporan kas');
  expect(html).toContain('<th>Jumlah</th>');
  expect(html).not.toContain('<h2>Laporan kas');

  await context.close();
});
