'use client';

import React, { useState, useEffect, useRef, startTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Store,
  ScanBarcode,
  PackagePlus,
  Boxes,
  CalendarClock,
  ChartLine,
  Banknote,
  ShoppingCart,
  BookOpen,
  History,
  BarChart3,
  ReceiptText,
  Tag,
  Database,
  Settings,
  Handshake,
  Menu,
  X,
  LogOut,
  Unplug,
  MoreVertical,
  ChevronDown,
  Users,
} from 'lucide-react';
import {
  clearSessionToken,
  clearAllTokens,
  getSessionInfo,
  setSessionInfo,
  setTenantInfo,
  decodeSessionRole,
  getTenantInfo,
} from '@/core/auth/client';
import { cn } from '@/shared/utils';
import { hasAllowedRole } from '@/core/auth/roles';
import { useInventoryBadges } from '@/features/inventory/hooks/useInventoryBadges';
import { clearLegacyOfflineState } from '@/core/storage/legacyCleanup';
import { getPageTitle, isChildPathActive, isPathActive } from './navPaths';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/components/ui/alert-dialog';
import { AsyncSearchableSelect } from '@/shared/components/ui/async-searchable-select';

interface NavigationChild {
  label: string;
  href: string;
}

interface NavigationItem {
  label: string;
  icon: React.ReactNode;
  group: string;
  /** Leaf destination. Absent on pure group parents. */
  href?: string;
  roles?: string[];
  children?: NavigationChild[];
  badge?: 'lowStock' | 'expiry';
}

// Keep the rail to ~7 rows: the five rarely-used reference tables live behind
// one collapsible parent instead of competing with the daily pages.
const mainNavigationItems: NavigationItem[] = [
  { label: 'Kasir (POS)',        href: '/pos',        icon: <ScanBarcode   className="w-[18px] h-[18px]" />, group: 'Operasional', roles: ['kasir', 'admin'] },
  { label: 'Barang Masuk',       href: '/inbound', icon: <PackagePlus   className="w-[18px] h-[18px]" />, group: 'Operasional', roles: ['admin'] },
  {
    label: 'Inventaris',
    href: '/inventory',
    icon: <Boxes className="w-[18px] h-[18px]" />,
    group: 'Operasional',
    roles: ['admin'],
    badge: 'lowStock',
    children: [
      { label: 'Ringkasan', href: '/inventory' },
      { label: 'Stok Opname', href: '/inventory/stock-count' },
      { label: 'Barang Keluar', href: '/inventory/stock-out' },
      { label: 'Transfer', href: '/inventory/transfer' },
      { label: 'Saldo Awal', href: '/inventory/opening-stock' },
      { label: 'Kartu Stok', href: '/inventory/stock-card' },
      { label: 'Laporan Persediaan', href: '/inventory/report' },
    ],
  },
  { label: 'Kedaluwarsa & FEFO', href: '/expiry',  icon: <CalendarClock className="w-[18px] h-[18px]" />, group: 'Operasional', roles: ['admin'], badge: 'expiry' },
  { label: 'Produk',             href: '/products',       icon: <Tag           className="w-[18px] h-[18px]" />, group: 'Master Data', roles: ['admin'] },
  {
    label: 'Referensi',
    icon: <Database className="w-[18px] h-[18px]" />,
    group: 'Master Data',
    roles: ['admin'],
    children: [
      { label: 'Satuan', href: '/units' },
      { label: 'Jenis',  href: '/categories' },
      { label: 'Merek',  href: '/brands' },
    ],
  },
  {
    label: 'Mitra',
    icon: <Handshake className="w-[18px] h-[18px]" />,
    group: 'Master Data',
    roles: ['admin'],
    // Supplier and Sales land here as their CRUD pages ship — same pattern,
    // one more child each.
    children: [
      { label: 'Pelanggan',      href: '/customers' },
      { label: 'Grup Pelanggan', href: '/customer-groups' },
      { label: 'Supplier',       href: '/supplier' },
    ],
  },
  {
    label: 'Akun',
    icon: <Users className="w-[18px] h-[18px]" />,
    group: 'Akun',
    roles: ['admin', 'owner'],
    children: [
      { label: 'Akun Pengguna', href: '/account/users' },
      { label: 'Keamanan Akun', href: '/account/security' },
    ],
  },
  { label: 'Laporan Laba',       href: '/reports/profit', icon: <ChartLine     className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] },
  { label: 'Laporan Kas',        href: '/reports/cash',  icon: <Banknote      className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] },
  { label: 'Laporan Pembelian',  href: '/reports/purchase', icon: <ShoppingCart className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] },
  { label: 'Laporan Master',     href: '/reports/master', icon: <BookOpen     className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] },
  { label: 'History Harga Jual', href: '/reports/price-history', icon: <History className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] },
  { label: 'Laporan Penjualan Item', href: '/reports/sales-by-item', icon: <BarChart3 className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] },
  { label: 'Riwayat Transaksi',  href: '/reports/transactions', icon: <ReceiptText className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] },
];

// Settings sits at the bottom of the rail, next to the user card — the place
// admins look for it — so it needs no group label of its own.
const settingsNavigationItem: NavigationItem = {
  label: 'Pengaturan',
  href: '/settings',
  icon: <Settings className="w-[18px] h-[18px]" />,
  group: '',
  roles: ['owner'],
  children: [
    { label: 'Cabang',    href: '/settings/branches' },
    { label: 'Perangkat', href: '/settings/devices' },
    { label: 'Audit Log', href: '/settings/audit' },
    { label: 'Info Toko', href: '/settings/store-info' },
  ],
};

const navigationItems: NavigationItem[] = [...mainNavigationItems, settingsNavigationItem];

const EXPANDED_STORAGE_KEY = 'nav.expanded';

const itemKeyOf = (item: NavigationItem): string => item.href ?? item.label;

export interface RetailShellProps {
  children: React.ReactNode;
  title?: string;
  headerActions?: React.ReactNode;
}

interface NavPanelProps {
  navLabel: string;
  items: React.ReactNode;
  storeCard: React.ReactNode;
}

/**
 * Sidebar chrome shared by the desktop rail and the mobile drawer.
 * Declared at module scope so it keeps its state (open sign-out menu) when the
 * shell re-renders.
 */
function NavPanel({ navLabel, items, storeCard }: NavPanelProps) {
  const router = useRouter();
  const [isSignoutOpen, setIsSignoutOpen] = useState(false);
  const [isEjectOpen, setIsEjectOpen] = useState(false);
  const signoutRef = useRef<HTMLDivElement>(null);
  const signoutButtonRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const navContentRef = useRef<HTMLDivElement>(null);
  const [navEdges, setNavEdges] = useState({ top: false, bottom: false });

  const sessionInfo = getSessionInfo();
  const userName = sessionInfo?.userName ?? 'Pengguna';
  const role = decodeSessionRole() ?? 'kasir';

  const initials = (() => {
    const words = userName.trim().split(/\s+/);
    if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase();
    return userName.slice(0, 2).toUpperCase();
  })();

  const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);

  useEffect(() => {
    if (!isSignoutOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (signoutRef.current && !signoutRef.current.contains(e.target as Node)) {
        setIsSignoutOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSignoutOpen(false);
        signoutButtonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isSignoutOpen]);

  const handleSignOut = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      clearSessionToken();
      router.replace('/login');
    }
  };

  const handleEjectDevice = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      clearAllTokens();
      await clearLegacyOfflineState({ clearHeldCart: true });
      setIsEjectOpen(false);
      router.replace('/login');
    }
  };

  // Fade the scrollable list at whichever edge has content behind it.
  useEffect(() => {
    const nav = navRef.current;
    const content = navContentRef.current;
    if (!nav || !content) return;
    const update = () => {
      const top = nav.scrollTop > 2;
      const bottom = nav.scrollTop + nav.clientHeight < nav.scrollHeight - 2;
      setNavEdges(prev =>
        prev.top === top && prev.bottom === bottom ? prev : { top, bottom },
      );
    };
    update();
    nav.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    observer.observe(content);
    return () => {
      nav.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);

  const maskStops = [
    ...(navEdges.top ? ['transparent 0px', '#000 16px'] : []),
    ...(navEdges.bottom ? ['#000 calc(100% - 16px)', 'transparent 100%'] : []),
  ];
  const navMask = maskStops.length
    ? {
        maskImage: `linear-gradient(to bottom, ${maskStops.join(', ')})`,
        WebkitMaskImage: `linear-gradient(to bottom, ${maskStops.join(', ')})`,
      }
    : undefined;

  return (
    <>
      {storeCard}
      {/* Navigation */}
      <nav
        ref={navRef}
        style={navMask}
        className="px-3 pt-3 pb-4 flex-1 min-h-0 overflow-y-auto"
        aria-label={navLabel}
      >
        <div ref={navContentRef} className="flex flex-col gap-0.5">
          {items}
        </div>
      </nav>
      {/* User footer */}
      <div className="shrink-0 flex flex-col gap-2 px-4 pb-5 text-xs text-[#8593a6]">
        <div ref={signoutRef} className="relative">
          <div className="flex items-center gap-3 p-2.5 rounded-[10px] bg-[#1b2534]">
            <span className="grid place-items-center w-8 h-8 rounded-full bg-[#12507f] text-white text-xs font-semibold flex-none">
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="m-0 text-sm text-[#f2f6fb] font-semibold truncate">{userName}</p>
              <p className="m-0 text-xs text-[#8593a6]">{roleLabel}</p>
            </div>
            <button
              ref={signoutButtonRef}
              type="button"
              onClick={() => setIsSignoutOpen(prev => !prev)}
              className="flex-none grid place-items-center w-10 h-10 rounded-[10px] text-[#8593a6] hover:bg-[#2a3648] hover:text-[#e7ecf3] transition-colors focus:outline-none focus-visible:outline-2 focus-visible:outline-[#7fe3c9] focus-visible:outline-offset-2"
              aria-label="Opsi keluar"
              aria-haspopup="menu"
              aria-expanded={isSignoutOpen}
              aria-controls="menu-keluar"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>
          {isSignoutOpen && (
            <div
              id="menu-keluar"
              role="menu"
              className="absolute bottom-full left-0 right-0 mb-1 rounded-[10px] bg-[#1b2534] border border-[#2a3648] overflow-hidden shadow-lg z-10"
            >
              <button
                type="button"
                role="menuitem"
                onClick={handleSignOut}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-[#d3dbe6] hover:bg-[#2a3648] hover:text-white transition-colors focus:outline-none focus-visible:outline-2 focus-visible:outline-[#7fe3c9]"
              >
                <LogOut className="w-4 h-4 flex-none text-[#8593a6]" />
                <div className="min-w-0 text-left">
                  <p className="m-0 font-medium">Keluar sesi</p>
                  <p className="m-0 text-xs text-[#b6c1d0]">Perangkat tetap terdaftar</p>
                </div>
              </button>
              <div className="h-px bg-[#2a3648]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => { setIsSignoutOpen(false); setIsEjectOpen(true); }}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-sidebar-danger hover:bg-[#2a3648] transition-colors focus:outline-none focus-visible:outline-2 focus-visible:outline-[#7fe3c9]"
              >
                <Unplug className="w-4 h-4 flex-none" />
                <div className="min-w-0 text-left">
                  <p className="m-0 font-medium">Keluarkan perangkat</p>
                  <p className="m-0 text-xs text-[#b6c1d0]">Hapus token, perlu registrasi ulang</p>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      <AlertDialog open={isEjectOpen} onOpenChange={setIsEjectOpen}>
        <AlertDialogContent
          onCloseAutoFocus={event => {
            event.preventDefault();
            signoutButtonRef.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[15px] font-semibold text-[#182230]">
              Keluarkan perangkat ini?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-[#5a6675]">
              Semua token dan data lokal dihapus dan perangkat harus didaftarkan ulang.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setIsEjectOpen(false)}>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={handleEjectDevice}>Keluarkan perangkat</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * Renders the authenticated dashboard shell with sidebar navigation, mobile drawer, and session actions.
 */
export const RetailShell: React.FC<RetailShellProps> = ({
  children,
  title,
  headerActions,
}) => {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const pathname  = usePathname();
  const { lowStockCount, expiringCount } = useInventoryBadges();
  const pageTitle = title ?? getPageTitle(pathname, navigationItems);

  const [userRole, setUserRole] = useState<string | null>(null);
  useEffect(() => { startTransition(() => setUserRole(decodeSessionRole())); }, []);
  const [activeBranchId, setActiveBranchId] = useState<string>('');
  const [switchingBranch, setSwitchingBranch] = useState(false);
  useEffect(() => {
    startTransition(() => setActiveBranchId(getSessionInfo()?.branchId ?? ''));
  }, []);
  const handleSwitchBranch = async (branchId: string) => {
    if (!branchId || branchId === activeBranchId || switchingBranch) return;
    setSwitchingBranch(true);
    try {
      const res = await fetch('/api/auth/switch-branch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branchId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Gagal pindah cabang');
      const current = getSessionInfo();
      setSessionInfo({
        ...(current ?? {}),
        role: json.role,
        userName: json.userName,
        userId: json.userId,
        branchId: json.branchId,
        tenantId: json.tenantId,
        deviceId: json.deviceId,
        expiresAt: json.expiresAt,
      });
      const tenant = getTenantInfo();
      setTenantInfo({
        ...(tenant ?? {}),
        tenantName: json.tenantName ?? tenant?.tenantName ?? 'Toko',
        branchName: json.branchName ?? tenant?.branchName ?? 'Cabang',
      });
      window.location.reload();
    } catch (err) {
      setSwitchingBranch(false);
      window.alert(err instanceof Error ? err.message : 'Gagal pindah cabang');
    }
  };

  const [tenantInfo, setTenantInfoState] = useState(() => getTenantInfo());
  useEffect(() => { startTransition(() => setTenantInfoState(getTenantInfo())); }, []);
  const tenantName = tenantInfo?.tenantName ?? 'Toko';
  const branchName = tenantInfo?.branchName ?? 'Cabang';

  // Fail closed while the role is unknown (one frame): showing the admin rail to
  // a cashier and then collapsing it is the bug this avoids.
  const canSee = (item: NavigationItem) =>
    !!userRole && hasAllowedRole(userRole, item.roles);
  const visibleNavItems = navigationItems.filter(canSee);

  const openDrawer  = () => setIsDrawerOpen(true);
  const closeDrawer = () => setIsDrawerOpen(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const closeDrawerAndRefocus = () => {
    setIsDrawerOpen(false);
    menuButtonRef.current?.focus();
  };

  // Collapsible nav items — keyed by item href (or label for group parents)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // Restore the last expand state after mount (localStorage is empty during SSR)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(EXPANDED_STORAGE_KEY);
      if (raw) startTransition(() => setExpanded(JSON.parse(raw) as Record<string, boolean>));
    } catch {
      // corrupt value — start collapsed
    }
  }, []);

  const toggleExpanded = (key: string) => {
    const next = { ...expanded, [key]: !expanded[key] };
    setExpanded(next);
    try { localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify(next)); } catch { /* quota */ }
  };

  // Always reveal the parent of the route being opened, even if collapsed before
  useEffect(() => {
    if (!pathname) return;
    navigationItems.forEach(item => {
      if (item.children?.some(child => isPathActive(pathname, child.href))) {
        const key = itemKeyOf(item);
        setExpanded(prev => (prev[key] ? prev : { ...prev, [key]: true }));
      }
    });
  }, [pathname]);

  // Close on route change
  useEffect(() => {
    startTransition(() => closeDrawer());
  }, [pathname]);

  // Close when viewport expands to desktop
  useEffect(() => {
    const onResize = () => { if (window.innerWidth >= 900) closeDrawer(); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Prevent body scroll while drawer is open; the toast layer steps aside too.
  useEffect(() => {
    if (isDrawerOpen) {
      document.body.style.overflow = 'hidden';
      document.body.setAttribute('data-nav-drawer-open', '');
    } else {
      document.body.style.overflow = '';
      document.body.removeAttribute('data-nav-drawer-open');
    }
    return () => {
      document.body.style.overflow = '';
      document.body.removeAttribute('data-nav-drawer-open');
    };
  }, [isDrawerOpen]);

  // Keep the closed drawer out of the tab order and the a11y tree, and move
  // focus into the panel when it opens.
  useEffect(() => {
    const panel = drawerRef.current as (HTMLDivElement & { inert: boolean }) | null;
    if (panel) panel.inert = !isDrawerOpen;
    if (isDrawerOpen) closeButtonRef.current?.focus();
  }, [isDrawerOpen]);

  // Escape closes, Tab cycles inside the panel
  useEffect(() => {
    if (!isDrawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // The sign-out menu and the eject confirmation are layers above the
        // drawer — let them consume Escape instead of closing the drawer too.
        if (document.querySelector('[role="alertdialog"], [role="menu"]')) return;
        e.preventDefault();
        closeDrawerAndRefocus();
        return;
      }
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusable = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isDrawerOpen]);

  const renderNavRow = (item: NavigationItem, onClick?: () => void) => {
    const key          = itemKeyOf(item);
    const childActive  = !!item.children?.some(child => isChildPathActive(pathname, child.href, item.href));
    const selfActive   = !!item.href && isPathActive(pathname, item.href);
    const isActive     = selfActive || childActive;
    const isExpanded   = item.children ? !!expanded[key] : false;
    const badgeCount   = item.badge === 'lowStock' ? lowStockCount
                       : item.badge === 'expiry'  ? expiringCount
                       : 0;

    return (
      <>
        {item.children ? (
          /* ── Collapsible parent button ── */
          <button
            type="button"
            onClick={event => {
              const row = event.currentTarget.closest('li');
              const willExpand = !expanded[key];
              toggleExpanded(key);
              // Reveal the whole submenu instead of leaving its last row clipped.
              if (willExpand && row) {
                requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
              }
            }}
            className={cn(
              'w-full flex items-center gap-3 px-3 py-2.5 min-h-[40px] rounded-[10px] text-sm font-medium transition-colors',
              'focus:outline-none focus-visible:outline-2 focus-visible:outline-[#7fe3c9] focus-visible:outline-offset-2',
              childActive
                ? 'bg-[#1b2534] text-white'
                : selfActive
                  ? 'bg-[#0f6d5f] text-white'
                  : 'text-[#d3dbe6] hover:bg-[#1b2534] hover:text-white',
            )}
            aria-expanded={isExpanded}
          >
            <span className={cn('flex-none', isActive ? 'text-white' : 'text-[#8b98ab]')}>
              {item.icon}
            </span>
            <span className="flex-1 min-w-0 truncate text-left">{item.label}</span>
            {badgeCount > 0 && (
              <span className="flex-none min-w-[20px] px-1.5 py-0.5 text-xs font-bold rounded-full bg-[#fdf0da] text-[#8a5300] tabular-nums">
                {badgeCount > 99 ? '99+' : badgeCount}
              </span>
            )}
            <ChevronDown
              className={cn(
                'flex-none w-[14px] h-[14px] transition-transform duration-200',
                isActive ? 'text-white/70' : 'text-[#8b98ab]',
                isExpanded ? 'rotate-180' : 'rotate-0',
              )}
            />
          </button>
        ) : item.href ? (
          /* ── Regular nav link ── */
          <Link
            href={item.href}
            onClick={onClick}
            className={cn(
              'flex items-center gap-3 px-3 py-2.5 min-h-[40px] rounded-[10px] text-sm font-medium transition-colors',
              'focus:outline-none focus-visible:outline-2 focus-visible:outline-[#7fe3c9] focus-visible:outline-offset-2',
              isActive
                ? 'bg-[#0f6d5f] text-white'
                : 'text-[#d3dbe6] hover:bg-[#1b2534] hover:text-white',
            )}
            aria-current={isActive ? 'page' : undefined}
          >
            <span className={cn('flex-none', isActive ? 'text-white' : 'text-[#8b98ab]')}>
              {item.icon}
            </span>
            <span className="flex-1 min-w-0 truncate">{item.label}</span>
            {badgeCount > 0 && (
              <span className="flex-none min-w-[20px] px-1.5 py-0.5 text-xs font-bold rounded-full bg-[#fdf0da] text-[#8a5300] tabular-nums">
                {badgeCount > 99 ? '99+' : badgeCount}
              </span>
            )}
          </Link>
        ) : null}

        {/* Child links — shown when expanded */}
        {item.children && isExpanded && (
          <ul className="flex flex-col gap-0.5 ml-3 pl-3 border-l border-[#2a3648] list-none m-0 mt-0.5">
            {item.children.map(child => {
              const isChildActive = isChildPathActive(pathname, child.href, item.href);
              return (
                <li key={child.href}>
                  <Link
                    href={child.href}
                    onClick={onClick}
                    className={cn(
                      'flex items-center min-h-[40px] px-2.5 py-2 rounded-[10px] text-sm font-medium transition-colors',
                      'focus:outline-none focus-visible:outline-2 focus-visible:outline-[#7fe3c9] focus-visible:outline-offset-2',
                      isChildActive
                        ? 'bg-[#0f6d5f] text-white'
                        : 'text-[#8593a6] hover:bg-[#1b2534] hover:text-[#d3dbe6]',
                    )}
                    aria-current={isChildActive ? 'page' : undefined}
                  >
                    {child.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </>
    );
  };

  // Each group is a labelled list so screen readers hear "Operasional, list of
  // 4 items" instead of one flat run of links.
  const renderNavItems = (items: NavigationItem[], idPrefix: string, onClick?: () => void) => {
    const groups: { name: string; rows: NavigationItem[] }[] = [];
    items.forEach(item => {
      const last = groups[groups.length - 1];
      if (last && last.name === item.group) last.rows.push(item);
      else groups.push({ name: item.group, rows: [item] });
    });

    return groups.map((group, index) => (
      <div
        key={`${idPrefix}-group-${index}`}
        className={cn('flex flex-col gap-0.5', index === 0 ? 'mt-1' : 'mt-5')}
        role={group.name ? 'group' : undefined}
        aria-labelledby={group.name ? `${idPrefix}-label-${index}` : undefined}
      >
        {group.name && (
          <span
            id={`${idPrefix}-label-${index}`}
            className="px-3 mb-1 text-xs uppercase tracking-wider font-semibold text-[#8593a6]"
          >
            {group.name}
          </span>
        )}
        <ul className="flex flex-col gap-0.5 list-none m-0 p-0">
          {group.rows.map(item => (
            <li key={itemKeyOf(item)}>{renderNavRow(item, onClick)}</li>
          ))}
        </ul>
      </div>
    ));
  };

  const storeCard = (
    <div className="mx-4 shrink-0 grid gap-1 p-3 rounded-[10px] bg-[#1b2534] border border-[#2a3648] text-xs text-[#b6c1d0]">
      <span>Cabang aktif</span>
      <strong className="text-sm text-[#f2f6fb]">{branchName}</strong>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f2f4f7] text-[#182230]">

      {/* ── Desktop sidebar ─────────────────────────────────────────────────── */}
      <aside
        className="hidden min-[900px]:flex fixed inset-y-0 left-0 w-[248px] flex-col bg-[#101828] text-[#e7ecf3] z-30"
        aria-label="Navigasi modul"
      >
        {/* Brand */}
        <div className="flex items-center gap-3 px-5 pt-5 pb-4 shrink-0">
          <span className="grid place-items-center w-9 h-9 rounded-[10px] bg-[#0f6d5f] text-white flex-none">
            <Store className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="font-bold tracking-tight truncate">{tenantName}</div>
            <div className="text-xs text-[#97a3b4]">Retail Operations</div>
          </div>
        </div>
        <NavPanel
          navLabel="Modul"
          items={renderNavItems(visibleNavItems, 'sidebar')}
          storeCard={storeCard}
        />
      </aside>

      {/* ── Mobile drawer — CSS-controlled, no <dialog> ─────────────────────── */}
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={closeDrawer}
        className={cn(
          'min-[900px]:hidden fixed inset-0 z-40 bg-[rgba(15,22,33,0.55)] transition-opacity duration-300',
          isDrawerOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none',
        )}
      />
      {/* Drawer panel */}
      <div
        ref={drawerRef}
        id="nav-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Navigasi modul"
        className={cn(
          'min-[900px]:hidden fixed top-0 left-0 z-50 h-dvh w-[min(300px,88vw)]',
          'flex flex-col bg-[#101828] text-[#d3dbe6]',
          'transition-transform duration-300 ease-in-out',
          isDrawerOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        {/* Drawer header */}
        <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 shrink-0 border-b border-[#1b2534]">
          <div className="flex items-center gap-2.5">
            <span className="grid place-items-center w-7 h-7 rounded-[10px] bg-[#0f6d5f] text-white flex-none">
              <Store className="w-4 h-4" />
            </span>
            <span className="font-semibold text-[#f2f6fb] text-sm">{tenantName}</span>
          </div>
          <button
            ref={closeButtonRef}
            onClick={closeDrawerAndRefocus}
            className="grid place-items-center w-10 h-10 rounded-[10px] bg-[#1b2534] text-[#e7ecf3] cursor-pointer hover:bg-[#2a3648] transition-colors focus:outline-none focus-visible:outline-2 focus-visible:outline-[#7fe3c9] focus-visible:outline-offset-2"
            type="button"
            aria-label="Tutup menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <NavPanel
          navLabel="Modul (menu)"
          items={renderNavItems(visibleNavItems, 'drawer', closeDrawer)}
          storeCard={storeCard}
        />
      </div>

      {/* ── Main body ────────────────────────────────────────────────────────── */}
      <div className="ml-0 min-[900px]:ml-[248px] min-w-0">
        {/* Header */}
        <header className="sticky top-0 z-20 bg-white border-b border-[#e2e6ec]">
          <div className="flex items-center gap-3 px-4 min-[900px]:px-6 h-[60px]">
            {/* Mobile menu button */}
            <button
              ref={menuButtonRef}
              onClick={openDrawer}
              className={cn(
                'min-[900px]:hidden flex items-center gap-2 h-10 px-3 rounded-[10px] shrink-0',
                'border border-[#cbd2dc] bg-white text-inherit text-sm cursor-pointer',
                'focus:outline-none focus-visible:outline-2 focus-visible:outline-[#0f6d5f] focus-visible:outline-offset-2',
              )}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={isDrawerOpen}
              aria-controls="nav-drawer"
            >
              <Menu className="w-4 h-4 flex-none" />
              <span className="text-sm font-medium">Menu</span>
            </button>
            {/* Page title */}
            <h1 className="flex-1 min-w-0 m-0 text-xl min-[900px]:text-[22px] font-bold tracking-tight leading-tight truncate">
              {pageTitle}
            </h1>
            {/* Right actions */}
            <div className="flex items-center gap-2 shrink-0">
              {userRole === 'owner' && (
                <AsyncSearchableSelect<{ id: string; name: string }>
                  endpoint="/api/branches"
                  value={activeBranchId}
                  onValueChange={(value) => void handleSwitchBranch(value)}
                  selectedOption={
                    activeBranchId && branchName
                      ? { value: activeBranchId, label: branchName }
                      : null
                  }
                  mapOption={(branch) => ({ value: branch.id, label: branch.name })}
                  placeholder="Pilih cabang"
                  searchPlaceholder="Cari cabang…"
                  emptyMessage="Cabang tidak ditemukan."
                  ariaLabel="Pindah cabang aktif"
                  disabled={switchingBranch}
                  className="h-9 min-h-0 w-auto min-w-[120px] rounded-[8px] px-2.5 text-[12px]"
                />
              )}
              {headerActions}
            </div>
          </div>
        </header>
        {/* Content */}
        <main className="min-w-0 p-4 min-[900px]:p-6">
          {children}
        </main>
      </div>
    </div>
  );
};
