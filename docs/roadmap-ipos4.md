# Roadmap Paritas iPos 4

Status per 28 Desember 2026. Acuan fitur: `docs/ipos4-reference.md`.
Dokumen ini mencatat pekerjaan yang sudah selesai dan sisa roadmap.

## Sudah selesai

| Fitur | Lokasi | Catatan |
|---|---|---|
| Laporan laba: range tanggal bebas + penjualan per pelanggan | `/laporan-laba` | `reportRange.ts`, `customerBreakdown` dirender |
| Laporan kas | `/laporan-kas` | API `/api/reports/cash`, agregasi DB, CSV full-range |
| Laporan pembelian | `/laporan-pembelian` | API `/api/reports/purchase`, per supplier/item/retur |
| Laporan master | `/laporan-master` | API `/api/reports/master`, tab Produk/Supplier/Pelanggan |
| History harga jual | `/laporan-harga-jual` | Tabel `price_histories`, rekam create/edit/inbound |
| Laporan penjualan per item | `/laporan-penjualan-item` | API `/api/reports/sales-by-item`, server pagination/sort |
| Cetak barcode | `/produk` (`printLabel`) | Label 50×30mm, Code128, per produk |
| Grup sidebar `Laporan` | `RetailShell.tsx` | Laporan Laba, Kas, Pembelian, Master, History Harga Jual, Penjualan Item |

## Sisa prioritas

| # | Item | Acuan iPos 4 | Catatan |
|---|---|---|---|
| 1 | Retur jual di POS | Retur Jual | Stok kembali ke batch + pengembalian dana; belum ada |
| 2 | Rakitan (ASM) | Item Rakitan | Tipe `ASM` sudah ada di master, fitur komponen/rakit belum |
| 3 | Laba rugi penuh | Laporan Laba Rugi | Butuh modul beban/biaya operasional; sekarang baru laba kotor |
| 4 | Laporan kas transfer | Kas Transfer | Butuh tipe `transfer` di kas laci |
| 5 | Laporan penjualan per sales + komisi | Laporan Penjualan per Sales, Komisi Sales | Butuh modul sales + komisi |
| 6 | Laporan hutang-piutang | Laporan Hutang Piutang | Butuh modul AP/AR (beredar, umur, buku bantu, mutasi, pembayaran) |
| 7 | Jurnal / buku besar / neraca | Akuntansi | Butuh modul akuntansi penuh + tutup tahun |
| 8 | Cetak barcode massal (opsional) | Cetak Barcode | Sekarang cetak per produk; bisa ditambah pilih banyak produk |

## Ditunda / belum perlu

- **Multi-diskon per item** (iPos: Multi Diskon) — diputuskan ditunda untuk saat ini.
  Saat ini baru diskon grup pelanggan + diskon manual per faktur.
- **Gambar produk** — diputuskan belum perlu untuk saat ini.
- **Diskon periode** — belum direncanakan.

## Modul besar (Poin C, di luar scope sampai diminta eksplisit)

- Pesanan pembelian (PO) + DP, hutang-piutang, kas & bank
- Akuntansi penuh (jurnal, buku besar, neraca saldo, neraca, tutup tahun)
- Sales + komisi sales, poin pelanggan, deposit, PPN/pajak, nomor serial, diskon periode, dashboard omset

## Catatan operasional

- Migrasi `price_histories` (`prisma/migrations/20261227010000_add_price_history`) belum dijalankan ke DB lokal; jalankan `npm run prisma:migrate:deploy` saat deploy/uji manual.
- Test integrasi DB bersifat opt-in (`npm run test:db`).
- Branch gabungan: `feat/pos-parity-complete` (belum di-merge ke `main` / PR).
