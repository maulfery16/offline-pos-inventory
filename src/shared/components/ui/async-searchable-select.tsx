'use client';

import { useCallback, useMemo, useState } from 'react';
import {
  SearchableSelect,
  type SearchableSelectOption,
} from '@/shared/components/ui/select';
import { usePaginatedOptions } from '@/shared/hooks/usePaginatedOptions';

export interface AsyncSearchableSelectProps<TRow> {
  id?: string;
  value: string;
  onValueChange: (_next: string) => void;
  endpoint: string;
  mapOption: (_row: TRow) => SearchableSelectOption;
  searchParam?: 'search' | 'q';
  pageSizeParam?: 'limit' | 'pageSize';
  pageSize?: number;
  extraQuery?: string;
  requestHeaders?: Record<string, string>;
  leadingOptions?: readonly SearchableSelectOption[];
  selectedOption?: SearchableSelectOption | null;
  extraOptions?: readonly SearchableSelectOption[];
  excludeValues?: readonly string[];
  onSelectRow?: (_row: TRow) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Dropdown that searches and paginates options from a REST endpoint.
 * Keeps the selected option visible even when it is not on the current page.
 */
export function AsyncSearchableSelect<TRow>({
  id,
  value,
  onValueChange,
  endpoint,
  mapOption,
  searchParam = 'search',
  pageSizeParam = 'limit',
  pageSize = 25,
  extraQuery = '',
  requestHeaders,
  leadingOptions = [],
  selectedOption = null,
  extraOptions = [],
  excludeValues = [],
  onSelectRow,
  placeholder = 'Pilih…',
  searchPlaceholder = 'Cari…',
  emptyMessage = 'Tidak ada hasil.',
  disabled,
  className,
  ariaLabel,
}: AsyncSearchableSelectProps<TRow>) {
  const [search, setSearch] = useState('');
  const [opened, setOpened] = useState(false);
  const [cachedSelected, setCachedSelected] = useState<SearchableSelectOption | null>(null);
  const { items, isLoading, isLoadingMore, error, hasMore, loadMore } =
    usePaginatedOptions<TRow>({
      endpoint,
      search,
      searchParam,
      pageSizeParam,
      pageSize,
      extraQuery,
      enabled: opened,
      headers: requestHeaders,
    });

  const rowByValue = useMemo(() => {
    const map = new Map<string, TRow>();
    for (const row of items) map.set(mapOption(row).value, row);
    return map;
  }, [items, mapOption]);

  const excluded = useMemo(() => new Set(excludeValues), [excludeValues]);

  const options = useMemo(() => {
    const seen = new Set<string>();
    const result: SearchableSelectOption[] = [];
    const candidates: SearchableSelectOption[] = [
      ...leadingOptions,
      ...(selectedOption && selectedOption.value === value ? [selectedOption] : []),
      ...(cachedSelected && cachedSelected.value === value ? [cachedSelected] : []),
      ...extraOptions,
      ...items.map(mapOption),
    ];
    for (const option of candidates) {
      if (seen.has(option.value) || excluded.has(option.value)) continue;
      seen.add(option.value);
      result.push(option);
    }
    return result;
  }, [
    leadingOptions,
    selectedOption,
    cachedSelected,
    value,
    extraOptions,
    items,
    mapOption,
    excluded,
  ]);

  const handleValueChange = useCallback(
    (next: string) => {
      const option = options.find((item) => item.value === next) ?? null;
      setCachedSelected(option);
      const row = rowByValue.get(next);
      if (row) onSelectRow?.(row);
      onValueChange(next);
    },
    [onSelectRow, onValueChange, options, rowByValue],
  );

  return (
    <SearchableSelect
      id={id}
      value={value}
      onValueChange={handleValueChange}
      options={options}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      emptyMessage={error ? 'Gagal memuat opsi.' : emptyMessage}
      disabled={disabled}
      className={className}
      ariaLabel={ariaLabel}
      onSearch={setSearch}
      onOpenChange={setOpened}
      loading={isLoading}
      loadingMore={isLoadingMore}
      hasMore={hasMore}
      onLoadMore={loadMore}
    />
  );
}
