export const PRICE_SCHEME = {
  SINGLE:   'SINGLE',
  BY_QTY:   'BY_QTY',
  BY_LEVEL: 'BY_LEVEL',
  BY_UNIT:  'BY_UNIT',
} as const;

export type PriceScheme = typeof PRICE_SCHEME[keyof typeof PRICE_SCHEME];

export const PRICE_SCHEME_LABELS: Record<PriceScheme, string> = {
  'SINGLE':   'Satu Harga',
  'BY_QTY':   'Berdasarkan Jumlah',
  'BY_LEVEL': 'Berdasarkan Level Harga',
  'BY_UNIT':  'Berdasarkan Satuan',
};

export const PRICE_SCHEME_OPTIONS = Object.entries(PRICE_SCHEME_LABELS).map(
  ([value, label]) => ({ value: value as PriceScheme, label }),
);
