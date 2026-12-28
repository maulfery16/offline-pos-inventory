'use client';
/** Feature: master-supplier — read-only receipt detail */
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/shared/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/components/ui/table';
import { formatDate, formatIDR } from '@/shared/utils';
import type { InboundReceipt } from '@/features/inventory/types';

interface InboundReceiptDetailDialogProps {
  receipt: InboundReceipt | null;
  onClose: () => void;
}

/**
 * Renders a read-only dialog with inbound receipt header and line details.
 */
export function InboundReceiptDetailDialog({
  receipt,
  onClose,
}: InboundReceiptDetailDialogProps) {
  return (
    <Dialog open={receipt !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className={
          'w-[min(520px,100vw)] max-w-none gap-0 overflow-hidden border border-[#e2e6ec] bg-white p-0 shadow-none max-sm:inset-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none'
        }
        aria-describedby="receipt-detail-description"
      >
        <div className="flex max-h-[90dvh] flex-col max-sm:h-[100dvh] max-sm:max-h-none">
          <div className="flex-none border-b border-[#e2e6ec] px-5 pb-3 pr-12 pt-5">
            <DialogTitle className="text-[17px] font-semibold text-[#182230]">
              {receipt?.invoiceNumber ?? 'Detail penerimaan'}
            </DialogTitle>
            <DialogDescription
              id="receipt-detail-description"
              className="mt-1 text-[13px] text-[#5a6675]"
            >
              {receipt
                ? `${formatDate(receipt.receivedDate)} · ${receipt.supplier.code} ${receipt.supplier.name}`
                : ''}
            </DialogDescription>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {receipt && (
              <>
                <dl className="m-0 grid grid-cols-2 gap-3 text-[13px]">
                  <div>
                    <dt className="text-[#8a94a3]">Gudang tujuan</dt>
                    <dd className="m-0 font-medium text-[#182230]">{receipt.branch.name}</dd>
                  </div>
                  <div>
                    <dt className="text-[#8a94a3]">Total HPP</dt>
                    <dd className="m-0 font-medium tabular-nums text-[#182230]">
                      {receipt.totalQty} unit · {formatIDR(receipt.totalCogs)}
                    </dd>
                  </div>
                  {receipt.discountAmount > 0 && (
                    <div>
                      <dt className="text-[#8a94a3]">Diskon faktur</dt>
                      <dd className="m-0 font-medium tabular-nums text-[#182230]">
                        − {formatIDR(receipt.discountAmount)}
                      </dd>
                    </div>
                  )}
                  {receipt.freightCost > 0 && (
                    <div>
                      <dt className="text-[#8a94a3]">Ongkos kirim</dt>
                      <dd className="m-0 font-medium tabular-nums text-[#182230]">
                        + {formatIDR(receipt.freightCost)}
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="mt-4 hidden overflow-x-auto sm:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-[12px]">Produk</TableHead>
                        <TableHead className="text-[12px]">Batch</TableHead>
                        <TableHead className="text-[12px] text-right">Qty</TableHead>
                        <TableHead className="text-[12px] text-right">HPP</TableHead>
                        <TableHead className="text-[12px] text-right">Subtotal</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {receipt.lines.map((line) => (
                        <TableRow key={line.id}>
                          <TableCell className="text-[13px]">
                            <p className="m-0 font-medium text-[#182230]">{line.productName}</p>
                            <p className="m-0 font-mono text-[11px] text-[#8a94a3]">
                              {line.productSku}
                            </p>
                            {line.discountAmount > 0 && (
                              <p className="m-0 text-[11px] text-[#8a94a3]">
                                Diskon {formatIDR(line.discountAmount)}
                              </p>
                            )}
                          </TableCell>
                          <TableCell className="text-[12px] text-[#5a6675]">
                            <p className="m-0">{line.batchNumber || '—'}</p>
                            <p className="m-0 text-[11px] text-[#8a94a3]">
                              {line.expiryDate
                                ? `ED ${formatDate(line.expiryDate)}`
                                : 'Tanpa ED'}
                              {line.bonusQty > 0 ? ` · bonus ${line.bonusQty}` : ''}
                            </p>
                          </TableCell>
                          <TableCell className="text-right text-[13px] tabular-nums text-[#182230]">
                            {line.qty}
                          </TableCell>
                          <TableCell className="text-right text-[13px] tabular-nums text-[#5a6675]">
                            {formatIDR(line.unitCost)}
                          </TableCell>
                          <TableCell className="text-right text-[13px] tabular-nums text-[#182230]">
                            {formatIDR(line.subtotal)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {/* Mobile line cards */}
                <ul className="m-0 mt-4 grid list-none gap-3 p-0 sm:hidden">
                  {receipt.lines.map((line) => (
                    <li
                      key={line.id}
                      className="grid gap-1 border-b border-[#e2e6ec] pb-3 last:border-0 last:pb-0"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="m-0 text-[14px] font-semibold text-[#182230]">
                            {line.productName}
                          </p>
                          <p className="m-0 font-mono text-[11px] text-[#8a94a3]">
                            {line.productSku}
                          </p>
                        </div>
                        <strong className="flex-none text-[13px] tabular-nums text-[#182230]">
                          {formatIDR(line.subtotal)}
                        </strong>
                      </div>
                      <p className="m-0 text-[12px] text-[#5a6675]">
                        {line.qty} × {formatIDR(line.unitCost)}
                        {line.batchNumber ? ` · ${line.batchNumber}` : ''}
                        {line.expiryDate ? ` · ED ${formatDate(line.expiryDate)}` : ''}
                        {line.bonusQty > 0 ? ` · bonus ${line.bonusQty}` : ''}
                        {line.discountAmount > 0
                          ? ` · diskon ${formatIDR(line.discountAmount)}`
                          : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div className="flex flex-none justify-end border-t border-[#e2e6ec] bg-white px-5 py-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-[10px] border border-[#e2e6ec] px-4 text-[13px] text-[#5a6675] transition-colors hover:border-[#182230]"
            >
              Tutup
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
