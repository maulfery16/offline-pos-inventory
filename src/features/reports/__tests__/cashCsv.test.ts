import { describe, expect, it } from 'vitest';
import { buildCashCsv } from '../cashCsv';
import type { CashSummary } from '../cashSummary';

const summary: CashSummary = {
  openingCash: 100000,
  cashIn: 50000,
  cashOut: 20000,
  cashSales: 80000,
  totalRevenue: 120000,
  transactionCount: 3,
  paymentBreakdown: { tunai: 80000, qris: 30000, kartu: 10000 },
  shiftCount: 2,
  expectedCash: 180000,
  physicalCash: 175000,
  variance: -5000,
};

describe('buildCashCsv', () => {
  it('quotes commas and neutralizes formulas in text cells', () => {
    const csv = buildCashCsv({
      from: '2026-12-01',
      to: '2026-12-31',
      summary,
      rows: [
        {
          createdAt: '2026-12-27T07:30:00.000Z',
          type: 'in',
          amount: 50000,
          note: '=HYPERLINK("x")',
          userName: 'Budi, Sari',
          branchName: 'Cabang A',
        },
      ],
    });
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"Budi, Sari"');
    expect(csv).toContain('Kas masuk');
    expect(csv).toContain('"27 Des 2026, 14.30"');
  });

  it('includes the summary and header even without rows', () => {
    const csv = buildCashCsv({ from: '2026-12-01', to: '2026-12-31', summary, rows: [] });
    expect(csv).toContain('Kas awal,100000');
    expect(csv).toContain('Tanggal,Tipe,Keterangan,Petugas,Cabang,Jumlah');
  });
});
