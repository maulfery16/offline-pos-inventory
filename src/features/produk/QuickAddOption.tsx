'use client';
import { useState, type FormEvent } from 'react';
import { Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';
import { useDatabase } from '@/core/db/hooks';
import { syncDatabase } from '@/core/sync';
import { newCategorySchema } from '@/features/categories/schemas';
import { newBrandSchema } from '@/features/brands/schemas';
import { newUnitSchema } from '@/features/units/schemas';
import { newSupplierSchema } from '@/features/suppliers/schemas';
import { Input } from '@/shared/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/shared/components/ui/dialog';
import { cn } from '@/shared/utils';

export type OptionKind = 'category' | 'brand' | 'unit' | 'supplier';

export interface CreatedOption {
  id: string;
  /** Khusus satuan. */
  code: string | null;
  /** Null untuk satuan yang tidak diberi keterangan. */
  name: string | null;
}

interface QuickAddConfig {
  endpoint: string;
  buttonLabel: string;
  title: string;
  description: string;
  primaryLabel: string;
  primaryPlaceholder: string;
  primaryMaxLength: number;
  /** Master data stored in uppercase (unit/category/brand); suppliers keep their case. */
  uppercase: boolean;
  secondaryLabel?: string;
  secondaryPlaceholder?: string;
  secondaryMaxLength?: number;
  success: (_value: string) => string;
}

const CONFIG: Record<OptionKind, QuickAddConfig> = {
  category: {
    endpoint: '/api/categories',
    buttonLabel: 'Tambah jenis baru',
    title: 'Tambah Jenis',
    description: 'Jenis baru langsung dipilih pada produk ini.',
    primaryLabel: 'Nama Jenis',
    primaryPlaceholder: 'Contoh: MAKANAN INSTAN',
    primaryMaxLength: 100,
    uppercase: true,
    success: (name) => `Jenis "${name}" berhasil ditambahkan`,
  },
  brand: {
    endpoint: '/api/brands',
    buttonLabel: 'Tambah merek baru',
    title: 'Tambah Merek',
    description: 'Merek baru langsung dipilih pada produk ini.',
    primaryLabel: 'Nama Merek',
    primaryPlaceholder: 'Contoh: INDOFOOD',
    primaryMaxLength: 100,
    uppercase: true,
    success: (name) => `Merek "${name}" berhasil ditambahkan`,
  },
  unit: {
    endpoint: '/api/units',
    buttonLabel: 'Tambah satuan baru',
    title: 'Tambah Satuan',
    description: 'Satuan baru langsung dipilih sebagai satuan dasar.',
    primaryLabel: 'Kode Satuan',
    primaryPlaceholder: 'Contoh: PCS',
    primaryMaxLength: 50,
    uppercase: true,
    secondaryLabel: 'Keterangan (opsional)',
    secondaryPlaceholder: 'Contoh: Pieces',
    secondaryMaxLength: 200,
    success: (code) => `Satuan "${code}" berhasil ditambahkan`,
  },
  supplier: {
    endpoint: '/api/suppliers',
    buttonLabel: 'Tambah supplier baru',
    title: 'Tambah Supplier',
    description: 'Supplier baru langsung dipilih pada penerimaan ini.',
    primaryLabel: 'Nama Supplier',
    primaryPlaceholder: 'Contoh: PT Sumber Makmur',
    primaryMaxLength: 255,
    uppercase: false,
    secondaryLabel: 'Nomor Telepon (opsional)',
    secondaryPlaceholder: 'Contoh: 0812 3456 7890',
    secondaryMaxLength: 30,
    success: (name) => `Supplier "${name}" berhasil ditambahkan`,
  },
};

interface QuickAddOptionProps {
  kind: OptionKind;
  onCreated: (_option: CreatedOption) => void;
}

/** Tombol + dialog tambah cepat master data dari form produk. */
export function QuickAddOption({ kind, onCreated }: QuickAddOptionProps) {
  const config = CONFIG[kind];
  const isUnit = kind === 'unit';
  const db = useDatabase();
  const [open, setOpen] = useState(false);
  const [primary, setPrimary] = useState('');
  const [secondary, setSecondary] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setPrimary('');
    setSecondary('');
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (saving) return;
    if (!next) reset();
    setOpen(next);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation(); // jangan men-trigger submit form produk induk (portal React tetap bubble)

    const normalized = config.uppercase ? primary.trim().toUpperCase() : primary.trim();
    const parsed = isUnit
      ? newUnitSchema.safeParse({ code: normalized, name: secondary.trim() || undefined })
      : kind === 'category'
        ? newCategorySchema.safeParse({ name: normalized })
        : kind === 'supplier'
          ? newSupplierSchema.safeParse({
              name: normalized,
              phone: secondary.trim() || undefined,
            })
          : newBrandSchema.safeParse({ name: normalized });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Input tidak valid');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch(config.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isUnit
            ? { code: normalized, name: secondary.trim() || undefined }
            : kind === 'supplier'
              ? { name: normalized, phone: secondary.trim() || undefined }
              : { name: normalized },
        ),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.status === 409) {
          setError(err.error ?? `${config.primaryLabel} sudah digunakan`);
          return;
        }
        throw new Error(
          err.error ?? `Gagal menyimpan ${isUnit ? 'satuan' : kind === 'category' ? 'jenis' : kind === 'supplier' ? 'supplier' : 'merek'}`,
        );
      }

      const created = (await res.json()) as { id: string; code?: string | null; name?: string | null };
      if (db) void syncDatabase(db);
      toast.success(config.success(isUnit ? (created.code ?? normalized) : (created.name ?? normalized)));
      onCreated({
        id: created.id,
        code: created.code ?? null,
        name: created.name ?? null,
      });
      reset();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan. Coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={config.buttonLabel}
        title={config.buttonLabel}
        className={cn(
          'flex min-h-[44px] w-11 flex-none items-center justify-center rounded-[10px] border border-[#cbd2dc] bg-white text-[#5a6675] transition-colors',
          'hover:border-[#0f6d5f] hover:text-[#0f6d5f]',
          'focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]',
        )}
      >
        <Plus className="h-4 w-4" />
      </button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="w-[min(440px,92vw)] max-w-none gap-0 p-0 bg-white border border-[#e2e6ec] rounded-[14px] shadow-none">
          <form onSubmit={(e) => void handleSubmit(e)}>
            <div className="grid gap-3 p-5">
              <DialogTitle className="m-0 text-[15px] font-semibold text-[#182230]">
                {config.title}
              </DialogTitle>
              <DialogDescription className="m-0 text-[13px] text-[#5a6675]">
                {config.description}
              </DialogDescription>
              <Input
                autoFocus
                label={config.primaryLabel}
                required
                maxLength={config.primaryMaxLength}
                value={primary}
                onChange={(e) => {
                  setPrimary(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={config.primaryPlaceholder}
                error={error ?? undefined}
                className={config.uppercase ? 'uppercase' : undefined}
                fullWidth
              />
              {config.secondaryLabel && (
                <Input
                  label={config.secondaryLabel}
                  maxLength={config.secondaryMaxLength}
                  value={secondary}
                  onChange={(e) => setSecondary(e.target.value)}
                  placeholder={config.secondaryPlaceholder}
                  fullWidth
                />
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#e2e6ec] px-5 py-3">
              <button
                type="button"
                onClick={() => handleOpenChange(false)}
                disabled={saving}
                className="min-h-[40px] rounded-[10px] border border-[#e2e6ec] px-4 text-[13px] text-[#5a6675] transition-colors hover:border-[#182230] disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex min-h-[40px] items-center gap-1.5 rounded-[10px] bg-[#0f6d5f] px-4 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Simpan
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
