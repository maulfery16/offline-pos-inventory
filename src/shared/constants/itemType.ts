export const ITEM_TYPE = {
  INV:     'INV',
  ASM:     'ASM',
  NON_INV: 'NON-INV',
  SRV:     'SRV',
} as const;

export type ItemType = typeof ITEM_TYPE[keyof typeof ITEM_TYPE];

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  'INV':     'Barang',
  'ASM':     'Rakitan',
  'NON-INV': 'Non Inventori',
  'SRV':     'Jasa',
};

export const ITEM_TYPE_OPTIONS = Object.entries(ITEM_TYPE_LABELS).map(
  ([value, label]) => ({ value: value as ItemType, label }),
);
