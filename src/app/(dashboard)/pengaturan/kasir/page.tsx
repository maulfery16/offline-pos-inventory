import { redirect } from 'next/navigation';

/** Legacy route kept for bookmarks; Akun Pengguna now lives under /akun. */
export default function KasirPengaturanRedirectPage() {
  redirect('/akun/pengguna');
}
