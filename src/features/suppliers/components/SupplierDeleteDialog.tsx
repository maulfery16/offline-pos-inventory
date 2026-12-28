'use client';
/** Feature: master-supplier */
import { useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/shared/components/ui/alert-dialog';
import { apiFetch } from '@/core/auth/client';
import type { SupplierRow } from '@/features/suppliers/types';

interface SupplierDeleteDialogProps {
  supplier: SupplierRow | null;
  onClose: () => void;
  onSuccess: () => void;
}

/**
 * Renders the confirmation dialog for soft-deleting a supplier.
 */
export function SupplierDeleteDialog({
  supplier,
  onClose,
  onSuccess,
}: SupplierDeleteDialogProps) {
  const [loading, setLoading] = useState(false);

  async function handleConfirm() {
    if (!supplier) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/api/suppliers/${supplier.id}`, {
        method: 'DELETE',
      });

      if (res.ok) {
        toast.success(`Supplier "${supplier.name}" berhasil dihapus`);
        onSuccess();
        onClose();
        return;
      }

      if (res.status === 404) {
        toast.error('Supplier tidak ditemukan');
        onClose();
        return;
      }

      const body = await res.json().catch(() => null);
      toast.error(
        (body as { error?: string } | null)?.error ??
          'Terjadi kesalahan saat menghapus supplier',
      );
    } catch {
      toast.error('Terjadi kesalahan jaringan. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AlertDialog open={supplier !== null}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Hapus Supplier &ldquo;{supplier?.name}&rdquo;?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Supplier ini akan dihapus dari daftar dan tidak muncul lagi pada
            pemilihan supplier di barang masuk. Data tetap tersimpan di sistem
            dan dapat dipulihkan oleh administrator bila diperlukan.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose} disabled={loading}>
            Batal
          </AlertDialogCancel>
          <AlertDialogAction onClick={handleConfirm} disabled={loading}>
            {loading ? 'Menghapus…' : 'Hapus'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
