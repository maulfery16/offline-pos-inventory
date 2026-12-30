/**
 * Authenticated dashboard shell: session refresh and the RetailShell layout.
 * Triggered by: navigation to protected dashboard routes.
 */

'use client';

import { RetailShell } from '@/shared/layouts';
import { isDeviceRegistered, getSessionToken, getSessionInfo, refreshDeviceTokenIfNeeded, refreshSessionIfNeeded } from '@/core/auth/client';
import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, startTransition } from 'react';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [authState, setAuthState] = useState<'loading' | 'authorized' | 'redirecting'>('loading');

  useEffect(() => {
    if (isDeviceRegistered() && (getSessionInfo() || getSessionToken())) {
      startTransition(() => setAuthState('authorized'));
    } else {
      startTransition(() => setAuthState('redirecting'));
      router.replace('/login');
    }
  }, [router]);

  useEffect(() => {
    if (authState !== 'authorized') return;
    const refresh = () => {
      void refreshDeviceTokenIfNeeded();
      void refreshSessionIfNeeded();
    };
    refresh();
    const interval = window.setInterval(refresh, 5 * 60 * 1000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', refresh);
    };
  }, [authState]);

  if (authState === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f2f4f7]">
        <Loader2 className="w-8 h-8 animate-spin text-[#0f6d5f]" />
      </div>
    );
  }

  if (authState === 'redirecting') {
    return null;
  }

  return <RetailShell>{children}</RetailShell>;
}
