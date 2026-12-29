import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import readXlsxFile from 'read-excel-file/node';

const TEMPLATE_PATH = path.join(
  process.cwd(),
  'public',
  'templates',
  'template-import-produk.xlsx',
);

describe('product import Excel template', () => {
  it('keeps Produk header-only and puts examples in separate guidance sheets', async () => {
    const buffer = fs.readFileSync(TEMPLATE_PATH);
    const sheets = await readXlsxFile(buffer);
    expect(sheets.map((sheet) => sheet.sheet)).toEqual(['Produk', 'Petunjuk', 'Contoh']);

    const headers = [
      'Kode Item',
      'Barcode',
      'Nama Item',
      'Jenis',
      'Merek',
      'Rak',
      'Tipe Item',
      'Konversi',
      'Satuan',
      'Harga Pokok',
      'Harga Jual',
      'Lacak Kedaluwarsa',
      'Keterangan',
    ];
    expect(sheets[0].data).toEqual([headers]);

    const exampleRows = sheets[2].data;
    expect(exampleRows[0]).toEqual(headers);
    expect(exampleRows).toHaveLength(3);
    expect(exampleRows[1][0]).toBe('CONTOH-001');
    expect(Number(exampleRows[1][7])).toBe(1);
    expect(exampleRows[2][0]).toBe('CONTOH-001');
    expect(Number(exampleRows[2][7])).toBe(12);
    expect(exampleRows[2][8]).toBe('DUS');

    const guideText = sheets[1].data.flat().map(String).join(' ');
    expect(guideText).toContain('Harga Pokok');
    expect(guideText).toContain('Konversi = 1');
    expect(guideText).toContain('MISSING_BASE_ROW');
    expect(guideText).toContain('INVALID_PRICE');
  });
});
