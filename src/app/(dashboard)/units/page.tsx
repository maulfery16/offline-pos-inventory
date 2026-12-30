'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Pencil, PlusCircle, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { apiFetch } from '@/core/auth/client';
import { useUnits, type UnitRow } from '@/features/units/hooks/useUnits';
import { editUnitSchema, newUnitSchema } from '@/features/units/schemas';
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
import { TablePagination } from '@/shared/components/ui/table-pagination';
import type { PageSize } from '@/shared/utils/pagination';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface InlineRowState {
  editingId: string | null;
  isAddingNew: boolean;
  draftCode: string;
  draftName: string;
  codeError: string | null;
}

const IDLE: InlineRowState = {
  editingId: null,
  isAddingNew: false,
  draftCode: '',
  draftName: '',
  codeError: null,
};

// ---------------------------------------------------------------------------
// InlineReadRow
// ---------------------------------------------------------------------------

function InlineReadRow({
  unit,
  isAnyActive,
  onEdit,
  onDelete,
}: {
  unit: UnitRow;
  isAnyActive: boolean;
  onEdit: (_e: UnitRow) => void;
  onDelete: (_e: UnitRow) => void;
}) {
  return (
    <TableRow>
      <TableCell className="px-3 py-2.5 text-[13px] font-medium text-[#182230] uppercase">
        {unit.code}
      </TableCell>
      <TableCell className="px-3 py-2.5 text-[13px] text-[#5a6675]">
        {unit.name ?? '-'}
      </TableCell>
      <TableCell className="px-3 py-2.5 text-right">
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => onEdit(unit)}
            disabled={isAnyActive}
            className={cn(
              'flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#5a6675] transition-colors',
              'hover:border-[#0f6d5f] hover:text-[#0f6d5f]',
              'disabled:cursor-not-allowed disabled:opacity-40',
            )}
            aria-label={`Edit ${unit.code}`}
          >
            <Pencil className="h-3 w-3" />
            Edit
          </button>
          <button
            onClick={() => onDelete(unit)}
            disabled={isAnyActive}
            className={cn(
              'flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#a52b22] transition-colors',
              'hover:border-[#a52b22]',
              'disabled:cursor-not-allowed disabled:opacity-40',
            )}
            aria-label={`Hapus ${unit.code}`}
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
// InlineEditRow
// ---------------------------------------------------------------------------

function InlineEditRow({
  initialCode,
  initialName,
  codeError,
  onCodeChange,
  onSave,
  onCancel,
  saving,
  maxCode,
}: {
  initialCode: string;
  initialName: string;
  codeError: string | null;
  onCodeChange: (_val: string) => void;
  onSave: (_code: string, _name: string) => void;
  onCancel: () => void;
  saving: boolean;
  maxCode: number;
}) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(initialName);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    codeRef.current?.focus();
  }, []);

  const handleCodeChange = (val: string) => {
    setCode(val);
    onCodeChange(val);
  };

  return (
    <TableRow className="bg-[#f8fafb]">
      <TableCell className="px-3 py-2">
        <div className="grid gap-1">
          <input
            ref={codeRef}
            type="text"
            value={code}
            maxLength={maxCode}
            onChange={e => handleCodeChange(e.target.value)}
            className={cn(
              'h-8 w-full rounded-[8px] border px-2.5 text-[13px] text-[#182230] placeholder:text-[#8a94a3] uppercase',
              'focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
              codeError ? 'border-[#a52b22]' : 'border-[#e2e6ec]',
            )}
          />
          {codeError && (
            <p className="text-[11px] text-[#a52b22]">{codeError}</p>
          )}
        </div>
      </TableCell>
      <TableCell className="px-3 py-2">
        <input
          type="text"
          value={name}
          maxLength={maxCode === 50 ? 200 : 100}
          onChange={e => setName(e.target.value)}
          className={cn(
            'h-8 w-full rounded-[8px] border border-[#e2e6ec] px-2.5 text-[13px] text-[#182230] placeholder:text-[#8a94a3]',
            'focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
          )}
        />
      </TableCell>
      <TableCell className="px-3 py-2 text-right">
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => onSave(code, name)}
            disabled={saving}
            className={cn(
              'flex items-center gap-1 rounded-[8px] bg-[#0f6d5f] px-3 py-1.5 text-[12px] font-medium text-white',
              'hover:opacity-90 transition-opacity disabled:opacity-60',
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
// InlineNewRow — same structure as InlineEditRow, empty initial values
// ---------------------------------------------------------------------------

function InlineNewRow({
  codeError,
  onCodeChange,
  onSave,
  onCancel,
  saving,
}: {
  codeError: string | null;
  onCodeChange: (_val: string) => void;
  onSave: (_code: string, _name: string) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  return (
    <InlineEditRow
      initialCode=""
      initialName=""
      codeError={codeError}
      onCodeChange={onCodeChange}
      onSave={onSave}
      onCancel={onCancel}
      saving={saving}
      maxCode={50}
    />
  );
}

// ---------------------------------------------------------------------------
// SatuanPage
// ---------------------------------------------------------------------------

function AddButton({
  onClick,
  disabled,
  className,
}: {
  onClick: () => void;
  disabled: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex items-center gap-1.5 rounded-[10px] px-3 py-2 text-[13px] font-medium text-white bg-[#0f6d5f] transition-opacity hover:opacity-90 active:opacity-80',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      <PlusCircle className="h-4 w-4" />
      Tambah Satuan
    </button>
  );
}

export default function UnitsPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [search, setSearch] = useState('');
  const { units, pagination, isLoading, error, refetch } = useUnits({
    page,
    limit: pageSize,
    search,
  });
  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return units;
    return units.filter(
      unit =>
        unit.code.toLowerCase().includes(q) || (unit.name ?? '').toLowerCase().includes(q),
    );
  }, [units, search]);

  const [state, setState] = useState<InlineRowState>(IDLE);
  const [saving, setSaving] = useState(false);

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<UnitRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isAnyActive = state.isAddingNew || state.editingId !== null;

  // -------------------------------------------------------------------------
  // Handlers — Add Unit
  // -------------------------------------------------------------------------

  const handleStartAdd = () => {
    setState({ ...IDLE, isAddingNew: true });
  };

  const handleCancelAdd = () => {
    setState(IDLE);
  };

  const handleSaveNew = async (code: string, name: string) => {
    const result = newUnitSchema.safeParse({ code: code.trim(), name: name.trim() || undefined });
    if (!result.success) {
      const msg = result.error.issues[0]?.message ?? 'Input tidak valid';
      setState(prev => ({ ...prev, codeError: msg }));
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch('/api/units', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim(), name: name.trim() || undefined }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        if (res.status === 409) {
          setState(prev => ({ ...prev, codeError: err.error ?? 'Kode satuan sudah digunakan' }));
          return;
        }
        throw new Error(err.error ?? 'Gagal menyimpan satuan');
      }

      const created = await res.json() as { id: string; code: string; name: string | null };

      await refetch();
      setState(IDLE);
      toast.success(`Satuan "${created.code}" berhasil ditambahkan`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan satuan. Coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  // -------------------------------------------------------------------------
  // Handlers — Edit
  // -------------------------------------------------------------------------

  const handleStartEdit = (unit: UnitRow) => {
    setState({
      editingId: unit.id,
      isAddingNew: false,
      draftCode: unit.code,
      draftName: unit.name ?? '',
      codeError: null,
    });
  };

  const handleCancelEdit = () => {
    setState(IDLE);
  };

  const handleSaveEdit = async (unit: UnitRow, code: string, name: string) => {
    const result = editUnitSchema.safeParse({ code: code.trim(), name: name.trim() || undefined });
    if (!result.success) {
      const msg = result.error.issues[0]?.message ?? 'Input tidak valid';
      setState(prev => ({ ...prev, codeError: msg }));
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch(`/api/units/${unit.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim(), name: name.trim() || undefined }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        if (res.status === 409) {
          setState(prev => ({ ...prev, codeError: err.error ?? 'Kode satuan sudah digunakan' }));
          return;
        }
        throw new Error(err.error ?? 'Gagal menyimpan perubahan');
      }

      const updated = await res.json() as { code: string; name: string | null };

      await refetch();
      setState(IDLE);
      toast.success(`Satuan "${updated.code}" berhasil diperbarui`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan perubahan. Coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  // -------------------------------------------------------------------------
  // Handlers — Delete
  // -------------------------------------------------------------------------

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiFetch(`/api/units/${deleteTarget.id}`, { method: 'DELETE' });

      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        toast.error(err.error ?? 'Gagal menghapus satuan');
        return;
      }

      await refetch();
      setDeleteTarget(null);
      toast.success(`Satuan "${deleteTarget.code}" berhasil dihapus`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus satuan');
    } finally {
      setDeleting(false);
    }
  };

  // -------------------------------------------------------------------------
  // Error clear on typing (Req 6.5)
  // -------------------------------------------------------------------------

  const handleCodeDraftChange = (val: string) => {
    if (state.codeError) {
      setState(prev => ({ ...prev, codeError: null, draftCode: val }));
    } else {
      setState(prev => ({ ...prev, draftCode: val }));
    }
  };

  // -------------------------------------------------------------------------
  // Add Unit button — shared between header and empty state
  // -------------------------------------------------------------------------


  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div className="grid gap-6">
      <div className="rounded-[14px] border border-[#e2e6ec] bg-white p-4">
        {/* Header */}
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#182230]">Master Data Satuan</h2>
            <p className="mt-0.5 text-[12px] text-[#5a6675]">
              Kelola satuan pengukuran (Unit of Measure) untuk produk.
            </p>
          </div>
          <AddButton onClick={handleStartAdd} disabled={isAnyActive} />
        </div>

        {/* Search */}
        {!isLoading && (units.length > 0 || Boolean(search.trim())) && (
          <div className="mb-3">
            <input
              type="search"
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }}
              placeholder="Cari kode atau keterangan…"
              aria-label="Cari satuan"
              className={cn(
                'h-9 w-full max-w-xs rounded-[8px] border border-[#e2e6ec] px-3 text-[13px] text-[#182230]',
                'placeholder:text-[#8a94a3] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
              )}
            />
          </div>
        )}

        {/* Loading */}
        {isLoading ? (
          <div className="flex items-center justify-center py-10 text-[#5a6675]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Memuat…
          </div>
        ) : error ? (
          <div role="alert" className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-[13px] text-[#a52b22]">{error}</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="rounded-[8px] border border-[#a52b22] px-4 py-2 text-[13px] font-medium text-[#a52b22] hover:bg-[#fff6f5]"
            >
              Coba lagi
            </button>
          </div>
        ) : units.length === 0 && !search.trim() && !state.isAddingNew ? (
          /* Empty state (Req 2.5) */
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-[13px] text-[#8a94a3]">
              Belum ada satuan. Tambahkan satuan pertama.
            </p>
            <AddButton onClick={handleStartAdd} disabled={isAnyActive} />
          </div>
        ) : filteredUnits.length === 0 && !state.isAddingNew ? (
          /* No match */
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-[13px] text-[#8a94a3]">
              Tidak ada satuan yang cocok dengan &ldquo;{search}&rdquo;.
            </p>
            <button
              onClick={() => { setSearch(''); setPage(1); }}
              className="rounded-[8px] border border-[#e2e6ec] px-4 py-2 text-[13px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors"
            >
              Reset Pencarian
            </button>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden sm:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="h-10 px-3 text-[12px]">Satuan</TableHead>
                    <TableHead className="h-10 px-3 text-[12px]">Keterangan</TableHead>
                    <TableHead className="h-10 px-3 text-[12px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUnits.map(unit => {
                    if (state.editingId === unit.id) {
                      return (
                        <InlineEditRow
                          key={unit.id}
                          initialCode={unit.code}
                          initialName={unit.name ?? ''}
                          codeError={state.codeError}
                          onCodeChange={handleCodeDraftChange}
                          onSave={(code, name) => void handleSaveEdit(unit, code, name)}
                          onCancel={handleCancelEdit}
                          saving={saving}
                          maxCode={20}
                        />
                      );
                    }
                    return (
                      <InlineReadRow
                        key={unit.id}
                        unit={unit}
                        isAnyActive={isAnyActive}
                        onEdit={handleStartEdit}
                        onDelete={u => setDeleteTarget(u)}
                      />
                    );
                  })}

                  {/* New row appended at bottom */}
                  {state.isAddingNew && (
                    <InlineNewRow
                      codeError={state.codeError}
                      onCodeChange={handleCodeDraftChange}
                      onSave={(code, name) => void handleSaveNew(code, name)}
                      onCancel={handleCancelAdd}
                      saving={saving}
                    />
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Mobile card list */}
            <ul className="sm:hidden -mx-4 divide-y divide-[#e2e6ec] list-none m-0 p-0 border-t border-[#e2e6ec]">
              {filteredUnits.map(unit => {
                const isEditing = state.editingId === unit.id;
                return (
                  <li key={unit.id} className="px-4 py-3 grid gap-2">
                    {isEditing ? (
                      /* Edit mode mobile */
                      <div className="grid gap-3">
                        <div className="grid gap-1">
                          <input
                            type="text"
                            value={state.draftCode}
                            maxLength={20}
                            onChange={e => handleCodeDraftChange(e.target.value.toUpperCase())}
                            className={cn(
                              'h-9 w-full rounded-[8px] border px-3 text-[13px] text-[#182230] placeholder:text-[#8a94a3] uppercase',
                              'focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
                              state.codeError ? 'border-[#a52b22]' : 'border-[#e2e6ec]',
                            )}
                            placeholder="Kode satuan"
                            autoFocus
                          />
                          {state.codeError && <p className="text-[11px] text-[#a52b22]">{state.codeError}</p>}
                        </div>
                        <input
                          type="text"
                          value={state.draftName}
                          maxLength={100}
                          onChange={e => setState(prev => ({ ...prev, draftName: e.target.value }))}
                          className="h-9 w-full rounded-[8px] border border-[#e2e6ec] px-3 text-[13px] text-[#182230] placeholder:text-[#8a94a3] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors"
                          placeholder="Keterangan (opsional)"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => void handleSaveEdit(unit, state.draftCode, state.draftName)}
                            disabled={saving}
                            className="flex-1 flex items-center justify-center gap-1.5 rounded-[8px] bg-[#0f6d5f] px-4 py-2 text-[13px] font-medium text-white hover:opacity-90 transition-opacity disabled:opacity-60"
                          >
                            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            Simpan
                          </button>
                          <button
                            onClick={handleCancelEdit}
                            disabled={saving}
                            className="rounded-[8px] border border-[#e2e6ec] px-4 py-2 text-[13px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-50"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* Read mode mobile */
                      <>
                        <div className="grid gap-1">
                          <p className="m-0 text-[14px] font-semibold text-[#182230] uppercase">{unit.code}</p>
                          <p className="m-0 text-[13px] text-[#5a6675]">{unit.name ?? '—'}</p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleStartEdit(unit)}
                            disabled={isAnyActive}
                            className="flex items-center gap-1.5 rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            onClick={() => setDeleteTarget(unit)}
                            disabled={isAnyActive}
                            className="rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#a52b22] hover:border-[#a52b22] hover:bg-[#fff5f5] transition-colors disabled:cursor-not-allowed disabled:opacity-40"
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
                <li className="px-4 py-3 bg-[#f8fafb]">
                  <div className="grid gap-3">
                    <div className="grid gap-1">
                      <input
                        type="text"
                        value={state.draftCode}
                        maxLength={50}
                        onChange={e => handleCodeDraftChange(e.target.value.toUpperCase())}
                        className={cn(
                          'h-9 w-full rounded-[8px] border px-3 text-[13px] text-[#182230] placeholder:text-[#8a94a3] uppercase',
                          'focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
                          state.codeError ? 'border-[#a52b22]' : 'border-[#e2e6ec]',
                        )}
                        placeholder="Kode satuan"
                        autoFocus
                      />
                      {state.codeError && <p className="text-[11px] text-[#a52b22]">{state.codeError}</p>}
                    </div>
                    <input
                      type="text"
                      value={state.draftName}
                      maxLength={200}
                      onChange={e => setState(prev => ({ ...prev, draftName: e.target.value }))}
                      className="h-9 w-full rounded-[8px] border border-[#e2e6ec] px-3 text-[13px] text-[#182230] placeholder:text-[#8a94a3] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors"
                      placeholder="Keterangan (opsional)"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => void handleSaveNew(state.draftCode, state.draftName)}
                        disabled={saving}
                        className="flex-1 flex items-center justify-center gap-1.5 rounded-[8px] bg-[#0f6d5f] px-4 py-2 text-[13px] font-medium text-white hover:opacity-90 transition-opacity disabled:opacity-60"
                      >
                        {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Simpan
                      </button>
                      <button
                        onClick={handleCancelAdd}
                        disabled={saving}
                        className="rounded-[8px] border border-[#e2e6ec] px-4 py-2 text-[13px] text-[#5a6675] hover:border-[#182230] transition-colors disabled:opacity-50"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                </li>
              )}
            </ul>
          </>
        )}
        {!isLoading && pagination.total > 0 && (
          <TablePagination
            page={pagination.page}
            pageSize={pageSize}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        )}
      </div>

      {/* Delete confirmation dialog (Req 5.1–5.5) */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={open => { if (!open && !deleting) setDeleteTarget(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[15px] font-semibold text-[#182230]">
              Hapus Satuan &ldquo;{deleteTarget?.code}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px] text-[#5a6675]">
              Satuan akan dihapus dari daftar. Tindakan ini tidak dapat dibatalkan jika satuan
              sudah tidak digunakan produk mana pun.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDeleteConfirm()}
              disabled={deleting}
              className={cn(deleting && 'opacity-60 cursor-not-allowed')}
            >
              {deleting && <Loader2 className="mr-1.5 inline h-3.5 w-3.5 animate-spin" />}
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
