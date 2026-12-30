import { describe, expect, it } from 'vitest';
import { buildMasterCsv } from '../masterCsv';

describe('buildMasterCsv', () => {
  it('builds product CSV with escaped names', () => {
    const csv = buildMasterCsv('products', [
      {
        sku: 'SKU-1',
        name: '=SUM(1,2)',
        itemType: 'INV',
        categoryName: 'Kategori, A',
        brandName: null,
        unitName: 'PCS',
        basePrice: 15000,
        stockQty: 4,
        stockValue: 60000,
      },
    ]);
    expect(csv.replace(/^\uFEFF/, '').split('\n')[0]).toBe(
      'SKU;Nama;Jenis;Kategori;Merek;Satuan;Harga Jual;Stok;Nilai Stok',
    );
    expect(csv).toContain(`SKU-1;"'=SUM(1,2)";INV;"Kategori, A";;PCS;15000;4;60000`);
  });

  it('builds supplier and customer CSVs with their headers', () => {
    const suppliers = buildMasterCsv('suppliers', [
      { code: 'S1', name: 'Supplier', phone: '0812', email: null },
    ]);
    expect(suppliers.replace(/^\uFEFF/, '').split('\n')[0]).toBe('Kode;Nama;Telepon;Email');
    expect(suppliers).toContain('S1;Supplier;0812;');

    const customers = buildMasterCsv('customers', [
      { code: 'C1', name: 'Pelanggan', phone: null, email: 'a@b.c', groupName: 'Grup A', groupDiscount: 5 },
    ]);
    expect(customers.replace(/^\uFEFF/, '').split('\n')[0]).toBe('Kode;Nama;Grup;Diskon Grup (%);Telepon;Email');
    expect(customers).toContain('C1;Pelanggan;Grup A;5;;a@b.c');
  });
});
