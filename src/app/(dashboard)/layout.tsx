'use client';

import { RetailShell } from '@/shared/layouts';
import { isDeviceRegistered, getSessionToken, getSessionInfo, refreshDeviceTokenIfNeeded } from '@/core/auth/client';
import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [authState, setAuthState] = useState<'loading' | 'authorized' | 'redirecting'>('loading');

  useEffect(() => {
    if (isDeviceRegistered() && (getSessionInfo() || getSessionToken())) {
      setAuthState('authorized');
      void refreshDeviceTokenIfNeeded();
    } else {
      setAuthState('redirecting');
      router.replace('/masuk');
    }
  }, [router]);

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
