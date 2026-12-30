import { describe, expect, it } from 'vitest';
import { serializeCsv } from '@/shared/export/document';
import { buildTransactionHistoryExport } from '../transactionHistoryExport';

describe('buildTransactionHistoryExport', () => {
  it('exports meta, headers, and escaped transaction rows', () => {
    const doc = buildTransactionHistoryExport({
      from: '2026-12-01',
      to: '2026-12-31',
      scopeLabel: 'Semua cabang',
      rows: [
        {
          id: 't1',
          receiptNumber: 'TRX-1',
          transactionDate: '2026-12-27T07:30:00.000Z',
          totalAmount: 50000,
          discountAmount: 1000,
          roundingAmount: 100,
          paymentMethod: 'qris',
          paymentReference: 'REF-1',
          status: 'posted',
          voidReason: null,
          cashierName: 'Budi',
          customerName: '=SUM(1,2); Umum',
          itemCount: 2,
          totalQty: 3,
        },
      ],
    });

    expect(doc.filename).toBe('riwayat-transaksi-2026-12-01-2026-12-31');
    const csv = serializeCsv(doc);
    expect(csv).toContain('Tanggal;2026-12-01 s/d 2026-12-31');
    expect(csv).toContain('Cabang;Semua cabang');
    expect(csv).toContain('Struk;Tanggal;Kasir;Pelanggan;Metode Bayar;Referensi;Baris;Qty;Total;Diskon;Pembulatan;Status;Alasan Void');
    expect(csv).toContain('TRX-1;"27 Des 2026, 14.30"');
    expect(csv).toContain('QRIS;REF-1;2;3;50000;1000;100;Posted;');
    expect(csv).toContain(`Budi;"'=SUM(1,2); Umum"`);
  });

  it('uses all-dates wording and slug when filters are empty', () => {
    const doc = buildTransactionHistoryExport({
      from: '',
      to: '',
      scopeLabel: 'Cabang ini',
      rows: [],
    });
    expect(doc.filename).toBe('riwayat-transaksi-semua');
    expect(serializeCsv(doc)).toContain('Tanggal;Semua tanggal');
  });
});
