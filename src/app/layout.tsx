import type { Metadata, Viewport } from 'next';
import '@/app/globals.css';
import { Toaster } from '@/shared/components/Toast';
import LegacyServiceWorkerCleanup from '@/shared/components/LegacyServiceWorkerCleanup';

export const viewport: Viewport = {
  themeColor: '#000000',
};

export const metadata: Metadata = {
  title: 'POS Inventory',
  description: 'Multi-Tenant POS & Inventory System',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body className="font-sans antialiased">
        {children}
        <Toaster position="top-right" offset={72} mobileOffset={72} />
        <LegacyServiceWorkerCleanup />
      </body>
    </html>
  );
}
