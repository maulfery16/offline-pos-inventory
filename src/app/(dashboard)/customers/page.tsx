/** Feature: master-customers, Task 11.1 */
'use client';

import { useEffect, useState, startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { BookUser, PlusCircle } from 'lucide-react';

import { decodeSessionRole } from '@/core/auth/client';
import { CustomerTable } from '@/features/customers/components/CustomerTable';
import { CustomerDeleteDialog } from '@/features/customers/components/CustomerDeleteDialog';
import type { CustomerRow } from '@/features/customers/types';

export default function CustomersPage() {
  const router = useRouter();

  // --- Role guard -----------------------------------------------------------
  const [roleChecked, setRoleChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const role = decodeSessionRole();
    if (role !== 'admin' && role !== 'owner') {
      router.replace('/');
    } else {
      startTransition(() => setIsAdmin(true));
    }
    startTransition(() => setRoleChecked(true));
  }, [router]);

  // --- Delete dialog state --------------------------------------------------
  const [deleteTarget, setDeleteTarget] = useState<CustomerRow | null>(null);

  // --- Refresh key — remounts CustomerTable to reset its internal state -----
  const [refreshKey, setRefreshKey] = useState(0);

  // --- Handlers -------------------------------------------------------------
  const handleEdit = (customer: CustomerRow) => {
    router.push(`/customers/${customer.id}/edit`);
  };

  const handleDelete = (customer: CustomerRow) => {
    setDeleteTarget(customer);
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
            onClick={() => router.push('/customers/new')}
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

      {/* Delete dialog */}
      <CustomerDeleteDialog
        customer={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onSuccess={handleDeleteSuccess}
      />
    </div>
  );
}
