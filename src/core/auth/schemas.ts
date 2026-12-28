/**
 * Zod schemas for device registration, login, and user forms.
 */

import { z } from 'zod';

export const deviceRegistrationSchema = z.object({
  tenantCode: z.string().min(2, 'Kode Toko minimal 2 karakter'),
  branchCode: z.string().min(2, 'Kode Cabang minimal 2 karakter'),
  deviceName: z.string().min(1, 'Nama perangkat wajib diisi'),
  adminPassword: z.string().min(1, 'Kata sandi admin wajib diisi'),
});

export const cashierLoginSchema = z.object({
  cashierId: z.string().min(1, 'Pilih kasir aktif terlebih dahulu'),
  pin: z.string().optional(),
});

export const adminLoginSchema = z.object({
  email: z.string().email('Format email tidak valid'),
  password: z.string().min(1, 'Kata sandi wajib diisi'),
  branch: z.string().min(1, 'Pilih cabang'),
  rememberDevice: z.boolean(),
});

export const userAddSchema = z.object({
  name: z.string().trim().min(1, 'Nama tidak boleh kosong'),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN harus berupa angka 4–6 digit'),
  email: z.string().trim().optional(),
  password: z.string().optional(),
});

export const cashierAddSchema = z.object({
  name: z.string().min(1, 'Nama kasir tidak boleh kosong'),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN harus berupa angka 4–6 digit'),
});

export type DeviceRegistrationForm = z.infer<typeof deviceRegistrationSchema>;
export type CashierLoginForm = z.infer<typeof cashierLoginSchema>;
export type AdminLoginForm = z.infer<typeof adminLoginSchema>;
export type CashierAddForm = z.infer<typeof cashierAddSchema>;
export type UserAddForm = z.infer<typeof userAddSchema>;
