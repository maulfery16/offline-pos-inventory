'use client'
/** Feature: master-pelanggan, Task 8.2 */
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Loader2, Pencil, Trash2 } from 'lucide-react'
import { cn } from '@/shared/utils/index'
import { apiFetch } from '@/core/auth/client'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/components/ui/table'
import {
  SearchableSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select'
import { useCustomers } from '@/features/customers/hooks/useCustomers'
import type { CustomerRow, SortField } from '@/features/customers/types'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------
interface CustomerTableProps {
  onEdit: (customer: CustomerRow) => void
  onDelete: (customer: CustomerRow) => void
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const ALL_GROUPS = '__all__'

function formatDiscountType(type: 'PER_ITEM' | 'PER_FAKTUR' | null | undefined): string {
  if (!type) return '-'
  return type === 'PER_ITEM' ? 'Per Item' : 'Per Faktur'
}

function formatWilayah(customer: CustomerRow): string {
  const parts = [
    customer.provinsiId,
    customer.kabupatenId,
    customer.kecamatanId,
    customer.kelurahanId,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' / ') : '-'
}

// ---------------------------------------------------------------------------
// SortIcon
// ---------------------------------------------------------------------------
function SortIcon({
  col,
  activeCol,
  order,
}: {
  col: SortField
  activeCol: SortField
  order: 'asc' | 'desc'
}) {
  if (col !== activeCol) {
    return (
      <span className="ml-1 inline-flex flex-col opacity-30">
        <ChevronUp className="h-2.5 w-2.5 -mb-0.5" />
        <ChevronDown className="h-2.5 w-2.5" />
      </span>
    )
  }
  return order === 'asc' ? (
    <ChevronUp className="ml-1 inline h-3 w-3 text-[#0f6d5f]" />
  ) : (
    <ChevronDown className="ml-1 inline h-3 w-3 text-[#0f6d5f]" />
  )
}

// ---------------------------------------------------------------------------
// CustomerTable
// ---------------------------------------------------------------------------
export function CustomerTable({ onEdit, onDelete }: CustomerTableProps) {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(10)
  const [customerGroupId, setCustomerGroupId] = useState('')
  const [groups, setGroups] = useState<{ id: string; code: string; name: string }[]>([])
  const [sort, setSort] = useState<SortField>('code')
  const [order, setOrder] = useState<'asc' | 'desc'>('asc')

  // Filter choices — loaded once; a failure leaves the group filter empty.
  useEffect(() => {
    void apiFetch('/api/customer-groups')
      .then(res => (res.ok ? res.json() : { data: [] }))
      .then((json: { data?: { id: string; code: string; name: string }[] }) =>
        setGroups(json.data ?? []),
      )
      .catch(() => {})
  }, [])

  const { data, total, totalPages, isLoading, isError } = useCustomers({
    q,
    page,
    pageSize,
    sort,
    order,
    customerGroupId,
  })

  // -------------------------------------------------------------------------
  // Sorting
  // -------------------------------------------------------------------------
  const handleSort = (col: SortField) => {
    if (col === sort) {
      setOrder(prev => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSort(col)
      setOrder('asc')
    }
    setPage(1)
  }

  // -------------------------------------------------------------------------
  // Search
  // -------------------------------------------------------------------------
  const handleSearch = (val: string) => {
    setQ(val)
    setPage(1)
  }

  const handleResetFilter = () => {
    setQ('')
    setCustomerGroupId('')
    setPage(1)
  }

  const hasFilter = Boolean(q || customerGroupId)

  // -------------------------------------------------------------------------
  // Pagination display
  // -------------------------------------------------------------------------
  const startRow = total === 0 ? 0 : (page - 1) * pageSize + 1
  const endRow = Math.min(page * pageSize, total)

  // -------------------------------------------------------------------------
  // Render helpers
  // -------------------------------------------------------------------------
  const sortableHeadClass = (col: SortField) =>
    cn(
      'cursor-pointer select-none text-[12px] whitespace-nowrap hover:text-[#0f6d5f] transition-colors',
      sort === col && 'text-[#0f6d5f]',
    )

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <div className="grid gap-4">
      {/* Search + group filter */}
      <div className="flex flex-wrap items-end gap-3">
        <input
          type="search"
          value={q}
          onChange={e => handleSearch(e.target.value)}
          placeholder="Cari kode, nama, HP, email…"
          className={cn(
            'h-9 w-full max-w-xs rounded-[8px] border border-[#e2e6ec] px-3 text-[13px] text-[#182230]',
            'placeholder:text-[#8a94a3] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
          )}
        />
        <SearchableSelect
          value={customerGroupId || ALL_GROUPS}
          onValueChange={value => {
            setCustomerGroupId(value === ALL_GROUPS ? '' : value)
            setPage(1)
          }}
          ariaLabel="Filter grup pelanggan"
          searchPlaceholder="Cari grup…"
          options={[
            { value: ALL_GROUPS, label: 'Semua grup' },
            ...groups.map(g => ({ value: g.id, label: `${g.code} · ${g.name}` })),
          ]}
          className="h-9 min-h-0 w-52 rounded-[8px] text-[13px]"
        />
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="flex items-center justify-center py-12 text-[#5a6675]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Memuat…
        </div>
      )}

      {/* Error */}
      {isError && !isLoading && (
        <div className="rounded-[10px] border border-[#f3d4d2] bg-[#fff5f5] px-4 py-3 text-[13px] text-[#a52b22]">
          Gagal memuat data pelanggan. Periksa koneksi dan coba lagi.
        </div>
      )}

      {/* Empty state */}
      {!isLoading && !isError && data.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
          {hasFilter ? (
            <>
              <p className="text-[13px] text-[#8a94a3]">
                Tidak ada pelanggan yang cocok dengan filter aktif.
              </p>
              <button
                onClick={handleResetFilter}
                className="rounded-[8px] border border-[#e2e6ec] px-4 py-2 text-[13px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
              >
                Reset Filter
              </button>
            </>
          ) : (
            <p className="text-[13px] text-[#8a94a3]">Belum ada data pelanggan.</p>
          )}
        </div>
      )}

      {/* Table — desktop */}
      {!isLoading && !isError && data.length > 0 && (
        <>
          <div className="hidden sm:block overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead
                    className={sortableHeadClass('code')}
                    onClick={() => handleSort('code')}
                  >
                    Kode
                    <SortIcon col="code" activeCol={sort} order={order} />
                  </TableHead>
                  <TableHead
                    className={sortableHeadClass('name')}
                    onClick={() => handleSort('name')}
                  >
                    Nama
                    <SortIcon col="name" activeCol={sort} order={order} />
                  </TableHead>
                  <TableHead className="text-[12px] whitespace-nowrap">No. HP</TableHead>
                  <TableHead className="text-[12px]">Email</TableHead>
                  <TableHead className="text-[12px]">Grup</TableHead>
                  <TableHead className="text-[12px] whitespace-nowrap">Tipe Potongan</TableHead>
                  <TableHead className="text-[12px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map(customer => (
                  <TableRow key={customer.id}>
                    <TableCell className="text-[13px] font-mono font-medium text-[#182230]">
                      {customer.code}
                    </TableCell>
                    <TableCell className="text-[13px] text-[#182230] font-medium">
                      {customer.name}
                    </TableCell>
                    <TableCell className="text-[13px] text-[#5a6675] whitespace-nowrap">
                      {customer.phone}
                    </TableCell>
                    <TableCell className="text-[13px] text-[#5a6675]">
                      {customer.email || '-'}
                    </TableCell>
                    <TableCell className="text-[13px] text-[#5a6675]">
                      {customer.customerGroupName || '-'}
                    </TableCell>
                    <TableCell className="text-[13px] text-[#5a6675] whitespace-nowrap">
                      {formatDiscountType(customer.discountType)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => onEdit(customer)}
                          className={cn(
                            'flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#5a6675] transition-colors',
                            'hover:border-[#0f6d5f] hover:text-[#0f6d5f]',
                          )}
                          aria-label={`Ubah ${customer.name}`}
                        >
                          <Pencil className="h-3 w-3" />
                          Ubah
                        </button>
                        <button
                          onClick={() => onDelete(customer)}
                          className={cn(
                            'flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#a52b22] transition-colors',
                            'hover:border-[#a52b22] hover:bg-[#fff5f5]',
                          )}
                          aria-label={`Hapus ${customer.name}`}
                        >
                          <Trash2 className="h-3 w-3" />
                          Hapus
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Card list — mobile */}
          <ul className="sm:hidden -mx-1 divide-y divide-[#e2e6ec] list-none m-0 p-0 border-t border-[#e2e6ec]">
            {data.map(customer => (
              <li key={customer.id} className="px-1 py-4 grid gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="grid gap-0.5 min-w-0">
                    <p className="text-[11px] font-mono text-[#8a94a3]">{customer.code}</p>
                    <p className="text-[14px] font-semibold text-[#182230] leading-tight">
                      {customer.name}
                    </p>
                    <p className="text-[13px] text-[#5a6675]">{customer.phone}</p>
                    {customer.email && (
                      <p className="text-[12px] text-[#8a94a3] truncate">{customer.email}</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <span className="rounded-full bg-[#f0f7f6] px-2 py-0.5 text-[#0f6d5f]">
                    {customer.customerGroupName || 'Tanpa Grup'}
                  </span>
                  <span className="rounded-full bg-[#f4f5f7] px-2 py-0.5 text-[#5a6675]">
                    {formatDiscountType(customer.discountType)}
                  </span>
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => onEdit(customer)}
                    className="flex items-center gap-1.5 rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Ubah
                  </button>
                  <button
                    onClick={() => onDelete(customer)}
                    className="flex items-center gap-1.5 rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#a52b22] hover:border-[#a52b22] hover:bg-[#fff5f5] transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[12px] text-[#8a94a3]">
              Menampilkan {startRow}–{endRow} dari {total} data
            </p>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <div className="flex items-center gap-2 text-[12px] text-[#5a6675]">
                <span>Baris</span>
                <Select
                  value={String(pageSize)}
                  onValueChange={v => {
                    setPageSize(Number(v) as 10 | 25 | 50)
                    setPage(1)
                  }}
                >
                  <SelectTrigger
                    aria-label="Jumlah baris per halaman"
                    className="h-9 min-h-0 w-20 rounded-[7px] text-[13px]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[10, 25, 50].map(n => (
                      <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <span className="hidden h-4 w-px bg-[#e2e6ec] sm:block" aria-hidden="true" />
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  ← Sebelumnya
                </button>
                <span className="text-[12px] text-[#5a6675]">
                  {page} / {totalPages}
                </span>
                <button
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Berikutnya →
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
