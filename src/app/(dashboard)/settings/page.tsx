import { redirect } from 'next/navigation';

/** /settings redirects to the first sub-page */
export default function SettingsPage() {
  redirect('/settings/branches');
}
