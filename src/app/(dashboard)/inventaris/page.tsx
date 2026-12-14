'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ClipboardCheck, Search } from 'lucide-react';
import { cn, formatIDR } from '@/shared/utils';
import { useProducts, useInventoryBatches } from '@/core/db/hooks';
import { useCategories } from '@/features/categories/hooks/useCategories';
import { decodeSessionRole } from '@/core/auth/client';
import { ITEM_TYPE } from '@/shared/constants/itemType';
import AnomalySection from '@/features/inventory/AnomalySection';

interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  rack: string | null;
  available: number;
  reorder: number;
  expiring: number;
}

type Filter = 'all' | 'low' | 'expiry';

export default function InventarisPage() {
  const [role, setRole] = useState<string>('');

  useEffect(() => {
    setRole(decodeSessionRole() ?? '');
  }, []);

  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

  // The list stays unfiltered at the data layer: an opname session must never
  // be narrowed by whatever the admin typed in the search box.
  const { products, isLoading } = useProducts();
  const { batches } = useInventoryBatches();
  const { categories } = useCategories();
  const categoryNameById = new Map(categories.map((category) => [category.id, category.name]));

  const now = Date.now();

  const items: InventoryItem[] = products
    .filter((product) => product.itemType !== ITEM_TYPE.SRV && product.itemType !== ITEM_TYPE.NON_INV)
    .map((product) => {
      const productBatches = batches.filter(
        (batch) => batch.productId === product.id && !batch.isBlocked && !batch.hasAnomalyFlag,
      );
      const available = productBatches.reduce((sum, batch) => sum + batch.currentQty, 0);
      const nearestExpiry = productBatches
        .filter((batch) => batch.expiryDate && batch.currentQty > 0)
        .map((batch) => (batch.expiryDate instanceof Date ? batch.expiryDate.getTime() : Number(batch.expiryDate)))
        .sort((a, b) => a - b)[0];
      const expiring = nearestExpiry
        ? Math.ceil((nearestExpiry - now) / (1000 * 60 * 60 * 24))
        : 999;

      return {
        id: product.id,
        sku: product.sku,
        name: product.name,
        category: product.categoryId ? (categoryNameById.get(product.categoryId) ?? 'Tanpa kategori') : 'Tanpa kategori',
        rack: product.rack ?? null,
        available: Math.max(0, available),
        reorder: product.reorderPoint || 0,
        expiring,
      };
    });

  const isLow = (item: InventoryItem) => item.available <= item.reorder;
  const isExpiring = (item: InventoryItem) => item.expiring <= 30;

  const matchesFilter = (item: InventoryItem) => {
    const term = search.trim().toLowerCase();
    if (term && !item.name.toLowerCase().includes(term) && !item.sku.toLowerCase().includes(term)) {
      return false;
    }
    if (filter === 'low') return isLow(item);
    if (filter === 'expiry') return isExpiring(item);
    return true;
  };

  const getStatus = (item: InventoryItem) => {
    if (item.expiring < 0) return { chip: 'bg-[#fbe8e5] text-[#a52b22]', text: 'Batch kedaluwarsa' };
    if (isLow(item)) return { chip: 'bg-[#fdf0da] text-[#8a5300]', text: 'Menipis · di bawah reorder' };
    if (item.expiring <= 30) return { chip: 'bg-[#fdf0da] text-[#8a5300]', text: 'Akan kedaluwarsa' };
    return { chip: 'bg-[#e3f4e9] text-[#136b3f]', text: 'Aman' };
  };

  const filteredItems = items.filter(matchesFilter);
  const lowItems = items.filter(isLow);

  // Total inventory value = sum of (batch qty × cost); shortages reduce value.
  const totalInventoryValue = batches
    .filter((batch) => !batch.isBlocked)
    .reduce((sum, batch) => sum + batch.currentQty * (batch.unitCost ?? 0), 0);

  const activeBatchCount = batches.filter(
    (batch) => batch.currentQty > 0 && !batch.hasAnomalyFlag,
  ).length;

  const counts = {
    all: items.length,
    low: items.filter(isLow).length,
    expiry: items.filter(isExpiring).length,
  };

  const tabKeys: Filter[] = ['all', 'low', 'expiry'];
  const handleTabKeyDown = (e: React.KeyboardEvent, currentIndex: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setFilter(tabKeys[(currentIndex + 1) % tabKeys.length]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setFilter(tabKeys[(currentIndex - 1 + tabKeys.length) % tabKeys.length]);
    }
  };

  return (
    <div className="grid gap-6">
      {/* KPIs */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
          <span className="text-xs text-[#5a6675]">Nilai persediaan (HPP)</span>
          <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{formatIDR(totalInventoryValue)}</p>
          <span className="text-xs text-[#5a6675]">{items.length} SKU aktif</span>
        </div>
        <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
          <span className="text-xs text-[#5a6675]">SKU di bawah reorder point</span>
          <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{counts.low}</p>
          <span className={cn('text-xs', counts.low > 0 ? 'text-[#8a5300]' : 'text-[#5a6675]')}>
            {counts.low > 0 ? 'Perlu pesan ulang segera' : 'Semua SKU aman'}
          </span>
        </div>
        <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
          <span className="text-xs text-[#5a6675]">Kedaluwarsa ≤30 hari</span>
          <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{counts.expiry} SKU</p>
          <span className={cn('text-xs', counts.expiry > 0 ? 'text-[#a52b22]' : 'text-[#5a6675]')}>
            {counts.expiry > 0 ? 'Cek halaman Kedaluwarsa' : 'Tidak ada batch berisiko'}
          </span>
        </div>
        <div className="p-4 border border-[#e2e6ec] rounded-[14px] bg-white">
          <span className="text-xs text-[#5a6675]">Batch stok aktif</span>
          <p className="m-0 mt-1 text-2xl font-bold tabular-nums">{activeBatchCount}</p>
          <span className="text-xs text-[#5a6675]">Batch dengan qty di atas nol</span>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_minmax(280px,340px)] gap-6 items-start">
        {/* Main Panel */}
        <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
          <div className="flex items-center justify-between gap-3 flex-wrap p-4 lg:p-5 border-b border-[#e2e6ec]">
            <div>
              <h2 className="m-0 text-[15px] font-semibold">Daftar stok cabang</h2>
              <p className="m-0 mt-1 text-xs text-[#5a6675]">
                Stok sistem per batch. Untuk menyamakan dengan rak, gunakan stok opname.
              </p>
            </div>
            <Link
              href="/inventaris/opname"
              className="inline-flex min-h-[40px] items-center gap-2 rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-semibold text-white hover:bg-[#0b564a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] focus-visible:ring-offset-2"
            >
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              Stok opname
            </Link>
          </div>
          <nav aria-label="Menu inventaris" className="flex flex-wrap gap-x-4 gap-y-2 border-b border-[#e2e6ec] px-4 py-2.5 lg:px-5">
            {[
              { href: '/inventaris/kartu-stok', label: 'Kartu stok' },
              { href: '/inventaris/barang-keluar', label: 'Barang keluar' },
              { href: '/inventaris/transfer', label: 'Transfer gudang' },
              { href: '/inventaris/saldo-awal', label: 'Saldo awal' },
              { href: '/inventaris/laporan', label: 'Laporan persediaan' },
            ].map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-[13px] font-medium text-[#0f6d5f] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f] rounded-[4px]"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center justify-between gap-3 flex-wrap p-4 lg:p-5 border-b border-[#e2e6ec]">
            {/* Tabs */}
            <div className="flex flex-wrap gap-1 p-1 bg-[#f7f8fa] rounded-[10px]" role="tablist">
              {[
                { key: 'all' as Filter, label: 'Semua', count: counts.all },
                { key: 'low' as Filter, label: 'Menipis', count: counts.low },
                { key: 'expiry' as Filter, label: 'Akan kedaluwarsa', count: counts.expiry },
              ].map((tab) => {
                const tabIndex = tabKeys.indexOf(tab.key);
                return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.key}
                  tabIndex={filter === tab.key ? 0 : -1}
                  onKeyDown={(e) => handleTabKeyDown(e, tabIndex)}
                  onClick={() => setFilter(tab.key)}
                  className={cn(
                    'flex items-center gap-2 min-h-[38px] px-3 text-[13px] font-medium rounded-[6px] cursor-pointer transition-colors',
                    filter === tab.key
                      ? 'bg-white text-[#182230] font-semibold shadow-sm'
                      : 'text-[#5a6675]'
                  )}
                >
                  {tab.label}
                  <span className={cn(
                    'px-1.5 py-0.5 rounded-full text-[11px]',
                    filter === tab.key ? 'bg-[#e2f2ee] text-[#0b564a]' : 'bg-[#e2e6ec] text-[#5a6675]'
                  )}>
                    {tab.count}
                  </span>
                </button>
                );
              })}
            </div>
            {/* Search */}
            <div className="relative min-w-[220px] flex-1 max-w-[340px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8a94a3]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau SKU…"
                className="w-full min-h-[42px] pl-9 pr-3 text-[15px] border border-[#cbd2dc] rounded-[10px] focus:outline-none focus:border-[#0f6d5f]"
              />
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px]">
              <thead>
                <tr className="bg-[#f7f8fa] text-xs uppercase tracking-wider text-[#5a6675]">
                  <th scope="col" className="text-left p-4 lg:px-5">Barang</th>
                  <th scope="col" className="text-right p-4 lg:px-5">Tersedia</th>
                  <th scope="col" className="text-right p-4 lg:px-5">Reorder</th>
                  <th scope="col" className="text-left p-4 lg:px-5">Status</th>
                  <th scope="col" className="text-right p-4 lg:px-5">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-sm text-[#5a6675]">Memuat data stok…</td>
                  </tr>
                ) : filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-sm text-[#5a6675]">
                      {items.length === 0 ? 'Belum ada produk berstok.' : 'Tidak ada SKU yang cocok.'}
                    </td>
                  </tr>
                ) : filteredItems.map((item) => {
                  const status = getStatus(item);

                  return (
                    <tr key={item.sku} className="border-b border-[#e2e6ec] min-h-[52px]">
                      <td className="p-4 lg:px-5">
                        <p className="m-0 text-[13px] font-semibold">{item.name}</p>
                        <p className="m-0 mt-0.5 text-xs text-[#5a6675]">
                          {item.sku} · {item.category}
                          {item.rack ? ` · Rak ${item.rack}` : ''}
                        </p>
                      </td>
                      <td className="p-4 lg:px-5 text-right text-[13px] tabular-nums">{item.available}</td>
                      <td className="p-4 lg:px-5 text-right text-[13px] tabular-nums text-[#5a6675]">{item.reorder}</td>
                      <td className="p-4 lg:px-5">
                        <span className={cn('px-2 py-1 rounded-full text-xs font-medium', status.chip)}>
                          {status.text}
                        </span>
                      </td>
                      <td className="p-4 lg:px-5 text-right">
                        <Link
                          href="/inventaris/opname"
                          className="inline-flex min-h-[36px] items-center px-3 text-xs font-semibold bg-white border border-[#cbd2dc] rounded-[10px] hover:border-[#0f6d5f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
                          aria-label={`Hitung stok ${item.name}`}
                        >
                          Hitung
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Sidebar */}
        <aside className="grid gap-4 content-start">
          {/* Low Stock Alerts */}
          <section className="bg-white border border-[#e2e6ec] rounded-[14px]">
            <div className="flex items-center justify-between gap-3 p-4 lg:p-5 border-b border-[#e2e6ec]">
              <h2 className="m-0 text-[15px] font-semibold">Peringatan stok menipis</h2>
              <span className="px-2 py-1 rounded-full text-xs font-medium bg-[#fdf0da] text-[#8a5300]">{lowItems.length} SKU</span>
            </div>
            <div className="p-4 lg:p-5">
              {lowItems.length === 0 ? (
                <p className="text-sm text-[#5a6675]">Semua SKU berada di atas titik pemesanan ulang.</p>
              ) : (
                <ul className="grid gap-2 list-none m-0 p-0">
                  {lowItems.map((item) => {
                    const suggested = Math.max(item.reorder * 2 - item.available, item.reorder);
                    return (
                      <li key={item.sku} className="flex items-center justify-between gap-2 p-3 border border-[#e2e6ec] rounded-[10px] bg-[#f7f8fa]">
                        <div>
                          <strong className="text-[13px]">{item.name}</strong>
                          <p className="m-0 text-xs text-[#5a6675]">Sisa {item.available} dari reorder {item.reorder}</p>
                        </div>
                        <span className="text-[13px] font-semibold text-[#0b564a] tabular-nums">Pesan {suggested} pcs</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Anomaly Section — Req 7.1, 7.7 */}
      <AnomalySection role={role} />
    </div>
  );
}
