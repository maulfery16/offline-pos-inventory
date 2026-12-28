/** Feature: master-customers, Task 10.1 */
'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/shared/components/ui/alert-dialog'
import { apiFetch } from '@/core/auth/client'
import type { CustomerRow } from '@/features/customers/types'

interface CustomerDeleteDialogProps {
  customer: CustomerRow | null
  onClose: () => void
  onSuccess: () => void
}

/**
 * Renders the confirmation dialog for soft-deleting a customer.
 */
export function CustomerDeleteDialog({
  customer,
  onClose,
  onSuccess,
}: CustomerDeleteDialogProps) {
  const [loading, setLoading] = useState(false)

  async function handleConfirm() {
    if (!customer) return
    setLoading(true)
    try {
      const res = await apiFetch(`/api/customers/${customer.id}`, {
        method: 'DELETE',
      })

      if (res.ok) {
        toast.success(`Pelanggan "${customer.name}" berhasil dihapus`)
        onSuccess()
        onClose()
        return
      }

      if (res.status === 404) {
        toast.error('Pelanggan tidak ditemukan')
        onClose()
        return
      }

      const body = await res.json().catch(() => null)
      toast.error(
        (body as { error?: string } | null)?.error ??
          'Terjadi kesalahan saat menghapus pelanggan',
      )
    } catch {
      toast.error('Terjadi kesalahan jaringan. Silakan coba lagi.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AlertDialog open={customer !== null}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Hapus Pelanggan &ldquo;{customer?.name}&rdquo;?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Pelanggan ini akan dihapus dari daftar dan tidak akan muncul lagi.
            Data pelanggan tetap tersimpan di sistem dan dapat dipulihkan oleh
            administrator jika diperlukan.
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
  )
}
