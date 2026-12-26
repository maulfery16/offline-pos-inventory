import { redirect } from 'next/navigation';

/** Legacy route kept for bookmarks; Keamanan Akun lives under /akun. */
export default function PinOtorisasiRedirectPage() {
  redirect('/akun/keamanan');
}
