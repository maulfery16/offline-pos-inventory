'use client';

import { useEffect, useState } from 'react';
import { Loader2, Pencil, PlusCircle, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';

import { useDatabase } from '@/core/db/hooks';
import CustomerGroup from '@/core/db/models/CustomerGroup';
import { apiFetch } from '@/core/auth/client';
import { useCustomerGroups } from '@/features/customer-groups/hooks/useCustomerGroups';
import { cn } from '@/shared/utils/index';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/components/ui/alert-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/components/ui/table';
import {
  MSG_CODE_DUPLICATE,
  validateCustomerGroupDraft,
  type DraftFieldErrors,
} from '@/features/customer-groups/validateDraft';

// ---------------------------------------------------------------------------
// Types — inline row state machine (validation completed by task 7.3, CRUD by 7.4/7.5)
// ---------------------------------------------------------------------------

interface InlineRowState {
  editingId: string | null;
  isAddingNew: boolean;
  draftCode: string;
  draftName: string;
  draftDiscount: string;
  draftPriceLevel: string;
  codeError: string | null;
  nameError: string | null;
  discountError: string | null;
  priceLevelError: string | null;
}

const IDLE: InlineRowState = {
  editingId: null,
  isAddingNew: false,
  draftCode: '',
  draftName: '',
  draftDiscount: '',
  draftPriceLevel: '',
  codeError: null,
  nameError: null,
  discountError: null,
  priceLevelError: null,
};

type FieldErrors = DraftFieldErrors;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Format discount as "X.XX%" (Req 2.2) — e.g. 2.5 -> "2.50%" */
function formatDiscount(discount: number): string {
  return `${discount.toFixed(2)}%`;
}

const inputBaseClass = (hasError: string | null) =>
  cn(
    'h-8 w-full rounded-[8px] border px-2.5 text-[13px] text-[#182230] placeholder:text-[#8a94a3]',
    'focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
    'disabled:cursor-not-allowed disabled:bg-[#f2f4f7] disabled:text-[#8a94a3]',
    hasError ? 'border-[#a52b22]' : 'border-[#e2e6ec]');

// ---------------------------------------------------------------------------
// InlineReadRow (desktop) — four data columns + Actions (Req 3.1, 3.12, 4.1, 4.9)
// ---------------------------------------------------------------------------

function InlineReadRow({
  group,
  isAnyActive,
  onEdit,
  onDelete,
}: {
  group: CustomerGroup;
  isAnyActive: boolean;
  onEdit: (group: CustomerGroup) => void;
  onDelete: (group: CustomerGroup) => void;
}) {
  return (
    <TableRow>
      <TableCell className="text-[13px] font-medium text-[#182230] uppercase">
        {group.code}
      </TableCell>
      <TableCell className="text-[13px] text-[#5a6675]">
        {group.name}
      </TableCell>
      <TableCell className="text-[13px] text-[#5a6675] tabular-nums">
        {formatDiscount(group.discount)}
      </TableCell>
      <TableCell className="text-[13px] text-[#5a6675] tabular-nums">
        {group.priceLevel}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => onEdit(group)}
            disabled={isAnyActive}
            className={cn(
              'flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#5a6675] transition-colors',
              'hover:border-[#0f6d5f] hover:text-[#0f6d5f]',
              'disabled:cursor-not-allowed disabled:opacity-50',
            )}
            aria-label={`Edit ${group.code}`}
          >
            <Pencil className="h-3 w-3" />
            Edit
          </button>
          <button
            onClick={() => onDelete(group)}
            disabled={isAnyActive}
            className={cn(
              'flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#a52b22] transition-colors',
              'hover:border-[#a52b22]',
              'disabled:cursor-not-allowed disabled:opacity-50',
            )}
            aria-label={`Hapus ${group.code}`}
          >
            <Trash2 className="h-3 w-3" />
            Hapus
          </button>
        </div>
      </TableCell>
    </TableRow>
  );
}

// ---------------------------------------------------------------------------
// InlineEditRow — shared by edit and new rows (Req 3.1, 3.2, 3.3, 3.12)
// ---------------------------------------------------------------------------

function InlineEditRow({
  mode,
  initialCode,
  initialName,
  initialDiscount,
  initialPriceLevel,
  errors,
  inputRefs,
  onDraftChange,
  onSave,
  onCancel,
  saving,
}: {
  mode: 'new' | 'edit';
  initialCode: string;
  initialName: string;
  initialDiscount: string;
  initialPriceLevel: string;
  errors: FieldErrors;
  inputRefs: {
    code: { current: HTMLInputElement | null };
    name: { current: HTMLInputElement | null };
    discount: { current: HTMLInputElement | null };
    priceLevel: { current: HTMLInputElement | null };
  };
  onDraftChange: (field: 'code' | 'name' | 'discount' | 'priceLevel', value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(initialName);
  const [discount, setDiscount] = useState(initialDiscount);
  const [priceLevel, setPriceLevel] = useState(initialPriceLevel);

  // Auto-focus the "Kode" field when the new row is added (Req 3.3).
  // Only focus when the desktop table is actually visible — on mobile the
  // hidden input must not steal focus from the mobile card form.
  useEffect(() => {
    if (mode !== 'new') return;
    const el = inputRefs.code.current;
    if (el && el.offsetParent !== null) el.focus();
  }, [mode, inputRefs]);

  const isCodeImmutable = mode === 'edit';

  return (
    <TableRow className="bg-[#f8fafb]">
      {/* Kode — auto-uppercase (new); readonly/disabled (edit, code immutable) */}
      <TableCell className="py-2">
        <div className="grid gap-1">
          <input
            ref={el => {
              inputRefs.code.current = el;
            }}
            type="text"
            value={code}
            maxLength={20}
            disabled={isCodeImmutable}
            onChange={e => {
              const upper = e.target.value.toUpperCase();
              setCode(upper);
              onDraftChange('code', upper);
            }}
            className={cn(inputBaseClass(errors.code), 'uppercase')}
            placeholder="KODE"
          />
          {errors.code && (
            <p className="text-[11px] text-[#a52b22]">{errors.code}</p>
          )}
        </div>
      </TableCell>

      {/* Nama grup */}
      <TableCell className="py-2">
        <div className="grid gap-1">
          <input
            ref={el => {
              inputRefs.name.current = el;
            }}
            type="text"
            value={name}
            maxLength={100}
            onChange={e => {
              setName(e.target.value);
              onDraftChange('name', e.target.value);
            }}
            className={inputBaseClass(errors.name)}
            placeholder="Nama grup"
          />
          {errors.name && (
            <p className="text-[11px] text-[#a52b22]">{errors.name}</p>
          )}
        </div>
      </TableCell>

      {/* Potongan */}
      <TableCell className="py-2">
        <div className="grid gap-1">
          <input
            ref={el => {
              inputRefs.discount.current = el;
            }}
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            max="100"
            value={discount}
            onChange={e => {
              setDiscount(e.target.value);
              onDraftChange('discount', e.target.value);
            }}
            className={cn(inputBaseClass(errors.discount), 'tabular-nums')}
            placeholder="0.00"
          />
          {errors.discount && (
            <p className="text-[11px] text-[#a52b22]">{errors.discount}</p>
          )}
        </div>
      </TableCell>

      {/* Level harga */}
      <TableCell className="py-2">
        <div className="grid gap-1">
          <input
            ref={el => {
              inputRefs.priceLevel.current = el;
            }}
            type="number"
            inputMode="numeric"
            step="1"
            min="1"
            max="999"
            value={priceLevel}
            onChange={e => {
              setPriceLevel(e.target.value);
              onDraftChange('priceLevel', e.target.value);
            }}
            className={cn(inputBaseClass(errors.priceLevel), 'tabular-nums')}
            placeholder="1"
          />
          {errors.priceLevel && (
            <p className="text-[11px] text-[#a52b22]">{errors.priceLevel}</p>
          )}
        </div>
      </TableCell>

      {/* Actions */}
      <TableCell className="text-right py-2">
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={onSave}
            disabled={saving}
            className={cn(
              'flex items-center gap-1 rounded-[8px] bg-[#0f6d5f] px-3 py-1.5 text-[12px] font-medium text-white',
              'hover:opacity-90 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed',
            )}
          >
            {saving && <Loader2 className="h-3 w-3 animate-spin" />}
            Simpan
          </button>
          <button
            onClick={onCancel}
            disabled={saving}
            className="rounded-[8px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-50"
          >
            Batal
          </button>
        </div>
      </TableCell>
    </TableRow>
  );
}

// ---------------------------------------------------------------------------
// InlineNewRow — empty row appended at the bottom of the table (Req 3.3)
// ---------------------------------------------------------------------------

function InlineNewRow(props: Omit<Parameters<typeof InlineEditRow>[0], 'mode' | 'initialCode' | 'initialName' | 'initialDiscount' | 'initialPriceLevel'>) {
  return (
    <InlineEditRow
      {...props}
      mode="new"
      initialCode=""
      initialName=""
      initialDiscount=""
      initialPriceLevel=""
    />
  );
}

// ---------------------------------------------------------------------------
// MobileGroupForm — vertical card variant of the InlineEditRow field-set,
// used by the mobile card list (Req 2.1, task 7.7). Fully controlled by the
// parent draft state (same state machine as the desktop row), so desktop and
// mobile share validation, error text, and save/cancel handlers.
// ---------------------------------------------------------------------------

function MobileGroupForm({
  mode,
  draft,
  errors,
  mobileInputRefs,
  onDraftChange,
  onSave,
  onCancel,
  saving,
}: {
  mode: 'new' | 'edit';
  draft: { code: string; name: string; discount: string; priceLevel: string };
  errors: FieldErrors;
  mobileInputRefs: {
    code: { current: HTMLInputElement | null };
    name: { current: HTMLInputElement | null };
    discount: { current: HTMLInputElement | null };
    priceLevel: { current: HTMLInputElement | null };
  };
  onDraftChange: (field: 'code' | 'name' | 'discount' | 'priceLevel', value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const isCodeImmutable = mode === 'edit';

  const labelClass = 'text-[11px] font-medium text-[#5a6675] uppercase tracking-wide';
  const errorTextClass = 'text-[11px] text-[#a52b22]';

  return (
    <div className="grid gap-3">
      {/* Kode — auto-uppercase + autofocus (new); disabled (edit, immutable) */}
      <div className="grid gap-1">
        <label htmlFor={`mobile-code-${mode}`} className={labelClass}>Kode</label>
        <input
          id={`mobile-code-${mode}`}
          ref={el => {
            mobileInputRefs.code.current = el;
          }}
          type="text"
          value={draft.code}
          maxLength={20}
          disabled={isCodeImmutable}
          autoFocus={mode === 'new'}
          onChange={e => {
            const upper = e.target.value.toUpperCase();
            onDraftChange('code', upper);
          }}
          className={cn(inputBaseClass(errors.code), 'h-9 px-3 uppercase')}
          placeholder="KODE"
        />
        {errors.code && <p className={errorTextClass}>{errors.code}</p>}
      </div>

      {/* Nama grup */}
      <div className="grid gap-1">
        <label htmlFor={`mobile-name-${mode}`} className={labelClass}>Nama grup</label>
        <input
          id={`mobile-name-${mode}`}
          ref={el => {
            mobileInputRefs.name.current = el;
          }}
          type="text"
          value={draft.name}
          maxLength={100}
          onChange={e => onDraftChange('name', e.target.value)}
          className={cn(inputBaseClass(errors.name), 'h-9 px-3')}
          placeholder="Nama grup"
        />
        {errors.name && <p className={errorTextClass}>{errors.name}</p>}
      </div>

      {/* Potongan */}
      <div className="grid gap-1">
        <label htmlFor={`mobile-discount-${mode}`} className={labelClass}>Potongan (%)</label>
        <input
          id={`mobile-discount-${mode}`}
          ref={el => {
            mobileInputRefs.discount.current = el;
          }}
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          max="100"
          value={draft.discount}
          onChange={e => onDraftChange('discount', e.target.value)}
          className={cn(inputBaseClass(errors.discount), 'h-9 px-3 tabular-nums')}
          placeholder="0.00"
        />
        {errors.discount && <p className={errorTextClass}>{errors.discount}</p>}
      </div>

      {/* Level harga */}
      <div className="grid gap-1">
        <label htmlFor={`mobile-priceLevel-${mode}`} className={labelClass}>Level harga</label>
        <input
          id={`mobile-priceLevel-${mode}`}
          ref={el => {
            mobileInputRefs.priceLevel.current = el;
          }}
          type="number"
          inputMode="numeric"
          step="1"
          min="1"
          max="999"
          value={draft.priceLevel}
          onChange={e => onDraftChange('priceLevel', e.target.value)}
          className={cn(inputBaseClass(errors.priceLevel), 'h-9 px-3 tabular-nums')}
          placeholder="1"
        />
        {errors.priceLevel && <p className={errorTextClass}>{errors.priceLevel}</p>}
      </div>

      {/* Actions — Simpan (flex-1) + Batal (fixed width) */}
      <div className="flex gap-2">
        <button
          onClick={onSave}
          disabled={saving}
          className="flex-1 flex items-center justify-center gap-1.5 rounded-[8px] bg-[#0f6d5f] px-4 py-2 text-[13px] font-medium text-white hover:opacity-90 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Simpan
        </button>
        <button
          onClick={onCancel}
          disabled={saving}
          className="w-24 rounded-[8px] border border-[#e2e6ec] px-4 py-2 text-[13px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-50"
        >
          Batal
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// GrupPelangganPage
// ---------------------------------------------------------------------------

export default function GrupPelangganPage() {
  const db = useDatabase();
  const { groups, isLoading } = useCustomerGroups();

  const [state, setState] = useState<InlineRowState>(IDLE);
  const [saving, setSaving] = useState(false);
  const [deletingGroup, setDeletingGroup] = useState<CustomerGroup | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Refs for focus-on-error (Req 3.9) — order: Kode → Grup → Potongan → Level Harga
  const [inputRefs] = useState(() => ({
    code: { current: null as HTMLInputElement | null },
    name: { current: null as HTMLInputElement | null },
    discount: { current: null as HTMLInputElement | null },
    priceLevel: { current: null as HTMLInputElement | null },
  }));

  // Mirror refs for the mobile card form (task 7.7) — desktop and mobile
  // inputs are both mounted (CSS-hidden), so each needs its own ref.
  const [mobileInputRefs] = useState(() => ({
    code: { current: null as HTMLInputElement | null },
    name: { current: null as HTMLInputElement | null },
    discount: { current: null as HTMLInputElement | null },
    priceLevel: { current: null as HTMLInputElement | null },
  }));

  const isAnyActive = state.isAddingNew || state.editingId !== null;

  // -------------------------------------------------------------------------
  // Draft + error handlers (error clears on typing — Req 6.5, full rules in 7.3)
  // -------------------------------------------------------------------------

  const handleDraftChange = (
    field: 'code' | 'name' | 'discount' | 'priceLevel',
    value: string,
  ) => {
    setState(prev => {
      const next: InlineRowState = { ...prev };
      switch (field) {
        case 'code':
          next.draftCode = value;
          if (next.codeError) next.codeError = null;
          break;
        case 'name':
          next.draftName = value;
          if (next.nameError) next.nameError = null;
          break;
        case 'discount':
          next.draftDiscount = value;
          if (next.discountError) next.discountError = null;
          break;
        case 'priceLevel':
          next.draftPriceLevel = value;
          if (next.priceLevelError) next.priceLevelError = null;
          break;
      }
      return next;
    });
  };

  // -------------------------------------------------------------------------
  // Start / cancel handlers
  // -------------------------------------------------------------------------

  const handleStartAdd = () => {
    setState({ ...IDLE, isAddingNew: true });
  };

  const handleStartEdit = (group: CustomerGroup) => {
    setState({
      editingId: group.id,
      isAddingNew: false,
      draftCode: group.code,
      draftName: group.name,
      draftDiscount: group.discount.toFixed(2),
      draftPriceLevel: String(group.priceLevel),
      codeError: null,
      nameError: null,
      discountError: null,
      priceLevelError: null,
    });
  };

  const handleCancel = () => {
    setState(IDLE);
  };

  // -------------------------------------------------------------------------
  // Draft validation (Req 3.4–3.10) — runs on Simpan, collects ALL field errors
  // simultaneously, focuses the first invalid field. Code is immutable in edit
  // mode, so only name/discount/priceLevel are validated there.
  // -------------------------------------------------------------------------

  const runDraftValidation = (
    mode: 'new' | 'edit',
  ): { code: string; name: string; discount: number; priceLevel: number } | null => {
    const result = validateCustomerGroupDraft(mode, {
      code: state.draftCode,
      name: state.draftName,
      discount: state.draftDiscount,
      priceLevel: state.draftPriceLevel,
    });

    if (result.ok) {
      const code = result.values.code ?? '';
      return {
        code,
        name: result.values.name,
        discount: result.values.discount,
        priceLevel: result.values.priceLevel,
      };
    }

    const fieldErrors: DraftFieldErrors = result.errors;

    setState(prev => ({
      ...prev,
      codeError: fieldErrors.code,
      nameError: fieldErrors.name,
      discountError: fieldErrors.discount,
      priceLevelError: fieldErrors.priceLevel,
    }));

    // Focus the first invalid field (Req 3.9). Code is disabled in edit
    // mode, so skip straight to the next invalid field. Desktop and mobile
    // inputs are both mounted (CSS-hidden) — focus whichever is visible.
    const focusOrder: Array<['code' | 'name' | 'discount' | 'priceLevel', string | null]> = [
      ['code', fieldErrors.code],
      ['name', fieldErrors.name],
      ['discount', fieldErrors.discount],
      ['priceLevel', fieldErrors.priceLevel],
    ];
    for (const [field, error] of focusOrder) {
      if (error && !(mode === 'edit' && field === 'code')) {
        const desktop = inputRefs[field].current;
        if (desktop && desktop.offsetParent !== null) {
          desktop.focus();
        } else {
          mobileInputRefs[field].current?.focus();
        }
        break;
      }
    }
    return null;
  };

  /**
   * 409 duplicate-code handler (Req 3.13) — shows "Kode sudah digunakan"
   * under the code field and keeps the row open. Task 7.4 save handlers call
   * this when the API responds 409:
   *
   *   if (res.status === 409) { applyServerCodeError(); return; }
   */
  const applyServerCodeError = (message?: string) => {
    setState(prev => ({
      ...prev,
      codeError: message ?? MSG_CODE_DUPLICATE,
    }));
    inputRefs.code.current?.focus();
  };

  // -------------------------------------------------------------------------
  // Save handlers (Req 3.10, 4.6, 4.7) — validate → API → WatermelonDB
  // -------------------------------------------------------------------------

  const handleSaveNew = async () => {
    const values = runDraftValidation('new');
    if (!values) return;

    setSaving(true);
    try {
      const res = await apiFetch('/api/customer-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: values.code,
          name: values.name,
          discount: values.discount,
          priceLevel: values.priceLevel,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        if (res.status === 409) {
          applyServerCodeError(err.error);
          return;
        }
        throw new Error(err.error ?? 'Gagal menyimpan grup pelanggan');
      }

      const created = (await res.json()) as {
        id: string;
        tenantId: string;
        code: string;
        name: string;
        discount: number | string;
        priceLevel: number;
      };

      // Write to WatermelonDB — non-blocking, sync reconciles on failure
      if (db) {
        try {
          await db.write(async () => {
            await db.collections.get<CustomerGroup>('customer_groups').create(record => {
              record._raw.id = created.id;
              const r = record as unknown as Record<string, unknown>;
              r.tenantId = created.tenantId ?? '';
              r.code = created.code;
              r.name = created.name;
              r.discount = Number(created.discount);
              r.priceLevel = created.priceLevel;
              r.createdAt = new Date();
              r.updatedAt = new Date();
              r.deletedAt = null;
            });
          });
        } catch {
          // non-blocking
        }
      }

      setState(IDLE);
      toast.success(`Grup "${created.code}" berhasil ditambahkan`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Gagal menyimpan grup. Periksa koneksi dan coba lagi.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (group: CustomerGroup) => {
    const values = runDraftValidation('edit');
    if (!values) return;

    setSaving(true);
    try {
      const res = await apiFetch(`/api/customer-groups/${group.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: values.name,
          discount: values.discount,
          priceLevel: values.priceLevel,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        if (res.status === 409) {
          applyServerCodeError(err.error);
          return;
        }
        throw new Error(err.error ?? 'Gagal menyimpan perubahan');
      }

      const updated = (await res.json()) as {
        name: string;
        discount: number | string;
        priceLevel: number;
      };

      // Update WatermelonDB — non-blocking, sync reconciles on failure
      if (db) {
        try {
          await db.write(async () => {
            await group.update(record => {
              const r = record as unknown as Record<string, unknown>;
              r.name = updated.name;
              r.discount = Number(updated.discount);
              r.priceLevel = updated.priceLevel;
              r.updatedAt = new Date();
            });
          });
        } catch {
          // non-blocking
        }
      }

      setState(IDLE);
      toast.success(`Grup "${group.code}" berhasil diperbarui`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Gagal menyimpan perubahan. Periksa koneksi dan coba lagi.',
      );
    } finally {
      setSaving(false);
    }
  };

  // -------------------------------------------------------------------------
  // Delete handlers (Req 5.1–5.6) — AlertDialog confirmation → API DELETE →
  // WatermelonDB soft delete via markAsDeleted() (Req 8.5).
  // -------------------------------------------------------------------------

  const handleDelete = (group: CustomerGroup) => {
    setDeletingGroup(group);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingGroup) return;
    const target = deletingGroup;
    setIsDeleting(true);
    try {
      const res = await apiFetch(`/api/customer-groups/${target.id}`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        // 400: grup masih digunakan pelanggan aktif — pesan dari server (Req 5.4).
        // Errors lain (network/server) — pesan umum (Req 5.5). Tutup dialog.
        const err = await res.json().catch(() => ({})) as { error?: string };
        setDeletingGroup(null);
        if (res.status === 400 && err.error) {
          toast.error(err.error);
        } else {
          toast.error(err.error ?? 'Gagal menghapus grup. Periksa koneksi dan coba lagi.');
        }
        return;
      }

      // 204 success — soft delete lokal via markAsDeleted (Req 8.5).
      if (db) {
        try {
          await db.write(async () => {
            await target.markAsDeleted();
          });
        } catch {
          // non-blocking: sync reconciles
        }
      }

      setDeletingGroup(null);
      toast.success(`Grup "${target.code}" berhasil dihapus`);
    } catch {
      setDeletingGroup(null);
      toast.error('Gagal menghapus grup. Periksa koneksi dan coba lagi.');
    } finally {
      setIsDeleting(false);
    }
  };

  const errors: FieldErrors = {
    code: state.codeError,
    name: state.nameError,
    discount: state.discountError,
    priceLevel: state.priceLevelError,
  };

  // -------------------------------------------------------------------------
  // Tambah Grup button — disabled while editing/adding (Req 3.12)
  // -------------------------------------------------------------------------

  const TambahButton = ({ className }: { className?: string }) => (
    <button
      onClick={handleStartAdd}
      disabled={isAnyActive}
      className={cn(
        'flex items-center gap-1.5 rounded-[10px] px-3 py-2 text-[13px] font-medium text-white bg-[#0f6d5f] transition-opacity hover:opacity-90 active:opacity-80',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      <PlusCircle className="h-4 w-4" />
      Tambah Grup
    </button>
  );

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-5">
        {/* Header */}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#182230]">Master Data Grup Pelanggan</h2>
            <p className="mt-0.5 text-[12px] text-[#5a6675]">
              Kelola klasifikasi pelanggan beserta potongan dan level harga.
            </p>
          </div>
          <TambahButton />
        </div>

        {/* Loading */}
        {isLoading ? (
          <div className="flex items-center justify-center py-12 text-[#5a6675]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Memuat…
          </div>
        ) : groups.length === 0 && !state.isAddingNew ? (
          /* Empty state (full version in task 7.6) */
          <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
            <Users className="h-10 w-10 text-[#c7cdd6]" />
            <p className="text-[13px] text-[#8a94a3]">
              Belum ada grup pelanggan. Tambahkan grup pertama.
            </p>
            <TambahButton />
          </div>
        ) : (
          <>
            {/* Desktop table — four data columns + actions */}
            <div className="hidden sm:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-[12px]">Kode</TableHead>
                    <TableHead className="text-[12px]">Grup</TableHead>
                    <TableHead className="text-[12px]">Potongan</TableHead>
                    <TableHead className="text-[12px]">Level Harga</TableHead>
                    <TableHead className="text-[12px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groups.map(group =>
                    state.editingId === group.id ? (
                      <InlineEditRow
                        key={group.id}
                        mode="edit"
                        initialCode={group.code}
                        initialName={group.name}
                        initialDiscount={group.discount.toFixed(2)}
                        initialPriceLevel={String(group.priceLevel)}
                        errors={errors}
                        inputRefs={inputRefs}
                        onDraftChange={handleDraftChange}
                        onSave={() => void handleSaveEdit(group)}
                        onCancel={handleCancel}
                        saving={saving}
                      />
                    ) : (
                      <InlineReadRow
                        key={group.id}
                        group={group}
                        isAnyActive={isAnyActive}
                        onEdit={handleStartEdit}
                        onDelete={handleDelete}
                      />
                    ),
                  )}
                  {state.isAddingNew && (
                    <InlineNewRow
                      errors={errors}
                      inputRefs={inputRefs}
                      onDraftChange={handleDraftChange}
                      onSave={() => void handleSaveNew()}
                      onCancel={handleCancel}
                      saving={saving}
                    />
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Mobile card list (task 7.7 — full edit/new parity with desktop) */}
            <ul className="sm:hidden -mx-5 divide-y divide-[#e2e6ec] list-none m-0 p-0 border-t border-[#e2e6ec]">
              {groups.map(group => {
                const isEditing = state.editingId === group.id;
                return (
                  <li key={group.id} className="px-5 py-4 grid gap-3">
                    {isEditing ? (
                      /* Edit mode mobile — same handlers as desktop row */
                      <div className="rounded-[10px] bg-[#f8fafb] p-0.5">
                        <MobileGroupForm
                          mode="edit"
                          draft={{
                            code: state.draftCode,
                            name: state.draftName,
                            discount: state.draftDiscount,
                            priceLevel: state.draftPriceLevel,
                          }}
                          errors={errors}
                          mobileInputRefs={mobileInputRefs}
                          onDraftChange={handleDraftChange}
                          onSave={() => void handleSaveEdit(group)}
                          onCancel={handleCancel}
                          saving={saving}
                        />
                      </div>
                    ) : (
                      <>
                        <div className="grid gap-1">
                          <p className="m-0 text-[14px] font-semibold text-[#182230] uppercase">
                            {group.code}
                          </p>
                          <p className="m-0 text-[13px] text-[#5a6675]">{group.name}</p>
                          <div className="flex gap-4 text-[13px] text-[#5a6675] tabular-nums">
                            <span>Potongan: {formatDiscount(group.discount)}</span>
                            <span>Level Harga: {group.priceLevel}</span>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleStartEdit(group)}
                            disabled={isAnyActive}
                            className="flex items-center gap-1.5 rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            onClick={() => handleDelete(group)}
                            disabled={isAnyActive}
                            className="rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#a52b22] hover:border-[#a52b22] hover:bg-[#fff5f5] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Hapus
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
              {state.isAddingNew && (
                <li className="px-5 py-4 bg-[#f8fafb]">
                  <MobileGroupForm
                    mode="new"
                    draft={{
                      code: state.draftCode,
                      name: state.draftName,
                      discount: state.draftDiscount,
                      priceLevel: state.draftPriceLevel,
                    }}
                    errors={errors}
                    mobileInputRefs={mobileInputRefs}
                    onDraftChange={handleDraftChange}
                    onSave={() => void handleSaveNew()}
                    onCancel={handleCancel}
                    saving={saving}
                  />
                </li>
              )}
            </ul>
          </>
        )}
      </div>

      {/* Delete confirmation dialog (Req 5.1) — nama + kode grup */}
      <AlertDialog
        open={deletingGroup !== null}
        onOpenChange={open => {
          if (!open && !isDeleting) setDeletingGroup(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[15px] font-semibold text-[#182230]">
              Hapus grup &ldquo;{deletingGroup?.name}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px] text-[#5a6675]">
              Kode: <span className="font-medium uppercase">{deletingGroup?.code}</span>.
              Grup akan dihapus dari daftar. Grup yang masih digunakan pelanggan aktif
              tidak dapat dihapus.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => setDeletingGroup(null)}
              disabled={isDeleting}
            >
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDeleteConfirm()}
              disabled={isDeleting}
              className={cn(isDeleting && 'cursor-not-allowed opacity-60')}
            >
              {isDeleting && <Loader2 className="mr-1.5 inline h-3.5 w-3.5 animate-spin" />}
              Konfirmasi
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
