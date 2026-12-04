/** Feature: master-pelanggan, Task 11.1 */
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookUser, PlusCircle } from 'lucide-react';

import { decodeSessionRole } from '@/core/auth/client';
import { CustomerTable } from '@/features/customers/components/CustomerTable';
import { CustomerFormDialog } from '@/features/customers/components/CustomerFormDialog';
import { CustomerDeleteDialog } from '@/features/customers/components/CustomerDeleteDialog';
import type { CustomerRow } from '@/features/customers/types';

export default function PelangganPage() {
  const router = useRouter();

  // --- Role guard -----------------------------------------------------------
  const [roleChecked, setRoleChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const role = decodeSessionRole();
    if (role !== 'admin') {
      router.replace('/');
    } else {
      setIsAdmin(true);
    }
    setRoleChecked(true);
  }, [router]);

  // --- Form dialog state ----------------------------------------------------
  const [formDialog, setFormDialog] = useState<{
    mode: 'tambah' | 'edit';
    record: CustomerRow | null;
    open: boolean;
  }>({ mode: 'tambah', record: null, open: false });

  // --- Delete dialog state --------------------------------------------------
  const [deleteTarget, setDeleteTarget] = useState<CustomerRow | null>(null);

  // --- Refresh key — remounts CustomerTable to reset its internal state -----
  const [refreshKey, setRefreshKey] = useState(0);

  // --- Handlers -------------------------------------------------------------
  const handleTambah = () => {
    setFormDialog({ mode: 'tambah', record: null, open: true });
  };

  const handleEdit = (customer: CustomerRow) => {
    setFormDialog({ mode: 'edit', record: customer, open: true });
  };

  const handleDelete = (customer: CustomerRow) => {
    setDeleteTarget(customer);
  };

  const handleFormSuccess = () => {
    setRefreshKey(k => k + 1);
  };

  const handleDeleteSuccess = () => {
    setRefreshKey(k => k + 1);
  };

  // --- Guard: don't render until role check is done ------------------------
  if (!roleChecked || !isAdmin) return null;

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-5">
        {/* Header */}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <BookUser className="mt-0.5 h-5 w-5 shrink-0 text-[#0f6d5f]" />
            <div>
              <h2 className="text-[15px] font-semibold text-[#182230]">
                Master Data Pelanggan
              </h2>
              <p className="mt-0.5 text-[12px] text-[#5a6675]">
                Kelola data pelanggan untuk transaksi POS.
              </p>
            </div>
          </div>
          <button
            onClick={handleTambah}
            className="flex items-center gap-1.5 rounded-[10px] bg-[#0f6d5f] px-3 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 active:opacity-80"
          >
            <PlusCircle className="h-4 w-4" />
            Tambah Pelanggan
          </button>
        </div>

        {/* Table */}
        <CustomerTable
          key={refreshKey}
          onEdit={handleEdit}
          onDelete={handleDelete}
        />
      </div>

      {/* Form dialog (tambah + edit) */}
      <CustomerFormDialog
        mode={formDialog.mode}
        open={formDialog.open}
        onOpenChange={open => setFormDialog(prev => ({ ...prev, open }))}
        record={formDialog.record}
        onSuccess={handleFormSuccess}
      />

      {/* Delete dialog */}
      <CustomerDeleteDialog
        customer={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onSuccess={handleDeleteSuccess}
      />
    </div>
  );
}
