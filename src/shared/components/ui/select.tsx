'use client';

import * as React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { ChevronDown, ChevronUp, Check } from 'lucide-react';
import { cn } from '@/shared/utils';

const Select = SelectPrimitive.Root;
const SelectGroup = SelectPrimitive.Group;
const SelectValue = SelectPrimitive.Value;

const SelectTrigger = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn(
      'flex w-full min-h-[44px] items-center justify-between gap-2 rounded-[10px] border border-[#cbd2dc] bg-white px-3 text-[15px] text-[#182230] cursor-pointer',
      'focus:outline-none focus:border-[#0f6d5f] focus:ring-[3px] focus:ring-[#e2f2ee]',
      'disabled:cursor-not-allowed disabled:opacity-50',
      '[&>span]:line-clamp-1',
      className
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="w-4 h-4 text-[#5a6675] flex-shrink-0 opacity-80" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const SelectScrollUpButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn('flex cursor-default items-center justify-center py-1', className)}
    {...props}
  >
    <ChevronUp className="w-4 h-4" />
  </SelectPrimitive.ScrollUpButton>
));
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName;

const SelectScrollDownButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn('flex cursor-default items-center justify-center py-1', className)}
    {...props}
  >
    <ChevronDown className="w-4 h-4" />
  </SelectPrimitive.ScrollDownButton>
));
SelectScrollDownButton.displayName = SelectPrimitive.ScrollDownButton.displayName;

const SelectContent = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = 'popper', ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      className={cn(
        'relative z-50 max-h-96 min-w-[8rem] overflow-hidden rounded-[10px] border border-[#e2e6ec] bg-white text-[#182230] shadow-lg',
        'data-[state=open]:animate-in data-[state=closed]:animate-out',
        'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
        'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
        'data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2',
        'data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2',
        position === 'popper' &&
          'data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1',
        className
      )}
      position={position}
      {...props}
    >
      <SelectScrollUpButton />
      <SelectPrimitive.Viewport
        className={cn(
          'p-1',
          position === 'popper' &&
            'h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]'
        )}
      >
        {children}
      </SelectPrimitive.Viewport>
      <SelectScrollDownButton />
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = SelectPrimitive.Content.displayName;

const SelectLabel = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn('px-2 py-1.5 text-xs font-semibold text-[#5a6675]', className)}
    {...props}
  />
));
SelectLabel.displayName = SelectPrimitive.Label.displayName;

const SelectItem = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      'relative flex w-full cursor-pointer select-none items-center rounded-[6px] py-2 pl-3 pr-8 text-[14px] outline-none',
      'focus:bg-[#f0f7f5] focus:text-[#182230]',
      'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      className
    )}
    {...props}
  >
    <span className="absolute right-2 flex h-4 w-4 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check className="w-4 h-4 text-[#0f6d5f]" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

const SelectSeparator = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    ref={ref}
    className={cn('-mx-1 my-1 h-px bg-[#e2e6ec]', className)}
    {...props}
  />
));
SelectSeparator.displayName = SelectPrimitive.Separator.displayName;

/** Case-insensitive label/keywords match used by SearchableSelect. */
export function filterSelectOptions<T extends { label: string; keywords?: string }>(
  options: readonly T[],
  query: string
): T[] {
  const q = query.trim().toLowerCase();
  return q
    ? options.filter((o) =>
        `${o.label} ${o.keywords ?? ''}`.toLowerCase().includes(q),
      )
    : [...options];
}

export interface SearchableSelectOption {
  value: string;
  label: string;
  keywords?: string;
}

interface SearchableSelectProps {
  id?: string;
  value: string;
  onValueChange: (_next: string) => void;
  options: readonly SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  onSearch?: (_query: string) => void;
  loading?: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  onOpenChange?: (_open: boolean) => void;
}

function SelectSearchInput({
  value,
  onChange,
  onSubmit,
  placeholder,
}: {
  value: string;
  onChange: (_next: string) => void;
  onSubmit?: () => void;
  placeholder: string;
}) {
  const ref = React.useRef<HTMLInputElement>(null);

  // The content only mounts while open, so focus on mount.
  React.useEffect(() => {
    const id = setTimeout(() => ref.current?.focus(), 50);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className="sticky top-0 z-10 bg-white px-2 pb-1 pt-2">
      <input
        ref={ref}
        data-scan-ignore="true"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        // Keep keystrokes away from Radix typeahead so typing searches instead.
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onSubmit) {
            e.preventDefault();
            e.stopPropagation();
            onSubmit();
            return;
          }
          e.stopPropagation();
        }}
        placeholder={placeholder}
        autoComplete="off"
        className="flex h-9 w-full rounded-md border border-[#cbd2dc] bg-white px-3 text-[13px] text-[#182230] placeholder:text-[#9aa3ad] focus:outline-none focus:border-[#0f6d5f] focus:ring-[2px] focus:ring-[#e2f2ee]"
      />
    </div>
  );
}

function SearchableSelect({
  id,
  value,
  onValueChange,
  options,
  placeholder = 'Pilih…',
  searchPlaceholder = 'Cari…',
  emptyMessage = 'Tidak ada hasil.',
  disabled,
  className,
  ariaLabel,
  onSearch,
  loading = false,
  loadingMore = false,
  hasMore = false,
  onLoadMore,
  onOpenChange,
}: SearchableSelectProps) {
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const displayed = onSearch ? [...options] : filterSelectOptions(options, query);

  const handleQueryChange = (next: string) => {
    setQuery(next);
    onSearch?.(next);
  };
  const commitValue = (next: string) => {
    onValueChange(next);
    setQuery('');
    onSearch?.('');
    setOpen(false);
  };

  return (
    <Select
      value={value}
      open={open}
      onValueChange={commitValue}
      onOpenChange={(next) => {
        setOpen(next);
        onOpenChange?.(next);
        if (!next) {
          setQuery('');
          onSearch?.('');
        }
      }}
      disabled={disabled}
    >
      <SelectTrigger id={id} className={className} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectSearchInput
          value={query}
          onChange={handleQueryChange}
          onSubmit={() => {
            if (displayed.length === 1) commitValue(displayed[0].value);
          }}
          placeholder={searchPlaceholder}
        />
        {loading && displayed.length === 0 ? (
          <p className="px-2 py-3 text-center text-[13px] text-[#8a94a3]">Memuat…</p>
        ) : displayed.length === 0 ? (
          <p className="px-2 py-3 text-center text-[13px] text-[#8a94a3]">{emptyMessage}</p>
        ) : (
          <>
            {displayed.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
            {loading && (
              <p className="px-2 py-2 text-center text-[12px] text-[#8a94a3]">Memuat…</p>
            )}
            {hasMore && onLoadMore && (
              <div className="sticky bottom-0 border-t border-[#e2e6ec] bg-white p-1">
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={onLoadMore}
                  disabled={loadingMore}
                  className="w-full rounded-[6px] px-2 py-2 text-[12px] font-medium text-[#0f6d5f] hover:bg-[#f0f7f5] disabled:opacity-50"
                >
                  {loadingMore ? 'Memuat…' : 'Muat lebih banyak'}
                </button>
              </div>
            )}
          </>
        )}
      </SelectContent>
    </Select>
  );
}

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
  SearchableSelect,
};
