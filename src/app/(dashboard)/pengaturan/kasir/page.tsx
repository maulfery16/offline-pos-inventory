import { redirect } from 'next/navigation';

/** Legacy route kept for bookmarks; Akun Kasir is now Akun Pengguna. */
export default function KasirPengaturanRedirectPage() {
  redirect('/pengaturan/pengguna');
}
