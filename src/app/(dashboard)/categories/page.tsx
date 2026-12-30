'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Pencil, PlusCircle, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/core/auth/client';
import { useCategories, type CategoryRow } from '@/features/categories/hooks/useCategories';
import { editCategorySchema, newCategorySchema } from '@/features/categories/schemas';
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
  draftName: string;
  draftNote: string;
  nameError: string | null;
}
const IDLE: InlineRowState = {
  editingId: null,
  isAddingNew: false,
  draftName: '',
  draftNote: '',
  nameError: null,
};
// ---------------------------------------------------------------------------
// InlineReadRow
// ---------------------------------------------------------------------------
function InlineReadRow({
  category,
  isAnyActive,
  onEdit,
  onDelete,
}: {
  category: CategoryRow;
  isAnyActive: boolean;
  onEdit: (_e: CategoryRow) => void;
  onDelete: (_e: CategoryRow) => void;
}) {
  return (
    <TableRow>
      <TableCell className="px-3 py-2.5 text-[13px] font-medium text-[#182230] uppercase">
        {category.name}
      </TableCell>
      <TableCell className="px-3 py-2.5 text-[13px] text-[#5a6675]">
        {category.note ?? '-'}
      </TableCell>
      <TableCell className="px-3 py-2.5 text-right">
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => onEdit(category)}
            disabled={isAnyActive}
            className={cn(
              'flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#5a6675] transition-colors',
              'hover:border-[#0f6d5f] hover:text-[#0f6d5f]',
              'disabled:cursor-not-allowed disabled:opacity-40',
            )}
            aria-label={`Edit ${category.name}`}
          >
            <Pencil className="h-3 w-3" />
            Edit
          </button>
          <button
            onClick={() => onDelete(category)}
            disabled={isAnyActive}
            className={cn(
              'flex items-center gap-1 rounded-md border border-[#e2e6ec] px-2 py-1 text-[12px] text-[#a52b22] transition-colors',
              'hover:border-[#a52b22]',
              'disabled:cursor-not-allowed disabled:opacity-40',
            )}
            aria-label={`Hapus ${category.name}`}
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
  initialName,
  initialNote,
  nameError,
  onNameChange,
  onSave,
  onCancel,
  saving,
}: {
  initialName: string;
  initialNote: string;
  nameError: string | null;
  onNameChange: (_val: string) => void;
  onSave: (_name: string, _note: string) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [name, setName] = useState(initialName);
  const [note, setNote] = useState(initialNote);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameRef.current?.focus();
  }, []);
  const handleNameChange = (val: string) => {
    setName(val);
    onNameChange(val);
  };
  return (
    <TableRow className="bg-[#f8fafb]">
      <TableCell className="px-3 py-2">
        <div className="grid gap-1">
          <input
            ref={nameRef}
            type="text"
            value={name}
            maxLength={100}
            onChange={e => handleNameChange(e.target.value.toUpperCase())}
            className={cn(
              'h-8 w-full rounded-[8px] border px-2.5 text-[13px] text-[#182230] placeholder:text-[#8a94a3] uppercase',
              'focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
              nameError ? 'border-[#a52b22]' : 'border-[#e2e6ec]',
            )}
            placeholder="Nama jenis"
          />
          {nameError && (
            <p className="text-[11px] text-[#a52b22]">{nameError}</p>
          )}
        </div>
      </TableCell>
      <TableCell className="px-3 py-2">
        <input
          type="text"
          value={note}
          maxLength={200}
          onChange={e => setNote(e.target.value)}
          className={cn(
            'h-8 w-full rounded-[8px] border border-[#e2e6ec] px-2.5 text-[13px] text-[#182230] placeholder:text-[#8a94a3]',
            'focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
          )}
          placeholder="Keterangan (opsional)"
        />
      </TableCell>
      <TableCell className="px-3 py-2 text-right">
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => onSave(name, note)}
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
// InlineNewRow
// ---------------------------------------------------------------------------
function InlineNewRow({
  nameError,
  onNameChange,
  onSave,
  onCancel,
  saving,
}: {
  nameError: string | null;
  onNameChange: (_val: string) => void;
  onSave: (_name: string, _note: string) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  return (
    <InlineEditRow
      initialName=""
      initialNote=""
      nameError={nameError}
      onNameChange={onNameChange}
      onSave={onSave}
      onCancel={onCancel}
      saving={saving}
    />
  );
}
// ---------------------------------------------------------------------------
// JenisPage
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
      Tambah Jenis
    </button>
  );
}

export default function CategoriesPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [search, setSearch] = useState('');
  const { categories, pagination, isLoading, error, refetch } = useCategories({
    page,
    limit: pageSize,
    search,
  });
  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      category =>
        category.name.toLowerCase().includes(q) ||
        (category.note ?? '').toLowerCase().includes(q),
    );
  }, [categories, search]);
  const [state, setState] = useState<InlineRowState>(IDLE);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CategoryRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const isAnyActive = state.isAddingNew || state.editingId !== null;
  // -------------------------------------------------------------------------
  // Handlers — Add Category
  // -------------------------------------------------------------------------
  const handleStartAdd = () => {
    setState({ ...IDLE, isAddingNew: true });
  };
  const handleCancelAdd = () => {
    setState(IDLE);
  };
  const handleSaveNew = async (name: string, note: string) => {
    const upperName = name.trim().toUpperCase();
    const result = newCategorySchema.safeParse({ name: upperName, note: note.trim() || undefined });
    if (!result.success) {
      const msg = result.error.issues[0]?.message ?? 'Input tidak valid';
      setState(prev => ({ ...prev, nameError: msg }));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: upperName, note: note.trim() || undefined }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        if (res.status === 409) {
          setState(prev => ({ ...prev, nameError: err.error ?? 'Nama jenis sudah digunakan' }));
          return;
        }
        throw new Error(err.error ?? 'Gagal menyimpan jenis');
      }
      const created = await res.json() as { id: string; name: string; note: string | null };
      await refetch();
      setState(IDLE);
      toast.success(`Jenis "${created.name}" berhasil ditambahkan`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan jenis. Coba lagi.');
    } finally {
      setSaving(false);
    }
  };
  // -------------------------------------------------------------------------
  // Handlers — Edit
  // -------------------------------------------------------------------------
  const handleStartEdit = (category: CategoryRow) => {
    setState({
      editingId: category.id,
      isAddingNew: false,
      draftName: category.name,
      draftNote: category.note ?? '',
      nameError: null,
    });
  };
  const handleCancelEdit = () => {
    setState(IDLE);
  };
  const handleSaveEdit = async (category: CategoryRow, name: string, note: string) => {
    const upperName = name.trim().toUpperCase();
    const result = editCategorySchema.safeParse({ name: upperName, note: note.trim() || undefined });
    if (!result.success) {
      const msg = result.error.issues[0]?.message ?? 'Input tidak valid';
      setState(prev => ({ ...prev, nameError: msg }));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch(`/api/categories/${category.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: upperName, note: note.trim() || undefined }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        if (res.status === 409) {
          setState(prev => ({ ...prev, nameError: err.error ?? 'Nama jenis sudah digunakan' }));
          return;
        }
        throw new Error(err.error ?? 'Gagal menyimpan perubahan');
      }
      const updated = await res.json() as { name: string; note: string | null };
      await refetch();
      setState(IDLE);
      toast.success(`Jenis "${updated.name}" berhasil diperbarui`);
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
      const res = await apiFetch(`/api/categories/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        toast.error(err.error ?? 'Gagal menghapus jenis');
        return;
      }
      await refetch();
      setDeleteTarget(null);
      toast.success(`Jenis "${deleteTarget.name}" berhasil dihapus`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus jenis');
    } finally {
      setDeleting(false);
    }
  };
  // -------------------------------------------------------------------------
  // Error clear on typing
  // -------------------------------------------------------------------------
  const handleNameDraftChange = (val: string) => {
    if (state.nameError) {
      setState(prev => ({ ...prev, nameError: null, draftName: val }));
    } else {
      setState(prev => ({ ...prev, draftName: val }));
    }
  };
  // -------------------------------------------------------------------------
  // Add Category button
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
            <h2 className="text-[15px] font-semibold text-[#182230]">Master Data Jenis</h2>
            <p className="mt-0.5 text-[12px] text-[#5a6675]">
              Kelola jenis/kategori produk.
            </p>
          </div>
          <AddButton onClick={handleStartAdd} disabled={isAnyActive} />
        </div>
        {/* Search */}
        {!isLoading && (categories.length > 0 || Boolean(search.trim())) && (
          <div className="mb-3">
            <input
              type="search"
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }}
              placeholder="Cari nama atau keterangan…"
              aria-label="Cari jenis"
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
        ) : categories.length === 0 && !search.trim() && !state.isAddingNew ? (
          /* Empty state */
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-[13px] text-[#8a94a3]">
              Belum ada jenis. Tambahkan jenis pertama.
            </p>
            <AddButton onClick={handleStartAdd} disabled={isAnyActive} />
          </div>
        ) : filteredCategories.length === 0 && !state.isAddingNew ? (
          /* No match */
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-[13px] text-[#8a94a3]">
              Tidak ada jenis yang cocok dengan &ldquo;{search}&rdquo;.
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
                    <TableHead className="h-10 px-3 text-[12px]">Jenis</TableHead>
                    <TableHead className="h-10 px-3 text-[12px]">Keterangan</TableHead>
                    <TableHead className="h-10 px-3 text-[12px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredCategories.map(category => {
                    if (state.editingId === category.id) {
                      return (
                        <InlineEditRow
                          key={category.id}
                          initialName={category.name}
                          initialNote={category.note ?? ''}
                          nameError={state.nameError}
                          onNameChange={handleNameDraftChange}
                          onSave={(name, note) => void handleSaveEdit(category, name, note)}
                          onCancel={handleCancelEdit}
                          saving={saving}
                        />
                      );
                    }
                    return (
                      <InlineReadRow
                        key={category.id}
                        category={category}
                        isAnyActive={isAnyActive}
                        onEdit={handleStartEdit}
                        onDelete={c => setDeleteTarget(c)}
                      />
                    );
                  })}
                  {state.isAddingNew && (
                    <InlineNewRow
                      nameError={state.nameError}
                      onNameChange={handleNameDraftChange}
                      onSave={(name, note) => void handleSaveNew(name, note)}
                      onCancel={handleCancelAdd}
                      saving={saving}
                    />
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Mobile card list */}
            <ul className="sm:hidden -mx-4 divide-y divide-[#e2e6ec] list-none m-0 p-0 border-t border-[#e2e6ec]">
              {filteredCategories.map(category => {
                const isEditing = state.editingId === category.id;
                return (
                  <li key={category.id} className="px-4 py-3 grid gap-2">
                    {isEditing ? (
                      /* Edit mode mobile */
                      <div className="grid gap-3">
                        <div className="grid gap-1">
                          <input
                            type="text"
                            value={state.draftName}
                            maxLength={100}
                            onChange={e => handleNameDraftChange(e.target.value.toUpperCase())}
                            className={cn(
                              'h-9 w-full rounded-[8px] border px-3 text-[13px] text-[#182230] placeholder:text-[#8a94a3] uppercase',
                              'focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
                              state.nameError ? 'border-[#a52b22]' : 'border-[#e2e6ec]',
                            )}
                            placeholder="Nama jenis"
                            autoFocus
                          />
                          {state.nameError && <p className="text-[11px] text-[#a52b22]">{state.nameError}</p>}
                        </div>
                        <input
                          type="text"
                          value={state.draftNote}
                          maxLength={200}
                          onChange={e => setState(prev => ({ ...prev, draftNote: e.target.value }))}
                          className="h-9 w-full rounded-[8px] border border-[#e2e6ec] px-3 text-[13px] text-[#182230] placeholder:text-[#8a94a3] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors"
                          placeholder="Keterangan (opsional)"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => void handleSaveEdit(category, state.draftName, state.draftNote)}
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
                          <p className="m-0 text-[14px] font-semibold text-[#182230] uppercase">{category.name}</p>
                          <p className="m-0 text-[13px] text-[#5a6675]">{category.note ?? '—'}</p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleStartEdit(category)}
                            disabled={isAnyActive}
                            className="flex items-center gap-1.5 rounded-[7px] border border-[#e2e6ec] px-3 py-1.5 text-[12px] text-[#5a6675] hover:border-[#0f6d5f] hover:text-[#0f6d5f] transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            onClick={() => setDeleteTarget(category)}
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
                        value={state.draftName}
                        maxLength={100}
                        onChange={e => handleNameDraftChange(e.target.value.toUpperCase())}
                        className={cn(
                          'h-9 w-full rounded-[8px] border px-3 text-[13px] text-[#182230] placeholder:text-[#8a94a3] uppercase',
                          'focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors',
                          state.nameError ? 'border-[#a52b22]' : 'border-[#e2e6ec]',
                        )}
                        placeholder="Nama jenis"
                        autoFocus
                      />
                      {state.nameError && <p className="text-[11px] text-[#a52b22]">{state.nameError}</p>}
                    </div>
                    <input
                      type="text"
                      value={state.draftNote}
                      maxLength={200}
                      onChange={e => setState(prev => ({ ...prev, draftNote: e.target.value }))}
                      className="h-9 w-full rounded-[8px] border border-[#e2e6ec] px-3 text-[13px] text-[#182230] placeholder:text-[#8a94a3] focus:outline-none focus:ring-2 focus:ring-[#0f6d5f]/20 focus:border-[#0f6d5f] transition-colors"
                      placeholder="Keterangan (opsional)"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => void handleSaveNew(state.draftName, state.draftNote)}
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
      {/* Delete confirmation dialog */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={open => { if (!open && !deleting) setDeleteTarget(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[15px] font-semibold text-[#182230]">
              Hapus Jenis &ldquo;{deleteTarget?.name}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px] text-[#5a6675]">
              Jenis akan dihapus dari daftar. Tindakan ini tidak dapat dibatalkan jika jenis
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
