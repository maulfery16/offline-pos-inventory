import { z } from 'zod';

const dateStr = z
  .string()
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), {
    message: 'Tanggal tidak valid',
  })
  .refine((v) => !Number.isNaN(Date.parse(v)), {
    message: 'Tanggal tidak valid',
  });

export const productFormSchema = z.object({
  name: z.string().min(1, 'Nama wajib diisi'),
  sku: z.string().min(1, 'SKU wajib diisi'),
  unit: z.string().min(1, 'Satuan wajib diisi').default('pcs'),
  defaultPrice: z.coerce.number().min(0, 'Harga jual tidak boleh negatif'),
});

export const inboundHeaderSchema = z.object({
  supplierId: z.string().min(1, 'Supplier wajib dipilih'),
  invoice: z.string().min(1, 'Nomor faktur wajib diisi'),
  date: dateStr,
  warehouse: z.string().min(1, 'Gudang tujuan wajib diisi'),
  discount: z.coerce.number().min(0, 'Potongan tidak boleh negatif').default(0),
  freight: z.coerce.number().min(0, 'Biaya angkut tidak boleh negatif').default(0),
});

export const inboundLineSchema = z.object({
  unitId: z.string().uuid('Satuan wajib dipilih'),
  qty: z.coerce.number().int().min(1, 'Qty minimal 1'),
  bonusQty: z.coerce.number().int().min(0, 'Bonus tidak boleh negatif').default(0),
  cost: z.coerce.number().min(0, 'HPP tidak boleh negatif'),
  discount: z.coerce.number().min(0, 'Potongan tidak boleh negatif').default(0),
  batch: z.string().min(1, 'No. batch wajib diisi'),
  expiry: z
    .string()
    .refine((v) => v === '' || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))), {
      message: 'Tanggal kedaluwarsa tidak valid',
    }),
});
