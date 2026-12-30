'use client';

import { ChevronDown, Download, FileSpreadsheet, FileText, Loader2, Printer } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/components/ui/dropdown-menu';
import type { ExportFormat } from '@/shared/export/browser';

interface ExportMenuProps {
  onExport: (_format: ExportFormat) => void | Promise<void>;
  disabled?: boolean;
  busy?: boolean;
  /** Hide the print item when the page has its own specialized print sheet button. */
  showPrint?: boolean;
}

const itemClass =
  'flex cursor-pointer items-start gap-2 rounded-[6px] px-2.5 py-2 text-[13px] text-[#182230] outline-none focus:bg-[#f7f8fa] data-[disabled]:pointer-events-none data-[disabled]:opacity-50';

function ItemLabel({ title, hint }: { title: string; hint: string }) {
  return (
    <span className="grid gap-0.5">
      <span className="font-medium">{title}</span>
      <span className="text-[11px] text-[#5a6675]">{hint}</span>
    </span>
  );
}

/** Single export dropdown used across report pages. */
export function ExportMenu({ onExport, disabled = false, busy = false, showPrint = true }: ExportMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled || busy}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-[13px] font-medium bg-white border border-[#cbd2dc] rounded-[8px] hover:border-[#0f6d5f] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6d5f]"
        >
          {busy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          {busy ? 'Menyiapkan…' : 'Ekspor'}
          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="z-50 min-w-[220px] rounded-[10px] border border-[#e2e6ec] bg-white p-1 shadow-lg"
      >
        <DropdownMenuItem className={itemClass} onSelect={() => void onExport('xlsx')}>
          <FileSpreadsheet className="mt-0.5 h-4 w-4 text-[#0f6d5f]" aria-hidden="true" />
          <ItemLabel title="Excel (.xlsx)" hint="Siap dibuka & dihitung" />
        </DropdownMenuItem>
        <DropdownMenuItem className={itemClass} onSelect={() => void onExport('csv')}>
          <FileText className="mt-0.5 h-4 w-4 text-[#5a6675]" aria-hidden="true" />
          <ItemLabel title="CSV (.csv)" hint="Pemisah titik koma" />
        </DropdownMenuItem>
        {showPrint ? (
          <>
            <DropdownMenuSeparator className="my-1 h-px bg-[#e2e6ec]" />
            <DropdownMenuItem className={itemClass} onSelect={() => void onExport('print')}>
              <Printer className="mt-0.5 h-4 w-4 text-[#12507f]" aria-hidden="true" />
              <ItemLabel title="Cetak / PDF" hint="Simpan lewat dialog cetak" />
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
