import { describe, expect, it } from 'vitest';
import { readSheet } from 'read-excel-file/node';
import { buildPrintHtml } from '../print';
import { serializeCsv, spreadsheetRows, type ExportDocument } from '../document';
import { buildXlsxArrayBuffer } from '../xlsx';

const sampleDocument: ExportDocument = {
  title: 'Laporan uji <aman>',
  filename: 'laporan-uji',
  sections: [
    {
      rows: [
        ['Tanggal', '2026-12-01 s/d 2026-12-31'],
        ['Catatan', '=SUM(1,2)'],
      ],
    },
    {
      headers: ['Produk', 'Qty'],
      rows: [
        ['Gula; Premium', 4],
        ['<script>alert(1)</script>', 2],
      ],
    },
  ],
};

describe('spreadsheetRows', () => {
  it('flattens sections with a blank row between them', () => {
    expect(spreadsheetRows(sampleDocument)).toEqual([
      ['Tanggal', '2026-12-01 s/d 2026-12-31'],
      ['Catatan', '=SUM(1,2)'],
      [],
      ['Produk', 'Qty'],
      ['Gula; Premium', 4],
      ['<script>alert(1)</script>', 2],
    ]);
  });

  it('includes a heading row before headers when present', () => {
    const rows = spreadsheetRows({
      title: 'Laporan',
      filename: 'laporan',
      sections: [
        {
          heading: 'Laporan persediaan',
          headers: ['Produk', 'Saldo awal'],
          rows: [['Gula', 10]],
        },
      ],
    });
    expect(rows).toEqual([
      ['Laporan persediaan'],
      ['Produk', 'Saldo awal'],
      ['Gula', 10],
    ]);
  });
});

describe('serializeCsv', () => {
  it('uses semicolons, a UTF-8 BOM, escapes cells, and separates sections', () => {
    const csv = serializeCsv(sampleDocument);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Tanggal;2026-12-01 s/d 2026-12-31');
    expect(csv).toContain(`Catatan;"'=SUM(1,2)"`);
    expect(csv).toContain('Produk;Qty');
    expect(csv).toContain('"Gula; Premium";4');
    expect(csv).toContain('<script>alert(1)</script>;2');
    expect(csv).toContain('\n\n');
  });

  it('keeps numeric cells as numbers', () => {
    const csv = serializeCsv(sampleDocument);
    expect(csv).toContain('"Gula; Premium";4');
    expect(csv).toContain(';2');
  });
});

describe('buildPrintHtml', () => {
  it('escapes document text and renders headings, headers, and rows', () => {
    const html = buildPrintHtml({
      title: 'Laporan <uji>',
      filename: 'laporan',
      sections: [
        {
          heading: 'Ringkasan <semua>',
          rows: [['Tanggal', '2026-12-01']],
        },
        {
          headers: ['Produk', 'Qty'],
          rows: [['<img src=x onerror=alert(1)>', 4]],
        },
      ],
    });
    expect(html).toContain('Laporan &lt;uji&gt;');
    expect(html).toContain('Ringkasan &lt;semua&gt;');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('<th>Produk</th>');
    expect(html).toContain('window.print()');
  });

  it('does not repeat a section heading that equals the document title', () => {
    const html = buildPrintHtml({
      title: 'Laporan persediaan 2026-12-01 s/d 2026-12-31',
      filename: 'laporan-persediaan',
      sections: [
        {
          heading: 'Laporan persediaan 2026-12-01 s/d 2026-12-31',
          headers: ['Produk', 'Saldo awal'],
          rows: [['Gula', 10]],
        },
      ],
    });
    expect(html).not.toContain('<h2>Laporan persediaan');
    expect(html).toContain('<h1>Laporan persediaan 2026-12-01 s/d 2026-12-31</h1>');
  });

  it('keeps a distinct section heading', () => {
    const html = buildPrintHtml({
      title: 'Laporan persediaan',
      filename: 'laporan-persediaan',
      sections: [
        {
          heading: 'Ringkasan mutasi',
          headers: ['Produk'],
          rows: [['Gula']],
        },
      ],
    });
    expect(html).toContain('<h2>Ringkasan mutasi</h2>');
  });
});

describe('buildXlsxArrayBuffer', () => {
  it('writes numeric cells as numbers under the sanitized sheet title', async () => {
    const buffer = await buildXlsxArrayBuffer(sampleDocument);
    const rows = await readSheet(buffer, 'Laporan uji <aman>');
    expect(rows[0]).toEqual(['Tanggal', '2026-12-01 s/d 2026-12-31']);
    expect(rows[1]).toEqual(['Catatan', '=SUM(1,2)']);
    expect(rows[3]).toEqual(['Produk', 'Qty']);
    expect(rows[4]).toEqual(['Gula; Premium', 4]);
    expect(rows[5]).toEqual(['<script>alert(1)</script>', 2]);
  });
});
