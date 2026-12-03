# Customer Group Foreign Key — Migration Note

## Context

Saat migration `20261203151750_add_customer_groups_check_constraints` dibuat untuk fitur Master Data Grup Pelanggan, tabel `customers` belum ada dalam skema database.

## Reminder untuk Developer

**JIKA tabel `customers` dibuat di masa depan**, pastikan untuk menambahkan kolom berikut:

```sql
ALTER TABLE "customers"
  ADD COLUMN "customer_group_id" UUID NULL
    REFERENCES "customer_groups"("id") ON DELETE SET NULL;
```

### Spesifikasi Kolom

- **Nama Kolom**: `customer_group_id`
- **Tipe Data**: UUID
- **Nullable**: YA (NULL diizinkan karena tidak semua customer harus memiliki grup)
- **Foreign Key**: Merujuk ke `customer_groups(id)`
- **On Delete**: SET NULL (jika grup dihapus, referensi customer di-set NULL, tidak di-cascade delete)

### Requirement Reference

- Requirement 7.4: IF tabel `customers` sudah ada pada saat migration dijalankan, THEN THE Migration SHALL menambahkan kolom `customerGroupId` (UUID, nullable, FK ke `customer_groups.id` dengan ON DELETE SET NULL) ke tabel `customers`.
- Requirement 7.5: IF tabel `customers` belum ada pada saat migration dijalankan, THEN THE Migration SHALL membuat file catatan migrasi yang mendokumentasikan bahwa kolom `customerGroupId` (UUID, nullable, FK ke `customer_groups.id` dengan ON DELETE SET NULL) harus ditambahkan ke tabel `customers` ketika tabel tersebut dibuat.

### Alasan Nullable

Kolom ini nullable karena:
1. Tidak semua pelanggan harus masuk dalam grup tertentu
2. Grup pelanggan adalah fitur opsional untuk klasifikasi dan diskon
3. Customer dapat berdiri sendiri tanpa grup (retail walk-in customer)

### Alasan ON DELETE SET NULL

Ketika grup dihapus (soft delete dengan `deletedAt`):
- Customer tidak dihapus ikut-ikutan
- Referensi `customer_group_id` di-set NULL
- Historis transaksi customer tetap terjaga
- Customer tetap dapat bertransaksi tanpa diskon grup

## Status

✅ Conditional SQL telah ditambahkan di migration `20261203151750_add_customer_groups_check_constraints/migration.sql` yang akan menambahkan kolom ini secara otomatis jika tabel `customers` sudah ada pada saat migration dijalankan.

Jika tabel `customers` dibuat setelah migration ini, developer harus **secara manual** menambahkan kolom ini atau membuat migration baru yang merujuk ke dokumentasi ini.

---

**Created**: 2024-12-03  
**Feature**: master-data-grup-pelanggan  
**Task**: 2.2
