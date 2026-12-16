# Referensi iPos 4 (Benchmark Fitur)

iPos 4 (program toko desktop retail/grosir) dan iPos 4 Mobile dipakai sebagai
acuan perilaku fitur untuk pengembangan berikutnya. Pakai sebagai referensi
fungsi, istilah, dan alur — bukan sumber kode atau aset.

**Aturan scope:** lengkapi dan perbaiki fitur yang sudah ada di aplikasi ini
dulu (POS offline, master produk/pelanggan/supplier, barang masuk, persediaan
FEFO, laporan). Modul baru seperti akuntansi, pesanan pembelian/penjualan,
hutang-piutang, dan kas/bank belum masuk scope sampai diminta eksplisit.
Setiap fitur baru sebaiknya menunjuk ke modul iPos 4 yang relevan di tabel ini
dan ditulis di `docs/superpowers/specs/` sebelum implementasi.

## Peta fitur aplikasi ↔ iPos 4

| Fitur aplikasi sekarang | Acuan iPos 4 | Catatan paritas |
|-------------------------|--------------|-----------------|
| Auth: device JWT, PIN kasir, role admin/owner | User, Multi Akses User, Pembatasan Gudang/Dept | Hak akses per role/cabang, reset PIN, audit aksi sensitif |
| Kasir offline (`/kasir`): cart, tunai/QRIS/kartu, multi satuan, harga tier, tahan | Kasir (POS): multi diskon, kas laci, pembulatan, e-money, komisi sales, 4 sales | Diskon, retur/void transaksi, shift kasir di POS, kas laci/float |
| Master produk: item type, satuan + konversi, harga tier, barcode, rak | Master Item: multi satuan konversi, multi harga jual (satuan/qty/level), diskon bertingkat, cetak barcode, item bergambar, stok minimum | Validasi referensi tenant, cetak barcode, gambar produk |
| Pelanggan & grup pelanggan | Master Pelanggan, Grup Pelanggan, Point Pelanggan | Diskon grup di kasir, riwayat transaksi pelanggan |
| Supplier & barang masuk (batch, expiry, HPP, ongkir/diskon) | Master Supplier, Pembelian, Retur Pembelian, History Harga Beli | Retur beli sudah via barang keluar + supplier credit; belum ada PO/DP/hutang |
| Persediaan: opname, barang keluar, transfer, saldo awal, kartu stok, laporan persediaan | Persediaan: Item Masuk/Keluar, Opname Stok, Transfer Gudang, Saldo Awal, Stok Minimum, Kontrol Mutasi | Sudah paling dekat paritas; jaga ledger dan dokumen void |
| Kedaluwarsa & FEFO, blokir batch | Batch/expiry + proses bulanan/kartu stok | Pembeda utama aplikasi; jangan longgarkan FEFO server-side |
| Laporan laba kotor & tutup kasir | Laporan Penjualan, Laporan Persediaan, Laporan Kas, Laporan Laba Rugi | Perbaiki rekonsiliasi kas/shift dan filter cabang |
| Pengaturan: cabang, kasir, perangkat, info toko | Data Perusahaan, User, Multi Akses User | Scope cabang nyata, reset PIN, manajemen user/device |

## Sumber referensi (dicek 2026-12-15)

- https://iposmobile.com/produk/program-toko-ipos-4-0 — daftar modul iPos 4.0
- https://ipos4mobile.com/fitur — fitur dan paket iPos 4 Mobile
- https://www.softwarekreatif.net/product/ipos-4-mobile — fitur mobile/offline
- https://salmakomputer.com/dokumentasi/integrasi-user-dan-hak-akses-user-antara-ipos-4-dan-ipos-4-mobile — pemetaan hak akses user
- https://dibalikpanggung.wordpress.com/tag/ipos-4 — proses bulanan dan kartu stok
