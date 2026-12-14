/**
 * Path matching for the sidebar. Kept JSX-free so it can be tested directly.
 */

export interface NavRoute {
  label: string;
  href?: string;
  children?: { label: string; href: string }[];
}

/** Exact match or a real sub-path — `/kasir` must not match `/kasir-lama`. */
export const isPathActive = (pathname: string | null, href: string): boolean =>
  pathname === href || !!pathname?.startsWith(href + '/');

/**
 * Child links normally inherit their parent prefix. When a child points at the
 * parent itself (e.g. "Ringkasan" -> /inventaris), it must match exactly so the
 * submenu page does not also highlight the overview.
 */
export const isChildPathActive = (
  pathname: string | null,
  childHref: string,
  parentHref?: string,
): boolean =>
  parentHref && childHref === parentHref
    ? pathname === childHref
    : isPathActive(pathname, childHref);

/** Header title: child routes carry their parent for context ("Pengaturan · Cabang"). */
export const getPageTitle = (pathname: string | null, routes: NavRoute[]): string => {
  if (!pathname) return 'Beranda';
  for (const item of routes) {
    const child = item.children?.find(c =>
      isChildPathActive(pathname, c.href, item.href),
    );
    if (child) return `${item.label} · ${child.label}`;
    if (item.href && isPathActive(pathname, item.href)) return item.label;
  }
  return 'Beranda';
};

export const formatSyncLabel = (date: Date, now: number = Date.now()): string => {
  if (now - date.getTime() < 2 * 60 * 1000) return 'Tersinkron · baru saja';
  const time = date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const syncedAt = new Date(date);
  syncedAt.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - syncedAt.getTime()) / 86_400_000);
  if (days <= 0) return `Tersinkron · ${time}`;
  if (days === 1) return `Tersinkron · kemarin ${time}`;
  return `Tersinkron · ${days} hari lalu`;
};
