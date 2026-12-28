'use client';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select';
import { PAGE_SIZE_OPTIONS, type PageSize } from '@/shared/utils/pagination';

interface TablePaginationProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (_page: number) => void;
  onPageSizeChange: (_pageSize: PageSize) => void;
}

/**
 * Renders pagination controls and page-size selection for a data table.
 */
export function TablePagination({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
}: TablePaginationProps) {
  const startRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e6ec] px-4 py-4 lg:px-5">
      <p className="m-0 text-[12px] text-[#5a6675]">
        Menampilkan <span className="tabular-nums">{startRow}–{endRow}</span> dari{' '}
        <span className="tabular-nums">{total}</span> data
      </p>
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-3">
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-[#5a6675]">Baris</span>
          <Select
            value={String(pageSize)}
            onValueChange={(value) => onPageSizeChange(Number(value) as PageSize)}
          >
            <SelectTrigger
              className="h-9 min-h-0 w-20 text-[14px]"
              aria-label="Jumlah baris per halaman"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZE_OPTIONS.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <span className="hidden h-4 w-px bg-[#e2e6ec] sm:block" aria-hidden="true" />
        <div className="flex flex-1 items-center justify-between gap-2 sm:flex-none">
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={page <= 1}
            className="min-h-[40px] rounded-[8px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] transition-colors hover:border-[#182230] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-[44px]"
          >
            ← Sebelumnya
          </button>
          <span className="text-[12px] text-[#5a6675] tabular-nums">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            disabled={page >= totalPages}
            className="min-h-[40px] rounded-[8px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] transition-colors hover:border-[#182230] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-[44px]"
          >
            Selanjutnya →
          </button>
        </div>
      </div>
    </div>
  );
}
